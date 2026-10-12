/**
 * Tipos y constantes compartidas de las plantillas de reporte (RF045).
 *
 * Puro a propósito, igual que `lib/export/columns.ts`: lo usan la validación
 * del servidor, las rutas API (superadmin y admin de tenant) y los tests, sin
 * tener que montar Prisma ni Next para ejercitarlo.
 */

import {
  clavesDeColumnas,
  COLUMNAS_HISTORIAL_EQUIPOS,
  COLUMNAS_TICKETS,
  type ClaveColumnaHistorialEquipos,
  type ClaveColumnaTickets,
} from '@/lib/export/columns';

/** Los dos tipos de reporte con plantilla, iguales a los de las rutas de export. */
export type TipoReportePlantilla = 'TICKETS' | 'HISTORIAL_EQUIPOS';

export function esTipoReportePlantilla(value: unknown): value is TipoReportePlantilla {
  return value === 'TICKETS' || value === 'HISTORIAL_EQUIPOS';
}

/**
 * Slug de la URL (`/report-templates/[tipo]`) hacia el valor del enum.
 * `tickets` / `historial-equipos` en vez del enum en mayúsculas porque es lo
 * que ya usan las rutas de export (`format=`) y se lee mejor en una URL.
 */
const SLUG_A_TIPO: Record<string, TipoReportePlantilla> = {
  tickets: 'TICKETS',
  'historial-equipos': 'HISTORIAL_EQUIPOS',
};

export function parseTipoPlantillaSlug(slug: string): TipoReportePlantilla | null {
  return SLUG_A_TIPO[slug] ?? null;
}

export type OrientacionReportePdf = 'VERTICAL' | 'HORIZONTAL';

export function esOrientacionReportePdf(value: unknown): value is OrientacionReportePdf {
  return value === 'VERTICAL' || value === 'HORIZONTAL';
}

/** Claves de columna válidas para cada tipo, en el orden por defecto. */
export const CLAVES_COLUMNAS: Record<TipoReportePlantilla, readonly string[]> = {
  TICKETS: clavesDeColumnas(COLUMNAS_TICKETS),
  HISTORIAL_EQUIPOS: clavesDeColumnas(COLUMNAS_HISTORIAL_EQUIPOS),
};

export type ClaveColumnaDe<T extends TipoReportePlantilla> = T extends 'TICKETS'
  ? ClaveColumnaTickets
  : ClaveColumnaHistorialEquipos;

/** Largos máximos de los campos de texto libre (RF045, decisión de implementación). */
export const LARGO_MAXIMO_TITULO = 120;
export const LARGO_MAXIMO_ENCABEZADO = 300;
export const LARGO_MAXIMO_PIE = 300;

export const TITULO_POR_DEFECTO: Record<TipoReportePlantilla, string> = {
  TICKETS: 'Reporte de Tickets',
  HISTORIAL_EQUIPOS: 'Historial de Equipos',
};
