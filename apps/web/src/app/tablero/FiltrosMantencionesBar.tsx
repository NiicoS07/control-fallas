"use client";

import { RefreshCw, X } from "lucide-react";
import { hayFiltroMantenciones, type FiltrosMantenciones } from "@/lib/tablero/filtros-mantenciones";

/**
 * Barra de filtros de la vista "Mantenciones programadas": período,
 * laboratorio y soporte asignado, sin aulas. Mismo patrón que
 * `FiltrosTablero`: no guarda estado ni valida nada, los valores viven en la
 * URL y ya vienen normalizados.
 */

export type OpcionFiltro = { valor: string; etiqueta: string };

const control =
  "rounded-lg border border-gray-200 bg-white px-2 py-1.5 text-xs text-gray-700 focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)] dark:border-zinc-700 dark:bg-zinc-900 dark:text-gray-200";

export default function FiltrosMantencionesBar({
  filtros,
  periodos,
  laboratorios,
  soportes,
  recargando,
  onCambiar,
  onLimpiar,
  onRecargar,
}: {
  filtros: FiltrosMantenciones;
  periodos: OpcionFiltro[];
  laboratorios: OpcionFiltro[];
  soportes: OpcionFiltro[];
  recargando: boolean;
  onCambiar: (cambio: Partial<FiltrosMantenciones>) => void;
  onLimpiar: () => void;
  onRecargar: () => void;
}) {
  const filtrado = hayFiltroMantenciones(filtros);

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-gray-200/70 bg-gray-50/80 px-3 py-2.5 dark:border-zinc-700/50 dark:bg-zinc-900/50">
      <select
        aria-label="Filtrar por período"
        value={filtros.periodo}
        onChange={(e) => onCambiar({ periodo: e.target.value })}
        className={control}
      >
        <option value="">Todo período</option>
        {periodos.map((p) => (
          <option key={p.valor} value={p.valor}>
            {p.etiqueta}
          </option>
        ))}
      </select>

      <select
        aria-label="Filtrar por laboratorio"
        value={filtros.laboratorio}
        onChange={(e) => onCambiar({ laboratorio: e.target.value })}
        className={`${control} max-w-[14rem]`}
      >
        <option value="">Todo laboratorio</option>
        {laboratorios.map((l) => (
          <option key={l.valor} value={l.valor}>
            {l.etiqueta}
          </option>
        ))}
      </select>

      <select
        aria-label="Filtrar por soporte asignado"
        value={filtros.soporte}
        onChange={(e) => onCambiar({ soporte: e.target.value })}
        className={`${control} max-w-[12rem]`}
      >
        <option value="">Todo soporte</option>
        {soportes.map((s) => (
          <option key={s.valor} value={s.valor}>
            {s.etiqueta}
          </option>
        ))}
      </select>

      <div className="ml-auto flex items-center gap-1.5">
        {filtrado && (
          <button
            type="button"
            onClick={onLimpiar}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-gray-600 transition hover:bg-gray-200/70 dark:text-gray-300 dark:hover:bg-zinc-700/60"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            Quitar filtros
          </button>
        )}
        <button
          type="button"
          onClick={onRecargar}
          disabled={recargando}
          className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs text-gray-600 transition hover:bg-gray-200/70 disabled:opacity-50 dark:text-gray-300 dark:hover:bg-zinc-700/60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${recargando ? "animate-spin" : ""}`} aria-hidden="true" />
          {recargando ? "Actualizando…" : "Actualizar"}
        </button>
      </div>
    </div>
  );
}
