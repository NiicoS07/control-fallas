// Traduccion del error de crear una SOLICITUD a un texto claro para el
// docente. Separado de SolicitudModal.tsx para poder probarlo sin React,
// mismo patron que ticketCreateErrors.ts y labDetailErrors.ts.
//
// A diferencia de una falla, una solicitud no choca con tickets activos
// (EQUIPO_CON_TICKET_ACTIVO no aplica aqui, ver POST /api/tickets), asi que
// casi todos los codigos que puede devolver esta ruta (BAD_REQUEST,
// CREDENCIAL_SIN_EQUIPO, CONFLICT, FORBIDDEN, NOT_FOUND, WRITE_CONFLICT) ya
// llegan con un mensaje en espanol pensado para mostrarse tal cual
// (`apiMessage`, ver IpcInvokeError en lib/ipc.ts). Pero no siempre viene: un
// error que main.ts lanza el mismo (AUTH_REQUIRED, INVALID_INPUT) o uno de
// red/inesperado (INTERNAL_ERROR, sin conexion) no trae `apiMessage`. En esos
// casos NUNCA se muestra el codigo crudo (revision fria, hallazgo 1): se cae
// a un texto generico en espanol, reutilizando la traduccion que ya existe en
// ticketCreateErrors.ts para los dos codigos que comparten sentido exacto.

import { describirErrorCrearTicket } from './ticketCreateErrors';

export interface ErrorCrearSolicitud {
  code?: string;
  mensaje: string;
}

// Solo los codigos cuya traduccion en ticketCreateErrors.ts describe
// exactamente lo mismo para una solicitud (no reusar CONFLICT ni
// EQUIPO_CON_TICKET_ACTIVO: su texto ahi es especifico de una falla con otro
// ticket activo, que no es el caso de una solicitud).
const CODIGOS_CON_TRADUCCION_COMPARTIDA = new Set(['CREDENCIAL_SIN_LABORATORIO', 'CREDENCIAL_SIN_EQUIPO', 'WRITE_CONFLICT']);

const MENSAJE_GENERICO_SIN_CODIGO = 'No se pudo enviar la solicitud. Verifica tu conexión e inténtalo de nuevo.';

export function describirErrorCrearSolicitud(error: { code?: string; apiMessage?: string } | undefined): ErrorCrearSolicitud {
  const code = error?.code;
  if (error?.apiMessage) {
    return { code, mensaje: error.apiMessage };
  }
  if (code && CODIGOS_CON_TRADUCCION_COMPARTIDA.has(code)) {
    return { code, mensaje: describirErrorCrearTicket({ code }).mensaje };
  }
  // Sin apiMessage y sin traduccion propia (AUTH_REQUIRED, INVALID_INPUT,
  // INTERNAL_ERROR, sin red, etc.): texto generico, nunca el codigo crudo.
  return { code, mensaje: MENSAJE_GENERICO_SIN_CODIGO };
}
