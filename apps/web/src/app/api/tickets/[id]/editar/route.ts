import { NextRequest } from 'next/server';
import { withIdempotency } from '@/lib/api/idempotency';
import { ApiError, jsonError, successOutcome, toApiError } from '@/lib/api/rest';
import { loadTicketForCommand, numericId, principalAuthorType, principalName } from '@/lib/api/ticket-command';
import {
  AggregateType, DomainEventType, actorFromPrincipal, emitDomainEvents,
  equipmentQueryKeys, equipmentScopes, ticketItemQueryKeys, ticketQueryKeys, ticketScopes,
} from '@/lib/api/realtime-events';
import { requireTenant } from '@/lib/auth/authorize';
import { authenticateRequest, principalKind } from '@/lib/auth/session';

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const principal = await authenticateRequest(req);
    const ticketId = numericId(params.id, 'Ticket ID');
    const body = await req.json().catch(() => ({}));
    const edits = Array.isArray(body.itemsEquipo) ? body.itemsEquipo : [];
    const removeIds = Array.isArray(body.itemsARemover) ? body.itemsARemover.map(Number) : [];
    const additions = Array.isArray(body.equiposAAgregar) ? body.equiposAAgregar : [];
    const editedIds = edits.map((item: any) => Number(item.id));
    return withIdempotency({ request: req, routeId: 'ticket.edit', principalKind: principalKind(principal), principalId: principal.id, body,
      execute: async (tx, context) => {
        if (
          editedIds.some((id: number) => !Number.isInteger(id)) ||
          removeIds.some((id: number) => !Number.isInteger(id)) ||
          new Set(editedIds).size !== editedIds.length ||
          new Set(removeIds).size !== removeIds.length ||
          editedIds.some((id: number) => removeIds.includes(id))
        ) {
          throw new ApiError(400, 'BAD_REQUEST', 'Cada item solo puede modificarse o eliminarse una vez por comando');
        }
        const tenantId = requireTenant(principal);
        const ticket = await loadTicketForCommand(tx, principal, ticketId, 'TICKET_EDIT', true);
        if (['CERRADO', 'CANCELADO'].includes(ticket.estado)) throw new ApiError(409, 'CONFLICT', 'El ticket no admite edicion');
        const currentIds = new Set(ticket.itemsEquipo.map((item) => item.id));
        if ([...removeIds, ...editedIds].some((id) => !currentIds.has(id))) {
          throw new ApiError(404, 'NOT_FOUND', 'Item del ticket no encontrado');
        }
        const addIds = additions.map((item: any) => Number(item.equipoId));
        const equipment = addIds.length ? await tx.equipo.findMany({ where: { tenantId, id: { in: addIds } } }) : [];
        if (equipment.length !== new Set(addIds).size) throw new ApiError(404, 'NOT_FOUND', 'Equipo no encontrado');
        if (equipment.some((item) => item.estadoTecnico !== 'OK')) throw new ApiError(409, 'CONFLICT', 'Solo se pueden agregar equipos en estado OK');
        // Un id positivo es una asignación real de tipo de falla; `null` lo
        // quita y `undefined` significa que el item no lo toca. Ni `null` ni
        // `undefined` entran acá: `Number(null)` es 0, que pasaría como entero
        // y haría 404 contra un id que no existe.
        const asignacion = (raw: unknown) => {
          const id = Number(raw);
          return Number.isInteger(id) && id > 0 ? id : null;
        };
        const referencedIds = [...edits, ...additions]
          .map((item: any) => asignacion(item.tipoFallaId))
          .filter((id): id is number => id !== null);
        // La compatibilidad se comprueba SOLO sobre los tipos que de verdad
        // cambian. Reenviar el que el item ya tenía nunca puede fallar: si no,
        // un ticket que quedó incompatible consigo mismo — FALLA con un item de
        // Mouse, que tras la migración es MANTENCION — sería imposible de
        // editar, incluso para cambiarle solo el título. Lo mismo pasaría si un
        // admin reclasifica una entrada del catálogo con tickets abiertos.
        const changedIds = [
          ...edits.flatMap((edit: any) => {
            const id = asignacion(edit.tipoFallaId);
            if (id === null) return [];
            const current = ticket.itemsEquipo.find((item) => item.id === Number(edit.id));
            return current?.tipoFallaId === id ? [] : [id];
          }),
          ...additions
            .map((addition: any) => asignacion(addition.tipoFallaId))
            .filter((id: number | null): id is number => id !== null),
        ];
        if (referencedIds.length) {
          const failureTypes = await tx.tipoFalla.findMany({
            where: { tenantId, id: { in: referencedIds } },
            select: { id: true, nombre: true, tipoReporte: true },
          });
          if (failureTypes.length !== new Set(referencedIds).size) throw new ApiError(404, 'NOT_FOUND', 'Tipo de falla no encontrado');
          // El tipo del reporte no se edita aquí, así que un tipo de falla que
          // se asigne ahora tiene que corresponder al que el ticket ya tiene (RF018).
          const incompatible = failureTypes.filter(
            (item) => changedIds.includes(item.id) && item.tipoReporte !== ticket.tipo,
          );
          if (incompatible.length) {
            throw new ApiError(
              400,
              'BAD_REQUEST',
              `Estos tipos no corresponden a un reporte de tipo ${ticket.tipo}: ${incompatible.map((item) => item.nombre).join(', ')}`,
              { tipo: ticket.tipo, tiposFallaIncompatibles: incompatible.map((item) => item.id) },
            );
          }
        }

        const ticketCas = await tx.ticket.updateMany({ where: { tenantId, id: ticketId, version: ticket.version }, data: {
          ...(typeof body.titulo === 'string' ? { titulo: body.titulo.trim() } : {}),
          ...(body.descripcion === null || typeof body.descripcion === 'string' ? { descripcion: body.descripcion } : {}),
          version: { increment: 1 },
        } });
        if (ticketCas.count !== 1) throw new ApiError(409, 'CONFLICT', 'El ticket fue modificado por otra operacion, reintente');
        const updated = await tx.ticket.findUniqueOrThrow({ where: { tenantId_id: { tenantId, id: ticketId } } });
        const ticketScopeSet = ticketScopes(updated);
        const ticketQk = ticketQueryKeys(tenantId, updated);

        const itemEvents: { aggregateId: string; aggregateVersion: number; changeKind: 'created' | 'updated' | 'deleted' }[] = [];

        for (const edit of edits) {
          const currentItem = ticket.itemsEquipo.find((i) => i.id === Number(edit.id))!;
          const itemCas = await tx.ticketEquipoItem.updateMany({ where: { tenantId, id: currentItem.id, version: currentItem.version }, data: {
            ...(typeof edit.descripcionFalla === 'string' ? { descripcionFalla: edit.descripcionFalla } : {}),
            ...(edit.tipoFallaId === null || Number.isInteger(Number(edit.tipoFallaId)) ? { tipoFallaId: edit.tipoFallaId === null ? null : Number(edit.tipoFallaId) } : {}),
            version: { increment: 1 },
          } });
          if (itemCas.count !== 1) throw new ApiError(409, 'CONFLICT', 'Un item fue modificado por otra operacion, reintente');
          itemEvents.push({ aggregateId: String(currentItem.id), aggregateVersion: currentItem.version + 1, changeKind: 'updated' });
        }

        const removed = ticket.itemsEquipo.filter((item) => removeIds.includes(item.id));
        const updatedRemovedEquipment: typeof equipment = [];
        if (removed.length) {
          for (const item of removed) {
            const deleted = await tx.ticketEquipoItem.deleteMany({ where: { tenantId, ticketId, id: item.id, version: item.version } });
            if (deleted.count !== 1) throw new ApiError(409, 'CONFLICT', 'Un item fue modificado por otra operacion, reintente');
            itemEvents.push({ aggregateId: String(item.id), aggregateVersion: item.version + 1, changeKind: 'deleted' });
            const eqCas = await tx.equipo.updateMany({ where: { tenantId, id: item.equipoId, version: item.equipo.version }, data: { estadoTecnico: 'OK', version: { increment: 1 } } });
            if (eqCas.count !== 1) throw new ApiError(409, 'CONFLICT', 'Un equipo fue modificado por otra operacion, reintente');
            updatedRemovedEquipment.push(await tx.equipo.findUniqueOrThrow({
              where: { tenantId_id: { tenantId, id: item.equipoId } },
              include: { laboratorio: { select: { pisoId: true } }, aula: { select: { pisoId: true } } },
            }));
          }
          await tx.historialEquipo.createMany({ data: removed.map((item) => ({ tenantId, equipoId: item.equipoId, accion: 'CAMBIO_ESTADO_TECNICO',
            detalle: `Equipo removido del ticket #${ticketId}`, responsable: principalName(principal), estadoTecnicoAnterior: item.equipo.estadoTecnico, estadoTecnicoNuevo: 'OK' })) });
        }

        const createdItems: { id: number; version: number }[] = [];
        for (const addition of additions) {
          const createdItem = await tx.ticketEquipoItem.create({ data: { tenantId, ticketId,
            equipoId: Number(addition.equipoId), tipoFallaId: addition.tipoFallaId ? Number(addition.tipoFallaId) : null,
            descripcionFalla: String(addition.descripcionFalla || ''), descripcionFallaOriginal: String(addition.descripcionFalla || '') } });
          createdItems.push(createdItem);
          itemEvents.push({ aggregateId: String(createdItem.id), aggregateVersion: createdItem.version, changeKind: 'created' });
        }
        const updatedAddedEquipment: typeof equipment = [];
        if (addIds.length) {
          for (const item of equipment) {
            const eqCas = await tx.equipo.updateMany({ where: { tenantId, id: item.id, version: item.version }, data: { estadoTecnico: 'FALLA_REPORTADA', version: { increment: 1 } } });
            if (eqCas.count !== 1) throw new ApiError(409, 'CONFLICT', 'Un equipo fue modificado por otra operacion, reintente');
            updatedAddedEquipment.push(await tx.equipo.findUniqueOrThrow({
              where: { tenantId_id: { tenantId, id: item.id } },
              include: { laboratorio: { select: { pisoId: true } }, aula: { select: { pisoId: true } } },
            }));
          }
          await tx.historialEquipo.createMany({ data: equipment.map((item) => ({ tenantId, equipoId: item.id, accion: 'CAMBIO_ESTADO_TECNICO',
            detalle: `Equipo agregado al ticket #${ticketId}`, responsable: principalName(principal), estadoTecnicoAnterior: item.estadoTecnico, estadoTecnicoNuevo: 'FALLA_REPORTADA' })) });
        }
        await tx.comentarioTicket.create({ data: { tenantId, ticketId, autorId: principal.id,
          autorNombre: principalName(principal), autorTipo: principalAuthorType(principal), mensaje: '[Edicion] Ticket actualizado' } });

        const updatedEquipment = [...updatedRemovedEquipment, ...updatedAddedEquipment];
        await emitDomainEvents(tx, tenantId, context, actorFromPrincipal(principal), [
          {
            aggregateType: AggregateType.TICKET, aggregateId: String(updated.id), aggregateVersion: updated.version,
            type: DomainEventType.TicketChanged, changeKinds: ['updated'],
            beforeScopes: ticketScopeSet, afterScopes: ticketScopeSet,
            queryKeys: ticketQk, payload: { ticketId: updated.id },
          },
          ...itemEvents.map((ev) => ({
            aggregateType: AggregateType.TICKET_ITEM, aggregateId: ev.aggregateId, aggregateVersion: ev.aggregateVersion,
            type: DomainEventType.TicketItemChanged, changeKinds: [ev.changeKind],
            beforeScopes: ev.changeKind === 'created' ? [] : ticketScopeSet,
            afterScopes: ev.changeKind === 'deleted' ? [] : ticketScopeSet,
            queryKeys: ticketItemQueryKeys(tenantId, updated.id), payload: { itemId: ev.aggregateId },
          })),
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
