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
  auditarRequerimiento,
  campanaSelect,
  contarEspacios,
  estadoDeEspacioSinFila,
  parsePeriodo,
  parseVentana,
} from '@/lib/api/requirements-command';
import { ApiError, jsonError, jsonSuccess, successOutcome, toApiError } from '@/lib/api/rest';
import { authorize, requireTenant } from '@/lib/auth/authorize';
import { authenticateRequest } from '@/lib/auth/session';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

/**
 * GET /api/requerimientos/campanas - Campañas del tenant, con el avance de cada
 * una. Admin y soporte; una credencial de sala recibe 403 (el docente no tiene
 * acceso al módulo).
 *
 * `?estado=ABIERTA` filtra; sin el parámetro vienen todas, lo más nuevo
 * primero, porque la pantalla arranca mostrando el semestre en curso.
 */
export async function GET(req: NextRequest) {
  try {
    const principal = await authenticateRequest(req);
    const tenantId = requireTenant(principal);
    authorize(principal, 'REQUIREMENT_READ', { tenantId });

    const estadoCrudo = new URL(req.url).searchParams.get('estado');
    if (estadoCrudo && !Object.prototype.hasOwnProperty.call(EstadoCampanaRequerimientos, estadoCrudo)) {
      throw new ApiError(400, 'BAD_REQUEST', 'estado debe ser BORRADOR, ABIERTA o CERRADA');
    }

    const campanas = await prisma.campanaRequerimientos.findMany({
      where: {
        tenantId,
        ...(estadoCrudo ? { estado: estadoCrudo as EstadoCampanaRequerimientos } : {}),
      },
      select: campanaSelect,
      orderBy: [{ fechaApertura: 'desc' }, { id: 'desc' }],
    });

    // El avance se cuenta sobre los espacios que la institución tiene **ahora**,
    // no sobre las filas que existían al abrir cada campaña: una sala creada
    // después no tiene fila y de todos modos le falta cargar. Un solo `groupBy`
    // para todas las campañas, en vez de un count por fila.
    const [espaciosActuales, filasPorEstado] = await Promise.all([
      contarEspacios(prisma, tenantId),
      prisma.respuestaRequerimientos.groupBy({
        by: ['campanaId', 'estado'],
        where: { tenantId, campanaId: { in: campanas.map((c) => c.id) } },
        _count: { _all: true },
      }),
    ]);
    const conteo = new Map(
      filasPorEstado.map((fila) => [`${fila.campanaId}:${fila.estado}`, fila._count._all] as const),
    );
    const filasDe = (campanaId: number, estado: 'PENDIENTE' | 'CARGADA') =>
      conteo.get(`${campanaId}:${estado}`) ?? 0;

    return jsonSuccess(
      campanas.map((campana) => {
        const cargadas = filasDe(campana.id, 'CARGADA');
        const filasPendientes = filasDe(campana.id, 'PENDIENTE');
        // Los espacios que no tienen fila en esta campaña. `estadoDeEspacioSinFila`
        // decide en qué cubeta caen, con la misma regla con que la lectura los
        // etiqueta uno por uno: en BORRADOR no hay nada que cargar todavía
        // (`sinAbrir`), en CERRADA quedaron fuera del semestre (`noIncluidos`),
        // y solo con la campaña ABIERTA son cargas pendientes de verdad — el
        // PUT crea su fila al guardarlas.
        const sinFila = Math.max(0, espaciosActuales - cargadas - filasPendientes);
        const estadoSinFila = estadoDeEspacioSinFila(campana.estado);
        const sinAbrir = estadoSinFila === 'SIN_ABRIR' ? sinFila : 0;
        const noIncluidos = estadoSinFila === 'NO_INCLUIDO' ? sinFila : 0;
        return {
          ...campana,
          espacios: espaciosActuales,
          cargadas,
          // Derivada del resto, igual que en `resumenConsolidado`, para que los
          // cuatro conteos sumen siempre `espacios`.
          pendientes: Math.max(0, espaciosActuales - cargadas - sinAbrir - noIncluidos),
          sinAbrir,
          noIncluidos,
        };
      }),
    );
  } catch (error) {
    return jsonError(toApiError(error));
  }
}

/**
 * POST /api/requerimientos/campanas - Crear la campaña de un semestre. Solo
 * admin.
 *
 * Nace en BORRADOR: crearla no habilita a nadie a cargar nada, eso pasa al
 * abrirla. Así el admin puede dejarla lista con sus fechas y corregirla antes
 * de que exista una sola respuesta.
 */
export async function POST(req: NextRequest) {
  try {
    const principal = await authenticateRequest(req);
    const tenantId = requireTenant(principal);
    authorize(principal, 'REQUIREMENT_CAMPAIGN_MANAGE', { tenantId });
    const body = await req.json().catch(() => ({}));

    return withIdempotency({
      request: req,
      routeId: 'requirementCampaign.create',
      principalKind: PrincipalKind.USER,
      principalId: principal.id,
      body,
      execute: async (tx, context) => {
        const periodo = parsePeriodo(body.periodo);
        const { fechaApertura, fechaLimite } = parseVentana(body.fechaApertura, body.fechaLimite);

        const existente = await tx.campanaRequerimientos.findUnique({
          where: { tenantId_periodo: { tenantId, periodo } },
          select: { id: true },
        });
        if (existente) {
          throw new ApiError(409, 'CONFLICT', 'Ya existe una campana para ese periodo');
        }

        const creada = await tx.campanaRequerimientos.create({
          data: { tenantId, periodo, fechaApertura, fechaLimite },
          select: campanaSelect,
        });

        await auditarRequerimiento(tx, {
          tenantId,
          principal,
          accion: 'CREAR',
          entidad: 'CampanaRequerimientos',
          entidadId: creada.id,
          descripcion: `Campana de requerimientos ${periodo} creada`,
          metadata: {
            commandId: context.commandId,
            periodo,
            fechaApertura: fechaApertura.toISOString(),
            fechaLimite: fechaLimite.toISOString(),
          },
        });

        await emitDomainEvents(tx, tenantId, context, actorFromPrincipal(principal), [{
          aggregateType: AggregateType.REQUIREMENT,
          // `campana:{id}` como discriminante, igual que `categoria:{id}` en
          // las mantenciones: campañas y respuestas comparten el agregado
          // REQUIREMENT y chocarían en la unique
          // (tenantId, aggregateType, aggregateId, aggregateVersion).
          aggregateId: `campana:${creada.id}`,
          aggregateVersion: creada.version,
          type: DomainEventType.RequirementChanged,
          changeKinds: ['created'],
          beforeScopes: [],
          afterScopes: requirementScopes(),
          queryKeys: requirementQueryKeys(tenantId, creada.id),
          payload: { campana: creada },
        }]);

        return successOutcome(creada, context.meta, 201);
      },
    });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}
