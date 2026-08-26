export type TenantPrincipal = {
  tenantId: string | null;
};

export class TenantResolutionError extends Error {
  readonly code = "TENANT_REQUIRED";

  constructor(message = "The authenticated principal has no operational tenant") {
    super(message);
    this.name = "TenantResolutionError";
  }
}

/**
 * Resolves tenancy only from the authenticated principal. The second argument
 * deliberately accepts untrusted request data so callers can pass their input
 * without ever allowing URL/body tenant hints to affect the result.
 */
export function resolveTenant(
  principal: TenantPrincipal | null | undefined,
  _untrustedRequestInput?: unknown,
): string {
  const tenantId = principal?.tenantId?.trim();

  if (!tenantId) {
    throw new TenantResolutionError();
  }

  return tenantId;
}
