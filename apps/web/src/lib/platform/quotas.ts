import { Prisma } from '@prisma/client';
import { ApiError } from '@/lib/api/rest';
import type { CommandContext } from '@/lib/api/idempotency';
import {
  anyDimensionAtOrOverLimit, computeQuotaUsage, quotaAlertLevel, type QuotaAlertLevel, type QuotaUsage,
} from './quota-usage';
import { loadTenantForCommand } from './queries';
import { writePlatformAuditLog } from './audit';

export type QuotaDimension = 'ADMINS' | 'SUPPORT_USERS' | 'EQUIPMENT' | 'SPACES';

export type QuotaSnapshot = {
  usage: number;
  limit: number;
  projected: number;
  alert: QuotaAlertLevel;
};

const DIMENSION_FIELD: Record<QuotaDimension, { usageKey: 'admins' | 'supportUsers' | 'equipment' | 'spaces'; limitKey: 'maxAdmins' | 'maxSupportUsers' | 'maxEquipment' | 'maxSpaces' }> = {
  ADMINS: { usageKey: 'admins', limitKey: 'maxAdmins' },
  SUPPORT_USERS: { usageKey: 'supportUsers', limitKey: 'maxSupportUsers' },
  EQUIPMENT: { usageKey: 'equipment', limitKey: 'maxEquipment' },
  SPACES: { usageKey: 'spaces', limitKey: 'maxSpaces' },
};

/**
 * Canonical quota guard, per security-quotas-clients ("Guard canonico de
 * cuotas"). Must run inside the caller's existing Serializable transaction,
 * before the write it protects. Locking Tenant FOR UPDATE here is safe even
 * if the caller already holds the lock in the same transaction (Postgres
 * re-acquisition by the same session is a no-op, never a deadlock).
 */
export async function assertQuotaAvailable(
  tx: Prisma.TransactionClient,
  input: { tenantId: string; dimension: QuotaDimension; delta: number },
): Promise<QuotaSnapshot> {
  const { tenantId, dimension, delta } = input;
  await tx.$queryRaw`SELECT id FROM "Tenant" WHERE id = ${tenantId} FOR UPDATE`;

  const quota = await tx.tenantQuota.findUnique({ where: { tenantId } });
  const usageByDimension = await computeQuotaUsage(tx, tenantId);
  const { usageKey, limitKey } = DIMENSION_FIELD[dimension];
  const usage = usageByDimension[usageKey];
  // Tenants that predate this feature (or never went through platform
  // activation) have no TenantQuota row. Treat that as "no limit configured
  // yet" rather than blocking every write — only tenants a superadmin has
  // actually put limits on are enforced.
  if (!quota) {
    return { usage, limit: Infinity, projected: usage + delta, alert: 'NORMAL' };
  }
  const limit = quota[limitKey];
  const projected = usage + delta;
  const alert = quotaAlertLevel(usage, limit);

  if (delta > 0 && projected > limit) {
    throw new ApiError(
      409,
      'TENANT_QUOTA_EXCEEDED',
      'Se alcanzo el limite de la institucion para este recurso, contacta a tu administrador',
      { dimension, usage, limit },
    );
  }

  return { usage, limit, projected, alert };
}

export type QuotaLimits = {
  maxAdmins: number;
  maxSupportUsers: number;
  maxEquipment: number;
  maxSpaces: number;
};

function validateLimit(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) {
    throw new ApiError(400, 'BAD_REQUEST', `${field} debe ser un entero >= 1`);
  }
  return value;
}

export function validateQuotaLimits(raw: unknown): QuotaLimits {
  if (typeof raw !== 'object' || raw === null) {
    throw new ApiError(400, 'BAD_REQUEST', 'limits es requerido');
  }
  const body = raw as Record<string, unknown>;
  return {
    maxAdmins: validateLimit(body.maxAdmins, 'maxAdmins'),
    maxSupportUsers: validateLimit(body.maxSupportUsers, 'maxSupportUsers'),
    maxEquipment: validateLimit(body.maxEquipment, 'maxEquipment'),
    maxSpaces: validateLimit(body.maxSpaces, 'maxSpaces'),
  };
}

export function validateExpectedQuotaVersion(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number' && Number.isInteger(value) && value >= 1) return value;
  throw new ApiError(400, 'BAD_REQUEST', 'expectedQuotaVersion debe ser null o un entero >= 1');
}

export function quotaAlerts(usage: QuotaUsage, limits: QuotaLimits) {
  return {
    admins: quotaAlertLevel(usage.admins, limits.maxAdmins),
    supportUsers: quotaAlertLevel(usage.supportUsers, limits.maxSupportUsers),
    equipment: quotaAlertLevel(usage.equipment, limits.maxEquipment),
    spaces: quotaAlertLevel(usage.spaces, limits.maxSpaces),
  };
}

export type UpdateQuotaLimitsInput = {
  tenantId: string;
  expectedQuotaVersion: number | null;
  limits: QuotaLimits;
  reason: string;
  actorUserId: string;
};

/**
 * `PUT .../quotas`: shares the same canonical usage snapshot as the guard,
 * but never calls assertQuotaAvailable — lowering a limit below current
 * usage is allowed (with a mandatory reason) and simply leaves the tenant
 * OVER_QUOTA until usage drops or the limit is raised again.
 */
export async function updateQuotaLimits(
  tx: Prisma.TransactionClient,
  context: CommandContext,
  input: UpdateQuotaLimitsInput,
) {
  const tenant = await loadTenantForCommand(tx, input.tenantId);
  const existing = await tx.tenantQuota.findUnique({ where: { tenantId: input.tenantId } });
  const currentVersion = existing?.version ?? null;
  if (input.expectedQuotaVersion !== currentVersion) {
    throw new ApiError(
      409,
      'QUOTA_VERSION_CONFLICT',
      'Los limites de la institucion cambiaron desde la lectura',
      { currentVersion },
    );
  }

  const usage = await computeQuotaUsage(tx, input.tenantId);

  const saved = await tx.tenantQuota.upsert({
    where: { tenantId: input.tenantId },
    create: { tenantId: input.tenantId, ...input.limits, version: 1 },
    update: { ...input.limits, version: { increment: 1 } },
  });

  const beforeSnapshot = existing
    ? {
      maxAdmins: existing.maxAdmins,
      maxSupportUsers: existing.maxSupportUsers,
      maxEquipment: existing.maxEquipment,
      maxSpaces: existing.maxSpaces,
      version: existing.version,
    }
    : null;
  const afterSnapshot = {
    maxAdmins: saved.maxAdmins,
    maxSupportUsers: saved.maxSupportUsers,
    maxEquipment: saved.maxEquipment,
    maxSpaces: saved.maxSpaces,
    version: saved.version,
    usage,
    overQuota: anyDimensionAtOrOverLimit(usage, saved),
  };

  await writePlatformAuditLog(tx, {
    tenantId: input.tenantId,
    actorUserId: input.actorUserId,
    commandId: context.commandId,
    action: 'platform.quota.update',
    entityType: 'TenantQuota',
    entityId: input.tenantId,
    reason: input.reason,
    beforeSnapshot: beforeSnapshot ?? Prisma.JsonNull,
    afterSnapshot,
  });

  return { tenant, saved, usage };
}
