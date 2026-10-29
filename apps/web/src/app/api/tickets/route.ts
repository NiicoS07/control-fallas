import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { PrincipalKind } from '@prisma/client';
import { parsePrioridad, parseTipoReporte } from '@/lib/api/ticket-clasificacion';
import { withIdempotency } from '@/lib/api/idempotency';
import { sameSpace, spaceRefOf } from '@/lib/api/equipment-command';
import { ApiError, jsonError, successOutcome, toApiError } from '@/lib/api/rest';
import { authorize } from '@/lib/auth/authorize';
import { authenticateRequest } from '@/lib/auth/session';
import {
  activeSupportFcmTargets,
  actorFromPrincipal,
  AggregateType,
  DomainEventDraft,
  DomainEventType,
  emitDomainEvents,
  equipmentQueryKeys,
  equipmentScopes,
  scopes,
  ticketItemQueryKeys,
  ticketQueryKeys,
  ticketScopes,
} from '@/lib/api/realtime-events';

const corsHeaders = {};

// OPTIONS handler for CORS preflight
export async function OPTIONS() {
  return NextResponse.json({}, { headers: corsHeaders });
}

// Mismo criterio que nombreEquipo() en las paginas de mantenciones: tipo +
// marca + modelo, con el codigo QR como desambiguador. Solo se usa para el
// detalle del 409 EQUIPO_CON_TICKET_ACTIVO (el docente ya ve la posicion en
// su propio mapa; esto es el respaldo cuando esa posicion no esta a mano).
function nombreEquipoParaConflicto(equipo: {
  id: number;
  codigoQR: string | null;
  tipo?: { nombre: string } | null;
  marca?: { nombre: string } | null;
  modelo?: { nombre: string } | null;
}): string {
  const partes = [equipo.tipo?.nombre, equipo.marca?.nombre, equipo.modelo?.nombre].filter(Boolean);
  const base = partes.length ? partes.join(' ') : `Equipo ${equipo.id}`;
  return equipo.codigoQR ? `${base} · ${equipo.codigoQR}` : base;
}

// POST /api/tickets - Crear un nuevo ticket de falla
export async function POST(req: NextRequest) {
  try {
    const principal = await authenticateRequest(req, { bearerOnly: true });
    if (principal.kind !== 'DESKTOP_CREDENTIAL') {
      throw new ApiError(403, 'FORBIDDEN', 'Solo una credencial docente puede reportar tickets');
    }
    authorize(principal, 'TICKET_CREATE', { tenantId: principal.tenantId });
    const body = (await req.json()) as {
      equipos?: Array<{ equipoId?: number; tipoFallaId?: number | null; descripcion?: string }>;
      titulo?: string;
      descripcionGeneral?: string;
      tipo?: string;
      prioridad?: string;
    };

    return withIdempotency({
      request: req,
      routeId: 'ticket.create',
      principalKind: PrincipalKind.DESKTOP_CREDENTIAL,
      principalId: principal.id,
      body,
      execute: async (tx, context) => {
        if (!Array.isArray(body.equipos) || body.equipos.length === 0) {
          throw new ApiError(400, 'BAD_REQUEST', 'Debes seleccionar al menos un equipo');
        }
        // `tipo` es obligatorio (RF039): clasificar el reporte es una decisión
        // del docente, no algo que la API pueda adivinar. Estamos en desarrollo
        // y no hay clientes sin actualizar, así que no existe un caso en que
        // falte legítimamente. La prioridad sí es opcional y cae en MEDIA.
        const tipo = parseTipoReporte(body.tipo);
        if (!tipo) throw new ApiError(400, 'BAD_REQUEST', 'Debes indicar si el reporte es una falla o una mantención');
        const prioridad = parsePrioridad(body.prioridad);
        const ids = body.equipos.map((item) => Number(item.equipoId));
        if (ids.some((id) => !Number.isInteger(id)) || new Set(ids).size !== ids.length) {
          throw new ApiError(400, 'BAD_REQUEST', 'Los equipoId deben ser enteros unicos');
        }
        const failureTypeIds = body.equipos
          .map((item) => item.tipoFallaId === null || item.tipoFallaId === undefined ? null : Number(item.tipoFallaId))
          .filter((id): id is number => id !== null);
        if (failureTypeIds.some((id) => !Number.isInteger(id))) {
          throw new ApiError(400, 'BAD_REQUEST', 'tipoFallaId invalido');
        }
        if (failureTypeIds.length) {
          const failureTypes = await tx.tipoFalla.findMany({
            where: { tenantId: principal.tenantId, id: { in: failureTypeIds } },
            select: { id: true, nombre: true, tipoReporte: true },
          });
          if (failureTypes.length !== new Set(failureTypeIds).size) {
            throw new ApiError(404, 'NOT_FOUND', 'Tipo de falla no encontrado');
          }
          // Un tipo de falla solo sirve para el tipo de reporte al que aplica
          // (RF018): nada de reportar "Mouse" como falla ni "Red" como mantención.
          const incompatible = failureTypes.filter((item) => item.tipoReporte !== tipo);
          if (incompatible.length) {
            throw new ApiError(
              400,
              'BAD_REQUEST',
              `Estos tipos no corresponden a un reporte de tipo ${tipo}: ${incompatible.map((item) => item.nombre).join(', ')}`,
              { tipo, tiposFallaIncompatibles: incompatible.map((item) => item.id) },
            );
          }
        }
        const [credential, ownEquipo, equipment] = await Promise.all([
          tx.credencialDocente.findUnique({ where: { id: principal.id } }),
          tx.equipo.findFirst({
            where: { tenantId: principal.tenantId, credencialDocenteId: principal.id },
            select: { laboratorioId: true, aulaId: true },
          }),
          tx.equipo.findMany({
            where: { tenantId: principal.tenantId, id: { in: ids } },
            include: {
              laboratorio: true,
              aula: true,
              tipo: { select: { nombre: true } },
              marca: { select: { nombre: true } },
              modelo: { select: { nombre: true } },
            },
          }),
        ]);
        if (!credential || equipment.length !== ids.length) {
          throw new ApiError(404, 'NOT_FOUND', 'Equipo no encontrado');
        }
        // One equipo per space carries the docente credential; that credential
        // reports failures for the whole space (lab/aula), not just its own
        // equipo.
        const ownSpace = ownEquipo ? spaceRefOf(ownEquipo) : null;
        // Sin espacio propio (sin equipo, o el equipo quedo sin
        // laboratorio/aula) no es "reporto equipos de otro espacio": es una
        // credencial huerfana, y el escritorio necesita distinguirla del
        // FORBIDDEN real para no mostrar un mensaje generico.
        if (!ownSpace) {
          throw new ApiError(403, 'CREDENCIAL_SIN_EQUIPO', 'Esta sala no tiene un equipo asignado. Avisa al administrador.');
        }
        if (equipment.some((item) => !sameSpace(spaceRefOf(item), ownSpace))) {
          throw new ApiError(403, 'FORBIDDEN', 'Solo puedes reportar equipos del espacio asignado a tu credencial');
        }
        // `equipoId: { in: ids }` ya viene acotado por tenant y, por la
        // comprobacion de arriba, al espacio de esta credencial: la lista de
        // conflictos nunca puede nombrar un ticket de otro tenant ni un equipo
        // que esta credencial no pueda reportar.
        const activeConflicts = await tx.ticketEquipoItem.findMany({
          where: {
            tenantId: principal.tenantId,
            equipoId: { in: ids },
            ticket: { estado: { notIn: ['CERRADO', 'CANCELADO'] } },
          },
          select: {
            equipoId: true,
            ticket: { select: { id: true, estado: true, reportadoPor: true, asignadoA: true } },
          },
          distinct: ['equipoId'],
        });
        if (activeConflicts.length > 0) {
          const equipoById = new Map(equipment.map((item) => [item.id, item]));
          throw new ApiError(
            409,
            'EQUIPO_CON_TICKET_ACTIVO',
            'Uno o mas equipos ya tienen un ticket activo',
            {
              equipos: activeConflicts.map((conflict) => {
                const eq = equipoById.get(conflict.equipoId);
                return {
                  equipoId: conflict.equipoId,
                  equipoNombre: eq ? nombreEquipoParaConflicto(eq) : `Equipo ${conflict.equipoId}`,
                  ticketId: conflict.ticket.id,
                  estado: conflict.ticket.estado,
                  // Misma condicion que TICKET_EDIT en authorize.ts: una
                  // credencial docente solo puede editar el ticket que ella
                  // misma reporto y que soporte todavia no tomo.
                  editable: conflict.ticket.reportadoPor === principal.id && !conflict.ticket.asignadoA,
                };
              }),
            },
          );
        }

        const first = equipment.find((item) => item.id === ids[0])!;
        const locationName = first.laboratorio?.nombre || first.aula?.nombre || 'Sin ubicacion';
        const title = body.titulo?.trim() || `Fallas en ${locationName}`;
        const reporterName = credential.descripcion || credential.username;
        const itemsById = new Map(body.equipos!.map((item) => [Number(item.equipoId), item]));
        const ticket = await tx.ticket.create({
          data: {
            tenantId: principal.tenantId,
            titulo: title,
            descripcion: body.descripcionGeneral?.trim() || null,
            tipo,
            ...(prioridad ? { prioridad } : {}),
            reportadoPor: principal.id,
            reportadoPorNombre: reporterName,
            laboratorioId: first.laboratorioId,
            aulaId: first.aulaId,
            itemsEquipo: {
              create: ids.map((id) => {
                const item = itemsById.get(id)!;
                const descripcion = item.descripcion?.trim() || 'Sin descripcion';
                return {
                  equipoId: id,
                  tipoFallaId: item.tipoFallaId || null,
                  descripcionFalla: descripcion,
                  descripcionFallaOriginal: descripcion,
                };
              }),
            },
          },
          include: { itemsEquipo: true },
        });
        const updatedEquipment = [];
        // Bloquea los equipos siempre en el mismo orden (id ascendente), no en
        // el orden que haya mandado el cliente ni el que devuelva el planner:
        // dos credenciales del mismo espacio pueden reportar equipos
        // solapados en orden distinto, y sin un orden fijo eso es un deadlock
        // clasico (40P01) esperando a pasar bajo concurrencia.
        const equipmentInLockOrder = [...equipment].sort((a, b) => a.id - b.id);
        for (const item of equipmentInLockOrder) {
          const bumped = await tx.equipo.update({
            where: { tenantId_id: { tenantId: principal.tenantId, id: item.id }, version: item.version },
            data: { estadoTecnico: 'FALLA_REPORTADA', version: { increment: 1 } },
          });
          updatedEquipment.push({ ...bumped, laboratorio: item.laboratorio, aula: item.aula });
        }
        await tx.historialEquipo.createMany({
          data: equipment.map((item) => ({
            tenantId: principal.tenantId,
            equipoId: item.id,
            accion: 'CAMBIO_ESTADO_TECNICO',
            detalle: `Falla reportada - Ticket #${ticket.id}`,
            responsable: reporterName,
            estadoTecnicoAnterior: item.estadoTecnico,
            estadoTecnicoNuevo: 'FALLA_REPORTADA',
          })),
        });

        const actor = actorFromPrincipal(principal);
        const drafts: DomainEventDraft[] = [
          {
            aggregateType: AggregateType.TICKET,
            aggregateId: String(ticket.id),
            aggregateVersion: ticket.version,
            type: DomainEventType.TicketChanged,
            changeKinds: ['created'],
            beforeScopes: [],
            afterScopes: ticketScopes(ticket),
            queryKeys: ticketQueryKeys(principal.tenantId, ticket),
            payload: { ticket },
            fcmTargets: await activeSupportFcmTargets(tx, principal.tenantId, 15 * 60 * 1000),
          },
          ...ticket.itemsEquipo.map((it): DomainEventDraft => ({
            aggregateType: AggregateType.TICKET_ITEM,
            aggregateId: String(it.id),
            aggregateVersion: it.version,
            type: DomainEventType.TicketItemChanged,
            changeKinds: ['created'],
            beforeScopes: [],
            afterScopes: [...ticketScopes(ticket)],
            queryKeys: ticketItemQueryKeys(principal.tenantId, ticket.id),
            payload: { item: it },
          })),
          ...updatedEquipment.map((eq): DomainEventDraft => ({
            aggregateType: AggregateType.EQUIPMENT,
            aggregateId: String(eq.id),
            aggregateVersion: eq.version,
            type: DomainEventType.EquipmentChanged,
            changeKinds: ['status'],
            // equipmentScopes() only routes to the equipo's own
            // credencialDocenteId, but a single docente credential reports on
            // every equipo in its space — already verified via sameSpace()
            // above — so it must hear about all of them here too.
            beforeScopes: [...equipmentScopes(eq), scopes.credential(principal.id)],
            afterScopes: [...equipmentScopes(eq), scopes.credential(principal.id)],
            queryKeys: equipmentQueryKeys(principal.tenantId, eq),
            payload: { equipo: eq },
          })),
        ];
        await emitDomainEvents(tx, principal.tenantId, context, actor, drafts);

        return successOutcome(ticket, context.meta, 201);
      },
    });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}

// GET /api/tickets - Obtener tickets (con filtros opcionales)
export async function GET(req: NextRequest) {
  try {
    const principal = await authenticateRequest(req);
    if (!principal.tenantId) throw new ApiError(403, 'FORBIDDEN', 'Operacion no autorizada');
    const { searchParams } = new URL(req.url);
    const ticketId = searchParams.get('ticketId');
    const estado = searchParams.get('estado');
    const equipoId = searchParams.get('equipoId');
    const laboratorioId = searchParams.get('laboratorioId');
    const asignadoA = searchParams.get('asignadoA');
    const search = searchParams.get('search');
    const reportadoPor = searchParams.get('reportadoPor');
    // RF039/RF043: filtros opcionales por clasificación. Un valor que no existe
    // es un 400, no un listado silenciosamente vacío.
    const tipo = parseTipoReporte(searchParams.get('tipo'));
    const prioridad = parsePrioridad(searchParams.get('prioridad'));

    const where: any = { tenantId: principal.tenantId };

    if (ticketId) {
      where.id = parseInt(ticketId);
    }

    if (estado) {
      where.estado = estado;
    }

    if (tipo) {
      where.tipo = tipo;
    }

    if (prioridad) {
      where.prioridad = prioridad;
    }

    if (laboratorioId) {
      where.laboratorioId = parseInt(laboratorioId);
    }

    if (principal.kind === 'DESKTOP_CREDENTIAL') {
      where.reportadoPor = principal.id;
    } else if (reportadoPor) {
      where.reportadoPor = reportadoPor;
    }

    if (asignadoA) {
      where.asignadoA = asignadoA;
    }

    if (equipoId) {
      where.itemsEquipo = {
        some: { equipoId: parseInt(equipoId) },
      };
    }

    if (search) {
      where.OR = [
        { titulo: { contains: search, mode: 'insensitive' } },
        { descripcion: { contains: search, mode: 'insensitive' } },
        { reportadoPorNombre: { contains: search, mode: 'insensitive' } },
        { asignadoANombre: { contains: search, mode: 'insensitive' } },
      ];
    }

    const tickets = await prisma.ticket.findMany({
      where,
      include: {
        itemsEquipo: {
          include: {
            equipo: {
              select: {
                id: true,
                codigoQR: true,
                descripcion: true,
                estadoOperativo: true,
                estadoTecnico: true,
                tipo: { select: { id: true, nombre: true } },
                marca: { select: { id: true, nombre: true } },
                modelo: { select: { id: true, nombre: true } },
              },
            },
            tipoFalla: { select: { id: true, nombre: true, descripcion: true } },
          },
        },
        comentarios: {
          select: {
            id: true,
            mensaje: true,
            autorId: true,
            autorNombre: true,
            autorTipo: true,
            leido: true,
            status: true,
            esSistema: true,
            createdAt: true,
          },
          orderBy: { createdAt: 'asc' },
        },
      },
      orderBy: { fechaReporte: 'desc' },
    });

    // Obtener laboratorios y aulas para enriquecer los datos
    const labIds = tickets.map(t => t.laboratorioId).filter((id): id is number => id !== null);
    const aulaIds = tickets.map(t => t.aulaId).filter((id): id is number => id !== null);

    const laboratorios = labIds.length > 0 ? await prisma.laboratorio.findMany({
      where: { tenantId: principal.tenantId, id: { in: labIds } },
      select: { id: true, nombre: true, numero: true },
    }) : [];

    const aulas = aulaIds.length > 0 ? await prisma.aula.findMany({
      where: { tenantId: principal.tenantId, id: { in: aulaIds } },
      select: { id: true, nombre: true, numero: true },
    }) : [];

    // Mapear laboratorios y aulas a objetos para acceso rápido
    const labMap = new Map(laboratorios.map(l => [l.id, l]));
    const aulaMap = new Map(aulas.map(a => [a.id, a]));

    // Enriquecer tickets con datos de laboratorio/aula
    const enrichedTickets = tickets.map(ticket => ({
      ...ticket,
      laboratorio: ticket.laboratorioId ? labMap.get(ticket.laboratorioId) : null,
      aula: ticket.aulaId ? aulaMap.get(ticket.aulaId) : null,
    }));

    return NextResponse.json(enrichedTickets, { headers: corsHeaders });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}
