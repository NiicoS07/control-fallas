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
const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;

function primaryAdminState(tenant: { primaryAdmin: { accountState: UserAccountState } | null }): string {
  return tenant.primaryAdmin ? tenant.primaryAdmin.accountState : 'NONE';
}

function parsePositiveInt(raw: string | null, label: string): number | undefined {
  if (raw === null) return undefined;
  if (!/^\d+$/.test(raw)) throw new ApiError(400, 'BAD_REQUEST', `${label} invalido`);
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 1) throw new ApiError(400, 'BAD_REQUEST', `${label} invalido`);
  return value;
}

/**
 * Prisma no escapa `%`/`_` dentro del valor de `contains`: Postgres los
 * interpreta como comodines de ILIKE aunque el usuario los haya escrito de
 * forma literal. Se escapan aqui (y el `\` previo, para no romper el escape)
 * para que la busqueda sea por subcadena literal.
 */
function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`);
}

export async function GET(request: NextRequest) {
  try {
    const principal = await authenticateRequest(request);
    requireSuperadmin(principal);

    const { searchParams } = new URL(request.url);
    const q = searchParams.get('q')?.trim() || undefined;
    const statusParam = searchParams.get('status');
    const page = parsePositiveInt(searchParams.get('page'), 'page') ?? 1;
    const pageSize = parsePositiveInt(searchParams.get('pageSize'), 'pageSize') ?? DEFAULT_PAGE_SIZE;

    if (statusParam && !STATUS_VALUES.has(statusParam)) throw new ApiError(400, 'BAD_REQUEST', 'status invalido');
    if (pageSize > MAX_PAGE_SIZE) throw new ApiError(400, 'BAD_REQUEST', 'pageSize invalido');

    // Base de busqueda (solo `q`), compartida entre el listado y el resumen:
    // el resumen por estado no tiene sentido si se le aplica el filtro de
    // `status` que el usuario esta mirando (quedaria un solo balde).
    const searchWhere: Prisma.TenantWhereInput = q
      ? {
        OR: [
          { nombre: { contains: escapeLikePattern(q), mode: 'insensitive' } },
          { slug: { contains: escapeLikePattern(q), mode: 'insensitive' } },
        ],
      }
      : {};

    const where: Prisma.TenantWhereInput = {
      ...searchWhere,
      status: statusParam ? (statusParam as TenantStatus) : { not: TenantStatus.ARCHIVED },
    };

    const [total, rows, statusGroups, pendingPrimaryAdmin] = await Promise.all([
      prisma.tenant.count({ where }),
      prisma.tenant.findMany({
        where,
        orderBy: [{ nombre: 'asc' }, { id: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          quota: true,
          primaryAdmin: { select: { id: true, email: true, nombre: true, accountState: true } },
        },
      }),
      prisma.tenant.groupBy({ by: ['status'], where: searchWhere, _count: true }),
      prisma.tenant.count({
        where: {
          AND: [
            searchWhere,
            { OR: [{ primaryAdminId: null }, { primaryAdmin: { accountState: UserAccountState.INVITED } }] },
          ],
        },
      }),
    ]);

    const byStatus = Object.fromEntries(Object.values(TenantStatus).map((s) => [s, 0])) as Record<TenantStatus, number>;
    for (const group of statusGroups) byStatus[group.status] = group._count;

    const items = await Promise.all(rows.map(async (tenant) => {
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

    return jsonSuccess({ items, total, page, pageSize, resumen: { byStatus, pendingPrimaryAdmin } });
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
