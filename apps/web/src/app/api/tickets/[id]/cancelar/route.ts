import { NextRequest } from 'next/server';
import { withIdempotency } from '@/lib/api/idempotency';
import { ApiError, jsonError, successOutcome, toApiError } from '@/lib/api/rest';
import { loadTicketForCommand, numericId, principalAuthorType, principalName, displayNameFor } from '@/lib/api/ticket-command';
import { esSolicitud } from '@/lib/api/solicitud-command';
import {
  AggregateType, DomainEventType, actorFromPrincipal, emitDomainEvents,
  equipmentQueryKeys, equipmentScopes, ticketQueryKeys, ticketScopes,
} from '@/lib/api/realtime-events';
import { requireTenant } from '@/lib/auth/authorize';
import { authenticateRequest, principalKind } from '@/lib/auth/session';

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const principal = await authenticateRequest(req);
    const ticketId = numericId(params.id, 'Ticket ID');
    const body = await req.json().catch(() => ({}));
    const motivo = typeof body.motivo === 'string' && body.motivo.trim() ? body.motivo.trim() : 'Cancelado por el usuario';
    return withIdempotency({ request: req, routeId: 'ticket.cancel', principalKind: principalKind(principal), principalId: principal.id, body,
      execute: async (tx, context) => {
        const tenantId = requireTenant(principal);
        // TICKET_CANCEL sirve igual para una solicitud y no necesita una accion
        // propia: cancelar exige que el ticket este PENDIENTE y sin asignar, y
        // una solicitud sin asignar no puede tener ningun resultado marcado
        // (ejecutarla es solo del soporte asignado, SOLICITUD_EXECUTE). Es
        // decir, por aqui nunca se pierde trabajo ya hecho.
        const ticket = await loadTicketForCommand(tx, principal, ticketId, 'TICKET_CANCEL', true);
        if (ticket.asignadoA) throw new ApiError(409, 'CONFLICT', 'No se puede cancelar un ticket asignado');
        if (ticket.estado !== 'PENDIENTE') throw new ApiError(409, 'CONFLICT', 'Solo se puede cancelar un ticket pendiente');
        const items = ticket.itemsEquipo;
        // Una solicitud nunca movio el estado tecnico de sus equipos, asi que
        // cancelarla tampoco lo mueve: un equipo que este en FALLA_REPORTADA o
        // REPARADO lo esta por otro ticket y normalizarlo aqui lo pisaria.
        const affected = esSolicitud(ticket)
          ? []
          : items.filter((item) => ['FALLA_REPORTADA', 'EN_REPARACION', 'REPARADO'].includes(item.equipo.estadoTecnico));
        await tx.comentarioTicket.create({ data: { tenantId, ticketId, autorId: principal.id,
          autorNombre: await displayNameFor(tx, principal), autorTipo: principalAuthorType(principal), mensaje: `[Cancelacion] ${motivo}`, esSistema: true } });
        const ticketCas = await tx.ticket.updateMany({ where: { tenantId, id: ticketId, version: ticket.version }, data: { estado: 'CANCELADO', fechaCierre: new Date(), version: { increment: 1 } } });
        if (ticketCas.count !== 1) throw new ApiError(409, 'CONFLICT', 'El ticket fue modificado por otra operacion, reintente');
        const updated = await tx.ticket.findUniqueOrThrow({ where: { tenantId_id: { tenantId, id: ticketId } } });

        const updatedEquipment = [];
        for (const item of affected) {
          const eqCas = await tx.equipo.updateMany({ where: { tenantId, id: item.equipoId, version: item.equipo.version }, data: { estadoTecnico: 'OK', version: { increment: 1 } } });
          if (eqCas.count !== 1) throw new ApiError(409, 'CONFLICT', 'Un equipo fue modificado por otra operacion, reintente');
          updatedEquipment.push(await tx.equipo.findUniqueOrThrow({
            where: { tenantId_id: { tenantId, id: item.equipoId } },
            include: { laboratorio: { select: { pisoId: true } }, aula: { select: { pisoId: true } } },
          }));
        }
        if (affected.length) {
          await tx.historialEquipo.createMany({ data: affected.map((item) => ({ tenantId, equipoId: item.equipoId,
            accion: 'CAMBIO_ESTADO_TECNICO', detalle: `Ticket #${ticketId} cancelado`, responsable: principalName(principal),
            estadoTecnicoAnterior: item.equipo.estadoTecnico, estadoTecnicoNuevo: 'OK' })) });
        }

        const ticketScopeSet = ticketScopes(updated);
        await emitDomainEvents(tx, tenantId, context, actorFromPrincipal(principal), [
          {
            aggregateType: AggregateType.TICKET, aggregateId: String(updated.id), aggregateVersion: updated.version,
            type: DomainEventType.TicketChanged, changeKinds: ['cancelled'],
            beforeScopes: ticketScopeSet, afterScopes: ticketScopeSet,
            queryKeys: ticketQueryKeys(tenantId, updated), payload: { ticketId: updated.id, estado: updated.estado },
          },
          ...updatedEquipment.map((eq) => ({
            aggregateType: AggregateType.EQUIPMENT, aggregateId: String(eq.id), aggregateVersion: eq.version,
            type: DomainEventType.EquipmentChanged, changeKinds: ['status'],
            beforeScopes: equipmentScopes(eq), afterScopes: equipmentScopes(eq),
            queryKeys: equipmentQueryKeys(tenantId, eq), payload: { equipoId: eq.id, estadoTecnico: eq.estadoTecnico },
          })),
        ]);

        return successOutcome({ ticket: updated }, context.meta);
      } });
  } catch (error) { return jsonError(toApiError(error)); }
}
