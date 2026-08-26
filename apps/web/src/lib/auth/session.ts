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
      include: { tenant: { select: { activo: true } } },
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
      active: credential.activo && credential.tenant.activo,
    });
    return {
      kind: 'DESKTOP_CREDENTIAL',
      id: credential.id,
      tenantId: credential.tenantId,
      role: 'DESKTOP_CREDENTIAL',
      authEpoch: credential.authEpoch,
      sessionId,
      expiresAt: new Date(exp * 1000),
      username: credential.username,
    };
  }

  const user = await prisma.usuario.findUnique({
    where: { id },
    include: { tenant: { select: { activo: true } } },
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
    active: user.activo && user.emailVerificado && (!user.tenant || user.tenant.activo),
  });

  return {
    kind: 'USER',
    id: user.id,
    tenantId: user.tenantId,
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
