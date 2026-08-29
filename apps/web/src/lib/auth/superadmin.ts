import { RolUsuario } from '@prisma/client';
import { ApiError } from '@/lib/api/rest';
import type { AuthenticatedPrincipal } from './session';

export type SuperadminPrincipal = {
  kind: 'USER';
  id: string;
  role: typeof RolUsuario.SUPERADMIN;
};

/**
 * Platform-level guard for `/api/platform/**`. Deliberately separate from
 * `authorize()`/`requireTenant()`: SUPERADMIN is not a tenant-scoped role
 * that happens to have every permission, it is a platform identity with
 * tenantId === null. A `tenantId` appearing anywhere in the request
 * (body/query/header) is always the target resource of a platform command,
 * never the actor's own tenancy — callers must not read it as identity.
 */
export function requireSuperadmin(principal: AuthenticatedPrincipal): SuperadminPrincipal {
  if (principal.kind !== 'USER' || principal.role !== RolUsuario.SUPERADMIN || principal.tenantId !== null) {
    throw new ApiError(403, 'FORBIDDEN', 'Operacion no autorizada');
  }
  return { kind: 'USER', id: principal.id, role: principal.role };
}

/**
 * Cross-tenant email/slug conflicts must not reveal which institution
 * already holds the value — callers should throw this instead of a
 * tenant-specific CONFLICT/NOT_FOUND so platform admins can't enumerate
 * institutions by probing identifiers.
 */
export function globalIdentityConflict(): ApiError {
  return new ApiError(409, 'GLOBAL_IDENTITY_CONFLICT', 'El valor ya esta en uso en la plataforma');
}
