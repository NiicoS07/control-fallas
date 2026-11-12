import type { TipoReporte } from "./clasificacion-labels";

export const TIPOS_HISTORIAL: readonly (TipoReporte | "")[] = ["", "FALLA", "SOLICITUD", "MANTENCION"];

export function filtrarTicketsPorTipo<T extends { tipo?: string | null }>(tickets: T[], tipo: string): T[] {
  return tipo ? tickets.filter(ticket => ticket.tipo === tipo) : tickets;
}

