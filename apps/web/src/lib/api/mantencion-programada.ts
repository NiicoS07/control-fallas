import { ESTADOS_TICKET_TERMINALES, esTicketCerrado } from "@/lib/tickets/estados";
import { assertSolicitudNoConvertida } from "./solicitud-conversion";
import { Prisma, PrincipalKind, Ticket } from "@prisma/client";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { authorize, requireTenant } from "@/lib/auth/authorize";
import {
  authenticateRequest,
  type AuthenticatedPrincipal,
} from "@/lib/auth/session";
import { withIdempotency } from "./idempotency";
import {
  ApiError,
  jsonError,
  jsonSuccess,
  successOutcome,
  toApiError,
} from "./rest";
import { numericId } from "./ticket-command";
import { autorNombre } from "./maintenance-command";
import { resolverNombresUsuarios } from "@/lib/usuarios/nombres";
import {
  evaluarCierreSolicitud,
  estadoItemPorResultado,
  assertDetalleSegunResultado,
  parseDetalle,
  parseResultadoSolicitud,
} from "./solicitud-command";
import {
  AggregateType,
  DomainEventType,
  type DomainEventDraft,
  actorFromPrincipal,
  emitDomainEvents,
  ticketScopes,
  ticketQueryKeys,
  ticketItemQueryKeys,
  maintenanceScopes,
  maintenanceQueryKeys,
  activeSupportFcmTargets,
  supportFcmTargetsForUser,
} from "./realtime-events";

type Tx = Prisma.TransactionClient;
// withIdempotency guarda también respuestas ApiError. El savepoint evita que
// esa respuesta confirme escrituras parciales del comando de negocio.
export async function atomico<T>(tx: Tx, run: () => Promise<T>): Promise<T> {
  await tx.$executeRawUnsafe("SAVEPOINT mantencion_command");
  try {
    return await run();
  } catch (error) {
    await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT mantencion_command");
    throw error;
  }
}

type Context = Parameters<Parameters<typeof withIdempotency>[0]["execute"]>[1];
export const programadaInclude = {
  asignaciones: { orderBy: { fecha: "asc" as const } },
  categoriaMantencion: { select: { id: true, nombre: true } },
  itemsEquipo: {
    include: {
      equipo: { include: { tipo: true, marca: true, modelo: true } },
      fallasDerivadas: { select: { id: true, version: true, estado: true } },
    },
    orderBy: { id: "asc" as const },
  },
  solicitudOrigen: { select: { id: true, titulo: true } },
} satisfies Prisma.TicketInclude;
type Programada = Prisma.TicketGetPayload<{
  include: typeof programadaInclude;
}>;
const abierta = (ticket: Ticket) =>
  !esTicketCerrado(ticket.estado);
function texto(raw: unknown, nombre: string, max: number) {
  if (typeof raw !== "string" || !raw.trim() || raw.trim().length > max)
    throw new ApiError(
      400,
      "BAD_REQUEST",
      `${nombre}: indica un texto de hasta ${max} caracteres`,
    );
  return raw.trim();
}
export async function cargarProgramada(
  tx: Tx,
  principal: AuthenticatedPrincipal,
  id: number,
) {
  const ticket = await tx.ticket.findUnique({
    where: { id },
    include: programadaInclude,
  });
  if (!ticket) throw new ApiError(404, "NOT_FOUND", "Mantención no encontrada");
  authorize(principal, "TICKET_VIEW", ticket);
  if (!ticket.mantencionProgramada)
    throw new ApiError(
      409,
      "CONFLICT",
      "Este ticket no es una mantención programada",
    );
  return ticket;
}
async function categoriaValida(tx: Tx, tenantId: string, id: number) {
  const categoria = await tx.categoriaMantencion.findFirst({
    where: { tenantId, id },
  });
  if (!categoria)
    throw new ApiError(404, "NOT_FOUND", "Categoría no encontrada");
  if (!categoria.activo)
    throw new ApiError(409, "CONFLICT", "La categoría está desactivada");
}
async function sistema(
  tx: Tx,
  principal: AuthenticatedPrincipal,
  ticketId: number,
  mensaje: string,
) {
  await tx.comentarioTicket.create({
    data: {
      tenantId: requireTenant(principal),
      ticketId,
      autorId: principal.id,
      autorNombre: await autorNombre(tx, principal),
      autorTipo: principal.kind === "USER" ? principal.role : "DOCENTE",
      esSistema: true,
      mensaje,
    },
  });
}
async function cambiar(
  tx: Tx,
  ticket: Ticket,
  data: Prisma.TicketUncheckedUpdateManyInput,
) {
  const cas = await tx.ticket.updateMany({
    where: {
      tenantId: ticket.tenantId,
      id: ticket.id,
      version: ticket.version,
    },
    data: { ...data, version: { increment: 1 } },
  });
  if (cas.count !== 1)
    throw new ApiError(
      409,
      "CONFLICT",
      "La mantención cambió; actualiza el detalle e inténtalo otra vez",
    );
  return tx.ticket.findUniqueOrThrow({
    where: { id: ticket.id },
    include: programadaInclude,
  });
}
async function evento(
  tx: Tx,
  context: Context,
  principal: AuthenticatedPrincipal,
  before: Ticket & { asignaciones?: { usuarioId: string }[] },
  after: Ticket & { asignaciones?: { usuarioId: string }[] },
  kind: string,
  extra: DomainEventDraft[] = [],
  notify = false,
) {
  await emitDomainEvents(
    tx,
    after.tenantId,
    context,
    actorFromPrincipal(principal),
    [
      ...extra,
      {
        aggregateType: AggregateType.TICKET,
        aggregateId: String(after.id),
        aggregateVersion: after.version,
        type: DomainEventType.TicketChanged,
        changeKinds: [kind],
        beforeScopes: kind === "created" ? [] : ticketScopes(before),
        afterScopes: ticketScopes(after),
        queryKeys: [
          ...new Set([
            ...ticketQueryKeys(after.tenantId, before),
            ...ticketQueryKeys(after.tenantId, after),
          ]),
        ],
        payload: {
          ticketId: after.id,
          estado: after.estado,
          tipo: after.tipo,
          mantencionProgramada: true,
          titulo: after.titulo,
        },
        fcmTargets: notify
          ? await activeSupportFcmTargets(tx, after.tenantId, 15 * 60 * 1000)
          : [],
      },
    ],
  );
}

/** Transacción única: crea la planificación y cierra la petición sin fingir ejecución. */
export async function crearProgramada(req: NextRequest) {
  try {
    const principal = await authenticateRequest(req);
    const tenantId = requireTenant(principal);
    authorize(principal, "ADMIN", { tenantId });
    const body = await req.json();
    return withIdempotency({
      request: req,
      routeId: "scheduledMaintenance.create",
      principalKind: PrincipalKind.USER,
      principalId: principal.id,
      body,
      execute: async (tx, context) =>
        atomico(tx, async () => {
          let origen: Prisma.TicketGetPayload<{
            include: { itemsEquipo: true };
          }> | null = null;
          if (body.solicitudOrigenId != null) {
            const origenId = numericId(String(body.solicitudOrigenId));
            // Serializa conversiones de la misma solicitud. Bajo Serializable,
            // el perdedor reintenta con una instantánea nueva y lee la derivada.
            await tx.$queryRaw`SELECT id FROM "Ticket" WHERE "tenantId" = ${tenantId} AND id = ${origenId} FOR UPDATE`;
            origen = await tx.ticket.findFirst({
              where: {
                tenantId,
                id: origenId,
              },
              include: { itemsEquipo: true },
            });
            if (!origen)
              throw new ApiError(404, "NOT_FOUND", "Solicitud no encontrada");
            await assertSolicitudNoConvertida(tx, origen);
            if (
              origen.tipo !== "SOLICITUD" ||
              !abierta(origen) ||
              !origen.itemsEquipo.length ||
              origen.itemsEquipo.some((i) => i.resultado !== "PENDIENTE")
            )
              throw new ApiError(
                409,
                "CONFLICT",
                "Solo se convierte una solicitud abierta con todos sus equipos pendientes",
              );
            if (!origen.laboratorioId || origen.aulaId)
              throw new ApiError(
                409,
                "CONFLICT",
                "Solo se convierten solicitudes de laboratorio",
              );
          }
          const laboratorioId =
            origen?.laboratorioId ??
            numericId(String(body.laboratorioId), "Laboratorio");
          const laboratorio = await tx.laboratorio.findFirst({
            where: { tenantId, id: laboratorioId! },
          });
          if (!laboratorio)
            throw new ApiError(404, "NOT_FOUND", "Laboratorio no encontrado");
          const categoriaMantencionId = numericId(
            String(body.categoriaMantencionId ?? origen?.categoriaMantencionId),
            "Categoría",
          );
          await categoriaValida(tx, tenantId, categoriaMantencionId);
          const periodo = texto(body.periodo, "Período", 80);
          const descripcion = texto(
            body.descripcion ?? origen?.descripcion,
            "Descripción",
            1000,
          );
          const completo = origen
            ? origen.alcanceEspacioCompleto
            : body.alcanceEspacioCompleto !== false;
          const ids = origen
            ? origen.itemsEquipo.map((i) => i.equipoId)
            : Array.isArray(body.equipoIds)
              ? body.equipoIds.map((id: unknown) =>
                  numericId(String(id), "Equipo"),
                )
              : [];
          if (new Set(ids).size !== ids.length || (!completo && !ids.length))
            throw new ApiError(
              400,
              "BAD_REQUEST",
              "Selecciona equipos únicos del laboratorio",
            );
          // Convertir conserva la instantánea exacta de la solicitud, incluso si
          // se agregaron PCs al laboratorio después de que se pidió.
          const equipos = await tx.equipo.findMany({
            where: {
              tenantId,
              laboratorioId: laboratorio.id,
              ...(origen || !completo ? { id: { in: ids } } : {}),
            },
            orderBy: { id: "asc" },
          });
          if ((origen || !completo) && equipos.length !== ids.length)
            throw new ApiError(
              409,
              "CONFLICT",
              "Algún equipo ya no pertenece a este laboratorio",
            );
          if (!equipos.length)
            throw new ApiError(
              400,
              "BAD_REQUEST",
              "El laboratorio no tiene equipos",
            );
          const ticket = await tx.ticket.create({
            data: {
              tenantId,
              tipo: "MANTENCION",
              mantencionProgramada: true,
              periodo,
              descripcion,
              titulo: `Mantención ${periodo} · ${laboratorio.nombre}`,
              laboratorioId: laboratorio.id,
              categoriaMantencionId,
              alcanceEspacioCompleto: completo,
              reportadoPorNombre: await autorNombre(tx, principal),
              ...(origen
                ? {
                    solicitudOrigenTenantId: tenantId,
                    solicitudOrigenId: origen.id,
                  }
                : {}),
              itemsEquipo: {
                create: equipos.map((e) => ({
                  equipoId: e.id,
                  descripcionFalla: descripcion,
                  descripcionFallaOriginal: descripcion,
                  resultado: "PENDIENTE" as const,
                })),
              },
            },
            include: programadaInclude,
          });
          const origenEvents: DomainEventDraft[] = [];
          if (origen) {
            const cas = await tx.ticket.updateMany({
              where: { tenantId, id: origen.id, version: origen.version },
              data: {
                estado: "CERRADO",
                fechaCierre: new Date(),
                version: { increment: 1 },
              },
            });
            if (cas.count !== 1)
              throw new ApiError(
                409,
                "CONFLICT",
                "La solicitud cambió mientras se convertía",
              );
            await sistema(
              tx,
              principal,
              origen.id,
              `Convertida en mantención #${ticket.id} (/mantenciones/programadas/${ticket.id})`,
            );
            const cerrada = await tx.ticket.findUniqueOrThrow({
              where: { id: origen.id },
            });
            origenEvents.push({
              aggregateType: AggregateType.TICKET,
              aggregateId: String(origen.id),
              aggregateVersion: cerrada.version,
              type: DomainEventType.TicketChanged,
              changeKinds: ["closed"],
              beforeScopes: ticketScopes(origen),
              afterScopes: ticketScopes(cerrada),
              queryKeys: ticketQueryKeys(tenantId, cerrada),
              payload: {
                ticketId: origen.id,
                estado: "CERRADO",
                mantencionId: ticket.id,
              },
              fcmTargets: origen.asignadoA
                ? await supportFcmTargetsForUser(
                    tx,
                    tenantId,
                    origen.asignadoA,
                    15 * 60 * 1000,
                  )
                : [],
            });
          }
          await sistema(
            tx,
            principal,
            ticket.id,
            `Mantención programada para ${periodo}${origen ? ` desde solicitud #${origen.id}` : ""}.`,
          );
          await evento(
            tx,
            context,
            principal,
            ticket,
            ticket,
            "created",
            origenEvents,
            true,
          );
          return successOutcome({ ticket }, context.meta, 201);
        }),
    });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}

export async function listarProgramadas(req: NextRequest) {
  try {
    const principal = await authenticateRequest(req);
    const tenantId = requireTenant(principal);
    authorize(principal, "SUPPORT_OR_ADMIN", { tenantId });
    const q = new URL(req.url).searchParams;
    const tickets = await prisma.ticket.findMany({
      where: {
        tenantId,
        mantencionProgramada: true,
        ...(q.get("periodo")
          ? { periodo: { contains: q.get("periodo")!, mode: "insensitive" } }
          : {}),
        ...(q.get("laboratorioId")
          ? { laboratorioId: numericId(q.get("laboratorioId")!) }
          : {}),
        ...(q.get("mios") === "true"
          ? { asignaciones: { some: { usuarioId: principal.id } } }
          : {}),
      },
      include: programadaInclude,
      orderBy: { fechaReporte: "desc" },
    });
    const nombres = await resolverNombresUsuarios(tenantId, tickets.flatMap((ticket) => [
      ticket.reportadoPor,
      ...ticket.asignaciones.map((asignacion) => asignacion.usuarioId),
    ]));
    const laboratorios = await prisma.laboratorio.findMany({
      where: { tenantId },
      select: { id: true, nombre: true, numero: true },
    });
    return jsonSuccess(
      tickets.map((t) => ({
        ...t,
        reportadoPorNombre: (t.reportadoPor && nombres.get(t.reportadoPor)) || t.reportadoPorNombre,
        asignaciones: t.asignaciones.map((asignacion) => ({ ...asignacion, nombre: nombres.get(asignacion.usuarioId) || asignacion.nombre })),
        laboratorio: laboratorios.find((l) => l.id === t.laboratorioId),
        progreso: {
          total: t.itemsEquipo.length,
          listos: t.itemsEquipo.filter((i) => i.resultado === "APLICADO")
            .length,
          resueltos: t.itemsEquipo.filter((i) =>
            ["APLICADO", "OMITIDO"].includes(i.resultado ?? ""),
          ).length,
        },
      })),
    );
  } catch (error) {
    return jsonError(toApiError(error));
  }
}

/** Cierre compartido automático/anticipado: un registro por laboratorio. */
async function cerrar(
  tx: Tx,
  principal: AuthenticatedPrincipal,
  ticket: Programada,
  comentario: string,
  automatico: boolean,
) {
  const { bloqueados, omitidos } = evaluarCierreSolicitud(ticket.itemsEquipo);
  if (!abierta(ticket))
    throw new ApiError(409, "CONFLICT", "La mantención ya terminó");
  if (automatico && bloqueados.length)
    throw new ApiError(409, "CONFLICT", "Quedan equipos sin resolver");
  if (!automatico && (bloqueados.length || omitidos.length) && !comentario)
    throw new ApiError(
      400,
      "BAD_REQUEST",
      "Deja un comentario para cerrar con equipos pendientes, con falla u omitidos",
    );
  const updated = await cambiar(tx, ticket, {
    estado: "CERRADO",
    fechaCierre: new Date(),
    cerradoConExcepciones: !!(bloqueados.length || omitidos.length),
  });
  const registro = await tx.registroMantencion.create({
    data: {
      tenantId: ticket.tenantId,
      laboratorioId: ticket.laboratorioId!,
      categoriaId: ticket.categoriaMantencionId!,
      ticketId: ticket.id,
      clase: "MANTENCION",
      descripcion: [
        `Mantención #${ticket.id} · ${ticket.periodo}`,
        ticket.descripcion,
        `${ticket.itemsEquipo.filter((i) => i.resultado === "APLICADO").length}/${ticket.itemsEquipo.length} listos`,
        ...(comentario ? [comentario] : []),
        ...(automatico && omitidos.length
          ? [
              omitidos
                .map(
                  (i) =>
                    `Equipo ${i.equipoId} omitido: ${ticket.itemsEquipo.find((item) => item.id === i.id)?.detalle}`,
                )
                .join("; "),
            ]
          : []),
      ].join(". "),
      autorId: principal.id,
      autorNombre: await autorNombre(tx, principal),
    },
  });
  await sistema(
    tx,
    principal,
    ticket.id,
    automatico
      ? `Mantención cerrada automáticamente al resolver todos los equipos.${omitidos.length ? " Con omisiones justificadas por equipo." : ""}`
      : `[Cierre] ${comentario || "Cierre por administrador"}`,
  );
  return {
    ticket: updated,
    registro,
    event: {
      aggregateType: AggregateType.MAINTENANCE,
      aggregateId: String(registro.id),
      aggregateVersion: registro.version,
      type: DomainEventType.MaintenanceChanged,
      changeKinds: ["created"],
      beforeScopes: [],
      afterScopes: maintenanceScopes(),
      queryKeys: maintenanceQueryKeys(ticket.tenantId),
      payload: { registroId: registro.id, ticketId: ticket.id },
    } satisfies DomainEventDraft,
  };
}

export async function comandoProgramada(
  req: NextRequest,
  id: string,
  accion: "editar" | "tomar" | "dejar" | "cerrar" | "cancelar",
) {
  try {
    const principal = await authenticateRequest(req);
    const tenantId = requireTenant(principal);
    const ticketId = numericId(id);
    const body = await req.json().catch(() => ({}));
    return withIdempotency({
      request: req,
      routeId: `scheduledMaintenance.${accion}`,
      principalKind: PrincipalKind.USER,
      principalId: principal.id,
      body,
      execute: async (tx, context) =>
        atomico(tx, async () => {
          const ticket = await cargarProgramada(tx, principal, ticketId);
          if (!abierta(ticket))
            throw new ApiError(409, "CONFLICT", "La mantención ya terminó");
          let updated: Programada;
          let kind: string = "updated";
          let extra: DomainEventDraft[] = [];
          if (accion === "tomar" || accion === "dejar") {
            if (
              principal.kind !== "USER" ||
              principal.role !== "SOPORTE_TECNICO"
            )
              throw new ApiError(
                403,
                "FORBIDDEN",
                "Solo soporte puede tomar o dejar mantenciones",
              );
            const soporte = await tx.usuario.findFirst({
              where: {
                tenantId,
                id: principal.id,
                rol: "SOPORTE_TECNICO",
                accountState: "ACTIVE",
              },
            });
            if (!soporte)
              throw new ApiError(
                403,
                "FORBIDDEN",
                "La cuenta de soporte ya no está activa",
              );
            const existe = ticket.asignaciones.some(
              (a) => a.usuarioId === principal.id,
            );
            if (existe === (accion === "tomar"))
              return successOutcome({ ticket, sinCambios: true }, context.meta);
            if (accion === "tomar") {
              await tx.mantencionAsignacion.create({
                data: {
                  tenantId,
                  ticketId,
                  usuarioId: principal.id,
                  nombre: await autorNombre(tx, principal),
                },
              });
            } else {
              await tx.mantencionAsignacion.delete({
                where: {
                  tenantId_ticketId_usuarioId: {
                    tenantId,
                    ticketId,
                    usuarioId: principal.id,
                  },
                },
              });
            }
            const cantidad = await tx.mantencionAsignacion.count({
              where: { tenantId, ticketId },
            });
            updated = await cambiar(tx, ticket, {
              estado: cantidad ? "EN_REVISION" : "PENDIENTE",
            });
            await sistema(
              tx,
              principal,
              ticketId,
              `${await autorNombre(tx, principal)} ${accion === "tomar" ? "tomó" : "dejó"} esta mantención.`,
            );
            kind = accion === "tomar" ? "assigned" : "released";
          } else {
            authorize(principal, "ADMIN", ticket);
            // La versión protege un formulario abierto mientras otro admin edita.
            if (body.version !== ticket.version)
              throw new ApiError(
                409,
                "CONFLICT",
                "La mantención cambió; actualiza el detalle",
              );
            if (accion === "cerrar") {
              const cierre = await cerrar(
                tx,
                principal,
                ticket,
                typeof body.comentario === "string"
                  ? body.comentario.trim()
                  : "",
                false,
              );
              updated = cierre.ticket;
              extra = [cierre.event];
              kind = "closed";
            } else if (accion === "cancelar") {
              updated = await cambiar(tx, ticket, {
                estado: "CANCELADO",
                fechaCierre: new Date(),
              });
              await sistema(
                tx,
                principal,
                ticketId,
                `[Cancelación] ${texto(body.motivo, "Motivo", 1000)}`,
              );
              kind = "cancelled";
            } else {
              const categoriaMantencionId = numericId(
                String(body.categoriaMantencionId),
                "Categoría",
              );
              if (categoriaMantencionId !== ticket.categoriaMantencionId)
                await categoriaValida(tx, tenantId, categoriaMantencionId);
              const periodo = texto(body.periodo, "Período", 80);
              const laboratorio = await tx.laboratorio.findFirst({
                where: { tenantId, id: ticket.laboratorioId! },
              });
              if (!laboratorio)
                throw new ApiError(
                  404,
                  "NOT_FOUND",
                  "Laboratorio no encontrado",
                );
              updated = await cambiar(tx, ticket, {
                descripcion: texto(body.descripcion, "Descripción", 1000),
                categoriaMantencionId,
                periodo,
                titulo: `Mantención ${periodo} · ${laboratorio.nombre}`,
              });
              await sistema(
                tx,
                principal,
                ticketId,
                "Administrador actualizó descripción, categoría o período.",
              );
            }
          }
          await evento(tx, context, principal, ticket, updated, kind, extra);
          return successOutcome({ ticket: updated }, context.meta);
        }),
    });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}

export async function marcarProgramada(
  tx: Tx,
  context: Context,
  principal: AuthenticatedPrincipal,
  itemId: number,
  body: Record<string, unknown>,
) {
  return atomico(tx, async () => {
    const item = await tx.ticketEquipoItem.findUniqueOrThrow({
      where: { id: itemId },
    });
    const ticket = await cargarProgramada(tx, principal, item.ticketId);
    authorize(principal, "SOLICITUD_EXECUTE", ticket);
    // El cliente envía la versión que vio; reintentos Serializable conservan
    // esta precondición y nunca convierten una carrera en una sobrescritura.
    if (!Number.isInteger(body.version) || Number(body.version) <= 0)
      throw new ApiError(
        400,
        "BAD_REQUEST",
        "Envía la versión del equipo que muestra el detalle actualizado",
      );
    if (
      body.version !== item.version ||
      ["APLICADO", "OMITIDO"].includes(item.resultado ?? "")
    )
      throw new ApiError(
        409,
        "CONFLICT",
        `Ya lo marcó ${item.resultadoPorNombre || "otro soporte"}. Actualiza el detalle.`,
        { resultadoPorNombre: item.resultadoPorNombre, version: item.version },
      );
    if (!abierta(ticket))
      throw new ApiError(409, "CONFLICT", "La mantención ya terminó");
    const resultado = parseResultadoSolicitud(body.resultado);
    if (!resultado)
      throw new ApiError(400, "BAD_REQUEST", "Indica el resultado del equipo");
    const detalle = parseDetalle(body.detalle);
    assertDetalleSegunResultado(resultado, detalle);
    if (
      resultado !== "CON_FALLA" &&
      (await tx.ticket.findFirst({
        where: {
          tenantId: ticket.tenantId,
          solicitudItemOrigenId: itemId,
          estado: { notIn: [...ESTADOS_TICKET_TERMINALES] },
        },
      }))
    ) {
      throw new ApiError(
        409,
        "CONFLICT",
        "Este equipo tiene una falla enlazada abierta; ciérrala antes de cambiar su resultado",
      );
    }
    const estado = estadoItemPorResultado(resultado);
    const nombre = await autorNombre(tx, principal);
    const cas = await tx.ticketEquipoItem.updateMany({
      where: { tenantId: ticket.tenantId, id: itemId, version: item.version },
      data: {
        resultado,
        detalle,
        estado,
        fechaResolucion: estado === "REPARADO" ? new Date() : null,
        resultadoPorId: principal.id,
        resultadoPorNombre: nombre,
        version: { increment: 1 },
      },
    });
    if (cas.count !== 1)
      throw new ApiError(
        409,
        "CONFLICT",
        "Otro soporte marcó este equipo; actualiza el detalle",
      );
    const fresh = await tx.ticket.findUniqueOrThrow({
      where: { id: ticket.id },
      include: programadaInclude,
    });
    const resuelta =
      evaluarCierreSolicitud(fresh.itemsEquipo).bloqueados.length === 0;
    let updated: Programada;
    const extra: DomainEventDraft[] = [
      {
        aggregateType: AggregateType.TICKET_ITEM,
        aggregateId: String(itemId),
        aggregateVersion: item.version + 1,
        type: DomainEventType.TicketItemChanged,
        changeKinds: ["result"],
        beforeScopes: ticketScopes(ticket),
        afterScopes: ticketScopes(ticket),
        queryKeys: ticketItemQueryKeys(ticket.tenantId, ticket.id),
        payload: { itemId, resultado, resultadoPorNombre: nombre },
      },
    ];
    if (resuelta) {
      const cierre = await cerrar(tx, principal, fresh, "", true);
      updated = cierre.ticket;
      extra.push(cierre.event);
    } else updated = await cambiar(tx, fresh, { estado: "EN_REVISION" });
    await evento(
      tx,
      context,
      principal,
      ticket,
      updated,
      resuelta ? "closed" : "status",
      extra,
    );
    return successOutcome(
      {
        item: await tx.ticketEquipoItem.findUniqueOrThrow({
          where: { id: itemId },
        }),
        ticket: updated,
      },
      context.meta,
    );
  });
}
