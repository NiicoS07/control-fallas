import { Prisma, Tenant, TenantOnboarding } from '@prisma/client';

/**
 * Allowlisted before/after snapshots for PlatformAuditLog. Never the raw
 * Prisma row: this keeps secrets (credential hashes, tokens) and unrelated
 * columns out of an append-only audit table.
 */
export function tenantSnapshot(tenant: Tenant) {
  return {
    id: tenant.id,
    slug: tenant.slug,
    nombre: tenant.nombre,
    status: tenant.status,
    version: tenant.version,
    accessEpoch: tenant.accessEpoch,
    primaryAdminId: tenant.primaryAdminId,
    provisionedAt: tenant.provisionedAt?.toISOString() ?? null,
    firstActivatedAt: tenant.firstActivatedAt?.toISOString() ?? null,
  };
}

export function onboardingSnapshot(onboarding: TenantOnboarding | null) {
  if (!onboarding) return null;
  return {
    email: onboarding.email,
    nombre: onboarding.nombre,
    apellido: onboarding.apellido,
    rut: onboarding.rut,
    telefono: onboarding.telefono,
    version: onboarding.version,
  };
}

export function primaryAdminSnapshot(user: { id: string; email: string; nombre: string; accountState: string } | null) {
  if (!user) return null;
  return { id: user.id, email: user.email, nombre: user.nombre, accountState: user.accountState };
}

export type PlatformAuditInput = {
  tenantId: string;
  actorUserId: string;
  commandId: string;
  action: string;
  entityType: string;
  entityId: string;
  reason?: string | null;
  beforeSnapshot?: unknown;
  afterSnapshot?: unknown;
  metadata?: Record<string, unknown>;
};

/**
 * Writes exactly one PlatformAuditLog row per commandId, in the same
 * transaction as the mutation it documents. `commandId` is unique, so a
 * replayed command never produces a second entry.
 */
export async function writePlatformAuditLog(tx: Prisma.TransactionClient, input: PlatformAuditInput): Promise<void> {
  const actor = await tx.usuario.findUniqueOrThrow({
    where: { id: input.actorUserId },
    select: { nombre: true, email: true },
  });
  await tx.platformAuditLog.create({
    data: {
      tenantId: input.tenantId,
      actorUserId: input.actorUserId,
      actorName: actor.nombre,
      actorEmail: actor.email,
      commandId: input.commandId,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      reason: input.reason ?? null,
      beforeSnapshot: (input.beforeSnapshot ?? undefined) as Prisma.InputJsonValue | undefined,
      afterSnapshot: (input.afterSnapshot ?? undefined) as Prisma.InputJsonValue | undefined,
      metadata: (input.metadata ?? undefined) as Prisma.InputJsonValue | undefined,
    },
  });
}
