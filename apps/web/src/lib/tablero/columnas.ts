import { ESTADOS_TICKET_TERMINALES, esTicketCerrado } from "@/lib/tickets/estados";
/**
 * Tablero de reportes (RF041): columnas y orden de las tarjetas.
 *
 * Es lógica pura, sin React ni Prisma, por dos razones: la usan a la vez la
 * ruta del tablero (servidor) y el componente que lo dibuja (cliente), y es
 * la parte que conviene tener cubierta por tests sin base de datos.
 *
 * El tablero es de solo lectura (decisión del usuario, 2026-10-26): no hay
 * mapa de transiciones acá. Los estados de un ticket avanzan por el proceso
 * normal (la app móvil), no arrastrando tarjetas.
 */

import { etiquetaEstado } from "@/lib/estados/presentacion";

export const ESTADOS_TABLERO = [
  'PENDIENTE',
  'EN_REVISION',
  'REPARADO',
  'CERRADO',
  'CANCELADO',
] as const;

export type EstadoTablero = (typeof ESTADOS_TABLERO)[number];

/** Estados cuyas columnas se muestran recortadas a las últimas N, por fecha de cierre. */
export const ESTADOS_TERMINALES = ESTADOS_TICKET_TERMINALES;

export const ESTADO_LABEL = Object.fromEntries(
  ESTADOS_TABLERO.map(estado => [estado, etiquetaEstado(estado)]),
) as Record<EstadoTablero, string>;

export type TipoTablero = 'FALLA' | 'MANTENCION' | 'SOLICITUD';
export type PrioridadTablero = 'BAJA' | 'MEDIA' | 'ALTA';

/** Roles de la web. El docente (credencial de escritorio) no entra al tablero. */
export type RolTablero = 'ADMIN' | 'SOPORTE_TECNICO';

/** Una tarjeta del tablero: lo justo para dibujarla. */
export type TarjetaTablero = {
  id: number;
  titulo: string;
  estado: EstadoTablero;
  tipo: TipoTablero;
  prioridad: PrioridadTablero;
  /** Nombre legible del laboratorio o aula, ya armado por la API. */
  ubicacion: string;
  /** Clave del espacio (`lab:12` / `aula:3`), la misma que usa el filtro. */
  espacio: string | null;
  asignadoA: string | null;
  asignadoANombre: string | null;
  cantidadEquipos: number;
  /** ISO. */
  fechaReporte: string;
  /** ISO, solo en cerrados y cancelados. */
  fechaCierre: string | null;
  /**
   * `true` si este usuario puede abrir el detalle (`GET /api/tickets/[id]`
   * responde 200 con el mismo usuario). Lo calcula el servidor con la misma
   * regla de `authorize()` que usa el detalle, para que nunca puedan
   * divergir. Una tarjeta con `false` no ofrece enlace: queda marcada
   * "asignado a X" para no perder la visión general.
   */
  puedeAbrir: boolean;
};

/* ------------------------------ Orden ------------------------------ */

const RANGO_PRIORIDAD: Record<PrioridadTablero, number> = { ALTA: 0, MEDIA: 1, BAJA: 2 };

/**
 * Orden de una columna abierta: prioridad alta primero y, a igual prioridad, el
 * más antiguo arriba (es el que lleva más tiempo esperando). El `id` desempata
 * para que el orden sea total y el tablero no baile entre recargas.
 */
export function compararAbiertas(a: TarjetaTablero, b: TarjetaTablero): number {
  const porPrioridad = RANGO_PRIORIDAD[a.prioridad] - RANGO_PRIORIDAD[b.prioridad];
  if (porPrioridad !== 0) return porPrioridad;
  const porFecha = Date.parse(a.fechaReporte) - Date.parse(b.fechaReporte);
  if (porFecha !== 0) return porFecha;
  return a.id - b.id;
}

/**
 * Orden de las columnas terminales: lo último que se cerró o canceló arriba. En
 * un ticket ya cerrado la prioridad no dice nada, y estas columnas se muestran
 * recortadas a las últimas N, así que lo útil es tener lo reciente a la vista.
 */
export function compararTerminales(a: TarjetaTablero, b: TarjetaTablero): number {
  const fechaA = Date.parse(a.fechaCierre ?? a.fechaReporte);
  const fechaB = Date.parse(b.fechaCierre ?? b.fechaReporte);
  if (fechaA !== fechaB) return fechaB - fechaA;
  return b.id - a.id;
}

export function ordenarColumna(estado: EstadoTablero, tarjetas: TarjetaTablero[]): TarjetaTablero[] {
  const comparador = esTicketCerrado(estado) ? compararTerminales : compararAbiertas;
  return [...tarjetas].sort(comparador);
}
