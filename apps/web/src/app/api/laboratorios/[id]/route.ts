import { desktopFloorSelect } from '@/lib/api/desktop-space-metadata';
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
async function authorizeLaboratoryCommand(tenantId: string, id: number) {
  const snapshot = await prisma.laboratorio.findUnique({ where: { tenantId_id: { tenantId, id } }, select: { tenantId: true } });
  if (!snapshot) throw new ApiError(404, 'NOT_FOUND', 'Laboratorio no encontrado');
  return snapshot;
}

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  try { const principal = await authenticateRequest(req); const id = numericId(params.id); const item = await prisma.laboratorio.findUnique({ where: { id }, include: {
      piso: principal.kind === 'DESKTOP_CREDENTIAL' ? { select: desktopFloorSelect } : true,
      credencialDocente: { select: { id: true, username: true, activo: true } },
      equipos: { include: { tipo: true, marca: true, modelo: true, credencialDocente: { select: { id: true, username: true } } } },
    } });
    if (!item) throw new ApiError(404, 'NOT_FOUND', 'Laboratorio no encontrado'); authorize(principal, 'SPACE_READ', { tenantId: item.tenantId, laboratorioId: item.id });
    const equiposById = new Map(item.equipos.map((equipo) => [equipo.id, equipo]));
    return jsonSuccess({ ...item, layoutJson: hydrateLayoutEquipos(item.layoutJson, equiposById) });
  } catch (error) { return jsonError(toApiError(error)); }
}
export async function PUT(req: NextRequest, { params }: { params: { id: string } }) {
  try { const principal = await authenticateRequest(req); const id = numericId(params.id); const tenantId = requireTenant(principal);
    authorize(principal, 'ADMIN', await authorizeLaboratoryCommand(tenantId, id));
    const body = await req.json().catch(() => ({}));
    return withIdempotency({ request: req, routeId: 'lab.update', principalKind: PrincipalKind.USER, principalId: principal.id, body,
      execute: async (tx, context) => { const current = await tx.laboratorio.findUnique({ where: { tenantId_id: { tenantId, id } } }); if (!current) throw new ApiError(404, 'NOT_FOUND', 'Laboratorio no encontrado');
        const pisoId = body.pisoId === null ? null : body.pisoId !== undefined ? Number(body.pisoId) : current.pisoId;
        if (pisoId && !await tx.piso.findUnique({ where: { tenantId_id: { tenantId, id: pisoId } } })) throw new ApiError(404, 'NOT_FOUND', 'Piso no encontrado');
        const nombre = typeof body.nombre === 'string' ? body.nombre.trim() : current.nombre;
        const numero = body.numero === null || typeof body.numero === 'string' || typeof body.numero === 'number' ? (body.numero === null ? null : String(body.numero)) : current.numero;

        // A body carrying layoutJson is the authoritative composite command: it
        // owns equipment membership, so the FK/status reconciliation and the
        // space's own field update happen atomically in one Serializable pass.
        if (body.layoutJson !== undefined) {
          const result = await applyAuthoritativeEquipmentLayout(tx, {
            tenantId, kind: 'lab', current, next: { nombre, numero, pisoId, layoutJson: body.layoutJson },
            responsible: principalName(principal), confirmedUnassignIds: parseConfirmedUnassignIds(body),
          });
          await emitDomainEvents(tx, tenantId, context, actorFromPrincipal(principal), result.drafts);
          return successOutcome(result.updated, context.meta);
        }

        const cas = await tx.laboratorio.updateMany({ where: { tenantId, id, version: current.version }, data: { nombre, numero, pisoId, version: { increment: 1 } } });
        if (cas.count !== 1) throw new ApiError(409, 'CONFLICT', 'El laboratorio fue modificado por otra operacion, reintente');
        const updated = await tx.laboratorio.findUniqueOrThrow({ where: { tenantId_id: { tenantId, id } } });
        // Reparenting a space moves it between floor scopes, so before/after
        // differ and both floors' layout keys must be invalidated.
        await emitDomainEvents(tx, tenantId, context, actorFromPrincipal(principal), [{
          aggregateType: AggregateType.LABORATORY, aggregateId: String(updated.id), aggregateVersion: updated.version,
          type: DomainEventType.LaboratoryChanged, changeKinds: ['updated'],
          beforeScopes: spaceScopes('lab', current), afterScopes: spaceScopes('lab', updated),
          queryKeys: spaceTransitionQueryKeys(tenantId, 'lab', current, updated),
          payload: { laboratorioId: updated.id, nombre: updated.nombre, pisoId: updated.pisoId },
        }]);
        return successOutcome(updated, context.meta); } });
  } catch (error) { return jsonError(toApiError(error)); }
}
export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  try { const principal = await authenticateRequest(req); const id = numericId(params.id); const tenantId = requireTenant(principal);
    authorize(principal, 'ADMIN', await authorizeLaboratoryCommand(tenantId, id));
    return withIdempotency({ request: req, routeId: 'lab.delete', principalKind: PrincipalKind.USER, principalId: principal.id, body: {},
    execute: async (tx, context) => { const current = await tx.laboratorio.findUnique({ where: { tenantId_id: { tenantId, id } }, include: { equipos: { select: { id: true } } } }); if (!current) throw new ApiError(404, 'NOT_FOUND', 'Laboratorio no encontrado');
      if (await tx.credencialDocente.findFirst({ where: { tenantId, laboratorioId: id } })) {
        throw new ApiError(409, 'CONFLICT', 'El laboratorio tiene una credencial. Desvinculala antes de eliminarlo.');
      }
      if (current.equipos.length) throw new ApiError(409, 'CONFLICT', 'El laboratorio contiene equipos');
      if (await tx.ticket.count({ where: { tenantId, laboratorioId: id, mantencionProgramada: true } })) {
        throw new ApiError(409, 'ESPACIO_CON_MANTENCIONES', 'El laboratorio tiene mantenciones programadas; se conserva su historial.');
      }
      // Los equipos no son lo unico que ata un laboratorio: sus mantenciones y
      // sus respuestas de requerimientos tambien, con FK RESTRICT para no
      // perder el historico. Sin esta guarda la FK salia como 500.
      await borrarEspacioConGuardas(tx, { tenantId, kind: 'lab', id, version: current.version });
      const drafts: DomainEventDraft[] = [{
        aggregateType: AggregateType.LABORATORY, aggregateId: String(id), aggregateVersion: current.version + 1,
        type: DomainEventType.LaboratoryChanged, changeKinds: ['deleted'],
        beforeScopes: spaceScopes('lab', current), afterScopes: [],
        queryKeys: spaceQueryKeys(tenantId, 'lab', current),
        payload: { laboratorioId: id },
      }];
      // The floor's map grid loses this lab's cells in the same transaction. It
      // only becomes an aggregate that changed — and therefore only emits — when
      // a reference was actually removed.
      if (current.pisoId) {
        const floorDraft = await cleanFloorLayoutReference(tx, tenantId, current.pisoId, 'lab', id);
        if (floorDraft) drafts.push(floorDraft);
      }
      await emitDomainEvents(tx, tenantId, context, actorFromPrincipal(principal), drafts);
      return emptyOutcome(); } });
  } catch (error) { return jsonError(toApiError(error)); }
}
