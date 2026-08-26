import { EstadoTicket, Prisma } from '@prisma/client';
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
  const ticket = await tx.ticket.findUnique({
    where: { id: ticketId },
    include: { itemsEquipo: { include: { equipo: true } } },
  });
  if (!ticket) throw new ApiError(404, 'NOT_FOUND', 'Ticket no encontrado');
  authorize(principal, action, ticket);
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
