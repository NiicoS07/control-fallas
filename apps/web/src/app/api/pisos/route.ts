import { NextRequest } from 'next/server';
import { PrincipalKind, TipoPisoEnum } from '@prisma/client';
import { withIdempotency } from '@/lib/api/idempotency';
import { ApiError, jsonError, jsonSuccess, successOutcome, toApiError } from '@/lib/api/rest';
import { hydrateSpacesLayout } from '@/lib/api/equipment-command';
import {
  AggregateType, DomainEventType, actorFromPrincipal, emitDomainEvents, floorQueryKeys, floorScopes,
} from '@/lib/api/realtime-events';
import { authorize, requireTenant } from '@/lib/auth/authorize';
import { authenticateRequest } from '@/lib/auth/session';
import { assertQuotaAvailable } from '@/lib/platform/quotas';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try { const principal = await authenticateRequest(req); if (!principal.tenantId) throw new ApiError(403, 'FORBIDDEN', 'Operacion no autorizada');
    authorize(principal, 'SUPPORT_OR_ADMIN', { tenantId: principal.tenantId });
    const pisos = await prisma.piso.findMany({ where: { tenantId: principal.tenantId, ...(principal.kind === 'DESKTOP_CREDENTIAL' ? { OR: [
      { laboratorios: { some: { equipos: { some: { credencialDocenteId: principal.id } } } } },
      { aulas: { some: { equipos: { some: { credencialDocenteId: principal.id } } } } },
    ] } : {}) }, include: {
      laboratorios: { include: { equipos: { select: { id: true, estadoTecnico: true, estadoOperativo: true } } } },
      aulas: { include: { equipos: { select: { id: true, estadoTecnico: true, estadoOperativo: true } } } },
    }, orderBy: { numero: 'asc' } });

    // `laboratorios[]`/`aulas[]` carry their own `layoutJson` scalar as-is
    // (same stale embedded-equipo snapshot as `/api/laboratorios` /
    // `/api/aulas`); hydrate both in one extra query each, independent of
    // floor count, then re-zip into the floors by id.
    const hydratedLabs = await hydrateSpacesLayout(prisma, principal.tenantId, pisos.flatMap((piso) => piso.laboratorios));
    const hydratedAulas = await hydrateSpacesLayout(prisma, principal.tenantId, pisos.flatMap((piso) => piso.aulas));
    const labsById = new Map(hydratedLabs.map((lab) => [lab.id, lab]));
    const aulasById = new Map(hydratedAulas.map((aula) => [aula.id, aula]));
    return jsonSuccess(pisos.map((piso) => ({
      ...piso,
      laboratorios: piso.laboratorios.map((lab) => labsById.get(lab.id) ?? lab),
      aulas: piso.aulas.map((aula) => aulasById.get(aula.id) ?? aula),
    })));
  } catch (error) { return jsonError(toApiError(error)); }
}

export async function POST(req: NextRequest) {
  try { const principal = await authenticateRequest(req); const tenantId = requireTenant(principal); authorize(principal, 'ADMIN', { tenantId });
    const body = await req.json().catch(() => ({}));
    return withIdempotency({ request: req, routeId: 'floor.create', principalKind: PrincipalKind.USER, principalId: principal.id, body,
      execute: async (tx, context) => {
        const numero = Number(body.numero);
        if (typeof body.nombre !== 'string' || !body.nombre.trim() || !Number.isInteger(numero) || !Object.values(TipoPisoEnum).includes(body.tipo)) throw new ApiError(400, 'BAD_REQUEST', 'Datos de piso invalidos');
        await assertQuotaAvailable(tx, { tenantId, dimension: 'SPACES', delta: 1 });
        const created = await tx.piso.create({ data: { tenantId, nombre: body.nombre.trim(), numero, tipo: body.tipo } });
        await emitDomainEvents(tx, tenantId, context, actorFromPrincipal(principal), [{
          aggregateType: AggregateType.FLOOR, aggregateId: String(created.id), aggregateVersion: created.version,
          type: DomainEventType.FloorChanged, changeKinds: ['created'],
          beforeScopes: [], afterScopes: floorScopes(created.id),
          queryKeys: floorQueryKeys(tenantId, created.id),
          payload: { pisoId: created.id, nombre: created.nombre, numero: created.numero, tipo: created.tipo },
        }]);
        return successOutcome(created, context.meta, 201);
      } });
  } catch (error) { return jsonError(toApiError(error)); }
}
