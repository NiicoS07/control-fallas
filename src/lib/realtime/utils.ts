import type { Equipo, LabSummary, AulaSummary, EstadoAgregado } from "./types";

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

/**
 * Calcula el estado agregado de un aula basado en sus equipos
 */
export function summarizeAula(aulaId: number, equipos: Equipo[]): AulaSummary {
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
    aulaId,
    counts,
    status,
    updatedAt: Date.now(),
  };
}

/**
 * Mapea el estado agregado a clases de color de Tailwind
 * Mantiene consistencia con el esquema actual del proyecto
 */
export function mapStatusToColorClasses(status: EstadoAgregado): {
  bg: string;
  border: string;
  text: string;
} {
  switch (status) {
    case "ACTIVO":
      return {
        bg: "bg-green-50",
        border: "border-green-300",
        text: "text-green-700",
      };
    case "INACTIVO":
      return {
        bg: "bg-blue-50",
        border: "border-blue-300",
        text: "text-blue-700",
      };
    case "FALLA_REPORTADA":
      return {
        bg: "bg-red-50",
        border: "border-red-300",
        text: "text-red-800",
      };
    case "EN_REPARACION":
      return {
        bg: "bg-yellow-50",
        border: "border-yellow-300",
        text: "text-yellow-800",
      };
    case "DADO_BAJA":
      return {
        bg: "bg-gray-600",
        border: "border-gray-700",
        text: "text-white",
      };
    default:
      return {
        bg: "bg-gray-50",
        border: "border-gray-300",
        text: "text-gray-700",
      };
  }
}

/**
 * Obtiene la clase de color sólido para badges/indicadores
 */
export function mapStatusToSolidColor(status: EstadoAgregado): string {
  switch (status) {
    case "ACTIVO":
      return "bg-green-500";
    case "INACTIVO":
      return "bg-blue-500";
    case "FALLA_REPORTADA":
      return "bg-red-500";
    case "EN_REPARACION":
      return "bg-yellow-500";
    case "DADO_BAJA":
      return "bg-gray-600";
    default:
      return "bg-gray-300";
  }
}
