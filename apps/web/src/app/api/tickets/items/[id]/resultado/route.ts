import { ESTADOS_TICKET_TERMINALES } from "@/lib/tickets/estados";
import { assertSolicitudNoConvertida } from '@/lib/api/solicitud-conversion';
import { marcarProgramada } from '@/lib/api/mantencion-programada';
import { NextRequest } from 'next/server';
import { EstadoTicket, PrincipalKind, ResultadoSolicitud } from '@prisma/client';
import { withIdempotency } from '@/lib/api/idempotency';
import { ApiError, jsonError, successOutcome, toApiError } from '@/lib/api/rest';
import { numericId } from '@/lib/api/ticket-command';
import {
  assertDetalleSegunResultado, esSolicitud, estadoItemPorResultado,
  evaluarCierreSolicitud, parseDetalle, parseResultadoSolicitud,
} from '@/lib/api/solicitud-command';
import {
  AggregateType, DomainEventType, type DomainEventDraft, actorFromPrincipal, emitDomainEvents,
  ticketItemQueryKeys, ticketQueryKeys, ticketScopes,
} from '@/lib/api/realtime-events';
import { authorize, requireTenant } from '@/lib/auth/authorize';
import { authenticateRequest } from '@/lib/auth/session';

/**
 * Marca cómo quedó un equipo de una SOLICITUD: APLICADO, CON_FALLA, OMITIDO, o
 * de vuelta a PENDIENTE para reintentarlo con otra versión o método.
 *
 * Nunca toca el `estadoTecnico` del equipo, ni siquiera con CON_FALLA: pedir
 * una instalación no es reportar una avería, y lo que sí la reporta es la ruta
 * hermana `falla` (abrir una falla enlazada desde ese equipo).
 *
 * Que unos equipos queden CON_FALLA no cierra ni cancela la solicitud: el
 * ticket vuelve a EN_REVISION y queda abierto con esos equipos a la vista.
 */
export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const principal = await authenticateRequest(req);
    const itemId = numericId(params.id, 'Item ID');
    const body = await req.json().catch(() => ({}));
    return withIdempotency({ request: req, routeId: 'ticket.item.result', principalKind: PrincipalKind.USER, principalId: principal.id, body,
      execute: async (tx, context) => {
        const tenantId = requireTenant(principal);
        const resultado = parseResultadoSolicitud(body.resultado);
        if (!resultado) throw new ApiError(400, 'BAD_REQUEST', 'Debes indicar el resultado del equipo');
        const detalle = parseDetalle(body.detalle);
        assertDetalleSegunResultado(resultado, detalle);

        const item = await tx.ticketEquipoItem.findUnique({ where: { id: itemId }, include: { ticket: true } });
        if (!item) throw new ApiError(404, 'NOT_FOUND', 'Item no encontrado');
        if (item.ticket.mantencionProgramada) return marcarProgramada(tx, context, principal, itemId, body);
        const solicitud = esSolicitud(item.ticket);
        // Ejecutar una solicitud es solo del soporte asignado: ni el admin ni
        // el docente que la pidió marcan resultados. El `authorize()` va antes
        // de la comprobación del tipo para que un ticket de otro tenant siga
        // saliendo 404 y no un 409 que delataría que existe (ver
        // loadTicketForTypedCommand).
        authorize(principal, solicitud ? 'SOLICITUD_EXECUTE' : 'TICKET_REPAIR', item.ticket);
        await assertSolicitudNoConvertida(tx, item.ticket);
        if (!solicitud) {
          throw new ApiError(409, 'CONFLICT', 'Solo los equipos de una solicitud llevan resultado');
        }
        if (!['PENDIENTE', 'EN_REVISION', 'REPARADO'].includes(item.ticket.estado)) {
          throw new ApiError(409, 'CONFLICT', 'La solicitud no admite cambios desde su estado actual', {
            estadoActual: item.ticket.estado,
          });
        }
        // Volver a PENDIENTE un equipo que ya tiene una falla enlazada abierta
        // dejaría la falla huérfana de su motivo: primero se cierra la falla.
        if (resultado !== ResultadoSolicitud.CON_FALLA) {
          const fallaAbierta = await tx.ticket.findFirst({
            where: { tenantId, solicitudItemOrigenId: itemId, estado: { notIn: [...ESTADOS_TICKET_TERMINALES] } },
            select: { id: true },
          });
          if (fallaAbierta) {
            throw new ApiError(409, 'CONFLICT', 'Este equipo tiene una falla enlazada abierta: ciérrala antes de cambiar su resultado', {
              fallaTicketId: fallaAbierta.id,
            });
          }
        }

        const estadoItem = estadoItemPorResultado(resultado);
        const resuelto = estadoItem === EstadoTicket.REPARADO;
        const itemCas = await tx.ticketEquipoItem.updateMany({
          where: { tenantId, id: itemId, version: item.version },
          data: {
            resultado,
            detalle,
            estado: estadoItem,
            fechaResolucion: resuelto ? new Date() : null,
            version: { increment: 1 },
          },
        });
        if (itemCas.count !== 1) throw new ApiError(409, 'CONFLICT', 'El item fue modificado por otra operacion, reintente');
        const updatedItem = await tx.ticketEquipoItem.findUniqueOrThrow({ where: { tenantId_id: { tenantId, id: itemId } } });

        // El estado del ticket sale de los resultados de todos sus equipos, no
        // de este solo: REPARADO (listo para cerrar) cuando no queda ninguno
        // PENDIENTE ni CON_FALLA, y EN_REVISION mientras quede alguno. Se
        // recalcula entero en vez de transicionar paso a paso porque un
        // resultado puede volver atrás (reintentar deja el equipo en PENDIENTE).
        const items = await tx.ticketEquipoItem.findMany({
          where: { tenantId, ticketId: item.ticketId },
          select: { id: true, equipoId: true, resultado: true },
        });
        const { bloqueados } = evaluarCierreSolicitud(items);
        const estadoTicket = bloqueados.length ? EstadoTicket.EN_REVISION : EstadoTicket.REPARADO;
        let ticket = item.ticket;
        if (ticket.estado !== estadoTicket) {
          const ticketCas = await tx.ticket.updateMany({
            where: { tenantId, id: item.ticketId, version: ticket.version },
            data: { estado: estadoTicket, version: { increment: 1 } },
          });
          if (ticketCas.count !== 1) throw new ApiError(409, 'CONFLICT', 'La solicitud fue modificada por otra operacion, reintente');
          ticket = await tx.ticket.findUniqueOrThrow({ where: { tenantId_id: { tenantId, id: item.ticketId } } });
        }

        const ticketScopeSet = ticketScopes(ticket);
        const events: DomainEventDraft[] = [{
          aggregateType: AggregateType.TICKET_ITEM, aggregateId: String(updatedItem.id), aggregateVersion: updatedItem.version,
          type: DomainEventType.TicketItemChanged, changeKinds: ['result'],
          beforeScopes: ticketScopeSet, afterScopes: ticketScopeSet,
          queryKeys: ticketItemQueryKeys(tenantId, item.ticketId),
          payload: { itemId: updatedItem.id, resultado: updatedItem.resultado, estado: updatedItem.estado },
        }];
        if (ticket.estado !== item.ticket.estado) {
          events.push({
            aggregateType: AggregateType.TICKET, aggregateId: String(ticket.id), aggregateVersion: ticket.version,
            type: DomainEventType.TicketChanged, changeKinds: ['status'],
            beforeScopes: ticketScopeSet, afterScopes: ticketScopeSet,
            queryKeys: ticketQueryKeys(tenantId, ticket), payload: { ticketId: ticket.id, estado: ticket.estado },
          });
        }
        await emitDomainEvents(tx, tenantId, context, actorFromPrincipal(principal), events);

        return successOutcome({ item: updatedItem, ticket }, context.meta);
      } });
  } catch (error) { return jsonError(toApiError(error)); }
}
