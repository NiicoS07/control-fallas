import { PrioridadTicket, TipoReporte } from '@prisma/client';
import { ApiError } from './rest';

/**
 * Clasificación de un reporte (RF039 tipo, RF043 prioridad).
 *
 * Estos parsers no deciden si el campo es obligatorio: devuelven `undefined`
 * cuando no viene y 400 cuando viene con un valor que no existe. Quien los
 * llama decide qué hacer con el `undefined`. Hoy `tipo` es obligatorio al crear
 * un ticket (la ruta rechaza el `undefined`), mientras que `prioridad` cae en el
 * default MEDIA de la columna; como filtro de listado, los dos son opcionales.
 */

const TIPOS = Object.values(TipoReporte) as string[];
const PRIORIDADES = Object.values(PrioridadTicket) as string[];

/** `undefined` si el campo no viene; 400 si viene con un valor que no existe. */
export function parseTipoReporte(raw: unknown, label = 'tipo'): TipoReporte | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined;
  if (typeof raw !== 'string' || !TIPOS.includes(raw)) {
    throw new ApiError(400, 'BAD_REQUEST', `El ${label} debe ser ${TIPOS.join(' o ')}`);
  }
  return raw as TipoReporte;
}

export function parsePrioridad(raw: unknown, label = 'prioridad'): PrioridadTicket | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined;
  if (typeof raw !== 'string' || !PRIORIDADES.includes(raw)) {
    throw new ApiError(400, 'BAD_REQUEST', `La ${label} debe ser ${PRIORIDADES.join(', ')}`);
  }
  return raw as PrioridadTicket;
}
