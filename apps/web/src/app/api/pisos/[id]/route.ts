import { NextRequest } from 'next/server';
import { PrincipalKind, TipoPisoEnum } from '@prisma/client';
import { withIdempotency } from '@/lib/api/idempotency';
import { ApiError, emptyOutcome, jsonError, jsonSuccess, successOutcome, toApiError } from '@/lib/api/rest';
import { hydrateSpacesLayout } from '@/lib/api/equipment-command';
import {
  AggregateType, DomainEventType, actorFromPrincipal, emitDomainEvents, floorQueryKeys, floorScopes,
} from '@/lib/api/realtime-events';
import { numericId } from '@/lib/api/ticket-command';
import { authorize, requireTenant } from '@/lib/auth/authorize';
import { authenticateRequest } from '@/lib/auth/session';
import { prisma } from '@/lib/prisma';

/** Authz resolves before any Idempotency-Key lookup or claim; a rejected principal contributes zero command outcomes. */
async function authorizeFloorCommand(tenantId: string, id: number) {
  const snapshot = await prisma.piso.findUnique({ where: { tenantId_id: { tenantId, id } }, select: { tenantId: true } });
  if (!snapshot) throw new ApiError(404, 'NOT_FOUND', 'Piso no encontrado');
  return snapshot;
}

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  try { const principal = await authenticateRequest(req); const id = numericId(params.id); const item = await prisma.piso.findUnique({ where: { id }, include: { laboratorios: { include: { equipos: true } }, aulas: { include: { equipos: true } } } });
    if (!item) throw new ApiError(404, 'NOT_FOUND', 'Piso no encontrado'); authorize(principal, 'SPACE_READ', { ...item, credentialIds: [...item.laboratorios.flatMap((space) => space.equipos), ...item.aulas.flatMap((space) => space.equipos)].map((equipment) => equipment.credencialDocenteId).filter((credentialId): credentialId is string => Boolean(credentialId)) });
    // Same stale-embedded-layoutJson gap as the list endpoint, re-zipped by id.
    const [hydratedLabs, hydratedAulas] = await Promise.all([
      hydrateSpacesLayout(prisma, item.tenantId, item.laboratorios),
      hydrateSpacesLayout(prisma, item.tenantId, item.aulas),
    ]);
    const labsById = new Map(hydratedLabs.map((lab) => [lab.id, lab]));
    const aulasById = new Map(hydratedAulas.map((aula) => [aula.id, aula]));
    return jsonSuccess({
      ...item,
      laboratorios: item.laboratorios.map((lab) => labsById.get(lab.id) ?? lab),
      aulas: item.aulas.map((aula) => aulasById.get(aula.id) ?? aula),
    });
  } catch (error) { return jsonError(toApiError(error)); }
}
export async function PUT(req: NextRequest, { params }: { params: { id: string } }) {
  try { const principal = await authenticateRequest(req); const id = numericId(params.id); const tenantId = requireTenant(principal);
    authorize(principal, 'ADMIN', await authorizeFloorCommand(tenantId, id));
    const body = await req.json().catch(() => ({}));
    return withIdempotency({ request: req, routeId: 'floor.update', principalKind: PrincipalKind.USER, principalId: principal.id, body,
      execute: async (tx, context) => {
        if (body.tipo !== undefined && !Object.values(TipoPisoEnum).includes(body.tipo)) throw new ApiError(400, 'BAD_REQUEST', 'Tipo de piso invalido');
        if (body.numero !== undefined && !Number.isInteger(Number(body.numero))) throw new ApiError(400, 'BAD_REQUEST', 'Numero invalido');
        const current = await tx.piso.findUnique({ where: { tenantId_id: { tenantId, id } } }); if (!current) throw new ApiError(404, 'NOT_FOUND', 'Piso no encontrado');
        const cas = await tx.piso.updateMany({ where: { tenantId, id, version: current.version }, data: {
          ...(typeof body.nombre === 'string' ? { nombre: body.nombre.trim() } : {}), ...(body.numero !== undefined ? { numero: Number(body.numero) } : {}),
          ...(body.tipo !== undefined ? { tipo: body.tipo } : {}), ...(body.layoutJson !== undefined ? { layoutJson: body.layoutJson } : {}), version: { increment: 1 } } });
        if (cas.count !== 1) throw new ApiError(409, 'CONFLICT', 'El piso fue modificado por otra operacion, reintente');
        const updated = await tx.piso.findUniqueOrThrow({ where: { tenantId_id: { tenantId, id } } });
        // A floor has no parent space, so its scopes are stable across updates.
        const scopeSet = floorScopes(updated.id);
        await emitDomainEvents(tx, tenantId, context, actorFromPrincipal(principal), [{
          aggregateType: AggregateType.FLOOR, aggregateId: String(updated.id), aggregateVersion: updated.version,
          type: DomainEventType.FloorChanged, changeKinds: ['updated'],
          beforeScopes: scopeSet, afterScopes: scopeSet,
          queryKeys: floorQueryKeys(tenantId, updated.id),
          payload: { pisoId: updated.id, nombre: updated.nombre, numero: updated.numero, tipo: updated.tipo },
        }]);
        return successOutcome(updated, context.meta); } });
  } catch (error) { return jsonError(toApiError(error)); }
}
export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  try { const principal = await authenticateRequest(req); const id = numericId(params.id); const tenantId = requireTenant(principal);
    authorize(principal, 'ADMIN', await authorizeFloorCommand(tenantId, id));
    return withIdempotency({ request: req, routeId: 'floor.delete', principalKind: PrincipalKind.USER, principalId: principal.id, body: {},
    execute: async (tx, context) => { const current = await tx.piso.findUnique({ where: { tenantId_id: { tenantId, id } }, include: { laboratorios: { select: { id: true } }, aulas: { select: { id: true } } } });
      if (!current) throw new ApiError(404, 'NOT_FOUND', 'Piso no encontrado');
      if (current.laboratorios.length || current.aulas.length) throw new ApiError(409, 'CONFLICT', 'El piso contiene espacios');
      const cas = await tx.piso.deleteMany({ where: { tenantId, id, version: current.version } });
      if (cas.count !== 1) throw new ApiError(409, 'CONFLICT', 'El piso fue modificado por otra operacion, reintente');
      await emitDomainEvents(tx, tenantId, context, actorFromPrincipal(principal), [{
        aggregateType: AggregateType.FLOOR, aggregateId: String(id), aggregateVersion: current.version + 1,
        type: DomainEventType.FloorChanged, changeKinds: ['deleted'],
        beforeScopes: floorScopes(id), afterScopes: [],
        queryKeys: floorQueryKeys(tenantId, id),
        payload: { pisoId: id },
      }]);
      return emptyOutcome(); } });
  } catch (error) { return jsonError(toApiError(error)); }
}
