/**
 * Validación del lado del servidor de una plantilla de reporte (RF045):
 * largos máximos, al menos una columna y claves de columna válidas para el
 * tipo. Puro — no importa Prisma — para que los tests la ejerciten sin base
 * de datos.
 */

import { ApiError } from '@/lib/api/rest';
import {
  CLAVES_COLUMNAS,
  LARGO_MAXIMO_ENCABEZADO,
  LARGO_MAXIMO_PIE,
  LARGO_MAXIMO_TITULO,
  esOrientacionReportePdf,
  type OrientacionReportePdf,
  type TipoReportePlantilla,
} from './tipos';

export type PlantillaInput = {
  titulo: string;
  encabezadoTexto: string | null;
  pieTexto: string | null;
  mostrarLogo: boolean;
  columnas: string[];
  orientacion: OrientacionReportePdf;
};

function parseTexto(raw: unknown, campo: string, maxLength: number, requerido: boolean): string | null {
  if (raw === null || raw === undefined) {
    if (requerido) throw new ApiError(400, 'BAD_REQUEST', `${campo} es obligatorio`);
    return null;
  }
  if (typeof raw !== 'string') throw new ApiError(400, 'BAD_REQUEST', `${campo} debe ser texto`);
  const value = raw.trim();
  if (value === '') {
    if (requerido) throw new ApiError(400, 'BAD_REQUEST', `${campo} es obligatorio`);
    return null;
  }
  if (value.length > maxLength) {
    throw new ApiError(400, 'BAD_REQUEST', `${campo} no puede superar los ${maxLength} caracteres`);
  }
  return value;
}

function parseColumnas(raw: unknown, tipo: TipoReportePlantilla): string[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new ApiError(400, 'BAD_REQUEST', 'Debes elegir al menos una columna');
  }
  const validas = new Set(CLAVES_COLUMNAS[tipo]);
  const vistas = new Set<string>();
  const columnas: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string' || !validas.has(item)) {
      throw new ApiError(400, 'BAD_REQUEST', `Columna no valida: ${String(item)}`);
    }
    if (vistas.has(item)) continue; // una columna repetida se ignora, no es un error del usuario
    vistas.add(item);
    columnas.push(item);
  }
  return columnas;
}

function parseBooleano(raw: unknown, campo: string, porDefecto: boolean): boolean {
  if (raw === undefined || raw === null) return porDefecto;
  if (typeof raw !== 'boolean') throw new ApiError(400, 'BAD_REQUEST', `${campo} debe ser verdadero o falso`);
  return raw;
}

function parseOrientacion(raw: unknown): OrientacionReportePdf {
  if (raw === undefined || raw === null) return 'VERTICAL';
  if (!esOrientacionReportePdf(raw)) {
    throw new ApiError(400, 'BAD_REQUEST', 'orientacion debe ser VERTICAL u HORIZONTAL');
  }
  return raw;
}

/** Valida el cuerpo de un PUT de plantilla. Lanza `ApiError(400, ...)` si algo no cumple. */
export function parsePlantillaInput(body: unknown, tipo: TipoReportePlantilla): PlantillaInput {
  const data = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  return {
    titulo: parseTexto(data.titulo, 'titulo', LARGO_MAXIMO_TITULO, true) as string,
    encabezadoTexto: parseTexto(data.encabezadoTexto, 'encabezadoTexto', LARGO_MAXIMO_ENCABEZADO, false),
    pieTexto: parseTexto(data.pieTexto, 'pieTexto', LARGO_MAXIMO_PIE, false),
    mostrarLogo: parseBooleano(data.mostrarLogo, 'mostrarLogo', true),
    columnas: parseColumnas(data.columnas, tipo),
    orientacion: parseOrientacion(data.orientacion),
  };
}

export function parseExpectedVersion(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string' && /^\d+$/.test(value)) return Number(value);
  if (typeof value === 'number' && Number.isInteger(value) && value >= 1) return value;
  throw new ApiError(400, 'BAD_REQUEST', 'expectedTemplateVersion debe ser null o un entero >= 1');
}
