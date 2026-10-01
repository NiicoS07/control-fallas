import { createHash } from 'crypto';
import { PrismaClient } from '@prisma/client';

import { seedBaseCatalog } from '../packages/realtime-server/src/catalog-template';
import { solidColorPng1x1 } from '../packages/realtime-server/src/branding-seed-assets';

const prisma = new PrismaClient();

const ACCEPTANCE_TENANTS = [
  {
    id: 'tenant_acceptance_alpha', slug: 'acceptance-alpha', nombre: 'Acceptance Alpha', logoColor: [0x1f, 0x29, 0x37] as const,
  },
  {
    id: 'tenant_acceptance_beta', slug: 'acceptance-beta', nombre: 'Acceptance Beta', logoColor: [0x0e, 0x76, 0x49] as const,
  },
] as const;

async function catalogSnapshot(tenantId: string) {
  const [tiposEquipo, marcas, modelos, marcasTipo, tiposFalla, lotesRegistro] = await Promise.all([
    prisma.tipoEquipo.findMany({ where: { tenantId }, select: { id: true, nombre: true }, orderBy: { nombre: 'asc' } }),
    prisma.marca.findMany({ where: { tenantId }, select: { id: true, nombre: true }, orderBy: { nombre: 'asc' } }),
    prisma.modelo.findMany({ where: { tenantId }, select: { id: true, nombre: true }, orderBy: { nombre: 'asc' } }),
    prisma.marcaTipo.findMany({ where: { tenantId }, select: { id: true, marcaId: true, tipoId: true } }),
    prisma.tipoFalla.findMany({ where: { tenantId }, select: { id: true, nombre: true }, orderBy: { nombre: 'asc' } }),
    prisma.loteRegistro.findMany({ where: { tenantId }, select: { id: true, etiqueta: true }, orderBy: { etiqueta: 'asc' } }),
  ]);
  return { tiposEquipo, marcas, modelos, marcasTipo, tiposFalla, lotesRegistro };
}

function naturalNames(snapshot: Awaited<ReturnType<typeof catalogSnapshot>>) {
  return {
    tiposEquipo: snapshot.tiposEquipo.map((row) => row.nombre),
    marcas: snapshot.marcas.map((row) => row.nombre),
    modelos: snapshot.modelos.map((row) => row.nombre),
    tiposFalla: snapshot.tiposFalla.map((row) => row.nombre),
    lotesRegistro: snapshot.lotesRegistro.map((row) => row.etiqueta),
    marcasTipoCount: snapshot.marcasTipo.length,
  };
}

async function main() {
  for (const tenant of ACCEPTANCE_TENANTS) {
    await prisma.tenant.upsert({
      where: { id: tenant.id },
      update: { slug: tenant.slug, nombre: tenant.nombre, activo: true },
      create: { id: tenant.id, slug: tenant.slug, nombre: tenant.nombre, activo: true },
    });
    // Branding/cuotas propios por tenant de aceptación, distintos del tenant
    // por defecto, para probar aislamiento (Dashboard Super Admin). El logo se
    // genera in-process (bootstrap controlado), con hash distinto por tenant.
    const [r, g, b] = tenant.logoColor;
    const logoBytes = solidColorPng1x1(r, g, b);
    const logoSha256 = createHash('sha256').update(logoBytes).digest('hex');
    const logoAsset = await prisma.tenantBrandingAsset.upsert({
      where: { tenantId_sha256: { tenantId: tenant.id, sha256: logoSha256 } },
      update: {},
      create: {
        tenantId: tenant.id,
        sha256: logoSha256,
        mimeType: 'image/png',
        bytes: logoBytes,
        byteLength: logoBytes.length,
      },
    });
    await prisma.tenantBranding.upsert({
      where: { tenantId: tenant.id },
      update: {},
      create: {
        tenantId: tenant.id,
        primaryColor: '#1F2937',
        accentColor: '#DC2626',
        secondaryColor: '#1F2937',
        logoAssetId: logoAsset.id,
      },
    });
    await prisma.tenantQuota.upsert({
      where: { tenantId: tenant.id },
      update: {},
      create: { tenantId: tenant.id, maxAdmins: 3, maxSupportUsers: 5, maxEquipment: 100, maxSpaces: 20 },
    });
    await prisma.$transaction((tx) => seedBaseCatalog(tx, tenant.id));
  }

  const [alpha, beta] = await Promise.all(ACCEPTANCE_TENANTS.map((tenant) => catalogSnapshot(tenant.id)));
  const alphaNames = naturalNames(alpha);
  const betaNames = naturalNames(beta);
  if (JSON.stringify(alphaNames) !== JSON.stringify(betaNames)) {
    throw new Error('ACCEPTANCE_CATALOGS_NOT_CLONED');
  }

  for (const collection of ['tiposEquipo', 'marcas', 'modelos', 'marcasTipo', 'tiposFalla', 'lotesRegistro'] as const) {
    const alphaIds = new Set(alpha[collection].map((row) => row.id));
    if (beta[collection].some((row) => alphaIds.has(row.id))) {
      throw new Error(`ACCEPTANCE_CATALOG_IDS_NOT_INDEPENDENT:${collection}`);
    }
  }

  process.stdout.write(`${JSON.stringify({
    status: 'pass',
    tenants: ACCEPTANCE_TENANTS.map(({ id, slug }) => ({ id, slug })),
    catalog: alphaNames,
  })}\n`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
