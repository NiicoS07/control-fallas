import { Prisma } from '@prisma/client';
import { globalIdentityConflict } from '@/lib/auth/superadmin';

/** Slug is globally unique on Tenant; excludeTenantId lets PATCH keep its own slug. */
export async function assertSlugAvailable(
  tx: Prisma.TransactionClient,
  slug: string,
  excludeTenantId?: string,
): Promise<void> {
  const existing = await tx.tenant.findUnique({ where: { slug }, select: { id: true } });
  if (existing && existing.id !== excludeTenantId) throw globalIdentityConflict();
}

/** Email is globally unique on Usuario. Used as early feedback at onboarding-save time and as final authority inside activate. */
export async function assertEmailAvailable(tx: Prisma.TransactionClient, email: string): Promise<void> {
  const existing = await tx.usuario.findUnique({ where: { email }, select: { id: true } });
  if (existing) throw globalIdentityConflict();
}

/** RUT is unique per tenant, not globally. */
export async function assertTenantRutAvailable(
  tx: Prisma.TransactionClient,
  tenantId: string,
  rut: string,
): Promise<void> {
  const existing = await tx.usuario.findUnique({
    where: { tenantId_rut: { tenantId, rut } },
    select: { id: true },
  });
  if (existing) throw globalIdentityConflict();
}
