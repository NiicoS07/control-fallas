/**
 * Badges de clasificación del reporte: tipo (RF039) y prioridad (RF043).
 * Los estilos viven en globals.css (`.badge-clasificacion` y compañía) para
 * poder tener variante oscura; los colores salen de los tokens de marca de la
 * institución, nunca de un rojo fijo.
 */

export type TipoReporte = "FALLA" | "MANTENCION";
export type PrioridadTicket = "BAJA" | "MEDIA" | "ALTA";

export const TIPO_REPORTE_LABEL: Record<TipoReporte, string> = {
  FALLA: "Falla",
  MANTENCION: "Mantención",
};

export const PRIORIDAD_LABEL: Record<PrioridadTicket, string> = {
  BAJA: "Baja",
  MEDIA: "Media",
  ALTA: "Alta",
};

export function esTipoReporte(value: unknown): value is TipoReporte {
  return value === "FALLA" || value === "MANTENCION";
}

export function esPrioridad(value: unknown): value is PrioridadTicket {
  return value === "BAJA" || value === "MEDIA" || value === "ALTA";
}

/** Falla usa el color primario y mantención el de acento, para distinguirlas sin salir de la marca. */
export function TipoReporteBadge({ tipo }: { tipo?: string | null }) {
  if (!esTipoReporte(tipo)) return null;
  return (
    <span
      className={`badge-clasificacion badge-marca-suave${
        tipo === "MANTENCION" ? " badge-marca-acento" : ""
      }`}
    >
      {TIPO_REPORTE_LABEL[tipo]}
    </span>
  );
}

/** Escala de intensidad del color de marca: baja tenue, media media, alta rellena. */
export function PrioridadBadge({ prioridad }: { prioridad?: string | null }) {
  if (!esPrioridad(prioridad)) return null;
  const label = `Prioridad ${PRIORIDAD_LABEL[prioridad].toLowerCase()}`;
  if (prioridad === "ALTA") {
    return <span className="badge-clasificacion badge-marca-solido">{label}</span>;
  }
  return (
    <span
      className={`badge-clasificacion badge-marca-suave ${
        prioridad === "MEDIA" ? "badge-prioridad-media" : "badge-prioridad-baja"
      }`}
    >
      {label}
    </span>
  );
}
