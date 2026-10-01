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
    const svgResponse = await publishBrandingRoute(publishRequest(tenant.id, token, svgForm), { params: Promise.resolve({ id: tenant.id }) });
    assert.equal(svgResponse.status, 200);
    const svgSaved = await svgResponse.json();
    assert.equal(svgSaved.data.secondaryColor, '#111111');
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
        data: { tenantId: tenant.id, primaryColor: '#DC2626', accentColor: '#1F2937', secondaryColor: '#DC2626', logoAssetId: asset.id },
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
