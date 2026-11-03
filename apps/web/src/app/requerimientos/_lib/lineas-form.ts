/**
 * Armado del formulario de líneas de una respuesta (laboratorio o aula).
 *
 * El PUT de `/api/requerimientos/campanas/[id]/respuestas` reemplaza la lista
 * completa de líneas de una vez (ver `parseLineas` en
 * `lib/api/requirements-command.ts`), así que el formulario trabaja igual:
 * un arreglo que se edita entero y se manda entero. `id` es una clave de
 * cliente (no viaja al servidor) para que React no pierda el foco de una fila
 * al agregar o quitar otra.
 *
 * Puro: nada de `fetch` ni de React, para que el armado y el round-trip con
 * el servidor se prueben sin montar la pantalla.
 */

import { newUuid } from '@/lib/uuid';

export type TipoLinea = 'SOFTWARE' | 'HARDWARE' | 'OTRO';
export type PrioridadLinea = 'BAJA' | 'MEDIA' | 'ALTA';

export type LineaFormulario = {
  id: string;
  tipo: TipoLinea;
  descripcion: string;
  versionPedida: string;
  cantidad: number;
  prioridad: PrioridadLinea;
};

/** Una línea nueva y vacía, con los defaults que ya usa el servidor cuando no se los manda. */
export function lineaVacia(): LineaFormulario {
  return {
    id: newUuid(),
    tipo: 'SOFTWARE',
    descripcion: '',
    versionPedida: '',
    cantidad: 1,
    prioridad: 'MEDIA',
  };
}

export function agregarLinea(lineas: LineaFormulario[]): LineaFormulario[] {
  return [...lineas, lineaVacia()];
}

export function quitarLinea(lineas: LineaFormulario[], id: string): LineaFormulario[] {
  return lineas.filter((linea) => linea.id !== id);
}

export function actualizarLinea(
  lineas: LineaFormulario[],
  id: string,
  cambios: Partial<Omit<LineaFormulario, 'id'>>,
): LineaFormulario[] {
  return lineas.map((linea) => (linea.id === id ? { ...linea, ...cambios } : linea));
}

/** Lo que devuelve el servidor para una línea, tal como lo trae `respuestaSelect`. */
export type LineaDelServidor = {
  tipo: string;
  descripcion: string;
  versionPedida: string | null;
  cantidad: number;
  prioridad: string;
};

/** Servidor -> formulario: al abrir el formulario de un espacio con respuesta ya cargada. */
export function lineasDesdeServidor(lineas: readonly LineaDelServidor[]): LineaFormulario[] {
  return lineas.map((linea) => ({
    id: newUuid(),
    tipo: linea.tipo as TipoLinea,
    descripcion: linea.descripcion,
    versionPedida: linea.versionPedida ?? '',
    cantidad: linea.cantidad,
    prioridad: linea.prioridad as PrioridadLinea,
  }));
}

export type LineaParaGuardar = {
  tipo: TipoLinea;
  descripcion: string;
  versionPedida: string | null;
  cantidad: number;
  prioridad: PrioridadLinea;
};

/**
 * Formulario -> servidor: recorta espacios, descarta la clave de cliente y
 * las filas sin descripción (una fila vacía que alguien agregó y no llegó a
 * llenar no debería bloquear el guardado del resto).
 */
export function lineasParaGuardar(lineas: readonly LineaFormulario[]): LineaParaGuardar[] {
  return lineas
    .filter((linea) => linea.descripcion.trim().length > 0)
    .map((linea) => ({
      tipo: linea.tipo,
      descripcion: linea.descripcion.trim(),
      versionPedida: linea.versionPedida.trim() || null,
      cantidad: linea.cantidad,
      prioridad: linea.prioridad,
    }));
}
