import { NextRequest } from 'next/server';
import { PrincipalKind } from '@prisma/client';
import { withIdempotency } from '@/lib/api/idempotency';
import { ApiError, jsonError, successOutcome, toApiError } from '@/lib/api/rest';
import { authenticateRequest } from '@/lib/auth/session';
import { requireSuperadmin } from '@/lib/auth/superadmin';
import { assertTenantVersion, loadTenantForCommand } from '@/lib/platform/queries';
import { tenantSnapshot, writePlatformAuditLog } from '@/lib/platform/audit';
import { requireReason } from '@/lib/platform/reason';
import { assertValidTransition, restoreTarget } from '@/lib/platform/state-machine';

type RouteParams = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, { params }: RouteParams) {
  try {
    const principal = await authenticateRequest(request);
    const superadmin = requireSuperadmin(principal);
    const { id } = await params;

    const body = (await request.json()) as Record<string, unknown>;
    const expectedTenantVersion = body.expectedTenantVersion;
    if (typeof expectedTenantVersion !== 'number') {
      throw new ApiError(400, 'BAD_REQUEST', 'expectedTenantVersion es requerido');
    }
    const reason = requireReason(body);

    return withIdempotency({
      request,
      routeId: 'platform.tenant.restore',
      principalKind: PrincipalKind.USER,
      principalId: superadmin.id,
      body: { id, expectedTenantVersion, reason },
      execute: async (tx, context) => {
        const before = await loadTenantForCommand(tx, id);
        assertValidTransition('restore', before.status);
        assertTenantVersion(before, expectedTenantVersion);

        // Origin-aware: a draft that never went ACTIVE resumes at
        // PREPARATION; a previously active institution lands in SUSPENDED
        // so the operator reviews it before a separate reactivate.
        const target = restoreTarget(before.firstActivatedAt);
        const restored = await tx.tenant.update({
          where: { id },
          data: { status: target, statusChangedAt: new Date(), version: { increment: 1 } },
        });
        await writePlatformAuditLog(tx, {
          tenantId: id,
          actorUserId: superadmin.id,
          commandId: context.commandId,
          action: 'platform.tenant.restore',
          entityType: 'Tenant',
          entityId: id,
          reason,
          beforeSnapshot: tenantSnapshot(before),
          afterSnapshot: tenantSnapshot(restored),
        });
        return successOutcome(
          { id: restored.id, status: restored.status, version: restored.version },
          context.meta,
        );
      },
    });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}
