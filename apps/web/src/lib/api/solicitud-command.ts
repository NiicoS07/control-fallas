import { EstadoTicket, ResultadoSolicitud, TipoReporte } from '@prisma/client';
import { ApiError } from './rest';

/**
 * Reglas de una SOLICITUD (pedir instalar o cambiar algo), en un solo lugar
 * porque las comparten cuatro rutas: crear, marcar el resultado de un equipo,
 * abrir una falla enlazada y cerrar.
 *
 * Lo que distingue una solicitud de una falla:
 *
 * - **Nunca toca el `estadoTecnico` de un equipo.** Nada está roto: pedir que
 *   instalen AlmaLinux no deja la sala en «Falla reportada». Esto vale al
 *   crearla, al ejecutarla, al cerrarla, al editarla, al cancelarla y al
 *   reabrirla; cada ruta que mueve equipos se salta ese tramo cuando el ticket
 *   es una solicitud.
 * - **Cada equipo lleva su propio `resultado`.** Que a unos equipos les falle
 *   la instalación no cierra ni cancela la solicitud: queda abierta con esos
 *   equipos a la vista.
 * - **El `resultado` manda y el `estado` del item lo sigue** (ver
 *   `estadoItemPorResultado`), así las reglas genéricas de ticket —pasar a
 *   REPARADO cuando no queda nada pendiente, admitir cierre— siguen valiendo
 *   sin duplicarlas.
 */

export const DETALLE_MAX = 1000;

/** Resultados que impiden cerrar: el equipo sigue sin resolverse. */
const RESULTADOS_QUE_BLOQUEAN_CIERRE: ResultadoSolicitud[] = [
  ResultadoSolicitud.PENDIENTE,
  ResultadoSolicitud.CON_FALLA,
];

/** Resultados que exigen que soporte escriba un `detalle` explicando por qué. */
const RESULTADOS_QUE_EXIGEN_DETALLE: ResultadoSolicitud[] = [
  ResultadoSolicitud.CON_FALLA,
  ResultadoSolicitud.OMITIDO,
];

export function esSolicitud(ticket: { tipo: TipoReporte }): boolean {
  return ticket.tipo === TipoReporte.SOLICITUD;
}

/**
 * `undefined` si el campo no viene; 400 si viene con un valor que no existe.
 * Mismo contrato que los parsers de `ticket-clasificacion.ts`: quien llama
 * decide si el campo era obligatorio.
 */
export function parseResultadoSolicitud(raw: unknown, label = 'resultado'): ResultadoSolicitud | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined;
  // `hasOwnProperty` y no `in`: el enum de Prisma es un objeto literal, así que
  // `in` recorre la cadena de prototipos y `'constructor'` pasaría el
  // validador para terminar como una función en el `where` de Prisma.
  if (typeof raw === 'string' && Object.prototype.hasOwnProperty.call(ResultadoSolicitud, raw)) {
    return ResultadoSolicitud[raw as keyof typeof ResultadoSolicitud];
  }
  throw new ApiError(
    400,
    'BAD_REQUEST',
    `El ${label} debe ser ${Object.values(ResultadoSolicitud).join(', ')}`,
  );
}

export function parseDetalle(raw: unknown, label = 'detalle'): string | null {
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  if (!value) return null;
  if (value.length > DETALLE_MAX) {
    throw new ApiError(400, 'BAD_REQUEST', `El ${label} no puede pasar de ${DETALLE_MAX} caracteres`);
  }
  return value;
}

/**
 * El `estado` que le corresponde al item según su resultado. APLICADO y
 * OMITIDO son «resuelto» (el equipo ya no tiene nada por hacer); PENDIENTE y
 * CON_FALLA vuelven a PENDIENTE, que es lo que mantiene la solicitud abierta.
 */
export function estadoItemPorResultado(resultado: ResultadoSolicitud): EstadoTicket {
  return resultado === ResultadoSolicitud.APLICADO || resultado === ResultadoSolicitud.OMITIDO
    ? EstadoTicket.REPARADO
    : EstadoTicket.PENDIENTE;
}

type ItemConResultado = { id: number; equipoId: number; resultado: ResultadoSolicitud | null };

/**
 * Lo que decide si una solicitud se puede cerrar: los equipos que siguen
 * PENDIENTE o CON_FALLA la bloquean; los OMITIDO la dejan cerrar pero exigen
 * comentario y la marcan «con excepciones». Un item sin `resultado` (no
 * debería existir en una solicitud, pero el modelo lo permite porque la
 * columna es opcional para las fallas) cuenta como pendiente.
 */
export function evaluarCierreSolicitud(items: ItemConResultado[]): {
  bloqueados: ItemConResultado[];
  omitidos: ItemConResultado[];
} {
  return {
    bloqueados: items.filter(
      (item) => item.resultado === null || RESULTADOS_QUE_BLOQUEAN_CIERRE.includes(item.resultado),
    ),
    omitidos: items.filter((item) => item.resultado === ResultadoSolicitud.OMITIDO),
  };
}

/** 409 con la lista de equipos que impiden el cierre, para que el cliente los pueda señalar. */
export function assertSolicitudCerrable(items: ItemConResultado[]): { omitidos: ItemConResultado[] } {
  const { bloqueados, omitidos } = evaluarCierreSolicitud(items);
  if (!items.length) {
    throw new ApiError(409, 'CONFLICT', 'La solicitud no tiene equipos');
  }
  if (bloqueados.length) {
    throw new ApiError(
      409,
      'CONFLICT',
      'Quedan equipos pendientes o con falla: marca el resultado de todos antes de cerrar',
      {
        equipos: bloqueados.map((item) => ({
          itemId: item.id,
          equipoId: item.equipoId,
          resultado: item.resultado,
        })),
      },
    );
  }
  return { omitidos };
}

/** `detalle` obligatorio en CON_FALLA (el síntoma) y en OMITIDO (el por qué). */
export function assertDetalleSegunResultado(
  resultado: ResultadoSolicitud,
  detalle: string | null,
): void {
  if (RESULTADOS_QUE_EXIGEN_DETALLE.includes(resultado) && !detalle) {
    throw new ApiError(
      400,
      'BAD_REQUEST',
      `Un equipo ${resultado} necesita un detalle que explique por qué`,
    );
  }
}
