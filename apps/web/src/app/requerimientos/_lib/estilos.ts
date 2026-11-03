/**
 * Colores de las etiquetas de estado del módulo. El color se reserva para el
 * estado (preferencia del usuario): el resto de la pantalla —tarjetas,
 * botones, bordes— se queda en gris, esquinas redondeadas y sin sombras
 * duras de color.
 */

import type { EstadoCampana } from './permisos';

export const BADGE_CAMPANA: Record<EstadoCampana, string> = {
  BORRADOR:
    'bg-gray-100 text-gray-700 border-gray-200 dark:bg-zinc-700/60 dark:text-gray-200 dark:border-zinc-600',
  ABIERTA:
    'bg-sky-100 text-sky-800 border-sky-200 dark:bg-sky-500/15 dark:text-sky-200 dark:border-sky-500/40',
  CERRADA:
    'bg-slate-200 text-slate-700 border-slate-300 dark:bg-zinc-800 dark:text-gray-300 dark:border-zinc-600',
};

export type EstadoEspacioBadge = 'PENDIENTE' | 'CARGADA' | 'SIN_ABRIR' | 'NO_INCLUIDO';

export const BADGE_ESPACIO: Record<EstadoEspacioBadge, string> = {
  PENDIENTE:
    'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-200 dark:border-amber-500/40',
  CARGADA:
    'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-200 dark:border-emerald-500/40',
  SIN_ABRIR:
    'bg-gray-100 text-gray-600 border-gray-200 dark:bg-zinc-700/60 dark:text-gray-300 dark:border-zinc-600',
  NO_INCLUIDO:
    'bg-slate-200 text-slate-600 border-slate-300 dark:bg-zinc-800 dark:text-gray-400 dark:border-zinc-600',
};

export function badgeEspacio(estado: string): string {
  return (BADGE_ESPACIO as Record<string, string>)[estado] ?? BADGE_ESPACIO.SIN_ABRIR;
}
