import { ticketMutationSnapshot } from '@/lib/api/ticket-mutation-snapshot';
import { esTicketCerrado } from "@/lib/tickets/estados";
import { NextRequest } from 'next/server';
import { PrincipalKind } from '@prisma/client';
import { withIdempotency } from '@/lib/api/idempotency';
import { ApiError, jsonError, successOutcome, toApiError } from '@/lib/api/rest';
import { loadTicketForCommand, numericId, principalName, displayNameFor } from '@/lib/api/ticket-command';
import { assertSolicitudCerrable, esSolicitud } from '@/lib/api/solicitud-command';
import { autorNombre } from '@/lib/api/maintenance-command';
import { spaceCredentialId, spaceRefOf } from '@/lib/api/equipment-command';
import {
  AggregateType, DomainEventType, actorFromPrincipal, emitDomainEvents,
  equipmentQueryKeys, equipmentScopes, maintenanceQueryKeys, maintenanceScopes,
  scopes, ticketQueryKeys, ticketScopes,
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
        // Cerrar una solicitud es del soporte asignado y del admin, que es
        // exactamente lo que TICKET_CLOSE ya autoriza, asi que no necesita una
        // accion propia (a diferencia de ejecutarla, que es solo del soporte
        // asignado: ver SOLICITUD_EXECUTE). El admin cierra porque cerrar es
        // administrar el ticket, no ejecutarlo: la decision esta anotada en el
        // ticket del artifact.
        const ticket = await loadTicketForCommand(tx, principal, ticketId, 'TICKET_CLOSE', true);
        const solicitud = esSolicitud(ticket);
        // Una solicitud no se rige por el estado del ticket sino por el
        // resultado de cada equipo: se cierra cuando ninguno quedo PENDIENTE
        // ni CON_FALLA, y los omitidos exigen comentario (ver mas abajo).
        let omitidos: { id: number; equipoId: number }[] = [];
        let categoriaId: number | null = null;
        if (solicitud) {
          if (esTicketCerrado(ticket.estado)) {
            throw new ApiError(409, 'CONFLICT', 'La solicitud ya esta cerrada');
          }
          omitidos = assertSolicitudCerrable(ticket.itemsEquipo).omitidos;
          if (omitidos.length && !comment) {
            throw new ApiError(400, 'BAD_REQUEST', 'Para cerrar con equipos omitidos hay que dejar un comentario de cierre', {
              equiposOmitidos: omitidos.map((item) => ({ itemId: item.id, equipoId: item.equipoId })),
            });
          }
          // La categoria del registro de mantencion: la del cierre si viene, y
          // si no la que la solicitud trae desde que se creo.
          const pedida = body.categoriaId ?? body.categoriaMantencionId;
          if (pedida !== undefined && pedida !== null && pedida !== '') {
            const parsed = Number(pedida);
            if (!Number.isInteger(parsed) || parsed <= 0) throw new ApiError(400, 'BAD_REQUEST', 'categoriaId invalido');
            categoriaId = parsed;
          } else {
            categoriaId = ticket.categoriaMantencionId;
          }
          // EXCEPCION CONOCIDA, a proposito y pendiente de decision de
          // producto: `RegistroMantencion.laboratorioId` es obligatorio, asi
          // que una solicitud de **aula** se cierra igual pero NO se anota en
          // la bitacora interna, y entonces tampoco se le exige categoria. El
          // cierre devuelve `registroMantencionId: null` justamente para que el
          // cliente lo sepa y no lo de por hecho. No es un olvido: anotarla
          // obligaria a relajar esa columna a opcional, que ya no seria una
          // migracion aditiva. Si la decision cambia, hay que tocar el modelo,
          // no esta rama del `if`.
          if (ticket.laboratorioId) {
            if (categoriaId === null) {
              throw new ApiError(400, 'BAD_REQUEST', 'Indica la categoria de mantencion con la que se anota el cierre');
            }
            const categoria = await tx.categoriaMantencion.findFirst({
              where: { tenantId, id: categoriaId },
              select: { id: true, activo: true },
            });
            if (!categoria) throw new ApiError(404, 'NOT_FOUND', 'Categoria de mantencion no encontrada');
            if (!categoria.activo) throw new ApiError(409, 'CONFLICT', 'La categoria de mantencion esta desactivada');
          }
        } else {
          if (ticket.estado !== 'REPARADO') {
            throw new ApiError(409, 'CONFLICT', 'El ticket no admite cierre desde su estado actual');
          }
          if (!ticket.itemsEquipo.length || ticket.itemsEquipo.some((item) => item.estado !== 'REPARADO')) {
            throw new ApiError(409, 'CONFLICT', 'Todos los equipos deben estar reparados');
          }
        }
        const cas = await tx.ticket.updateMany({ where: { tenantId, id: ticketId, version: ticket.version }, data: { estado: 'CERRADO', fechaCierre: new Date(), ...(solicitud ? { cerradoConExcepciones: omitidos.length > 0 } : {}), version: { increment: 1 } } });
        if (cas.count !== 1) throw new ApiError(409, 'CONFLICT', 'El ticket fue modificado por otra operacion, reintente');
        const updated = await tx.ticket.findUniqueOrThrow({ where: { tenantId_id: { tenantId, id: ticketId } } });
        if (comment) await tx.comentarioTicket.create({ data: { tenantId, ticketId, autorId: principal.id,
          autorNombre: await displayNameFor(tx, principal), autorTipo: 'SOPORTE_TECNICO', mensaje: `[Cierre] ${comment}`, esSistema: true } });

        const events: any[] = [];

        // Cerrar una solicitud anota el trabajo en la bitacora interna (RF040):
        // es lo que soporte hizo, con la categoria con la que se clasifico.
        // Clase MEJORA porque instalar o cambiar algo no es reparar nada.
        let registroMantencion = null;
        if (solicitud && ticket.laboratorioId && categoriaId !== null) {
          const aplicados = ticket.itemsEquipo.length - omitidos.length;
          const resumen = [
            `Solicitud #${ticket.id}: ${ticket.titulo}`,
            `${aplicados} de ${ticket.itemsEquipo.length} equipos aplicados`,
            ...(omitidos.length ? [`${omitidos.length} omitidos`] : []),
            ...(comment ? [comment] : []),
          ].join('. ');
          registroMantencion = await tx.registroMantencion.create({
            data: {
              tenantId,
              categoriaId,
              laboratorioId: ticket.laboratorioId,
              // La solicitud cubre varios equipos, asi que el registro queda a
              // nivel de sala: el campo `equipoId` es para una mantencion de un
              // equipo puntual.
              equipoId: null,
              ticketId: ticket.id,
              clase: 'MEJORA',
              descripcion: resumen.slice(0, 1000),
              autorId: principal.id,
              autorNombre: await autorNombre(tx, principal),
            },
          });
          events.push({
            aggregateType: AggregateType.MAINTENANCE, aggregateId: String(registroMantencion.id), aggregateVersion: registroMantencion.version,
            type: DomainEventType.MaintenanceChanged, changeKinds: ['created'],
            beforeScopes: [], afterScopes: maintenanceScopes(),
            queryKeys: maintenanceQueryKeys(tenantId), payload: { registroId: registroMantencion.id, ticketId: ticket.id },
          });
        }

        // Closing releases every REPARADO equipo in the ticket back to OK
        // (they sat in REPARADO waiting for this close since mark_resolved).
        // Una solicitud nunca movio el estado tecnico de sus equipos, asi que
        // tampoco lo mueve al cerrarse: un equipo que este en REPARADO lo esta
        // por otro ticket y no es de esta solicitud normalizarlo.
        if (!solicitud) {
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
        }

        const ticketScopeSet = ticketScopes(updated);
        events.push({
          aggregateType: AggregateType.TICKET, aggregateId: String(updated.id), aggregateVersion: updated.version,
          type: DomainEventType.TicketChanged, changeKinds: ['closed'],
          beforeScopes: ticketScopeSet, afterScopes: ticketScopeSet,
          queryKeys: ticketQueryKeys(tenantId, updated), payload: { ticketId: updated.id, estado: updated.estado },
        });
        await emitDomainEvents(tx, tenantId, context, actorFromPrincipal(principal), events);

        return successOutcome({
          ticket: await ticketMutationSnapshot(tx, tenantId, ticketId),
          registroMantencionId: registroMantencion?.id ?? null,
        }, context.meta);
      } });
  } catch (error) { return jsonError(toApiError(error)); }
}
