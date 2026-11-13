/** Construye el destino público o administrativo de la ficha de un equipo. */
export function hrefDetalleEquipo(equipoId: number, admin = false): string | undefined {
  if (!Number.isInteger(equipoId) || equipoId <= 0) return undefined;
  return `${admin ? "/admin" : ""}/equipos/detalle/${equipoId}`;
}
