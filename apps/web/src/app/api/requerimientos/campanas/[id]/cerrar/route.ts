import { NextRequest } from 'next/server';
import { EstadoCampanaRequerimientos, PrincipalKind } from '@prisma/client';
import { withIdempotency } from '@/lib/api/idempotency';
import {
  AggregateType,
  DomainEventType,
  actorFromPrincipal,
  emitDomainEvents,
  requirementQueryKeys,
  requirementScopes,
} from '@/lib/api/realtime-events';
import {
  assertVersionCampana,
  auditarRequerimiento,
  campanaSelect,
  loadCampana,
  parseVersionEsperada,
} from '@/lib/api/requirements-command';
import { ApiError, jsonError, successOutcome, toApiError } from '@/lib/api/rest';
import { numericId } from '@/lib/api/ticket-command';
import { authorize, requireTenant } from '@/lib/auth/authorize';
import { authenticateRequest } from '@/lib/auth/session';

/**
 * POST /api/requerimientos/campanas/[id]/cerrar - ABIERTA -> CERRADA. Solo
 * admin.
 *
 * Cerrar es definitivo: no hay ruta para reabrir. El semestre ya pasó y el
 * consolidado es el dato histórico con el que se compró o se instaló; dejar que
 * alguien lo reescriba después haría que el PDF exportado y la base dejaran de
 * coincidir. Lo que falta por cargar se cierra igual (y queda PENDIENTE a la
 * vista en el consolidado): la fecha límite es la que manda, no la integridad
 * del llenado.
 */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const principal = await authenticateRequest(req);
    const tenantId = requireTenant(principal);
    authorize(principal, 'REQUIREMENT_CAMPAIGN_MANAGE', { tenantId });
    const id = numericId(params.id, 'Campana ID');
    const body = await req.json().catch(() => ({}));

    return withIdempotency({
      request: req,
      routeId: 'requirementCampaign.close',
      principalKind: PrincipalKind.USER,
      principalId: principal.id,
      body,
      execute: async (tx, context) => {
        const current = await loadCampana(tx, tenantId, id);
        assertVersionCampana(current, parseVersionEsperada(body.version));
        if (current.estado !== EstadoCampanaRequerimientos.ABIERTA) {
          throw new ApiError(
            409,
            'REQUIREMENT_CAMPAIGN_STATE_CONFLICT',
            current.estado === EstadoCampanaRequerimientos.CERRADA
              ? 'La campana ya esta cerrada'
              : 'Una campana en BORRADOR no se cierra: primero se abre',
            { estado: current.estado },
          );
        }

        const pendientes = await tx.respuestaRequerimientos.count({
          where: { tenantId, campanaId: id, estado: 'PENDIENTE' },
        });

        const cerrada = await tx.campanaRequerimientos.update({
          where: { tenantId_id: { tenantId, id }, version: current.version },
          data: {
            estado: EstadoCampanaRequerimientos.CERRADA,
            fechaCierre: new Date(),
            version: { increment: 1 },
          },
          select: campanaSelect,
        });

        await auditarRequerimiento(tx, {
          tenantId,
          principal,
          accion: 'CERRAR',
          entidad: 'CampanaRequerimientos',
          entidadId: id,
          // Cuántas salas quedaron sin cargar al cerrar es el dato que alguien
          // va a querer después para justificar un consolidado incompleto.
          descripcion: `Campana de requerimientos ${cerrada.periodo} cerrada con ${pendientes} espacios sin cargar`,
          metadata: { commandId: context.commandId, pendientes },
        });

        await emitDomainEvents(tx, tenantId, context, actorFromPrincipal(principal), [{
          aggregateType: AggregateType.REQUIREMENT,
          aggregateId: `campana:${id}`,
          aggregateVersion: cerrada.version,
          type: DomainEventType.RequirementChanged,
          changeKinds: ['closed'],
          beforeScopes: requirementScopes(),
          afterScopes: requirementScopes(),
          queryKeys: requirementQueryKeys(tenantId, id),
          payload: { campana: cerrada, pendientes },
        }]);

        return successOutcome({ ...cerrada, pendientes }, context.meta);
      },
    });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}
