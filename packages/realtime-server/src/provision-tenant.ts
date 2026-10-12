import type { Prisma, PrismaClient } from "@prisma/client";

import { DEFAULT_TENANT_ID } from "./constants";

export type ProvisionTenantInput = {
  slug: string;
  nombre: string;
  activo?: boolean;
  sourceTenantId?: string;
};

export type ProvisionTenantResult = {
  tenant: {
    id: string;
    slug: string;
    nombre: string;
    activo: boolean;
  };
  cloned: CatalogCloneCounts;
};

export type CatalogCloneCounts = {
  tiposEquipo: number;
  marcas: number;
  modelos: number;
  marcasTipo: number;
  tiposFalla: number;
  categoriasMantencion: number;
  lotesRegistro: number;
};

type CatalogTransactionClient = Pick<
  Prisma.TransactionClient,
  | "tipoEquipo"
  | "marca"
  | "modelo"
  | "marcaTipo"
  | "tipoFalla"
  | "categoriaMantencion"
  | "loteRegistro"
>;

/**
 * Pure catalog-cloning primitive: copies the base equipment/failure catalog
 * from `sourceTenantId` into `targetTenantId`. Callers own the transaction,
 * the target Tenant row and any platform rules (e.g. only clone once via
 * `provisionedAt`); this function does not touch Tenant itself.
 */
export async function cloneTenantCatalog(
  tx: CatalogTransactionClient,
  sourceTenantId: string,
  targetTenantId: string,
): Promise<CatalogCloneCounts> {
  const [
    sourceTypes,
    sourceBrands,
    sourceModels,
    sourceBrandTypes,
    sourceFailureTypes,
    sourceMaintenanceCategories,
    sourceLots,
  ] = await Promise.all([
    tx.tipoEquipo.findMany({ where: { tenantId: sourceTenantId }, orderBy: { id: "asc" } }),
    tx.marca.findMany({ where: { tenantId: sourceTenantId }, orderBy: { id: "asc" } }),
    tx.modelo.findMany({ where: { tenantId: sourceTenantId }, orderBy: { id: "asc" } }),
    tx.marcaTipo.findMany({ where: { tenantId: sourceTenantId }, orderBy: { id: "asc" } }),
    tx.tipoFalla.findMany({ where: { tenantId: sourceTenantId }, orderBy: { id: "asc" } }),
    tx.categoriaMantencion.findMany({ where: { tenantId: sourceTenantId }, orderBy: { id: "asc" } }),
    tx.loteRegistro.findMany({ where: { tenantId: sourceTenantId }, orderBy: { id: "asc" } }),
  ]);

  const typeIds = new Map<number, number>();
  for (const source of sourceTypes) {
    const cloned = await tx.tipoEquipo.create({
      data: {
        tenantId: targetTenantId,
        nombre: source.nombre,
        slug: source.slug,
        icono: source.icono,
        allowLaboratorio: source.allowLaboratorio,
        allowAula: source.allowAula,
        allowSinUbicacion: source.allowSinUbicacion,
        allowRolDocente: source.allowRolDocente,
        maxPorLaboratorio: source.maxPorLaboratorio,
        maxPorAula: source.maxPorAula,
      },
    });
    typeIds.set(source.id, cloned.id);
  }

  const brandIds = new Map<number, number>();
  for (const source of sourceBrands) {
    const cloned = await tx.marca.create({
      data: { tenantId: targetTenantId, nombre: source.nombre },
    });
    brandIds.set(source.id, cloned.id);
  }

  for (const source of sourceModels) {
    const marcaId = brandIds.get(source.marcaId);
    const tipoId = typeIds.get(source.tipoId);
    if (!marcaId || !tipoId) {
      throw new Error(`Catalog source has an invalid model relation: ${source.id}`);
    }
    await tx.modelo.create({
      data: { tenantId: targetTenantId, nombre: source.nombre, marcaId, tipoId },
    });
  }

  for (const source of sourceBrandTypes) {
    const marcaId = brandIds.get(source.marcaId);
    const tipoId = typeIds.get(source.tipoId);
    if (!marcaId || !tipoId) {
      throw new Error(`Catalog source has an invalid brand/type relation: ${source.id}`);
    }
    await tx.marcaTipo.create({ data: { tenantId: targetTenantId, marcaId, tipoId } });
  }

  await tx.tipoFalla.createMany({
    data: sourceFailureTypes.map((source) => ({
      tenantId: targetTenantId,
      nombre: source.nombre,
      descripcion: source.descripcion,
      activo: source.activo,
      tipoReporte: source.tipoReporte,
    })),
  });

  await tx.categoriaMantencion.createMany({
    data: sourceMaintenanceCategories.map((source) => ({
      tenantId: targetTenantId,
      nombre: source.nombre,
      descripcion: source.descripcion,
      activo: source.activo,
    })),
  });

  await tx.loteRegistro.createMany({
    data: sourceLots.map((source) => ({
      tenantId: targetTenantId,
      etiqueta: source.etiqueta,
    })),
  });

  return {
    tiposEquipo: sourceTypes.length,
    marcas: sourceBrands.length,
    modelos: sourceModels.length,
    marcasTipo: sourceBrandTypes.length,
    tiposFalla: sourceFailureTypes.length,
    categoriasMantencion: sourceMaintenanceCategories.length,
    lotesRegistro: sourceLots.length,
  };
}

export async function provisionTenant(
  prisma: PrismaClient,
  input: ProvisionTenantInput,
): Promise<ProvisionTenantResult> {
  const sourceTenantId = input.sourceTenantId ?? DEFAULT_TENANT_ID;

  return prisma.$transaction(async (tx) => {
    const sourceTenant = await tx.tenant.findUnique({
      where: { id: sourceTenantId },
      select: { id: true },
    });
    if (!sourceTenant) {
      throw new Error(`Catalog source tenant does not exist: ${sourceTenantId}`);
    }

    const tenant = await tx.tenant.create({
      data: {
        slug: input.slug,
        nombre: input.nombre,
        activo: input.activo ?? true,
      },
      select: { id: true, slug: true, nombre: true, activo: true },
    });

    const cloned = await cloneTenantCatalog(tx, sourceTenantId, tenant.id);

    return { tenant, cloned };
  });
}
