export type TicketMiDia = {
  id: number; titulo: string | null; estado: string; tipo: string; prioridad: string | null;
  ubicacion: string; fechaReporte: string; asignadoA?: string | null; asignadoANombre?: string | null;
};
export function saludoPorHora(hora: number): string { return hora < 12 ? 'Buenos días' : hora < 20 ? 'Buenas tardes' : 'Buenas noches'; }
export function ticketsParaTomar<T extends { prioridad: string | null; fechaReporte: string }>(tickets: T[]): T[] {
  const orden = { ALTA: 0, MEDIA: 1 } as const;
  return tickets.filter((t) => t.prioridad === 'ALTA' || t.prioridad === 'MEDIA').sort((a, b) =>
    orden[a.prioridad as keyof typeof orden] - orden[b.prioridad as keyof typeof orden] || new Date(a.fechaReporte).getTime() - new Date(b.fechaReporte).getTime());
}
export function mantencionesPendientes<T extends { columna: string; asignados: { usuarioId: string }[] }>(items: T[], usuarioId: string): T[] {
  return items.filter((item) => item.columna === 'SIN_TOMAR' || item.asignados.some((a) => a.usuarioId === usuarioId));
}
export function leerPreferenciaMiDia(valor: string | null): 'mi-dia' | 'mapa' { return valor === 'mapa' ? 'mapa' : 'mi-dia'; }
export function preferenciaMiDia(usuarioId: string): 'mi-dia' | 'mapa' {
  try { return leerPreferenciaMiDia(localStorage.getItem(`inicio:vista:${usuarioId}`)); } catch { return 'mi-dia'; }
}
export function contarIndicadores(tickets: { asignadoA?: string | null; prioridad: string | null; estado: string }[], usuarioId: string) {
 const activos = tickets.filter(t => !['REPARADO','CERRADO','CANCELADO'].includes(t.estado));
 return { paraTomar: activos.filter(t => !t.asignadoA && (t.prioridad === 'ALTA' || t.prioridad === 'MEDIA')).length, propios: activos.filter(t => t.asignadoA === usuarioId).length };
}
