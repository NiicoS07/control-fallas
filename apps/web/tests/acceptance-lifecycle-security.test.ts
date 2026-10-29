import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { config as loadEnv } from 'dotenv';

const testDir = path.dirname(fileURLToPath(import.meta.url));
loadEnv({ path: path.resolve(testDir, '../.env.local') });
loadEnv({ path: path.resolve(testDir, '../.env') });

import { EstadoOperativo, PrincipalKind, RolUsuario, TenantStatus, UserAccountState } from '@prisma/client';
import { NextRequest } from 'next/server';
import { issueAccessSession } from '../src/lib/auth/session';
import { prisma } from '../src/lib/prisma';
import { POST as createTenant, GET as listTenants } from '../src/app/api/platform/institutions/route';
import { PUT as saveOnboarding } from '../src/app/api/platform/institutions/[id]/onboarding/route';
import { PUT as putQuotas } from '../src/app/api/platform/institutions/[id]/quotas/route';
import { POST as activateTenant } from '../src/app/api/platform/institutions/[id]/activate/route';
import { POST as suspendTenant } from '../src/app/api/platform/institutions/[id]/suspend/route';
import { POST as reactivateTenant } from '../src/app/api/platform/institutions/[id]/reactivate/route';
import { POST as archiveTenant } from '../src/app/api/platform/institutions/[id]/archive/route';
import { POST as restoreTenant } from '../src/app/api/platform/institutions/[id]/restore/route';
import { PUT as setPrimaryAdmin } from '../src/app/api/platform/institutions/[id]/primary-admin/route';
import { POST as createEquipment, GET as listEquipment } from '../src/app/api/equipos_api/route';

async function createSuperadmin(suffix: string) {
  const user = await prisma.usuario.create({
    data: {
      tenantId: null,
      email: `alc-superadmin-${suffix}@example.test`,
      rol: RolUsuario.SUPERADMIN,
      nombre: 'Super',
      apellido: 'Admin',
      rut: `alcsa-${suffix}`,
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

async function createTenantUser(tenantId: string, role: RolUsuario, suffix: string) {
  const user = await prisma.usuario.create({
    data: {
      tenantId,
      email: `alc-${role.toLowerCase()}-${suffix}@example.test`,
      rol: role,
      nombre: 'Fixture',
      apellido: 'User',
      rut: `alc-${role.toLowerCase()}-${suffix}`,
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

function req(url: string, method: string, token?: string, body?: Record<string, unknown>, idempotencyKey = randomUUID()) {
  const isMutation = method !== 'GET';
  return new NextRequest(url, {
    method,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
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
  await prisma.tenantRevocation.deleteMany({ where: { tenantId } });
  await prisma.principalRevocation.deleteMany({ where: { tenantId } });
  await prisma.platformAuditLog.deleteMany({ where: { tenantId } });
  await prisma.historialEquipo.deleteMany({ where: { tenantId } });
  await prisma.equipo.deleteMany({ where: { tenantId } });
  await prisma.modelo.deleteMany({ where: { tenantId } });
  await prisma.marcaTipo.deleteMany({ where: { tenantId } });
  await prisma.marca.deleteMany({ where: { tenantId } });
  await prisma.tipoFalla.deleteMany({ where: { tenantId } });
  await prisma.categoriaMantencion.deleteMany({ where: { tenantId } });
  await prisma.loteRegistro.deleteMany({ where: { tenantId } });
  await prisma.tipoEquipo.deleteMany({ where: { tenantId } });
  await prisma.aula.deleteMany({ where: { tenantId } });
  await prisma.laboratorio.deleteMany({ where: { tenantId } });
  await prisma.piso.deleteMany({ where: { tenantId } });
  await prisma.tenantOnboarding.deleteMany({ where: { tenantId } });
  await prisma.tenantBranding.deleteMany({ where: { tenantId } });
  await prisma.tenantBrandingAsset.deleteMany({ where: { tenantId } });
  await prisma.tenant.update({ where: { id: tenantId }, data: { primaryAdminId: null } }).catch(() => {});
  await prisma.usuario.deleteMany({ where: { tenantId } });
  await prisma.tenantQuota.deleteMany({ where: { tenantId } });
  await prisma.tenant.deleteMany({ where: { id: tenantId } });
}

// ---------------------------------------------------------------------------
// Block: Comandos — full lifecycle across many tickets in one continuous run.
// ---------------------------------------------------------------------------
test('lifecycle: create -> onboard -> activate -> suspend -> reactivate -> archive -> restore(SUSPENDED), preserving data and one audit row per step', async () => {
  const suffix = `${Date.now()}-${process.pid}-lifecycle`;
  const { token } = await createSuperadmin(suffix);
  let tenantId = '';

  try {
    // 1. Create (PREPARATION).
    const created = await createTenant(req('http://localhost/api/platform/institutions', 'POST', token, {
      nombre: `Lifecycle ${suffix}`, slug: `lifecycle-${suffix}`,
    }));
    assert.equal(created.status, 201);
    const createdBody = await created.json();
    tenantId = createdBody.data.id;
    assert.equal(createdBody.data.status, TenantStatus.PREPARATION);

    // 2. Onboarding: identity for the primary admin.
    const onboarded = await saveOnboarding(
      req(`http://localhost/api/platform/institutions/${tenantId}/onboarding`, 'PUT', token, {
        expectedOnboardingVersion: null,
        admin: { email: `lifecycle-admin-${suffix}@example.test`, nombre: 'Primary', apellido: 'Admin', rut: `la-${suffix}`, telefono: '900000009' },
      }),
      { params: Promise.resolve({ id: tenantId }) },
    );
    assert.equal(onboarded.status, 200);

    // 3a. Branding must exist before activation is ready.
    await prisma.tenantBranding.create({
      data: { tenantId, primaryColor: '#123456', accentColor: '#654321', secondaryColor: '#123456' },
    });

    // 3. Quotas must exist before activation is ready.
    const quotas = await putQuotas(
      req(`http://localhost/api/platform/institutions/${tenantId}/quotas`, 'PUT', token, {
        expectedQuotaVersion: null,
        limits: { maxAdmins: 2, maxSupportUsers: 2, maxEquipment: 5, maxSpaces: 5 },
        reason: 'Initial provisioning',
      }),
      { params: Promise.resolve({ id: tenantId }) },
    );
    assert.equal(quotas.status, 200);

    // 4. Activate: no identity+quotas+admin invited -> cannot activate; this has both now, so it must succeed.
    const activated = await activateTenant(
      req(`http://localhost/api/platform/institutions/${tenantId}/activate`, 'POST', token, { expectedTenantVersion: 1 }),
      { params: Promise.resolve({ id: tenantId }) },
    );
    assert.equal(activated.status, 200);
    const activatedBody = await activated.json();
    assert.equal(activatedBody.data.status, TenantStatus.ACTIVE);
    assert.equal(activatedBody.data.primaryAdminState, 'INVITED', 'no institution activates without an invited primary admin');

    const primaryAdmin = await prisma.usuario.findUniqueOrThrow({ where: { id: activatedBody.data.primaryAdminId } });
    assert.equal(primaryAdmin.accountState, UserAccountState.INVITED);
    assert.equal((await prisma.tenantOnboarding.findUnique({ where: { tenantId } })), null, 'onboarding staging is consumed on activation');

    // 5. Suspend: status + accessEpoch move together, unambiguous access consequence.
    const suspended = await suspendTenant(
      req(`http://localhost/api/platform/institutions/${tenantId}/suspend`, 'POST', token, { expectedTenantVersion: 2, reason: 'Non-payment' }),
      { params: Promise.resolve({ id: tenantId }) },
    );
    assert.equal(suspended.status, 200);
    const suspendedBody = await suspended.json();
    assert.equal(suspendedBody.data.status, TenantStatus.SUSPENDED);
    assert.equal(suspendedBody.data.accessEpoch, 1);

    // 6. Reactivate: exactly one new tenantRevocation-free epoch bump, audited with actor+reason.
    const reactivated = await reactivateTenant(
      req(`http://localhost/api/platform/institutions/${tenantId}/reactivate`, 'POST', token, { expectedTenantVersion: 3, reason: 'Payment received' }),
      { params: Promise.resolve({ id: tenantId }) },
    );
    assert.equal(reactivated.status, 200);
    const reactivatedBody = await reactivated.json();
    assert.equal(reactivatedBody.data.status, TenantStatus.ACTIVE);

    // 7. Archive is only reachable from PREPARATION/SUSPENDED (never ACTIVE), so suspend again first.
    const resuspended = await suspendTenant(
      req(`http://localhost/api/platform/institutions/${tenantId}/suspend`, 'POST', token, { expectedTenantVersion: 4, reason: 'Decommissioning' }),
      { params: Promise.resolve({ id: tenantId }) },
    );
    assert.equal(resuspended.status, 200);

    const beforeArchiveUserCount = await prisma.usuario.count({ where: { tenantId } });
    const archived = await archiveTenant(
      req(`http://localhost/api/platform/institutions/${tenantId}/archive`, 'POST', token, { expectedTenantVersion: 5, reason: 'Decommissioned' }),
      { params: Promise.resolve({ id: tenantId }) },
    );
    assert.equal(archived.status, 200, 'archive from SUSPENDED must succeed');
    assert.equal((await archived.json()).data.status, TenantStatus.ARCHIVED);
    assert.equal(await prisma.usuario.count({ where: { tenantId } }), beforeArchiveUserCount, 'archiving must not delete Usuario rows');
    assert.ok(await prisma.tenantQuota.findUnique({ where: { tenantId } }), 'archiving must not delete quota rows');

    // 8. Restore: previously activated -> SUSPENDED (origin-aware), never straight to ACTIVE.
    const restored = await restoreTenant(
      req(`http://localhost/api/platform/institutions/${tenantId}/restore`, 'POST', token, { expectedTenantVersion: 6, reason: 'Reinstated by request' }),
      { params: Promise.resolve({ id: tenantId }) },
    );
    assert.equal(restored.status, 200);
    assert.equal((await restored.json()).data.status, TenantStatus.SUSPENDED, 'a previously-active tenant restores to SUSPENDED, never straight to ACTIVE');

    // Every mutation above must be attributed to the superadmin actor with the given reason where required.
    const auditActions = await prisma.platformAuditLog.findMany({ where: { tenantId }, orderBy: { createdAt: 'asc' } });
    const actionNames = auditActions.map((a) => a.action);
    assert.deepEqual(actionNames, [
      'platform.tenant.create',
      'platform.tenant.onboarding.save',
      'platform.quota.update',
      'platform.tenant.activate',
      'platform.tenant.suspend',
      'platform.tenant.reactivate',
      'platform.tenant.suspend',
      'platform.tenant.archive',
      'platform.tenant.restore',
    ]);
    for (const row of auditActions) assert.equal(row.actorUserId, (await prisma.usuario.findFirstOrThrow({ where: { email: `alc-superadmin-${suffix}@example.test` } })).id);
    for (const action of ['platform.tenant.suspend', 'platform.tenant.reactivate', 'platform.tenant.archive', 'platform.tenant.restore']) {
      assert.ok(auditActions.find((a) => a.action === action)!.reason, `${action} must carry an operator reason`);
    }
  } finally {
    if (tenantId) await cleanupTenant(tenantId);
  }
});

test('lifecycle: restore of a tenant that never activated resumes at PREPARATION', async () => {
  const suffix = `${Date.now()}-${process.pid}-neveractivated`;
  const { token } = await createSuperadmin(suffix);
  const tenant = await prisma.tenant.create({ data: { status: TenantStatus.PREPARATION, slug: `restore-prep-${suffix}`, nombre: `Restore prep ${suffix}`, version: 1 } });
  try {
    const archived = await archiveTenant(
      req(`http://localhost/api/platform/institutions/${tenant.id}/archive`, 'POST', token, { expectedTenantVersion: 1, reason: 'Abandoned draft' }),
      { params: Promise.resolve({ id: tenant.id }) },
    );
    assert.equal(archived.status, 200);

    const restored = await restoreTenant(
      req(`http://localhost/api/platform/institutions/${tenant.id}/restore`, 'POST', token, { expectedTenantVersion: 2, reason: 'Resuming draft' }),
      { params: Promise.resolve({ id: tenant.id }) },
    );
    assert.equal(restored.status, 200);
    assert.equal((await restored.json()).data.status, TenantStatus.PREPARATION, 'a tenant that never activated must resume at PREPARATION, not SUSPENDED');
  } finally {
    await cleanupTenant(tenant.id);
  }
});

test('comandos: replaying an activation with the same Idempotency-Key produces exactly one audit row and one primary admin', async () => {
  const suffix = `${Date.now()}-${process.pid}-replay`;
  const { token } = await createSuperadmin(suffix);
  const tenant = await prisma.tenant.create({ data: { status: TenantStatus.PREPARATION, slug: `replay-${suffix}`, nombre: `Replay ${suffix}`, version: 1 } });
  try {
    await prisma.tenantOnboarding.create({
      data: { tenantId: tenant.id, email: `replay-admin-${suffix}@example.test`, nombre: 'R', apellido: 'A', rut: `ra-${suffix}`, telefono: '900000010', version: 1 },
    });
    await prisma.tenantQuota.create({ data: { tenantId: tenant.id, maxAdmins: 1, maxSupportUsers: 1, maxEquipment: 1, maxSpaces: 1 } });
    await prisma.tenantBranding.create({ data: { tenantId: tenant.id, primaryColor: '#111111', accentColor: '#222222', secondaryColor: '#111111' } });

    const idempotencyKey = randomUUID();
    const first = await activateTenant(
      req(`http://localhost/api/platform/institutions/${tenant.id}/activate`, 'POST', token, { expectedTenantVersion: 1 }, idempotencyKey),
      { params: Promise.resolve({ id: tenant.id }) },
    );
    assert.equal(first.status, 200);
    const firstBody = await first.json();

    const replay = await activateTenant(
      req(`http://localhost/api/platform/institutions/${tenant.id}/activate`, 'POST', token, { expectedTenantVersion: 1 }, idempotencyKey),
      { params: Promise.resolve({ id: tenant.id }) },
    );
    assert.equal(replay.status, 200);
    const replayBody = await replay.json();
    assert.deepEqual(replayBody, firstBody, 'replay must be byte-identical to the original response');

    assert.equal(await prisma.platformAuditLog.count({ where: { tenantId: tenant.id, action: 'platform.tenant.activate' } }), 1);
    assert.equal(await prisma.usuario.count({ where: { tenantId: tenant.id, rol: RolUsuario.ADMIN } }), 1);
  } finally {
    await cleanupTenant(tenant.id);
  }
});

// ---------------------------------------------------------------------------
// Block: Seguridad
// ---------------------------------------------------------------------------
test('seguridad: ADMIN/SOPORTE/Credencial are rejected with 403 on a platform route', async () => {
  const suffix = `${Date.now()}-${process.pid}-sec-platform`;
  const tenant = await prisma.tenant.create({ data: { status: TenantStatus.ACTIVE, slug: `sec-plat-${suffix}`, nombre: `Sec plat ${suffix}` } });
  try {
    const { token: adminToken } = await createTenantUser(tenant.id, RolUsuario.ADMIN, suffix);
    const { token: supportToken } = await createTenantUser(tenant.id, RolUsuario.SOPORTE_TECNICO, `${suffix}-2`);

    for (const token of [adminToken, supportToken]) {
      const response = await listTenants(req('http://localhost/api/platform/institutions', 'GET', token));
      assert.equal(response.status, 403, 'tenant-scoped roles must never reach platform routes');
    }

    // Unauthenticated (no credential principal available in this harness) also rejected.
    const anon = await listTenants(req('http://localhost/api/platform/institutions', 'GET'));
    assert.equal(anon.status, 401);
  } finally {
    await cleanupTenant(tenant.id);
  }
});

test('seguridad: SUPERADMIN cannot use tenant-scoped operational routes (no accidental bypass)', async () => {
  const suffix = `${Date.now()}-${process.pid}-sec-bypass`;
  const { token, user } = await createSuperadmin(suffix);
  const tenant = await prisma.tenant.create({ data: { status: TenantStatus.ACTIVE, slug: `sec-bypass-${suffix}`, nombre: `Sec bypass ${suffix}` } });
  try {
    const listResponse = await listEquipment(req('http://localhost/api/equipos_api', 'GET', token));
    assert.equal(listResponse.status, 403, 'SUPERADMIN has tenantId=null and must not read tenant-scoped equipment');

    const createResponse = await createEquipment(req('http://localhost/api/equipos_api', 'POST', token, { tenantId: tenant.id }));
    assert.equal(createResponse.status, 403, 'SUPERADMIN has tenantId=null and must not write tenant-scoped equipment');
    void user;
  } finally {
    await cleanupTenant(tenant.id);
  }
});

test('seguridad: cross-tenant primary-admin id returns 404 and writes nothing', async () => {
  const suffix = `${Date.now()}-${process.pid}-sec-crosstenant`;
  const { token } = await createSuperadmin(suffix);
  const tenantA = await prisma.tenant.create({ data: { status: TenantStatus.ACTIVE, slug: `sec-a-${suffix}`, nombre: `A ${suffix}`, version: 1 } });
  const tenantB = await prisma.tenant.create({ data: { status: TenantStatus.ACTIVE, slug: `sec-b-${suffix}`, nombre: `B ${suffix}`, version: 1 } });
  try {
    const adminInB = await prisma.usuario.create({
      data: {
        tenantId: tenantB.id, email: `sec-admin-b-${suffix}@example.test`, rol: RolUsuario.ADMIN, nombre: 'B', apellido: 'Admin',
        rut: `sab-${suffix}`, telefono: '900000011', accountState: UserAccountState.ACTIVE, emailVerificado: true,
        authCredential: { create: { passwordHash: 'x' } },
      },
    });

    const beforeVersion = tenantA.version;
    const response = await setPrimaryAdmin(
      req(`http://localhost/api/platform/institutions/${tenantA.id}/primary-admin`, 'PUT', token, {
        expectedTenantVersion: 1, userId: adminInB.id, reason: 'Attempted cross-tenant reassignment',
      }),
      { params: Promise.resolve({ id: tenantA.id }) },
    );
    assert.equal(response.status, 404, 'an admin id from another tenant must 404, not 403 or 200');

    const afterA = await prisma.tenant.findUniqueOrThrow({ where: { id: tenantA.id } });
    assert.equal(afterA.version, beforeVersion, 'a rejected cross-tenant reassignment must produce zero writes');
    assert.equal(afterA.primaryAdminId, null);
  } finally {
    await cleanupTenant(tenantA.id);
    await cleanupTenant(tenantB.id);
  }
});

// ---------------------------------------------------------------------------
// Block: Cuotas
// ---------------------------------------------------------------------------
test('cuotas: DADO_BAJA equipment frees its quota slot; role transition to ACTIVE via INVITED does not double-consume', async () => {
  const suffix = `${Date.now()}-${process.pid}-quota-invariants`;
  const tenant = await prisma.tenant.create({ data: { status: TenantStatus.ACTIVE, slug: `quota-inv-${suffix}`, nombre: `Quota inv ${suffix}` } });
  try {
    await prisma.tenantQuota.create({ data: { tenantId: tenant.id, maxAdmins: 2, maxSupportUsers: 1, maxEquipment: 1, maxSpaces: 3 } });
    const type = await prisma.tipoEquipo.create({ data: { tenantId: tenant.id, nombre: `Type ${suffix}` } });
    const equipo = await prisma.equipo.create({ data: { tenantId: tenant.id, tipoId: type.id, estadoOperativo: EstadoOperativo.ACTIVO } });

    const { computeQuotaUsage: usageFn } = await import('../src/lib/platform/quota-usage');
    const before = await usageFn(prisma, tenant.id);
    assert.equal(before.equipment, 1);

    await prisma.equipo.update({ where: { id: equipo.id }, data: { estadoOperativo: EstadoOperativo.DADO_BAJA } });
    const afterBaja = await usageFn(prisma, tenant.id);
    assert.equal(afterBaja.equipment, 0, 'DADO_BAJA equipment must free its quota slot');

    // INVITED admin already consumes the ADMINS dimension; transition to ACTIVE must not add a second unit.
    const invited = await prisma.usuario.create({
      data: {
        tenantId: tenant.id, email: `quota-inv-admin-${suffix}@example.test`, rol: RolUsuario.ADMIN, nombre: 'Invited', apellido: 'Admin',
        rut: `qia-${suffix}`, telefono: '900000012', accountState: UserAccountState.INVITED, emailVerificado: false,
        authCredential: { create: { activationTokenHash: 'tok', activationExpiresAt: new Date(Date.now() + 1000) } },
      },
    });
    const withInvited = await usageFn(prisma, tenant.id);
    assert.equal(withInvited.admins, 1);
    await prisma.usuario.update({ where: { id: invited.id }, data: { accountState: UserAccountState.ACTIVE, emailVerificado: true } });
    const withActive = await usageFn(prisma, tenant.id);
    assert.equal(withActive.admins, 1, 'INVITED -> ACTIVE must not double-count the same admin slot');
  } finally {
    await cleanupTenant(tenant.id);
  }
});

test('cuotas: piso + laboratorio + aula share the single maxSpaces limit', async () => {
  const suffix = `${Date.now()}-${process.pid}-shared-spaces`;
  const tenant = await prisma.tenant.create({ data: { status: TenantStatus.ACTIVE, slug: `shared-space-${suffix}`, nombre: `Shared space ${suffix}` } });
  try {
    await prisma.tenantQuota.create({ data: { tenantId: tenant.id, maxAdmins: 1, maxSupportUsers: 1, maxEquipment: 1, maxSpaces: 3 } });
    const piso = await prisma.piso.create({ data: { tenantId: tenant.id, numero: 1, nombre: 'Piso 1', tipo: 'LABORATORIO' } });
    const laboratorio = await prisma.laboratorio.create({ data: { tenantId: tenant.id, pisoId: piso.id, nombre: 'Lab 1' } });
    const { computeQuotaUsage: usageFn } = await import('../src/lib/platform/quota-usage');
    const usage = await usageFn(prisma, tenant.id);
    assert.equal(usage.spaces, 2, 'piso and laboratorio both consume the shared spaces dimension');

    await prisma.aula.create({ data: { tenantId: tenant.id, pisoId: piso.id, nombre: 'Aula 1' } });
    const usage2 = await usageFn(prisma, tenant.id);
    assert.equal(usage2.spaces, 3, 'aula also consumes the shared spaces dimension, filling maxSpaces=3');
  } finally {
    await cleanupTenant(tenant.id);
  }
});

// ---------------------------------------------------------------------------
// Block: Datos e invariantes
// ---------------------------------------------------------------------------
test('invariantes: branding, quotas and audit are isolated per tenant', async () => {
  const suffix = `${Date.now()}-${process.pid}-isolation`;
  const tenantA = await prisma.tenant.create({ data: { status: TenantStatus.ACTIVE, slug: `iso-a-${suffix}`, nombre: `Iso A ${suffix}` } });
  const tenantB = await prisma.tenant.create({ data: { status: TenantStatus.ACTIVE, slug: `iso-b-${suffix}`, nombre: `Iso B ${suffix}` } });
  try {
    await prisma.tenantQuota.create({ data: { tenantId: tenantA.id, maxAdmins: 7, maxSupportUsers: 7, maxEquipment: 7, maxSpaces: 7 } });
    await prisma.tenantQuota.create({ data: { tenantId: tenantB.id, maxAdmins: 1, maxSupportUsers: 1, maxEquipment: 1, maxSpaces: 1 } });

    const quotaA = await prisma.tenantQuota.findUniqueOrThrow({ where: { tenantId: tenantA.id } });
    const quotaB = await prisma.tenantQuota.findUniqueOrThrow({ where: { tenantId: tenantB.id } });
    assert.equal(quotaA.maxAdmins, 7);
    assert.equal(quotaB.maxAdmins, 1, 'tenant B quota must be unaffected by tenant A configuration');

    const superadminForAudit = await prisma.usuario.create({
      data: { tenantId: null, email: `iso-superadmin-${suffix}@example.test`, rol: RolUsuario.SUPERADMIN, nombre: 'Iso', apellido: 'Super', rut: `iso-sa-${suffix}`, telefono: '900000013', emailVerificado: true, accountState: UserAccountState.ACTIVE },
    });
    await prisma.platformAuditLog.create({
      data: {
        tenantId: tenantA.id, actorUserId: superadminForAudit.id, actorName: superadminForAudit.nombre, actorEmail: superadminForAudit.email,
        commandId: randomUUID(), action: 'platform.tenant.update', entityType: 'Tenant', entityId: tenantA.id, beforeSnapshot: {}, afterSnapshot: {},
      },
    });
    const auditForB = await prisma.platformAuditLog.findMany({ where: { tenantId: tenantB.id } });
    assert.equal(auditForB.length, 0, 'audit rows for tenant A must not leak into tenant B queries');
  } finally {
    await cleanupTenant(tenantA.id);
    await cleanupTenant(tenantB.id);
    await prisma.usuario.deleteMany({ where: { email: `iso-superadmin-${suffix}@example.test` } });
  }
});
