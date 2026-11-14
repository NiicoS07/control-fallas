import { EstadoTicket, Prisma, TipoReporte } from '@prisma/client';
import { assertSolicitudNoConvertida } from './solicitud-conversion';
import { ApiError } from './rest';
import { authorize, AuthorizationAction } from '@/lib/auth/authorize';
import type { AuthenticatedPrincipal } from '@/lib/auth/session';

export function numericId(raw: string, label = 'ID'): number {
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) {
    throw new ApiError(400, 'BAD_REQUEST', `${label} invalido`);
  }
  return value;
}

export function principalName(principal: AuthenticatedPrincipal): string {
  return principal.kind === 'USER' ? principal.email : principal.username;
}

const displayNameCache = new WeakMap<object, Map<string, Promise<string>>>();

export function displayNameFor(
  tx: Prisma.TransactionClient,
  principal: AuthenticatedPrincipal,
): Promise<string> {
  if (principal.kind !== "USER") return Promise.resolve(principal.username);
  const cache = displayNameCache.get(tx) ?? new Map<string, Promise<string>>();
  displayNameCache.set(tx, cache);
  const cached = cache.get(principal.id);
  if (cached) return cached;
  const pending = tx.usuario.findFirst({
    where: { id: principal.id, tenantId: principal.tenantId },
    select: { nombre: true, apellido: true, email: true },
  }).then((user) => user
    ? [user.nombre, user.apellido].filter(Boolean).join(" ").trim() || user.email
    : principal.email);
  cache.set(principal.id, pending);
  return pending;
}

export function principalAuthorType(principal: AuthenticatedPrincipal): string {
  return principal.kind === 'DESKTOP_CREDENTIAL' ? 'DOCENTE' : principal.role;
}

export async function loadTicketForCommand(
  tx: Prisma.TransactionClient,
  principal: AuthenticatedPrincipal,
  ticketId: number,
  action: AuthorizationAction,
  _includeItems = false,
) {
  return loadTicketForTypedCommand(tx, principal, ticketId, { falla: action, solicitud: action });
}

/**
 * Para los comandos cuya autorización depende de si el ticket es una solicitud
 * o una falla: una solicitud la ejecuta solo su soporte asignado y la reabren
 * solo admin o ese soporte, mientras que en una falla el admin repara y la
 * credencial que reportó puede pedir la reapertura.
 *
 * El `authorize()` va **antes** de cualquier comprobación del tipo, y por eso
 * la acción se elige leyendo el ticket pero sin haber respondido nada todavía:
 * `authorize()` evalúa el tenant primero, así que un ticket de otro tenant
 * sigue saliendo como 404 con cualquiera de las dos acciones, y nunca como un
 * 403 o un 409 que delataría que existe.
 */
export async function loadTicketForTypedCommand(
  tx: Prisma.TransactionClient,
  principal: AuthenticatedPrincipal,
  ticketId: number,
  acciones: { falla: AuthorizationAction; solicitud: AuthorizationAction },
) {
  const ticket = await tx.ticket.findUnique({
    where: { id: ticketId },
    include: { asignaciones: true, itemsEquipo: { include: { equipo: true } } },
  });
  if (!ticket) throw new ApiError(404, 'NOT_FOUND', 'Ticket no encontrado');
  authorize(principal, ticket.tipo === TipoReporte.SOLICITUD ? acciones.solicitud : acciones.falla, ticket);
  if (ticket.mantencionProgramada && !['TICKET_VIEW', 'TICKET_COMMENT'].includes(ticket.tipo === TipoReporte.SOLICITUD ? acciones.solicitud : acciones.falla)) {
    throw new ApiError(409, 'CONFLICT', 'Usa las acciones de mantención programada');
  }
  if (acciones.solicitud !== 'TICKET_VIEW') await assertSolicitudNoConvertida(tx, ticket);
  return ticket;
}

export function assertTicketState(
  current: EstadoTicket,
  allowed: EstadoTicket[],
  message: string,
): void {
  if (!allowed.includes(current)) {
    throw new ApiError(409, 'CONFLICT', message, { estadoActual: current });
  }
}
