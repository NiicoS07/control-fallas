import { TenantStatus } from '@prisma/client';
import { ApiError } from '@/lib/api/rest';

/**
 * Exact transition table from the "Maquina de estados tecnica" section of
 * the data-lifecycle artifact. Any (command, currentStatus) pair not listed
 * here must fail with TENANT_STATE_CONFLICT — never a silent update.
 */
export type TenantCommand = 'activate' | 'suspend' | 'reactivate' | 'archive' | 'restore';

const ALLOWED_FROM: Record<TenantCommand, TenantStatus[]> = {
  activate: [TenantStatus.PREPARATION],
  suspend: [TenantStatus.ACTIVE],
  reactivate: [TenantStatus.SUSPENDED],
  archive: [TenantStatus.PREPARATION, TenantStatus.SUSPENDED],
  restore: [TenantStatus.ARCHIVED],
};

export function assertValidTransition(command: TenantCommand, current: TenantStatus): void {
  if (!ALLOWED_FROM[command].includes(current)) {
    throw new ApiError(
      409,
      'TENANT_STATE_CONFLICT',
      `No se puede ejecutar '${command}' desde el estado '${current}'`,
    );
  }
}

/**
 * `restore` is origin-aware: a draft that never reached ACTIVE resumes at
 * PREPARATION; an institution that was previously active returns to
 * SUSPENDED so the operator must explicitly reactivate it.
 */
export function restoreTarget(firstActivatedAt: Date | null): TenantStatus {
  return firstActivatedAt === null ? TenantStatus.PREPARATION : TenantStatus.SUSPENDED;
}
