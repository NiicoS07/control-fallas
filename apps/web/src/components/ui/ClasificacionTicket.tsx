/**
 * Badges de clasificación del reporte: tipo (RF039) y prioridad (RF043).
 * Los estilos viven en globals.css (`.badge-clasificacion` y compañía) para
 * poder tener variante oscura; los colores salen de los tokens de marca de la
 * institución, nunca de un rojo fijo.
 *
 * Las etiquetas y los type guards viven en `lib/tickets/clasificacion-labels`,
 * suelto de React, porque las exportaciones de tickets también los necesitan y
 * `lib/export/columns.ts` no puede importar un módulo con JSX. Acá se
 * reexportan para no tocar los lugares que ya los traían desde este archivo.
 */

import {
  PRIORIDAD_LABEL,
  TIPO_REPORTE_LABEL,
  esPrioridad,
  esTipoReporte,
  type PrioridadTicket,
  type TipoReporte,
} from "@/lib/tickets/clasificacion-labels";

export {
  PRIORIDAD_LABEL,
  TIPO_REPORTE_LABEL,
  esPrioridad,
  esTipoReporte,
  type PrioridadTicket,
  type TipoReporte,
};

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
