import { esTicketCerrado } from "@/lib/tickets/estados";
import { NextRequest } from 'next/server';
import { withIdempotency } from '@/lib/api/idempotency';
import { ApiError, jsonError, successOutcome, toApiError } from '@/lib/api/rest';
import { loadTicketForCommand, numericId, principalAuthorType, principalName, displayNameFor } from '@/lib/api/ticket-command';
import { esSolicitud } from '@/lib/api/solicitud-command';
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
        // TICKET_EDIT sirve igual para una solicitud: esta ruta nunca cambia el
        // `resultado` de un equipo (solo pone PENDIENTE en los items nuevos),
        // asi que no es un camino para ejecutarla por la puerta de atras. La
        // credencial que la pidio solo edita mientras no este asignada, y una
        // solicitud sin asignar no tiene ningun resultado marcado; el admin
        // puede sacar un equipo del alcance, que es la misma potestad que ya
        // tiene sobre una falla, y se le niega si ese equipo tiene una falla
        // derivada (mas abajo).
        const ticket = await loadTicketForCommand(tx, principal, ticketId, 'TICKET_EDIT', true);
        if (esTicketCerrado(ticket.estado)) throw new ApiError(409, 'CONFLICT', 'El ticket no admite edicion');
        const currentIds = new Set(ticket.itemsEquipo.map((item) => item.id));
        if ([...removeIds, ...editedIds].some((id) => !currentIds.has(id))) {
          throw new ApiError(404, 'NOT_FOUND', 'Item del ticket no encontrado');
        }
        const solicitud = esSolicitud(ticket);
        const addIds = additions.map((item: any) => Number(item.equipoId));
        const equipment = addIds.length ? await tx.equipo.findMany({ where: { tenantId, id: { in: addIds } } }) : [];
        if (equipment.length !== new Set(addIds).size) throw new ApiError(404, 'NOT_FOUND', 'Equipo no encontrado');
        // Adding equipment is a new report. Historical ticket ownership still
        // grants view/comment/reopen, but cannot import another lab's PCs.
        if (principal.kind === 'DESKTOP_CREDENTIAL' && equipment.length) {
          const credential = await tx.credencialDocente.findUnique({
            where: { tenantId_id: { tenantId, id: principal.id } }, select: { laboratorioId: true },
          });
          if (credential?.laboratorioId == null) throw new ApiError(403, 'CREDENCIAL_SIN_LABORATORIO', 'Esta credencial no tiene laboratorio asignado. Avisa al administrador.');
          if (equipment.some(item => item.laboratorioId !== credential.laboratorioId)) {
            throw new ApiError(403, 'FORBIDDEN', 'Solo puedes agregar equipos del laboratorio de tu credencial');
          }
        }
        // En una falla, agregar un equipo lo pone en FALLA_REPORTADA, asi que
        // tiene que venir OK. Una solicitud no lo toca: se le puede pedir una
        // instalacion a un equipo que ademas tiene una falla abierta.
        if (!solicitud && equipment.some((item) => item.estadoTecnico !== 'OK')) throw new ApiError(409, 'CONFLICT', 'Solo se pueden agregar equipos en estado OK');
        // La FK de la falla derivada es RESTRICT: borrar el item la dejaria sin
        // origen y Postgres rechazaria el borrado con un error crudo.
        if (solicitud && removeIds.length) {
          const conFalla = await tx.ticket.findFirst({
            where: { tenantId, solicitudItemOrigenId: { in: removeIds } },
            select: { id: true, solicitudItemOrigenId: true },
          });
          if (conFalla) {
            throw new ApiError(409, 'CONFLICT', 'Este equipo tiene una falla abierta desde la solicitud: no se puede quitar', {
              itemId: conFalla.solicitudItemOrigenId, fallaTicketId: conFalla.id,
            });
          }
        }
        // Tres estados distintos, y hay que distinguirlos: el campo no viene
        // (el item no toca su tipo), viene en `null` (se lo quita) o viene con
        // un id. Un id presente que no sea entero positivo es entrada
        // malformada y se rechaza acá con un 400: mezclarlo con el caso "no
        // viene" lo dejaba fuera de la comprobación de existencia y llegaba al
        // FK como un 500. `Number(null)` es 0, así que el orden importa.
        type Asignacion =
          | { kind: 'ausente' }
          | { kind: 'quitar' }
          | { kind: 'asignar'; id: number };
        const asignacion = (raw: unknown): Asignacion => {
          if (raw === undefined) return { kind: 'ausente' };
          if (raw === null) return { kind: 'quitar' };
          const id = Number(raw);
          if (!Number.isInteger(id) || id <= 0) {
            throw new ApiError(400, 'BAD_REQUEST', 'tipoFallaId invalido', { tipoFallaId: raw });
          }
          return { kind: 'asignar', id };
        };
        // Se parsea una sola vez y el resultado es lo que se valida y lo que se
        // escribe más abajo, para que no puedan discrepar.
        const editAsignaciones = new Map<number, Asignacion>(
          edits.map((edit: { id?: unknown; tipoFallaId?: unknown }): [number, Asignacion] => [
            Number(edit.id),
            asignacion(edit.tipoFallaId),
          ]),
        );
        const additionAsignaciones: Asignacion[] = additions.map(
          (addition: { tipoFallaId?: unknown }) => asignacion(addition.tipoFallaId),
        );
        const referencedIds = [...editAsignaciones.values(), ...additionAsignaciones]
          .flatMap((value) => (value.kind === 'asignar' ? [value.id] : []));
        // La compatibilidad se comprueba SOLO sobre los tipos que de verdad
        // cambian. Reenviar el que el item ya tenía nunca puede fallar: si no,
        // un ticket que quedó incompatible consigo mismo — FALLA con un item de
        // Mouse, que tras la migración es MANTENCION — sería imposible de
        // editar, incluso para cambiarle solo el título. Lo mismo pasaría si un
        // admin reclasifica una entrada del catálogo con tickets abiertos.
        const changedIds = [
          ...[...editAsignaciones.entries()].flatMap(([itemId, value]) => {
            if (value.kind !== 'asignar') return [];
            const current = ticket.itemsEquipo.find((item) => item.id === itemId);
            return current?.tipoFallaId === value.id ? [] : [value.id];
          }),
          ...additionAsignaciones.flatMap((value) => (value.kind === 'asignar' ? [value.id] : [])),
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
          // El mismo valor parseado que se validó arriba: 'ausente' no toca la
          // columna, 'quitar' la deja en null y 'asignar' escribe el id.
          const asignada = editAsignaciones.get(currentItem.id) ?? { kind: 'ausente' as const };
          const itemCas = await tx.ticketEquipoItem.updateMany({ where: { tenantId, id: currentItem.id, version: currentItem.version }, data: {
            ...(typeof edit.descripcionFalla === 'string' ? { descripcionFalla: edit.descripcionFalla } : {}),
            ...(asignada.kind === 'ausente' ? {} : { tipoFallaId: asignada.kind === 'quitar' ? null : asignada.id }),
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
            // Una solicitud nunca puso el equipo en FALLA_REPORTADA, asi que
            // sacarlo de la solicitud no lo normaliza a OK: podria estar en
            // FALLA_REPORTADA por otro ticket.
            if (solicitud) continue;
            const eqCas = await tx.equipo.updateMany({ where: { tenantId, id: item.equipoId, version: item.equipo.version }, data: { estadoTecnico: 'OK', version: { increment: 1 } } });
            if (eqCas.count !== 1) throw new ApiError(409, 'CONFLICT', 'Un equipo fue modificado por otra operacion, reintente');
            updatedRemovedEquipment.push(await tx.equipo.findUniqueOrThrow({
              where: { tenantId_id: { tenantId, id: item.equipoId } },
              include: { laboratorio: { select: { pisoId: true } }, aula: { select: { pisoId: true } } },
            }));
          }
          if (!solicitud) {
            await tx.historialEquipo.createMany({ data: removed.map((item) => ({ tenantId, equipoId: item.equipoId, accion: 'CAMBIO_ESTADO_TECNICO',
              detalle: `Equipo removido del ticket #${ticketId}`, responsable: principalName(principal), estadoTecnicoAnterior: item.equipo.estadoTecnico, estadoTecnicoNuevo: 'OK' })) });
          }
        }

        const createdItems: { id: number; version: number }[] = [];
        for (const [index, addition] of additions.entries()) {
          // Igual que en los edits: se escribe el valor ya parseado y validado.
          const asignada = additionAsignaciones[index];
          const createdItem = await tx.ticketEquipoItem.create({ data: { tenantId, ticketId,
            equipoId: Number(addition.equipoId), tipoFallaId: asignada.kind === 'asignar' ? asignada.id : null,
            descripcionFalla: String(addition.descripcionFalla || ''), descripcionFallaOriginal: String(addition.descripcionFalla || ''),
            // Un equipo que entra a una solicitud entra pendiente de ejecutar.
            ...(solicitud ? { resultado: 'PENDIENTE' as const } : {}) } });
          createdItems.push(createdItem);
          itemEvents.push({ aggregateId: String(createdItem.id), aggregateVersion: createdItem.version, changeKind: 'created' });
        }
        const updatedAddedEquipment: typeof equipment = [];
        // Agregar un equipo a una solicitud no lo pone en FALLA_REPORTADA.
        if (addIds.length && !solicitud) {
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
          autorNombre: await displayNameFor(tx, principal), autorTipo: principalAuthorType(principal), mensaje: '[Edicion] Ticket actualizado', esSistema: true } });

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
