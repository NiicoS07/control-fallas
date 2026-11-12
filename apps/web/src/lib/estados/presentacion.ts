/** Presentación de los estados de dominio. Los valores wire/API siguen siendo enums. */
const ETIQUETAS: Record<string, string> = {
  PENDIENTE: "Pendiente", EN_REVISION: "En revisión", REPARADO: "Reparado", CERRADO: "Cerrado", CANCELADO: "Cancelado",
  ACTIVO: "Activo", INACTIVO: "Inactivo", DADO_BAJA: "Dado de baja", OK: "Ok", FALLA_REPORTADA: "Falla reportada", EN_REPARACION: "En reparación",
  APLICADO: "Aplicado", CON_FALLA: "Con falla", OMITIDO: "Omitido", BORRADOR: "Borrador", ABIERTA: "Abierta", CERRADA: "Cerrada", CARGADA: "Cargada",
  INVITED: "Invitado", ACTIVE: "Activo", DISABLED: "Deshabilitado", PREPARATION: "Preparación", SUSPENDED: "Suspendido", ARCHIVED: "Archivado",
};

export function etiquetaEstado(value: string | null | undefined, tipo?: string | null): string {
  const raw = String(value ?? "").trim();
  if (!raw) return "Desconocido";
  if (raw.toUpperCase() === "REPARADO" && String(tipo ?? "").toUpperCase() === "SOLICITUD") {
    return "Completado";
  }
  if (ETIQUETAS[raw.toUpperCase()]) return ETIQUETAS[raw.toUpperCase()];
  const words = raw.toLocaleLowerCase("es-CL").replace(/[_-]+/g, " ").replace(/\s+/g, " ");
  return words.charAt(0).toLocaleUpperCase("es-CL") + words.slice(1);
}

export function colorEstado(value: string | null | undefined): string {
  switch (String(value ?? "").toUpperCase()) {
    case "PENDIENTE": return "border-amber-200 bg-amber-100 text-amber-800 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200";
    case "EN_REVISION": return "border-blue-200 bg-blue-100 text-blue-800 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-200";
    case "REPARADO": case "APLICADO": return "border-emerald-200 bg-emerald-100 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200";
    case "CERRADO": return "border-violet-200 bg-violet-100 text-violet-800 dark:border-violet-800 dark:bg-violet-950/50 dark:text-violet-200";
    case "CANCELADO": case "DADO_BAJA": case "FALLA_REPORTADA": case "CON_FALLA": return "border-red-200 bg-red-100 text-red-800 dark:border-red-800 dark:bg-red-950/50 dark:text-red-200";
    case "EN_REPARACION": return "border-orange-200 bg-orange-100 text-orange-800 dark:border-orange-800 dark:bg-orange-950/50 dark:text-orange-200";
    case "OK": case "ACTIVO": return "border-teal-200 bg-teal-100 text-teal-800 dark:border-teal-800 dark:bg-teal-950/50 dark:text-teal-200";
    case "OMITIDO": case "INACTIVO": return "border-slate-300 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200";
    default: return "border-gray-200 bg-gray-100 text-gray-700 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200";
  }
}

export const ESTADOS_TICKET_TERMINALES = ["REPARADO", "CERRADO", "CANCELADO"] as const;
export function partitionTickets<T extends { estado: string }>(tickets: T[]) {
  const terminales = new Set<string>(ESTADOS_TICKET_TERMINALES);
  return {
    open: tickets.filter(ticket => !terminales.has(ticket.estado.toUpperCase())),
    closed: tickets.filter(ticket => terminales.has(ticket.estado.toUpperCase())),
  };
}
