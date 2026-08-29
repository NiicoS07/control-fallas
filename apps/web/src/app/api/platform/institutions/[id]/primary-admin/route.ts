import { NextRequest } from 'next/server';
import { PrincipalKind } from '@prisma/client';
import { withIdempotency } from '@/lib/api/idempotency';
import { ApiError, jsonError, successOutcome, toApiError } from '@/lib/api/rest';
import { authenticateRequest } from '@/lib/auth/session';
import { requireSuperadmin } from '@/lib/auth/superadmin';
import { loadTenantAdminForCommand } from '@/lib/platform/admins';
import { writePlatformAuditLog } from '@/lib/platform/audit';
import { assertTenantVersion, loadTenantForCommand } from '@/lib/platform/queries';
import { requireReason } from '@/lib/platform/reason';

type RouteParams = { params: Promise<{ id: string }> };

/**
 * Reassigns Tenant.primaryAdminId to another admin of the same institution.
 * Never touches the Usuario row itself and never emits a domain event — the
 * primary-admin flag has no realtime consumer today (only the platform
 * dashboard reads it, via GET .../admins).
 */
export async function PUT(request: NextRequest, { params }: RouteParams) {
  try {
    const principal = await authenticateRequest(request);
    const superadmin = requireSuperadmin(principal);
    const { id: tenantId } = await params;

    const body = (await request.json()) as Record<string, unknown>;
    const expectedTenantVersion = body.expectedTenantVersion;
    if (typeof expectedTenantVersion !== 'number') {
      throw new ApiError(400, 'BAD_REQUEST', 'expectedTenantVersion es requerido');
    }
    const userId = typeof body.userId === 'string' ? body.userId.trim() : '';
    if (!userId) throw new ApiError(400, 'BAD_REQUEST', 'userId es requerido');
    const reason = requireReason(body);

    return withIdempotency({
      request,
      routeId: 'platform.tenant.primaryAdmin.set',
      principalKind: PrincipalKind.USER,
      principalId: superadmin.id,
      body: { tenantId, expectedTenantVersion, userId, reason },
      execute: async (tx, context) => {
        const tenant = await loadTenantForCommand(tx, tenantId);
        assertTenantVersion(tenant, expectedTenantVersion);

        // Scoped to tenantId + role ADMIN so a cross-tenant userId 404s
        // without revealing whether the id exists elsewhere.
        const target = await loadTenantAdminForCommand(tx, tenantId, userId);
        if (target.accountState === 'DISABLED') {
          throw new ApiError(
            409,
            'TENANT_STATE_CONFLICT',
            'El administrador seleccionado esta deshabilitado',
          );
        }

        const before = { primaryAdminId: tenant.primaryAdminId, version: tenant.version };
        const updated = await tx.tenant.update({
          where: { id: tenantId },
          data: { primaryAdminId: target.id, version: { increment: 1 } },
        });
        const after = { primaryAdminId: updated.primaryAdminId, version: updated.version };

        await writePlatformAuditLog(tx, {
          tenantId,
          actorUserId: superadmin.id,
          commandId: context.commandId,
          action: 'platform.tenant.primaryAdmin.set',
          entityType: 'Tenant',
          entityId: tenantId,
          reason,
          beforeSnapshot: before,
          afterSnapshot: after,
        });

        return successOutcome(
          { id: updated.id, primaryAdminId: updated.primaryAdminId, version: updated.version },
          context.meta,
        );
      },
    });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}
