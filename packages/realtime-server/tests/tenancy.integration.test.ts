import assert from "node:assert/strict";
import test from "node:test";

import { PrismaClient, RolUsuario } from "@prisma/client";

import { seedBaseCatalog } from "../src/catalog-template";
import { DEFAULT_TENANT_ID, DEFAULT_TENANT_NAME, DEFAULT_TENANT_SLUG } from "../src/constants";
import { provisionTenant } from "../src/provision-tenant";

const prisma = new PrismaClient();

async function deleteTenantCatalog(tenantId: string): Promise<void> {
  await prisma.marcaTipo.deleteMany({ where: { tenantId } });
  await prisma.modelo.deleteMany({ where: { tenantId } });
  await prisma.tipoFalla.deleteMany({ where: { tenantId } });
  await prisma.registroMantencion.deleteMany({ where: { tenantId } });
  await prisma.categoriaMantencion.deleteMany({ where: { tenantId } });
  await prisma.loteRegistro.deleteMany({ where: { tenantId } });
  await prisma.marca.deleteMany({ where: { tenantId } });
  await prisma.tipoEquipo.deleteMany({ where: { tenantId } });
}

test("database constraints isolate tenants and provisioning clones catalog rows", async () => {
  const suffix = `${Date.now()}-${process.pid}`;
  const tenantA = await prisma.tenant.create({
    data: { slug: `integrity-a-${suffix}`, nombre: "Integrity A" },
  });
  const tenantB = await prisma.tenant.create({
    data: { slug: `integrity-b-${suffix}`, nombre: "Integrity B" },
  });
  let provisionedTenantId: string | undefined;

  try {
    const foreignType = await prisma.tipoEquipo.create({
      data: { tenantId: tenantB.id, nombre: `Foreign type ${suffix}` },
    });

    await assert.rejects(
      prisma.equipo.create({
        data: {
          tenantId: tenantA.id,
          tipoId: foreignType.id,
          codigoQR: `cross-tenant-${suffix}`,
        },
      }),
      (error: unknown) =>
        typeof error === "object" && error !== null && "code" in error && error.code === "P2003",
    );

    await assert.rejects(
      prisma.usuario.create({
        data: {
          tenantId: tenantA.id,
          email: `invalid-superadmin-${suffix}@example.test`,
          rol: RolUsuario.SUPERADMIN,
          nombre: "Invalid",
          rut: `SA-${suffix}`,
          telefono: "000000000",
        },
      }),
    );

    await assert.rejects(
      prisma.usuario.create({
        data: {
          tenantId: null,
          email: `invalid-admin-${suffix}@example.test`,
          rol: RolUsuario.ADMIN,
          nombre: "Invalid",
          rut: `AD-${suffix}`,
          telefono: "000000000",
        },
      }),
    );

    await prisma.tenant.upsert({
      where: { id: DEFAULT_TENANT_ID },
      update: { slug: DEFAULT_TENANT_SLUG, nombre: DEFAULT_TENANT_NAME, activo: true },
      create: {
        id: DEFAULT_TENANT_ID,
        slug: DEFAULT_TENANT_SLUG,
        nombre: DEFAULT_TENANT_NAME,
        activo: true,
      },
    });
    await prisma.$transaction((tx) => seedBaseCatalog(tx, DEFAULT_TENANT_ID));

    const sourceCounts = {
      tiposEquipo: await prisma.tipoEquipo.count({ where: { tenantId: DEFAULT_TENANT_ID } }),
      marcas: await prisma.marca.count({ where: { tenantId: DEFAULT_TENANT_ID } }),
      modelos: await prisma.modelo.count({ where: { tenantId: DEFAULT_TENANT_ID } }),
      marcasTipo: await prisma.marcaTipo.count({ where: { tenantId: DEFAULT_TENANT_ID } }),
      tiposFalla: await prisma.tipoFalla.count({ where: { tenantId: DEFAULT_TENANT_ID } }),
      categoriasMantencion: await prisma.categoriaMantencion.count({ where: { tenantId: DEFAULT_TENANT_ID } }),
      lotesRegistro: await prisma.loteRegistro.count({ where: { tenantId: DEFAULT_TENANT_ID } }),
    };

    const provisioned = await provisionTenant(prisma, {
      slug: `provisioned-${suffix}`,
      nombre: "Provisioned tenant",
    });
    provisionedTenantId = provisioned.tenant.id;
    assert.deepEqual(provisioned.cloned, sourceCounts);

    const sourceTypeIds = new Set(
      (await prisma.tipoEquipo.findMany({ where: { tenantId: DEFAULT_TENANT_ID }, select: { id: true } })).map(
        ({ id }) => id,
      ),
    );
    const targetTypes = await prisma.tipoEquipo.findMany({
      where: { tenantId: provisioned.tenant.id },
      select: { id: true, tenantId: true },
    });
    assert.ok(targetTypes.length > 0);
    assert.ok(targetTypes.every((row) => row.tenantId === provisioned.tenant.id));
    assert.ok(targetTypes.every((row) => !sourceTypeIds.has(row.id)));
  } finally {
    if (provisionedTenantId) {
      await deleteTenantCatalog(provisionedTenantId);
      await prisma.tenant.delete({ where: { id: provisionedTenantId } });
    }
    await deleteTenantCatalog(tenantA.id);
    await deleteTenantCatalog(tenantB.id);
    await prisma.tenant.deleteMany({ where: { id: { in: [tenantA.id, tenantB.id] } } });
    await prisma.$disconnect();
  }
});
