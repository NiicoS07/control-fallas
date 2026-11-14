export type VistaEstadisticas = "fallas" | "solicitudes" | "mantenciones";

export function normalizarVistaEstadisticas(
  valor: string | null,
  puedeVerMantenciones: boolean,
): VistaEstadisticas {
  if (valor === "solicitudes") return "solicitudes";
  if (valor === "mantenciones" && puedeVerMantenciones) return "mantenciones";
  return "fallas";
}

export function tipoDashboardDeVista(
  vista: VistaEstadisticas,
): "FALLA" | "SOLICITUD" | null {
  if (vista === "mantenciones") return null;
  return vista === "solicitudes" ? "SOLICITUD" : "FALLA";
}
