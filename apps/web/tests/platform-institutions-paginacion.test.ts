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
import { resolveOutOfRangePage } from '../src/app/platform/_lib/pagination';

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

test('institutions.list: el resumen cuenta por estado y admin. pendiente sobre el total filtrado por q, sin el filtro de status', async () => {
  const suffix = `${Date.now()}-${process.pid}-resumen`;
  const mkTenant = (nombreSuffix: string, status: TenantStatus) => prisma.tenant.create({
    data: { status, slug: `ip-${suffix}-${nombreSuffix}`, nombre: `${nombreSuffix} ${suffix}` },
  });

  const activeWithAdmin = await mkTenant('activo-con-admin', TenantStatus.ACTIVE);
  const activeNoAdmin = await mkTenant('activo-sin-admin', TenantStatus.ACTIVE);
  const suspendedInvited = await mkTenant('suspendido-invitado', TenantStatus.SUSPENDED);
  const archived = await mkTenant('archivado', TenantStatus.ARCHIVED);
  const tenantIds = [activeWithAdmin.id, activeNoAdmin.id, suspendedInvited.id, archived.id];

  try {
    const adminActive = await prisma.usuario.create({
      data: {
        tenantId: activeWithAdmin.id, email: `ip-pa-active-${suffix}@example.test`, rol: RolUsuario.ADMIN,
        nombre: 'Admin', apellido: 'Activo', rut: `ip-pa-a-${suffix}`, telefono: '900000010',
        emailVerificado: true, accountState: UserAccountState.ACTIVE,
      },
    });
    await prisma.tenant.update({ where: { id: activeWithAdmin.id }, data: { primaryAdminId: adminActive.id } });

    const adminInvited = await prisma.usuario.create({
      data: {
        tenantId: suspendedInvited.id, email: `ip-pa-invited-${suffix}@example.test`, rol: RolUsuario.ADMIN,
        nombre: 'Admin', apellido: 'Invitado', rut: `ip-pa-i-${suffix}`, telefono: '900000011',
        emailVerificado: false, accountState: UserAccountState.INVITED,
      },
    });
    await prisma.tenant.update({ where: { id: suspendedInvited.id }, data: { primaryAdminId: adminInvited.id } });

    // El archivado tambien tiene admin principal resuelto: no debe contar como pendiente,
    // y aisla la asercion de abajo a solo los dos casos realmente pendientes.
    const adminArchived = await prisma.usuario.create({
      data: {
        tenantId: archived.id, email: `ip-pa-archived-${suffix}@example.test`, rol: RolUsuario.ADMIN,
        nombre: 'Admin', apellido: 'Archivado', rut: `ip-pa-ar-${suffix}`, telefono: '900000012',
        emailVerificado: true, accountState: UserAccountState.ACTIVE,
      },
    });
    await prisma.tenant.update({ where: { id: archived.id }, data: { primaryAdminId: adminArchived.id } });

    const { token } = await createSuperadmin(suffix);

    const noStatusFilter = await listInstitutions(req(`http://localhost/api/platform/institutions?q=${suffix}`, token));
    const bodyNoFilter = await noStatusFilter.json();
    assert.equal(bodyNoFilter.data.resumen.byStatus.ACTIVE, 2);
    assert.equal(bodyNoFilter.data.resumen.byStatus.SUSPENDED, 1);
    assert.equal(bodyNoFilter.data.resumen.byStatus.ARCHIVED, 1);
    assert.equal(bodyNoFilter.data.resumen.byStatus.PREPARATION, 0);
    // activeNoAdmin (NONE) + suspendedInvited (INVITED).
    assert.equal(bodyNoFilter.data.resumen.pendingPrimaryAdmin, 2);

    // Con status=ACTIVE el listado se filtra, pero el resumen sigue reflejando todos los estados.
    const withStatusFilter = await listInstitutions(req(`http://localhost/api/platform/institutions?q=${suffix}&status=ACTIVE`, token));
    const bodyWithFilter = await withStatusFilter.json();
    assert.equal(bodyWithFilter.data.total, 2);
    assert.deepEqual(bodyWithFilter.data.resumen, bodyNoFilter.data.resumen);
  } finally {
    await prisma.tenant.updateMany({ where: { id: { in: tenantIds } }, data: { primaryAdminId: null } });
    await cleanupTenants(tenantIds);
  }
});

test('institutions.list: q escapa los comodines de LIKE (%, _) para buscar por subcadena literal', async () => {
  const suffix = `${Date.now()}-${process.pid}-like`;
  const tenantUnderscore = await prisma.tenant.create({
    data: { status: TenantStatus.ACTIVE, slug: `ip-like-us-${suffix}`, nombre: `Alfa_${suffix}` },
  });
  const tenantPercent = await prisma.tenant.create({
    data: { status: TenantStatus.ACTIVE, slug: `ip-like-pc-${suffix}`, nombre: `Beta_${suffix}` },
  });
  const tenantIds = [tenantUnderscore.id, tenantPercent.id];
  try {
    const { token } = await createSuperadmin(suffix);

    // "_" sin escapar es un comodin de LIKE ("cualquier caracter"): buscar
    // "A_fa_<suffix>" matchearia "Alfa_<suffix>" aunque el "_" de la busqueda
    // no coincide literalmente con la "l" del nombre.
    const underscoreWildcard = await listInstitutions(req(
      `http://localhost/api/platform/institutions?q=${encodeURIComponent(`A_fa_${suffix}`)}`, token,
    ));
    assert.equal((await underscoreWildcard.json()).data.total, 0);

    // El mismo "_" literal, en la posicion correcta, si debe encontrar el tenant.
    const underscoreLiteral = await listInstitutions(req(
      `http://localhost/api/platform/institutions?q=${encodeURIComponent(`Alfa_${suffix}`)}`, token,
    ));
    const bodyUnderscoreLiteral = await underscoreLiteral.json();
    assert.equal(bodyUnderscoreLiteral.data.total, 1);
    assert.equal(bodyUnderscoreLiteral.data.items[0].id, tenantUnderscore.id);

    // "%" sin escapar matchea cero o mas caracteres: buscar "Be%ta_<suffix>"
    // matchearia "Beta_<suffix>" porque el "%" de en medio se reduce a nada.
    const percentWildcard = await listInstitutions(req(
      `http://localhost/api/platform/institutions?q=${encodeURIComponent(`Be%ta_${suffix}`)}`, token,
    ));
    assert.equal((await percentWildcard.json()).data.total, 0);

    // El literal "Beta_<suffix>" (sin "%") si debe encontrar ese tenant.
    const percentLiteral = await listInstitutions(req(
      `http://localhost/api/platform/institutions?q=${encodeURIComponent(`Beta_${suffix}`)}`, token,
    ));
    const bodyPercentLiteral = await percentLiteral.json();
    assert.equal(bodyPercentLiteral.data.total, 1);
    assert.equal(bodyPercentLiteral.data.items[0].id, tenantPercent.id);
  } finally {
    await cleanupTenants(tenantIds);
  }
});

test('resolveOutOfRangePage: reubica a la ultima pagina valida solo cuando page esta fuera de rango y hay resultados', () => {
  assert.equal(resolveOutOfRangePage(45, 20, 3), null); // ultima pagina real es 3 (ceil(45/20)=3), no esta fuera de rango.
  assert.equal(resolveOutOfRangePage(45, 20, 1), null);
  assert.equal(resolveOutOfRangePage(45, 20, 2), null);
  assert.equal(resolveOutOfRangePage(45, 20, 99), 3);
  assert.equal(resolveOutOfRangePage(5, 20, 2), 1); // una sola pagina: se reubica a 1.
  assert.equal(resolveOutOfRangePage(0, 20, 1), null); // sin resultados no es "fuera de rango".
  assert.equal(resolveOutOfRangePage(0, 20, 5), null);
});
