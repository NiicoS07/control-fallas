/**
 * Tablero de mantenciones programadas: columnas y orden de las tarjetas.
 *
 * Lógica pura (sin React ni Prisma), igual que `columnas.ts`, por las mismas
 * dos razones: la comparte la ruta del tablero (servidor) con el componente
 * que lo dibuja (cliente), y es la parte que conviene tener cubierta por
 * tests sin base de datos.
 *
 * A diferencia del tablero de reportes, estas columnas NO salen del `estado`
 * crudo del ticket (PENDIENTE/EN_REVISION/CERRADO/CANCELADO): salen del
 * avance real — si alguien la tomó y si ya terminó —, que es lo que el
 * usuario quiere ver en una planificación semestral. Es de solo lectura
 * (misma decisión del usuario, 2026-10-26): no hay mapa de transiciones acá;
 * el avance sale del proceso normal en la app móvil (tomar/dejar/marcar
 * equipos/cerrar/cancelar).
 */

export const COLUMNAS_MANTENCION = [
  'SIN_TOMAR',
  'EN_CURSO',
  'COMPLETAS',
  'CANCELADAS',
] as const;

export type ColumnaMantencion = (typeof COLUMNAS_MANTENCION)[number];

/** Estas dos se muestran recortadas a las últimas N, por fecha de cierre. */
export const COLUMNAS_MANTENCION_TERMINALES: readonly ColumnaMantencion[] = [
  'COMPLETAS',
  'CANCELADAS',
];

export const COLUMNA_MANTENCION_LABEL: Record<ColumnaMantencion, string> = {
  SIN_TOMAR: 'Sin tomar',
  EN_CURSO: 'En curso',
  COMPLETAS: 'Completas',
  CANCELADAS: 'Canceladas',
};

/** El estado crudo del ticket, solo para decidir la columna terminal y la fecha de cierre. */
export type EstadoTicketMantencion = 'PENDIENTE' | 'EN_REVISION' | 'REPARADO' | 'CERRADO' | 'CANCELADO';

export type ProgresoMantencion = {
  /** Cantidad de equipos del alcance (`itemsEquipo`). */
  total: number;
  /** Equipos con resultado APLICADO: lo que cuenta como "listo". */
  listos: number;
  /** APLICADO + OMITIDO: lo que ya no queda pendiente, listo o no. */
  resueltos: number;
};

export type SoporteAsignado = { usuarioId: string; nombre: string };

/** Una tarjeta del tablero de mantenciones: lo justo para dibujarla y filtrarla. */
export type TarjetaMantencion = {
  id: number;
  titulo: string;
  descripcion: string | null;
  estado: EstadoTicketMantencion;
  periodo: string | null;
  categoria: string | null;
  /** Nombre legible del laboratorio, ya armado por la API. */
  laboratorio: string;
  /** Mismo id que usa el filtro de laboratorio: acá nunca hay aula con quien confundirlo. */
  laboratorioId: number | null;
  alcanceEspacioCompleto: boolean;
  /** Cantidad de equipos del alcance (= `progreso.total`, repetido para no obligar a leer el objeto anidado en la tarjeta). */
  cantidadEquipos: number;
  progreso: ProgresoMantencion;
  /** Equipos con resultado CON_FALLA, para el aviso discreto. */
  conFalla: number;
  /** Equipos con resultado OMITIDO, para el aviso discreto. */
  omitidos: number;
  /** Todos los soportes que la tomaron (si la dejan, salen de esta lista). */
  asignados: SoporteAsignado[];
  /** ISO. */
  fechaReporte: string;
  /** ISO, solo en completas y canceladas. */
  fechaCierre: string | null;
  /**
   * `true` si este usuario puede abrir el detalle. Lo calcula el servidor con
   * la misma regla de `authorize()` que usa el detalle (`TICKET_VIEW`), para
   * que nunca puedan divergir.
   */
  puedeAbrir: boolean;
};

/**
 * La columna de una tarjeta: terminal por `estado`, y para las abiertas,
 * según si algún soporte la tiene tomada — no según `estado` crudo (que hoy
 * coincide, pero esta vista se define por avance, no por ese detalle interno).
 */
export function columnaDeMantencion(tarjeta: {
  estado: EstadoTicketMantencion;
  asignados: readonly unknown[];
}): ColumnaMantencion {
  if (tarjeta.estado === 'CERRADO') return 'COMPLETAS';
  if (tarjeta.estado === 'CANCELADO') return 'CANCELADAS';
  return tarjeta.asignados.length > 0 ? 'EN_CURSO' : 'SIN_TOMAR';
}

/**
 * Orden de una columna abierta: la más antigua primero (la que lleva más
 * tiempo esperando). Se ordena por `fechaReporte` y no por `periodo`: el
 * período es texto libre (p. ej. "2027-1") sin garantía de orden cronológico
 * si alguien lo escribe distinto, y usar la fecha de creación evita que el
 * tablero reordene columnas por una inconsistencia de tipeo. El `id` desempata
 * para que el orden sea total y el tablero no baile entre recargas.
 */
export function compararAbiertasMantencion(a: TarjetaMantencion, b: TarjetaMantencion): number {
  const porFecha = Date.parse(a.fechaReporte) - Date.parse(b.fechaReporte);
  if (porFecha !== 0) return porFecha;
  return a.id - b.id;
}

/** Orden de las columnas terminales: lo último que terminó arriba, igual que `columnas.ts`. */
export function compararTerminalesMantencion(a: TarjetaMantencion, b: TarjetaMantencion): number {
  const fechaA = Date.parse(a.fechaCierre ?? a.fechaReporte);
  const fechaB = Date.parse(b.fechaCierre ?? b.fechaReporte);
  if (fechaA !== fechaB) return fechaB - fechaA;
  return b.id - a.id;
}

export function ordenarColumnaMantencion(
  columna: ColumnaMantencion,
  tarjetas: TarjetaMantencion[],
): TarjetaMantencion[] {
  const comparador = COLUMNAS_MANTENCION_TERMINALES.includes(columna)
    ? compararTerminalesMantencion
    : compararAbiertasMantencion;
  return [...tarjetas].sort(comparador);
}

/** "Todo el laboratorio · 6 equipos" o "4 equipos elegidos": el alcance en una línea. */
export function descripcionAlcance(tarjeta: {
  alcanceEspacioCompleto: boolean;
  cantidadEquipos: number;
}): string {
  const singular = tarjeta.cantidadEquipos === 1;
  const equipos = `${tarjeta.cantidadEquipos} ${singular ? 'equipo' : 'equipos'}`;
  return tarjeta.alcanceEspacioCompleto
    ? `Todo el laboratorio · ${equipos}`
    : `${equipos} ${singular ? 'elegido' : 'elegidos'}`;
}

/** "3 de 6 listos": el avance en una línea, para la tarjeta y su `aria-valuetext`. */
export function descripcionProgreso(progreso: ProgresoMantencion): string {
  return `${progreso.listos} de ${progreso.total} ${progreso.listos === 1 ? 'listo' : 'listos'}`;
}
