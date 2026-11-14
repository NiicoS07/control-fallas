import { NextRequest } from 'next/server';
import { PrincipalKind } from '@prisma/client';
import { withIdempotency } from '@/lib/api/idempotency';
import {
  autorNombre,
  parseClase,
  parseDescripcion,
  parseFechaRealizacion,
  parseOptionalPositiveInt,
  parsePositiveInt,
  registroSelect,
  registroWhere,
  resolveReferencias,
} from '@/lib/api/maintenance-command';
import {
  AggregateType,
  DomainEventType,
  actorFromPrincipal,
  emitDomainEvents,
  maintenanceQueryKeys,
  maintenanceScopes,
} from '@/lib/api/realtime-events';
import { ApiError, jsonError, jsonSuccess, successOutcome, toApiError } from '@/lib/api/rest';
import { authorize, requireTenant } from '@/lib/auth/authorize';
import { authenticateRequest } from '@/lib/auth/session';
import { prisma } from '@/lib/prisma';
import { resolverNombresUsuarios } from '@/lib/usuarios/nombres';

export const dynamic = 'force-dynamic';

// GET /api/mantenciones - Lista paginada del registro interno (RF040/RF042)
export async function GET(req: NextRequest) {
  try {
    const principal = await authenticateRequest(req);
    const tenantId = requireTenant(principal);
    authorize(principal, 'SUPPORT_OR_ADMIN', { tenantId });

    const search = new URL(req.url).searchParams;
    const pagina = Math.max(1, Number(search.get('pagina')) || 1);
    const limite = Math.min(100, Math.max(1, Number(search.get('limite')) || 20));
    const where = registroWhere(tenantId, search);

    const [registros, total] = await Promise.all([
      prisma.registroMantencion.findMany({
        where,
        select: registroSelect,
        orderBy: [{ fechaRealizacion: 'desc' }, { id: 'desc' }],
        skip: (pagina - 1) * limite,
        take: limite,
      }),
      prisma.registroMantencion.count({ where }),
    ]);

    const nombres = await resolverNombresUsuarios(tenantId, registros.map((registro) => registro.autorId));
    return jsonSuccess({
      registros: registros.map((registro) => ({
        ...registro,
        autorNombre: (registro.autorId && nombres.get(registro.autorId)) || registro.autorNombre,
      })),
      total,
      pagina,
      limite,
      totalPaginas: Math.ceil(total / limite),
    });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}

// POST /api/mantenciones - Carga rápida de una mantención (RF040)
export async function POST(req: NextRequest) {
  try {
    const principal = await authenticateRequest(req);
    const tenantId = requireTenant(principal);
    authorize(principal, 'SUPPORT_OR_ADMIN', { tenantId });
    const body = await req.json().catch(() => ({}));

    return withIdempotency({
      request: req,
      routeId: 'maintenance.create',
      principalKind: PrincipalKind.USER,
      principalId: principal.id,
      body,
      execute: async (tx, context) => {
        const categoriaId = parsePositiveInt(body.categoriaId, 'categoriaId');
        const laboratorioId = parsePositiveInt(body.laboratorioId, 'laboratorioId');
        const equipoId = parseOptionalPositiveInt(body.equipoId, 'equipoId');
        const equipoIdsInput: number[] | null = Array.isArray(body.equipoIds)
          ? [...new Set<number>((body.equipoIds as unknown[]).map((value) => parsePositiveInt(value, 'equipoIds')))]
          : null;
        if (Array.isArray(body.equipoIds) && equipoId !== null) {
          throw new ApiError(400, 'BAD_REQUEST', 'Envía equipoId o equipoIds, no ambos');
        }
        const ticketId = parseOptionalPositiveInt(body.ticketId, 'ticketId');
        const clase = parseClase(body.clase);
        const descripcion = parseDescripcion(body.descripcion);
        const fechaRealizacion = parseFechaRealizacion(body.fechaRealizacion);

        const ids: Array<number | null> = equipoIdsInput ?? (equipoId !== null ? [equipoId] : [null]);
        if (equipoIdsInput && equipoIdsInput.length === 0) {
          throw new ApiError(400, 'BAD_REQUEST', 'Selecciona al menos un equipo o registra el trabajo para toda la sala');
        }
        for (const id of ids) {
          await resolveReferencias(
            tx,
            tenantId,
            { categoriaId, laboratorioId, equipoId: id, ticketId },
            { requireCategoriaActiva: true },
          );
        }
        const nombreAutor = await autorNombre(tx, principal);
        const created = [];
        for (const id of ids) {
          created.push(await tx.registroMantencion.create({
            data: {
              tenantId,
              categoriaId,
              laboratorioId,
              equipoId: id,
              ticketId,
              clase,
              descripcion,
              ...(fechaRealizacion ? { fechaRealizacion } : {}),
              autorId: principal.id,
              autorNombre: nombreAutor,
            },
            select: registroSelect,
          }));
        }

        await emitDomainEvents(tx, tenantId, context, actorFromPrincipal(principal), created.map((registro) => ({
          aggregateType: AggregateType.MAINTENANCE,
          aggregateId: String(registro.id),
          aggregateVersion: registro.version,
          type: DomainEventType.MaintenanceChanged,
          changeKinds: ['created'],
          beforeScopes: [],
          afterScopes: maintenanceScopes(),
          queryKeys: maintenanceQueryKeys(tenantId, [registro.equipo?.id]),
          payload: { registro },
        })));

        return successOutcome({ ...created[0], registros: created, cantidad: created.length }, context.meta, 201);
      },
    });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}
