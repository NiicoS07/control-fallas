import { NextRequest } from 'next/server';
import { EstadoOperativo, EstadoTecnico, PrincipalKind } from '@prisma/client';
import { withIdempotency } from '@/lib/api/idempotency';
import { ApiError, jsonError, successOutcome, toApiError } from '@/lib/api/rest';
import {
  AggregateType, DomainEventType, actorFromPrincipal, emitDomainEvents,
  equipmentQueryKeys, equipmentScopes,
} from '@/lib/api/realtime-events';
import { numericId, principalName } from '@/lib/api/ticket-command';
import { authorize, requireTenant } from '@/lib/auth/authorize';
import { authenticateRequest } from '@/lib/auth/session';
import { assertQuotaAvailable } from '@/lib/platform/quotas';
import { prisma } from '@/lib/prisma';
import { validarCambioEstadoOperativo, ErrorValidacionEquipo } from '@/lib/validaciones-equipo';

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const principal = await authenticateRequest(req);
    const equipmentId = numericId(params.id, 'Equipo ID');
    const tenantId = requireTenant(principal);
    // Authz resolves before any Idempotency-Key lookup or claim, so a rejected
    // principal contributes zero command outcomes.
    const guard = await prisma.equipo.findUnique({
      where: { tenantId_id: { tenantId, id: equipmentId } },
      select: { tenantId: true, credencialDocenteId: true },
    });
    if (!guard) throw new ApiError(404, 'NOT_FOUND', 'Equipo no encontrado');
    authorize(principal, 'SUPPORT_OR_ADMIN', guard);
    const body = await req.json().catch(() => ({}));
    return withIdempotency({ request: req, routeId: 'equipment.status', principalKind: PrincipalKind.USER, principalId: principal.id, body,
      execute: async (tx, context) => {
        if (body.estadoOperativo !== undefined && !Object.values(EstadoOperativo).includes(body.estadoOperativo)) throw new ApiError(400, 'BAD_REQUEST', 'Estado operativo invalido');
        if (body.estadoTecnico !== undefined && !Object.values(EstadoTecnico).includes(body.estadoTecnico)) throw new ApiError(400, 'BAD_REQUEST', 'Estado tecnico invalido');
        if (body.estadoOperativo === undefined && body.estadoTecnico === undefined) throw new ApiError(400, 'BAD_REQUEST', 'Debes indicar un estado');
        const equipment = await tx.equipo.findUnique({
          where: { tenantId_id: { tenantId, id: equipmentId } },
          include: { laboratorio: { select: { pisoId: true } }, aula: { select: { pisoId: true } } },
        });
        if (!equipment) throw new ApiError(404, 'NOT_FOUND', 'Equipo no encontrado');
        if (body.estadoOperativo !== undefined) try {
          validarCambioEstadoOperativo(equipment.estadoOperativo, body.estadoOperativo, equipment.estadoTecnico);
        } catch (error) { if (error instanceof ErrorValidacionEquipo) throw new ApiError(409, 'CONFLICT', error.message); throw error; }
        if (
          equipment.estadoOperativo === EstadoOperativo.DADO_BAJA
          && body.estadoOperativo !== undefined
          && body.estadoOperativo !== EstadoOperativo.DADO_BAJA
        ) {
          await assertQuotaAvailable(tx, { tenantId, dimension: 'EQUIPMENT', delta: 1 });
        }
        const cas = await tx.equipo.updateMany({ where: { tenantId, id: equipmentId, version: equipment.version }, data: {
          version: { increment: 1 },
          ...(body.estadoOperativo !== undefined ? { estadoOperativo: body.estadoOperativo } : {}),
          ...(body.estadoTecnico !== undefined ? { estadoTecnico: body.estadoTecnico } : {}),
        } });
        if (cas.count !== 1) throw new ApiError(409, 'CONFLICT', 'El equipo fue modificado por otra operacion, reintente');
        const updated = await tx.equipo.findUniqueOrThrow({
          where: { tenantId_id: { tenantId, id: equipmentId } },
          include: { laboratorio: { select: { pisoId: true } }, aula: { select: { pisoId: true } } },
        });
        const histories = [];
        if (body.estadoOperativo !== undefined && body.estadoOperativo !== equipment.estadoOperativo) histories.push({ tenantId,
          equipoId: equipment.id, accion: 'CAMBIO_ESTADO_OPERATIVO', responsable: principalName(principal),
          estadoOperativoAnterior: equipment.estadoOperativo, estadoOperativoNuevo: body.estadoOperativo });
        if (body.estadoTecnico !== undefined && body.estadoTecnico !== equipment.estadoTecnico) histories.push({ tenantId,
          equipoId: equipment.id, accion: 'CAMBIO_ESTADO_TECNICO', responsable: principalName(principal),
          estadoTecnicoAnterior: equipment.estadoTecnico, estadoTecnicoNuevo: body.estadoTecnico });
        if (histories.length) await tx.historialEquipo.createMany({ data: histories });

        // A status change never moves the equipment, so its scopes are stable
        // and no Space aggregate is touched.
        const scopeSet = equipmentScopes(updated);
        await emitDomainEvents(tx, tenantId, context, actorFromPrincipal(principal), [{
          aggregateType: AggregateType.EQUIPMENT, aggregateId: String(updated.id), aggregateVersion: updated.version,
          type: DomainEventType.EquipmentChanged, changeKinds: ['status'],
          beforeScopes: scopeSet, afterScopes: scopeSet,
          queryKeys: equipmentQueryKeys(tenantId, updated),
          payload: { equipoId: updated.id, estadoOperativo: updated.estadoOperativo, estadoTecnico: updated.estadoTecnico },
        }]);
        // The relations above exist only to resolve the indirect floor; the
        // public response body stays the bare Equipo row it has always been.
        const { laboratorio: _lab, aula: _aula, ...equipmentRow } = updated;
        return successOutcome({ equipment: equipmentRow }, context.meta);
      } });
  } catch (error) { return jsonError(toApiError(error)); }
}
