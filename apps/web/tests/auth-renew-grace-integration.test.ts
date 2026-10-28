import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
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
import { DESKTOP_RENEW_GRACE_SECONDS, issueAccessSession } from '../src/lib/auth/session';
import { hashPassword } from '../src/lib/auth/password';
import { prisma } from '../src/lib/prisma';
import { POST as renewRoute } from '../src/app/api/auth/renew/route';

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

const renewRequest = (accessToken: string) => new NextRequest('http://localhost/api/auth/renew', {
  method: 'POST',
  headers: { authorization: `Bearer ${accessToken}`, 'content-type': 'application/json', 'idempotency-key': randomUUID() },
  body: '{}',
});

test('DESKTOP_RENEW_GRACE_SECONDS es una constante de 30 dias (ventana facil de cambiar, con valor fijado)', () => {
  assert.equal(DESKTOP_RENEW_GRACE_SECONDS, 30 * 24 * 60 * 60);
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
    const withinGraceResponse = await renewRoute(renewRequest(withinGrace.accessToken));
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

    // 4) Sesion revocada: el renew valido (1) dejo una SessionRevocation para
    // el sessionId original (reason RENEW); reintentar con el MISMO token
    // vencido original debe rechazarse por revocacion, no solo por expirar.
    const revokedAgain = await renewRoute(renewRequest(withinGrace.accessToken));
    assert.equal(revokedAgain.status, 401);
    assert.equal((await revokedAgain.json()).error.code, 'AUTH_REVOKED');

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

    // 8) El principal USER (admin/soporte) vencido sigue rechazado aun
    // dentro de los mismos 30 dias: la gracia es exclusiva de la sala. El
    // chequeo de expiracion corta antes de tocar tenant/epoch, asi que el
    // tenantAccessEpoch del token no importa aqui.
    const freshUser = await prisma.usuario.findUniqueOrThrow({ where: { id: user.id } });
    const expiredUserToken = await issueUserTokenWithAge({
      userId: user.id, tenantId: tenant.id, tenantAccessEpoch: 0,
      authEpoch: freshUser.authEpoch, role: freshUser.rol, email: freshUser.email, maxAgeSeconds: oneDayAgo,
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
