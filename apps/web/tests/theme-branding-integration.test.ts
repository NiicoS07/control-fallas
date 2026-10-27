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
import { PUT as publishBrandingRoute } from '../src/app/api/platform/institutions/[id]/branding/route';
import { GET as publicBrandingRoute } from '../src/app/api/public/institutions/[slug]/branding/route';

async function createSuperadmin(suffix: string) {
  const user = await prisma.usuario.create({
    data: {
      tenantId: null,
      email: `superadmin-tema-${suffix}@example.test`,
      rol: RolUsuario.SUPERADMIN,
      nombre: 'Super',
      apellido: 'Admin',
      rut: `sa-tema-${suffix}`,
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

function publishRequest(tenantId: string, token: string, form: FormData, idempotencyKey = randomUUID()) {
  return new NextRequest(`http://localhost/api/platform/institutions/${tenantId}/branding`, {
    method: 'PUT',
    headers: { authorization: `Bearer ${token}`, 'idempotency-key': idempotencyKey },
    body: form,
  });
}

function baseForm(expectedBrandingVersion: string) {
  const form = new FormData();
  form.set('expectedBrandingVersion', expectedBrandingVersion);
  form.set('primaryColor', '#112233');
  form.set('accentColor', '#445566');
  return form;
}

test('publicar un tema válido: queda en la fila, en la respuesta pública y en la auditoría', async () => {
  const suffix = `${Date.now()}-${process.pid}-a`;
  const { user, token } = await createSuperadmin(suffix);
  const tenant = await prisma.tenant.create({
    data: { status: TenantStatus.ACTIVE, slug: `tema-${suffix}`, nombre: `Tema tenant ${suffix}` },
  });

  try {
    const theme = {
      navbar: { bg: '#D0161B', text: '#FFFFFF', active: '#FDE68A' },
      buttonPrimary: { bg: '#D0161B', text: '#FFFFFF', hoverBg: '#9B1016' },
    };
    const form = baseForm('');
    form.set('theme', JSON.stringify(theme));
    const response = await publishBrandingRoute(publishRequest(tenant.id, token, form), { params: Promise.resolve({ id: tenant.id }) });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.data.version, 1);
    assert.deepEqual(body.data.theme, { schemaVersion: 1, navbar: theme.navbar, buttonPrimary: theme.buttonPrimary });

    const stored = await prisma.tenantBranding.findUniqueOrThrow({ where: { tenantId: tenant.id } });
    assert.deepEqual(stored.theme, { schemaVersion: 1, navbar: theme.navbar, buttonPrimary: theme.buttonPrimary });

    const publicResponse = await publicBrandingRoute(
      new NextRequest(`http://localhost/api/public/institutions/${tenant.slug}/branding`),
      { params: Promise.resolve({ slug: tenant.slug }) },
    );
    const publicBody = await publicResponse.json();
    assert.deepEqual(publicBody.data.theme, { schemaVersion: 1, navbar: theme.navbar, buttonPrimary: theme.buttonPrimary });

    const auditLog = await prisma.platformAuditLog.findFirstOrThrow({
      where: { tenantId: tenant.id, action: 'platform.branding.publish' },
      orderBy: { createdAt: 'desc' },
    });
    assert.equal(auditLog.beforeSnapshot, null);
    assert.deepEqual((auditLog.afterSnapshot as any).theme, { schemaVersion: 1, navbar: theme.navbar, buttonPrimary: theme.buttonPrimary });
  } finally {
    await prisma.platformAuditLog.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.tenantBranding.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.tenant.delete({ where: { id: tenant.id } });
    await prisma.usuario.delete({ where: { id: user.id } });
  }
});

test('un PUT sin el campo theme conserva el tema ya publicado (CAS por versión)', async () => {
  const suffix = `${Date.now()}-${process.pid}-b`;
  const { token } = await createSuperadmin(suffix);
  const tenant = await prisma.tenant.create({
    data: { status: TenantStatus.ACTIVE, slug: `tema-${suffix}`, nombre: `Tema tenant ${suffix}` },
  });

  try {
    const theme = { footer: { bg: '#111827', text: '#E5E7EB', link: '#E5E7EB' } };
    const createForm = baseForm('');
    createForm.set('theme', JSON.stringify(theme));
    const createResponse = await publishBrandingRoute(publishRequest(tenant.id, token, createForm), { params: Promise.resolve({ id: tenant.id }) });
    const created = await createResponse.json();
    assert.equal(created.data.version, 1);

    // Segundo PUT sin `theme`: cambia solo el color principal, el tema debe seguir igual.
    const updateForm = baseForm('1');
    updateForm.set('primaryColor', '#223344');
    const updateResponse = await publishBrandingRoute(publishRequest(tenant.id, token, updateForm), { params: Promise.resolve({ id: tenant.id }) });
    assert.equal(updateResponse.status, 200);
    const updated = await updateResponse.json();
    assert.equal(updated.data.version, 2);
    assert.deepEqual(updated.data.theme, { schemaVersion: 1, ...theme });

    // Un tercer PUT con theme="null" explícito SÍ lo limpia.
    const clearForm = baseForm('2');
    clearForm.set('theme', 'null');
    const clearResponse = await publishBrandingRoute(publishRequest(tenant.id, token, clearForm), { params: Promise.resolve({ id: tenant.id }) });
    assert.equal(clearResponse.status, 200);
    const cleared = await clearResponse.json();
    assert.equal(cleared.data.theme, null);
  } finally {
    await prisma.platformAuditLog.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.tenantBranding.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.tenant.delete({ where: { id: tenant.id } });
    await prisma.usuario.deleteMany({ where: { email: `superadmin-tema-${suffix}@example.test` } });
  }
});

test('rechaza un tema con una clave desconocida o un valor no-hex (defensa contra inyección de CSS)', async () => {
  const suffix = `${Date.now()}-${process.pid}-c`;
  const { token } = await createSuperadmin(suffix);
  const tenant = await prisma.tenant.create({
    data: { status: TenantStatus.ACTIVE, slug: `tema-${suffix}`, nombre: `Tema tenant ${suffix}` },
  });

  try {
    const form = baseForm('');
    form.set('theme', JSON.stringify({ navbar: { bg: 'red; } body { display:none; } .x {' } }));
    const response = await publishBrandingRoute(publishRequest(tenant.id, token, form), { params: Promise.resolve({ id: tenant.id }) });
    assert.equal(response.status, 400);
    const body = await response.json();
    assert.equal(body.error.code, 'BAD_REQUEST');

    const stored = await prisma.tenantBranding.findUnique({ where: { tenantId: tenant.id } });
    assert.equal(stored, null);
  } finally {
    await prisma.platformAuditLog.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.tenantBranding.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.tenant.delete({ where: { id: tenant.id } });
    await prisma.usuario.deleteMany({ where: { email: `superadmin-tema-${suffix}@example.test` } });
  }
});

test('botones invertibles (ticket branding-logo-botones): invert se publica, se valida y se refleja en la respuesta pública', async () => {
  const suffix = `${Date.now()}-${process.pid}-e`;
  const { token } = await createSuperadmin(suffix);
  const tenant = await prisma.tenant.create({
    data: { status: TenantStatus.ACTIVE, slug: `tema-${suffix}`, nombre: `Tema tenant ${suffix}` },
  });

  try {
    // invert no-booleano se rechaza.
    const invalidForm = baseForm('');
    invalidForm.set('theme', JSON.stringify({ buttonPrimary: { invert: 'si' } }));
    const invalidResponse = await publishBrandingRoute(publishRequest(tenant.id, token, invalidForm), { params: Promise.resolve({ id: tenant.id }) });
    assert.equal(invalidResponse.status, 400);

    // invert: true en ambos botones se publica y queda en la respuesta pública.
    const theme = { buttonPrimary: { invert: true }, buttonSecondary: { invert: true } };
    const form = baseForm('');
    form.set('theme', JSON.stringify(theme));
    const response = await publishBrandingRoute(publishRequest(tenant.id, token, form), { params: Promise.resolve({ id: tenant.id }) });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.deepEqual(body.data.theme, { schemaVersion: 1, buttonPrimary: { invert: true }, buttonSecondary: { invert: true } });

    const publicResponse = await publicBrandingRoute(
      new NextRequest(`http://localhost/api/public/institutions/${tenant.slug}/branding`),
      { params: Promise.resolve({ slug: tenant.slug }) },
    );
    const publicBody = await publicResponse.json();
    assert.deepEqual(publicBody.data.theme, { schemaVersion: 1, buttonPrimary: { invert: true }, buttonSecondary: { invert: true } });

    // invert: false explícito es idéntico a no mandarlo: validateTenantTheme
    // no guarda el campo (ver schema.ts), así que el grupo queda vacío — el
    // mismo comportamiento que ya tenía cualquier grupo sin campos.
    const offForm = baseForm('1');
    offForm.set('theme', JSON.stringify({ buttonPrimary: { invert: false } }));
    const offResponse = await publishBrandingRoute(publishRequest(tenant.id, token, offForm), { params: Promise.resolve({ id: tenant.id }) });
    const offBody = await offResponse.json();
    assert.deepEqual(offBody.data.theme, { schemaVersion: 1 }, 'invert:false no deja rastro en el grupo (igual que no mandarlo)');
  } finally {
    await prisma.platformAuditLog.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.tenantBranding.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.tenant.delete({ where: { id: tenant.id } });
    await prisma.usuario.deleteMany({ where: { email: `superadmin-tema-${suffix}@example.test` } });
  }
});

test('una institución sin theme (nunca publicado) sigue respondiendo con theme: null en el endpoint público', async () => {
  const suffix = `${Date.now()}-${process.pid}-d`;
  const { token } = await createSuperadmin(suffix);
  const tenant = await prisma.tenant.create({
    data: { status: TenantStatus.ACTIVE, slug: `tema-${suffix}`, nombre: `Tema tenant ${suffix}` },
  });

  try {
    const form = baseForm('');
    const response = await publishBrandingRoute(publishRequest(tenant.id, token, form), { params: Promise.resolve({ id: tenant.id }) });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.data.theme, null);

    const publicResponse = await publicBrandingRoute(
      new NextRequest(`http://localhost/api/public/institutions/${tenant.slug}/branding`),
      { params: Promise.resolve({ slug: tenant.slug }) },
    );
    const publicBody = await publicResponse.json();
    assert.equal(publicBody.data.theme, null);
  } finally {
    await prisma.platformAuditLog.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.tenantBranding.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.tenant.delete({ where: { id: tenant.id } });
    await prisma.usuario.deleteMany({ where: { email: `superadmin-tema-${suffix}@example.test` } });
  }
});
