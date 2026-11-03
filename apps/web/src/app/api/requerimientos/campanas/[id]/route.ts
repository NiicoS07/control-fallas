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
  cargarRespuestasDeCampana,
  loadCampana,
  parsePeriodo,
  parseVentana,
  parseVersionEsperada,
  resumenConsolidado,
} from '@/lib/api/requirements-command';
import { ApiError, jsonError, jsonSuccess, successOutcome, toApiError } from '@/lib/api/rest';
import { numericId } from '@/lib/api/ticket-command';
import { authorize, requireTenant } from '@/lib/auth/authorize';
import { authenticateRequest } from '@/lib/auth/session';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

/**
 * GET /api/requerimientos/campanas/[id] - La campaña con la respuesta de cada
 * espacio y sus líneas. Admin y soporte.
 *
 * Trae todo de una: una campaña tiene una respuesta por espacio del tenant, y
 * los espacios están acotados por la cuota `SPACES` de la institución, así que
 * son decenas de filas y no vale la pena paginarlas ni pedirlas de a una desde
 * el formulario.
 */
export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const principal = await authenticateRequest(req);
    const tenantId = requireTenant(principal);
    authorize(principal, 'REQUIREMENT_READ', { tenantId });
    const id = numericId(params.id, 'Campana ID');

    const campana = await prisma.campanaRequerimientos.findFirst({
      where: { tenantId, id },
      select: campanaSelect,
    });
    if (!campana) throw new ApiError(404, 'NOT_FOUND', 'Campana de requerimientos no encontrada');

    // Parte de los espacios actuales de la institución, no de las filas: un
    // laboratorio o un aula creados después de abrir la campaña no tienen fila
    // y tienen que salir igual, como PENDIENTE.
    const respuestas = await cargarRespuestasDeCampana(prisma, tenantId, campana);

    return jsonSuccess({ campana, resumen: resumenConsolidado(respuestas), respuestas });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}

/**
 * PUT /api/requerimientos/campanas/[id] - Corregir una campaña en BORRADOR.
 * Solo admin.
 *
 * Existe porque el ticket deja al admin "crear, abrir y cerrar" y sin esto una
 * campaña con el periodo mal escrito quedaría así para siempre: no hay borrado
 * de campañas, a propósito, y abrirla con el periodo equivocado contamina el
 * consolidado del semestre. Se limita a BORRADOR: una vez abierta hay
 * respuestas colgando de sus fechas, y moverlas por detrás sería cambiarle las
 * reglas a quien ya cargó.
 *
 * `version` es obligatoria: la edición sobreescribe, así que una pantalla con
 * datos viejos tiene que chocar en vez de pisar lo que otro admin corrigió.
 */
export async function PUT(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const principal = await authenticateRequest(req);
    const tenantId = requireTenant(principal);
    authorize(principal, 'REQUIREMENT_CAMPAIGN_MANAGE', { tenantId });
    const id = numericId(params.id, 'Campana ID');
    const body = await req.json().catch(() => ({}));

    return withIdempotency({
      request: req,
      routeId: 'requirementCampaign.update',
      principalKind: PrincipalKind.USER,
      principalId: principal.id,
      body,
      execute: async (tx, context) => {
        const current = await loadCampana(tx, tenantId, id);
        const esperada = parseVersionEsperada(body.version);
        if (esperada === null) throw new ApiError(400, 'BAD_REQUEST', 'version es obligatoria');
        assertVersionCampana(current, esperada);
        if (current.estado !== EstadoCampanaRequerimientos.BORRADOR) {
          throw new ApiError(
            409,
            'REQUIREMENT_CAMPAIGN_STATE_CONFLICT',
            'Solo una campana en BORRADOR se puede editar',
            { estado: current.estado },
          );
        }

        const periodo = body.periodo === undefined ? current.periodo : parsePeriodo(body.periodo);
        // Las dos fechas se revalidan juntas aunque llegue una sola: la
        // invariante es entre ellas, y cambiar solo la apertura podría
        // invertir el rango.
        const { fechaApertura, fechaLimite } = parseVentana(
          body.fechaApertura === undefined ? current.fechaApertura : body.fechaApertura,
          body.fechaLimite === undefined ? current.fechaLimite : body.fechaLimite,
        );

        if (periodo !== current.periodo) {
          const duplicada = await tx.campanaRequerimientos.findFirst({
            where: { tenantId, periodo, NOT: { id } },
            select: { id: true },
          });
          if (duplicada) throw new ApiError(409, 'CONFLICT', 'Ya existe una campana para ese periodo');
        }

        const actualizada = await tx.campanaRequerimientos.update({
          where: { tenantId_id: { tenantId, id }, version: current.version },
          data: { periodo, fechaApertura, fechaLimite, version: { increment: 1 } },
          select: campanaSelect,
        });

        await auditarRequerimiento(tx, {
          tenantId,
          principal,
          accion: 'ACTUALIZAR',
          entidad: 'CampanaRequerimientos',
          entidadId: id,
          descripcion: `Campana de requerimientos #${id} editada`,
          metadata: {
            commandId: context.commandId,
            periodoAnterior: current.periodo,
            periodo,
            fechaAperturaAnterior: current.fechaApertura.toISOString(),
            fechaLimiteAnterior: current.fechaLimite.toISOString(),
          },
        });

        await emitDomainEvents(tx, tenantId, context, actorFromPrincipal(principal), [{
          aggregateType: AggregateType.REQUIREMENT,
          aggregateId: `campana:${id}`,
          aggregateVersion: actualizada.version,
          type: DomainEventType.RequirementChanged,
          changeKinds: ['updated'],
          beforeScopes: requirementScopes(),
          afterScopes: requirementScopes(),
          queryKeys: requirementQueryKeys(tenantId, id),
          payload: { campana: actualizada },
        }]);

        return successOutcome(actualizada, context.meta);
      },
    });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}
