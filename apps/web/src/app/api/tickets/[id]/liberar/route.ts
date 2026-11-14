import { NextRequest } from 'next/server';
import { PrincipalKind } from '@prisma/client';
import { withIdempotency } from '@/lib/api/idempotency';
import { ApiError, jsonError, successOutcome, toApiError } from '@/lib/api/rest';
import { loadTicketForCommand, numericId, principalName, displayNameFor } from '@/lib/api/ticket-command';
import { AggregateType, DomainEventType, actorFromPrincipal, emitDomainEvents, ticketQueryKeys, ticketScopes } from '@/lib/api/realtime-events';
import { requireTenant } from '@/lib/auth/authorize';
import { authenticateRequest } from '@/lib/auth/session';

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const principal = await authenticateRequest(req);
    const ticketId = numericId(params.id, 'Ticket ID');
    return withIdempotency({ request: req, routeId: 'ticket.release', principalKind: PrincipalKind.USER,
      principalId: principal.id, body: {}, execute: async (tx, context) => {
        const tenantId = requireTenant(principal);
        const ticket = await loadTicketForCommand(tx, principal, ticketId, 'TICKET_RELEASE');
        if (!ticket.asignadoA) throw new ApiError(409, 'CONFLICT', 'El ticket no esta asignado');
        if (!['PENDIENTE', 'EN_REVISION'].includes(ticket.estado)) {
          throw new ApiError(409, 'CONFLICT', 'El ticket no admite liberacion', { estadoActual: ticket.estado });
        }
        const previousAssignee = ticket.asignadoA;
        const cas = await tx.ticket.updateMany({
          where: { tenantId, id: ticket.id, version: ticket.version },
          data: { asignadoA: null, asignadoANombre: null, estado: 'PENDIENTE', version: { increment: 1 } },
        });
        if (cas.count !== 1) throw new ApiError(409, 'CONFLICT', 'El ticket fue modificado por otra operacion, reintente');
        const updated = await tx.ticket.findUniqueOrThrow({ where: { tenantId_id: { tenantId, id: ticket.id } } });
        await tx.comentarioTicket.create({ data: { tenantId, ticketId, autorId: principal.id,
          autorNombre: await displayNameFor(tx, principal), autorTipo: 'SOPORTE_TECNICO', mensaje: `${await displayNameFor(tx, principal)} liberó este ticket.`, esSistema: true } });

        // Before-scopes keep the previous assignee U(old) so they still learn the release; after drops it per the matrix.
        await emitDomainEvents(tx, tenantId, context, actorFromPrincipal(principal), [{
          aggregateType: AggregateType.TICKET,
          aggregateId: String(ticket.id),
          aggregateVersion: updated.version,
          type: DomainEventType.TicketChanged,
          changeKinds: ['released'],
          beforeScopes: ticketScopes({ ...ticket, asignadoA: previousAssignee }),
          afterScopes: ticketScopes(updated),
          queryKeys: ticketQueryKeys(tenantId, { ...updated, asignadoA: previousAssignee }),
          payload: { ticketId: ticket.id, estado: updated.estado },
        }]);

        return successOutcome({ ticket: updated }, context.meta);
      } });
  } catch (error) { return jsonError(toApiError(error)); }
}
