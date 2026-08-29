import { NextRequest } from 'next/server';
import { PrincipalKind, RevocationReason, TenantStatus } from '@prisma/client';
import { withIdempotency } from '@/lib/api/idempotency';
import { ApiError, jsonError, successOutcome, toApiError } from '@/lib/api/rest';
import { authenticateRequest } from '@/lib/auth/session';
import { requireSuperadmin } from '@/lib/auth/superadmin';
import { assertTenantVersion, loadTenantForCommand } from '@/lib/platform/queries';
import { tenantSnapshot, writePlatformAuditLog } from '@/lib/platform/audit';
import { requireReason } from '@/lib/platform/reason';
import { assertValidTransition } from '@/lib/platform/state-machine';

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
      routeId: 'platform.tenant.suspend',
      principalKind: PrincipalKind.USER,
      principalId: superadmin.id,
      body: { id, expectedTenantVersion, reason },
      execute: async (tx, context) => {
        const before = await loadTenantForCommand(tx, id);
        assertValidTransition('suspend', before.status);
        assertTenantVersion(before, expectedTenantVersion);

        const now = new Date();
        const newEpoch = before.accessEpoch + 1;
        const suspended = await tx.tenant.update({
          where: { id },
          data: {
            status: TenantStatus.SUSPENDED,
            accessEpoch: newEpoch,
            statusChangedAt: now,
            version: { increment: 1 },
          },
        });
        // Consumption (worker claim/dispatch) is ticket 4's scope; this
        // transaction only needs to durably record the control atomically
        // with the state change.
        await tx.tenantRevocation.create({
          data: { tenantId: id, accessEpoch: newEpoch, reason: RevocationReason.TENANT_SUSPENDED },
        });
        await writePlatformAuditLog(tx, {
          tenantId: id,
          actorUserId: superadmin.id,
          commandId: context.commandId,
          action: 'platform.tenant.suspend',
          entityType: 'Tenant',
          entityId: id,
          reason,
          beforeSnapshot: tenantSnapshot(before),
          afterSnapshot: tenantSnapshot(suspended),
        });
        return successOutcome(
          { id: suspended.id, status: suspended.status, version: suspended.version, accessEpoch: suspended.accessEpoch },
          context.meta,
        );
      },
    });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}
