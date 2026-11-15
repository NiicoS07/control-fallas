import { isClosedTicket } from "./statusPresentation";
export interface TicketActionError {
  code?: string;
  status?: number;
  apiMessage?: string;
  message?: string;
}

export interface TicketActionAccess {
  reportadoPor?: string | null;
  asignadoA?: string | null;
  asignadoANombre?: string | null;
  estado?: string | null;
}

export type TicketActionDecision = { allowed: true } | { allowed: false; reason: string };

/** Espeja TICKET_EDIT/TICKET_CANCEL para la credencial del escritorio. */
export function puedeActuarEnTicket(ticket: TicketActionAccess, credentialId: string): TicketActionDecision {
  if (ticket.asignadoA) {
    const quien = ticket.asignadoANombre ? ` (${ticket.asignadoANombre})` : '';
    return { allowed: false, reason: `Este ticket ya lo tomó soporte${quien}; ya no se puede editar ni cancelar. Puedes escribir en el chat.` };
  }
  const estado = ticket.estado?.toUpperCase();
  if (isClosedTicket(estado ?? "")) {
    return { allowed: false, reason: 'Este ticket ya está cerrado o cancelado; no se puede editar ni cancelar.' };
  }
  if (!credentialId || ticket.reportadoPor !== credentialId) {
    return { allowed: false, reason: 'Solo la credencial que reportó este ticket puede editarlo o cancelarlo.' };
  }
  return { allowed: true };
}

export function puedeCancelarTicket(ticket: TicketActionAccess, credentialId: string): TicketActionDecision {
  const decision = puedeActuarEnTicket(ticket, credentialId);
  if (!decision.allowed) return decision;
  if (ticket.estado?.toUpperCase() !== 'PENDIENTE') {
    return { allowed: false, reason: 'Solo se puede cancelar un ticket pendiente.' };
  }
  return { allowed: true };
}

const fallback = 'No se pudo completar la acción. Inténtalo nuevamente.';
const isReadableSpanish = (message?: string) => !!message &&
  !/\b(FORBIDDEN|CONFLICT|NOT_FOUND|BAD_REQUEST|INTERNAL_ERROR|AUTH_REQUIRED)\b/.test(message) &&
  (/[áéíóúñ¿¡]/i.test(message) || /\b(?:ticket|operacion|equipo|permiso|credencial|reintente|modificado|cancelar|editar|estado|solo|puede|pueden|servidor|laboratorio|sesion|actualiza|datos|agregar|admite|asignado|encontrado|encontrada)\b/i.test(message));

/** Traduce errores IPC/API de acciones de tickets sin filtrar códigos internos. */
export function describirErrorAccionTicket(error: TicketActionError | null | undefined): string {
  const code = error?.code ?? error?.message;
  const status = error?.status;
  if (code === 'SERVER_UNAVAILABLE' || code === 'TIMEOUT' || code === 'ETIMEDOUT' || code === 'ECONNREFUSED') return 'No se pudo conectar con el servidor';
  if (code === 'CREDENCIAL_SIN_LABORATORIO') return 'Esta credencial no tiene laboratorio asignado. Avisa al administrador.';
  if (status === 401 || code === 'AUTH_REQUIRED' || code === 'AUTH_REVOKED' || code === 'SESSION_REVOKED' || code === 'REVOKED') return isReadableSpanish(error?.apiMessage) ? error!.apiMessage! : 'Tu sesión venció. Inicia sesión nuevamente.';
  if (status === 403 || code === 'FORBIDDEN') return isReadableSpanish(error?.apiMessage) ? error!.apiMessage! : 'No tienes permiso para esta acción.';
  if (status === 404 || code === 'NOT_FOUND') return 'No se encontró el ticket. Actualiza la lista e inténtalo nuevamente.';
  if (status === 400 || code === 'BAD_REQUEST') return isReadableSpanish(error?.apiMessage) ? error!.apiMessage! : 'Revisa los datos e inténtalo nuevamente.';
  if (status === 409 || code === 'CONFLICT' || code === 'WRITE_CONFLICT') return isReadableSpanish(error?.apiMessage) ? error!.apiMessage! : 'El ticket fue modificado o ya no admite esta acción. Actualiza e inténtalo nuevamente.';
  if (isReadableSpanish(error?.apiMessage)) return error!.apiMessage!;
  return fallback;
}
