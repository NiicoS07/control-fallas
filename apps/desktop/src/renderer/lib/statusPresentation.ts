export type StatusMeta = { label: string; badge: string; dot: string };
const META: Record<string, StatusMeta> = {
  PENDIENTE: { label: "Pendiente", badge: "border border-amber-200 bg-amber-100 text-amber-700", dot: "bg-amber-500" },
  EN_REVISION: { label: "En revisión", badge: "border border-blue-200 bg-blue-100 text-blue-700", dot: "bg-blue-500" },
  REPARADO: { label: "Reparado", badge: "border border-emerald-200 bg-emerald-100 text-emerald-700", dot: "bg-emerald-500" },
  CERRADO: { label: "Cerrado", badge: "border border-slate-200 bg-slate-100 text-slate-600", dot: "bg-slate-500" },
  CANCELADO: { label: "Cancelado", badge: "border border-red-200 bg-red-100 text-red-700", dot: "bg-red-500" },
  ACTIVO: { label: "Activo", badge: "border border-green-200 bg-green-100 text-green-700", dot: "bg-green-500" },
  INACTIVO: { label: "Inactivo", badge: "border border-slate-300 bg-slate-100 text-slate-700", dot: "bg-slate-500" },
  DADO_BAJA: { label: "Dado de baja", badge: "border border-red-200 bg-red-100 text-red-700", dot: "bg-red-500" },
  OK: { label: "Ok", badge: "border border-green-200 bg-green-100 text-green-700", dot: "bg-green-500" },
  FALLA_REPORTADA: { label: "Falla reportada", badge: "border border-red-200 bg-red-100 text-red-700", dot: "bg-red-500" },
  EN_REPARACION: { label: "En reparación", badge: "border border-orange-200 bg-orange-100 text-orange-700", dot: "bg-orange-500" },
  APLICADO: { label: "Aplicado", badge: "border border-emerald-200 bg-emerald-100 text-emerald-700", dot: "bg-emerald-500" },
  CON_FALLA: { label: "Con falla", badge: "border border-red-200 bg-red-100 text-red-700", dot: "bg-red-500" },
  OMITIDO: { label: "Omitido", badge: "border border-slate-300 bg-slate-100 text-slate-700", dot: "bg-slate-500" },
};
const UNKNOWN: StatusMeta = { label: "Desconocido", badge: "border border-gray-200 bg-gray-100 text-gray-600", dot: "bg-gray-400" };
export function getStatusMeta(status?: string | null, ticketType?: string | null): StatusMeta {
  const raw = String(status ?? "").trim();
  if (raw.toUpperCase() === "REPARADO" && ticketType?.toUpperCase() === "SOLICITUD") {
    return { ...META.REPARADO, label: "Completado" };
  }
  return META[raw.toUpperCase()] ?? (raw ? { ...UNKNOWN, label: raw.toLowerCase().replace(/[_-]+/g, " ").replace(/^\p{L}/u, c => c.toUpperCase()) } : UNKNOWN);
}
export function statusLabel(status?: string | null, ticketType?: string | null): string { return getStatusMeta(status, ticketType).label; }
export const CLOSED_TICKET_STATES = ["REPARADO", "CERRADO", "CANCELADO"] as const;
export function isClosedTicket(status: string): boolean { return (CLOSED_TICKET_STATES as readonly string[]).includes(status.toUpperCase()); }
export function partitionTickets<T extends { estado: string }>(tickets: T[]) {
  return { open: tickets.filter(t => !isClosedTicket(t.estado)), closed: tickets.filter(t => isClosedTicket(t.estado)) };
}
export function partitionTicketsByType<T extends { tipo?: string | null }>(tickets: T[]) {
  const normalized = (type?: string | null) => String(type || "FALLA").toUpperCase();
  return {
    FALLA: tickets.filter(t => normalized(t.tipo) === "FALLA"),
    SOLICITUD: tickets.filter(t => normalized(t.tipo) === "SOLICITUD"),
    MANTENCION: tickets.filter(t => normalized(t.tipo) === "MANTENCION"),
  };
}
