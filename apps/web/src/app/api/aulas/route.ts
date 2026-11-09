import { NextRequest } from 'next/server';
import { PrincipalKind } from '@prisma/client';
import { withIdempotency } from '@/lib/api/idempotency';
import { ApiError, jsonError, jsonSuccess, successOutcome, toApiError } from '@/lib/api/rest';
import { hydrateSpacesLayout } from '@/lib/api/equipment-command';
import {
  AggregateType, DomainEventType, actorFromPrincipal, emitDomainEvents, spaceQueryKeys, spaceScopes,
} from '@/lib/api/realtime-events';
import { authorize, requireTenant } from '@/lib/auth/authorize';
import { authenticateRequest } from '@/lib/auth/session';
import { assertQuotaAvailable } from '@/lib/platform/quotas';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try { const principal = await authenticateRequest(req); if (!principal.tenantId) throw new ApiError(403, 'FORBIDDEN', 'Operacion no autorizada');
    authorize(principal, 'SUPPORT_OR_ADMIN', { tenantId: principal.tenantId });
    const aulas = await prisma.aula.findMany({ where: { tenantId: principal.tenantId, ...(principal.kind === 'DESKTOP_CREDENTIAL' ? { equipos: { some: { credencialDocenteId: principal.id } } } : {}) }, include: { piso: true }, orderBy: { id: 'asc' } });
    return jsonSuccess(await hydrateSpacesLayout(prisma, principal.tenantId, aulas));
  } catch (error) { return jsonError(toApiError(error)); }
}

export async function POST(req: NextRequest) {
  try { const principal = await authenticateRequest(req); const tenantId = requireTenant(principal); authorize(principal, 'ADMIN', { tenantId });
    const body = await req.json().catch(() => ({}));
    return withIdempotency({ request: req, routeId: 'classroom.create', principalKind: PrincipalKind.USER, principalId: principal.id, body,
      execute: async (tx, context) => {
        if (typeof body.nombre !== 'string' || !body.nombre.trim()) throw new ApiError(400, 'BAD_REQUEST', 'nombre es obligatorio');
        await assertQuotaAvailable(tx, { tenantId, dimension: 'SPACES', delta: 1 });
        const created = await tx.aula.create({ data: { tenantId, nombre: body.nombre.trim(), numero: body.numero ? String(body.numero) : null } });
        await emitDomainEvents(tx, tenantId, context, actorFromPrincipal(principal), [{
          aggregateType: AggregateType.CLASSROOM, aggregateId: String(created.id), aggregateVersion: created.version,
          type: DomainEventType.ClassroomChanged, changeKinds: ['created'],
          beforeScopes: [], afterScopes: spaceScopes('classroom', created),
          queryKeys: spaceQueryKeys(tenantId, 'classroom', created),
          payload: { aulaId: created.id, nombre: created.nombre, pisoId: created.pisoId },
        }]);
        return successOutcome(created, context.meta, 201);
      } });
  } catch (error) { return jsonError(toApiError(error)); }
}
