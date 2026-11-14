import { esTicketCerrado } from "@/lib/tickets/estados";
import { NextRequest } from 'next/server';
import { PrincipalKind } from '@prisma/client';
import { withIdempotency } from '@/lib/api/idempotency';
import { ApiError, jsonError, successOutcome, toApiError } from '@/lib/api/rest';
import {
  AggregateType, DomainEventType, actorFromPrincipal, emitDomainEvents,
  ticketQueryKeys, ticketScopes,
} from '@/lib/api/realtime-events';
import { parsePrioridad } from '@/lib/api/ticket-clasificacion';
import { loadTicketForCommand, numericId, principalName } from '@/lib/api/ticket-command';
import { requireTenant } from '@/lib/auth/authorize';
import { authenticateRequest } from '@/lib/auth/session';

/**
 * PATCH /api/tickets/[id]/prioridad — cambia la prioridad de un ticket ya
 * creado (RF043). Va en su propia ruta y no dentro de `editar` porque `editar`
 * lo usa el docente para corregir su propio reporte, mientras que repriorizar
 * es trabajo de soporte/admin sobre un ticket que ya está en curso.
 */
export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const principal = await authenticateRequest(req);
    if (principal.kind !== 'USER') throw new ApiError(403, 'FORBIDDEN', 'Operacion no autorizada');
    const ticketId = numericId(params.id, 'Ticket ID');
    const body = await req.json().catch(() => ({}));
    return withIdempotency({
      request: req, routeId: 'ticket.prioritize', principalKind: PrincipalKind.USER,
      principalId: principal.id, body,
      execute: async (tx, context) => {
        const tenantId = requireTenant(principal);
        const prioridad = parsePrioridad(body.prioridad);
        if (!prioridad) throw new ApiError(400, 'BAD_REQUEST', 'Debes indicar la prioridad');
        const ticket = await loadTicketForCommand(tx, principal, ticketId, 'SUPPORT_OR_ADMIN');
        if (esTicketCerrado(ticket.estado)) {
          throw new ApiError(409, 'CONFLICT', 'El ticket no admite cambios de prioridad');
        }
        // La respuesta tiene la misma forma en los dos caminos. `loadTicketForCommand`
        // trae el ticket con `itemsEquipo`, así que el no-op se vuelve a leer con
        // la misma consulta que el cambio: si no, el endpoint devolvería dos
        // formas distintas según si hubo cambio.
        const leerTicket = () => tx.ticket.findUniqueOrThrow({
          where: { tenantId_id: { tenantId, id: ticket.id } },
        });
        if (ticket.prioridad === prioridad) {
          return successOutcome({ ticket: await leerTicket(), sinCambios: true }, context.meta);
        }

        const cas = await tx.ticket.updateMany({
          where: { tenantId, id: ticket.id, version: ticket.version },
          data: { prioridad, version: { increment: 1 } },
        });
        if (cas.count !== 1) {
          throw new ApiError(409, 'CONFLICT', 'El ticket fue modificado por otra operacion, reintente');
        }
        const updated = await leerTicket();

        // `withIdempotency` ya deja una fila genérica por comando; esta guarda
        // el antes/después, que es lo que se quiere poder auditar.
        await tx.auditLog.create({
          data: {
            tenantId, accion: 'ACTUALIZAR', entidad: 'Ticket', entidadId: String(ticket.id),
            usuarioId: principal.id, usuarioNombre: principalName(principal), usuarioTipo: principal.role,
            descripcion: `Prioridad del ticket #${ticket.id}: ${ticket.prioridad} -> ${prioridad}`,
            metadata: { prioridadAnterior: ticket.prioridad, prioridadNueva: prioridad, commandId: context.commandId },
          },
        });

        const scopeSet = ticketScopes(updated);
        await emitDomainEvents(tx, tenantId, context, actorFromPrincipal(principal), [
          {
            aggregateType: AggregateType.TICKET, aggregateId: String(updated.id), aggregateVersion: updated.version,
            type: DomainEventType.TicketChanged, changeKinds: ['updated'],
            beforeScopes: scopeSet, afterScopes: scopeSet,
            queryKeys: ticketQueryKeys(tenantId, updated),
            payload: { ticketId: updated.id, prioridad: updated.prioridad },
          },
        ]);

        return successOutcome({ ticket: updated, sinCambios: false }, context.meta);
      },
    });
  } catch (error) { return jsonError(toApiError(error)); }
}
