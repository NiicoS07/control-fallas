// Traduccion del error de crear una SOLICITUD a un texto claro para el
// docente. Separado de SolicitudModal.tsx para poder probarlo sin React,
// mismo patron que ticketCreateErrors.ts y labDetailErrors.ts.
//
// A diferencia de una falla, una solicitud no choca con tickets activos
// (EQUIPO_CON_TICKET_ACTIVO no aplica aqui, ver POST /api/tickets), asi que
// los codigos que puede devolver esta ruta (BAD_REQUEST, CREDENCIAL_SIN_EQUIPO,
// CONFLICT, FORBIDDEN, NOT_FOUND, WRITE_CONFLICT) ya llegan con un mensaje en
// espanol pensado para mostrarse tal cual (`apiMessage`, ver IpcInvokeError en
// lib/ipc.ts). Por eso no hace falta traducir cada codigo a mano: alcanza con
// preferir ese mensaje y caer a uno generico solo si no vino.

export interface ErrorCrearSolicitud {
  code?: string;
  mensaje: string;
}

export function describirErrorCrearSolicitud(error: { code?: string; apiMessage?: string } | undefined): ErrorCrearSolicitud {
  const code = error?.code;
  const mensaje = error?.apiMessage
    || (code ? `Error al enviar la solicitud (${code})` : 'Error al enviar la solicitud');
  return { code, mensaje };
}
