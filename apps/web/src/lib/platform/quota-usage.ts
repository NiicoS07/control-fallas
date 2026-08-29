import { Prisma, RolUsuario, UserAccountState, EstadoOperativo } from '@prisma/client';

export type QuotaUsage = {
  admins: number;
  supportUsers: number;
  equipment: number;
  spaces: number;
};

const CONSUMING_STATES: UserAccountState[] = [UserAccountState.INVITED, UserAccountState.ACTIVE];

/** Canonical usage per dimension, per security-quotas-clients artifact. Never persisted; always derived. */
export async function computeQuotaUsage(
  tx: Prisma.TransactionClient,
  tenantId: string,
): Promise<QuotaUsage> {
  const [admins, supportUsers, equipment, pisos, laboratorios, aulas] = await Promise.all([
    tx.usuario.count({ where: { tenantId, rol: RolUsuario.ADMIN, accountState: { in: CONSUMING_STATES } } }),
    tx.usuario.count({ where: { tenantId, rol: RolUsuario.SOPORTE_TECNICO, accountState: { in: CONSUMING_STATES } } }),
    tx.equipo.count({ where: { tenantId, estadoOperativo: { not: EstadoOperativo.DADO_BAJA } } }),
    tx.piso.count({ where: { tenantId } }),
    tx.laboratorio.count({ where: { tenantId } }),
    tx.aula.count({ where: { tenantId } }),
  ]);
  return { admins, supportUsers, equipment, spaces: pisos + laboratorios + aulas };
}

export type QuotaAlertLevel = 'NORMAL' | 'WARNING' | 'AT_LIMIT' | 'OVER_QUOTA';

export function quotaAlertLevel(usage: number, limit: number): QuotaAlertLevel {
  if (usage > limit) return 'OVER_QUOTA';
  if (usage === limit) return 'AT_LIMIT';
  if (usage >= limit * 0.8) return 'WARNING';
  return 'NORMAL';
}

export function anyDimensionAtOrOverLimit(
  usage: QuotaUsage,
  limits: { maxAdmins: number; maxSupportUsers: number; maxEquipment: number; maxSpaces: number },
): boolean {
  return (
    usage.admins >= limits.maxAdmins
    || usage.supportUsers >= limits.maxSupportUsers
    || usage.equipment >= limits.maxEquipment
    || usage.spaces >= limits.maxSpaces
  );
}
