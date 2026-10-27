import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { config as loadEnv } from 'dotenv';
import { crc32, deflateSync } from 'node:zlib';

const testDir = path.dirname(fileURLToPath(import.meta.url));
loadEnv({ path: path.resolve(testDir, '../.env.local') });
loadEnv({ path: path.resolve(testDir, '../.env') });

import { RolUsuario, TenantStatus, UserAccountState } from '@prisma/client';
import { NextRequest } from 'next/server';
import { issueAccessSession } from '../src/lib/auth/session';
import { prisma } from '../src/lib/prisma';
import { solidColorPng1x1 } from '../../../packages/realtime-server/src/branding-seed-assets';
import { PUT as publishBrandingRoute } from '../src/app/api/platform/institutions/[id]/branding/route';
import { GET as publicBrandingRoute } from '../src/app/api/public/institutions/[slug]/branding/route';
import { GET as publicAssetRoute } from '../src/app/api/public/branding-assets/[assetId]/route';

async function createSuperadmin(suffix: string) {
  const user = await prisma.usuario.create({
    data: {
      tenantId: null,
      email: `superadmin-${suffix}@example.test`,
      rol: RolUsuario.SUPERADMIN,
      nombre: 'Super',
      apellido: 'Admin',
      rut: `sa-${suffix}`,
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

function pngFile(bytes: Uint8Array, name = 'logo.png') {
  return new File([new Uint8Array(bytes)], name, { type: 'image/png' });
}

function svgFile(markup = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 4"><rect width="4" height="4" fill="#1D3A6B"/></svg>') {
  return new File([new TextEncoder().encode(markup)], 'logo.svg', { type: 'image/svg+xml' });
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function pngChunk(type: string, data: Buffer): Buffer {
  const typeBuffer = Buffer.from(type, 'ascii');
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])) >>> 0, 0);
  return Buffer.concat([length, typeBuffer, data, crc]);
}

/** PNG real válido de width x height (truecolor, sin interlace) — para probar el límite de dimensiones sin depender de una libreria de imagenes. */
function solidColorPngSized(width: number, height: number, r: number, g: number, b: number): Uint8Array {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // color type: truecolor
  ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const rowBytes = 1 + width * 3;
  const raw = Buffer.alloc(rowBytes * height);
  for (let y = 0; y < height; y++) {
    const base = y * rowBytes;
    raw[base] = 0; // filter: none
    for (let x = 0; x < width; x++) {
      raw[base + 1 + x * 3] = r;
      raw[base + 1 + x * 3 + 1] = g;
      raw[base + 1 + x * 3 + 2] = b;
    }
  }
  const idat = deflateSync(raw);
  return new Uint8Array(Buffer.concat([PNG_SIGNATURE, pngChunk('IHDR', ihdr), pngChunk('IDAT', idat), pngChunk('IEND', Buffer.alloc(0))]));
}

/** PNG con dimensiones declaradas chicas pero con el IDAT que se le pida — para armar una bomba de descompresion o basura que no es deflate. */
function pngWithCustomIdat(width: number, height: number, idat: Buffer): Uint8Array {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return new Uint8Array(Buffer.concat([PNG_SIGNATURE, pngChunk('IHDR', ihdr), pngChunk('IDAT', idat), pngChunk('IEND', Buffer.alloc(0))]));
}

test('publish/dedupe/version-conflict/oversize/svg-sanitization/secondary-color for PUT branding', async () => {
  const suffix = `${Date.now()}-${process.pid}`;
  const { token } = await createSuperadmin(suffix);
  const tenant = await prisma.tenant.create({
    data: { status: TenantStatus.ACTIVE, slug: `branding-${suffix}`, nombre: `Branding tenant ${suffix}` },
  });

  const logoBytes = solidColorPng1x1(10, 20, 30);

  try {
    // Create (expectedBrandingVersion null)
    const createForm = new FormData();
    createForm.set('expectedBrandingVersion', '');
    createForm.set('primaryColor', '#112233');
    createForm.set('accentColor', '#445566');
    createForm.set('logo', pngFile(logoBytes));
    const createResponse = await publishBrandingRoute(publishRequest(tenant.id, token, createForm), { params: Promise.resolve({ id: tenant.id }) });
    assert.equal(createResponse.status, 200);
    const created = await createResponse.json();
    assert.equal(created.data.version, 1);
    assert.equal(created.data.secondaryColor, '#112233', 'sin secondaryColor, por defecto igual al primario');
    assert.equal(created.data.logoFondoActivo, false, 'sin logoFondoActivo, por defecto apagado');
    assert.equal(created.data.logoFondoColor, '#FFFFFF', 'sin logoFondoColor, por defecto blanco');
    assert.ok(created.data.logoAssetId);
    const firstAssetId = created.data.logoAssetId;

    // Stale version -> conflict
    const staleForm = new FormData();
    staleForm.set('expectedBrandingVersion', '');
    staleForm.set('primaryColor', '#000000');
    staleForm.set('accentColor', '#ffffff');
    const staleResponse = await publishBrandingRoute(publishRequest(tenant.id, token, staleForm), { params: Promise.resolve({ id: tenant.id }) });
    assert.equal(staleResponse.status, 409);
    const staleBody = await staleResponse.json();
    assert.equal(staleBody.error.code, 'BRANDING_VERSION_CONFLICT');

    // Republish same logo bytes with correct version -> dedupe reuses asset, version increments
    const republishForm = new FormData();
    republishForm.set('expectedBrandingVersion', '1');
    republishForm.set('primaryColor', '#654321');
    republishForm.set('accentColor', '#123456');
    republishForm.set('secondaryColor', '#abcdef');
    republishForm.set('logo', pngFile(logoBytes));
    const republishResponse = await publishBrandingRoute(publishRequest(tenant.id, token, republishForm), { params: Promise.resolve({ id: tenant.id }) });
    assert.equal(republishResponse.status, 200);
    const republished = await republishResponse.json();
    assert.equal(republished.data.version, 2);
    assert.equal(republished.data.secondaryColor, '#abcdef');
    assert.equal(republished.data.logoAssetId, firstAssetId, 'same logo hash must dedupe to the existing asset');

    const assetCount = await prisma.tenantBrandingAsset.count({ where: { tenantId: tenant.id } });
    assert.equal(assetCount, 1, 'no duplicate asset row for an already-known hash');

    // SVG accepted but sanitized: scripts/handlers never reach storage or the served bytes
    const svgForm = new FormData();
    svgForm.set('expectedBrandingVersion', '2');
    svgForm.set('primaryColor', '#111111');
    svgForm.set('accentColor', '#222222');
    svgForm.set('logo', new File([new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 4" onload="alert(1)"><script>alert(1)</script><rect width="4" height="4" fill="#1D3A6B"/></svg>')], 'logo.svg', { type: 'image/svg+xml' }));
    // Logo no-PNG: la ruta exige la variante rasterizada en el navegador (ticket logo-png-branding).
    svgForm.set('logoPng', pngFile(solidColorPng1x1(29, 58, 107), 'logo-variant.png'));
    const svgResponse = await publishBrandingRoute(publishRequest(tenant.id, token, svgForm), { params: Promise.resolve({ id: tenant.id }) });
    assert.equal(svgResponse.status, 200);
    const svgSaved = await svgResponse.json();
    assert.equal(svgSaved.data.secondaryColor, '#111111');
    assert.ok(svgSaved.data.logoPngAssetId);
    assert.notEqual(svgSaved.data.logoPngAssetId, svgSaved.data.logoAssetId);
    const svgAsset = await prisma.tenantBrandingAsset.findUniqueOrThrow({ where: { id: svgSaved.data.logoAssetId } });
    assert.equal(svgAsset.mimeType, 'image/svg+xml');
    const storedSvg = Buffer.from(svgAsset.bytes).toString('utf8');
    assert.ok(!/script|alert|onload/.test(storedSvg), `SVG almacenado debe estar saneado: ${storedSvg}`);
    assert.ok(storedSvg.includes('<rect'));
    const svgServed = await publicAssetRoute(new NextRequest(`http://localhost/api/public/branding-assets/${svgAsset.id}`), { params: Promise.resolve({ assetId: svgAsset.id }) });
    assert.equal(svgServed.status, 200);
    assert.equal(svgServed.headers.get('content-type'), 'image/svg+xml');
    assert.match(svgServed.headers.get('content-security-policy') ?? '', /default-src 'none'/);

    // Non-image content (e.g. HTML) is still rejected
    const htmlForm = new FormData();
    htmlForm.set('expectedBrandingVersion', '3');
    htmlForm.set('primaryColor', '#111111');
    htmlForm.set('accentColor', '#222222');
    htmlForm.set('logo', new File([new TextEncoder().encode('<html><script>alert(1)</script></html>')], 'logo.png', { type: 'image/png' }));
    const htmlResponse = await publishBrandingRoute(publishRequest(tenant.id, token, htmlForm), { params: Promise.resolve({ id: tenant.id }) });
    assert.equal(htmlResponse.status, 400);

    // Oversized logo rejected
    const oversized = Buffer.concat([logoBytes, Buffer.alloc(513 * 1024, 0)]);
    const oversizeForm = new FormData();
    oversizeForm.set('expectedBrandingVersion', '3');
    oversizeForm.set('primaryColor', '#111111');
    oversizeForm.set('accentColor', '#222222');
    oversizeForm.set('logo', pngFile(oversized));
    const oversizeResponse = await publishBrandingRoute(publishRequest(tenant.id, token, oversizeForm), { params: Promise.resolve({ id: tenant.id }) });
    assert.equal(oversizeResponse.status, 400);
  } finally {
    await prisma.platformAuditLog.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.tenantBranding.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.tenantBrandingAsset.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.tenant.delete({ where: { id: tenant.id } });
    await prisma.usuario.delete({ where: { id: (await prisma.usuario.findFirstOrThrow({ where: { email: `superadmin-${suffix}@example.test` } })).id } });
  }
});

test('fondo del logo (ticket fondo-logo-branding): valida el hex, guarda con el draft/publish y respeta el CAS', async () => {
  const suffix = `${Date.now()}-${process.pid}`;
  const { token } = await createSuperadmin(suffix);
  const tenant = await prisma.tenant.create({
    data: { status: TenantStatus.ACTIVE, slug: `fondo-logo-${suffix}`, nombre: `Fondo logo tenant ${suffix}` },
  });

  try {
    // Hex inválido para logoFondoColor se rechaza igual que los otros colores.
    const invalidForm = new FormData();
    invalidForm.set('expectedBrandingVersion', '');
    invalidForm.set('primaryColor', '#111111');
    invalidForm.set('accentColor', '#222222');
    invalidForm.set('logoFondoActivo', 'true');
    invalidForm.set('logoFondoColor', 'not-a-hex');
    const invalidResponse = await publishBrandingRoute(publishRequest(tenant.id, token, invalidForm), { params: Promise.resolve({ id: tenant.id }) });
    assert.equal(invalidResponse.status, 400);

    // Valor no booleano para logoFondoActivo se rechaza.
    const invalidBoolForm = new FormData();
    invalidBoolForm.set('expectedBrandingVersion', '');
    invalidBoolForm.set('primaryColor', '#111111');
    invalidBoolForm.set('accentColor', '#222222');
    invalidBoolForm.set('logoFondoActivo', 'si');
    const invalidBoolResponse = await publishBrandingRoute(publishRequest(tenant.id, token, invalidBoolForm), { params: Promise.resolve({ id: tenant.id }) });
    assert.equal(invalidBoolResponse.status, 400);

    // Publica con el fondo encendido y un color propio: se guarda igual que los demás campos, con su CAS.
    const onForm = new FormData();
    onForm.set('expectedBrandingVersion', '');
    onForm.set('primaryColor', '#DC2626');
    onForm.set('accentColor', '#1F2937');
    onForm.set('logoFondoActivo', 'true');
    onForm.set('logoFondoColor', '#F8FAFC');
    const onResponse = await publishBrandingRoute(publishRequest(tenant.id, token, onForm), { params: Promise.resolve({ id: tenant.id }) });
    assert.equal(onResponse.status, 200);
    const onSaved = await onResponse.json();
    assert.equal(onSaved.data.version, 1);
    assert.equal(onSaved.data.logoFondoActivo, true);
    assert.equal(onSaved.data.logoFondoColor, '#F8FAFC');

    // CAS por versión: una version vieja se rechaza igual que para los otros campos.
    const staleForm = new FormData();
    staleForm.set('expectedBrandingVersion', '');
    staleForm.set('primaryColor', '#000000');
    staleForm.set('accentColor', '#ffffff');
    staleForm.set('logoFondoActivo', 'false');
    const staleResponse = await publishBrandingRoute(publishRequest(tenant.id, token, staleForm), { params: Promise.resolve({ id: tenant.id }) });
    assert.equal(staleResponse.status, 409);

    // Republicar con la version correcta y el fondo apagado, sin mandar
    // logoFondoColor: a diferencia de los otros colores, el campo ausente
    // conserva lo ya guardado (deuda del ticket anterior) en vez de caer a
    // '#FFFFFF' — el toggle y el color son independientes.
    const offForm = new FormData();
    offForm.set('expectedBrandingVersion', '1');
    offForm.set('primaryColor', '#DC2626');
    offForm.set('accentColor', '#1F2937');
    offForm.set('logoFondoActivo', 'false');
    const offResponse = await publishBrandingRoute(publishRequest(tenant.id, token, offForm), { params: Promise.resolve({ id: tenant.id }) });
    assert.equal(offResponse.status, 200);
    const offSaved = await offResponse.json();
    assert.equal(offSaved.data.version, 2);
    assert.equal(offSaved.data.logoFondoActivo, false);
    assert.equal(offSaved.data.logoFondoColor, '#F8FAFC', 'logoFondoColor ausente conserva lo ya publicado');

    const auditLog = await prisma.platformAuditLog.findFirstOrThrow({ where: { tenantId: tenant.id }, orderBy: { createdAt: 'desc' } });
    const after = auditLog.afterSnapshot as Record<string, unknown>;
    assert.equal(after.logoFondoActivo, false, 'el audit log debe reflejar el fondo');

    // Republicar sin mandar NINGUNO de los dos campos: ambos conservan lo ya
    // publicado (true/#F8FAFC de más arriba... en este punto false/#F8FAFC),
    // no caen a los defaults de un tenant nuevo.
    const omittedForm = new FormData();
    omittedForm.set('expectedBrandingVersion', '2');
    omittedForm.set('primaryColor', '#DC2626');
    omittedForm.set('accentColor', '#1F2937');
    const omittedResponse = await publishBrandingRoute(publishRequest(tenant.id, token, omittedForm), { params: Promise.resolve({ id: tenant.id }) });
    assert.equal(omittedResponse.status, 200);
    const omittedSaved = await omittedResponse.json();
    assert.equal(omittedSaved.data.version, 3);
    assert.equal(omittedSaved.data.logoFondoActivo, false, 'logoFondoActivo ausente conserva lo ya publicado');
    assert.equal(omittedSaved.data.logoFondoColor, '#F8FAFC', 'logoFondoColor ausente conserva lo ya publicado');
  } finally {
    await prisma.platformAuditLog.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.tenantBranding.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.tenantBrandingAsset.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.tenant.delete({ where: { id: tenant.id } });
    await prisma.usuario.deleteMany({ where: { email: `superadmin-${suffix}@example.test` } });
  }
});

test('fondo del logo: una institución publicada antes de este ticket (sin los campos) sigue funcionando igual, con el fondo apagado', async () => {
  const suffix = `${Date.now()}-${process.pid}`;
  // Simula una fila insertada antes de que existieran estas columnas: nunca pasa
  // por la ruta (que siempre las setea), así que se crea directo con Prisma
  // omitiéndolas — toma los defaults de la migración aditiva.
  const tenant = await prisma.tenant.create({
    data: { status: TenantStatus.ACTIVE, slug: `legacy-fondo-${suffix}`, nombre: `Legacy fondo ${suffix}` },
  });
  await prisma.tenantBranding.create({
    data: { tenantId: tenant.id, primaryColor: '#DC2626', accentColor: '#1F2937', secondaryColor: '#DC2626' },
  });

  try {
    const response = await publicBrandingRoute(new NextRequest(`http://localhost/api/public/institutions/${tenant.slug}/branding`), { params: Promise.resolve({ slug: tenant.slug }) });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.data.logoFondoActivo, false);
    assert.equal(body.data.logoFondoColor, '#FFFFFF');
    // Tamaño/padding/redondeo (ticket branding-logo-botones): defaults de la
    // migración aditiva, reproducen exactamente el aspecto de siempre en la
    // web (el único cambio a propósito es el default de escritorio).
    assert.equal(body.data.logoPadding, 6);
    assert.equal(body.data.logoRadiusPercent, 30);
    assert.equal(body.data.logoSizeWeb, 32);
    assert.equal(body.data.logoSizeDesktop, 48);
  } finally {
    await prisma.tenantBranding.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.tenant.delete({ where: { id: tenant.id } });
  }
});

test('tamaño/padding/redondeo del logo (ticket branding-logo-botones): valida rangos, guarda con el draft/publish y respeta el CAS', async () => {
  const suffix = `${Date.now()}-${process.pid}`;
  const { token } = await createSuperadmin(suffix);
  const tenant = await prisma.tenant.create({
    data: { status: TenantStatus.ACTIVE, slug: `logo-size-${suffix}`, nombre: `Logo size tenant ${suffix}` },
  });

  try {
    // No es un entero -> rechazado.
    const nonIntForm = new FormData();
    nonIntForm.set('expectedBrandingVersion', '');
    nonIntForm.set('primaryColor', '#111111');
    nonIntForm.set('accentColor', '#222222');
    nonIntForm.set('logoPadding', '3.5');
    const nonIntResponse = await publishBrandingRoute(publishRequest(tenant.id, token, nonIntForm), { params: Promise.resolve({ id: tenant.id }) });
    assert.equal(nonIntResponse.status, 400);

    // Fuera de rango (por campo) -> rechazado.
    const outOfRangeCases: Array<[string, string]> = [
      ['logoPadding', '33'],
      ['logoRadiusPercent', '101'],
      ['logoRadiusPercent', '-1'],
      ['logoSizeWeb', '15'],
      ['logoSizeWeb', '97'],
      ['logoSizeDesktop', '121'],
    ];
    for (const [field, value] of outOfRangeCases) {
      const form = new FormData();
      form.set('expectedBrandingVersion', '');
      form.set('primaryColor', '#111111');
      form.set('accentColor', '#222222');
      form.set(field, value);
      const response = await publishBrandingRoute(publishRequest(tenant.id, token, form), { params: Promise.resolve({ id: tenant.id }) });
      assert.equal(response.status, 400, `${field}=${value} debería rechazarse`);
    }

    // Publica con valores propios dentro de rango: se guardan igual que los demás campos.
    const onForm = new FormData();
    onForm.set('expectedBrandingVersion', '');
    onForm.set('primaryColor', '#DC2626');
    onForm.set('accentColor', '#1F2937');
    onForm.set('logoPadding', '10');
    onForm.set('logoRadiusPercent', '50');
    onForm.set('logoSizeWeb', '40');
    onForm.set('logoSizeDesktop', '60');
    const onResponse = await publishBrandingRoute(publishRequest(tenant.id, token, onForm), { params: Promise.resolve({ id: tenant.id }) });
    assert.equal(onResponse.status, 200);
    const onSaved = await onResponse.json();
    assert.equal(onSaved.data.version, 1);
    assert.equal(onSaved.data.logoPadding, 10);
    assert.equal(onSaved.data.logoRadiusPercent, 50);
    assert.equal(onSaved.data.logoSizeWeb, 40);
    assert.equal(onSaved.data.logoSizeDesktop, 60);

    // CAS por versión.
    const staleForm = new FormData();
    staleForm.set('expectedBrandingVersion', '');
    staleForm.set('primaryColor', '#000000');
    staleForm.set('accentColor', '#ffffff');
    const staleResponse = await publishBrandingRoute(publishRequest(tenant.id, token, staleForm), { params: Promise.resolve({ id: tenant.id }) });
    assert.equal(staleResponse.status, 409);

    // Republicar sin mandar ninguno de los 4 campos: conservan lo ya publicado, no caen a los defaults de un tenant nuevo.
    const omittedForm = new FormData();
    omittedForm.set('expectedBrandingVersion', '1');
    omittedForm.set('primaryColor', '#DC2626');
    omittedForm.set('accentColor', '#1F2937');
    const omittedResponse = await publishBrandingRoute(publishRequest(tenant.id, token, omittedForm), { params: Promise.resolve({ id: tenant.id }) });
    assert.equal(omittedResponse.status, 200);
    const omittedSaved = await omittedResponse.json();
    assert.equal(omittedSaved.data.version, 2);
    assert.equal(omittedSaved.data.logoPadding, 10, 'logoPadding ausente conserva lo ya publicado');
    assert.equal(omittedSaved.data.logoRadiusPercent, 50, 'logoRadiusPercent ausente conserva lo ya publicado');
    assert.equal(omittedSaved.data.logoSizeWeb, 40, 'logoSizeWeb ausente conserva lo ya publicado');
    assert.equal(omittedSaved.data.logoSizeDesktop, 60, 'logoSizeDesktop ausente conserva lo ya publicado');

    const auditLog = await prisma.platformAuditLog.findFirstOrThrow({ where: { tenantId: tenant.id }, orderBy: { createdAt: 'desc' } });
    const after = auditLog.afterSnapshot as Record<string, unknown>;
    assert.equal(after.logoPadding, 10, 'el audit log debe reflejar el padding');
  } finally {
    await prisma.platformAuditLog.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.tenantBranding.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.tenantBrandingAsset.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.tenant.delete({ where: { id: tenant.id } });
    await prisma.usuario.deleteMany({ where: { email: `superadmin-${suffix}@example.test` } });
  }
});

test('public branding endpoint: ACTIVE/SUSPENDED expose branding, PREPARATION/ARCHIVED 404, ETag/304', async () => {
  const suffix = `${Date.now()}-${process.pid}`;
  const logoBytes = solidColorPng1x1(50, 60, 70);

  const makeTenant = async (status: TenantStatus, withBranding: boolean) => {
    const tenant = await prisma.tenant.create({ data: { status, slug: `pub-${status.toLowerCase()}-${suffix}`, nombre: `Pub ${status} ${suffix}` } });
    if (withBranding) {
      const asset = await prisma.tenantBrandingAsset.create({
        data: { tenantId: tenant.id, sha256: `sha-${tenant.id}`, mimeType: 'image/png', bytes: new Uint8Array(logoBytes), byteLength: logoBytes.length },
      });
      await prisma.tenantBranding.create({
        data: { tenantId: tenant.id, primaryColor: '#DC2626', accentColor: '#1F2937', secondaryColor: '#DC2626', logoFondoActivo: true, logoFondoColor: '#FFFFFF', logoAssetId: asset.id },
      });
    }
    return tenant;
  };

  const active = await makeTenant(TenantStatus.ACTIVE, true);
  const suspended = await makeTenant(TenantStatus.SUSPENDED, true);
  const preparation = await makeTenant(TenantStatus.PREPARATION, true);
  const archived = await makeTenant(TenantStatus.ARCHIVED, true);

  try {
    const activeResponse = await publicBrandingRoute(new NextRequest(`http://localhost/api/public/institutions/${active.slug}/branding`), { params: Promise.resolve({ slug: active.slug }) });
    assert.equal(activeResponse.status, 200);
    const activeBody = await activeResponse.json();
    assert.equal(activeBody.data.availability, 'AVAILABLE');
    assert.equal(activeBody.data.schemaVersion, 1);
    assert.equal(activeBody.data.brandingVersion, 1);
    assert.ok(activeBody.data.logoUrl?.startsWith('/api/public/branding-assets/'));
    assert.equal(activeBody.data.logoFondoActivo, true);
    assert.equal(activeBody.data.logoFondoColor, '#FFFFFF');
    assert.equal(activeBody.data.tenantId, undefined);
    const etag = activeResponse.headers.get('etag');
    assert.equal(etag, '"branding-1"');
    assert.match(activeResponse.headers.get('cache-control') ?? '', /private/);

    const notModified = await publicBrandingRoute(new NextRequest(`http://localhost/api/public/institutions/${active.slug}/branding`, { headers: { 'if-none-match': etag! } }), { params: Promise.resolve({ slug: active.slug }) });
    assert.equal(notModified.status, 304);

    const suspendedResponse = await publicBrandingRoute(new NextRequest(`http://localhost/api/public/institutions/${suspended.slug}/branding`), { params: Promise.resolve({ slug: suspended.slug }) });
    assert.equal(suspendedResponse.status, 200);
    const suspendedBody = await suspendedResponse.json();
    assert.equal(suspendedBody.data.availability, 'SUSPENDED');

    const preparationResponse = await publicBrandingRoute(new NextRequest(`http://localhost/api/public/institutions/${preparation.slug}/branding`), { params: Promise.resolve({ slug: preparation.slug }) });
    assert.equal(preparationResponse.status, 404);

    const archivedResponse = await publicBrandingRoute(new NextRequest(`http://localhost/api/public/institutions/${archived.slug}/branding`), { params: Promise.resolve({ slug: archived.slug }) });
    assert.equal(archivedResponse.status, 404);

    const unknownResponse = await publicBrandingRoute(new NextRequest('http://localhost/api/public/institutions/does-not-exist/branding'), { params: Promise.resolve({ slug: 'does-not-exist' }) });
    assert.equal(unknownResponse.status, 404);

    // Asset endpoint: correct MIME, nosniff, immutable cache; independent of slug.
    const assetId = activeBody.data.logoUrl.split('/').pop() as string;
    const assetResponse = await publicAssetRoute(new NextRequest(`http://localhost/api/public/branding-assets/${assetId}`), { params: Promise.resolve({ assetId }) });
    assert.equal(assetResponse.status, 200);
    assert.equal(assetResponse.headers.get('content-type'), 'image/png');
    assert.equal(assetResponse.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(assetResponse.headers.get('cache-control'), 'public, max-age=31536000, immutable');
    const assetBytes = Buffer.from(await assetResponse.arrayBuffer());
    assert.deepEqual(new Uint8Array(assetBytes), logoBytes);

    // Slug change must not invalidate the already-resolved asset URL.
    await prisma.tenant.update({ where: { id: active.id }, data: { slug: `${active.slug}-renamed` } });
    const assetAfterRename = await publicAssetRoute(new NextRequest(`http://localhost/api/public/branding-assets/${assetId}`), { params: Promise.resolve({ assetId }) });
    assert.equal(assetAfterRename.status, 200);
  } finally {
    for (const tenant of [active, suspended, preparation, archived]) {
      await prisma.tenantBranding.deleteMany({ where: { tenantId: tenant.id } });
      await prisma.tenantBrandingAsset.deleteMany({ where: { tenantId: tenant.id } });
      await prisma.tenant.delete({ where: { id: tenant.id } });
    }
  }
});

test('unknown branding asset id returns 404', async () => {
  const response = await publicAssetRoute(new NextRequest('http://localhost/api/public/branding-assets/does-not-exist'), { params: Promise.resolve({ assetId: 'does-not-exist' }) });
  assert.equal(response.status, 404);
});

test('variante PNG del logo: logo ya PNG es su propia variante, sin duplicar el asset', async () => {
  const suffix = `${Date.now()}-${process.pid}`;
  const { token } = await createSuperadmin(suffix);
  const tenant = await prisma.tenant.create({ data: { status: TenantStatus.ACTIVE, slug: `pngvar-${suffix}`, nombre: `PNG variant ${suffix}` } });
  const logoBytes = solidColorPng1x1(5, 6, 7);

  try {
    const form = new FormData();
    form.set('expectedBrandingVersion', '');
    form.set('primaryColor', '#112233');
    form.set('accentColor', '#445566');
    form.set('logo', pngFile(logoBytes));
    const response = await publishBrandingRoute(publishRequest(tenant.id, token, form), { params: Promise.resolve({ id: tenant.id }) });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.ok(body.data.logoAssetId);
    assert.equal(body.data.logoPngAssetId, body.data.logoAssetId, 'un logo ya PNG debe ser su propia variante');

    const assetCount = await prisma.tenantBrandingAsset.count({ where: { tenantId: tenant.id } });
    assert.equal(assetCount, 1, 'no se duplica el asset cuando el logo original ya es PNG');
  } finally {
    await prisma.platformAuditLog.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.tenantBranding.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.tenantBrandingAsset.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.tenant.delete({ where: { id: tenant.id } });
    await prisma.usuario.deleteMany({ where: { email: `superadmin-${suffix}@example.test` } });
  }
});

test('variante PNG del logo: SVG sin variante se rechaza; con variante quedan dos assets y el PUT la valida', async () => {
  const suffix = `${Date.now()}-${process.pid}`;
  const { token } = await createSuperadmin(suffix);
  const tenant = await prisma.tenant.create({ data: { status: TenantStatus.ACTIVE, slug: `pngvar2-${suffix}`, nombre: `PNG variant 2 ${suffix}` } });

  try {
    // Logo no-PNG sin la variante: la ruta la exige (si no, el PDF/correo quedarian
    // mostrando una variante vieja que ya no corresponde al logo que se esta publicando).
    const sinVarianteForm = new FormData();
    sinVarianteForm.set('expectedBrandingVersion', '');
    sinVarianteForm.set('primaryColor', '#111111');
    sinVarianteForm.set('accentColor', '#222222');
    sinVarianteForm.set('logo', svgFile());
    const sinVarianteResponse = await publishBrandingRoute(publishRequest(tenant.id, token, sinVarianteForm), { params: Promise.resolve({ id: tenant.id }) });
    assert.equal(sinVarianteResponse.status, 400);

    // Con la variante: ambos se guardan como assets distintos.
    const pngVarianteBytes = solidColorPng1x1(9, 9, 9);
    const conVarianteForm = new FormData();
    conVarianteForm.set('expectedBrandingVersion', '');
    conVarianteForm.set('primaryColor', '#111111');
    conVarianteForm.set('accentColor', '#222222');
    conVarianteForm.set('logo', svgFile());
    conVarianteForm.set('logoPng', pngFile(pngVarianteBytes));
    const conVarianteResponse = await publishBrandingRoute(publishRequest(tenant.id, token, conVarianteForm), { params: Promise.resolve({ id: tenant.id }) });
    assert.equal(conVarianteResponse.status, 200);
    const saved = await conVarianteResponse.json();
    assert.ok(saved.data.logoAssetId);
    assert.ok(saved.data.logoPngAssetId);
    assert.notEqual(saved.data.logoPngAssetId, saved.data.logoAssetId);

    const svgAsset = await prisma.tenantBrandingAsset.findUniqueOrThrow({ where: { id: saved.data.logoAssetId } });
    assert.equal(svgAsset.mimeType, 'image/svg+xml');
    const pngAsset = await prisma.tenantBrandingAsset.findUniqueOrThrow({ where: { id: saved.data.logoPngAssetId } });
    assert.equal(pngAsset.mimeType, 'image/png');

    // Una variante PNG estructuralmente invalida se rechaza (reusa la validacion de png-validator.ts).
    const badPngForm = new FormData();
    badPngForm.set('expectedBrandingVersion', String(saved.data.version));
    badPngForm.set('primaryColor', '#111111');
    badPngForm.set('accentColor', '#222222');
    badPngForm.set('logoPng', new File([new TextEncoder().encode('no soy un PNG')], 'fake.png', { type: 'image/png' }));
    const badPngResponse = await publishBrandingRoute(publishRequest(tenant.id, token, badPngForm), { params: Promise.resolve({ id: tenant.id }) });
    assert.equal(badPngResponse.status, 400);

    // Una variante PNG que excede el lado maximo (1024px) tambien se rechaza.
    const oversizedPng = solidColorPngSized(2, 1025, 1, 2, 3);
    const oversizedForm = new FormData();
    oversizedForm.set('expectedBrandingVersion', String(saved.data.version));
    oversizedForm.set('primaryColor', '#111111');
    oversizedForm.set('accentColor', '#222222');
    oversizedForm.set('logoPng', pngFile(oversizedPng, 'big.png'));
    const oversizedResponse = await publishBrandingRoute(publishRequest(tenant.id, token, oversizedForm), { params: Promise.resolve({ id: tenant.id }) });
    assert.equal(oversizedResponse.status, 400);

    // Hallazgo de la revision fria: una bomba de descompresion (IHDR chico, IDAT que
    // infla a mucho mas) se rechaza de punta a punta por la ruta real, no solo por el
    // validador en aislamiento.
    const bombRaw = Buffer.alloc(5_000_000, 0);
    const bombIdat = deflateSync(bombRaw, { level: 9 });
    const bombPng = pngWithCustomIdat(4, 4, bombIdat);
    assert.ok(bombPng.length < 512 * 1024);
    const bombForm = new FormData();
    bombForm.set('expectedBrandingVersion', String(saved.data.version));
    bombForm.set('primaryColor', '#111111');
    bombForm.set('accentColor', '#222222');
    bombForm.set('logoPng', pngFile(bombPng, 'bomb.png'));
    const bombResponse = await publishBrandingRoute(publishRequest(tenant.id, token, bombForm), { params: Promise.resolve({ id: tenant.id }) });
    assert.equal(bombResponse.status, 400);

    // Hallazgo de la revision fria: un IDAT que no es un stream deflate valido pero
    // con su CRC32 calculado correctamente sobre esos bytes (el CRC no sabe que son
    // basura) tambien se rechaza de punta a punta.
    const garbagePng = pngWithCustomIdat(1, 1, Buffer.from('esto no es deflate, son bytes de texto'));
    const garbageForm = new FormData();
    garbageForm.set('expectedBrandingVersion', String(saved.data.version));
    garbageForm.set('primaryColor', '#111111');
    garbageForm.set('accentColor', '#222222');
    garbageForm.set('logoPng', pngFile(garbagePng, 'garbage.png'));
    const garbageResponse = await publishBrandingRoute(publishRequest(tenant.id, token, garbageForm), { params: Promise.resolve({ id: tenant.id }) });
    assert.equal(garbageResponse.status, 400);
  } finally {
    await prisma.platformAuditLog.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.tenantBranding.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.tenantBrandingAsset.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.tenant.delete({ where: { id: tenant.id } });
    await prisma.usuario.deleteMany({ where: { email: `superadmin-${suffix}@example.test` } });
  }
});

test('variante PNG del logo: "Generar version PNG" para un SVG publicado antes de este ticket, sin tocar el logo ni los colores', async () => {
  const suffix = `${Date.now()}-${process.pid}`;
  const { token } = await createSuperadmin(suffix);
  const tenant = await prisma.tenant.create({ data: { status: TenantStatus.ACTIVE, slug: `pngvar3-${suffix}`, nombre: `PNG variant 3 ${suffix}` } });

  // Simula el estado "ya publicado antes de que existiera esta variante": branding con
  // logo SVG y sin logoPngAssetId, insertado directo (nunca podria llegar asi por la ruta hoy).
  const svgAsset = await prisma.tenantBrandingAsset.create({
    data: { tenantId: tenant.id, sha256: `legacy-svg-${suffix}`, mimeType: 'image/svg+xml', bytes: new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>'), byteLength: 10 },
  });
  await prisma.tenantBranding.create({
    data: { tenantId: tenant.id, primaryColor: '#334455', accentColor: '#667788', secondaryColor: '#334455', logoAssetId: svgAsset.id, version: 1 },
  });

  try {
    const variantBytes = solidColorPng1x1(3, 4, 5);
    const form = new FormData();
    form.set('expectedBrandingVersion', '1');
    form.set('primaryColor', '#334455');
    form.set('accentColor', '#667788');
    form.set('secondaryColor', '#334455');
    form.set('logoPng', pngFile(variantBytes));
    const response = await publishBrandingRoute(publishRequest(tenant.id, token, form), { params: Promise.resolve({ id: tenant.id }) });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.data.version, 2);
    assert.equal(body.data.logoAssetId, svgAsset.id, 'el logo original no cambia al generar solo la variante');
    assert.ok(body.data.logoPngAssetId);
    assert.notEqual(body.data.logoPngAssetId, svgAsset.id);
    assert.equal(body.data.primaryColor, '#334455');

    const auditLog = await prisma.platformAuditLog.findFirstOrThrow({ where: { tenantId: tenant.id }, orderBy: { createdAt: 'desc' } });
    const after = auditLog.afterSnapshot as Record<string, unknown>;
    assert.ok(after.logoPngSha256, 'el audit log debe reflejar la nueva variante');

    // logoPng sin ningun logo original (ni existente ni nuevo) no tiene sentido y se rechaza.
    const orphanTenant = await prisma.tenant.create({ data: { status: TenantStatus.ACTIVE, slug: `pngvar3-orphan-${suffix}`, nombre: `orphan ${suffix}` } });
    try {
      const orphanForm = new FormData();
      orphanForm.set('expectedBrandingVersion', '');
      orphanForm.set('primaryColor', '#000000');
      orphanForm.set('accentColor', '#ffffff');
      orphanForm.set('logoPng', pngFile(variantBytes));
      const orphanResponse = await publishBrandingRoute(publishRequest(orphanTenant.id, token, orphanForm), { params: Promise.resolve({ id: orphanTenant.id }) });
      assert.equal(orphanResponse.status, 400);
    } finally {
      await prisma.tenant.delete({ where: { id: orphanTenant.id } });
    }
  } finally {
    await prisma.platformAuditLog.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.tenantBranding.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.tenantBrandingAsset.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.tenant.delete({ where: { id: tenant.id } });
    await prisma.usuario.deleteMany({ where: { email: `superadmin-${suffix}@example.test` } });
  }
});
