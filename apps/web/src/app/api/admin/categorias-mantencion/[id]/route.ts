import { NextRequest } from 'next/server';
import { PrincipalKind } from '@prisma/client';
import { withIdempotency } from '@/lib/api/idempotency';
import { parseCategoriaDescripcion, parseCategoriaNombre } from '@/lib/api/maintenance-command';
import {
  AggregateType,
  DomainEventType,
  actorFromPrincipal,
  emitDomainEvents,
  maintenanceCategoryQueryKeys,
  maintenanceScopes,
} from '@/lib/api/realtime-events';
import { ApiError, emptyOutcome, jsonError, successOutcome, toApiError } from '@/lib/api/rest';
import { numericId } from '@/lib/api/ticket-command';
import { authorize, requireTenant } from '@/lib/auth/authorize';
import { authenticateRequest } from '@/lib/auth/session';

// PUT /api/admin/categorias-mantencion/[id] - Renombrar, redescribir o (des)activar
export async function PUT(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const principal = await authenticateRequest(req);
    const tenantId = requireTenant(principal);
    authorize(principal, 'ADMIN', { tenantId });
    const id = numericId(params.id, 'Categoria ID');
    const body = await req.json().catch(() => ({}));

    return withIdempotency({
      request: req,
      routeId: 'maintenanceCategory.update',
      principalKind: PrincipalKind.USER,
      principalId: principal.id,
      body,
      execute: async (tx, context) => {
        const current = await tx.categoriaMantencion.findFirst({ where: { tenantId, id } });
        if (!current) throw new ApiError(404, 'NOT_FOUND', 'Categoria no encontrada');

        const nombre = body.nombre === undefined ? current.nombre : parseCategoriaNombre(body.nombre);
        if (nombre !== current.nombre) {
          const duplicate = await tx.categoriaMantencion.findFirst({
            where: { tenantId, nombre, NOT: { id } },
            select: { id: true },
          });
          if (duplicate) throw new ApiError(409, 'CONFLICT', 'La categoria ya existe');
        }

        const updated = await tx.categoriaMantencion.update({
          where: { tenantId_id: { tenantId, id }, version: current.version },
          data: {
            nombre,
            ...(body.descripcion !== undefined ? { descripcion: parseCategoriaDescripcion(body.descripcion) } : {}),
            ...(typeof body.activo === 'boolean' ? { activo: body.activo } : {}),
            version: { increment: 1 },
          },
        });

        await emitDomainEvents(tx, tenantId, context, actorFromPrincipal(principal), [{
          aggregateType: AggregateType.MAINTENANCE,
          aggregateId: `categoria:${id}`,
          aggregateVersion: updated.version,
          type: DomainEventType.MaintenanceChanged,
          changeKinds: ['updated'],
          beforeScopes: maintenanceScopes(),
          afterScopes: maintenanceScopes(),
          queryKeys: maintenanceCategoryQueryKeys(tenantId),
          payload: { categoria: updated },
        }]);

        return successOutcome(updated, context.meta);
      },
    });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}

// DELETE /api/admin/categorias-mantencion/[id] - Solo si no tiene registros
export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const principal = await authenticateRequest(req);
    const tenantId = requireTenant(principal);
    authorize(principal, 'ADMIN', { tenantId });
    const id = numericId(params.id, 'Categoria ID');

    return withIdempotency({
      request: req,
      routeId: 'maintenanceCategory.delete',
      principalKind: PrincipalKind.USER,
      principalId: principal.id,
      body: {},
      execute: async (tx, context) => {
        const current = await tx.categoriaMantencion.findFirst({
          where: { tenantId, id },
          include: { _count: { select: { registros: true } } },
        });
        if (!current) throw new ApiError(404, 'NOT_FOUND', 'Categoria no encontrada');
        // Igual que `TipoFalla`: una categoría con historial se desactiva, no
        // se borra, para no perder la clasificación de registros pasados.
        if (current._count.registros) {
          throw new ApiError(409, 'CONFLICT', 'La categoria tiene registros de mantencion');
        }

        await tx.categoriaMantencion.delete({ where: { tenantId_id: { tenantId, id } } });

        await emitDomainEvents(tx, tenantId, context, actorFromPrincipal(principal), [{
          aggregateType: AggregateType.MAINTENANCE,
          aggregateId: `categoria:${id}`,
          aggregateVersion: current.version + 1,
          type: DomainEventType.MaintenanceChanged,
          changeKinds: ['deleted'],
          beforeScopes: maintenanceScopes(),
          afterScopes: [],
          queryKeys: maintenanceCategoryQueryKeys(tenantId),
          payload: { categoriaId: id },
        }]);

        return emptyOutcome();
      },
    });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}
