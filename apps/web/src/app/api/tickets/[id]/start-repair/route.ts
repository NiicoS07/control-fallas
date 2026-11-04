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

/** Dónde está un equipo en el plano de su espacio: la etiqueta del puesto si la tiene, y si no la fila y el puesto contando desde 1 (como los lee una persona). */
function posicionEnLayout(layoutJson: unknown, equipoId: number): string | null {
  if (!Array.isArray(layoutJson)) return null;
  for (const row of layoutJson) {
    if (!Array.isArray(row)) continue;
    for (const slot of row) {
      if (!slot || typeof slot !== 'object') continue;
      const celda = slot as Record<string, unknown>;
      if (Number(celda.equipoId) !== equipoId) continue;
      const label = typeof celda.label === 'string' ? celda.label.trim() : '';
      if (label) return label;
      const x = Number(celda.x);
      const y = Number(celda.y);
      if (Number.isInteger(x) && Number.isInteger(y)) return `Fila ${y + 1}, puesto ${x + 1}`;
      return null;
    }
  }
  return null;
}

/**
 * El código escaneado no pertenece a ningún equipo de este ticket. Dos casos
 * distintos para el técnico que está en la sala con el equipo delante:
 *
 * - El código SÍ es de un equipo de su institución, pero de otro espacio o de
 *   otro ticket: el 404 lo dice en `details.equipo` (id, tipo, ubicación y
 *   posición), que es lo que la app convierte en "Ese es <tipo> de
 *   <ubicación>, no está en este ticket".
 * - El código no existe en su institución: el mensaje lo dice y no hay
 *   `details`. La búsqueda va acotada por `tenantId`, así que un equipo de
 *   OTRA institución cae exactamente acá -- indistinguible de un código
 *   inexistente, que es justo lo que corresponde: nada de otra institución
 *   sale en esta respuesta, ni su existencia.
 *
 * Sigue siendo un 404 `NOT_FOUND` (no un código de error nuevo): un cliente
 * que no lea `details` ve el mismo 404 de siempre.
 */
async function codigoFueraDelTicket(
  tx: { equipo: { findFirst: (args: any) => Promise<any> } },
  tenantId: string,
  codigoQR: string,
): Promise<ApiError> {
  const equipo = await tx.equipo.findFirst({
    where: { tenantId, codigoQR },
    select: {
      id: true,
      tipo: { select: { nombre: true } },
      laboratorio: { select: { id: true, nombre: true, layoutJson: true } },
      aula: { select: { id: true, nombre: true, layoutJson: true } },
    },
  });
  if (!equipo) {
    return new ApiError(404, 'NOT_FOUND', 'Ese codigo no corresponde a ningun equipo de la institucion');
  }
  const espacio = equipo.laboratorio ?? equipo.aula;
  return new ApiError(404, 'NOT_FOUND', 'El equipo de ese codigo no esta en este ticket', {
    equipo: {
      id: equipo.id,
      tipo: equipo.tipo?.nombre ?? null,
      laboratorio: equipo.laboratorio ? { id: equipo.laboratorio.id, nombre: equipo.laboratorio.nombre } : null,
      aula: equipo.aula ? { id: equipo.aula.id, nombre: equipo.aula.nombre } : null,
      posicion: espacio ? posicionEnLayout(espacio.layoutJson, equipo.id) : null,
    },
  });
}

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
        if (!item) throw await codigoFueraDelTicket(tx, tenantId, body.qrCode);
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
