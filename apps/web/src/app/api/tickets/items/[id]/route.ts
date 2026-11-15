import { ticketMutationSnapshot } from '@/lib/api/ticket-mutation-snapshot';
import { NextRequest } from 'next/server';
import { PrincipalKind } from '@prisma/client';
import { withIdempotency } from '@/lib/api/idempotency';
import { ApiError, jsonError, successOutcome, toApiError } from '@/lib/api/rest';
import { numericId, principalName } from '@/lib/api/ticket-command';
import { esSolicitud } from '@/lib/api/solicitud-command';
import { spaceCredentialId, spaceRefOf } from '@/lib/api/equipment-command';
import {
  AggregateType, DomainEventType, actorFromPrincipal, emitDomainEvents,
  equipmentQueryKeys, equipmentScopes, scopes, ticketItemQueryKeys, ticketQueryKeys, ticketScopes,
} from '@/lib/api/realtime-events';
import { authorize, requireTenant } from '@/lib/auth/authorize';
import { authenticateRequest } from '@/lib/auth/session';

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const principal = await authenticateRequest(req);
    const itemId = numericId(params.id, 'Item ID');
    const body = await req.json().catch(() => ({}));
    return withIdempotency({ request: req, routeId: 'ticket.item.update', principalKind: PrincipalKind.USER, principalId: principal.id, body,
      execute: async (tx, context) => {
        if (!['start_repair', 'mark_resolved'].includes(body.action)) throw new ApiError(400, 'BAD_REQUEST', 'Accion invalida');
        const tenantId = requireTenant(principal);
        const item = await tx.ticketEquipoItem.findUnique({ where: { id: itemId }, include: { ticket: true, equipo: true } });
        if (!item) throw new ApiError(404, 'NOT_FOUND', 'Item no encontrado');
        authorize(principal, 'TICKET_REPAIR', item.ticket);
        // Los equipos de una solicitud no se reparan: se les marca un resultado
        // (ruta hermana `resultado`), que no mueve el estado tecnico.
        if (esSolicitud(item.ticket)) {
          throw new ApiError(409, 'CONFLICT', 'Los equipos de una solicitud se marcan con su resultado, no con una reparacion');
        }

        const events: any[] = [];
        const actor = actorFromPrincipal(principal);
        // The docente credential that owns this equipo's space (lab/aula) is
        // the one who can report on and must hear about every equipo in it —
        // not necessarily this equipo's own credencialDocenteId. The actor
        // here is support/admin, so equipmentScopes() alone would never
        // reach that docente.
        const spaceCredId = await spaceCredentialId(tx, tenantId, spaceRefOf(item.equipo));
        const equipmentScopesFor = (eq: Parameters<typeof equipmentScopes>[0]) =>
          [...equipmentScopes(eq), ...(spaceCredId ? [scopes.credential(spaceCredId)] : [])];

        if (body.action === 'start_repair') {
          if (item.estado !== 'PENDIENTE' || !['PENDIENTE', 'EN_REVISION'].includes(item.ticket.estado)) {
            throw new ApiError(409, 'CONFLICT', 'El item no admite iniciar reparacion', {
              itemStatus: item.estado,
              ticketStatus: item.ticket.estado,
            });
          }
          if (typeof body.qrCode !== 'string' || body.qrCode !== item.equipo.codigoQR) throw new ApiError(400, 'BAD_REQUEST', 'Codigo QR no corresponde al equipo');

          const itemCas = await tx.ticketEquipoItem.updateMany({ where: { tenantId, id: itemId, version: item.version }, data: { estado: 'EN_REVISION', version: { increment: 1 } } });
          if (itemCas.count !== 1) throw new ApiError(409, 'CONFLICT', 'El item fue modificado por otra operacion, reintente');
          const updated = await tx.ticketEquipoItem.findUniqueOrThrow({ where: { tenantId_id: { tenantId, id: itemId } } });

          let updatedEquipo = item.equipo;
          if (item.equipo.estadoTecnico !== 'EN_REPARACION') {
            const eqCas = await tx.equipo.updateMany({ where: { tenantId, id: item.equipoId, version: item.equipo.version }, data: { estadoTecnico: 'EN_REPARACION', version: { increment: 1 } } });
            if (eqCas.count !== 1) throw new ApiError(409, 'CONFLICT', 'El equipo fue modificado por otra operacion, reintente');
            updatedEquipo = await tx.equipo.findUniqueOrThrow({
              where: { tenantId_id: { tenantId, id: item.equipoId } },
              include: { laboratorio: { select: { pisoId: true } }, aula: { select: { pisoId: true } } },
            });
            await tx.historialEquipo.create({ data: { tenantId, equipoId: item.equipoId, accion: 'CAMBIO_ESTADO_TECNICO',
              detalle: `Reparacion iniciada en ticket #${item.ticketId}`, responsable: principalName(principal),
              estadoTecnicoAnterior: item.equipo.estadoTecnico, estadoTecnicoNuevo: 'EN_REPARACION' } });
            events.push({
              aggregateType: AggregateType.EQUIPMENT, aggregateId: String(updatedEquipo.id), aggregateVersion: updatedEquipo.version,
              type: DomainEventType.EquipmentChanged, changeKinds: ['status'],
              beforeScopes: equipmentScopesFor(updatedEquipo), afterScopes: equipmentScopesFor(updatedEquipo),
              queryKeys: equipmentQueryKeys(tenantId, updatedEquipo), payload: { equipoId: updatedEquipo.id, estadoTecnico: updatedEquipo.estadoTecnico },
            });
          }

          let updatedTicket = item.ticket;
          if (item.ticket.estado === 'PENDIENTE') {
            const ticketCas = await tx.ticket.updateMany({ where: { tenantId, id: item.ticketId, version: item.ticket.version }, data: { estado: 'EN_REVISION', version: { increment: 1 } } });
            if (ticketCas.count !== 1) throw new ApiError(409, 'CONFLICT', 'El ticket fue modificado por otra operacion, reintente');
            updatedTicket = await tx.ticket.findUniqueOrThrow({ where: { tenantId_id: { tenantId, id: item.ticketId } } });
          }
          const ticketScopeSet = ticketScopes(updatedTicket);
          const ticketQk = ticketQueryKeys(tenantId, updatedTicket);
          if (item.ticket.estado === 'PENDIENTE') {
            events.push({
              aggregateType: AggregateType.TICKET, aggregateId: String(updatedTicket.id), aggregateVersion: updatedTicket.version,
              type: DomainEventType.TicketChanged, changeKinds: ['status'],
              beforeScopes: ticketScopeSet, afterScopes: ticketScopeSet,
              queryKeys: ticketQk, payload: { ticketId: updatedTicket.id, estado: updatedTicket.estado },
            });
          }
          events.push({
            aggregateType: AggregateType.TICKET_ITEM, aggregateId: String(updated.id), aggregateVersion: updated.version,
            type: DomainEventType.TicketItemChanged, changeKinds: ['status'],
            beforeScopes: ticketScopeSet, afterScopes: ticketScopeSet,
            queryKeys: ticketItemQueryKeys(tenantId, updatedTicket.id), payload: { itemId: updated.id, estado: updated.estado },
          });

          await emitDomainEvents(tx, tenantId, context, actor, events);
          const ticketSnapshot = await ticketMutationSnapshot(tx, tenantId, item.ticketId);
          return successOutcome({
            item: updated,
            ticket: ticketSnapshot,
            equipo: ticketSnapshot.itemsEquipo.find((entry) => entry.id === itemId)?.equipo,
          }, context.meta);
        }

        if (item.estado !== 'EN_REVISION' || item.ticket.estado !== 'EN_REVISION') {
          throw new ApiError(409, 'CONFLICT', 'El item no admite resolucion', {
            itemStatus: item.estado,
            ticketStatus: item.ticket.estado,
          });
        }
        const notes = typeof body.notasTecnico === 'string' ? body.notasTecnico.trim() : null;
        const itemCas = await tx.ticketEquipoItem.updateMany({ where: { tenantId, id: itemId, version: item.version }, data: {
          estado: 'REPARADO', notasTecnico: notes, fechaResolucion: new Date(), version: { increment: 1 }, ...(!item.notasTecnicoOriginal && notes ? { notasTecnicoOriginal: notes } : {}) } });
        if (itemCas.count !== 1) throw new ApiError(409, 'CONFLICT', 'El item fue modificado por otra operacion, reintente');
        const updated = await tx.ticketEquipoItem.findUniqueOrThrow({ where: { tenantId_id: { tenantId, id: itemId } } });

        // mark_resolved deja el equipo en REPARADO (esperando cierre de
        // ticket); ticket.close es quien finalmente lo normaliza a OK.
        let updatedEquipo = item.equipo;
        if (['FALLA_REPORTADA', 'EN_REPARACION'].includes(item.equipo.estadoTecnico)) {
          const eqCas = await tx.equipo.updateMany({ where: { tenantId, id: item.equipoId, version: item.equipo.version }, data: { estadoTecnico: 'REPARADO', version: { increment: 1 } } });
          if (eqCas.count !== 1) throw new ApiError(409, 'CONFLICT', 'El equipo fue modificado por otra operacion, reintente');
          updatedEquipo = await tx.equipo.findUniqueOrThrow({
            where: { tenantId_id: { tenantId, id: item.equipoId } },
            include: { laboratorio: { select: { pisoId: true } }, aula: { select: { pisoId: true } } },
          });
          await tx.historialEquipo.create({ data: { tenantId, equipoId: item.equipoId, accion: 'CAMBIO_ESTADO_TECNICO',
            detalle: `Equipo reparado en ticket #${item.ticketId}`, responsable: principalName(principal),
            estadoTecnicoAnterior: item.equipo.estadoTecnico, estadoTecnicoNuevo: 'REPARADO' } });
          events.push({
            aggregateType: AggregateType.EQUIPMENT, aggregateId: String(updatedEquipo.id), aggregateVersion: updatedEquipo.version,
            type: DomainEventType.EquipmentChanged, changeKinds: ['status'],
            beforeScopes: equipmentScopesFor(updatedEquipo), afterScopes: equipmentScopesFor(updatedEquipo),
            queryKeys: equipmentQueryKeys(tenantId, updatedEquipo), payload: { equipoId: updatedEquipo.id, estadoTecnico: updatedEquipo.estadoTecnico },
          });
        }

        const remaining = await tx.ticketEquipoItem.count({ where: { tenantId, ticketId: item.ticketId, estado: { not: 'REPARADO' } } });
        let updatedTicket = item.ticket;
        if (!remaining) {
          const ticketCas = await tx.ticket.updateMany({ where: { tenantId, id: item.ticketId, version: item.ticket.version }, data: { estado: 'REPARADO', version: { increment: 1 } } });
          if (ticketCas.count !== 1) throw new ApiError(409, 'CONFLICT', 'El ticket fue modificado por otra operacion, reintente');
          updatedTicket = await tx.ticket.findUniqueOrThrow({ where: { tenantId_id: { tenantId, id: item.ticketId } } });
        }
        const ticketScopeSet = ticketScopes(updatedTicket);
        const ticketQk = ticketQueryKeys(tenantId, updatedTicket);
        if (!remaining) {
          events.push({
            aggregateType: AggregateType.TICKET, aggregateId: String(updatedTicket.id), aggregateVersion: updatedTicket.version,
            type: DomainEventType.TicketChanged, changeKinds: ['status'],
            beforeScopes: ticketScopeSet, afterScopes: ticketScopeSet,
            queryKeys: ticketQk, payload: { ticketId: updatedTicket.id, estado: updatedTicket.estado },
          });
        }
        events.push({
          aggregateType: AggregateType.TICKET_ITEM, aggregateId: String(updated.id), aggregateVersion: updated.version,
          type: DomainEventType.TicketItemChanged, changeKinds: ['status'],
          beforeScopes: ticketScopeSet, afterScopes: ticketScopeSet,
          queryKeys: ticketItemQueryKeys(tenantId, updatedTicket.id), payload: { itemId: updated.id, estado: updated.estado },
        });

        await emitDomainEvents(tx, tenantId, context, actor, events);
        const ticketSnapshot = await ticketMutationSnapshot(tx, tenantId, item.ticketId);
        return successOutcome({
          item: updated,
          ticket: ticketSnapshot,
          equipo: ticketSnapshot.itemsEquipo.find((entry) => entry.id === itemId)?.equipo,
        }, context.meta);
      } });
  } catch (error) { return jsonError(toApiError(error)); }
}
