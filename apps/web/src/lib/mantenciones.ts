/**
 * Etiquetas y colores del registro interno de mantenciones, compartidos por la
 * carga rápida, el panel y el historial del equipo.
 *
 * Los colores son intencionalmente fríos: una mantención no es una falla, así
 * que el rojo queda reservado para lo que sí significa un problema.
 */

export type Clase = "MANTENCION" | "REPARACION" | "MEJORA";

export const CLASES: Record<Clase, { label: string; badge: string; chart: string }> = {
  MANTENCION: {
    label: "Mantención",
    badge:
      "bg-sky-100 text-sky-800 border-sky-200 dark:bg-sky-500/15 dark:text-sky-200 dark:border-sky-500/40",
    chart: "#0ea5e9",
  },
  REPARACION: {
    label: "Reparación",
    badge:
      "bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-200 dark:border-amber-500/40",
    chart: "#f59e0b",
  },
  MEJORA: {
    label: "Mejora",
    badge:
      "bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-200 dark:border-emerald-500/40",
    chart: "#10b981",
  },
};

export const CLASES_ORDEN: Clase[] = ["MANTENCION", "REPARACION", "MEJORA"];

export function claseLabel(clase: string): string {
  return CLASES[clase as Clase]?.label ?? clase;
}

export function formatFechaCorta(fecha: string | Date): string {
  return new Date(fecha).toLocaleDateString("es-CL", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function formatFechaHora(fecha: string | Date): string {
  return new Date(fecha).toLocaleString("es-CL", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** `yyyy-mm-dd` para los `<input type="date">` de los filtros. */
export function fechaInput(fecha: Date): string {
  return `${fecha.getFullYear()}-${String(fecha.getMonth() + 1).padStart(2, "0")}-${String(
    fecha.getDate(),
  ).padStart(2, "0")}`;
}
