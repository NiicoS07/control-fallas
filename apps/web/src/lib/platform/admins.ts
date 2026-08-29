import { Prisma, RolUsuario, Usuario, UserAccountState } from '@prisma/client';
import { ApiError } from '@/lib/api/rest';

/** Row shape returned by GET .../admins — never leaks credential/token internals. */
export function adminListSnapshot(user: Usuario, primaryAdminId: string | null) {
  return {
    id: user.id,
    email: user.email,
    nombre: user.nombre,
    apellido: user.apellido,
    telefono: user.telefono,
    accountState: user.accountState,
    emailVerificado: user.emailVerificado,
    isPrimary: user.id === primaryAdminId,
    version: user.version,
    authEpoch: user.authEpoch,
    ultimoAcceso: user.ultimoAcceso,
    createdAt: user.createdAt.toISOString(),
  };
}

/** Allowlisted before/after snapshot for PlatformAuditLog rows about a Usuario row. */
export function userAuditSnapshot(user: Usuario) {
  return {
    id: user.id,
    email: user.email,
    accountState: user.accountState,
    emailVerificado: user.emailVerificado,
    version: user.version,
    authEpoch: user.authEpoch,
  };
}

/** Locks the target admin row `FOR UPDATE`, scoped to tenantId + role ADMIN, or 404 (never leaks cross-tenant existence). */
export async function loadTenantAdminForCommand(
  tx: Prisma.TransactionClient,
  tenantId: string,
  userId: string,
): Promise<Usuario> {
  await tx.$queryRaw`SELECT id FROM "Usuario" WHERE id = ${userId} AND "tenantId" = ${tenantId} FOR UPDATE`;
  const user = await tx.usuario.findFirst({ where: { id: userId, tenantId, rol: RolUsuario.ADMIN } });
  if (!user) throw new ApiError(404, 'NOT_FOUND', 'Administrador no encontrado');
  return user;
}

export function assertUserVersion(user: Usuario, expectedUserVersion: number): void {
  if (user.version !== expectedUserVersion) {
    throw new ApiError(409, 'USER_VERSION_CONFLICT', 'El administrador fue modificado por otra operacion, reintente');
  }
}

export const ADMIN_ACTIVATION_TOKEN_TTL_MS = 48 * 60 * 60 * 1000;

export type AdminStateTarget = 'ACTIVE' | 'DISABLED';

export function validateStateTarget(raw: unknown): AdminStateTarget {
  if (raw === 'ACTIVE' || raw === 'DISABLED') return raw;
  throw new ApiError(400, 'BAD_REQUEST', "state debe ser 'ACTIVE' o 'DISABLED'");
}

/** UserAccountState is a Prisma enum value; re-exported here so route files only import from one place. */
export const AccountState = UserAccountState;
