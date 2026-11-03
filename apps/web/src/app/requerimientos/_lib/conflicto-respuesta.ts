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
  observaciones: string | null;
};

/** Lo que el formulario tiene abierto cuando llega el 409. */
export type LocalRespuesta = {
  lineas: readonly LineaFormulario[];
  observaciones: string;
};

export type ResumenConflicto = {
  /** Cuántas líneas tiene el formulario abierto, ya descartando las filas vacías. */
  lineasLocal: number;
  /** Cuántas líneas tiene la respuesta que el servidor guardó mientras tanto. */
  lineasServidor: number;
  /**
   * Si las observaciones del servidor son distintas de las que el formulario
   * tiene ahora. Importa igual que las líneas: "descartar" las reemplaza y
   * "reemplazar" las pisa, así que la elección tiene que avisar de las dos
   * cosas, no solo de las líneas.
   */
  observacionesCambiaron: boolean;
};

export function resumenConflicto(local: LocalRespuesta, servidor: RespuestaServidor): ResumenConflicto {
  return {
    lineasLocal: lineasParaGuardar(local.lineas).length,
    lineasServidor: servidor.lineas.length,
    observacionesCambiaron: (servidor.observaciones ?? '').trim() !== local.observaciones.trim(),
  };
}

export type EleccionConflicto = 'reemplazar' | 'descartar';

/**
 * Resultado de la elección: el `lineas`/`observaciones`/`version` con que el
 * formulario debe seguir, ya resuelto el conflicto.
 *
 * - `reemplazar`: se mantiene lo que la persona escribió (líneas Y
 *   observaciones); solo se actualiza la `version` a la que el servidor
 *   tiene ahora, para que el próximo intento de guardar no vuelva a chocar.
 *   Es una decisión consciente de perder lo que el servidor tenía.
 * - `descartar`: se reemplaza el formulario entero —líneas y observaciones—
 *   por lo que el servidor acaba de devolver, como si se hubiera abierto
 *   recién. Dejar las observaciones locales a medias (solo cambiar líneas)
 *   mostraría una combinación que nadie guardó nunca.
 */
export function aplicarEleccionConflicto(
  eleccion: EleccionConflicto,
  local: LocalRespuesta,
  servidor: RespuestaServidor,
): { lineas: LineaFormulario[]; observaciones: string; version: number | null } {
  if (eleccion === 'descartar') {
    return {
      lineas: lineasDesdeServidor(servidor.lineas),
      observaciones: servidor.observaciones ?? '',
      version: servidor.version,
    };
  }
  return { lineas: [...local.lineas], observaciones: local.observaciones, version: servidor.version };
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
