/**
 * Primitivas compartidas de exportación CSV (RF047).
 *
 * Las usan las dos rutas de `/api/reportes/*` y el export de actividad de
 * plataforma, para que el escape no se vuelva a escribir por separado en cada
 * ruta y se vayan separando con el tiempo.
 */

import { fechaParaNombreArchivo } from '@/lib/fechas';

/**
 * Separador por defecto. En configuración regional chilena Excel espera `;`
 * como separador de lista; con `,` abre todo el registro en una sola celda.
 */
export const CSV_DELIMITER = ';';

/**
 * BOM de UTF-8. Sin él, Excel en Windows abre el CSV con la codificación del
 * sistema (cp1252) y las tildes y la ñ quedan como `Ã¡` / `Ã±`.
 */
export const UTF8_BOM = '\uFEFF';

export const CSV_CONTENT_TYPE = 'text/csv; charset=utf-8';

/**
 * Caracteres iniciales que convierten una celda en fórmula al abrir el archivo.
 * Es la lista de OWASP: a `= + - @` se suman el TAB y el CR, porque la planilla
 * descarta ese carácter de control inicial y evalúa lo que sigue igual.
 */
const PREFIJOS_DE_FORMULA = /^[=+\-@\t\r]/;

/**
 * Escapa una celda: primero la mitigación de inyección de fórmulas, después el
 * entrecomillado RFC4180.
 *
 * La mitigación antepone un apóstrofo. Ojo con lo que eso significa al
 * **importar** un CSV: a diferencia de cuando alguien escribe en una celda, acá
 * el apóstrofo es un carácter de datos más y queda visible en la planilla
 * (`-5` se ve como `'-5`). Lo que se consigue es que la celda ya no empiece con
 * `=`, así que la fórmula nunca se evalúa — que es el punto. Se mantiene `-` en
 * la lista por ser lo defensivo, aunque deje el artefacto en un texto que
 * arranca con guion de viñeta.
 *
 * Se entrecomilla cuando la celda trae comillas, saltos de línea o el propio
 * separador; las comillas internas se duplican.
 */
export function escapeCsvCell(raw: unknown, delimiter: string = CSV_DELIMITER): string {
  const texto = raw === null || raw === undefined ? '' : String(raw);
  const valor = PREFIJOS_DE_FORMULA.test(texto) ? `'${texto}` : texto;
  if (
    valor.includes('"') ||
    valor.includes('\n') ||
    valor.includes('\r') ||
    valor.includes(delimiter)
  ) {
    return `"${valor.replace(/"/g, '""')}"`;
  }
  return valor;
}

/** Arma una línea de CSV a partir de las celdas ya ordenadas. */
export function csvRow(cells: readonly unknown[], delimiter: string = CSV_DELIMITER): string {
  return cells.map((cell) => escapeCsvCell(cell, delimiter)).join(delimiter);
}

export type CsvOptions = {
  /** Separador de columnas. Por defecto `;` (ver `CSV_DELIMITER`). */
  delimiter?: string;
  /** Si se antepone el BOM de UTF-8. Por defecto sí. */
  bom?: boolean;
};

/**
 * Arma el CSV completo. Los registros van separados por CRLF, que es lo que
 * pide RFC4180 y lo que esperan Excel y LibreOffice.
 */
export function buildCsv(
  headers: readonly unknown[],
  rows: Iterable<readonly unknown[]>,
  options: CsvOptions = {},
): string {
  const delimiter = options.delimiter ?? CSV_DELIMITER;
  const lineas = [csvRow(headers, delimiter)];
  for (const row of rows) {
    lineas.push(csvRow(row, delimiter));
  }
  const cuerpo = `${lineas.join('\r\n')}\r\n`;
  return options.bom === false ? cuerpo : `${UTF8_BOM}${cuerpo}`;
}

export type FormatoExport = 'csv' | 'xlsx' | 'pdf';

/** Extensión de archivo de cada formato. */
export const EXTENSION_POR_FORMATO: Record<FormatoExport, string> = {
  csv: 'csv',
  xlsx: 'xlsx',
  pdf: 'pdf',
};

export const CONTENT_TYPE_POR_FORMATO: Record<FormatoExport, string> = {
  csv: CSV_CONTENT_TYPE,
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pdf: 'application/pdf',
};

/**
 * Resuelve el formato pedido (RF047): `format=csv|xlsx|pdf`. Si no llega
 * `format` se cae al parámetro anterior `formato=excel|pdf`, y si tampoco
 * llega ese, a XLSX, que era el comportamiento por defecto. Devuelve `null`
 * cuando el valor no se reconoce, para que la ruta responda 400.
 *
 * Los `||` son a propósito: `get` devuelve `''` —no `null`— cuando el
 * parámetro viene presente pero vacío, y `?formato=` tiene que seguir dando
 * XLSX como daba antes del cambio.
 */
export function resolveFormatoExport(searchParams: URLSearchParams): FormatoExport | null {
  const raw = (searchParams.get('format') || searchParams.get('formato') || 'xlsx')
    .trim()
    .toLowerCase();
  if (raw === 'csv') return 'csv';
  if (raw === 'pdf') return 'pdf';
  // `excel` es el nombre que usaba `formato`; se sigue aceptando en los dos.
  if (raw === 'xlsx' || raw === 'excel') return 'xlsx';
  return null;
}

/**
 * Nombre del archivo descargado: base, institución y fecha, por ejemplo
 * `reporte-tickets-inacap-2026-10-10.csv`. El slug viene de la base, así que
 * se filtra a lo que es seguro poner en una cabecera HTTP.
 *
 * La fecha es el día en hora de Chile, no el del proceso: con `toISOString()`
 * un export de las 21:30 del 10 se bajaba nombrado `...-2026-10-11`.
 *
 * `ahora` existe para los tests, que necesitan un instante fijo; las rutas no
 * lo pasan y se usa el reloj.
 */
export function nombreArchivoExport(
  base: string,
  tenantSlug: string | null | undefined,
  formato: FormatoExport,
  ahora: Date = new Date(),
): string {
  const slug = (tenantSlug ?? '').toLowerCase().replace(/[^a-z0-9-]/g, '');
  const fecha = fechaParaNombreArchivo(ahora);
  return `${[base, slug, fecha].filter(Boolean).join('-')}.${EXTENSION_POR_FORMATO[formato]}`;
}

export function contentDispositionAdjunto(nombreArchivo: string): string {
  return `attachment; filename="${nombreArchivo}"`;
}
