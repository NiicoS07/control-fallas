import { randomUUID } from 'crypto';
import { PrincipalKind, RolUsuario } from '@prisma/client';
import { encode, getToken } from 'next-auth/jwt';
import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { ApiError } from '@/lib/api/rest';

export type UserPrincipal = {
  kind: 'USER';
  id: string;
  tenantId: string | null;
  /// Null only for SUPERADMIN (tenantId is also null there); every
  /// tenant-scoped USER carries the Tenant.accessEpoch snapshot at issuance.
  tenantAccessEpoch: number | null;
  role: RolUsuario;
  authEpoch: number;
  sessionId: string;
  expiresAt: Date;
  email: string;
};

export type DesktopPrincipal = {
  kind: 'DESKTOP_CREDENTIAL';
  id: string;
  tenantId: string;
  tenantAccessEpoch: number;
  role: 'DESKTOP_CREDENTIAL';
  authEpoch: number;
  sessionId: string;
  expiresAt: Date;
  username: string;
};

export type AuthenticatedPrincipal = UserPrincipal | DesktopPrincipal;

export type SessionIssuancePrincipal =
  | Omit<UserPrincipal, 'sessionId' | 'expiresAt'>
  | Omit<DesktopPrincipal, 'sessionId' | 'expiresAt'>;

const ACCESS_TOKEN_SECONDS = 8 * 60 * 60;

export function assertSessionFresh(input: {
  sessionId: string;
  tokenAuthEpoch: number;
  databaseAuthEpoch: number;
  tokenTenantId: unknown;
  databaseTenantId: string | null;
  revoked: boolean;
  active: boolean;
}): void {
  if (!input.active) throw new ApiError(401, 'PRINCIPAL_INACTIVE', 'El principal esta inactivo');
  if (
    input.revoked ||
    input.tokenAuthEpoch !== input.databaseAuthEpoch ||
    input.tokenTenantId !== input.databaseTenantId
  ) {
    throw new ApiError(401, 'AUTH_REVOKED', 'La sesion quedo obsoleta');
  }
}

/**
 * Single call site for the tenant-scoped access checks that every auth
 * boundary (NextAuth callback, bearer auth, desktop/mobile login+renew,
 * realtime socket handshake) must apply identically: the tenant must be
 * ACTIVE and the token's epoch snapshot must still match the tenant's
 * current accessEpoch (bumped, forever, on suspension). Never called for
 * SUPERADMIN, which has no tenant.
 */
export function assertTenantAccessible(input: {
  tokenTenantAccessEpoch: number | null | undefined;
  tenant: { status: string; accessEpoch: number } | null;
}): void {
  if (!input.tenant || input.tenant.status !== 'ACTIVE') {
    throw new ApiError(401, 'TENANT_SUSPENDED', 'La institucion no esta activa');
  }
  if (input.tokenTenantAccessEpoch !== input.tenant.accessEpoch) {
    throw new ApiError(401, 'TENANT_ACCESS_STALE', 'El acceso a la institucion cambio, inicia sesion nuevamente');
  }
}

function authSecret(): string {
  const secret = process.env.NEXTAUTH_SECRET;
  if (!secret) throw new Error('NEXTAUTH_SECRET no esta configurado');
  return secret;
}

export async function issueAccessSession(
  principal: SessionIssuancePrincipal,
  sessionId = randomUUID(),
) {
  const nowSeconds = Math.floor(Date.now() / 1000);
  const expiresAt = new Date((nowSeconds + ACCESS_TOKEN_SECONDS) * 1000);
  const accessToken = await encode({
    secret: authSecret(),
    maxAge: ACCESS_TOKEN_SECONDS,
    token: {
      sub: principal.id,
      id: principal.id,
      principalKind: principal.kind,
      type: principal.kind,
      tenantId: principal.tenantId,
      tenantAccessEpoch: principal.tenantAccessEpoch,
      rol: principal.role,
      authEpoch: principal.authEpoch,
      sessionId,
      jti: sessionId,
      email: principal.kind === 'USER' ? principal.email : undefined,
      username: principal.kind === 'DESKTOP_CREDENTIAL' ? principal.username : undefined,
      iat: nowSeconds,
      exp: nowSeconds + ACCESS_TOKEN_SECONDS,
    },
  });

  return {
    principalId: principal.id,
    sessionId,
    authEpoch: principal.authEpoch,
    accessToken,
    expiresAt: expiresAt.toISOString(),
  };
}

function claimString(token: Record<string, unknown>, ...names: string[]): string | undefined {
  for (const name of names) {
    const value = token[name];
    if (typeof value === 'string' && value) return value;
  }
  return undefined;
}

export async function authenticateRequest(
  request: NextRequest,
  options: { bearerOnly?: boolean } = {},
): Promise<AuthenticatedPrincipal> {
  if (options.bearerOnly && !request.headers.get('authorization')?.startsWith('Bearer ')) {
    throw new ApiError(401, 'AUTH_REQUIRED', 'Bearer token requerido');
  }

  const token = await getToken({ req: request, secret: authSecret() });
  if (!token) throw new ApiError(401, 'AUTH_REQUIRED', 'Autenticacion requerida');

  const raw = token as Record<string, unknown>;
  const id = claimString(raw, 'id', 'sub');
  const sessionId = claimString(raw, 'sessionId', 'jti');
  const principalKind = claimString(raw, 'principalKind', 'type') ?? 'USER';
  const tokenEpoch = typeof raw.authEpoch === 'number' ? raw.authEpoch : undefined;
  const tokenTenantAccessEpoch = typeof raw.tenantAccessEpoch === 'number' ? raw.tenantAccessEpoch : null;
  const exp = typeof raw.exp === 'number' ? raw.exp : undefined;

  if (!id || !sessionId || tokenEpoch === undefined || exp === undefined) {
    throw new ApiError(401, 'AUTH_REVOKED', 'La sesion no cumple el contrato vigente');
  }
  if (exp * 1000 <= Date.now()) {
    throw new ApiError(401, 'AUTH_EXPIRED', 'La sesion expiro');
  }

  // Critical ordering invariant: revocation is checked here, before any caller
  // can enter withIdempotency or inspect a stored command outcome.
  const revoked = await prisma.sessionRevocation.findUnique({
    where: { sessionId },
    select: { controlId: true },
  });
  if (revoked) throw new ApiError(401, 'AUTH_REVOKED', 'La sesion fue revocada');

  if (principalKind === PrincipalKind.DESKTOP_CREDENTIAL || principalKind === 'DESKTOP_CREDENTIAL') {
    const credential = await prisma.credencialDocente.findUnique({
      where: { id },
      include: { tenant: { select: { status: true, accessEpoch: true } } },
    });
    if (!credential) {
      throw new ApiError(401, 'PRINCIPAL_INACTIVE', 'La credencial esta inactiva');
    }
    assertSessionFresh({
      sessionId,
      tokenAuthEpoch: tokenEpoch,
      databaseAuthEpoch: credential.authEpoch,
      tokenTenantId: raw.tenantId,
      databaseTenantId: credential.tenantId,
      revoked: false,
      active: credential.activo,
    });
    // Critical ordering invariant: tenant status/epoch is checked here, before
    // any caller can enter withIdempotency or inspect a stored command outcome.
    assertTenantAccessible({ tokenTenantAccessEpoch, tenant: credential.tenant });
    return {
      kind: 'DESKTOP_CREDENTIAL',
      id: credential.id,
      tenantId: credential.tenantId,
      tenantAccessEpoch: credential.tenant.accessEpoch,
      role: 'DESKTOP_CREDENTIAL',
      authEpoch: credential.authEpoch,
      sessionId,
      expiresAt: new Date(exp * 1000),
      username: credential.username,
    };
  }

  const user = await prisma.usuario.findUnique({
    where: { id },
    include: { tenant: { select: { status: true, accessEpoch: true } } },
  });
  if (!user) {
    throw new ApiError(401, 'PRINCIPAL_INACTIVE', 'El usuario esta inactivo');
  }
  assertSessionFresh({
    sessionId,
    tokenAuthEpoch: tokenEpoch,
    databaseAuthEpoch: user.authEpoch,
    tokenTenantId: raw.tenantId,
    databaseTenantId: user.tenantId,
    revoked: false,
    active: user.emailVerificado && user.accountState === 'ACTIVE',
  });
  // SUPERADMIN has tenantId === null and is exempt from tenant status/epoch
  // checks; every other USER role is tenant-scoped and must pass them.
  if (user.tenantId) {
    assertTenantAccessible({ tokenTenantAccessEpoch, tenant: user.tenant });
  }

  return {
    kind: 'USER',
    id: user.id,
    tenantId: user.tenantId,
    tenantAccessEpoch: user.tenant?.accessEpoch ?? null,
    role: user.rol,
    authEpoch: user.authEpoch,
    sessionId,
    expiresAt: new Date(exp * 1000),
    email: user.email,
  };
}

export function principalKind(principal: AuthenticatedPrincipal): PrincipalKind {
  return principal.kind === 'USER' ? PrincipalKind.USER : PrincipalKind.DESKTOP_CREDENTIAL;
}
