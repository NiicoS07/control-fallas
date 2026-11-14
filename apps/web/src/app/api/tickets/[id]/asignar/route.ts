import { NextRequest } from 'next/server';
import { AggregateType, DomainEventType, EventActorKind, PrincipalKind } from '@prisma/client';
import { appendDomainEvents, type EventScope } from '@control-fallas/realtime-server';
import { withIdempotency } from '@/lib/api/idempotency';
import { ApiError, jsonError, successOutcome, toApiError } from '@/lib/api/rest';
import { assertTicketState, loadTicketForCommand, numericId, displayNameFor, principalName } from '@/lib/api/ticket-command';
import { requireTenant } from '@/lib/auth/authorize';
import { authenticateRequest } from '@/lib/auth/session';

const roleAdmin = (): EventScope => ({ family: 'automatic', roomType: 'role', role: 'admin' });
const roleSupport = (): EventScope => ({ family: 'automatic', roomType: 'role', role: 'support' });
const userScope = (id: string): EventScope => ({ family: 'automatic', roomType: 'identity', principalType: 'user', principalId: id });
const credentialScope = (id: string): EventScope => ({ family: 'automatic', roomType: 'identity', principalType: 'credential', principalId: id });
const ticketsList = (): EventScope => ({ family: 'subscribe', scopeType: 'tickets' });
const ticketScope = (id: number): EventScope => ({ family: 'subscribe', scopeType: 'ticket', resourceId: String(id) });
const qk = (tenantId: string, key: string) => `tenant:${tenantId}:${key}`;

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const principal = await authenticateRequest(req);
    if (principal.kind !== 'USER') throw new ApiError(403, 'FORBIDDEN', 'Operacion no autorizada');
    const ticketId = numericId(params.id, 'Ticket ID');
    return withIdempotency({
      request: req, routeId: 'ticket.assign', principalKind: PrincipalKind.USER,
      principalId: principal.id, body: {},
      execute: async (tx, context) => {
        // tenantId is derived exclusively from the authenticated principal, never
        // from body/params/the loaded ticket row.
        const tenantId = requireTenant(principal);
        if (principal.role !== 'SOPORTE_TECNICO') {
          throw new ApiError(403, 'FORBIDDEN', 'Solo soporte tecnico puede tomar tickets');
        }
        const ticket = await loadTicketForCommand(tx, principal, ticketId, 'TICKET_ASSIGN');
        assertTicketState(ticket.estado, ['PENDIENTE', 'EN_REVISION'], 'El ticket no admite asignacion');
        if (ticket.asignadoA && ticket.asignadoA !== principal.id) {
          throw new ApiError(409, 'CONFLICT', 'El ticket ya fue asignado');
        }

        // Tenant-match validation of the referenced assignee (the new U(assignee))
        // inside the same Serializable transaction, before any write commits.
        const assignee = await tx.usuario.findUnique({
          where: { tenantId_id: { tenantId, id: principal.id } },
          select: { id: true, activo: true, rol: true },
        });
        if (!assignee || !assignee.activo || assignee.rol !== 'SOPORTE_TECNICO') {
          throw new ApiError(403, 'FORBIDDEN', 'Operacion no autorizada');
        }

        const alreadyAssigned = ticket.asignadoA === principal.id;
        const wasUnassigned = !ticket.asignadoA;
        if (alreadyAssigned) {
          return successOutcome({ ticket, alreadyAssigned: true }, context.meta);
        }

        // CAS bump on the aggregate row: only commits if no concurrent writer
        // has already advanced Ticket.version past what we read.
        const cas = await tx.ticket.updateMany({
          where: { tenantId, id: ticket.id, version: ticket.version },
          data: {
            asignadoA: principal.id,
            asignadoANombre: await displayNameFor(tx, principal),
            estado: 'EN_REVISION',
            version: { increment: 1 },
          },
        });
        if (cas.count !== 1) {
          throw new ApiError(409, 'CONFLICT', 'El ticket fue modificado por otra operacion, reintente');
        }
        const updated = await tx.ticket.findUniqueOrThrow({
          where: { tenantId_id: { tenantId, id: ticket.id } },
        });

        if (wasUnassigned) {
          await tx.comentarioTicket.create({ data: {
            tenantId, ticketId, autorId: principal.id,
            autorNombre: await displayNameFor(tx, principal), autorTipo: 'SOPORTE_TECNICO',
            mensaje: `${await displayNameFor(tx, principal)} tomó este ticket.`, esSistema: true,
          }});
        }

        const ticketScopeBase: EventScope[] = [
          roleAdmin(),
          roleSupport(),
          ticketsList(),
          ticketScope(ticket.id),
          ...(ticket.reportadoPor ? [credentialScope(ticket.reportadoPor)] : []),
        ];

        const queryKeys = [
          qk(tenantId, 'tickets:list'),
          qk(tenantId, `tickets:detail:${ticket.id}`),
          qk(tenantId, `tickets:assigned:${principal.id}`),
          ...(ticket.reportadoPor ? [qk(tenantId, `tickets:mine:${ticket.reportadoPor}`)] : []),
        ];

        await appendDomainEvents(tx, {
          tenantId,
          commandId: context.commandId,
          correlationId: context.correlationId,
          actor: { kind: EventActorKind.USER, id: principal.id, role: principal.role },
          events: [
            {
              aggregateType: AggregateType.TICKET,
              aggregateId: String(ticket.id),
              aggregateVersion: updated.version,
              type: DomainEventType.TicketChanged,
              changeKinds: ['assigned'],
              beforeScopes: ticketScopeBase,
              afterScopes: [...ticketScopeBase, userScope(principal.id)],
              queryKeys,
              payload: { ticketId: ticket.id, asignadoA: principal.id, estado: updated.estado },
            },
          ],
        });

        return successOutcome({ ticket: updated, alreadyAssigned }, context.meta);
      },
    });
  } catch (error) { return jsonError(toApiError(error)); }
}
