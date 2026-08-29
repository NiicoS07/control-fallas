import { Prisma } from '@prisma/client';
import { ApiError } from '@/lib/api/rest';
import { prisma } from '@/lib/prisma';

export type ActivityFilters = {
  tenantId?: string;
  actorUserId?: string;
  action?: string;
  dateFrom?: Date;
  dateTo?: Date;
};

export type ActivityQueryOptions = ActivityFilters & {
  cursor?: string;
  limit?: number;
};

/** Allowlisted row shape shared by the JSON listing and the CSV export — never a raw Prisma row. */
export function activityRowSnapshot(row: {
  id: string;
  createdAt: Date;
  tenantId: string;
  tenant: { nombre: string; slug: string } | null;
  actorUserId: string;
  actorName: string;
  actorEmail: string;
  action: string;
  entityType: string;
  entityId: string;
  reason: string | null;
  beforeSnapshot: Prisma.JsonValue;
  afterSnapshot: Prisma.JsonValue;
}) {
  return {
    id: row.id,
    createdAt: row.createdAt.toISOString(),
    tenantId: row.tenantId,
    tenantNombre: row.tenant?.nombre ?? null,
    tenantSlug: row.tenant?.slug ?? null,
    actorUserId: row.actorUserId,
    actorName: row.actorName,
    actorEmail: row.actorEmail,
    action: row.action,
    entityType: row.entityType,
    entityId: row.entityId,
    reason: row.reason,
    beforeSnapshot: row.beforeSnapshot,
    afterSnapshot: row.afterSnapshot,
  };
}

export type ActivityRow = ReturnType<typeof activityRowSnapshot>;

function buildWhere(filters: ActivityFilters): Prisma.PlatformAuditLogWhereInput {
  const where: Prisma.PlatformAuditLogWhereInput = {};
  if (filters.tenantId) where.tenantId = filters.tenantId;
  if (filters.actorUserId) where.actorUserId = filters.actorUserId;
  if (filters.action) where.action = filters.action;
  if (filters.dateFrom || filters.dateTo) {
    where.createdAt = {
      ...(filters.dateFrom ? { gte: filters.dateFrom } : {}),
      ...(filters.dateTo ? { lte: filters.dateTo } : {}),
    };
  }
  return where;
}

/**
 * Single cursor-paginated query over PlatformAuditLog, reused verbatim by
 * both `GET /api/platform/activity` (JSON, paged) and
 * `GET /api/platform/activity/export.csv` (full filtered set, iterated in
 * pages internally) — per the ticket's "no dupliques la logica de consulta".
 */
export async function queryPlatformActivity(options: ActivityQueryOptions): Promise<{
  items: ActivityRow[];
  nextCursor: string | null;
}> {
  const limit = Math.min(200, Math.max(1, options.limit ?? 20));
  const where = buildWhere(options);

  const rows = await prisma.platformAuditLog.findMany({
    where,
    orderBy: { id: 'desc' },
    take: limit + 1,
    ...(options.cursor ? { cursor: { id: options.cursor }, skip: 1 } : {}),
    include: { tenant: { select: { nombre: true, slug: true } } },
  });
  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;

  return {
    items: page.map(activityRowSnapshot),
    nextCursor: hasMore ? page[page.length - 1]?.id ?? null : null,
  };
}

export function parseActivityFilters(searchParams: URLSearchParams): ActivityFilters {
  const tenantId = searchParams.get('tenantId')?.trim() || undefined;
  const actorUserId = searchParams.get('actorUserId')?.trim() || undefined;
  const action = searchParams.get('action')?.trim() || undefined;
  const dateFromRaw = searchParams.get('dateFrom');
  const dateToRaw = searchParams.get('dateTo');

  let dateFrom: Date | undefined;
  let dateTo: Date | undefined;
  if (dateFromRaw) {
    dateFrom = new Date(dateFromRaw);
    if (Number.isNaN(dateFrom.getTime())) throw new ApiError(400, 'BAD_REQUEST', 'dateFrom invalido');
  }
  if (dateToRaw) {
    dateTo = new Date(dateToRaw);
    if (Number.isNaN(dateTo.getTime())) throw new ApiError(400, 'BAD_REQUEST', 'dateTo invalido');
  }
  return { tenantId, actorUserId, action, dateFrom, dateTo };
}

/** Iterates every page of a filtered activity query — used only by the CSV export, which needs the full set, not one page. */
export async function* iteratePlatformActivity(filters: ActivityFilters): AsyncGenerator<ActivityRow> {
  let cursor: string | undefined;
  for (;;) {
    const { items, nextCursor } = await queryPlatformActivity({ ...filters, cursor, limit: 200 });
    for (const item of items) yield item;
    if (!nextCursor) break;
    cursor = nextCursor;
  }
}
