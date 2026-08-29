import { NextRequest } from 'next/server';
import { Prisma, PrincipalKind, TenantStatus, UserAccountState } from '@prisma/client';
import { withIdempotency } from '@/lib/api/idempotency';
import { ApiError, jsonError, jsonSuccess, successOutcome, toApiError } from '@/lib/api/rest';
import { authenticateRequest } from '@/lib/auth/session';
import { requireSuperadmin } from '@/lib/auth/superadmin';
import { assertSlugAvailable } from '@/lib/platform/identity';
import { isValidSlug, normalizeSlug } from '@/lib/platform/queries';
import { tenantSnapshot, writePlatformAuditLog } from '@/lib/platform/audit';
import { computeQuotaUsage, quotaAlertLevel, type QuotaAlertLevel } from '@/lib/platform/quota-usage';
import { prisma } from '@/lib/prisma';

const STATUS_VALUES = new Set<string>(Object.values(TenantStatus));
const ALERT_VALUES = new Set<QuotaAlertLevel>(['NORMAL', 'WARNING', 'AT_LIMIT', 'OVER_QUOTA']);
const ADMIN_STATE_VALUES = new Set(['NONE', 'INVITED', 'ACTIVE', 'DISABLED']);

function primaryAdminState(tenant: { primaryAdmin: { accountState: UserAccountState } | null }): string {
  return tenant.primaryAdmin ? tenant.primaryAdmin.accountState : 'NONE';
}

export async function GET(request: NextRequest) {
  try {
    const principal = await authenticateRequest(request);
    requireSuperadmin(principal);

    const { searchParams } = new URL(request.url);
    const search = searchParams.get('search')?.trim() || undefined;
    const statusParam = searchParams.get('status');
    const quotaAlertParam = searchParams.get('quotaAlert');
    const primaryAdminStateParam = searchParams.get('primaryAdminState');
    const cursor = searchParams.get('cursor') || undefined;
    const limit = Math.min(100, Math.max(1, Number(searchParams.get('limit')) || 20));

    if (statusParam && !STATUS_VALUES.has(statusParam)) throw new ApiError(400, 'BAD_REQUEST', 'status invalido');
    if (quotaAlertParam && !ALERT_VALUES.has(quotaAlertParam as QuotaAlertLevel)) {
      throw new ApiError(400, 'BAD_REQUEST', 'quotaAlert invalido');
    }
    if (primaryAdminStateParam && !ADMIN_STATE_VALUES.has(primaryAdminStateParam)) {
      throw new ApiError(400, 'BAD_REQUEST', 'primaryAdminState invalido');
    }

    const where: Prisma.TenantWhereInput = {
      status: statusParam ? (statusParam as TenantStatus) : { not: TenantStatus.ARCHIVED },
    };
    if (search) {
      where.OR = [
        { nombre: { contains: search, mode: 'insensitive' } },
        { slug: { contains: search, mode: 'insensitive' } },
      ];
    }

    const rows = await prisma.tenant.findMany({
      where,
      orderBy: { id: 'asc' },
      take: limit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      include: {
        quota: true,
        primaryAdmin: { select: { id: true, email: true, nombre: true, accountState: true } },
      },
    });
    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;

    const items = await Promise.all(page.map(async (tenant) => {
      const usage = await computeQuotaUsage(prisma, tenant.id);
      const alert: QuotaAlertLevel | null = tenant.quota
        ? ([
          quotaAlertLevel(usage.admins, tenant.quota.maxAdmins),
          quotaAlertLevel(usage.supportUsers, tenant.quota.maxSupportUsers),
          quotaAlertLevel(usage.equipment, tenant.quota.maxEquipment),
          quotaAlertLevel(usage.spaces, tenant.quota.maxSpaces),
        ].sort((a, b) => ['NORMAL', 'WARNING', 'AT_LIMIT', 'OVER_QUOTA'].indexOf(b) - ['NORMAL', 'WARNING', 'AT_LIMIT', 'OVER_QUOTA'].indexOf(a))[0])
        : null;
      return {
        id: tenant.id,
        slug: tenant.slug,
        nombre: tenant.nombre,
        status: tenant.status,
        version: tenant.version,
        statusChangedAt: tenant.statusChangedAt,
        updatedAt: tenant.updatedAt,
        primaryAdmin: tenant.primaryAdmin,
        primaryAdminState: primaryAdminState(tenant),
        quotaAlert: alert,
      };
    }));

    const filtered = items.filter((item) => {
      if (quotaAlertParam && item.quotaAlert !== quotaAlertParam) return false;
      if (primaryAdminStateParam && item.primaryAdminState !== primaryAdminStateParam) return false;
      return true;
    });

    return jsonSuccess({
      items: filtered,
      nextCursor: hasMore ? page[page.length - 1]?.id ?? null : null,
    });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}

export async function POST(request: NextRequest) {
  try {
    const principal = await authenticateRequest(request);
    const superadmin = requireSuperadmin(principal);

    const body = (await request.json()) as Record<string, unknown>;
    const nombre = typeof body.nombre === 'string' ? body.nombre.trim() : '';
    const slug = typeof body.slug === 'string' ? normalizeSlug(body.slug) : '';
    if (!nombre || !isValidSlug(slug)) {
      throw new ApiError(400, 'BAD_REQUEST', 'nombre y slug validos son requeridos');
    }

    return withIdempotency({
      request,
      routeId: 'platform.tenant.create',
      principalKind: PrincipalKind.USER,
      principalId: superadmin.id,
      body: { nombre, slug },
      execute: async (tx, context) => {
        await assertSlugAvailable(tx, slug);
        const tenant = await tx.tenant.create({
          data: { nombre, slug, status: TenantStatus.PREPARATION, version: 1, accessEpoch: 0 },
        });
        await writePlatformAuditLog(tx, {
          tenantId: tenant.id,
          actorUserId: superadmin.id,
          commandId: context.commandId,
          action: 'platform.tenant.create',
          entityType: 'Tenant',
          entityId: tenant.id,
          beforeSnapshot: null,
          afterSnapshot: tenantSnapshot(tenant),
        });
        return successOutcome(
          { id: tenant.id, slug: tenant.slug, nombre: tenant.nombre, status: tenant.status, version: tenant.version },
          context.meta,
          201,
        );
      },
    });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}
