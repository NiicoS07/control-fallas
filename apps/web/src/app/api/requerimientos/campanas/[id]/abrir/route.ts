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
 * POST /api/requerimientos/campanas/[id]/abrir - BORRADOR -> ABIERTA. Solo
 * admin.
 *
 * Abrir **materializa una respuesta PENDIENTE por cada laboratorio y cada aula
 * del tenant**. Es lo que le da sentido al estado PENDIENTE y lo que permite
 * responder "a qué salas les falta cargar" sin recorrer líneas. Un espacio
 * creado despues de abrir no queda fuera: la respuesta se crea sola la primera
 * vez que alguien la guarda (ver `respuestas/route.ts`).
 *
 * `version` es opcional: la transición ya es idempotente por el estado (abrir
 * dos veces da 409 la segunda), así que no hace falta forzar al cliente a
 * mandarla; si la manda, se verifica.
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
      routeId: 'requirementCampaign.open',
      principalKind: PrincipalKind.USER,
      principalId: principal.id,
      body,
      execute: async (tx, context) => {
        const current = await loadCampana(tx, tenantId, id);
        assertVersionCampana(current, parseVersionEsperada(body.version));
        if (current.estado !== EstadoCampanaRequerimientos.BORRADOR) {
          throw new ApiError(
            409,
            'REQUIREMENT_CAMPAIGN_STATE_CONFLICT',
            current.estado === EstadoCampanaRequerimientos.ABIERTA
              ? 'La campana ya esta abierta'
              : 'Una campana cerrada no se reabre',
            { estado: current.estado },
          );
        }

        const [laboratorios, aulas] = await Promise.all([
          tx.laboratorio.findMany({ where: { tenantId }, select: { id: true } }),
          tx.aula.findMany({ where: { tenantId }, select: { id: true } }),
        ]);

        // `skipDuplicates` por las dos uniques (tenantId, campanaId,
        // laboratorioId|aulaId): un reintento del comando no duplica filas
        // aunque el ledger ya las hubiera escrito.
        const creadas = await tx.respuestaRequerimientos.createMany({
          data: [
            ...laboratorios.map(({ id: laboratorioId }) => ({ tenantId, campanaId: id, laboratorioId })),
            ...aulas.map(({ id: aulaId }) => ({ tenantId, campanaId: id, aulaId })),
          ],
          skipDuplicates: true,
        });

        const abierta = await tx.campanaRequerimientos.update({
          where: { tenantId_id: { tenantId, id }, version: current.version },
          data: { estado: EstadoCampanaRequerimientos.ABIERTA, version: { increment: 1 } },
          select: campanaSelect,
        });

        await auditarRequerimiento(tx, {
          tenantId,
          principal,
          accion: 'ABRIR',
          entidad: 'CampanaRequerimientos',
          entidadId: id,
          descripcion: `Campana de requerimientos ${abierta.periodo} abierta`,
          metadata: {
            commandId: context.commandId,
            espaciosCreados: creadas.count,
            laboratorios: laboratorios.length,
            aulas: aulas.length,
          },
        });

        await emitDomainEvents(tx, tenantId, context, actorFromPrincipal(principal), [{
          aggregateType: AggregateType.REQUIREMENT,
          aggregateId: `campana:${id}`,
          aggregateVersion: abierta.version,
          type: DomainEventType.RequirementChanged,
          changeKinds: ['opened'],
          beforeScopes: requirementScopes(),
          afterScopes: requirementScopes(),
          queryKeys: requirementQueryKeys(tenantId, id),
          payload: { campana: abierta, espacios: creadas.count },
        }]);

        return successOutcome({ ...abierta, espacios: creadas.count }, context.meta);
      },
    });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}
