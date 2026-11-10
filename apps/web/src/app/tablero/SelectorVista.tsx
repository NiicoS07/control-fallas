"use client";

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
 */
export default function SelectorVista({
  vista,
  onCambiar,
}: {
  vista: Vista;
  onCambiar: (vista: Vista) => void;
}) {
  return (
    <div
      role="tablist"
      aria-label="Vista del tablero"
      className="inline-flex gap-1 rounded-xl border border-gray-200/70 bg-gray-50/80 p-1 dark:border-zinc-700/50 dark:bg-zinc-900/50"
    >
      {TABS.map((tab) => {
        const activo = tab.valor === vista;
        return (
          <button
            key={tab.valor}
            type="button"
            role="tab"
            aria-selected={activo}
            tabIndex={activo ? 0 : -1}
            onClick={() => {
              if (!activo) onCambiar(tab.valor);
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
