import { Prisma, Tenant } from '@prisma/client';
import { ApiError } from '@/lib/api/rest';

/**
 * Locks the target Tenant row `FOR UPDATE` and re-reads it. Generic on
 * purpose: every platform command (institutions, and eventually branding/
 * quotas/admins) needs "the row this command targets, locked, or 404" before
 * running its own CAS/precondition checks.
 */
export async function loadTenantForCommand(
  tx: Prisma.TransactionClient,
  tenantId: string,
): Promise<Tenant> {
  await tx.$queryRaw`SELECT id FROM "Tenant" WHERE id = ${tenantId} FOR UPDATE`;
  const tenant = await tx.tenant.findUnique({ where: { id: tenantId } });
  if (!tenant) throw new ApiError(404, 'NOT_FOUND', 'Institucion no encontrada');
  return tenant;
}

export function assertTenantVersion(tenant: Tenant, expectedTenantVersion: number): void {
  if (tenant.version !== expectedTenantVersion) {
    throw new ApiError(409, 'TENANT_VERSION_CONFLICT', 'La institucion fue modificada por otra operacion, reintente');
  }
}

const SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export function normalizeSlug(raw: string): string {
  return raw.trim().toLowerCase();
}

export function isValidSlug(slug: string): boolean {
  return slug.length >= 2 && slug.length <= 63 && SLUG_PATTERN.test(slug);
}
