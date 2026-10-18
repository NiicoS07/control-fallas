/**
 * Etiquetas y colores del registro interno de mantenciones, compartidos por la
 * carga rápida, el panel y el historial del equipo.
 *
 * Los colores son intencionalmente fríos: una mantención no es una falla, así
 * que el rojo queda reservado para lo que sí significa un problema.
 */

import { diaLocal, formatearFechaHoraOGuion, formatearFechaOGuion } from "@/lib/fechas";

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

/**
 * Fecha y fecha-hora en hora de Chile, igual que el resto de las pantallas
 * (`lib/fechas`): antes usaban `toLocaleString`/`toLocaleDateString` sin
 * zona, así que se veían corridas fuera de Chile.
 */
export function formatFechaCorta(fecha: string | Date): string {
  return formatearFechaOGuion(fecha);
}

export function formatFechaHora(fecha: string | Date): string {
  return formatearFechaHoraOGuion(fecha);
}

/**
 * `yyyy-mm-dd` para los `<input type="date">` de los filtros: el día
 * **chileno**, no el del dispositivo, porque es lo que `registroWhere`
 * (`lib/api/maintenance-command.ts`) interpreta como día local al armar el
 * filtro.
 */
export function fechaInput(fecha: Date): string {
  return diaLocal(fecha);
}
