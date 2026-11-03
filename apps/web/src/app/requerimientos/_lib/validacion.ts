/**
 * Validaciones de cliente para el formulario de requerimientos, alineadas con
 * los límites que impone el servidor en `lib/api/requirements-command.ts`
 * (`LIMITES_TEXTO`, `LINEAS_MAX`) y con el `CHECK` de longitud de la
 * migración `20261103100000_requerimientos_semestrales`.
 *
 * Los valores están duplicados a propósito y no importados: ese módulo trae
 * `@prisma/client`, y un componente de cliente no puede arrastrar eso al
 * bundle del navegador. Si el servidor sube un límite, este archivo hay que
 * actualizarlo a mano — el servidor sigue siendo la autoridad y rechaza
 * cualquier valor que se le escape a esta validación (una copia vieja solo
 * deja pasar un error al servidor en vez de evitarlo antes).
 *
 * Es puro: nada de `fetch` ni de React, para que los límites se prueben sin
 * montar la pantalla.
 */

export const LIMITES = {
  periodo: 20,
  observaciones: 1000,
  descripcion: 500,
  versionPedida: 60,
  cantidadMax: 9999,
  lineasMax: 200,
} as const;

export type LineaValidable = {
  descripcion: string;
  /** `null` es "sin versión pedida" (lo que manda `lineasParaGuardar`), no un error. */
  versionPedida: string | null;
  cantidad: number;
};

/** El primer error de una línea, o `null` si está lista para guardar. */
export function validarLinea(linea: LineaValidable): string | null {
  const descripcion = linea.descripcion.trim();
  if (!descripcion) return 'La descripción es obligatoria';
  if (descripcion.length > LIMITES.descripcion) {
    return `La descripción no puede pasar de ${LIMITES.descripcion} caracteres`;
  }
  if ((linea.versionPedida ?? '').trim().length > LIMITES.versionPedida) {
    return `La versión no puede pasar de ${LIMITES.versionPedida} caracteres`;
  }
  if (!Number.isInteger(linea.cantidad) || linea.cantidad < 1 || linea.cantidad > LIMITES.cantidadMax) {
    return `La cantidad debe ser un entero entre 1 y ${LIMITES.cantidadMax}`;
  }
  return null;
}

/**
 * El primer error de la lista completa, incluido el tope de líneas. `null`
 * cuando toda la respuesta está lista para el PUT.
 */
export function validarLineas(lineas: LineaValidable[]): string | null {
  if (lineas.length > LIMITES.lineasMax) {
    return `Una respuesta no puede tener más de ${LIMITES.lineasMax} líneas`;
  }
  for (let indice = 0; indice < lineas.length; indice += 1) {
    const error = validarLinea(lineas[indice]);
    if (error) return `Línea ${indice + 1}: ${error}`;
  }
  return null;
}

export function validarObservaciones(observaciones: string): string | null {
  if (observaciones.length > LIMITES.observaciones) {
    return `Las observaciones no pueden pasar de ${LIMITES.observaciones} caracteres`;
  }
  return null;
}

export function validarPeriodo(periodo: string): string | null {
  const valor = periodo.trim();
  if (!valor) return 'El periodo es obligatorio';
  if (valor.length > LIMITES.periodo) return `El periodo no puede pasar de ${LIMITES.periodo} caracteres`;
  return null;
}

/**
 * Las dos fechas se validan juntas, igual que `parseVentana` del servidor: la
 * invariante es entre ellas, no por separado.
 */
export function validarVentana(fechaApertura: string, fechaLimite: string): string | null {
  if (!fechaApertura) return 'La fecha de apertura es obligatoria';
  if (!fechaLimite) return 'La fecha límite es obligatoria';
  const apertura = new Date(fechaApertura);
  const limite = new Date(fechaLimite);
  if (Number.isNaN(apertura.getTime()) || Number.isNaN(limite.getTime())) return 'Fechas inválidas';
  if (limite <= apertura) return 'La fecha límite debe ser posterior a la fecha de apertura';
  return null;
}
