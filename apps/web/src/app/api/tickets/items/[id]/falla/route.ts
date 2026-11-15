import { ticketMutationSnapshot } from '@/lib/api/ticket-mutation-snapshot';
import { ESTADOS_TICKET_TERMINALES, esTicketCerrado } from "@/lib/tickets/estados";
import { assertSolicitudNoConvertida } from '@/lib/api/solicitud-conversion';
import { atomico } from '@/lib/api/mantencion-programada';
import { autorNombre } from '@/lib/api/maintenance-command';
import { NextRequest } from 'next/server';
import { PrincipalKind, ResultadoSolicitud } from '@prisma/client';
import { withIdempotency } from '@/lib/api/idempotency';
import { ApiError, jsonError, successOutcome, toApiError } from '@/lib/api/rest';
import { numericId, principalName } from '@/lib/api/ticket-command';
import { parsePrioridad } from '@/lib/api/ticket-clasificacion';
import { esSolicitud } from '@/lib/api/solicitud-command';
import { spaceCredentialId, spaceRefOf } from '@/lib/api/equipment-command';
import {
  AggregateType, DomainEventType, type DomainEventDraft, actorFromPrincipal, emitDomainEvents,
  equipmentQueryKeys, equipmentScopes, scopes, ticketItemQueryKeys, ticketQueryKeys, ticketScopes,
  supportFcmTargetsForUser,
} from '@/lib/api/realtime-events';
import { authorize, requireTenant } from '@/lib/auth/authorize';
import { authenticateRequest } from '@/lib/auth/session';

/**
 * Abre una falla enlazada desde un equipo de una solicitud que quedó
 * CON_FALLA. Es el único camino por el que una solicitud llega a mover el
 * `estadoTecnico` de un equipo, y lo mueve la falla nueva, no la solicitud:
 * ahí sí algo se rompió, así que el equipo pasa a FALLA_REPORTADA y entra al
 * flujo normal de reparación.
 *
 * La falla nace a nombre de quien pidió la solicitud (para que la conversación
 * siga siendo entre ese docente y el soporte asignado) y con el mismo soporte
 * asignado que la solicitud, si tenía uno.
 *
 * No pasa por `POST /api/tickets`: esa ruta es de la credencial docente y
 * rechazaría el equipo por tener un ticket activo — justamente la solicitud
 * desde la que se está abriendo.
 */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const principal = await authenticateRequest(req);
    const itemId = numericId(params.id, 'Item ID');
    const body = await req.json().catch(() => ({}));
    return withIdempotency({ request: req, routeId: 'ticket.item.linkFailure', principalKind: PrincipalKind.USER, principalId: principal.id, body,
      execute: async (tx, context) => atomico(tx, async () => {
        const tenantId = requireTenant(principal);
        const descripcion = typeof body.descripcion === 'string' ? body.descripcion.trim() : '';
        if (!descripcion) throw new ApiError(400, 'BAD_REQUEST', 'Describe la falla que encontraste en el equipo');
        const prioridad = parsePrioridad(body.prioridad);
        const tipoFallaId = body.tipoFallaId === undefined || body.tipoFallaId === null ? null : Number(body.tipoFallaId);
        if (tipoFallaId !== null && (!Number.isInteger(tipoFallaId) || tipoFallaId <= 0)) {
          throw new ApiError(400, 'BAD_REQUEST', 'tipoFallaId invalido');
        }

        const item = await tx.ticketEquipoItem.findUnique({
          where: { id: itemId },
          include: {
            ticket: { include: { asignaciones: true } },
            equipo: { include: { laboratorio: { select: { pisoId: true } }, aula: { select: { pisoId: true } } } },
          },
        });
        if (!item) throw new ApiError(404, 'NOT_FOUND', 'Item no encontrado');
        const esDeSolicitud = esSolicitud(item.ticket) || item.ticket.mantencionProgramada;
        // Igual que marcar un resultado: abrir la falla enlazada es parte de
        // ejecutar la solicitud, así que es solo del soporte asignado. El
        // `authorize()` va antes de la comprobación del tipo para no delatar un
        // ticket de otro tenant (ver loadTicketForTypedCommand).
        authorize(principal, esDeSolicitud ? 'SOLICITUD_EXECUTE' : 'TICKET_REPAIR', item.ticket);
        await assertSolicitudNoConvertida(tx, item.ticket);
        if (!esDeSolicitud) {
          throw new ApiError(409, 'CONFLICT', 'Solo se abre una falla enlazada desde un equipo de una solicitud');
        }
        if (item.resultado !== ResultadoSolicitud.CON_FALLA) {
          throw new ApiError(409, 'CONFLICT', 'El equipo tiene que estar marcado CON_FALLA para abrirle una falla', {
            resultado: item.resultado,
          });
        }
        if (esTicketCerrado(item.ticket.estado)) {
          throw new ApiError(409, 'CONFLICT', 'La solicitud ya esta cerrada');
        }
        if (tipoFallaId !== null) {
          const tipoFalla = await tx.tipoFalla.findFirst({
            where: { tenantId, id: tipoFallaId },
            select: { id: true, nombre: true, tipoReporte: true },
          });
          if (!tipoFalla) throw new ApiError(404, 'NOT_FOUND', 'Tipo de falla no encontrado');
          if (tipoFalla.tipoReporte !== 'FALLA') {
            throw new ApiError(400, 'BAD_REQUEST', `${tipoFalla.nombre} no corresponde a un reporte de tipo FALLA`, {
              tiposFallaIncompatibles: [tipoFalla.id],
            });
          }
        }
        // Una sola falla abierta por equipo: la segunda sería el mismo problema
        // contado dos veces. Las ya cerradas no estorban (se puede reintentar,
        // volver a fallar y abrir otra).
        const yaAbierta = await tx.ticket.findFirst({
          where: { tenantId, solicitudItemOrigenId: itemId, estado: { notIn: [...ESTADOS_TICKET_TERMINALES] } },
          select: { id: true },
        });
        if (yaAbierta) {
          throw new ApiError(409, 'CONFLICT', 'Este equipo ya tiene una falla enlazada abierta', { fallaTicketId: yaAbierta.id });
        }
        // Mismo criterio que POST /api/tickets: una falla abierta ocupa el
        // equipo, una solicitud no (por eso se excluyen las solicitudes, entre
        // ellas la que origina esta falla).
        const conflicto = await tx.ticketEquipoItem.findFirst({
          where: {
            tenantId, equipoId: item.equipoId,
            ticket: { estado: { notIn: [...ESTADOS_TICKET_TERMINALES] }, tipo: { not: 'SOLICITUD' }, mantencionProgramada: false },
          },
          select: { ticket: { select: { id: true, estado: true } } },
        });
        if (conflicto) {
          throw new ApiError(409, 'EQUIPO_CON_TICKET_ACTIVO', 'El equipo ya tiene un ticket activo', {
            equipos: [{ equipoId: item.equipoId, ticketId: conflicto.ticket.id, estado: conflicto.ticket.estado, editable: false }],
          });
        }

        const falla = await tx.ticket.create({
          data: {
            tenantId,
            titulo: `Falla al ejecutar ${item.ticket.mantencionProgramada ? "la mantención" : "la solicitud"} #${item.ticketId}`,
            descripcion,
            tipo: 'FALLA',
            ...(prioridad ? { prioridad } : {}),
            // A nombre de quien pidió la solicitud, para que siga siendo su
            // conversación con el soporte asignado.
            reportadoPor: item.ticket.reportadoPor,
            reportadoPorNombre: item.ticket.reportadoPorNombre,
            asignadoA: item.ticket.mantencionProgramada ? principal.id : item.ticket.asignadoA,
            asignadoANombre: item.ticket.mantencionProgramada ? await autorNombre(tx, principal) : item.ticket.asignadoANombre,
            laboratorioId: item.equipo.laboratorioId,
            aulaId: item.equipo.aulaId,
            solicitudItemOrigenId: itemId,
            itemsEquipo: {
              create: [{
                equipoId: item.equipoId,
                tipoFallaId,
                descripcionFalla: descripcion,
                descripcionFallaOriginal: descripcion,
              }],
            },
          },
          include: { itemsEquipo: true },
        });

        const equipoCas = await tx.equipo.updateMany({
          where: { tenantId, id: item.equipoId, version: item.equipo.version },
          data: { estadoTecnico: 'FALLA_REPORTADA', version: { increment: 1 } },
        });
        if (equipoCas.count !== 1) throw new ApiError(409, 'CONFLICT', 'El equipo fue modificado por otra operacion, reintente');
        const updatedEquipo = await tx.equipo.findUniqueOrThrow({
          where: { tenantId_id: { tenantId, id: item.equipoId } },
          include: { laboratorio: { select: { pisoId: true } }, aula: { select: { pisoId: true } } },
        });
        await tx.historialEquipo.create({
          data: {
            tenantId, equipoId: item.equipoId, accion: 'CAMBIO_ESTADO_TECNICO',
            detalle: `Falla #${falla.id} abierta desde la solicitud #${item.ticketId}`,
            responsable: principalName(principal),
            estadoTecnicoAnterior: item.equipo.estadoTecnico, estadoTecnicoNuevo: 'FALLA_REPORTADA',
          },
        });

        // La solicitud no cambia de estado (sigue abierta, con el equipo
        // CON_FALLA), pero su detalle tiene que mostrar el enlace a la falla
        // nueva. El bump de version es lo que le da un aggregateVersion propio
        // al evento que refresca ese detalle.
        const solicitudCas = await tx.ticket.updateMany({
          where: { tenantId, id: item.ticketId, version: item.ticket.version },
          data: { version: { increment: 1 } },
        });
        if (solicitudCas.count !== 1) throw new ApiError(409, 'CONFLICT', 'La solicitud fue modificada por otra operacion, reintente');
        const solicitud = await tx.ticket.findUniqueOrThrow({ where: { tenantId_id: { tenantId, id: item.ticketId } } });

        // El docente de la sala es quien puede ver y reportar todos los equipos
        // del espacio, no solo el que porta su credencial: equipmentScopes()
        // por si sola nunca lo alcanzaria.
        const spaceCredId = await spaceCredentialId(tx, tenantId, spaceRefOf(item.equipo));
        const equipmentScopesFor = [...equipmentScopes(updatedEquipo), ...(spaceCredId ? [scopes.credential(spaceCredId)] : [])];
        const fallaScopes = ticketScopes(falla);
        const solicitudConAsignaciones = { ...solicitud, asignaciones: item.ticket.asignaciones };
        const solicitudScopes = ticketScopes(solicitudConAsignaciones);
        const events: DomainEventDraft[] = [
          {
            aggregateType: AggregateType.TICKET, aggregateId: String(falla.id), aggregateVersion: falla.version,
            type: DomainEventType.TicketChanged, changeKinds: ['created'],
            beforeScopes: [], afterScopes: fallaScopes,
            queryKeys: ticketQueryKeys(tenantId, falla), payload: { ticket: falla },
            // La falla nace asignada al mismo soporte que la solicitud; si la
            // solicitud estaba sin asignar no hay a quien avisar por FCM
            // todavia (la toma quien quiera desde el tablero).
            fcmTargets: falla.asignadoA ? await supportFcmTargetsForUser(tx, tenantId, falla.asignadoA, 15 * 60 * 1000) : [],
          },
          ...falla.itemsEquipo.map((it): DomainEventDraft => ({
            aggregateType: AggregateType.TICKET_ITEM, aggregateId: String(it.id), aggregateVersion: it.version,
            type: DomainEventType.TicketItemChanged, changeKinds: ['created'],
            beforeScopes: [], afterScopes: fallaScopes,
            queryKeys: ticketItemQueryKeys(tenantId, falla.id), payload: { item: it },
          })),
          {
            aggregateType: AggregateType.TICKET, aggregateId: String(solicitud.id), aggregateVersion: solicitud.version,
            type: DomainEventType.TicketChanged, changeKinds: ['updated'],
            beforeScopes: solicitudScopes, afterScopes: solicitudScopes,
            queryKeys: ticketQueryKeys(tenantId, solicitudConAsignaciones), payload: { ticketId: solicitud.id, fallaTicketId: falla.id },
          },
          {
            aggregateType: AggregateType.EQUIPMENT, aggregateId: String(updatedEquipo.id), aggregateVersion: updatedEquipo.version,
            type: DomainEventType.EquipmentChanged, changeKinds: ['status'],
            beforeScopes: equipmentScopesFor, afterScopes: equipmentScopesFor,
            queryKeys: equipmentQueryKeys(tenantId, updatedEquipo),
            payload: { equipoId: updatedEquipo.id, estadoTecnico: updatedEquipo.estadoTecnico },
          },
        ];
        await emitDomainEvents(tx, tenantId, context, actorFromPrincipal(principal), events);

        return successOutcome({
          falla,
          solicitud,
          ticket: await ticketMutationSnapshot(tx, tenantId, solicitud.id),
        }, context.meta, 201);
      }) });
  } catch (error) { return jsonError(toApiError(error)); }
}
