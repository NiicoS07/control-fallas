import { NextRequest } from 'next/server';
import { PrincipalKind } from '@prisma/client';
import { withIdempotency } from '@/lib/api/idempotency';
import { ApiError, jsonError, successOutcome, toApiError } from '@/lib/api/rest';
import { loadTicketForCommand, numericId, principalName } from '@/lib/api/ticket-command';
import {
  AggregateType, DomainEventType, actorFromPrincipal, emitDomainEvents,
  ticketQueryKeys, ticketScopes,
} from '@/lib/api/realtime-events';
import { requireTenant } from '@/lib/auth/authorize';
import { authenticateRequest } from '@/lib/auth/session';

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const principal = await authenticateRequest(req);
    const ticketId = numericId(params.id, 'Ticket ID');
    const body = await req.json().catch(() => ({}));
    const comment = typeof body.comentario === 'string' ? body.comentario.trim() : typeof body.comment === 'string' ? body.comment.trim() : '';
    return withIdempotency({ request: req, routeId: 'ticket.close', principalKind: PrincipalKind.USER, principalId: principal.id, body,
      execute: async (tx, context) => {
        const tenantId = requireTenant(principal);
        const ticket = await loadTicketForCommand(tx, principal, ticketId, 'TICKET_CLOSE', true);
        if (ticket.estado !== 'REPARADO') {
          throw new ApiError(409, 'CONFLICT', 'El ticket no admite cierre desde su estado actual');
        }
        if (!ticket.itemsEquipo.length || ticket.itemsEquipo.some((item) => item.estado !== 'REPARADO')) {
          throw new ApiError(409, 'CONFLICT', 'Todos los equipos deben estar reparados');
        }
        const cas = await tx.ticket.updateMany({ where: { tenantId, id: ticketId, version: ticket.version }, data: { estado: 'CERRADO', fechaCierre: new Date(), version: { increment: 1 } } });
        if (cas.count !== 1) throw new ApiError(409, 'CONFLICT', 'El ticket fue modificado por otra operacion, reintente');
        const updated = await tx.ticket.findUniqueOrThrow({ where: { tenantId_id: { tenantId, id: ticketId } } });
        if (comment) await tx.comentarioTicket.create({ data: { tenantId, ticketId, autorId: principal.id,
          autorNombre: principalName(principal), autorTipo: 'SOPORTE_TECNICO', mensaje: `[Cierre] ${comment}`, esSistema: true } });

        // Every equipo was already normalized back to OK by mark_resolved
        // (ticket.item.update); close only changes the Ticket aggregate and
        // never mutates or emits for Item/Equipment.
        const ticketScopeSet = ticketScopes(updated);
        const events = [{
          aggregateType: AggregateType.TICKET, aggregateId: String(updated.id), aggregateVersion: updated.version,
          type: DomainEventType.TicketChanged, changeKinds: ['closed'],
          beforeScopes: ticketScopeSet, afterScopes: ticketScopeSet,
          queryKeys: ticketQueryKeys(tenantId, updated), payload: { ticketId: updated.id, estado: updated.estado },
        }];
        await emitDomainEvents(tx, tenantId, context, actorFromPrincipal(principal), events);

        return successOutcome({ ticket: updated }, context.meta);
      } });
  } catch (error) { return jsonError(toApiError(error)); }
}
