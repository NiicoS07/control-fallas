export interface RegistroMantencionRelacionado {
  id: number;
  equipoId: number | null;
  laboratorioId: number;
  fechaRealizacion: Date | string;
}

/** Toda una sala destaca sus equipos presentes; un registro por equipo destaca solo ese equipo. */
export function idsEquiposResaltados(
  equipoId: number | null | undefined,
  equiposLaboratorio: ReadonlyArray<{ id: number }>,
): number[] {
  if (equipoId != null) return [equipoId];
  return [...new Set(equiposLaboratorio.map(({ id }) => id))];
}

/** Selecciona las mantenciones previas de ese equipo o, si era toda la sala, del mismo laboratorio. */
export function seleccionarMantencionesRelacionadas<
  T extends RegistroMantencionRelacionado,
>(
  actual: Pick<
    RegistroMantencionRelacionado,
    "id" | "equipoId" | "laboratorioId"
  >,
  registros: ReadonlyArray<T>,
  limite = 5,
): T[] {
  return registros
    .filter(
      (registro) =>
        registro.id !== actual.id &&
        (actual.equipoId != null
          ? registro.equipoId === actual.equipoId
          : registro.laboratorioId === actual.laboratorioId),
    )
    .sort(
      (a, b) =>
        new Date(b.fechaRealizacion).getTime() -
        new Date(a.fechaRealizacion).getTime(),
    )
    .slice(0, Math.max(0, limite));
}
