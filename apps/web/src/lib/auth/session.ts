import { randomUUID } from 'crypto';
import { PrincipalKind, RolUsuario } from '@prisma/client';
import { encode, getToken } from 'next-auth/jwt';
import { errors as joseErrors, jwtDecrypt } from 'jose';
import hkdf from '@panva/hkdf';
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
  /** Read from the database on every request, never trusted from a token. */
  laboratorioId?: number | null;
};

export type AuthenticatedPrincipal = UserPrincipal | DesktopPrincipal;

export type SessionIssuancePrincipal =
  | Omit<UserPrincipal, 'sessionId' | 'expiresAt'>
  | Omit<DesktopPrincipal, 'sessionId' | 'expiresAt'>;

const ACCESS_TOKEN_SECONDS = 8 * 60 * 60;

/**
 * Ventana de gracia deslizante para CREDENCIAL DE SALA (`DESKTOP_CREDENTIAL`):
 * el renew acepta un token cuyo `exp` ya pasó si no hace más de esto que venció,
 * y cada renovación corre la ventana contra el nuevo vencimiento. Existe porque
 * los docentes no conocen la credencial de la sala (la ingresa una vez quien
 * instala el equipo): sin esto, apagar el PC una noche basta para que la app
 * vuelva al login y nadie en la sala sepa qué contraseña poner.
 * Riesgo aceptado: un token robado sirve indefinidamente mientras se renueve
 * al menos una vez cada 30 días (sin renovar, caduca a los 30 días de la
 * última renovación); mitigado por el cifrado de `safeStorage` en el
 * escritorio, la revocación inmediata (`SessionRevocation`), el rate limit de
 * `renew` y que desactivar la credencial la corta al instante (ver
 * `credenciales-docente/[id]/route.ts`, que no depende de esta ventana).
 */
export const DESKTOP_RENEW_GRACE_SECONDS = 30 * 24 * 60 * 60;

/**
 * Ventana de gracia deslizante para principales `USER` (admin y soporte) con
 * token bearer — típicamente la app móvil, que solo renueva al volver a
 * primer plano. Mismo mecanismo que `DESKTOP_RENEW_GRACE_SECONDS` (tolerancia
 * de reloj en `renew`), pero más corta: a diferencia de la credencial de
 * sala (un secreto compartido que vive en el equipo físico de un laboratorio,
 * con controles de acceso propios del lugar), un `USER` es una cuenta nominal
 * en un dispositivo personal — el modelo de amenaza relevante es la pérdida o
 * el robo de ESE dispositivo, no un PC de sala. 14 días cubre con margen el
 * caso que reportó el usuario (un celular sin abrir la app de un día para
 * otro) y cualquier viaje corto sin conectividad, sin igualar la ventana de
 * un equipo fijo de laboratorio.
 * Mismo riesgo aceptado que la sala, en una ventana menor: un token de admin
 * o soporte robado sirve indefinidamente mientras se renueve al menos una
 * vez cada 14 días; mitigado por `FlutterSecureStorage` (Keychain/Keystore)
 * en el celular, la revocación inmediata, el rate limit de `renew` y que
 * cambiar la contraseña o desactivar al usuario corta la sesión al instante
 * (bump de `authEpoch` / `accountState`, verificado por `assertSessionFresh`
 * antes que nada, con o sin gracia). Un tope absoluto de vida de la sesión
 * (forzar login real cada N meses sin importar cuánto se haya renovado)
 * queda como mejora futura, no implementada en este alcance.
 */
export const USER_RENEW_GRACE_SECONDS = 14 * 24 * 60 * 60;
/** Tiempo para recuperar el outcome de auth.renew tras perder el HTTP 200. */
export const RENEW_REPLAY_WINDOW_MS = 30 * 60 * 1000;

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

function extractBearerToken(request: NextRequest): string | null {
  const header = request.headers.get('authorization');
  if (!header?.startsWith('Bearer ')) return null;
  const raw = header.slice('Bearer '.length);
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/**
 * Deriva la misma clave de cifrado que `next-auth/jwt`'s `encode`/`decode`
 * (HKDF-SHA256, sin sal) y descifra el JWE con una tolerancia de reloj
 * propia en vez de los 15s fijos de next-auth. Es lo único que permite
 * aceptar, a propósito, un token cuyo `exp` ya pasó (dentro de
 * `DESKTOP_RENEW_GRACE_SECONDS` o `USER_RENEW_GRACE_SECONDS`, según el
 * principal — ver el chequeo de abajo en `authenticateRequest`, que aplica
 * la ventana correcta una vez que el payload revela de qué tipo es): la
 * firma/autenticación AEAD (A256GCM) se sigue verificando igual, así que un
 * token manipulado o con otra clave se sigue rechazando. El `clockTolerance`
 * que se le pasa a `jose` aquí es solo la cota máxima (la mayor de las dos
 * ventanas) para que el decode no falle antes de saber el tipo de principal.
 */
async function decodeWithClockTolerance(
  rawToken: string,
  secret: string,
  clockToleranceSeconds: number,
): Promise<Record<string, unknown>> {
  const encryptionKey = await hkdf('sha256', secret, '', 'NextAuth.js Generated Encryption Key', 32);
  const { payload } = await jwtDecrypt(rawToken, encryptionKey, { clockTolerance: clockToleranceSeconds });
  return payload as Record<string, unknown>;
}

export async function authenticateRequest(
  request: NextRequest,
  options: { bearerOnly?: boolean; allowDesktopRenewGrace?: boolean; allowRenewReplay?: boolean } = {},
): Promise<AuthenticatedPrincipal> {
  if (options.bearerOnly && !request.headers.get('authorization')?.startsWith('Bearer ')) {
    throw new ApiError(401, 'AUTH_REQUIRED', 'Bearer token requerido');
  }

  let raw: Record<string, unknown> | null = null;
  const token = await getToken({ req: request, secret: authSecret() });
  if (token) {
    raw = token as Record<string, unknown>;
  } else if (options.allowDesktopRenewGrace) {
    const bearerToken = extractBearerToken(request);
    if (bearerToken) {
      try {
        // Cota maxima: el payload (y por lo tanto la ventana aplicable segun
        // su tipo de principal) todavia no se conoce en este punto.
        const maxGraceSeconds = Math.max(DESKTOP_RENEW_GRACE_SECONDS, USER_RENEW_GRACE_SECONDS);
        raw = await decodeWithClockTolerance(bearerToken, authSecret(), maxGraceSeconds);
      } catch (error) {
        if (error instanceof joseErrors.JWTExpired) {
          throw new ApiError(401, 'AUTH_EXPIRED', 'La sesion expiro');
        }
        throw new ApiError(401, 'AUTH_REVOKED', 'La sesion no cumple el contrato vigente');
      }
    }
  }
  if (!raw) throw new ApiError(401, 'AUTH_REQUIRED', 'Autenticacion requerida');

  const id = claimString(raw, 'id', 'sub');
  const sessionId = claimString(raw, 'sessionId', 'jti');
  const principalKind = claimString(raw, 'principalKind', 'type') ?? 'USER';
  const tokenEpoch = typeof raw.authEpoch === 'number' ? raw.authEpoch : undefined;
  const tokenTenantAccessEpoch = typeof raw.tenantAccessEpoch === 'number' ? raw.tenantAccessEpoch : null;
  const exp = typeof raw.exp === 'number' ? raw.exp : undefined;

  if (!id || !sessionId || tokenEpoch === undefined || exp === undefined) {
    throw new ApiError(401, 'AUTH_REVOKED', 'La sesion no cumple el contrato vigente');
  }
  // La gracia aplica una ventana distinta segun el tipo de principal: mas
  // larga para CREDENCIAL DE SALA, mas corta para USER (ver constantes mas
  // arriba). El decode de mas arriba ya tolero hasta la mayor de las dos, asi
  // que aqui se vuelve a comparar contra la ventana que de verdad aplica a
  // ESTE principal — un USER vencido por, digamos, 20 dias llega vivo del
  // decode (20 < 30, la cota maxima) pero igual debe rechazarse (20 > 14).
  const isDesktopCredential = principalKind === PrincipalKind.DESKTOP_CREDENTIAL || principalKind === 'DESKTOP_CREDENTIAL';
  const graceSeconds = isDesktopCredential ? DESKTOP_RENEW_GRACE_SECONDS : USER_RENEW_GRACE_SECONDS;
  const expired = exp * 1000 <= Date.now();
  const withinGrace = options.allowDesktopRenewGrace && exp * 1000 + graceSeconds * 1000 > Date.now();
  if (expired && !withinGrace) {
    throw new ApiError(401, 'AUTH_EXPIRED', 'La sesion expiro');
  }

  // Revocation is checked before any command can inspect an idempotent outcome.
  // The sole exception is auth.renew replay: same principal/authEpoch, a
  // RENEW revocation and a short time window. That route then requires an
  // already-completed idempotency record and cannot execute a new renewal.
  const revoked = await prisma.sessionRevocation.findUnique({
    where: { sessionId },
    select: { controlId: true, reason: true, principalKind: true, principalId: true, authEpoch: true, createdAt: true },
  });
  const renewReplay = options.allowRenewReplay && revoked?.reason === 'RENEW'
    && revoked.principalId === id
    && revoked.principalKind === (principalKind === 'DESKTOP_CREDENTIAL' ? PrincipalKind.DESKTOP_CREDENTIAL : PrincipalKind.USER)
    && revoked.authEpoch === tokenEpoch
    && Date.now() - revoked.createdAt.getTime() <= RENEW_REPLAY_WINDOW_MS;
  if (revoked && !renewReplay) throw new ApiError(401, 'AUTH_REVOKED', 'La sesion fue revocada');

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
      laboratorioId: credential.laboratorioId,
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
