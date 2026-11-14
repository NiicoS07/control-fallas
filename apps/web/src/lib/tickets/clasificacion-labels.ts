/**
 * Etiquetas legibles de la clasificación de un reporte: tipo (RF039) y
 * prioridad (RF043).
 *
 * Única fuente de los textos que ve el usuario. Vive acá, suelto de React y de
 * Prisma, porque lo usan dos mundos que no se pueden importar entre sí:
 * `components/ui/ClasificacionTicket.tsx` (badges, con JSX) y
 * `lib/export/columns.ts` (columnas del CSV/XLSX, que es puro a propósito para
 * que los tests lo puedan ejercitar sin montar React).
 *
 * Los valores son los del enum de Prisma (`TipoReporte`, `PrioridadTicket`),
 * pero se declaran como literales para no arrastrar `@prisma/client` hasta acá.
 */

export type TipoReporte = "FALLA" | "MANTENCION" | "SOLICITUD";
export type PrioridadTicket = "BAJA" | "MEDIA" | "ALTA";

export const TIPO_REPORTE_LABEL: Record<TipoReporte, string> = {
  FALLA: "Falla",
  MANTENCION: "Mantención",
  SOLICITUD: "Solicitud",
};

export const PRIORIDAD_LABEL: Record<PrioridadTicket, string> = {
  BAJA: "Baja",
  MEDIA: "Media",
  ALTA: "Alta",
};

export function esTipoReporte(value: unknown): value is TipoReporte {
  return value === "FALLA" || value === "MANTENCION" || value === "SOLICITUD";
}

export function esPrioridad(value: unknown): value is PrioridadTicket {
  return value === "BAJA" || value === "MEDIA" || value === "ALTA";
}

/**
 * Las solicitudes no tienen prioridad: se crean con MEDIA por omisión, así que
 * mostrarla o filtrar por ella no significa nada (Alta y Baja nunca traerían
 * resultados). Solo las fallas (y las mantenciones históricas) la usan.
 */
export function usaPrioridad(tipo?: string | null): boolean {
  return tipo !== 'SOLICITUD';
}
