import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { io, type Socket } from 'socket.io-client';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { config as loadEnv } from 'dotenv';

// Mismo patrón que auth-integration.test.ts: carga explícita de env,
// independiente del cwd desde el que se invoque el runner.
const testDir = path.dirname(fileURLToPath(import.meta.url));
loadEnv({ path: path.resolve(testDir, '../.env.local') });
loadEnv({ path: path.resolve(testDir, '../.env') });

import { encode } from 'next-auth/jwt';
import { RolUsuario, TenantStatus, UserAccountState } from '@prisma/client';
import { NextRequest } from 'next/server';
import { DESKTOP_RENEW_GRACE_SECONDS, USER_RENEW_GRACE_SECONDS, issueAccessSession } from '../src/lib/auth/session';
import { hashPassword } from '../src/lib/auth/password';
import { prisma } from '../src/lib/prisma';
import { POST as renewRoute } from '../src/app/api/auth/renew/route';
import { GET as auditoriaRoute } from '../src/app/api/auditoria/route';

function authSecret(): string {
  const secret = process.env.NEXTAUTH_SECRET;
  if (!secret) throw new Error('NEXTAUTH_SECRET no esta configurado');
  return secret;
}

/**
 * A diferencia de `issueAccessSession` (que siempre emite un token vigente
 * por `ACCESS_TOKEN_SECONDS`), esta variante de prueba controla el `exp`
 * directamente via `maxAge` negativo: jose no valida en el encode que el
 * `exp` quede en el futuro, solo al decodificar — así se puede fabricar un
 * token "ya vencido hace N segundos" sin esperar el reloj real.
 */
async function issueDesktopTokenWithAge(input: {
  credentialId: string;
  tenantId: string;
  tenantAccessEpoch: number;
  authEpoch: number;
  username: string;
  sessionId?: string;
  maxAgeSeconds: number;
}): Promise<{ accessToken: string; sessionId: string }> {
  const sessionId = input.sessionId ?? randomUUID();
  const accessToken = await encode({
    secret: authSecret(),
    maxAge: input.maxAgeSeconds,
    token: {
      sub: input.credentialId,
      id: input.credentialId,
      principalKind: 'DESKTOP_CREDENTIAL',
      type: 'DESKTOP_CREDENTIAL',
      tenantId: input.tenantId,
      tenantAccessEpoch: input.tenantAccessEpoch,
      rol: 'DESKTOP_CREDENTIAL',
      authEpoch: input.authEpoch,
      sessionId,
      username: input.username,
    },
  });
  return { accessToken, sessionId };
}

async function issueUserTokenWithAge(input: {
  userId: string;
  tenantId: string | null;
  tenantAccessEpoch: number | null;
  authEpoch: number;
  role: RolUsuario;
  email: string;
  maxAgeSeconds: number;
}): Promise<{ accessToken: string; sessionId: string }> {
  const sessionId = randomUUID();
  const accessToken = await encode({
    secret: authSecret(),
    maxAge: input.maxAgeSeconds,
    token: {
      sub: input.userId,
      id: input.userId,
      principalKind: 'USER',
      type: 'USER',
      tenantId: input.tenantId,
      tenantAccessEpoch: input.tenantAccessEpoch,
      rol: input.role,
      authEpoch: input.authEpoch,
      sessionId,
      email: input.email,
    },
  });
  return { accessToken, sessionId };
}

const renewRequest = (accessToken: string, ip?: string, idempotencyKey = randomUUID()) => new NextRequest('http://localhost/api/auth/renew', {
  method: 'POST',
  headers: {
    authorization: `Bearer ${accessToken}`,
    'content-type': 'application/json',
    'idempotency-key': idempotencyKey,
    ...(ip ? { 'x-forwarded-for': ip } : {}),
  },
  body: '{}',
});

test('DESKTOP_RENEW_GRACE_SECONDS es una constante de 30 dias (ventana facil de cambiar, con valor fijado)', () => {
  assert.equal(DESKTOP_RENEW_GRACE_SECONDS, 30 * 24 * 60 * 60);
});

test('USER_RENEW_GRACE_SECONDS es una constante de 14 dias (mas corta que la de sala, con valor fijado)', () => {
  assert.equal(USER_RENEW_GRACE_SECONDS, 14 * 24 * 60 * 60);
  assert.ok(USER_RENEW_GRACE_SECONDS < DESKTOP_RENEW_GRACE_SECONDS);
});

test('renew de CREDENCIAL DE SALA: ventana de gracia, revocacion, authEpoch, tenant y USER sin gracia', async () => {
  const suffix = `renew-grace-${Date.now()}-${process.pid}`;
  const tenant = await prisma.tenant.create({
    data: { status: TenantStatus.ACTIVE, slug: `rg-${suffix}`, nombre: `Renew grace ${suffix}` },
  });
  const credential = await prisma.credencialDocente.create({
    data: { tenantId: tenant.id, username: `desk-${suffix}`, passwordHash: 'not-used', activo: true },
  });
  const user = await prisma.usuario.create({
    data: {
      tenantId: tenant.id, email: `user-${suffix}@example.test`, nombre: 'Admin', rut: `RG-${suffix}`,
      telefono: '000', rol: RolUsuario.ADMIN, activo: true, accountState: UserAccountState.ACTIVE, emailVerificado: true,
      authCredential: { create: { passwordHash: await hashPassword('Password1!') } },
    },
  });
  const oneDayAgo = -(24 * 60 * 60);
  const thirtyOneDaysAgo = -(31 * 24 * 60 * 60);

  try {
    // 1) Vencido DENTRO de la ventana (1 dia): el renew lo acepta y emite sesion nueva.
    const withinGrace = await issueDesktopTokenWithAge({
      credentialId: credential.id, tenantId: tenant.id, tenantAccessEpoch: tenant.accessEpoch,
      authEpoch: credential.authEpoch, username: credential.username, maxAgeSeconds: oneDayAgo,
    });
    const renewKey = randomUUID();
    const withinGraceResponse = await renewRoute(renewRequest(withinGrace.accessToken, undefined, renewKey));
    assert.equal(withinGraceResponse.status, 200);
    const withinGraceBody = await withinGraceResponse.json();
    assert.ok(withinGraceBody.data.session.accessToken);
    assert.notEqual(withinGraceBody.data.session.sessionId, withinGrace.sessionId);
    assert.ok(new Date(withinGraceBody.data.session.expiresAt).getTime() > Date.now());

    // 2) Vencido FUERA de la ventana (31 dias): rechazo definitivo, AUTH_EXPIRED.
    const beyondGrace = await issueDesktopTokenWithAge({
      credentialId: credential.id, tenantId: tenant.id, tenantAccessEpoch: tenant.accessEpoch,
      authEpoch: credential.authEpoch, username: credential.username, maxAgeSeconds: thirtyOneDaysAgo,
    });
    const beyondGraceResponse = await renewRoute(renewRequest(beyondGrace.accessToken));
    assert.equal(beyondGraceResponse.status, 401);
    assert.equal((await beyondGraceResponse.json()).error.code, 'AUTH_EXPIRED');

    // 3) Firma invalida/manipulada: aun vencido dentro de la ventana, se rechaza
    // (la autenticacion AEAD del JWE se sigue verificando aunque este vencido).
    const toTamper = await issueDesktopTokenWithAge({
      credentialId: credential.id, tenantId: tenant.id, tenantAccessEpoch: tenant.accessEpoch,
      authEpoch: credential.authEpoch, username: credential.username, maxAgeSeconds: oneDayAgo,
    });
    const parts = toTamper.accessToken.split('.');
    const lastPart = parts[parts.length - 1];
    parts[parts.length - 1] = (lastPart[0] === 'A' ? 'B' : 'A') + lastPart.slice(1);
    const tamperedResponse = await renewRoute(renewRequest(parts.join('.')));
    assert.equal(tamperedResponse.status, 401);

    // 4) Si el 200 se pierde, la misma clave recupera el outcome ya guardado
    // aunque S1 esté revocado por ese RENEW. Una clave distinta jamás vuelve
    // a ejecutar el comando con la sesión vieja.
    const replay = await renewRoute(renewRequest(withinGrace.accessToken, undefined, renewKey));
    assert.equal(replay.status, 200);
    assert.equal((await replay.json()).data.session.sessionId, withinGraceBody.data.session.sessionId);
    const differentKey = await renewRoute(renewRequest(withinGrace.accessToken));
    assert.equal(differentKey.status, 409);
    assert.equal((await differentKey.json()).error.code, 'IDEMPOTENCY_REPLAY_UNAVAILABLE');

    // 5) authEpoch obsoleto: token vencido dentro de la ventana pero con un
    // authEpoch que ya no coincide con el de la credencial (p.ej. quedo de
    // antes de un cambio de contrasena/epoch bump).
    const staleEpoch = await issueDesktopTokenWithAge({
      credentialId: credential.id, tenantId: tenant.id, tenantAccessEpoch: tenant.accessEpoch,
      authEpoch: credential.authEpoch + 1, username: credential.username, maxAgeSeconds: oneDayAgo,
    });
    const staleEpochResponse = await renewRoute(renewRequest(staleEpoch.accessToken));
    assert.equal(staleEpochResponse.status, 401);
    assert.equal((await staleEpochResponse.json()).error.code, 'AUTH_REVOKED');

    // 6) Credencial desactivada: corta la sesion de inmediato, tambien
    // dentro de la ventana de gracia (requisito explicito del ticket).
    const beforeDeactivate = await issueDesktopTokenWithAge({
      credentialId: credential.id, tenantId: tenant.id, tenantAccessEpoch: tenant.accessEpoch,
      authEpoch: credential.authEpoch, username: credential.username, maxAgeSeconds: oneDayAgo,
    });
    await prisma.credencialDocente.update({
      where: { id: credential.id },
      data: { activo: false, authEpoch: { increment: 1 } },
    });
    const deactivatedResponse = await renewRoute(renewRequest(beforeDeactivate.accessToken));
    assert.equal(deactivatedResponse.status, 401);
    assert.equal((await deactivatedResponse.json()).error.code, 'PRINCIPAL_INACTIVE');
    // Reactivar para no afectar el resto de los casos de este test.
    const reactivated = await prisma.credencialDocente.update({
      where: { id: credential.id },
      data: { activo: true, authEpoch: { increment: 1 } },
    });

    // 7) Institucion suspendida: un token de CREDENCIAL DE SALA vencido
    // dentro de la ventana, pero con la institucion suspendida, se rechaza.
    const activeTenantToken = await issueDesktopTokenWithAge({
      credentialId: credential.id, tenantId: tenant.id, tenantAccessEpoch: tenant.accessEpoch,
      authEpoch: reactivated.authEpoch, username: credential.username, maxAgeSeconds: oneDayAgo,
    });
    await prisma.tenant.update({ where: { id: tenant.id }, data: { status: TenantStatus.SUSPENDED, accessEpoch: { increment: 1 } } });
    const suspendedResponse = await renewRoute(renewRequest(activeTenantToken.accessToken));
    assert.equal(suspendedResponse.status, 401);
    assert.equal((await suspendedResponse.json()).error.code, 'TENANT_SUSPENDED');
    await prisma.tenant.update({ where: { id: tenant.id }, data: { status: TenantStatus.ACTIVE } });

    // 8) El principal USER (admin/soporte) vencido FUERA de su propia
    // ventana (14 dias, mas corta que los 30 de la sala) sigue rechazado. El
    // chequeo de expiracion corta antes de tocar tenant/epoch, asi que el
    // tenantAccessEpoch del token no importa aqui. El caso "USER DENTRO de
    // los 14 dias se acepta" tiene su propio test dedicado mas abajo.
    const freshUser = await prisma.usuario.findUniqueOrThrow({ where: { id: user.id } });
    const fifteenDaysAgo = -(15 * 24 * 60 * 60);
    const expiredUserToken = await issueUserTokenWithAge({
      userId: user.id, tenantId: tenant.id, tenantAccessEpoch: 0,
      authEpoch: freshUser.authEpoch, role: freshUser.rol, email: freshUser.email, maxAgeSeconds: fifteenDaysAgo,
    });
    const expiredUserResponse = await renewRoute(renewRequest(expiredUserToken.accessToken));
    assert.equal(expiredUserResponse.status, 401);
    assert.equal((await expiredUserResponse.json()).error.code, 'AUTH_EXPIRED');

    // 9) Un token USER vigente (no vencido) sigue renovando con normalidad:
    // la gracia no rompe el camino feliz de USER. El tenant paso por un
    // ciclo de suspension/reactivacion arriba, asi que su accessEpoch ya
    // no es 0: hay que leerlo de nuevo en vez de asumirlo.
    const currentTenant = await prisma.tenant.findUniqueOrThrow({ where: { id: tenant.id } });
    const validUserSession = await issueAccessSession({
      kind: 'USER', id: user.id, tenantId: tenant.id, tenantAccessEpoch: currentTenant.accessEpoch, role: freshUser.rol, authEpoch: freshUser.authEpoch, email: freshUser.email,
    });
    const validUserResponse = await renewRoute(renewRequest(validUserSession.accessToken));
    assert.equal(validUserResponse.status, 200);
  } finally {
    await prisma.idempotencyRecord.deleteMany({ where: { principalId: { in: [credential.id, user.id] } } });
    await prisma.sessionRevocation.deleteMany({ where: { principalId: { in: [credential.id, user.id] } } });
    await prisma.auditLog.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.credencialDocente.delete({ where: { id: credential.id } });
    await prisma.usuario.delete({ where: { id: user.id } });
    await prisma.tenant.delete({ where: { id: tenant.id } });
  }
});

test('renew de USER (admin/soporte): ventana de gracia de 14 dias, borde exacto, revocacion, authEpoch, accountState y tenant', async () => {
  const suffix = `renew-user-grace-${Date.now()}-${process.pid}`;
  const tenant = await prisma.tenant.create({
    data: { status: TenantStatus.ACTIVE, slug: `ug-${suffix}`, nombre: `User grace ${suffix}` },
  });
  const user = await prisma.usuario.create({
    data: {
      tenantId: tenant.id, email: `admin-${suffix}@example.test`, nombre: 'Admin movil', rut: `UG-${suffix}`,
      telefono: '000', rol: RolUsuario.ADMIN, activo: true, accountState: UserAccountState.ACTIVE, emailVerificado: true,
      authCredential: { create: { passwordHash: await hashPassword('Password1!') } },
    },
  });
  const oneDayAgo = -(24 * 60 * 60);
  const fifteenDaysAgo = -(15 * 24 * 60 * 60);

  try {
    // 1) Vencido DENTRO de la ventana de USER (1 dia, igual que el caso que
    // reporto el usuario con el celular): el renew lo acepta y emite sesion
    // nueva, exactamente como para la credencial de sala.
    const withinGrace = await issueUserTokenWithAge({
      userId: user.id, tenantId: tenant.id, tenantAccessEpoch: tenant.accessEpoch,
      authEpoch: user.authEpoch, role: user.rol, email: user.email, maxAgeSeconds: oneDayAgo,
    });
    const withinGraceResponse = await renewRoute(renewRequest(withinGrace.accessToken));
    assert.equal(withinGraceResponse.status, 200);
    const withinGraceBody = await withinGraceResponse.json();
    assert.ok(withinGraceBody.data.session.accessToken);
    assert.notEqual(withinGraceBody.data.session.sessionId, withinGrace.sessionId);
    assert.ok(new Date(withinGraceBody.data.session.expiresAt).getTime() > Date.now());

    // 1b) La renovacion con token vencido de un USER tenant-scoped tambien
    // queda auditada (punto 3 del alcance: "mismo resguardo que el
    // escritorio"), con los datos correctos para este tipo de principal.
    const userGraceLog = await prisma.auditLog.findFirstOrThrow({
      where: { tenantId: tenant.id, accion: 'AUTH_RENEW_EXPIRED_GRACE', entidadId: user.id },
    });
    assert.equal(userGraceLog.entidad, 'Usuario');
    assert.equal(userGraceLog.usuarioTipo, user.rol);
    assert.equal(userGraceLog.usuarioNombre, user.email);
    const userGraceMetadata = userGraceLog.metadata as Record<string, unknown>;
    assert.equal(userGraceMetadata.sessionId, withinGrace.sessionId);
    assert.equal(JSON.stringify(userGraceMetadata).includes(withinGrace.accessToken), false);

    // 2) Borde exacto de los 14 dias: vencido (14 dias - 60s) se acepta;
    // vencido (14 dias + 60s) se rechaza. Sin off-by-one en ningun sentido,
    // mismo patron que la verificacion de seguridad hizo para la sala.
    const justInsideWindow = await issueUserTokenWithAge({
      userId: user.id, tenantId: tenant.id, tenantAccessEpoch: tenant.accessEpoch,
      authEpoch: user.authEpoch, role: user.rol, email: user.email,
      maxAgeSeconds: -(USER_RENEW_GRACE_SECONDS - 60),
    });
    const justInsideResponse = await renewRoute(renewRequest(justInsideWindow.accessToken));
    assert.equal(justInsideResponse.status, 200);

    const justOutsideWindow = await issueUserTokenWithAge({
      userId: user.id, tenantId: tenant.id, tenantAccessEpoch: tenant.accessEpoch,
      authEpoch: user.authEpoch, role: user.rol, email: user.email,
      maxAgeSeconds: -(USER_RENEW_GRACE_SECONDS + 60),
    });
    const justOutsideResponse = await renewRoute(renewRequest(justOutsideWindow.accessToken));
    assert.equal(justOutsideResponse.status, 401);
    assert.equal((await justOutsideResponse.json()).error.code, 'AUTH_EXPIRED');

    // 3) Vencido fuera de la ventana de USER (15 dias) pero DENTRO de la
    // ventana de la sala (30 dias): confirma que la ventana aplicada es la
    // de USER, no la mayor de las dos (que el decode si tolera).
    const beyondUserWindow = await issueUserTokenWithAge({
      userId: user.id, tenantId: tenant.id, tenantAccessEpoch: tenant.accessEpoch,
      authEpoch: user.authEpoch, role: user.rol, email: user.email, maxAgeSeconds: fifteenDaysAgo,
    });
    const beyondUserWindowResponse = await renewRoute(renewRequest(beyondUserWindow.accessToken));
    assert.equal(beyondUserWindowResponse.status, 401);
    assert.equal((await beyondUserWindowResponse.json()).error.code, 'AUTH_EXPIRED');

    // 4) Firma invalida/manipulada: aun vencido dentro de la ventana, se
    // rechaza (la autenticacion AEAD del JWE se sigue verificando).
    const toTamper = await issueUserTokenWithAge({
      userId: user.id, tenantId: tenant.id, tenantAccessEpoch: tenant.accessEpoch,
      authEpoch: user.authEpoch, role: user.rol, email: user.email, maxAgeSeconds: oneDayAgo,
    });
    const parts = toTamper.accessToken.split('.');
    const lastPart = parts[parts.length - 1];
    parts[parts.length - 1] = (lastPart[0] === 'A' ? 'B' : 'A') + lastPart.slice(1);
    const tamperedResponse = await renewRoute(renewRequest(parts.join('.')));
    assert.equal(tamperedResponse.status, 401);

    // 5) Una clave diferente nunca puede usar la ventana de recuperación para
    // emitir otra sesión; solo se permite reproducir el outcome original.
    const revokedAgain = await renewRoute(renewRequest(withinGrace.accessToken));
    assert.equal(revokedAgain.status, 409);
    assert.equal((await revokedAgain.json()).error.code, 'IDEMPOTENCY_REPLAY_UNAVAILABLE');

    // 6) authEpoch obsoleto (p.ej. cambio de contrasena): un token vencido
    // dentro de la ventana con un authEpoch que ya no coincide se rechaza.
    const staleEpoch = await issueUserTokenWithAge({
      userId: user.id, tenantId: tenant.id, tenantAccessEpoch: tenant.accessEpoch,
      authEpoch: user.authEpoch + 1, role: user.rol, email: user.email, maxAgeSeconds: oneDayAgo,
    });
    const staleEpochResponse = await renewRoute(renewRequest(staleEpoch.accessToken));
    assert.equal(staleEpochResponse.status, 401);
    assert.equal((await staleEpochResponse.json()).error.code, 'AUTH_REVOKED');

    // 7) Usuario desactivado: corta la sesion de inmediato, tambien dentro
    // de la ventana de gracia (requisito explicito del ticket — "revisa que
    // un USER desactivado no pueda renovar").
    const beforeDeactivate = await issueUserTokenWithAge({
      userId: user.id, tenantId: tenant.id, tenantAccessEpoch: tenant.accessEpoch,
      authEpoch: user.authEpoch, role: user.rol, email: user.email, maxAgeSeconds: oneDayAgo,
    });
    await prisma.usuario.update({
      where: { id: user.id },
      data: { accountState: UserAccountState.DISABLED, authEpoch: { increment: 1 } },
    });
    const deactivatedResponse = await renewRoute(renewRequest(beforeDeactivate.accessToken));
    assert.equal(deactivatedResponse.status, 401);
    assert.equal((await deactivatedResponse.json()).error.code, 'PRINCIPAL_INACTIVE');
    const reactivated = await prisma.usuario.update({
      where: { id: user.id },
      data: { accountState: UserAccountState.ACTIVE, authEpoch: { increment: 1 } },
    });

    // 8) Institucion suspendida: un token de USER vencido dentro de la
    // ventana, pero con la institucion suspendida, se rechaza.
    const activeTenantToken = await issueUserTokenWithAge({
      userId: user.id, tenantId: tenant.id, tenantAccessEpoch: tenant.accessEpoch,
      authEpoch: reactivated.authEpoch, role: user.rol, email: user.email, maxAgeSeconds: oneDayAgo,
    });
    await prisma.tenant.update({ where: { id: tenant.id }, data: { status: TenantStatus.SUSPENDED, accessEpoch: { increment: 1 } } });
    const suspendedResponse = await renewRoute(renewRequest(activeTenantToken.accessToken));
    assert.equal(suspendedResponse.status, 401);
    assert.equal((await suspendedResponse.json()).error.code, 'TENANT_SUSPENDED');
    await prisma.tenant.update({ where: { id: tenant.id }, data: { status: TenantStatus.ACTIVE } });
  } finally {
    await prisma.idempotencyRecord.deleteMany({ where: { principalId: user.id } });
    await prisma.sessionRevocation.deleteMany({ where: { principalId: user.id } });
    await prisma.authRateLimit.deleteMany({ where: { routeId: 'auth.renew' } });
    await prisma.auditLog.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.usuario.delete({ where: { id: user.id } });
    await prisma.tenant.delete({ where: { id: tenant.id } });
  }
});

test('renew de SUPERADMIN (sin tenant) vencido dentro de la ventana de USER: la gracia no depende de un tenant, y NO escribe en AuditLog', async () => {
  // SUPERADMIN es el unico principal USER con tenantId null. El renew debe
  // seguir aceptandolo dentro de la ventana de gracia sin tocar ningun
  // chequeo de tenant (assertTenantAccessible nunca se llama para el).
  //
  // Lo que YA NO debe pasar (hallazgo de seguridad en la revision de
  // fbe6d29): el registro de AUTH_RENEW_EXPIRED_GRACE NO debe caer en
  // ninguna fila de AuditLog, porque 'tenant_default' no es neutro — es el
  // tenant real de INACAP, y cualquier fila ahi es visible por su ADMIN via
  // GET /api/auditoria. El test de la fuga (con el repro completo del ADMIN
  // consultando su propia auditoria) esta mas abajo.
  const suffix = `renew-superadmin-${Date.now()}-${process.pid}`;
  const user = await prisma.usuario.create({
    data: {
      tenantId: null, email: `super-${suffix}@example.test`, nombre: 'Super admin', rut: `SA-${suffix}`,
      telefono: '000', rol: RolUsuario.SUPERADMIN, activo: true, accountState: UserAccountState.ACTIVE, emailVerificado: true,
      authCredential: { create: { passwordHash: await hashPassword('Password1!') } },
    },
  });
  try {
    const expired = await issueUserTokenWithAge({
      userId: user.id, tenantId: null, tenantAccessEpoch: null,
      authEpoch: user.authEpoch, role: user.rol, email: user.email, maxAgeSeconds: -(24 * 60 * 60),
    });
    const response = await renewRoute(renewRequest(expired.accessToken));
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.ok(body.data.session.accessToken);

    const graceLogCount = await prisma.auditLog.count({
      where: { accion: 'AUTH_RENEW_EXPIRED_GRACE', entidadId: user.id },
    });
    assert.equal(graceLogCount, 0, 'la renovacion con gracia de un SUPERADMIN no debe crear ninguna fila de AuditLog');
    // Tampoco en NINGUN tenant: comprobacion mas amplia, no solo scoped a
    // este entidadId, para descartar que haya caido en otro lado por error.
    const anyLogForThisSuperadmin = await prisma.auditLog.count({
      where: { accion: 'AUTH_RENEW_EXPIRED_GRACE', usuarioId: user.id },
    });
    assert.equal(anyLogForThisSuperadmin, 0);
  } finally {
    await prisma.idempotencyRecord.deleteMany({ where: { principalId: user.id } });
    await prisma.sessionRevocation.deleteMany({ where: { principalId: user.id } });
    await prisma.authRateLimit.deleteMany({ where: { routeId: 'auth.renew' } });
    await prisma.auditLog.deleteMany({ where: { entidadId: user.id } });
    await prisma.usuario.delete({ where: { id: user.id } });
  }
});

test('GET /api/auditoria: el ADMIN de tenant_default NO ve la renovacion con gracia de un SUPERADMIN (fuga cerrada), pero SI ve la de su propio USER/DESKTOP_CREDENTIAL', async () => {
  // Repro exacto de la revision de fbe6d29, hallazgo 1: antes de este
  // fixup, el fallback `principal.tenantId ?? 'tenant_default'` del audit
  // log de renew hacia que la renovacion de un SUPERADMIN apareciera en el
  // GET /api/auditoria de CUALQUIER ADMIN de 'tenant_default' (el tenant
  // real de INACAP, sembrado por la migracion de fundacion multi-tenant),
  // con su email y su actividad. Este test prueba que la fuga esta cerrada
  // Y que el mecanismo de auditoria sigue funcionando con normalidad para
  // principales con tenant real (USER y DESKTOP_CREDENTIAL) en ese mismo
  // tenant — no es que se rompio la auditoria para todos, solo se cerro el
  // hueco de SUPERADMIN.
  const suffix = `renew-auditoria-leak-${Date.now()}-${process.pid}`;
  const superadmin = await prisma.usuario.create({
    data: {
      tenantId: null, email: `super-leak-${suffix}@example.test`, nombre: 'Super leak', rut: `SL-${suffix}`,
      telefono: '000', rol: RolUsuario.SUPERADMIN, activo: true, accountState: UserAccountState.ACTIVE, emailVerificado: true,
      authCredential: { create: { passwordHash: await hashPassword('Password1!') } },
    },
  });
  const tenant = await prisma.tenant.findUniqueOrThrow({ where: { id: 'tenant_default' } });
  const admin = await prisma.usuario.create({
    data: {
      tenantId: tenant.id, email: `admin-leak-${suffix}@example.test`, nombre: 'Admin tenant default', rut: `AL-${suffix}`,
      telefono: '000', rol: RolUsuario.ADMIN, activo: true, accountState: UserAccountState.ACTIVE, emailVerificado: true,
      authCredential: { create: { passwordHash: await hashPassword('Password1!') } },
    },
  });
  const credential = await prisma.credencialDocente.create({
    data: { tenantId: tenant.id, username: `desk-leak-${suffix}`, passwordHash: 'not-used', activo: true },
  });
  try {
    // 1) El SUPERADMIN renueva con un token vencido dentro de la ventana de
    // gracia: igual que antes, se acepta (200), pero ya no deja fila en
    // AuditLog (ver el test anterior).
    const expiredSuperadmin = await issueUserTokenWithAge({
      userId: superadmin.id, tenantId: null, tenantAccessEpoch: null,
      authEpoch: superadmin.authEpoch, role: superadmin.rol, email: superadmin.email, maxAgeSeconds: -(24 * 60 * 60),
    });
    const superadminResponse = await renewRoute(renewRequest(expiredSuperadmin.accessToken));
    assert.equal(superadminResponse.status, 200);

    // 2) Un DESKTOP_CREDENTIAL de ESE MISMO tenant tambien renueva con
    // gracia: control positivo, debe seguir quedando auditado como siempre.
    const expiredCredential = await issueDesktopTokenWithAge({
      credentialId: credential.id, tenantId: tenant.id, tenantAccessEpoch: tenant.accessEpoch,
      authEpoch: credential.authEpoch, username: credential.username, maxAgeSeconds: -(24 * 60 * 60),
    });
    const credentialResponse = await renewRoute(renewRequest(expiredCredential.accessToken));
    assert.equal(credentialResponse.status, 200);

    // 3) El ADMIN de tenant_default consulta SU PROPIA auditoria (lo que ya
    // hace hoy en produccion, scoped a su propio tenantId).
    const adminSession = await issueAccessSession({
      kind: 'USER', id: admin.id, tenantId: tenant.id, tenantAccessEpoch: tenant.accessEpoch,
      role: admin.rol, authEpoch: admin.authEpoch, email: admin.email,
    });
    const auditoriaRequest = new NextRequest(
      'http://localhost/api/auditoria?accion=AUTH_RENEW_EXPIRED_GRACE&limite=100',
      { headers: { authorization: `Bearer ${adminSession.accessToken}` } },
    );
    const auditoriaResponse = await auditoriaRoute(auditoriaRequest);
    assert.equal(auditoriaResponse.status, 200);
    const auditoriaBody = await auditoriaResponse.json();
    const logs = auditoriaBody.data.logs as Array<Record<string, unknown>>;

    // La fuga esta cerrada: ninguna fila corresponde al SUPERADMIN.
    const leaked = logs.some((log) => log.entidadId === superadmin.id || log.usuarioId === superadmin.id);
    assert.equal(leaked, false, 'el ADMIN de tenant_default no debe ver la renovacion con gracia del SUPERADMIN');
    assert.ok(
      !JSON.stringify(logs).includes(superadmin.email),
      'el email del SUPERADMIN no debe aparecer en la auditoria que ve el ADMIN de otro tenant',
    );

    // Control positivo: la renovacion del DESKTOP_CREDENTIAL de su PROPIO
    // tenant si debe aparecer — la auditoria sigue funcionando con
    // normalidad para principales con tenant real.
    const credentialLog = logs.find((log) => log.entidadId === credential.id);
    assert.ok(credentialLog, 'la renovacion con gracia de la credencial del propio tenant debe seguir auditada');
    assert.equal(credentialLog!.usuarioTipo, 'DESKTOP_CREDENTIAL');
  } finally {
    await prisma.idempotencyRecord.deleteMany({ where: { principalId: { in: [superadmin.id, admin.id, credential.id] } } });
    await prisma.sessionRevocation.deleteMany({ where: { principalId: { in: [superadmin.id, admin.id, credential.id] } } });
    await prisma.authRateLimit.deleteMany({ where: { routeId: 'auth.renew' } });
    await prisma.auditLog.deleteMany({ where: { entidadId: { in: [superadmin.id, admin.id, credential.id] } } });
    await prisma.credencialDocente.delete({ where: { id: credential.id } });
    await prisma.usuario.delete({ where: { id: superadmin.id } });
    await prisma.usuario.delete({ where: { id: admin.id } });
  }
});

test('renovar con un token ya vencido queda auditado sin guardar el token', async () => {
  const suffix = `renew-audit-${Date.now()}-${process.pid}`;
  const tenant = await prisma.tenant.create({ data: { status: TenantStatus.ACTIVE, slug: `ra-${suffix}`, nombre: suffix } });
  const credential = await prisma.credencialDocente.create({
    data: { tenantId: tenant.id, username: `desk-audit-${suffix}`, passwordHash: 'not-used', activo: true },
  });
  try {
    const expired = await issueDesktopTokenWithAge({
      credentialId: credential.id, tenantId: tenant.id, tenantAccessEpoch: tenant.accessEpoch,
      authEpoch: credential.authEpoch, username: credential.username, maxAgeSeconds: -(60 * 60),
    });
    const response = await renewRoute(renewRequest(expired.accessToken));
    assert.equal(response.status, 200);

    const graceLog = await prisma.auditLog.findFirstOrThrow({
      where: { tenantId: tenant.id, accion: 'AUTH_RENEW_EXPIRED_GRACE', entidadId: credential.id },
    });
    assert.equal(graceLog.usuarioId, credential.id);
    const metadata = graceLog.metadata as Record<string, unknown>;
    assert.equal(metadata.sessionId, expired.sessionId);
    assert.equal(JSON.stringify(metadata).includes(expired.accessToken), false);

    // Una renovacion normal (token todavia vigente) NO genera este registro
    // especifico: solo se audita cuando de verdad se acepto algo vencido.
    const normalRenewSession = await issueAccessSession({
      kind: 'DESKTOP_CREDENTIAL', id: credential.id, tenantId: tenant.id, tenantAccessEpoch: tenant.accessEpoch,
      role: 'DESKTOP_CREDENTIAL', authEpoch: credential.authEpoch, username: credential.username,
    });
    await renewRoute(renewRequest(normalRenewSession.accessToken));
    assert.equal(
      await prisma.auditLog.count({ where: { tenantId: tenant.id, accion: 'AUTH_RENEW_EXPIRED_GRACE' } }),
      1,
      'solo la renovacion con token vencido genera el registro de gracia',
    );
  } finally {
    await prisma.idempotencyRecord.deleteMany({ where: { principalId: credential.id } });
    await prisma.sessionRevocation.deleteMany({ where: { principalId: credential.id } });
    await prisma.auditLog.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.credencialDocente.delete({ where: { id: credential.id } });
    await prisma.tenant.delete({ where: { id: tenant.id } });
  }
});

test('renovaciones concurrentes del mismo token: exactamente una gana, el resto recibe un 409 limpio (nunca una excepcion cruda)', async () => {
  // Revision de f0fb312, hallazgo 1: SessionRevocation.sessionId es @unique,
  // asi que dos POST /renew paralelos con el MISMO token (mismo sessionId
  // original, distintas Idempotency-Key, por lo que withIdempotency no las
  // deduplica) antes solo producian 1 exito y el resto una excepcion de
  // Prisma sin envolver. Ahora deben ser 1 exito + 409 RENEW_CONFLICT limpio.
  const suffix = `renew-race-${Date.now()}-${process.pid}`;
  const tenant = await prisma.tenant.create({ data: { status: TenantStatus.ACTIVE, slug: `rr-${suffix}`, nombre: suffix } });
  const credential = await prisma.credencialDocente.create({
    data: { tenantId: tenant.id, username: `desk-race-${suffix}`, passwordHash: 'not-used', activo: true },
  });
  try {
    const token = await issueDesktopTokenWithAge({
      credentialId: credential.id, tenantId: tenant.id, tenantAccessEpoch: tenant.accessEpoch,
      authEpoch: credential.authEpoch, username: credential.username, maxAgeSeconds: -(60 * 60),
    });
    const CONCURRENT = 5;
    const responses = await Promise.all(
      Array.from({ length: CONCURRENT }, () => renewRoute(renewRequest(token.accessToken))),
    );
    const statuses = responses.map((response) => response.status).sort((a, b) => a - b);
    assert.deepEqual(statuses, [200, 409, 409, 409, 409], 'exactamente una renovacion gana, el resto queda en 409 limpio');

    const bodies = await Promise.all(responses.map((response) => response.json()));
    const losers = bodies.filter((_, index) => responses[index].status === 409);
    for (const loser of losers) {
      assert.equal(loser.error.code, 'RENEW_CONFLICT');
    }
    const winnerBody = bodies[responses.findIndex((response) => response.status === 200)];
    assert.ok(winnerBody.data.session.accessToken);

    // El sessionId ORIGINAL (compartido por las 5 solicitudes) quedo
    // revocado exactamente una vez, no cinco (la transaccion perdedora
    // nunca llega a confirmar nada mas alla del 409 limpio).
    assert.equal(
      await prisma.sessionRevocation.count({ where: { sessionId: token.sessionId } }),
      1,
    );
  } finally {
    await prisma.idempotencyRecord.deleteMany({ where: { principalId: credential.id } });
    await prisma.sessionRevocation.deleteMany({ where: { principalId: credential.id } });
    await prisma.authRateLimit.deleteMany({ where: { routeId: 'auth.renew' } });
    await prisma.auditLog.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.credencialDocente.delete({ where: { id: credential.id } });
    await prisma.tenant.delete({ where: { id: tenant.id } });
  }
});

test('renew tiene rate limit por principal: pasado el tope responde 429 con Retry-After', async () => {
  // Revision de f0fb312, hallazgo 2: el punto 5 del alcance pide un rate
  // limit explicito para que no se pueda inflar SessionRevocation/AuditLog
  // renovando en loop. Encadena renovaciones reales (cada una emite un
  // sessionId nuevo) para probar que el limite es POR PRINCIPAL, no por
  // sessionId (que nunca se repite).
  const suffix = `renew-ratelimit-${Date.now()}-${process.pid}`;
  const tenant = await prisma.tenant.create({ data: { status: TenantStatus.ACTIVE, slug: `rl-${suffix}`, nombre: suffix } });
  const credential = await prisma.credencialDocente.create({
    data: { tenantId: tenant.id, username: `desk-rl-${suffix}`, passwordHash: 'not-used', activo: true },
  });
  try {
    let currentToken = (await issueAccessSession({
      kind: 'DESKTOP_CREDENTIAL', id: credential.id, tenantId: tenant.id, tenantAccessEpoch: tenant.accessEpoch,
      role: 'DESKTOP_CREDENTIAL', authEpoch: credential.authEpoch, username: credential.username,
    })).accessToken;

    const statuses: number[] = [];
    for (let i = 0; i < 24; i += 1) {
      const response = await renewRoute(renewRequest(currentToken));
      statuses.push(response.status);
      if (response.status === 200) {
        currentToken = (await response.json()).data.session.accessToken;
      } else {
        assert.equal(response.status, 429);
        assert.ok(response.headers.get('retry-after'));
        assert.equal((await response.json()).error.code, 'RATE_LIMITED');
        break;
      }
    }
    assert.ok(statuses.includes(429), 'debe haber bloqueado al menos una renovacion dentro de las 24 encadenadas');
    assert.ok(statuses.filter((status) => status === 200).length >= 15, 'el uso legitimo (bien por debajo del tope) no debe verse afectado');
  } finally {
    await prisma.idempotencyRecord.deleteMany({ where: { principalId: credential.id } });
    await prisma.sessionRevocation.deleteMany({ where: { principalId: credential.id } });
    await prisma.authRateLimit.deleteMany({ where: { routeId: 'auth.renew' } });
    await prisma.auditLog.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.credencialDocente.delete({ where: { id: credential.id } });
    await prisma.tenant.delete({ where: { id: tenant.id } });
  }
});

test('rate limit de renew es por IP+principal: un USER con varios dispositivos en redes distintas no comparte cupo', async () => {
  // Punto 3 del alcance: "verifica... que el limite por principal.id no
  // moleste a un usuario con varios dispositivos". La clave real de
  // enforceAuthRateLimit combina IP + principal.id (rate-limit.ts), no solo
  // principal.id: un admin/soporte con el celular en datos moviles y otro
  // dispositivo en otra red (el caso tipico) tiene cupos independientes.
  // Agota el cupo del "celular" (IP A) y confirma que el "navegador/otro
  // dispositivo" del MISMO usuario (IP B) sigue renovando con normalidad.
  const suffix = `renew-multidispositivo-${Date.now()}-${process.pid}`;
  const tenant = await prisma.tenant.create({ data: { status: TenantStatus.ACTIVE, slug: `md-${suffix}`, nombre: suffix } });
  const user = await prisma.usuario.create({
    data: {
      tenantId: tenant.id, email: `multi-${suffix}@example.test`, nombre: 'Admin multi-dispositivo', rut: `MD-${suffix}`,
      telefono: '000', rol: RolUsuario.ADMIN, activo: true, accountState: UserAccountState.ACTIVE, emailVerificado: true,
      authCredential: { create: { passwordHash: await hashPassword('Password1!') } },
    },
  });
  const ipA = '203.0.113.10';
  const ipB = '198.51.100.20';
  try {
    let currentTokenA = (await issueAccessSession({
      kind: 'USER', id: user.id, tenantId: tenant.id, tenantAccessEpoch: tenant.accessEpoch,
      role: user.rol, authEpoch: user.authEpoch, email: user.email,
    })).accessToken;

    let exhausted = false;
    for (let i = 0; i < 24; i += 1) {
      const response = await renewRoute(renewRequest(currentTokenA, ipA));
      if (response.status === 200) {
        currentTokenA = (await response.json()).data.session.accessToken;
      } else {
        assert.equal(response.status, 429, `IP A deberia agotar su propio cupo (intento ${i})`);
        exhausted = true;
        break;
      }
    }
    assert.ok(exhausted, 'la IP A debe terminar bloqueada por su propio cupo');

    // El mismo principal.id, desde OTRA IP, no esta bloqueado: su cupo es
    // independiente porque la clave de enforceAuthRateLimit combina IP+id.
    const tokenB = (await issueAccessSession({
      kind: 'USER', id: user.id, tenantId: tenant.id, tenantAccessEpoch: tenant.accessEpoch,
      role: user.rol, authEpoch: user.authEpoch, email: user.email,
    })).accessToken;
    const responseB = await renewRoute(renewRequest(tokenB, ipB));
    assert.equal(responseB.status, 200, 'otro dispositivo del mismo usuario en otra red no debe verse afectado');
  } finally {
    await prisma.idempotencyRecord.deleteMany({ where: { principalId: user.id } });
    await prisma.sessionRevocation.deleteMany({ where: { principalId: user.id } });
    await prisma.authRateLimit.deleteMany({ where: { routeId: 'auth.renew' } });
    await prisma.auditLog.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.usuario.delete({ where: { id: user.id } });
    await prisma.tenant.delete({ where: { id: tenant.id } });
  }
});


test('real renew route rotates S1 to S2 while a real worker/socket drops S1 without logging out the client', async () => {
  const probe = createServer();
  await new Promise<void>(resolve => probe.listen(0, '127.0.0.1', resolve));
  const port = (probe.address() as { port: number }).port;
  await new Promise<void>(resolve => probe.close(() => resolve()));
  const suffix = randomUUID();
  const tenant = await prisma.tenant.create({ data: { status: 'ACTIVE', slug: `renew-socket-${suffix}`, nombre: 'Renew race' } });
  const user = await prisma.usuario.create({ data: {
    tenantId: tenant.id, email: `${suffix}@example.test`, nombre: 'Renew', rut: suffix,
    telefono: '0', rol: RolUsuario.SOPORTE_TECNICO, accountState: 'ACTIVE', emailVerificado: true,
  } });
  const worker = spawn(process.execPath, ['src/index.js'], {
    cwd: path.resolve(testDir, '../../realtime-worker'),
    env: { ...process.env, WS_PORT: String(port), CF_INTERNAL_EVENT_KEYS: `test:${randomUUID()}` }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let diagnostics = '';
  worker.stderr.on('data', chunk => { diagnostics += chunk; });
  const sockets: Socket[] = [];
  const base = `http://127.0.0.1:${port}`;
  const connect = async (accessToken: string) => {
    const socket = io(base, { transports: ['websocket'], reconnection: false, auth: { token: accessToken } });
    sockets.push(socket);
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('socket connect timeout')), 5000);
      socket.once('connect', () => { clearTimeout(timer); resolve(); });
      socket.once('connect_error', error => { clearTimeout(timer); reject(error); });
    });
    return socket;
  };
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`worker startup timeout: ${diagnostics}`)), 5000);
      worker.stdout.on('data', chunk => { if (String(chunk).includes('listening')) { clearTimeout(timer); resolve(); } });
    });
    const s1 = await issueAccessSession({ kind: 'USER', id: user.id, tenantId: tenant.id,
      tenantAccessEpoch: tenant.accessEpoch, role: user.rol, authEpoch: user.authEpoch, email: user.email });
    const old = await connect(s1.accessToken);
    const revoked: string[] = [];
    old.on('session.revoked', (frame, ack) => { revoked.push(frame.reason); ack?.(); });
    const disconnected = new Promise<void>(resolve => old.once('disconnect', () => resolve()));
    const response = await renewRoute(renewRequest(s1.accessToken));
    assert.equal(response.status, 200);
    const s2 = (await response.json()).data.session;
    assert.notEqual(s1.sessionId, s2.sessionId);
    const fresh = await connect(s2.accessToken);
    await Promise.race([disconnected, new Promise((_, reject) => setTimeout(() => reject(new Error('S1 not dropped')), 5000))]);
    assert.deepEqual(revoked, [], 'the renewing client must not receive a logout instruction');
    assert.equal(fresh.connected, true);
    const ack: any = await new Promise(resolve => fresh.emit('scope.subscribe', { schemaVersion: 1, requestId: suffix, scopeType: 'tickets' }, resolve));
    assert.equal(ack.accepted, true, 'S2 socket must remain usable');
    const row = await prisma.sessionRevocation.findUniqueOrThrow({ where: { sessionId: s1.sessionId } });
    assert.equal(row.reason, 'RENEW');
    // A different key cannot replay the outcome or mint another session.
    const staleRenew = await renewRoute(renewRequest(s1.accessToken));
    assert.equal(staleRenew.status, 409);
    assert.equal((await staleRenew.json()).error.code, 'IDEMPOTENCY_REPLAY_UNAVAILABLE');
  } finally {
    for (const socket of sockets) socket.close();
    if (worker.exitCode === null) { const exited = once(worker, 'exit'); worker.kill('SIGTERM'); await exited; }
    await prisma.socketRevocationResult.deleteMany({ where: { controlId: { in: (await prisma.sessionRevocation.findMany({ where: { principalId: user.id }, select: { controlId: true } })).map(r => r.controlId) } } });
    await prisma.idempotencyRecord.deleteMany({ where: { principalId: user.id } });
    await prisma.sessionRevocation.deleteMany({ where: { principalId: user.id } });
    await prisma.authRateLimit.deleteMany({ where: { routeId: 'auth.renew' } });
    await prisma.auditLog.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.usuario.delete({ where: { id: user.id } });
    await prisma.tenant.delete({ where: { id: tenant.id } });
  }
});
