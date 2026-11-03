import { NextRequest } from 'next/server';
import { PrincipalKind } from '@prisma/client';
import { withIdempotency } from '@/lib/api/idempotency';
import { ApiError, emptyOutcome, jsonError, jsonSuccess, successOutcome, toApiError } from '@/lib/api/rest';
import { applyAuthoritativeEquipmentLayout, cleanFloorLayoutReference, hydrateLayoutEquipos, parseConfirmedUnassignIds } from '@/lib/api/equipment-command';
import {
  AggregateType, DomainEventType, type DomainEventDraft, actorFromPrincipal, emitDomainEvents,
  spaceQueryKeys, spaceScopes, spaceTransitionQueryKeys,
} from '@/lib/api/realtime-events';
import { borrarEspacioConGuardas } from '@/lib/api/space-command';
import { numericId, principalName } from '@/lib/api/ticket-command';
import { authorize, requireTenant } from '@/lib/auth/authorize';
import { authenticateRequest } from '@/lib/auth/session';
import { prisma } from '@/lib/prisma';

/** Authz resolves before any Idempotency-Key lookup or claim; a rejected principal contributes zero command outcomes. */
async function authorizeClassroomCommand(tenantId: string, id: number) {
  const snapshot = await prisma.aula.findUnique({ where: { tenantId_id: { tenantId, id } }, select: { tenantId: true } });
  if (!snapshot) throw new ApiError(404, 'NOT_FOUND', 'Aula no encontrada');
  return snapshot;
}

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  try { const principal = await authenticateRequest(req); const id = numericId(params.id); const item = await prisma.aula.findUnique({ where: { id }, include: {
      piso: true,
      equipos: { include: { tipo: true, marca: true, modelo: true, credencialDocente: { select: { id: true, username: true } } } },
    } });
    if (!item) throw new ApiError(404, 'NOT_FOUND', 'Aula no encontrada'); authorize(principal, 'SPACE_READ', { ...item, credentialIds: item.equipos.map((equipment) => equipment.credencialDocenteId).filter((id): id is string => Boolean(id)) });
    const equiposById = new Map(item.equipos.map((equipo) => [equipo.id, equipo]));
    return jsonSuccess({ ...item, layoutJson: hydrateLayoutEquipos(item.layoutJson, equiposById) });
  } catch (error) { return jsonError(toApiError(error)); }
}
export async function PUT(req: NextRequest, { params }: { params: { id: string } }) {
  try { const principal = await authenticateRequest(req); const id = numericId(params.id); const tenantId = requireTenant(principal);
    authorize(principal, 'ADMIN', await authorizeClassroomCommand(tenantId, id));
    const body = await req.json().catch(() => ({}));
    return withIdempotency({ request: req, routeId: 'classroom.update', principalKind: PrincipalKind.USER, principalId: principal.id, body,
      execute: async (tx, context) => { const current = await tx.aula.findUnique({ where: { tenantId_id: { tenantId, id } } }); if (!current) throw new ApiError(404, 'NOT_FOUND', 'Aula no encontrada');
        const pisoId = body.pisoId === null ? null : body.pisoId !== undefined ? Number(body.pisoId) : current.pisoId;
        if (pisoId && !await tx.piso.findUnique({ where: { tenantId_id: { tenantId, id: pisoId } } })) throw new ApiError(404, 'NOT_FOUND', 'Piso no encontrado');
        const nombre = typeof body.nombre === 'string' ? body.nombre.trim() : current.nombre;
        const numero = body.numero === null || typeof body.numero === 'string' || typeof body.numero === 'number' ? (body.numero === null ? null : String(body.numero)) : current.numero;

        // A body carrying layoutJson is the authoritative composite command: it
        // owns equipment membership, so the FK/status reconciliation and the
        // space's own field update happen atomically in one Serializable pass.
        if (body.layoutJson !== undefined) {
          const result = await applyAuthoritativeEquipmentLayout(tx, {
            tenantId, kind: 'classroom', current, next: { nombre, numero, pisoId, layoutJson: body.layoutJson },
            responsible: principalName(principal), confirmedUnassignIds: parseConfirmedUnassignIds(body),
          });
          await emitDomainEvents(tx, tenantId, context, actorFromPrincipal(principal), result.drafts);
          return successOutcome(result.updated, context.meta);
        }

        const cas = await tx.aula.updateMany({ where: { tenantId, id, version: current.version }, data: { nombre, numero, pisoId, version: { increment: 1 } } });
        if (cas.count !== 1) throw new ApiError(409, 'CONFLICT', 'El aula fue modificada por otra operacion, reintente');
        const updated = await tx.aula.findUniqueOrThrow({ where: { tenantId_id: { tenantId, id } } });
        await emitDomainEvents(tx, tenantId, context, actorFromPrincipal(principal), [{
          aggregateType: AggregateType.CLASSROOM, aggregateId: String(updated.id), aggregateVersion: updated.version,
          type: DomainEventType.ClassroomChanged, changeKinds: ['updated'],
          beforeScopes: spaceScopes('classroom', current), afterScopes: spaceScopes('classroom', updated),
          queryKeys: spaceTransitionQueryKeys(tenantId, 'classroom', current, updated),
          payload: { aulaId: updated.id, nombre: updated.nombre, pisoId: updated.pisoId },
        }]);
        return successOutcome(updated, context.meta); } });
  } catch (error) { return jsonError(toApiError(error)); }
}
export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  try { const principal = await authenticateRequest(req); const id = numericId(params.id); const tenantId = requireTenant(principal);
    authorize(principal, 'ADMIN', await authorizeClassroomCommand(tenantId, id));
    return withIdempotency({ request: req, routeId: 'classroom.delete', principalKind: PrincipalKind.USER, principalId: principal.id, body: {},
    execute: async (tx, context) => { const current = await tx.aula.findUnique({ where: { tenantId_id: { tenantId, id } }, include: { equipos: { select: { id: true } } } }); if (!current) throw new ApiError(404, 'NOT_FOUND', 'Aula no encontrada');
      if (current.equipos.length) throw new ApiError(409, 'CONFLICT', 'El aula contiene equipos');
      // Igual que en un laboratorio: las respuestas de requerimientos atan el
      // aula con FK RESTRICT para no perder el historico. (Las mantenciones
      // solo apuntan a laboratorios, asi que ese conteo no aplica aca.)
      await borrarEspacioConGuardas(tx, { tenantId, kind: 'classroom', id, version: current.version });
      const drafts: DomainEventDraft[] = [{
        aggregateType: AggregateType.CLASSROOM, aggregateId: String(id), aggregateVersion: current.version + 1,
        type: DomainEventType.ClassroomChanged, changeKinds: ['deleted'],
        beforeScopes: spaceScopes('classroom', current), afterScopes: [],
        queryKeys: spaceQueryKeys(tenantId, 'classroom', current),
        payload: { aulaId: id },
      }];
      if (current.pisoId) {
        const floorDraft = await cleanFloorLayoutReference(tx, tenantId, current.pisoId, 'classroom', id);
        if (floorDraft) drafts.push(floorDraft);
      }
      await emitDomainEvents(tx, tenantId, context, actorFromPrincipal(principal), drafts);
      return emptyOutcome(); } });
  } catch (error) { return jsonError(toApiError(error)); }
}
