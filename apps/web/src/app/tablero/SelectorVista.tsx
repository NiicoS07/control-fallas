"use client";

import { useRef } from "react";
import { indiceSiguienteTab } from "@/lib/tablero/selector-vista-teclado";

export type Vista = "reportes" | "mantenciones";

const TABS: { valor: Vista; etiqueta: string }[] = [
  { valor: "reportes", etiqueta: "Reportes" },
  { valor: "mantenciones", etiqueta: "Mantenciones programadas" },
];

/**
 * El selector de vista del tablero (RF041 opción B): "Reportes" (fallas,
 * solicitudes y los MANTENCION históricos no programados) y "Mantenciones
 * programadas" (su propio tablero, agrupado por avance). Cada vista vive en
 * su propio componente con sus propios filtros; esto solo decide cuál se
 * monta, vía el parámetro `vista` de la URL.
 *
 * Patrón WAI-ARIA de `tabs` con `roving tabindex`: solo la pestaña activa
 * tiene `tabIndex=0` (las demás `-1`), así que con flecha derecha/izquierda
 * (con vuelta) y Home/End el foco se mueve entre pestañas y las activa de
 * una vez (activación automática) — sin esto, con teclado solo se podía
 * enfocar la que ya estaba activa.
 */
export default function SelectorVista({
  vista,
  onCambiar,
}: {
  vista: Vista;
  onCambiar: (vista: Vista) => void;
}) {
  const botones = useRef<Array<HTMLButtonElement | null>>([]);

  const irA = (indice: number) => {
    botones.current[indice]?.focus();
    const siguiente = TABS[indice].valor;
    if (siguiente !== vista) onCambiar(siguiente);
  };

  return (
    <div
      role="tablist"
      aria-label="Vista del tablero"
      className="inline-flex gap-1 rounded-xl border border-gray-200/70 bg-gray-50/80 p-1 dark:border-zinc-700/50 dark:bg-zinc-900/50"
    >
      {TABS.map((tab, indice) => {
        const activo = tab.valor === vista;
        return (
          <button
            key={tab.valor}
            ref={(el) => {
              botones.current[indice] = el;
            }}
            type="button"
            role="tab"
            aria-selected={activo}
            tabIndex={activo ? 0 : -1}
            onClick={() => irA(indice)}
            onKeyDown={(e) => {
              const siguiente = indiceSiguienteTab(indice, e.key, TABS.length);
              if (siguiente === null) return;
              e.preventDefault();
              irA(siguiente);
            }}
            className={`rounded-lg px-3 py-1.5 text-sm font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)] ${
              activo
                ? "bg-[var(--brand-primary)] text-white"
                : "text-gray-600 hover:bg-gray-200/70 dark:text-gray-300 dark:hover:bg-zinc-700/60"
            }`}
          >
            {tab.etiqueta}
          </button>
        );
      })}
    </div>
  );
}
