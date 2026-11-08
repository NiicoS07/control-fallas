import type { Equipo, LabSummary, EstadoAgregado } from "./types";

/**
 * Calcula el estado agregado de un laboratorio basado en sus equipos
 * Prioridad: FALLA_REPORTADA > EN_REPARACION > DADO_BAJA > INACTIVO > ACTIVO
 */
export function summarizeLab(labId: number, equipos: Equipo[]): LabSummary {
  const counts = {
    ACTIVO: 0,
    INACTIVO: 0,
    FALLA_REPORTADA: 0,
    EN_REPARACION: 0,
    DADO_BAJA: 0,
  };

  // Contar equipos por estado
  for (const equipo of equipos) {
    if (equipo.estado in counts) {
      counts[equipo.estado]++;
    }
  }

  // Determinar el peor estado (prioridad)
  let status: EstadoAgregado = "ACTIVO";

  if (counts.FALLA_REPORTADA > 0) {
    status = "FALLA_REPORTADA";
  } else if (counts.EN_REPARACION > 0) {
    status = "EN_REPARACION";
  } else if (counts.DADO_BAJA > 0) {
    status = "DADO_BAJA";
  } else if (counts.INACTIVO > 0) {
    status = "INACTIVO";
  }

  return {
    labId,
    counts,
    status,
    updatedAt: Date.now(),
  };
}
