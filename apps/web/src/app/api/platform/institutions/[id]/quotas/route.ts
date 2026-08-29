import { NextRequest } from 'next/server';
import { PrincipalKind } from '@prisma/client';
import { withIdempotency } from '@/lib/api/idempotency';
import { ApiError, jsonError, jsonSuccess, successOutcome, toApiError } from '@/lib/api/rest';
import { authenticateRequest } from '@/lib/auth/session';
import { requireSuperadmin } from '@/lib/auth/superadmin';
import {
  quotaAlerts, updateQuotaLimits, validateExpectedQuotaVersion, validateQuotaLimits,
} from '@/lib/platform/quotas';
import { computeQuotaUsage } from '@/lib/platform/quota-usage';
import { requireReason } from '@/lib/platform/reason';
import { prisma } from '@/lib/prisma';

type RouteParams = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, { params }: RouteParams) {
  try {
    const principal = await authenticateRequest(request);
    requireSuperadmin(principal);
    const { id } = await params;

    const tenant = await prisma.tenant.findUnique({ where: { id }, select: { id: true, quota: true } });
    if (!tenant) throw new ApiError(404, 'NOT_FOUND', 'Institucion no encontrada');

    const usage = await computeQuotaUsage(prisma, id);

    return jsonSuccess({
      tenantId: id,
      version: tenant.quota?.version ?? null,
      limits: tenant.quota
        ? {
          maxAdmins: tenant.quota.maxAdmins,
          maxSupportUsers: tenant.quota.maxSupportUsers,
          maxEquipment: tenant.quota.maxEquipment,
          maxSpaces: tenant.quota.maxSpaces,
        }
        : null,
      usage,
      alerts: tenant.quota ? quotaAlerts(usage, tenant.quota) : null,
    });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}

export async function PUT(request: NextRequest, { params }: RouteParams) {
  try {
    const principal = await authenticateRequest(request);
    const superadmin = requireSuperadmin(principal);
    const { id } = await params;

    const body = (await request.json()) as Record<string, unknown>;
    const expectedQuotaVersion = validateExpectedQuotaVersion(body.expectedQuotaVersion);
    const limits = validateQuotaLimits(body.limits);
    const reason = requireReason(body);

    return withIdempotency({
      request,
      routeId: 'platform.quota.update',
      principalKind: PrincipalKind.USER,
      principalId: superadmin.id,
      body: { id, expectedQuotaVersion, limits, reason },
      execute: async (tx, context) => {
        const { saved, usage } = await updateQuotaLimits(tx, context, {
          tenantId: id,
          expectedQuotaVersion,
          limits,
          reason,
          actorUserId: superadmin.id,
        });
        return successOutcome(
          {
            tenantId: id,
            version: saved.version,
            limits: {
              maxAdmins: saved.maxAdmins,
              maxSupportUsers: saved.maxSupportUsers,
              maxEquipment: saved.maxEquipment,
              maxSpaces: saved.maxSpaces,
            },
            usage,
            alerts: quotaAlerts(usage, saved),
          },
          context.meta,
        );
      },
    });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}
