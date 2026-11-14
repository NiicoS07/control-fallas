/** Un ticket sigue abierto hasta que se cierra o cancela explícitamente. */
export const ESTADOS_TICKET_TERMINALES = ["CERRADO", "CANCELADO"] as const;

export function esTicketCerrado(estado: string): boolean {
  return (ESTADOS_TICKET_TERMINALES as readonly string[]).includes(estado.trim().toUpperCase());
}

export function esTicketAbierto(estado: string): boolean {
  return !esTicketCerrado(estado);
}

export function partitionTickets<T extends { estado: string }>(tickets: T[]) {
  return {
    open: tickets.filter(ticket => esTicketAbierto(ticket.estado)),
    closed: tickets.filter(ticket => esTicketCerrado(ticket.estado)),
  };
}
