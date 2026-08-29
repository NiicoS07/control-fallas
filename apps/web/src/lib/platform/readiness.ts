import { Prisma } from '@prisma/client';

export type ReadinessField = 'branding' | 'quota' | 'onboarding';

export type ReadinessStatus = {
  ready: boolean;
  missing: ReadinessField[];
};

/**
 * Structural readiness for `platform.tenant.activate`: branding and quotas
 * only need to exist with at least one saved value (tickets 7/5 own their
 * shape/validation), onboarding needs its staging row. Identity (nombre/slug)
 * is always present once a draft exists, so it is not checked here.
 */
export async function checkActivationReadiness(
  tx: Prisma.TransactionClient,
  tenantId: string,
): Promise<ReadinessStatus> {
  const [branding, quota, onboarding] = await Promise.all([
    tx.tenantBranding.findUnique({ where: { tenantId }, select: { tenantId: true } }),
    tx.tenantQuota.findUnique({ where: { tenantId }, select: { tenantId: true } }),
    tx.tenantOnboarding.findUnique({ where: { tenantId }, select: { tenantId: true } }),
  ]);
  const missing: ReadinessField[] = [];
  if (!branding) missing.push('branding');
  if (!quota) missing.push('quota');
  if (!onboarding) missing.push('onboarding');
  return { ready: missing.length === 0, missing };
}
