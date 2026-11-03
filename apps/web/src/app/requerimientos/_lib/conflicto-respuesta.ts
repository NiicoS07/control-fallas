/**
 * Qué hacer cuando el PUT de una respuesta choca con
 * `REQUIREMENT_RESPONSE_VERSION_CONFLICT`: alguien más guardó cambios en el
 * mismo espacio mientras se editaba el formulario.
 *
 * El PUT reemplaza la lista COMPLETA de líneas (ver `respuestas/route.ts`),
 * así que un reintento silencioso con la versión nueva pisaría sin aviso lo
 * que esa otra persona acaba de cargar. En vez de eso, el 409 trae al
 * formulario a un estado de "conflicto" que exige una elección explícita:
 * seguir con lo que hay en el formulario (y perder lo del servidor) o
 * descartarlo y partir de lo que el servidor tiene ahora. Ninguna de las dos
 * pasa sin que la persona la pida.
 *
 * Puro: nada de `fetch` ni de React, para que el cálculo del resumen y la
 * elección se prueben sin montar el diálogo.
 */

import { lineasDesdeServidor, lineasParaGuardar, type LineaDelServidor, type LineaFormulario } from './lineas-form';

export type RespuestaServidor = {
  version: number | null;
  lineas: readonly LineaDelServidor[];
};

export type ResumenConflicto = {
  /** Cuántas líneas tiene el formulario abierto, ya descartando las filas vacías. */
  lineasLocal: number;
  /** Cuántas líneas tiene la respuesta que el servidor guardó mientras tanto. */
  lineasServidor: number;
};

export function resumenConflicto(lineasLocal: readonly LineaFormulario[], servidor: RespuestaServidor): ResumenConflicto {
  return {
    lineasLocal: lineasParaGuardar(lineasLocal).length,
    lineasServidor: servidor.lineas.length,
  };
}

export type EleccionConflicto = 'reemplazar' | 'descartar';

/**
 * Resultado de la elección: el `lineas`/`version` con que el formulario debe
 * seguir, ya resuelto el conflicto.
 *
 * - `reemplazar`: se mantiene lo que la persona escribió; solo se actualiza
 *   la `version` a la que el servidor tiene ahora, para que el próximo
 *   intento de guardar no vuelva a chocar. Es una decisión consciente de
 *   perder lo que el servidor tenía.
 * - `descartar`: se reemplaza el formulario por las líneas que el servidor
 *   acaba de devolver, como si se hubiera abierto recién.
 */
export function aplicarEleccionConflicto(
  eleccion: EleccionConflicto,
  lineasLocal: readonly LineaFormulario[],
  servidor: RespuestaServidor,
): { lineas: LineaFormulario[]; version: number | null } {
  if (eleccion === 'descartar') {
    return { lineas: lineasDesdeServidor(servidor.lineas), version: servidor.version };
  }
  return { lineas: [...lineasLocal], version: servidor.version };
}

/**
 * Estado del formulario frente a un conflicto: `edicion` es el estado normal,
 * `conflicto` bloquea la edición hasta que se elija una de las dos salidas de
 * `aplicarEleccionConflicto`. Separado del resto del estado del diálogo
 * (líneas, observaciones) porque es lo único que de verdad tiene una máquina
 * de estados: nunca se guarda ni se sigue editando con un conflicto abierto.
 */
export type EstadoDialogoRespuesta =
  | { fase: 'edicion' }
  | { fase: 'conflicto'; servidor: RespuestaServidor };

export type AccionDialogoRespuesta =
  | { tipo: 'RECIBIR_CONFLICTO'; servidor: RespuestaServidor }
  | { tipo: 'RESOLVER_CONFLICTO' };

export function reducirEstadoDialogo(
  estado: EstadoDialogoRespuesta,
  accion: AccionDialogoRespuesta,
): EstadoDialogoRespuesta {
  switch (accion.tipo) {
    case 'RECIBIR_CONFLICTO':
      return { fase: 'conflicto', servidor: accion.servidor };
    case 'RESOLVER_CONFLICTO':
      return { fase: 'edicion' };
  }
}
