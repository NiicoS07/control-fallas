import assert from 'node:assert/strict';
import { randomUUID, randomBytes } from 'node:crypto';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { config as loadEnv } from 'dotenv';

const testDir = path.dirname(fileURLToPath(import.meta.url));
loadEnv({ path: path.resolve(testDir, '../.env.local') });
loadEnv({ path: path.resolve(testDir, '../.env') });

import { AuthMailTemplate, RolUsuario, TenantStatus, UserAccountState } from '@prisma/client';
import { NextRequest } from 'next/server';
import { issueAccessSession } from '../src/lib/auth/session';
import { prisma } from '../src/lib/prisma';
import { transporter } from '../src/lib/email/client';
import { materializeAuthMail } from '../src/lib/auth/mail-delivery';
import { authMailAdapter } from '../src/lib/auth/mail-adapter';
import { solidColorPng1x1 } from '../../../packages/realtime-server/src/branding-seed-assets';
import { extractVariables, hasLineBreakOrControlChar, substituteVariables } from '../src/lib/email/mail-template-variables';
import { GET as getMailTemplates, PUT as putMailTemplate } from '../src/app/api/platform/institutions/[id]/mail-templates/route';
import { POST as previewMailTemplate } from '../src/app/api/platform/institutions/[id]/mail-templates/preview/route';
import { requirePlatformOrTenantAdmin } from '../src/lib/platform/mail-templates';
import { ApiError } from '../src/lib/api/rest';
import type { AuthenticatedPrincipal } from '../src/lib/auth/session';

async function createSuperadmin(suffix: string) {
  const user = await prisma.usuario.create({
    data: {
      tenantId: null,
      email: `mt-superadmin-${suffix}@example.test`,
      rol: RolUsuario.SUPERADMIN,
      nombre: 'Super',
      apellido: 'Admin',
      rut: `mtsa-${suffix}`,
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
      email: `mt-admin-${suffix}@example.test`,
      rol: RolUsuario.ADMIN,
      nombre: 'Tenant',
      apellido: 'Admin',
      rut: `mta-${suffix}`,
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

function req(url: string, method: string, token: string, body?: unknown, idempotencyKey = randomUUID()) {
  return new NextRequest(url, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
      ...(method === 'GET' ? {} : { 'idempotency-key': idempotencyKey }),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

const VALID_FIELDS = {
  subject: 'Activa tu cuenta en {{institucion}}',
  greeting: 'Hola, {{nombre}},',
  body: 'Bienvenido a {{institucion}} como {{rol}}. El enlace expira en {{expiraEn}}.',
  buttonText: 'Activar mi cuenta',
  footer: 'Equipo de {{institucion}}',
};

/** Captura lo que realmente se le pasa a `transporter.sendMail`, sin tocar red real. */
function spyOnSendMail() {
  const calls: Array<{
    to: string;
    subject: string;
    html: string;
    text?: string;
    attachments?: Array<{ cid?: string }>;
  }> = [];
  const original = transporter.sendMail.bind(transporter);
  (transporter as unknown as { sendMail: typeof transporter.sendMail }).sendMail =
    (async (opts: {
      to: string;
      subject: string;
      html: string;
      text?: string;
      attachments?: Array<{ cid?: string }>;
    }) => {
      calls.push(opts);
      return original(opts as never);
    }) as typeof transporter.sendMail;
  return { calls, restore: () => { (transporter as unknown as { sendMail: typeof transporter.sendMail }).sendMail = original; } };
}

test('RF046: validacion de plantilla — variables, asunto sin saltos de linea y largos', async () => {
  const suffix = `${Date.now()}-${process.pid}`;
  const { token } = await createSuperadmin(suffix);
  const tenant = await prisma.tenant.create({
    data: { status: TenantStatus.ACTIVE, slug: `mt-val-${suffix}`, nombre: `MT val ${suffix}` },
  });

  try {
    const missingField = await putMailTemplate(
      req(`http://localhost/api/platform/institutions/${tenant.id}/mail-templates`, 'PUT', token, {
        template: 'ACTIVATION', expectedTemplateVersion: null, ...VALID_FIELDS, subject: '',
      }),
      { params: Promise.resolve({ id: tenant.id }) },
    );
    assert.equal(missingField.status, 400);

    const newlineSubject = await putMailTemplate(
      req(`http://localhost/api/platform/institutions/${tenant.id}/mail-templates`, 'PUT', token, {
        template: 'ACTIVATION', expectedTemplateVersion: null, ...VALID_FIELDS, subject: 'Linea 1\nLinea 2',
      }),
      { params: Promise.resolve({ id: tenant.id }) },
    );
    assert.equal(newlineSubject.status, 400);

    const unknownVariable = await putMailTemplate(
      req(`http://localhost/api/platform/institutions/${tenant.id}/mail-templates`, 'PUT', token, {
        template: 'ACTIVATION', expectedTemplateVersion: null, ...VALID_FIELDS, body: 'Hola {{apellido}}',
      }),
      { params: Promise.resolve({ id: tenant.id }) },
    );
    assert.equal(unknownVariable.status, 400);
    assert.match((await unknownVariable.json()).error.message, /apellido/);

    // {{rol}} no esta en la lista blanca de RESET_PASSWORD.
    const rolNotAllowed = await putMailTemplate(
      req(`http://localhost/api/platform/institutions/${tenant.id}/mail-templates`, 'PUT', token, {
        template: 'RESET_PASSWORD', expectedTemplateVersion: null, ...VALID_FIELDS, body: 'Hola {{rol}}',
      }),
      { params: Promise.resolve({ id: tenant.id }) },
    );
    assert.equal(rolNotAllowed.status, 400);

    const tooLongSubject = await putMailTemplate(
      req(`http://localhost/api/platform/institutions/${tenant.id}/mail-templates`, 'PUT', token, {
        template: 'ACTIVATION', expectedTemplateVersion: null, ...VALID_FIELDS, subject: 'x'.repeat(151),
      }),
      { params: Promise.resolve({ id: tenant.id }) },
    );
    assert.equal(tooLongSubject.status, 400);

    const created = await putMailTemplate(
      req(`http://localhost/api/platform/institutions/${tenant.id}/mail-templates`, 'PUT', token, {
        template: 'ACTIVATION', expectedTemplateVersion: null, ...VALID_FIELDS,
      }),
      { params: Promise.resolve({ id: tenant.id }) },
    );
    assert.equal(created.status, 200);
    const createdBody = await created.json();
    assert.equal(createdBody.data.version, 1);

    // CAS: version esperada desactualizada -> 409.
    const stale = await putMailTemplate(
      req(`http://localhost/api/platform/institutions/${tenant.id}/mail-templates`, 'PUT', token, {
        template: 'ACTIVATION', expectedTemplateVersion: null, ...VALID_FIELDS,
      }),
      { params: Promise.resolve({ id: tenant.id }) },
    );
    assert.equal(stale.status, 409);
    assert.equal((await stale.json()).error.code, 'MAIL_TEMPLATE_VERSION_CONFLICT');

    const updated = await putMailTemplate(
      req(`http://localhost/api/platform/institutions/${tenant.id}/mail-templates`, 'PUT', token, {
        template: 'ACTIVATION', expectedTemplateVersion: 1, ...VALID_FIELDS, footer: 'Pie actualizado',
      }),
      { params: Promise.resolve({ id: tenant.id }) },
    );
    assert.equal(updated.status, 200);
    assert.equal((await updated.json()).data.version, 2);

    const audit = await prisma.platformAuditLog.findMany({ where: { tenantId: tenant.id, entityType: 'TenantMailTemplate' } });
    assert.equal(audit.length, 2);
    assert.equal(audit[1].action, 'platform.tenant.mailTemplate.update');
  } finally {
    await prisma.platformAuditLog.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.tenantMailTemplate.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.tenant.delete({ where: { id: tenant.id } });
    await prisma.usuario.delete({ where: { email: `mt-superadmin-${suffix}@example.test` } });
  }
});

test('RF046: acceso dual — superadmin y admin del propio tenant pueden, otro admin no', async () => {
  const suffix = `${Date.now()}-${process.pid}`;
  const { token: superToken, user: superUser } = await createSuperadmin(suffix);
  const tenantA = await prisma.tenant.create({ data: { status: TenantStatus.ACTIVE, slug: `mt-acc-a-${suffix}`, nombre: `MT acc A ${suffix}` } });
  const tenantB = await prisma.tenant.create({ data: { status: TenantStatus.ACTIVE, slug: `mt-acc-b-${suffix}`, nombre: `MT acc B ${suffix}` } });
  const { token: adminAToken, user: adminA } = await createTenantAdmin(tenantA.id, `a-${suffix}`);
  const { token: adminBToken, user: adminB } = await createTenantAdmin(tenantB.id, `b-${suffix}`);

  try {
    const bySuper = await getMailTemplates(req(`http://localhost/api/platform/institutions/${tenantA.id}/mail-templates`, 'GET', superToken), { params: Promise.resolve({ id: tenantA.id }) });
    assert.equal(bySuper.status, 200);

    const byOwnAdmin = await getMailTemplates(req(`http://localhost/api/platform/institutions/${tenantA.id}/mail-templates`, 'GET', adminAToken), { params: Promise.resolve({ id: tenantA.id }) });
    assert.equal(byOwnAdmin.status, 200);

    const byOtherAdmin = await getMailTemplates(req(`http://localhost/api/platform/institutions/${tenantA.id}/mail-templates`, 'GET', adminBToken), { params: Promise.resolve({ id: tenantA.id }) });
    assert.equal(byOtherAdmin.status, 403);

    const putByOtherAdmin = await putMailTemplate(
      req(`http://localhost/api/platform/institutions/${tenantA.id}/mail-templates`, 'PUT', adminBToken, {
        template: 'ACTIVATION', expectedTemplateVersion: null, ...VALID_FIELDS,
      }),
      { params: Promise.resolve({ id: tenantA.id }) },
    );
    assert.equal(putByOtherAdmin.status, 403);

    const putByOwnAdmin = await putMailTemplate(
      req(`http://localhost/api/platform/institutions/${tenantA.id}/mail-templates`, 'PUT', adminAToken, {
        template: 'RESET_PASSWORD', expectedTemplateVersion: null, ...VALID_FIELDS, body: 'Hola {{nombre}} de {{institucion}}, expira en {{expiraEn}}',
      }),
      { params: Promise.resolve({ id: tenantA.id }) },
    );
    assert.equal(putByOwnAdmin.status, 200);
  } finally {
    await prisma.auditLog.deleteMany({ where: { tenantId: { in: [tenantA.id, tenantB.id] } } });
    await prisma.platformAuditLog.deleteMany({ where: { tenantId: { in: [tenantA.id, tenantB.id] } } });
    await prisma.tenantMailTemplate.deleteMany({ where: { tenantId: { in: [tenantA.id, tenantB.id] } } });
    await prisma.usuario.deleteMany({ where: { id: { in: [adminA.id, adminB.id, superUser.id] } } });
    await prisma.tenant.deleteMany({ where: { id: { in: [tenantA.id, tenantB.id] } } });
  }
});

test('RF046: vista previa renderiza con datos ficticios sin necesitar una plantilla guardada', async () => {
  const suffix = `${Date.now()}-${process.pid}`;
  const { token, user: superUser } = await createSuperadmin(suffix);
  const tenant = await prisma.tenant.create({ data: { status: TenantStatus.ACTIVE, slug: `mt-prev-${suffix}`, nombre: `MT preview ${suffix}` } });

  try {
    const response = await previewMailTemplate(
      req(`http://localhost/api/platform/institutions/${tenant.id}/mail-templates/preview`, 'POST', token, {
        template: 'ACTIVATION', ...VALID_FIELDS,
      }),
      { params: Promise.resolve({ id: tenant.id }) },
    );
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.match(body.data.subject, new RegExp(tenant.nombre));
    assert.match(body.data.html, /Nombre Apellido/);
    assert.match(body.data.html, /Administrador/);
    assert.match(body.data.html, /48 horas/);
    assert.match(body.data.html, new RegExp(tenant.nombre));

    const noRowSaved = await prisma.tenantMailTemplate.count({ where: { tenantId: tenant.id } });
    assert.equal(noRowSaved, 0, 'la vista previa no debe guardar nada');
  } finally {
    await prisma.tenant.delete({ where: { id: tenant.id } });
    await prisma.usuario.delete({ where: { id: superUser.id } });
  }
});

test('RF046: render sin plantilla es identico al correo actual; con plantilla usa texto+branding del tenant; aislamiento por tenant', async () => {
  const suffix = `${Date.now()}-${process.pid}`;
  const tenantPlain = await prisma.tenant.create({ data: { status: TenantStatus.ACTIVE, slug: `mt-plain-${suffix}`, nombre: `MT plain ${suffix}` } });
  const tenantCustom = await prisma.tenant.create({ data: { status: TenantStatus.ACTIVE, slug: `mt-custom-${suffix}`, nombre: `MT custom ${suffix}` } });

  const userPlain = await prisma.usuario.create({
    data: {
      tenantId: tenantPlain.id, email: `mt-plain-user-${suffix}@example.test`, rol: RolUsuario.SOPORTE_TECNICO,
      nombre: 'Soporte Plano', rut: `mtp-${suffix}`, telefono: '1', accountState: UserAccountState.ACTIVE, emailVerificado: true,
    },
  });
  const userCustom = await prisma.usuario.create({
    data: {
      tenantId: tenantCustom.id, email: `mt-custom-user-${suffix}@example.test`, rol: RolUsuario.ADMIN,
      nombre: 'Admin Custom', rut: `mtc-${suffix}`, telefono: '2', accountState: UserAccountState.ACTIVE, emailVerificado: true,
    },
  });

  await prisma.tenantMailTemplate.create({
    data: {
      tenantId: tenantCustom.id,
      template: AuthMailTemplate.ACTIVATION,
      subject: 'Bienvenido a {{institucion}}',
      greeting: 'Hola {{nombre}},',
      body: 'Tu rol es {{rol}} en {{institucion}}. Expira en {{expiraEn}}.',
      buttonText: 'Entrar',
      footer: 'Saludos de {{institucion}}',
    },
  });
  // Logo SVG + su variante PNG (ticket logo-png-branding): el correo debe usar la
  // variante, nunca el SVG, porque Outlook y otros clientes no la renderizan.
  const svgAsset = await prisma.tenantBrandingAsset.create({
    data: {
      tenantId: tenantCustom.id, sha256: `svg-${suffix}`, mimeType: 'image/svg+xml',
      bytes: new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>'), byteLength: 10,
    },
  });
  const pngVariantAsset = await prisma.tenantBrandingAsset.create({
    data: {
      tenantId: tenantCustom.id, sha256: `png-variant-${suffix}`, mimeType: 'image/png',
      bytes: solidColorPng1x1(1, 2, 3), byteLength: 1,
    },
  });
  await prisma.tenantBranding.create({
    data: {
      tenantId: tenantCustom.id, primaryColor: '#ABCDEF', accentColor: '#123456', secondaryColor: '#ABCDEF',
      logoAssetId: svgAsset.id, logoPngAssetId: pngVariantAsset.id,
    },
  });

  const spy = spyOnSendMail();
  try {
    // --- Sin plantilla: debe ser identico al correo de siempre. ---
    const plainExpires = new Date(Date.now() + 48 * 60 * 60 * 1000);
    const plainDelivery = await prisma.$transaction((tx) => materializeAuthMail(tx, {
      commandId: randomUUID(),
      template: AuthMailTemplate.ACTIVATION,
      recipient: userPlain.email,
      token: randomBytes(32).toString('hex'),
      expiresAt: plainExpires,
      tenantId: tenantPlain.id,
      recipientNombre: userPlain.nombre,
      recipientRol: userPlain.rol,
    }));
    assert.equal(plainDelivery.mailContentSnapshot, null);

    await authMailAdapter.send({
      deliveryId: plainDelivery.id, template: AuthMailTemplate.ACTIVATION, recipient: userPlain.email,
      token: 'plain-token', expiresAt: plainExpires, mailContentSnapshot: plainDelivery.mailContentSnapshot,
    });
    assert.equal(spy.calls.length, 1);
    assert.equal(spy.calls[0].subject, '¡Activa tu cuenta en el Sistema de Control de Fallas!');
    assert.match(spy.calls[0].html, /Bienvenido!/);
    assert.match(spy.calls[0].html, /#1D3A6B/); // color fijo de siempre, sin branding.

    // --- Con plantilla: texto propio + branding del tenant. ---
    const customExpires = new Date(Date.now() + 48 * 60 * 60 * 1000);
    const customDelivery = await prisma.$transaction((tx) => materializeAuthMail(tx, {
      commandId: randomUUID(),
      template: AuthMailTemplate.ACTIVATION,
      recipient: userCustom.email,
      token: randomBytes(32).toString('hex'),
      expiresAt: customExpires,
      tenantId: tenantCustom.id,
      recipientNombre: userCustom.nombre,
      recipientRol: userCustom.rol,
    }));
    assert.ok(customDelivery.mailContentSnapshot);
    const snapshot = customDelivery.mailContentSnapshot as Record<string, unknown>;
    assert.equal(snapshot.subject, `Bienvenido a ${tenantCustom.nombre}`);
    assert.equal(snapshot.body, `Tu rol es Administrador en ${tenantCustom.nombre}. Expira en 48 horas.`);

    await authMailAdapter.send({
      deliveryId: customDelivery.id, template: AuthMailTemplate.ACTIVATION, recipient: userCustom.email,
      token: 'custom-token', expiresAt: customExpires, mailContentSnapshot: customDelivery.mailContentSnapshot,
    });
    assert.equal(spy.calls.length, 2);
    assert.equal(spy.calls[1].subject, `Bienvenido a ${tenantCustom.nombre}`);
    assert.match(spy.calls[1].html, /#ABCDEF/);
    assert.match(spy.calls[1].html, /#123456/);
    assert.match(spy.calls[1].html, new RegExp(tenantCustom.nombre));
    // El logo del correo usa la variante PNG, nunca el SVG original (Outlook y otros clientes no lo renderizan).
    assert.match(spy.calls[1].html, new RegExp(`cid:branding-${pngVariantAsset.id}@control-fallas`));
    assert.equal(spy.calls[1].attachments?.[0]?.cid, `branding-${pngVariantAsset.id}@control-fallas`);
    assert.ok(!spy.calls[1].html.includes(svgAsset.id), 'el correo no debe apuntar al asset SVG original');

    // --- Aislamiento por tenant: tenantPlain nunca ve la plantilla de tenantCustom. ---
    const isolationCheck = await prisma.tenantMailTemplate.findUnique({
      where: { tenantId_template: { tenantId: tenantPlain.id, template: AuthMailTemplate.ACTIVATION } },
    });
    assert.equal(isolationCheck, null);
  } finally {
    spy.restore();
    await prisma.authMailDelivery.deleteMany({ where: { recipient: { in: [userPlain.email, userCustom.email] } } });
    await prisma.tenantMailTemplate.deleteMany({ where: { tenantId: { in: [tenantPlain.id, tenantCustom.id] } } });
    await prisma.tenantBranding.deleteMany({ where: { tenantId: { in: [tenantPlain.id, tenantCustom.id] } } });
    await prisma.tenantBrandingAsset.deleteMany({ where: { tenantId: tenantCustom.id } });
    await prisma.usuario.deleteMany({ where: { id: { in: [userPlain.id, userCustom.id] } } });
    await prisma.tenant.deleteMany({ where: { id: { in: [tenantPlain.id, tenantCustom.id] } } });
  }
});

test('fondo-logo-correo-footer: el logo del correo respeta logoFondoActivo/logoFondoColor (vista previa, sin enviar nada)', async () => {
  const suffix = `${Date.now()}-${process.pid}`;
  const { token, user: superUser } = await createSuperadmin(suffix);
  const tenant = await prisma.tenant.create({ data: { status: TenantStatus.ACTIVE, slug: `mt-fondo-${suffix}`, nombre: `MT fondo ${suffix}` } });
  const asset = await prisma.tenantBrandingAsset.create({
    data: { tenantId: tenant.id, sha256: `sha-fondo-${suffix}`, mimeType: 'image/png', bytes: solidColorPng1x1(1, 2, 3), byteLength: 1 },
  });
  await prisma.tenantBranding.create({
    data: {
      tenantId: tenant.id, primaryColor: '#111111', accentColor: '#222222', secondaryColor: '#111111',
      logoAssetId: asset.id, logoPngAssetId: asset.id, logoFondoActivo: false, logoFondoColor: '#FFFFFF',
    },
  });

  try {
    // Fondo apagado: el correo queda igual que hoy, logo directo sobre el header, sin recuadro.
    const offResponse = await previewMailTemplate(
      req(`http://localhost/api/platform/institutions/${tenant.id}/mail-templates/preview`, 'POST', token, { template: 'ACTIVATION', ...VALID_FIELDS }),
      { params: Promise.resolve({ id: tenant.id }) },
    );
    assert.equal(offResponse.status, 200);
    const offBody = await offResponse.json();
    assert.match(offBody.data.html, /<img[^>]+style="display:block/);

    // Fondo encendido: el logo va en un recuadro armado con tabla + estilos en
    // linea (no con una clase del <style> del head), pintado con logoFondoColor.
    await prisma.tenantBranding.update({ where: { tenantId: tenant.id }, data: { logoFondoActivo: true, logoFondoColor: '#FFEEDD' } });
    const onResponse = await previewMailTemplate(
      req(`http://localhost/api/platform/institutions/${tenant.id}/mail-templates/preview`, 'POST', token, { template: 'ACTIVATION', ...VALID_FIELDS }),
      { params: Promise.resolve({ id: tenant.id }) },
    );
    assert.equal(onResponse.status, 200);
    const onBody = await onResponse.json();
    assert.match(onBody.data.html, /<table/);
    assert.match(onBody.data.html, /#FFEEDD/);
  } finally {
    await prisma.tenantBranding.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.tenantBrandingAsset.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.tenant.delete({ where: { id: tenant.id } });
    await prisma.usuario.delete({ where: { id: superUser.id } });
  }
});

test('RF046: las variables se escapan — un nombre con HTML no se renderiza como markup', async () => {
  const suffix = `${Date.now()}-${process.pid}`;
  const tenant = await prisma.tenant.create({ data: { status: TenantStatus.ACTIVE, slug: `mt-esc-${suffix}`, nombre: `MT escape ${suffix}` } });
  const maliciousNombre = '<img src=x onerror=alert(1)>';
  const user = await prisma.usuario.create({
    data: {
      tenantId: tenant.id, email: `mt-esc-user-${suffix}@example.test`, rol: RolUsuario.SOPORTE_TECNICO,
      nombre: maliciousNombre, rut: `mte-${suffix}`, telefono: '1', accountState: UserAccountState.ACTIVE, emailVerificado: true,
    },
  });
  await prisma.tenantMailTemplate.create({
    data: {
      tenantId: tenant.id,
      template: AuthMailTemplate.ACTIVATION,
      subject: 'Hola',
      greeting: 'Hola {{nombre}},',
      body: 'Bienvenido {{nombre}}.',
      buttonText: 'Entrar',
      footer: 'Fin',
    },
  });

  const spy = spyOnSendMail();
  try {
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
    const delivery = await prisma.$transaction((tx) => materializeAuthMail(tx, {
      commandId: randomUUID(),
      template: AuthMailTemplate.ACTIVATION,
      recipient: user.email,
      token: randomBytes(32).toString('hex'),
      expiresAt,
      tenantId: tenant.id,
      recipientNombre: user.nombre,
      recipientRol: user.rol,
    }));
    await authMailAdapter.send({
      deliveryId: delivery.id, template: AuthMailTemplate.ACTIVATION, recipient: user.email,
      token: 'esc-token', expiresAt, mailContentSnapshot: delivery.mailContentSnapshot,
    });
    assert.equal(spy.calls.length, 1);
    assert.ok(!spy.calls[0].html.includes('<img src=x onerror=alert(1)>'), 'el HTML enviado no debe contener el tag crudo');
    assert.match(spy.calls[0].html, /&lt;img/);
  } finally {
    spy.restore();
    await prisma.authMailDelivery.deleteMany({ where: { recipient: user.email } });
    await prisma.tenantMailTemplate.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.usuario.delete({ where: { id: user.id } });
    await prisma.tenant.delete({ where: { id: tenant.id } });
  }
});

test('RF046: congelado al encolar — reintentar el envio no cambia el texto aunque la plantilla se edite entremedio', async () => {
  const suffix = `${Date.now()}-${process.pid}`;
  const tenant = await prisma.tenant.create({ data: { status: TenantStatus.ACTIVE, slug: `mt-freeze-${suffix}`, nombre: `MT freeze ${suffix}` } });
  const user = await prisma.usuario.create({
    data: {
      tenantId: tenant.id, email: `mt-freeze-user-${suffix}@example.test`, rol: RolUsuario.SOPORTE_TECNICO,
      nombre: 'Freeze User', rut: `mtf-${suffix}`, telefono: '1', accountState: UserAccountState.ACTIVE, emailVerificado: true,
    },
  });
  const v1 = await prisma.tenantMailTemplate.create({
    data: {
      tenantId: tenant.id, template: AuthMailTemplate.ACTIVATION,
      subject: 'Version 1', greeting: 'Hola {{nombre}}', body: 'Texto version 1', buttonText: 'Entrar', footer: 'Fin v1',
    },
  });
  assert.equal(v1.version, 1);

  const spy = spyOnSendMail();
  try {
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
    const delivery = await prisma.$transaction((tx) => materializeAuthMail(tx, {
      commandId: randomUUID(),
      template: AuthMailTemplate.ACTIVATION,
      recipient: user.email,
      token: randomBytes(32).toString('hex'),
      expiresAt,
      tenantId: tenant.id,
      recipientNombre: user.nombre,
    }));
    const snapshot = delivery.mailContentSnapshot as Record<string, unknown>;
    assert.equal(snapshot.templateVersion, 1);
    assert.equal(snapshot.subject, 'Version 1');

    // El admin edita la plantilla DESPUES de encolar, antes de que el worker la envie.
    await prisma.tenantMailTemplate.update({
      where: { id: v1.id },
      data: { subject: 'Version 2 (editada)', body: 'Texto version 2', version: { increment: 1 } },
    });

    // El envio (o un reintento del worker) usa el contenido ya congelado al encolar, no la version 2.
    await authMailAdapter.send({
      deliveryId: delivery.id, template: AuthMailTemplate.ACTIVATION, recipient: user.email,
      token: 'freeze-token', expiresAt, mailContentSnapshot: delivery.mailContentSnapshot,
    });
    assert.equal(spy.calls.length, 1);
    assert.equal(spy.calls[0].subject, 'Version 1');
    assert.doesNotMatch(spy.calls[0].subject, /Version 2/);
  } finally {
    spy.restore();
    await prisma.authMailDelivery.deleteMany({ where: { recipient: user.email } });
    await prisma.tenantMailTemplate.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.usuario.delete({ where: { id: user.id } });
    await prisma.tenant.delete({ where: { id: tenant.id } });
  }
});

test('RF046: helpers de variables — extraccion y sustitucion limpian saltos de linea', () => {
  assert.deepEqual(extractVariables('Hola {{nombre}}, bienvenido a {{institucion}}').sort(), ['institucion', 'nombre']);
  assert.equal(
    substituteVariables('Hola {{nombre}}', { nombre: 'Línea 1\nLínea 2' }),
    'Hola Línea 1 Línea 2',
  );
  assert.equal(substituteVariables('{{desconocida}}', {}), '{{desconocida}}');
});

test('RF046: hallazgo de revision — separadores de linea Unicode (U+2028/U+2029/U+0085), no solo \\r\\n', () => {
  // U+2028 LINE SEPARATOR, U+2029 PARAGRAPH SEPARATOR, U+0085 NEL: ninguno es \r ni \n,
  // pero los tres deben tratarse igual que un salto de linea literal.
  for (const char of ['\r', '\n', ' ', ' ', '\u0085']) {
    assert.ok(hasLineBreakOrControlChar(`Hola${char}Mundo`), `debe detectar U+${char.codePointAt(0)!.toString(16)}`);
  }
  assert.ok(!hasLineBreakOrControlChar('Hola Mundo, sin separadores raros ñ é'));

  assert.equal(substituteVariables('{{nombre}}', { nombre: `Línea 1${' '}Línea 2` }), 'Línea 1 Línea 2');
  assert.equal(substituteVariables('{{nombre}}', { nombre: `Línea 1${'\u0085'}Línea 2` }), 'Línea 1 Línea 2');
});

test('RF046: hallazgo de revision — el asunto con separador Unicode se rechaza igual que un salto de linea literal', async () => {
  const suffix = `${Date.now()}-${process.pid}`;
  const { token, user: superUser } = await createSuperadmin(suffix);
  const tenant = await prisma.tenant.create({ data: { status: TenantStatus.ACTIVE, slug: `mt-u2028-${suffix}`, nombre: `MT u2028 ${suffix}` } });

  try {
    for (const char of [' ', ' ', '\u0085']) {
      const response = await putMailTemplate(
        req(`http://localhost/api/platform/institutions/${tenant.id}/mail-templates`, 'PUT', token, {
          template: 'ACTIVATION', expectedTemplateVersion: null, ...VALID_FIELDS, subject: `Hola${char}Mundo`,
        }),
        { params: Promise.resolve({ id: tenant.id }) },
      );
      assert.equal(response.status, 400, `U+${char.codePointAt(0)!.toString(16)} debe ser rechazado`);
    }
  } finally {
    await prisma.tenant.delete({ where: { id: tenant.id } });
    await prisma.usuario.delete({ where: { id: superUser.id } });
  }
});

test('RF046: hallazgo de revision — una fila PENDING sin snapshot (p. ej. previa a la migracion) cae al camino viejo aunque el tenant ya tenga plantilla', async () => {
  const suffix = `${Date.now()}-${process.pid}`;
  const tenant = await prisma.tenant.create({ data: { status: TenantStatus.ACTIVE, slug: `mt-legacy-${suffix}`, nombre: `MT legacy ${suffix}` } });
  const user = await prisma.usuario.create({
    data: {
      tenantId: tenant.id, email: `mt-legacy-user-${suffix}@example.test`, rol: RolUsuario.SOPORTE_TECNICO,
      nombre: 'Legacy User', rut: `mtl-${suffix}`, telefono: '1', accountState: UserAccountState.ACTIVE, emailVerificado: true,
    },
  });
  // El tenant YA tiene plantilla propia al momento de despachar...
  await prisma.tenantMailTemplate.create({
    data: {
      tenantId: tenant.id, template: AuthMailTemplate.ACTIVATION,
      subject: 'Plantilla nueva', greeting: 'Hola {{nombre}}', body: 'Texto nuevo', buttonText: 'Entrar', footer: 'Fin',
    },
  });

  const spy = spyOnSendMail();
  try {
    // ...pero esta fila simula una PENDING creada antes de la migracion aditiva: nunca
    // paso por materializeAuthMail, asi que mailContentSnapshot quedo null por defecto.
    const legacyDelivery = await prisma.authMailDelivery.create({
      data: {
        commandId: randomUUID(), template: AuthMailTemplate.ACTIVATION, recipient: user.email,
        tokenCiphertext: null, keyGeneration: 1, expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      },
    });
    assert.equal(legacyDelivery.mailContentSnapshot, null);

    await authMailAdapter.send({
      deliveryId: legacyDelivery.id, template: AuthMailTemplate.ACTIVATION, recipient: user.email,
      token: 'legacy-token', expiresAt: legacyDelivery.expiresAt, mailContentSnapshot: legacyDelivery.mailContentSnapshot,
    });
    assert.equal(spy.calls.length, 1);
    // Camino viejo: asunto y color fijos de siempre, nunca el texto/branding de la plantilla nueva.
    assert.equal(spy.calls[0].subject, '¡Activa tu cuenta en el Sistema de Control de Fallas!');
    assert.doesNotMatch(spy.calls[0].subject, /Plantilla nueva/);
    assert.match(spy.calls[0].html, /#1D3A6B/);
  } finally {
    spy.restore();
    await prisma.authMailDelivery.deleteMany({ where: { recipient: user.email } });
    await prisma.tenantMailTemplate.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.usuario.delete({ where: { id: user.id } });
    await prisma.tenant.delete({ where: { id: tenant.id } });
  }
});

test('RF046: hallazgo de revision — el guard dual rechaza SOPORTE_TECNICO y DESKTOP_CREDENTIAL con 403', () => {
  const supportPrincipal: AuthenticatedPrincipal = {
    kind: 'USER', id: 'support-1', tenantId: 'tenant-1', tenantAccessEpoch: 0,
    role: RolUsuario.SOPORTE_TECNICO, authEpoch: 0, sessionId: 'session-1', expiresAt: new Date(Date.now() + 3600_000), email: 'support@example.test',
  };
  assert.throws(
    () => requirePlatformOrTenantAdmin(supportPrincipal, 'tenant-1'),
    (error: unknown) => error instanceof ApiError && error.status === 403,
  );

  const desktopPrincipal: AuthenticatedPrincipal = {
    kind: 'DESKTOP_CREDENTIAL', id: 'credential-1', tenantId: 'tenant-1', tenantAccessEpoch: 0,
    role: 'DESKTOP_CREDENTIAL', authEpoch: 0, sessionId: 'session-2', expiresAt: new Date(Date.now() + 3600_000), username: 'desktop-1',
  };
  assert.throws(
    () => requirePlatformOrTenantAdmin(desktopPrincipal, 'tenant-1'),
    (error: unknown) => error instanceof ApiError && error.status === 403,
  );
});
