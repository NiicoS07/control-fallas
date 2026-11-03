/**
 * Etiquetas legibles de los requerimientos semestrales.
 *
 * Misma razón de existir que `lib/tickets/clasificacion-labels.ts`: los textos
 * los necesitan dos mundos que no se pueden importar entre sí — las pantallas
 * (JSX) y `lib/export/requerimientos-columns.ts`, que es puro a propósito para
 * que los tests lo ejerciten sin montar React ni Prisma.
 *
 * Los valores son los de los enums de Prisma (`EstadoCampanaRequerimientos`,
 * `EstadoRespuestaRequerimientos`, `TipoRequerimiento`,
 * `PrioridadRequerimiento`), declarados como literales para no arrastrar
 * `@prisma/client` hasta acá.
 */

export type EstadoCampana = 'BORRADOR' | 'ABIERTA' | 'CERRADA';
export type EstadoRespuesta = 'PENDIENTE' | 'CARGADA';
export type TipoRequerimientoLabelKey = 'SOFTWARE' | 'HARDWARE' | 'OTRO';
export type PrioridadRequerimientoLabelKey = 'BAJA' | 'MEDIA' | 'ALTA';
export type TipoEspacio = 'LABORATORIO' | 'AULA';

export const ESTADO_CAMPANA_LABEL: Record<EstadoCampana, string> = {
  BORRADOR: 'Borrador',
  ABIERTA: 'Abierta',
  CERRADA: 'Cerrada',
};

export const ESTADO_RESPUESTA_LABEL: Record<EstadoRespuesta, string> = {
  PENDIENTE: 'Pendiente',
  CARGADA: 'Cargada',
};

/**
 * Lo mismo más los dos estados sintéticos que usa el consolidado para un
 * espacio sin fila: `SIN_ABRIR` cuando la campaña sigue en BORRADOR (no hay
 * nada que cargar todavía) y `NO_INCLUIDO` cuando ya está CERRADA (el espacio
 * no formó parte de ese semestre). Ninguno existe en la base: ver
 * `EstadoRespuestaConsolidada`.
 */
export const ESTADO_RESPUESTA_CONSOLIDADA_LABEL: Record<
  EstadoRespuesta | 'SIN_ABRIR' | 'NO_INCLUIDO',
  string
> = {
  ...ESTADO_RESPUESTA_LABEL,
  SIN_ABRIR: 'Campaña sin abrir',
  NO_INCLUIDO: 'No incluido',
};

export const TIPO_REQUERIMIENTO_LABEL: Record<TipoRequerimientoLabelKey, string> = {
  SOFTWARE: 'Software',
  HARDWARE: 'Hardware',
  OTRO: 'Otro',
};

export const PRIORIDAD_REQUERIMIENTO_LABEL: Record<PrioridadRequerimientoLabelKey, string> = {
  BAJA: 'Baja',
  MEDIA: 'Media',
  ALTA: 'Alta',
};

export const TIPO_ESPACIO_LABEL: Record<TipoEspacio, string> = {
  LABORATORIO: 'Laboratorio',
  AULA: 'Aula',
};

/** Etiqueta de un espacio tal como se lee en una tabla: "Lab 503 (503)". */
export function etiquetaEspacio(espacio: { tipo: TipoEspacio; nombre: string; numero?: string | null }): string {
  return espacio.numero ? `${espacio.nombre} (${espacio.numero})` : espacio.nombre;
}

function etiqueta<K extends string>(mapa: Record<K, string>, valor: unknown): string {
  return typeof valor === 'string' && Object.prototype.hasOwnProperty.call(mapa, valor)
    ? mapa[valor as K]
    : '';
}

export const tipoRequerimientoLegible = (valor: unknown) => etiqueta(TIPO_REQUERIMIENTO_LABEL, valor);
export const prioridadRequerimientoLegible = (valor: unknown) => etiqueta(PRIORIDAD_REQUERIMIENTO_LABEL, valor);
/** Entiende `NO_INCLUIDO`: lo usa la exportación, que lee del consolidado. */
export const estadoRespuestaLegible = (valor: unknown) => etiqueta(ESTADO_RESPUESTA_CONSOLIDADA_LABEL, valor);
export const estadoCampanaLegible = (valor: unknown) => etiqueta(ESTADO_CAMPANA_LABEL, valor);
export const tipoEspacioLegible = (valor: unknown) => etiqueta(TIPO_ESPACIO_LABEL, valor);
