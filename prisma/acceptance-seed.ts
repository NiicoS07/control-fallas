import { PrismaClient } from '@prisma/client';

import { seedBaseCatalog } from '../packages/realtime-server/src/catalog-template';

const prisma = new PrismaClient();

const ACCEPTANCE_TENANTS = [
  { id: 'tenant_acceptance_alpha', slug: 'acceptance-alpha', nombre: 'Acceptance Alpha' },
  { id: 'tenant_acceptance_beta', slug: 'acceptance-beta', nombre: 'Acceptance Beta' },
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
      create: { ...tenant, activo: true },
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
