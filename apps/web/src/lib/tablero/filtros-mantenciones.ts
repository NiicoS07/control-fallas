/**
 * Los filtros de la vista "Mantenciones programadas" del tablero.
 *
 * Mismo patrón que `filtros.ts`: un valor que no existe se descarta al leer
 * la URL, para que el `<select>` nunca quede mostrando un valor que no tiene
 * ninguna opción y la dirección se pueda limpiar sola.
 *
 * A diferencia de tipo/prioridad/espacio (enums fijos del tablero de
 * reportes), el período es texto libre: no hay un enum contra el que validar
 * el formato, así que se acepta cualquier texto no vacío dentro del mismo
 * largo máximo que exige la API al crear la mantención (`texto(periodo, 80)`
 * en `lib/api/mantencion-programada.ts`). Un período que no exista
 * simplemente no encuentra tarjetas — no hace falta descartarlo para que el
 * tablero siga siendo usable.
 */

export type FiltrosMantenciones = {
  periodo: string;
  /** Id numérico del laboratorio, como texto (sin aulas: las mantenciones programadas son solo de laboratorio). */
  laboratorio: string;
  /** Id del soporte asignado. */
  soporte: string;
};

export const FILTROS_MANTENCIONES_VACIOS: FiltrosMantenciones = {
  periodo: '',
  laboratorio: '',
  soporte: '',
};

export const FILTRO_MANTENCION_LABEL: Record<keyof FiltrosMantenciones, string> = {
  periodo: 'período',
  laboratorio: 'laboratorio',
  soporte: 'soporte asignado',
};

/** Un id de laboratorio en la URL: entero positivo. */
export function esLaboratorioId(valor: string): boolean {
  return /^\d+$/.test(valor) && Number(valor) > 0;
}

/** Un id de soporte en la URL: el formato de los ids de usuario (`cuid`), sin validar que exista de verdad. */
export function esSoporteId(valor: string): boolean {
  return /^[a-zA-Z0-9_-]{1,64}$/.test(valor);
}

/** Un período en la URL: texto no vacío, hasta el mismo largo que acepta la API al crearlo. */
export function esPeriodo(valor: string): boolean {
  return valor.trim().length > 0 && valor.length <= 80;
}

export type FiltrosMantencionesLeidos = {
  filtros: FiltrosMantenciones;
  descartados: Array<keyof FiltrosMantenciones>;
};

export function normalizarFiltrosMantenciones(params: URLSearchParams): FiltrosMantencionesLeidos {
  const descartados: Array<keyof FiltrosMantenciones> = [];

  const tomar = (clave: keyof FiltrosMantenciones, valido: (valor: string) => boolean): string => {
    const crudo = params.get(clave);
    if (crudo === null || crudo === '') return '';
    if (!valido(crudo)) {
      descartados.push(clave);
      return '';
    }
    return crudo;
  };

  const filtros: FiltrosMantenciones = {
    periodo: tomar('periodo', esPeriodo),
    laboratorio: tomar('laboratorio', esLaboratorioId),
    soporte: tomar('soporte', esSoporteId),
  };

  return { filtros, descartados };
}

/**
 * A diferencia de `aConsulta` (reportes), acá siempre se escribe
 * `vista=mantenciones`, pase lo que pase con los filtros: si no se
 * reafirmara, limpiar un filtro (o cambiar cualquiera) reconstruiría la URL
 * sin esa marca, y como el default del tablero es la vista de reportes, la
 * pestaña "Mantenciones programadas" se vería de nuevo como "Reportes".
 */
export function aConsultaMantenciones(filtros: FiltrosMantenciones): string {
  const params = new URLSearchParams();
  params.set('vista', 'mantenciones');
  if (filtros.periodo) params.set('periodo', filtros.periodo);
  if (filtros.laboratorio) params.set('laboratorio', filtros.laboratorio);
  if (filtros.soporte) params.set('soporte', filtros.soporte);
  return params.toString();
}

export function hayFiltroMantenciones(filtros: FiltrosMantenciones): boolean {
  return !!filtros.periodo || !!filtros.laboratorio || !!filtros.soporte;
}

/** "el período", "el período y el laboratorio": para el aviso de descartados. */
export function listarDescartadosMantenciones(descartados: Array<keyof FiltrosMantenciones>): string {
  const nombres = descartados.map((clave) => FILTRO_MANTENCION_LABEL[clave]);
  if (nombres.length <= 1) return nombres[0] ?? '';
  return `${nombres.slice(0, -1).join(', ')} y ${nombres[nombres.length - 1]}`;
}
