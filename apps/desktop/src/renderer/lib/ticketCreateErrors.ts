// Traduccion del error de `ticket.create` a un texto claro para un docente.
// Separado de ReporteFallaModal.tsx para poder probarlo sin React: la unica
// entrada es el `code`/`details` que ya llegaron limpios desde `lib/ipc.ts`
// (ver IpcInvokeError), nunca el texto crudo que Electron solía envolver.

export interface ConflictoEquipo {
  equipoId: number;
  equipoNombre: string;
  ticketId: number;
  estado: string;
  editable: boolean;
}

export interface ErrorCrearTicket {
  code?: string;
  mensaje: string;
  conflictos?: ConflictoEquipo[];
}

const ESTADO_TICKET_LABEL: Record<string, string> = {
  PENDIENTE: 'Pendiente',
  EN_REVISION: 'En revisión',
  REPARADO: 'Reparado',
};

export function estadoTicketLabel(estado: string): string {
  return ESTADO_TICKET_LABEL[estado] || estado;
}

function parseConflictos(details: unknown): ConflictoEquipo[] {
  const equipos = (details as { equipos?: unknown })?.equipos;
  if (!Array.isArray(equipos)) return [];
  return equipos.map((item: any) => ({
    equipoId: Number(item?.equipoId),
    equipoNombre: typeof item?.equipoNombre === 'string' && item.equipoNombre
      ? item.equipoNombre
      : `Equipo ${item?.equipoId}`,
    ticketId: Number(item?.ticketId),
    estado: String(item?.estado || ''),
    editable: Boolean(item?.editable),
  }));
}

// `err.message` ("WRITE_CONFLICT", "CONFLICT", "EQUIPO_CON_TICKET_ACTIVO",
// etc.) es el codigo de la API; `details` solo viene en el nuevo 409 de
// equipo-con-ticket-activo (ver ticket "reporte-equipo-con-ticket").
export function describirErrorCrearTicket(error: { code?: string; details?: unknown } | undefined): ErrorCrearTicket {
  const code = error?.code;
  if (code === 'EQUIPO_CON_TICKET_ACTIVO') {
    const conflictos = parseConflictos(error?.details);
    const mensaje = conflictos.length === 1
      ? `${conflictos[0].equipoNombre} ya tiene el ticket #${conflictos[0].ticketId} activo (${estadoTicketLabel(conflictos[0].estado)}).`
      : conflictos.length > 1
        ? `${conflictos.length} de los equipos seleccionados ya tienen un ticket activo.`
        : 'Uno de los equipos seleccionados ya tiene un ticket activo.';
    return { code, mensaje, conflictos };
  }
  switch (code) {
    case 'WRITE_CONFLICT':
      return { code, mensaje: 'El servidor está recibiendo muchos reportes a la vez. Espera unos segundos y vuelve a enviarlo.' };
    case 'CONFLICT':
      return { code, mensaje: 'Uno de los equipos seleccionados ya tiene un reporte activo. Actualiza la lista e inténtalo de nuevo.' };
    case 'CREDENCIAL_SIN_LABORATORIO':
      return { code, mensaje: 'Esta credencial no tiene laboratorio asignado. Avisa al administrador.' };
    case 'CREDENCIAL_SIN_EQUIPO':
      return { code, mensaje: 'Esta sala no tiene un equipo asignado. Avisa al administrador.' };
    default:
      // Cualquier otro codigo (BAD_REQUEST, NOT_FOUND, FORBIDDEN, etc.) no
      // tiene traduccion propia: se mantiene un texto generico, pero sin
      // perder el codigo, que sigue siendo util para soporte/debugging.
      return { code, mensaje: code ? `Error al enviar el reporte (${code})` : 'Error al enviar el reporte' };
  }
}
