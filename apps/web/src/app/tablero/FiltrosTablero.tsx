"use client";

import { RefreshCw, X } from "lucide-react";
import { PRIORIDAD_LABEL, TIPO_REPORTE_LABEL } from "@/components/ui/ClasificacionTicket";

/**
 * Barra de filtros del tablero. No guarda estado: los valores viven en la URL
 * (los maneja el tablero), así una vista filtrada se puede compartir o
 * recargar y sigue siendo la misma.
 */

export type FiltrosTablero = {
  tipo: string;
  prioridad: string;
  espacio: string;
  desde: string;
  hasta: string;
  soloMios: boolean;
};

export const FILTROS_VACIOS: FiltrosTablero = {
  tipo: "",
  prioridad: "",
  espacio: "",
  desde: "",
  hasta: "",
  soloMios: false,
};

export type OpcionEspacio = { valor: string; etiqueta: string };

const control =
  "rounded-lg border border-gray-200 bg-white px-2 py-1.5 text-xs text-gray-700 focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)] dark:border-zinc-700 dark:bg-zinc-900 dark:text-gray-200";

export default function FiltrosTablero({
  filtros,
  espacios,
  puedeFiltrarMios,
  recargando,
  onCambiar,
  onLimpiar,
  onRecargar,
}: {
  filtros: FiltrosTablero;
  espacios: OpcionEspacio[];
  puedeFiltrarMios: boolean;
  recargando: boolean;
  onCambiar: (cambio: Partial<FiltrosTablero>) => void;
  onLimpiar: () => void;
  onRecargar: () => void;
}) {
  const hayFiltro =
    !!filtros.tipo ||
    !!filtros.prioridad ||
    !!filtros.espacio ||
    !!filtros.desde ||
    !!filtros.hasta ||
    filtros.soloMios;

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-gray-200/70 bg-gray-50/80 px-3 py-2.5 dark:border-zinc-700/50 dark:bg-zinc-900/50">
      <select
        aria-label="Filtrar por tipo de reporte"
        value={filtros.tipo}
        onChange={(e) => onCambiar({ tipo: e.target.value })}
        className={control}
      >
        <option value="">Todo tipo</option>
        <option value="FALLA">{TIPO_REPORTE_LABEL.FALLA}</option>
        <option value="MANTENCION">{TIPO_REPORTE_LABEL.MANTENCION}</option>
      </select>

      <select
        aria-label="Filtrar por prioridad"
        value={filtros.prioridad}
        onChange={(e) => onCambiar({ prioridad: e.target.value })}
        className={control}
      >
        <option value="">Toda prioridad</option>
        <option value="ALTA">{PRIORIDAD_LABEL.ALTA}</option>
        <option value="MEDIA">{PRIORIDAD_LABEL.MEDIA}</option>
        <option value="BAJA">{PRIORIDAD_LABEL.BAJA}</option>
      </select>

      <select
        aria-label="Filtrar por sala o laboratorio"
        value={filtros.espacio}
        onChange={(e) => onCambiar({ espacio: e.target.value })}
        className={`${control} max-w-[14rem]`}
      >
        <option value="">Toda sala</option>
        {espacios.map((espacio) => (
          <option key={espacio.valor} value={espacio.valor}>
            {espacio.etiqueta}
          </option>
        ))}
      </select>

      <div className="flex items-center gap-1.5">
        <label htmlFor="filtro-desde" className="text-xs text-gray-500 dark:text-gray-400">
          Desde
        </label>
        <input
          id="filtro-desde"
          type="date"
          value={filtros.desde}
          max={filtros.hasta || undefined}
          onChange={(e) => onCambiar({ desde: e.target.value })}
          className={control}
        />
        <label htmlFor="filtro-hasta" className="text-xs text-gray-500 dark:text-gray-400">
          hasta
        </label>
        <input
          id="filtro-hasta"
          type="date"
          value={filtros.hasta}
          min={filtros.desde || undefined}
          onChange={(e) => onCambiar({ hasta: e.target.value })}
          className={control}
        />
      </div>

      {puedeFiltrarMios && (
        <label className="flex items-center gap-1.5 text-xs text-gray-600 dark:text-gray-300">
          <input
            type="checkbox"
            checked={filtros.soloMios}
            onChange={(e) => onCambiar({ soloMios: e.target.checked })}
            className="h-3.5 w-3.5 rounded border-gray-300 text-[var(--brand-primary)] focus:ring-[var(--brand-primary)] dark:border-zinc-600 dark:bg-zinc-900"
          />
          Solo míos
        </label>
      )}

      <div className="ml-auto flex items-center gap-1.5">
        {hayFiltro && (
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
