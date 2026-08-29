import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { config as loadEnv } from 'dotenv';

const testDir = path.dirname(fileURLToPath(import.meta.url));
loadEnv({ path: path.resolve(testDir, '../.env.local') });
loadEnv({ path: path.resolve(testDir, '../.env') });

import { RolUsuario, TenantStatus, UserAccountState } from '@prisma/client';
import { NextRequest } from 'next/server';
import { issueAccessSession } from '../src/lib/auth/session';
import { prisma } from '../src/lib/prisma';
import { GET as listAdmins, POST as inviteAdmin } from '../src/app/api/platform/institutions/[id]/admins/route';
import { POST as resendAdmin } from '../src/app/api/platform/institutions/[id]/admins/[userId]/resend/route';
import { PATCH as patchAdminState } from '../src/app/api/platform/institutions/[id]/admins/[userId]/state/route';

async function createSuperadmin(suffix: string) {
  const user = await prisma.usuario.create({
    data: {
      tenantId: null,
      email: `am-superadmin-${suffix}@example.test`,
      rol: RolUsuario.SUPERADMIN,
      nombre: 'Super',
      apellido: 'Admin',
      rut: `amsa-${suffix}`,
      telefono: '900000000',
      emailVerificado: true,
      accountState: UserAccountState.ACTIVE,
    },
  });
  const session = await issueAccessSession({
    kind: 'USER', id: user.id, tenantId: null, tenantAccessEpoch: null, role: user.rol, authEpoch: 0, email: user.email,
  });
  return { user, token: session.accessToken };
}

function req(url: string, method: string, token: string, body?: Record<string, unknown>, idempotencyKey = randomUUID()) {
  const isMutation = method !== 'GET';
  return new NextRequest(url, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      ...(isMutation ? { 'idempotency-key': idempotencyKey } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}

async function cleanupTenant(tenantId: string) {
  await prisma.authMailDelivery.deleteMany({ where: { recipient: { in: (await prisma.usuario.findMany({ where: { tenantId }, select: { email: true } })).map((u) => u.email) } } });
  await prisma.eventDelivery.deleteMany({ where: { tenantId } });
  await prisma.domainEvent.deleteMany({ where: { tenantId } });
  await prisma.principalRevocation.deleteMany({ where: { tenantId } });
  await prisma.platformAuditLog.deleteMany({ where: { tenantId } });
  await prisma.usuario.deleteMany({ where: { tenantId } });
  await prisma.tenantQuota.deleteMany({ where: { tenantId } });
  await prisma.tenant.delete({ where: { id: tenantId } });
}

test('admins.invite: global email conflict does not leak which institution already holds it', async () => {
  const suffix = `${Date.now()}-${process.pid}-conflict`;
  const tenantA = await prisma.tenant.create({ data: { status: TenantStatus.ACTIVE, slug: `am-a-${suffix}`, nombre: `A ${suffix}` } });
  const tenantB = await prisma.tenant.create({ data: { status: TenantStatus.ACTIVE, slug: `am-b-${suffix}`, nombre: `B ${suffix}` } });
  try {
    const { token } = await createSuperadmin(suffix);
    const email = `am-shared-${suffix}@example.test`;

    const first = await inviteAdmin(
      req(`http://localhost/api/platform/institutions/${tenantA.id}/admins`, 'POST', token, {
        expectedTenantVersion: 1, email, nombre: 'First', rut: `am-rut-a-${suffix}`, telefono: '900000001',
      }),
      { params: Promise.resolve({ id: tenantA.id }) },
    );
    assert.equal(first.status, 201);

    const second = await inviteAdmin(
      req(`http://localhost/api/platform/institutions/${tenantB.id}/admins`, 'POST', token, {
        expectedTenantVersion: 1, email, nombre: 'Second', rut: `am-rut-b-${suffix}`, telefono: '900000002',
      }),
      { params: Promise.resolve({ id: tenantB.id }) },
    );
    assert.equal(second.status, 409);
    const body = await second.json();
    assert.equal(body.error.code, 'GLOBAL_IDENTITY_CONFLICT');
    assert.doesNotMatch(JSON.stringify(body), new RegExp(tenantA.id));
    assert.doesNotMatch(JSON.stringify(body), new RegExp(tenantA.nombre));
  } finally {
    await cleanupTenant(tenantA.id);
    await cleanupTenant(tenantB.id);
  }
});

test('admins.resend: rotates the token without creating a second Usuario row or consuming a second quota slot', async () => {
  const suffix = `${Date.now()}-${process.pid}-resend`;
  const tenant = await prisma.tenant.create({ data: { status: TenantStatus.ACTIVE, slug: `am-resend-${suffix}`, nombre: `Resend ${suffix}` } });
  try {
    await prisma.tenantQuota.create({ data: { tenantId: tenant.id, maxAdmins: 1, maxSupportUsers: 1, maxEquipment: 1, maxSpaces: 1 } });
    const { token } = await createSuperadmin(suffix);
    const invite = await inviteAdmin(
      req(`http://localhost/api/platform/institutions/${tenant.id}/admins`, 'POST', token, {
        expectedTenantVersion: 1, email: `am-invited-${suffix}@example.test`, nombre: 'Invited', rut: `am-rut-${suffix}`, telefono: '900000003',
      }),
      { params: Promise.resolve({ id: tenant.id }) },
    );
    assert.equal(invite.status, 201);
    const userId = (await invite.json()).data.id as string;
    const credentialBefore = await prisma.authCredential.findUniqueOrThrow({ where: { userId } });

    const resend = await resendAdmin(
      req(`http://localhost/api/platform/institutions/${tenant.id}/admins/${userId}/resend`, 'POST', token),
      { params: Promise.resolve({ id: tenant.id, userId }) },
    );
    assert.equal(resend.status, 200);

    const credentialAfter = await prisma.authCredential.findUniqueOrThrow({ where: { userId } });
    assert.notEqual(credentialAfter.activationTokenHash, credentialBefore.activationTokenHash);

    const userCount = await prisma.usuario.count({ where: { tenantId: tenant.id } });
    assert.equal(userCount, 1, 'resend must not create a second Usuario row');

    const deliveryCount = await prisma.authMailDelivery.count({ where: { recipient: `am-invited-${suffix}@example.test` } });
    assert.equal(deliveryCount, 2, 'invite + resend each materialize one AuthMailDelivery row');
  } finally {
    await cleanupTenant(tenant.id);
  }
});

test('admins.state: reactivate branches on emailVerificado, and blocks when quota is full', async () => {
  const suffix = `${Date.now()}-${process.pid}-state`;
  const tenant = await prisma.tenant.create({ data: { status: TenantStatus.ACTIVE, slug: `am-state-${suffix}`, nombre: `State ${suffix}` } });
  try {
    await prisma.tenantQuota.create({ data: { tenantId: tenant.id, maxAdmins: 2, maxSupportUsers: 1, maxEquipment: 1, maxSpaces: 1 } });
    const { token } = await createSuperadmin(suffix);

    const verified = await prisma.usuario.create({
      data: {
        tenantId: tenant.id, email: `am-verified-${suffix}@example.test`, rol: RolUsuario.ADMIN, nombre: 'Verified',
        rut: `am-v-${suffix}`, telefono: '900000004', emailVerificado: true, accountState: UserAccountState.DISABLED,
        authCredential: { create: { passwordHash: 'x' } },
      },
    });
    const unverified = await prisma.usuario.create({
      data: {
        tenantId: tenant.id, email: `am-unverified-${suffix}@example.test`, rol: RolUsuario.ADMIN, nombre: 'Unverified',
        rut: `am-u-${suffix}`, telefono: '900000005', emailVerificado: false, accountState: UserAccountState.DISABLED,
        authCredential: { create: { activationTokenHash: 'stale', activationExpiresAt: new Date(Date.now() - 1000) } },
      },
    });

    const reactivateVerified = await patchAdminState(
      req(`http://localhost/api/platform/institutions/${tenant.id}/admins/${verified.id}/state`, 'PATCH', token, {
        expectedUserVersion: verified.version, state: 'ACTIVE',
      }),
      { params: Promise.resolve({ id: tenant.id, userId: verified.id }) },
    );
    assert.equal(reactivateVerified.status, 200);
    assert.equal((await reactivateVerified.json()).data.accountState, 'ACTIVE');

    const reactivateUnverified = await patchAdminState(
      req(`http://localhost/api/platform/institutions/${tenant.id}/admins/${unverified.id}/state`, 'PATCH', token, {
        expectedUserVersion: unverified.version, state: 'ACTIVE',
      }),
      { params: Promise.resolve({ id: tenant.id, userId: unverified.id }) },
    );
    assert.equal(reactivateUnverified.status, 200);
    assert.equal((await reactivateUnverified.json()).data.accountState, 'INVITED');

    // Quota is now full (2 ADMINS used): a third DISABLED admin cannot reactivate.
    const overflow = await prisma.usuario.create({
      data: {
        tenantId: tenant.id, email: `am-overflow-${suffix}@example.test`, rol: RolUsuario.ADMIN, nombre: 'Overflow',
        rut: `am-o-${suffix}`, telefono: '900000006', emailVerificado: true, accountState: UserAccountState.DISABLED,
        authCredential: { create: { passwordHash: 'x' } },
      },
    });
    const blocked = await patchAdminState(
      req(`http://localhost/api/platform/institutions/${tenant.id}/admins/${overflow.id}/state`, 'PATCH', token, {
        expectedUserVersion: overflow.version, state: 'ACTIVE',
      }),
      { params: Promise.resolve({ id: tenant.id, userId: overflow.id }) },
    );
    assert.equal(blocked.status, 409);
    const blockedBody = await blocked.json();
    assert.equal(blockedBody.error.code, 'TENANT_QUOTA_EXCEEDED');
    assert.equal(blockedBody.error.details.dimension, 'ADMINS');
  } finally {
    await cleanupTenant(tenant.id);
  }
});
