import { NextRequest } from 'next/server';
import { PrincipalKind } from '@prisma/client';
import { withIdempotency } from '@/lib/api/idempotency';
import { ApiError, jsonError, successOutcome, toApiError } from '@/lib/api/rest';
import { loadTicketForCommand, numericId, principalName } from '@/lib/api/ticket-command';
import { esSolicitud } from '@/lib/api/solicitud-command';
import {
  AggregateType, DomainEventType, actorFromPrincipal, emitDomainEvents,
  equipmentQueryKeys, equipmentScopes, ticketItemQueryKeys, ticketQueryKeys, ticketScopes,
} from '@/lib/api/realtime-events';
import { requireTenant } from '@/lib/auth/authorize';
import { authenticateRequest } from '@/lib/auth/session';

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const principal = await authenticateRequest(req);
    const ticketId = numericId(params.id, 'Ticket ID');
    const body = await req.json().catch(() => ({}));
    return withIdempotency({ request: req, routeId: 'ticket.startRepair', principalKind: PrincipalKind.USER,
      principalId: principal.id, body, execute: async (tx, context) => {
        if (typeof body.qrCode !== 'string' || !body.qrCode) throw new ApiError(400, 'BAD_REQUEST', 'Codigo QR requerido');
        const tenantId = requireTenant(principal);
        const ticket = await loadTicketForCommand(tx, principal, ticketId, 'TICKET_REPAIR');
        // Una solicitud no se repara equipo por equipo escaneando el QR: se le
        // marca un resultado a cada equipo (tickets/items/[id]/resultado).
        if (esSolicitud(ticket)) {
          throw new ApiError(409, 'CONFLICT', 'Una solicitud no se repara: marca el resultado de cada equipo');
        }
        const item = await tx.ticketEquipoItem.findFirst({ where: { tenantId, ticketId, equipo: { codigoQR: body.qrCode } }, include: { equipo: true } });
        if (!item) throw new ApiError(404, 'NOT_FOUND', 'Equipo del ticket no encontrado');
        if (ticket.estado !== 'PENDIENTE' || item.estado !== 'PENDIENTE' || item.equipo.estadoTecnico !== 'FALLA_REPORTADA') {
          throw new ApiError(409, 'CONFLICT', 'El ticket o equipo no admite iniciar reparacion');
        }

        const itemCas = await tx.ticketEquipoItem.updateMany({ where: { tenantId, id: item.id, version: item.version }, data: { estado: 'EN_REVISION', version: { increment: 1 } } });
        if (itemCas.count !== 1) throw new ApiError(409, 'CONFLICT', 'El item fue modificado por otra operacion, reintente');
        const updatedItem = await tx.ticketEquipoItem.findUniqueOrThrow({ where: { tenantId_id: { tenantId, id: item.id } } });

        const equipoCas = await tx.equipo.updateMany({ where: { tenantId, id: item.equipoId, version: item.equipo.version }, data: { estadoTecnico: 'EN_REPARACION', version: { increment: 1 } } });
        if (equipoCas.count !== 1) throw new ApiError(409, 'CONFLICT', 'El equipo fue modificado por otra operacion, reintente');
        const updatedEquipo = await tx.equipo.findUniqueOrThrow({
          where: { tenantId_id: { tenantId, id: item.equipoId } },
          include: { laboratorio: { select: { pisoId: true } }, aula: { select: { pisoId: true } } },
        });

        await tx.historialEquipo.create({ data: { tenantId, equipoId: item.equipoId, accion: 'CAMBIO_ESTADO_TECNICO',
          detalle: `Reparacion iniciada en ticket #${ticketId}`, responsable: principalName(principal),
          estadoTecnicoAnterior: item.equipo.estadoTecnico, estadoTecnicoNuevo: 'EN_REPARACION' } });

        const ticketCas = await tx.ticket.updateMany({ where: { tenantId, id: ticketId, version: ticket.version }, data: { estado: 'EN_REVISION', version: { increment: 1 } } });
        if (ticketCas.count !== 1) throw new ApiError(409, 'CONFLICT', 'El ticket fue modificado por otra operacion, reintente');
        const updated = await tx.ticket.findUniqueOrThrow({ where: { tenantId_id: { tenantId, id: ticketId } } });

        const ticketScopeSet = ticketScopes(updated);
        await emitDomainEvents(tx, tenantId, context, actorFromPrincipal(principal), [
          {
            aggregateType: AggregateType.TICKET, aggregateId: String(updated.id), aggregateVersion: updated.version,
            type: DomainEventType.TicketChanged, changeKinds: ['status'],
            beforeScopes: ticketScopeSet, afterScopes: ticketScopeSet,
            queryKeys: ticketQueryKeys(tenantId, updated), payload: { ticketId: updated.id, estado: updated.estado },
          },
          {
            aggregateType: AggregateType.TICKET_ITEM, aggregateId: String(updatedItem.id), aggregateVersion: updatedItem.version,
            type: DomainEventType.TicketItemChanged, changeKinds: ['status'],
            beforeScopes: ticketScopeSet, afterScopes: ticketScopeSet,
            queryKeys: ticketItemQueryKeys(tenantId, updated.id), payload: { itemId: updatedItem.id, estado: updatedItem.estado },
          },
          {
            aggregateType: AggregateType.EQUIPMENT, aggregateId: String(updatedEquipo.id), aggregateVersion: updatedEquipo.version,
            type: DomainEventType.EquipmentChanged, changeKinds: ['status'],
            beforeScopes: equipmentScopes(updatedEquipo), afterScopes: equipmentScopes(updatedEquipo),
            queryKeys: equipmentQueryKeys(tenantId, updatedEquipo), payload: { equipoId: updatedEquipo.id, estadoTecnico: updatedEquipo.estadoTecnico },
          },
        ]);

        return successOutcome({ ticket: updated, itemId: item.id }, context.meta);
      } });
  } catch (error) { return jsonError(toApiError(error)); }
}
