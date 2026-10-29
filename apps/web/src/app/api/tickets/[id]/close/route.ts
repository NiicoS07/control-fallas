import { NextRequest } from 'next/server';
import { PrincipalKind } from '@prisma/client';
import { withIdempotency } from '@/lib/api/idempotency';
import { ApiError, jsonError, successOutcome, toApiError } from '@/lib/api/rest';
import { loadTicketForCommand, numericId, principalName } from '@/lib/api/ticket-command';
import { spaceCredentialId, spaceRefOf } from '@/lib/api/equipment-command';
import {
  AggregateType, DomainEventType, actorFromPrincipal, emitDomainEvents,
  equipmentQueryKeys, equipmentScopes, scopes, ticketQueryKeys, ticketScopes,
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

        // Closing releases every REPARADO equipo in the ticket back to OK
        // (they sat in REPARADO waiting for this close since mark_resolved).
        const events: any[] = [];
        for (const item of ticket.itemsEquipo) {
          if (item.equipo.estadoTecnico !== 'REPARADO') continue;
          const eqCas = await tx.equipo.updateMany({ where: { tenantId, id: item.equipoId, version: item.equipo.version }, data: { estadoTecnico: 'OK', version: { increment: 1 } } });
          if (eqCas.count !== 1) throw new ApiError(409, 'CONFLICT', 'El equipo fue modificado por otra operacion, reintente');
          const updatedEquipo = await tx.equipo.findUniqueOrThrow({
            where: { tenantId_id: { tenantId, id: item.equipoId } },
            include: { laboratorio: { select: { pisoId: true } }, aula: { select: { pisoId: true } } },
          });
          await tx.historialEquipo.create({ data: { tenantId, equipoId: item.equipoId, accion: 'CAMBIO_ESTADO_TECNICO',
            detalle: `Ticket #${ticket.id} cerrado`, responsable: principalName(principal),
            estadoTecnicoAnterior: item.equipo.estadoTecnico, estadoTecnicoNuevo: 'OK' } });
          const spaceCredId = await spaceCredentialId(tx, tenantId, spaceRefOf(item.equipo));
          const equipmentScopesFor = [...equipmentScopes(updatedEquipo), ...(spaceCredId ? [scopes.credential(spaceCredId)] : [])];
          events.push({
            aggregateType: AggregateType.EQUIPMENT, aggregateId: String(updatedEquipo.id), aggregateVersion: updatedEquipo.version,
            type: DomainEventType.EquipmentChanged, changeKinds: ['status'],
            beforeScopes: equipmentScopesFor, afterScopes: equipmentScopesFor,
            queryKeys: equipmentQueryKeys(tenantId, updatedEquipo), payload: { equipoId: updatedEquipo.id, estadoTecnico: updatedEquipo.estadoTecnico },
          });
        }

        const ticketScopeSet = ticketScopes(updated);
        events.push({
          aggregateType: AggregateType.TICKET, aggregateId: String(updated.id), aggregateVersion: updated.version,
          type: DomainEventType.TicketChanged, changeKinds: ['closed'],
          beforeScopes: ticketScopeSet, afterScopes: ticketScopeSet,
          queryKeys: ticketQueryKeys(tenantId, updated), payload: { ticketId: updated.id, estado: updated.estado },
        });
        await emitDomainEvents(tx, tenantId, context, actorFromPrincipal(principal), events);

        return successOutcome({ ticket: updated }, context.meta);
      } });
  } catch (error) { return jsonError(toApiError(error)); }
}
