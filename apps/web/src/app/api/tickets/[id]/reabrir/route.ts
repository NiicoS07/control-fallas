import { ticketMutationSnapshot } from '@/lib/api/ticket-mutation-snapshot';
import { NextRequest } from 'next/server';
import { withIdempotency } from '@/lib/api/idempotency';
import { ApiError, jsonError, successOutcome, toApiError } from '@/lib/api/rest';
import { loadTicketForTypedCommand, numericId, principalAuthorType, principalName, displayNameFor } from '@/lib/api/ticket-command';
import { esSolicitud } from '@/lib/api/solicitud-command';
import {
  AggregateType, DomainEventType, actorFromPrincipal, emitDomainEvents,
  equipmentQueryKeys, equipmentScopes, ticketItemQueryKeys, ticketQueryKeys, ticketScopes,
  activeSupportFcmTargets, supportFcmTargetsForUser,
} from '@/lib/api/realtime-events';
import { requireTenant } from '@/lib/auth/authorize';
import { authenticateRequest, principalKind } from '@/lib/auth/session';

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const principal = await authenticateRequest(req);
    const ticketId = numericId(params.id, 'Ticket ID');
    const body = await req.json().catch(() => ({}));
    const selected = Array.isArray(body.equiposSeleccionados) ? body.equiposSeleccionados.map(Number) : [];
    const motivo = typeof body.motivo === 'string' && body.motivo.trim() ? body.motivo.trim() : 'El problema persiste';
    return withIdempotency({ request: req, routeId: 'ticket.reopen', principalKind: principalKind(principal), principalId: principal.id, body,
      execute: async (tx, context) => {
        if (!selected.length || selected.some((id: number) => !Number.isInteger(id))) throw new ApiError(400, 'BAD_REQUEST', 'Seleccion de equipos invalida');
        const tenantId = requireTenant(principal);
        // Una falla la puede pedir de vuelta la credencial que la reportó ("el
        // problema persiste"). Una solicitud no: reabrirla borra el resultado
        // de cada equipo seleccionado, así que es del admin o del soporte
        // asignado.
        const ticket = await loadTicketForTypedCommand(tx, principal, ticketId, {
          falla: 'TICKET_REOPEN', solicitud: 'SOLICITUD_REOPEN',
        });
        if (ticket.estado !== 'CERRADO') throw new ApiError(409, 'CONFLICT', 'Solo se puede reabrir un ticket cerrado');
        const selectedItems = ticket.itemsEquipo.filter((item) => selected.includes(item.id));
        if (selectedItems.length !== new Set(selected).size) throw new ApiError(404, 'NOT_FOUND', 'Item del ticket no encontrado');
        const equipmentData = Array.isArray(body.equiposData) ? body.equiposData : [];
        const dataIds = equipmentData.map((item: any) => Number(item.itemId));
        if (dataIds.some((id: number) => !Number.isInteger(id))) throw new ApiError(400, 'BAD_REQUEST', 'equiposData.itemId invalido');
        if (new Set(dataIds).size !== dataIds.length) throw new ApiError(400, 'BAD_REQUEST', 'equiposData.itemId duplicado');
        if (dataIds.some((id: number) => !selected.includes(id) || !ticket.itemsEquipo.some((item) => item.id === id))) {
          throw new ApiError(404, 'NOT_FOUND', 'Item de equiposData no encontrado');
        }
        const descriptions = new Map<number, string>(equipmentData.map((item: any) => [Number(item.itemId), String(item.nuevaDescripcion || '').trim()]));
        const descriptionJson = Object.fromEntries([...descriptions].filter(([id, value]) => selected.includes(id) && value).map(([id, value]) => [String(id), value]));
        const reopening = await tx.ticketReapertura.create({ data: { tenantId, ticketId, reabiertoPor: principal.id,
          reabiertoPorNombre: await displayNameFor(tx, principal), reabiertoPorTipo: principalAuthorType(principal), motivo,
          equiposReabiertos: selected, descripcionesFallas: Object.keys(descriptionJson).length ? descriptionJson : undefined } });
        await tx.comentarioTicket.create({ data: { tenantId, ticketId, autorId: principal.id,
          autorNombre: await displayNameFor(tx, principal), autorTipo: principalAuthorType(principal), mensaje: `[Reapertura] ${motivo}`, esSistema: true } });

        const solicitud = esSolicitud(ticket);
        const ticketCas = await tx.ticket.updateMany({ where: { tenantId, id: ticketId, version: ticket.version }, data: { estado: 'PENDIENTE', fechaCierre: null, ...(solicitud ? { cerradoConExcepciones: false } : {}), version: { increment: 1 } } });
        if (ticketCas.count !== 1) throw new ApiError(409, 'CONFLICT', 'El ticket fue modificado por otra operacion, reintente');
        const updated = await tx.ticket.findUniqueOrThrow({ where: { tenantId_id: { tenantId, id: ticketId } } });

        const updatedItems = [];
        for (const item of selectedItems) {
          const itemCas = await tx.ticketEquipoItem.updateMany({ where: { tenantId, id: item.id, version: item.version },
            data: { estado: 'PENDIENTE', fechaResolucion: null, notasTecnico: null, version: { increment: 1 },
              // El equipo de una solicitud vuelve a PENDIENTE para ejecutarse de
              // nuevo. El `detalle` se conserva: es el historial de lo que ya se
              // probo en ese equipo, y perderlo al reabrir seria perder el motivo.
              ...(solicitud ? { resultado: 'PENDIENTE' as const } : {}),
              ...(descriptions.get(item.id) ? { descripcionFalla: descriptions.get(item.id)! } : {}) } });
          if (itemCas.count !== 1) throw new ApiError(409, 'CONFLICT', 'Un item fue modificado por otra operacion, reintente');
          updatedItems.push(await tx.ticketEquipoItem.findUniqueOrThrow({ where: { tenantId_id: { tenantId, id: item.id } } }));
        }
        // Reabrir una solicitud no pone nada en FALLA_REPORTADA: nada esta roto,
        // igual que al crearla.
        const updatedEquipment = [];
        if (!solicitud) {
          for (const item of selectedItems) {
            const eqCas = await tx.equipo.updateMany({ where: { tenantId, id: item.equipoId, version: item.equipo.version }, data: { estadoTecnico: 'FALLA_REPORTADA', version: { increment: 1 } } });
            if (eqCas.count !== 1) throw new ApiError(409, 'CONFLICT', 'Un equipo fue modificado por otra operacion, reintente');
            updatedEquipment.push(await tx.equipo.findUniqueOrThrow({
              where: { tenantId_id: { tenantId, id: item.equipoId } },
              include: { laboratorio: { select: { pisoId: true } }, aula: { select: { pisoId: true } } },
            }));
          }
          await tx.historialEquipo.createMany({ data: selectedItems.map((item) => ({ tenantId, equipoId: item.equipoId,
            accion: 'CAMBIO_ESTADO_TECNICO', detalle: `Ticket #${ticketId} reabierto`, responsable: principalName(principal),
            estadoTecnicoAnterior: item.equipo.estadoTecnico, estadoTecnicoNuevo: 'FALLA_REPORTADA' })) });
        }

        // FCM per the matrix: assigned support, or all active support if the ticket is unassigned.
        const fcmTargets = ticket.asignadoA
          ? await supportFcmTargetsForUser(tx, tenantId, ticket.asignadoA, 15 * 60 * 1000)
          : await activeSupportFcmTargets(tx, tenantId, 15 * 60 * 1000);

        const ticketScopeSet = ticketScopes(updated);
        const ticketQk = ticketQueryKeys(tenantId, updated);
        await emitDomainEvents(tx, tenantId, context, actorFromPrincipal(principal), [
          {
            aggregateType: AggregateType.TICKET, aggregateId: String(updated.id), aggregateVersion: updated.version,
            type: DomainEventType.TicketChanged, changeKinds: ['reopened'],
            beforeScopes: ticketScopeSet, afterScopes: ticketScopeSet,
            queryKeys: ticketQk, payload: { ticketId: updated.id, estado: updated.estado },
            fcmTargets,
          },
          ...updatedItems.map((it) => ({
            aggregateType: AggregateType.TICKET_ITEM, aggregateId: String(it.id), aggregateVersion: it.version,
            type: DomainEventType.TicketItemChanged, changeKinds: ['status'],
            beforeScopes: ticketScopeSet, afterScopes: ticketScopeSet,
            queryKeys: ticketItemQueryKeys(tenantId, updated.id), payload: { itemId: it.id, estado: it.estado },
          })),
          ...updatedEquipment.map((eq) => ({
            aggregateType: AggregateType.EQUIPMENT, aggregateId: String(eq.id), aggregateVersion: eq.version,
            type: DomainEventType.EquipmentChanged, changeKinds: ['status'],
            beforeScopes: equipmentScopes(eq), afterScopes: equipmentScopes(eq),
            queryKeys: equipmentQueryKeys(tenantId, eq), payload: { equipoId: eq.id, estadoTecnico: eq.estadoTecnico },
          })),
        ]);

        return successOutcome({
          ticket: await ticketMutationSnapshot(tx, tenantId, ticketId),
          reopening,
        }, context.meta);
      } });
  } catch (error) { return jsonError(toApiError(error)); }
}
