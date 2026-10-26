import assert from 'node:assert/strict';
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
import { GET as listInstitutions } from '../src/app/api/platform/institutions/route';

async function createSuperadmin(suffix: string) {
  const user = await prisma.usuario.create({
    data: {
      tenantId: null,
      email: `ip-superadmin-${suffix}@example.test`,
      rol: RolUsuario.SUPERADMIN,
      nombre: 'Super',
      apellido: 'Admin',
      rut: `ipsa-${suffix}`,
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
      email: `ip-admin-${suffix}@example.test`,
      rol: RolUsuario.ADMIN,
      nombre: 'Tenant',
      apellido: 'Admin',
      rut: `ipta-${suffix}`,
      telefono: '900000001',
      emailVerificado: true,
      accountState: UserAccountState.ACTIVE,
    },
  });
  const session = await issueAccessSession({
    kind: 'USER', id: user.id, tenantId, tenantAccessEpoch: 0, role: user.rol, authEpoch: 0, email: user.email,
  });
  return { user, token: session.accessToken };
}

function req(url: string, token: string) {
  return new NextRequest(url, { headers: { authorization: `Bearer ${token}` } });
}

async function cleanupTenants(tenantIds: string[]) {
  await prisma.usuario.deleteMany({ where: { tenantId: { in: tenantIds } } });
  await prisma.tenantQuota.deleteMany({ where: { tenantId: { in: tenantIds } } });
  await prisma.tenant.deleteMany({ where: { id: { in: tenantIds } } });
}

test('institutions.list: pagina, busca por nombre/slug, filtra por estado y ordena de forma estable', async () => {
  const suffix = `${Date.now()}-${process.pid}-list`;
  const names = ['Alfa', 'Beta', 'Gamma', 'Delta', 'Epsilon'];
  const tenants = await Promise.all(
    names.map((nombre, i) => prisma.tenant.create({
      data: {
        status: i === 0 ? TenantStatus.SUSPENDED : TenantStatus.ACTIVE,
        slug: `ip-${suffix}-${nombre.toLowerCase()}`,
        nombre: `${nombre} ${suffix}`,
      },
    })),
  );
  const tenantIds = tenants.map((t) => t.id);
  try {
    const { token } = await createSuperadmin(suffix);

    // Pagina 1 de 2, pageSize 2: orden estable por nombre, luego id.
    const page1 = await listInstitutions(req(
      `http://localhost/api/platform/institutions?q=${suffix}&pageSize=2&page=1`, token,
    ));
    assert.equal(page1.status, 200);
    const body1 = await page1.json();
    assert.equal(body1.data.total, 5);
    assert.equal(body1.data.page, 1);
    assert.equal(body1.data.pageSize, 2);
    assert.deepEqual(body1.data.items.map((i: { nombre: string }) => i.nombre), [`Alfa ${suffix}`, `Beta ${suffix}`]);

    const page2 = await listInstitutions(req(
      `http://localhost/api/platform/institutions?q=${suffix}&pageSize=2&page=2`, token,
    ));
    const body2 = await page2.json();
    assert.deepEqual(body2.data.items.map((i: { nombre: string }) => i.nombre), [`Delta ${suffix}`, `Epsilon ${suffix}`]);

    // Busqueda por slug, sin distinguir mayusculas.
    const bySlug = await listInstitutions(req(
      `http://localhost/api/platform/institutions?q=${encodeURIComponent(`IP-${suffix}-gamma`.toUpperCase())}`, token,
    ));
    const bodyBySlug = await bySlug.json();
    assert.equal(bodyBySlug.data.total, 1);
    assert.equal(bodyBySlug.data.items[0].nombre, `Gamma ${suffix}`);

    // Filtro por estado.
    const suspended = await listInstitutions(req(
      `http://localhost/api/platform/institutions?q=${suffix}&status=SUSPENDED`, token,
    ));
    const bodySuspended = await suspended.json();
    assert.equal(bodySuspended.data.total, 1);
    assert.equal(bodySuspended.data.items[0].nombre, `Alfa ${suffix}`);
  } finally {
    await cleanupTenants(tenantIds);
  }
});

test('institutions.list: pageSize mayor al maximo da 400, page fuera de rango da items vacios', async () => {
  const suffix = `${Date.now()}-${process.pid}-limits`;
  const { token } = await createSuperadmin(suffix);

  const tooLarge = await listInstitutions(req(
    'http://localhost/api/platform/institutions?pageSize=101', token,
  ));
  assert.equal(tooLarge.status, 400);
  assert.equal((await tooLarge.json()).error.code, 'BAD_REQUEST');

  const invalidPage = await listInstitutions(req(
    'http://localhost/api/platform/institutions?page=0', token,
  ));
  assert.equal(invalidPage.status, 400);

  const outOfRange = await listInstitutions(req(
    `http://localhost/api/platform/institutions?q=${suffix}-sin-resultados&page=999`, token,
  ));
  assert.equal(outOfRange.status, 200);
  const outOfRangeBody = await outOfRange.json();
  assert.deepEqual(outOfRangeBody.data.items, []);
  assert.equal(outOfRangeBody.data.total, 0);
  assert.equal(outOfRangeBody.data.page, 999);
});

test('institutions.list: solo el superadmin accede', async () => {
  const suffix = `${Date.now()}-${process.pid}-auth`;
  const tenant = await prisma.tenant.create({
    data: { status: TenantStatus.ACTIVE, slug: `ip-auth-${suffix}`, nombre: `Auth ${suffix}` },
  });
  try {
    const { token } = await createTenantAdmin(tenant.id, suffix);
    const response = await listInstitutions(req('http://localhost/api/platform/institutions', token));
    assert.equal(response.status, 403);

    const anonymous = await listInstitutions(new NextRequest('http://localhost/api/platform/institutions'));
    assert.equal(anonymous.status, 401);
  } finally {
    await cleanupTenants([tenant.id]);
  }
});
