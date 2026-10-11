import type { Prisma } from "@prisma/client";

export const BASE_EQUIPMENT_TYPES = [
  {
    nombre: "PC",
    slug: "pc",
    icono: "monitor",
    allowLaboratorio: true,
    allowAula: false,
    allowSinUbicacion: true,
    allowRolDocente: false,
    maxPorLaboratorio: null,
    maxPorAula: null,
  },
] as const;

export const BASE_BRANDS = [{ nombre: "Genérica" }] as const;

export const BASE_MODELS = [
  { nombre: "Modelo genérico", marcaNombre: "Genérica", tipoNombre: "PC" },
] as const;

export const BASE_FAILURE_TYPES = [
  { nombre: "Hardware", descripcion: "Problemas físicos del equipo" },
  { nombre: "Software", descripcion: "Problemas con programas o sistema operativo" },
  { nombre: "Red", descripcion: "Problemas de conectividad o internet" },
  { nombre: "Mouse", descripcion: "Problemas con el mouse" },
  { nombre: "Teclado", descripcion: "Problemas con el teclado" },
  { nombre: "Pantalla", descripcion: "Problemas con la pantalla del equipo" },
  { nombre: "Audio", descripcion: "Problemas con sonido o parlantes" },
  { nombre: "Proyector", descripcion: "Problemas con proyector" },
  { nombre: "Otro", descripcion: "Otro tipo de falla" },
] as const;

/** Categorías con las que soporte clasifica el trabajo que anota (RF040). */
export const BASE_MAINTENANCE_CATEGORIES = [
  { nombre: "Software faltante", descripcion: "Instalación de software que faltaba en el equipo" },
  { nombre: "Drivers desactualizados", descripcion: "Actualización de controladores" },
  { nombre: "Configuración de red (proyectores/PC)", descripcion: "Ajustes de red en proyectores o PCs de la sala" },
  { nombre: "Otros", descripcion: "Otro trabajo de mantención" },
] as const;

export const BASE_REGISTRATION_LOTS = [{ etiqueta: "seed-inicial" }] as const;

export async function seedBaseCatalog(
  tx: Prisma.TransactionClient,
  tenantId: string,
): Promise<void> {
  const typeByName = new Map<string, number>();
  for (const type of BASE_EQUIPMENT_TYPES) {
    const row = await tx.tipoEquipo.upsert({
      where: { tenantId_nombre: { tenantId, nombre: type.nombre } },
      update: { ...type },
      create: { tenantId, ...type },
    });
    typeByName.set(row.nombre, row.id);
  }

  const brandByName = new Map<string, number>();
  for (const brand of BASE_BRANDS) {
    const row = await tx.marca.upsert({
      where: { tenantId_nombre: { tenantId, nombre: brand.nombre } },
      update: {},
      create: { tenantId, ...brand },
    });
    brandByName.set(row.nombre, row.id);
  }

  for (const model of BASE_MODELS) {
    const marcaId = brandByName.get(model.marcaNombre);
    const tipoId = typeByName.get(model.tipoNombre);
    if (!marcaId || !tipoId) {
      throw new Error(`Invalid base model mapping: ${model.nombre}`);
    }

    await tx.marcaTipo.upsert({
      where: { tenantId_marcaId_tipoId: { tenantId, marcaId, tipoId } },
      update: {},
      create: { tenantId, marcaId, tipoId },
    });

    await tx.modelo.upsert({
      where: {
        tenantId_nombre_marcaId_tipoId: {
          tenantId,
          nombre: model.nombre,
          marcaId,
          tipoId,
        },
      },
      update: {},
      create: { tenantId, nombre: model.nombre, marcaId, tipoId },
    });
  }

  for (const failureType of BASE_FAILURE_TYPES) {
    await tx.tipoFalla.upsert({
      where: { tenantId_nombre: { tenantId, nombre: failureType.nombre } },
      update: { descripcion: failureType.descripcion, activo: true },
      create: { tenantId, ...failureType },
    });
  }

  for (const category of BASE_MAINTENANCE_CATEGORIES) {
    await tx.categoriaMantencion.upsert({
      where: { tenantId_nombre: { tenantId, nombre: category.nombre } },
      update: { descripcion: category.descripcion, activo: true },
      create: { tenantId, ...category },
    });
  }

  for (const lot of BASE_REGISTRATION_LOTS) {
    await tx.loteRegistro.upsert({
      where: { tenantId_etiqueta: { tenantId, etiqueta: lot.etiqueta } },
      update: {},
      create: { tenantId, ...lot },
    });
  }
}
