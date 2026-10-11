import { PrioridadTicket, TipoReporte } from '@prisma/client';
import { ApiError } from './rest';

/**
 * Clasificación de un reporte (RF039 tipo, RF043 prioridad).
 *
 * Ambos campos son opcionales en el cuerpo de la petición: cuando no llegan se
 * usa el default de la columna (FALLA / MEDIA). Eso mantiene compatibles a
 * Flutter y a las versiones del escritorio anteriores a este cambio, que no
 * conocen los campos.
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
