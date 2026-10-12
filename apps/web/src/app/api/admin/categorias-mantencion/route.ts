import { NextRequest } from 'next/server';
import { PrincipalKind } from '@prisma/client';
import { withIdempotency } from '@/lib/api/idempotency';
import { parseCategoriaDescripcion, parseCategoriaNombre } from '@/lib/api/maintenance-command';
import {
  DomainEventType,
  AggregateType,
  actorFromPrincipal,
  emitDomainEvents,
  maintenanceCategoryQueryKeys,
  maintenanceScopes,
} from '@/lib/api/realtime-events';
import { ApiError, jsonError, jsonSuccess, successOutcome, toApiError } from '@/lib/api/rest';
import { authorize, requireTenant } from '@/lib/auth/authorize';
import { authenticateRequest } from '@/lib/auth/session';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

// GET /api/admin/categorias-mantencion - Catálogo completo con su uso
export async function GET(req: NextRequest) {
  try {
    const principal = await authenticateRequest(req);
    const tenantId = requireTenant(principal);
    authorize(principal, 'ADMIN', { tenantId });
    return jsonSuccess(await prisma.categoriaMantencion.findMany({
      where: { tenantId },
      orderBy: { nombre: 'asc' },
      include: { _count: { select: { registros: true } } },
    }));
  } catch (error) {
    return jsonError(toApiError(error));
  }
}

// POST /api/admin/categorias-mantencion - Crear categoría
export async function POST(req: NextRequest) {
  try {
    const principal = await authenticateRequest(req);
    const tenantId = requireTenant(principal);
    authorize(principal, 'ADMIN', { tenantId });
    const body = await req.json().catch(() => ({}));

    return withIdempotency({
      request: req,
      routeId: 'maintenanceCategory.create',
      principalKind: PrincipalKind.USER,
      principalId: principal.id,
      body,
      execute: async (tx, context) => {
        const nombre = parseCategoriaNombre(body.nombre);
        const descripcion = parseCategoriaDescripcion(body.descripcion);
        const existing = await tx.categoriaMantencion.findUnique({ where: { tenantId_nombre: { tenantId, nombre } } });
        if (existing) throw new ApiError(409, 'CONFLICT', 'La categoria ya existe');

        const created = await tx.categoriaMantencion.create({ data: { tenantId, nombre, descripcion } });

        await emitDomainEvents(tx, tenantId, context, actorFromPrincipal(principal), [{
          aggregateType: AggregateType.MAINTENANCE,
          // El catálogo no es un agregado con versión propia: se identifica
          // como `categoria:{id}` para no chocar con los registros, que usan
          // el id desnudo en la misma unique (tenant, tipo, id, version).
          aggregateId: `categoria:${created.id}`,
          aggregateVersion: created.version,
          type: DomainEventType.MaintenanceChanged,
          changeKinds: ['created'],
          beforeScopes: [],
          afterScopes: maintenanceScopes(),
          queryKeys: maintenanceCategoryQueryKeys(tenantId),
          payload: { categoria: created },
        }]);

        return successOutcome(created, context.meta, 201);
      },
    });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}
