import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { config as loadEnv } from 'dotenv';

const testDir = path.dirname(fileURLToPath(import.meta.url));
loadEnv({ path: path.resolve(testDir, '../.env.local') });
loadEnv({ path: path.resolve(testDir, '../.env') });

import { PrincipalKind, RevocationReason, RolUsuario, TenantStatus, UserAccountState } from '@prisma/client';
import { NextRequest } from 'next/server';
import { POST as loginRoute } from '../src/app/api/auth/custom-login/route';
import { authOptions } from '../src/lib/auth/config';
import { POST as logoutRoute } from '../src/app/api/auth/logout/route';
import { POST as renewRoute } from '../src/app/api/auth/renew/route';
import { GET as listSessionsRoute } from '../src/app/api/perfil/sesiones/route';
import { DELETE as closeSessionRoute } from '../src/app/api/perfil/sesiones/[sessionId]/route';
import { POST as closeOtherSessionsRoute } from '../src/app/api/perfil/sesiones/cerrar-otras/route';
import { hashPassword } from '../src/lib/auth/password';
import { issueAccessSession } from '../src/lib/auth/session';
import { deviceLabel, registerUserSession } from '../src/lib/auth/user-sessions';
import { prisma } from '../src/lib/prisma';

after(async () => prisma.$disconnect());

function ephemeralDatabaseOnly(): void {
  assert.equal(process.env.USER_SESSIONS_TEST_DATABASE, 'ephemeral', 'Este test requiere habilitar explícitamente una BD efímera.');
  const databaseUrl = new URL(process.env.DATABASE_URL ?? '');
  assert.equal(databaseUrl.hostname, '127.0.0.1');
  assert.notEqual(databaseUrl.port, '5433', 'Nunca ejecutar sobre la BD local persistente.');
  assert.equal(databaseUrl.pathname, '/postgres');
  assert.ok(process.env.NEXTAUTH_SECRET?.length && process.env.NEXTAUTH_SECRET.length > 20);
}

function requestWithToken(pathname: string, token: string, method = 'GET', body?: string, key = randomUUID()) {
  return new NextRequest(`http://localhost${pathname}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': key,
    },
    ...(body === undefined ? {} : { body }),
  });
}

function errorMessage(payload: unknown): string {
  if (!payload || typeof payload !== 'object') return '';
  const error = (payload as { error?: unknown }).error;
  if (!error || typeof error !== 'object') return '';
  const message = (error as { message?: unknown }).message;
  return typeof message === 'string' ? message : '';
}

async function createUser(input: {
  tenantId: string;
  email: string;
  role: RolUsuario;
  suffix: string;
}) {
  return prisma.usuario.create({
    data: {
      tenantId: input.tenantId,
      email: input.email,
      nombre: 'Test',
      apellido: 'Sessions',
      rut: `SESSION-${input.suffix}`,
      telefono: '000000000',
      rol: input.role,
      accountState: UserAccountState.ACTIVE,
      emailVerificado: true,
      authCredential: { create: { passwordHash: await hashPassword('Test-password-128!') } },
    },
  });
}

async function issueUserSession(user: {
  id: string;
  tenantId: string | null;
  authEpoch: number;
  email: string;
  rol: RolUsuario;
}, tenantAccessEpoch: number, userAgent = 'Mozilla/5.0 Chrome/120.0 Windows NT 10.0') {
  const session = await issueAccessSession({
    kind: 'USER',
    id: user.id,
    tenantId: user.tenantId,
    tenantAccessEpoch,
    role: user.rol,
    authEpoch: user.authEpoch,
    email: user.email,
  });
  await registerUserSession({
    sessionId: session.sessionId,
    principalId: user.id,
    tenantId: user.tenantId,
    expiresAt: new Date(session.expiresAt),
    userAgent,
  });
  return session;
}

test('deviceLabel produces a short device and browser label without storing personal data', () => {
  assert.equal(deviceLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Mobile'), 'App móvil iOS');
  assert.equal(deviceLabel('Mozilla/5.0 (Linux; Android 14) Chrome/120.0'), 'App móvil Android');
  assert.equal(deviceLabel('Mozilla/5.0 (Windows NT 10.0) Chrome/120.0'), 'Chrome en Windows');
  assert.equal(deviceLabel(null), 'Navegador');
});

test('session lifecycle, ownership, idempotency, and missing-table compatibility', async () => {
  ephemeralDatabaseOnly();
  const suffix = `${Date.now()}-${randomUUID().slice(0, 8)}`;
  const password = 'Test-password-128!';
  const firstTenant = await prisma.tenant.create({
    data: { status: TenantStatus.ACTIVE, slug: `sess-a-${suffix}`, nombre: `Sessions A ${suffix}` },
  });
  const secondTenant = await prisma.tenant.create({
    data: { status: TenantStatus.ACTIVE, slug: `sess-b-${suffix}`, nombre: `Sessions B ${suffix}` },
  });
  const owner = await createUser({
    tenantId: firstTenant.id,
    email: `owner-${suffix}@example.test`,
    role: RolUsuario.SOPORTE_TECNICO,
    suffix: `OWNER-${suffix}`,
  });
  const otherUser = await createUser({
    tenantId: firstTenant.id,
    email: `other-${suffix}@example.test`,
    role: RolUsuario.ADMIN,
    suffix: `OTHER-${suffix}`,
  });
  const otherTenantUser = await createUser({
    tenantId: secondTenant.id,
    email: `tenant-${suffix}@example.test`,
    role: RolUsuario.SOPORTE_TECNICO,
    suffix: `TENANT-${suffix}`,
  });

  const loginKey = randomUUID();
  const loginResponse = await loginRoute(new NextRequest('http://localhost/api/auth/custom-login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Idempotency-Key': loginKey },
    body: JSON.stringify({ email: owner.email, password }),
  }));
  assert.equal(loginResponse.status, 200);
  const loginBody = await loginResponse.json();
  const originalSession = loginBody.data.session as { sessionId: string; accessToken: string };
  const originalRow = await prisma.$queryRaw<Array<{ sessionId: string }>>`
    SELECT "sessionId" FROM "user_sessions" WHERE "sessionId" = ${originalSession.sessionId}
  `;
  assert.equal(originalRow.length, 1, 'login registra la sesión emitida');

  const renewKey = randomUUID();
  const renewedResponse = await renewRoute(requestWithToken('/api/auth/renew', originalSession.accessToken, 'POST', '{}', renewKey));
  assert.equal(renewedResponse.status, 200);
  const renewedSession = (await renewedResponse.json()).data.session as { sessionId: string; accessToken: string };
  assert.notEqual(renewedSession.sessionId, originalSession.sessionId);
  const replacedRow = await prisma.$queryRaw<Array<{ reemplazadaPor: string | null; revocadaEn: Date | null }>>`
    SELECT "reemplazadaPor", "revocadaEn" FROM "user_sessions" WHERE "sessionId" = ${originalSession.sessionId}
  `;
  const renewedRow = await prisma.$queryRaw<Array<{ revocadaEn: Date | null }>>`
    SELECT "revocadaEn" FROM "user_sessions" WHERE "sessionId" = ${renewedSession.sessionId}
  `;
  assert.equal(replacedRow[0].reemplazadaPor, renewedSession.sessionId);
  assert.ok(replacedRow[0].revocadaEn);
  assert.equal(renewedRow[0].revocadaEn, null, 'renew deja una sola fila activa');

  const otherUserSession = await issueUserSession(otherUser, firstTenant.accessEpoch);
  const otherTenantSession = await issueUserSession(otherTenantUser, secondTenant.accessEpoch);
  const closeTarget = await issueUserSession(owner, firstTenant.accessEpoch);
  const listResponse = await listSessionsRoute(requestWithToken('/api/perfil/sesiones', renewedSession.accessToken));
  assert.equal(listResponse.status, 200);
  const listed = (await listResponse.json()).data as Array<{ sessionId: string; actual: boolean }>;
  assert.ok(listed.every(({ sessionId }) => sessionId !== otherUserSession.sessionId));
  assert.ok(listed.every(({ sessionId }) => sessionId !== otherTenantSession.sessionId));
  assert.equal(listed.find(({ sessionId }) => sessionId === renewedSession.sessionId)?.actual, true);

  const closedResponse = await closeSessionRoute(
    requestWithToken(`/api/perfil/sesiones/${closeTarget.sessionId}`, renewedSession.accessToken, 'DELETE'),
    { params: { sessionId: closeTarget.sessionId } },
  );
  assert.equal(closedResponse.status, 204);
  const closedRevocation = await prisma.sessionRevocation.findUnique({ where: { sessionId: closeTarget.sessionId } });
  const closedRow = await prisma.$queryRaw<Array<{ revocadaEn: Date | null }>>`
    SELECT "revocadaEn" FROM "user_sessions" WHERE "sessionId" = ${closeTarget.sessionId}
  `;
  assert.equal(closedRevocation?.reason, RevocationReason.LOGOUT);
  assert.ok(closedRow[0].revocadaEn);
  const closeAudit = await prisma.auditLog.findFirst({
    where: {
      tenantId: firstTenant.id,
      accion: 'SESION_CERRADA',
      entidadId: closeTarget.sessionId,
    },
  });
  assert.ok(closeAudit, 'el cierre individual deja auditoría sin guardar tokens');

  for (const foreignSession of [otherUserSession, otherTenantSession]) {
    const foreignClose = await closeSessionRoute(
      requestWithToken(`/api/perfil/sesiones/${foreignSession.sessionId}`, renewedSession.accessToken, 'DELETE'),
      { params: { sessionId: foreignSession.sessionId } },
    );
    assert.equal(foreignClose.status, 404, 'una sesión ajena no se revela ni se puede cerrar');
  }

  const keptSession = await issueUserSession(owner, firstTenant.accessEpoch);
  const otherToClose = await issueUserSession(owner, firstTenant.accessEpoch);
  const closeOthersKey = randomUUID();
  const closeOthersRequest = () => requestWithToken(
    '/api/perfil/sesiones/cerrar-otras',
    keptSession.accessToken,
    'POST',
    '{}',
    closeOthersKey,
  );
  const closedOthersResponse = await closeOtherSessionsRoute(closeOthersRequest());
  assert.equal(closedOthersResponse.status, 200);
  const firstOutcome = await closedOthersResponse.clone().json();
  const replayResponse = await closeOtherSessionsRoute(closeOthersRequest());
  assert.equal(replayResponse.status, 200);
  assert.deepEqual(await replayResponse.json(), firstOutcome, 'la clave idempotente repite el outcome original');
  const activeAfterCloseOthers = await prisma.$queryRaw<Array<{ sessionId: string }>>`
    SELECT "sessionId" FROM "user_sessions"
    WHERE "sessionId" = ${keptSession.sessionId} AND "revocadaEn" IS NULL
  `;
  const closedAfterCloseOthers = await prisma.$queryRaw<Array<{ revocadaEn: Date | null }>>`
    SELECT "revocadaEn" FROM "user_sessions" WHERE "sessionId" = ${otherToClose.sessionId}
  `;
  assert.equal(activeAfterCloseOthers.length, 1, 'cerrar otras conserva la sesión actual');
  assert.ok(closedAfterCloseOthers[0].revocadaEn);

  const closeCurrent = await closeSessionRoute(
    requestWithToken(`/api/perfil/sesiones/${keptSession.sessionId}`, keptSession.accessToken, 'DELETE'),
    { params: { sessionId: keptSession.sessionId } },
  );
  assert.equal(closeCurrent.status, 409, 'DELETE de la sesión actual se rechaza');

  await prisma.$executeRawUnsafe('DROP TABLE "user_sessions"');
  const webSessionId = randomUUID();
  const jwtCallback = authOptions.callbacks?.jwt;
  assert.ok(jwtCallback);
  const webToken = await jwtCallback({
    token: {},
    user: {
      id: owner.id,
      email: owner.email,
      name: 'Test Sessions',
      rol: owner.rol,
      tenantId: owner.tenantId,
      tenantSlug: firstTenant.slug,
      tenantAccessEpoch: firstTenant.accessEpoch,
      authEpoch: owner.authEpoch,
      sessionId: webSessionId,
    },
  } as never);
  assert.equal(webToken.sessionId, webSessionId, 'el callback web sigue emitiendo JWT si falta la tabla');

  const absentTableLogin = await loginRoute(new NextRequest('http://localhost/api/auth/custom-login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID() },
    body: JSON.stringify({ email: owner.email, password }),
  }));
  assert.equal(absentTableLogin.status, 200, 'login sigue disponible sin la migración');
  const absentLoginSession = (await absentTableLogin.json()).data.session as { accessToken: string };
  const absentTableRenew = await renewRoute(requestWithToken('/api/auth/renew', absentLoginSession.accessToken, 'POST', '{}'));
  assert.equal(absentTableRenew.status, 200, 'renew sigue disponible sin la migración');
  const absentRenewSession = (await absentTableRenew.json()).data.session as { accessToken: string };

  const unavailableList = await listSessionsRoute(requestWithToken('/api/perfil/sesiones', absentRenewSession.accessToken));
  assert.equal(unavailableList.status, 503);
  const unavailableListBody: unknown = await unavailableList.json();
  assert.match(errorMessage(unavailableListBody), /aplicar la migración/i);
  const unavailableCloseOthers = await closeOtherSessionsRoute(
    requestWithToken('/api/perfil/sesiones/cerrar-otras', absentRenewSession.accessToken, 'POST', '{}'),
  );
  assert.equal(unavailableCloseOthers.status, 503);
  assert.match(errorMessage(await unavailableCloseOthers.json()), /aplicar la migración/i);
  const missingTableSessionId = randomUUID();
  const unavailableCloseOne = await closeSessionRoute(
    requestWithToken(`/api/perfil/sesiones/${missingTableSessionId}`, absentRenewSession.accessToken, 'DELETE'),
    { params: { sessionId: missingTableSessionId } },
  );
  assert.equal(unavailableCloseOne.status, 503);
  assert.match(errorMessage(await unavailableCloseOne.json()), /aplicar la migración/i);

  const logoutResponse = await logoutRoute(requestWithToken('/api/auth/logout', absentRenewSession.accessToken, 'POST', '{}'));
  assert.equal(logoutResponse.status, 200, 'logout sigue disponible sin la migración');
});
