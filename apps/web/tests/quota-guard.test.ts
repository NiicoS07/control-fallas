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
import { POST as createEquipment } from '../src/app/api/equipos_api/route';
import { POST as createUser } from '../src/app/api/usuarios/route';
import { PATCH as updateUser } from '../src/app/api/usuarios/[id]/route';
import { GET as getQuotas, PUT as putQuotas } from '../src/app/api/platform/institutions/[id]/quotas/route';

async function createSuperadmin(suffix: string) {
  const user = await prisma.usuario.create({
    data: {
      tenantId: null,
      email: `quota-superadmin-${suffix}@example.test`,
      rol: RolUsuario.SUPERADMIN,
      nombre: 'Super',
      apellido: 'Admin',
      rut: `qsa-${suffix}`,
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

async function createTenantAdmin(tenantId: string, suffix: string) {
  const user = await prisma.usuario.create({
    data: {
      tenantId,
      email: `quota-admin-${suffix}@example.test`,
      rol: RolUsuario.ADMIN,
      nombre: 'Tenant',
      apellido: 'Admin',
      rut: `qa-${suffix}`,
      telefono: '900000001',
      activo: true,
      accountState: UserAccountState.ACTIVE,
      emailVerificado: true,
      authCredential: { create: { passwordHash: 'integration-not-used' } },
    },
  });
  const session = await issueAccessSession({
    kind: 'USER', id: user.id, tenantId, tenantAccessEpoch: 0, role: user.rol, authEpoch: 0, email: user.email,
  });
  return { user, token: session.accessToken };
}

function equipmentRequest(token: string, body: Record<string, unknown>, idempotencyKey = randomUUID()) {
  return new NextRequest('http://localhost/api/equipos_api', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'idempotency-key': idempotencyKey },
    body: JSON.stringify(body),
  });
}

function userRequest(url: string, method: string, token: string, body: Record<string, unknown>, idempotencyKey = randomUUID()) {
  return new NextRequest(url, {
    method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'idempotency-key': idempotencyKey },
    body: JSON.stringify(body),
  });
}

function quotasRequest(tenantId: string, token: string, method: 'GET' | 'PUT', body?: Record<string, unknown>, idempotencyKey = randomUUID()) {
  return new NextRequest(`http://localhost/api/platform/institutions/${tenantId}/quotas`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      ...(body ? { 'content-type': 'application/json', 'idempotency-key': idempotencyKey } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}

test('equipment.create: last-slot race under maxEquipment=1 lets exactly one concurrent create through', async () => {
  const suffix = `${Date.now()}-${process.pid}-race`;
  const tenant = await prisma.tenant.create({ data: { status: TenantStatus.ACTIVE, slug: `quota-race-${suffix}`, nombre: `Quota race ${suffix}` } });
  try {
    await prisma.tenantQuota.create({ data: { tenantId: tenant.id, maxAdmins: 5, maxSupportUsers: 5, maxEquipment: 1, maxSpaces: 5 } });
    const { token } = await createTenantAdmin(tenant.id, suffix);
    const type = await prisma.tipoEquipo.create({ data: { tenantId: tenant.id, nombre: `Race type ${suffix}` } });

    const [first, second] = await Promise.all([
      createEquipment(equipmentRequest(token, { tipoId: type.id })),
      createEquipment(equipmentRequest(token, { tipoId: type.id })),
    ]);
    const statuses = [first.status, second.status].sort();
    assert.deepEqual(statuses, [201, 409], 'exactly one concurrent create must win the last quota slot');

    const rejected = first.status === 409 ? first : second;
    const rejectedBody = await rejected.json();
    assert.equal(rejectedBody.error.code, 'TENANT_QUOTA_EXCEEDED');
    assert.equal(rejectedBody.error.details.dimension, 'EQUIPMENT');

    const equipmentCount = await prisma.equipo.count({ where: { tenantId: tenant.id } });
    assert.equal(equipmentCount, 1, 'only the winning create must have persisted a row');
  } finally {
    await prisma.eventDelivery.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.domainEvent.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.auditLog.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.historialEquipo.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.equipo.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.tipoEquipo.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.usuario.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.tenantQuota.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.tenant.delete({ where: { id: tenant.id } });
  }
});

test('user.update role change validates the destination quota dimension before writing', async () => {
  const suffix = `${Date.now()}-${process.pid}-role`;
  const tenant = await prisma.tenant.create({ data: { status: TenantStatus.ACTIVE, slug: `quota-role-${suffix}`, nombre: `Quota role ${suffix}` } });
  try {
    await prisma.tenantQuota.create({ data: { tenantId: tenant.id, maxAdmins: 1, maxSupportUsers: 5, maxEquipment: 5, maxSpaces: 5 } });
    const { token, user: admin } = await createTenantAdmin(tenant.id, suffix);
    const support = await prisma.usuario.create({
      data: {
        tenantId: tenant.id, email: `quota-support-${suffix}@example.test`, nombre: 'Support', rut: `qs-${suffix}`,
        telefono: '900000002', rol: RolUsuario.SOPORTE_TECNICO, activo: true, accountState: UserAccountState.ACTIVE,
        emailVerificado: true, authCredential: { create: { passwordHash: 'integration-not-used' } },
      },
    });

    // maxAdmins=1 is already fully consumed by the tenant admin fixture, so promoting support to ADMIN must be blocked.
    const blocked = await updateUser(
      userRequest(`http://localhost/api/usuarios/${support.id}`, 'PATCH', token, { rol: RolUsuario.ADMIN }),
      { params: { id: support.id } },
    );
    assert.equal(blocked.status, 409);
    const blockedBody = await blocked.json();
    assert.equal(blockedBody.error.code, 'TENANT_QUOTA_EXCEEDED');
    assert.equal(blockedBody.error.details.dimension, 'ADMINS');
    assert.equal((await prisma.usuario.findUniqueOrThrow({ where: { id: support.id } })).rol, RolUsuario.SOPORTE_TECNICO);

    // Raising the limit unblocks the same transition.
    await prisma.tenantQuota.update({ where: { tenantId: tenant.id }, data: { maxAdmins: 2 } });
    const allowed = await updateUser(
      userRequest(`http://localhost/api/usuarios/${support.id}`, 'PATCH', token, { rol: RolUsuario.ADMIN }),
      { params: { id: support.id } },
    );
    assert.equal(allowed.status, 200);
    assert.equal((await prisma.usuario.findUniqueOrThrow({ where: { id: support.id } })).rol, RolUsuario.ADMIN);
    void admin;
  } finally {
    await prisma.eventDelivery.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.domainEvent.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.principalRevocation.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.auditLog.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.usuario.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.tenantQuota.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.tenant.delete({ where: { id: tenant.id } });
  }
});

async function cleanupSuperadmin(suffix: string) {
  await prisma.usuario.deleteMany({ where: { email: `quota-superadmin-${suffix}@example.test` } });
}

test('platform quotas: PUT creates v1, allows going OVER_QUOTA with reason, and enforces the version CAS', async () => {
  const suffix = `${Date.now()}-${process.pid}-put`;
  const tenant = await prisma.tenant.create({ data: { status: TenantStatus.ACTIVE, slug: `quota-put-${suffix}`, nombre: `Quota put ${suffix}` } });
  try {
    const { token } = await createSuperadmin(suffix);

    // No quota configured yet -> GET reports null limits/alerts and a canonical usage snapshot.
    const initialGet = await getQuotas(quotasRequest(tenant.id, token, 'GET'), { params: Promise.resolve({ id: tenant.id }) });
    assert.equal(initialGet.status, 200);
    const initialBody = await initialGet.json();
    assert.equal(initialBody.data.version, null);
    assert.equal(initialBody.data.limits, null);

    // null expectedQuotaVersion creates v1.
    const created = await putQuotas(
      quotasRequest(tenant.id, token, 'PUT', {
        expectedQuotaVersion: null,
        limits: { maxAdmins: 2, maxSupportUsers: 2, maxEquipment: 1, maxSpaces: 3 },
        reason: 'Initial provisioning',
      }),
      { params: Promise.resolve({ id: tenant.id }) },
    );
    assert.equal(created.status, 200);
    const createdBody = await created.json();
    assert.equal(createdBody.data.version, 1);

    // Push usage past the equipment limit, then lower it below usage with a mandatory reason -> OVER_QUOTA, not blocked.
    const type = await prisma.tipoEquipo.create({ data: { tenantId: tenant.id, nombre: `Put type ${suffix}` } });
    await prisma.equipo.createMany({ data: [{ tenantId: tenant.id, tipoId: type.id }, { tenantId: tenant.id, tipoId: type.id }] });
    const overQuota = await putQuotas(
      quotasRequest(tenant.id, token, 'PUT', {
        expectedQuotaVersion: 1,
        limits: { maxAdmins: 2, maxSupportUsers: 2, maxEquipment: 1, maxSpaces: 3 },
        reason: 'Deliberately reducing equipment capacity',
      }),
      { params: Promise.resolve({ id: tenant.id }) },
    );
    assert.equal(overQuota.status, 200, 'limit < usage must be allowed for a PUT with a reason, never blocked like the guard');
    const overQuotaBody = await overQuota.json();
    assert.equal(overQuotaBody.data.version, 2);
    assert.equal(overQuotaBody.data.limits.maxEquipment, 1);
    assert.equal(overQuotaBody.data.usage.equipment, 2);
    assert.equal(overQuotaBody.data.alerts.equipment, 'OVER_QUOTA');

    const auditRow = await prisma.platformAuditLog.findFirst({
      where: { tenantId: tenant.id, action: 'platform.quota.update' },
      orderBy: { createdAt: 'desc' },
    });
    assert.ok(auditRow, 'quota changes must be audited');
    assert.equal(auditRow!.reason, 'Deliberately reducing equipment capacity');

    // Stale expectedQuotaVersion -> CAS conflict, no write.
    const stale = await putQuotas(
      quotasRequest(tenant.id, token, 'PUT', {
        expectedQuotaVersion: 1,
        limits: { maxAdmins: 2, maxSupportUsers: 2, maxEquipment: 5, maxSpaces: 3 },
        reason: 'Stale retry',
      }),
      { params: Promise.resolve({ id: tenant.id }) },
    );
    assert.equal(stale.status, 409);
    const staleBody = await stale.json();
    assert.equal(staleBody.error.code, 'QUOTA_VERSION_CONFLICT');
    assert.equal((await prisma.tenantQuota.findUniqueOrThrow({ where: { tenantId: tenant.id } })).version, 2);

    // Missing reason is rejected before entering the transaction.
    const missingReason = await putQuotas(
      quotasRequest(tenant.id, token, 'PUT', {
        expectedQuotaVersion: 2,
        limits: { maxAdmins: 2, maxSupportUsers: 2, maxEquipment: 5, maxSpaces: 3 },
        reason: '',
      }),
      { params: Promise.resolve({ id: tenant.id }) },
    );
    assert.equal(missingReason.status, 400);
  } finally {
    await prisma.historialEquipo.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.equipo.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.tipoEquipo.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.platformAuditLog.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.tenantQuota.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.tenant.delete({ where: { id: tenant.id } });
    await cleanupSuperadmin(suffix);
  }
});
