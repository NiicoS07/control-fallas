/**
 * Filtro por ubicación del buscador de equipos: piso y sala (laboratorio).
 *
 * Es lógica pura y sin red para poder probarla: la lista de pisos llega de
 * `/api/pisos` y cada equipo trae su laboratorio.
 */

export type SalaUbicacion = {
  id: number;
  nombre: string;
  numero?: string | null;
};

export type PisoUbicacion = {
  id: number;
  nombre: string;
  laboratorios: SalaUbicacion[];
};

export type FiltroUbicacion = {
  /** Id del piso como texto, o "" para todos. */
  piso: string;
  /** Id de la sala como texto, "" para todas o SIN_UBICACION. */
  sala: string;
};

export const SIN_UBICACION = "SIN_UBICACION";

export const SIN_FILTRO_UBICACION: FiltroUbicacion = { piso: "", sala: "" };

export function hayFiltroUbicacion(filtro: FiltroUbicacion): boolean {
  return filtro.piso !== "" || filtro.sala !== "";
}

/** "Laboratorio 401" o, si el nombre ya lo incluye, solo el nombre. */
export function etiquetaSala(sala: SalaUbicacion): string {
  if (!sala.numero) return sala.nombre;
  return sala.nombre.includes(sala.numero) ? sala.nombre : `${sala.nombre} ${sala.numero}`;
}

/** Salas que se ofrecen: las del piso elegido o, sin piso, todas. */
export function salasDisponibles(pisos: PisoUbicacion[], piso: string): SalaUbicacion[] {
  const elegidos = piso ? pisos.filter((candidato) => String(candidato.id) === piso) : pisos;
  return elegidos.flatMap((candidato) => candidato.laboratorios);
}

/**
 * Cambia el piso y descarta la sala si ya no pertenece a él: así no queda un
 * filtro imposible (Piso 5 + Laboratorio 401) que no trae nada.
 */
export function cambiarPiso(
  filtro: FiltroUbicacion,
  piso: string,
  pisos: PisoUbicacion[],
): FiltroUbicacion {
  const conservaSala =
    filtro.sala === "" ||
    filtro.sala === SIN_UBICACION ||
    salasDisponibles(pisos, piso).some((sala) => String(sala.id) === filtro.sala);
  return { piso, sala: conservaSala ? filtro.sala : "" };
}

export function coincideUbicacion(
  equipo: { laboratorio?: { id: number } | null },
  filtro: FiltroUbicacion,
  pisos: PisoUbicacion[],
): boolean {
  const salaDelEquipo = equipo.laboratorio?.id ?? null;

  if (filtro.sala === SIN_UBICACION) return salaDelEquipo === null;
  if (filtro.sala) return salaDelEquipo !== null && String(salaDelEquipo) === filtro.sala;
  if (filtro.piso) {
    if (salaDelEquipo === null) return false;
    return salasDisponibles(pisos, filtro.piso).some((sala) => sala.id === salaDelEquipo);
  }
  return true;
}
