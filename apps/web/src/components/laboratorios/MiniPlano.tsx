"use client";

import { Monitor } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  alternarSeleccion,
  calcularTamanoCeldaMiniPlano,
  invertirSeleccion,
  parsearLayoutMiniPlano,
  seleccionarTodos,
  type MiniPlanoEquipo,
  type MiniPlanoSlot,
} from "@/lib/miniplano";

export type MiniPlanoModo = "ver" | "marcar" | "uno" | "varios";

export interface MiniPlanoProps {
  laboratorio: {
    id?: number;
    nombre?: string;
    layoutJson?: unknown;
    equipos?: MiniPlanoEquipo[];
  };
  modo?: MiniPlanoModo;
  equiposResaltados?: number[];
  equipoMarcado?: number | null;
  seleccion?: number[];
  onSeleccionar?: (ids: number[]) => void;
  compacto?: boolean;
  tamano?: "mini" | "medio";
  etiquetaAccesible?: string;
  enlacePlano?: { href: string; etiqueta: string };
  marcaEstatica?: boolean;
  onEquipoClick?: (id: number) => void;
  tonoResaltado?: "peligro" | "primario";
  incluirTodos?: boolean;
}

const SLOT_LABELS: Record<string, string> = {
  PASILLO: "Pasillo",
  BLOQUEADO: "Bloqueado",
  VACIO: "Vacío",
  PROYECTOR: "Proyector",
  DOCENTE: "Docente",
};

const ARROW_MOVES: Record<string, [number, number]> = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
};

function getSlotLabel(slot: MiniPlanoSlot): string {
  if (slot.equipo) {
    const nombre = slot.equipo.nombre ?? slot.equipo.tipo?.nombre ?? "Equipo";
    return slot.equipo.codigoQR ? `${nombre} · ${slot.equipo.codigoQR}` : nombre;
  }
  return slot.label ?? SLOT_LABELS[slot.type] ?? slot.type;
}

function getSlotStyle(type: string): string {
  if (type === "PASILLO") return "border-transparent bg-zinc-200/50 dark:bg-zinc-800/70";
  if (type === "BLOQUEADO") return "border-amber-200/70 bg-amber-100/50 dark:border-amber-900/50 dark:bg-amber-950/40";
  if (type === "PROYECTOR") return "border-violet-200/70 bg-violet-100/60 dark:border-violet-900/50 dark:bg-violet-950/40";
  if (type === "DOCENTE") return "border-sky-200/70 bg-sky-100/60 dark:border-sky-900/50 dark:bg-sky-950/40";
  return "border-dashed border-zinc-200/70 bg-transparent dark:border-zinc-700/70";
}

interface EquipoCellProps {
  slot: MiniPlanoSlot;
  row: number;
  column: number;
  selected: boolean;
  marked: boolean;
  medio: boolean;
  staticCell: boolean;
  pulse: boolean;
  marcaPrimaria: boolean;
  onSelect: (id: number) => void;
  onMarkedInteraction: () => void;
  onArrow: (event: React.KeyboardEvent<HTMLButtonElement>, row: number, column: number) => void;
}

function EquipoCell({ slot, row, column, selected, marked, medio, staticCell, pulse, marcaPrimaria, onSelect, onMarkedInteraction, onArrow }: EquipoCellProps) {
  const id = slot.equipoId!;
  const fullLabel = getSlotLabel(slot);
  const label = `${fullLabel}${selected ? ", seleccionado" : ""}${marked ? ", equipo marcado" : ""}, fila ${row + 1}, posición ${column + 1}`;

  const className = `relative flex aspect-square min-w-0 flex-col items-center justify-center gap-0.5 rounded-md border bg-white text-zinc-700 transition-colors dark:bg-zinc-950 dark:text-zinc-200 ${
    selected
      ? "border-sky-600 bg-sky-100 text-sky-950 dark:border-sky-400 dark:bg-sky-900 dark:text-sky-50"
      : "border-zinc-200 dark:border-zinc-700"
  } ${marked ? `${pulse ? "miniplano-pulse" : ""} ${marcaPrimaria ? "border-sky-600 bg-sky-100 text-sky-950 dark:border-sky-400 dark:bg-sky-900 dark:text-sky-50" : "border-red-700 bg-red-600 text-white dark:border-red-400 dark:bg-red-700"}` : ""} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500`;
  const content = (
    <Monitor
      aria-hidden="true"
      className="shrink-0"
      style={{ width: medio ? "min(28px, 72%)" : "min(20px, 72%)", height: medio ? "min(28px, 72%)" : "min(20px, 72%)" }}
      strokeWidth={1.8}
    />
  );

  if (staticCell) {
    return <div aria-hidden="true" title={fullLabel} className={className} style={{ width: "100%", minWidth: 0, aspectRatio: "1 / 1" }}>{content}</div>;
  }
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={selected}
      title={fullLabel}
      onClick={() => onSelect(id)}
      onPointerEnter={marked ? onMarkedInteraction : undefined}
      onFocus={marked ? onMarkedInteraction : undefined}
      onTouchStart={marked ? onMarkedInteraction : undefined}
      onKeyDown={(event) => onArrow(event, row, column)}
      className={className}
      style={{ width: "100%", minWidth: 0, aspectRatio: "1 / 1" }}
    >
      {content}
    </button>
  );
}

export default function MiniPlano({
  laboratorio,
  modo = "ver",
  equiposResaltados = [],
  equipoMarcado,
  seleccion = [],
  onSeleccionar,
  compacto = false,
  tamano = "medio",
  etiquetaAccesible,
  enlacePlano,
  marcaEstatica = false,
  onEquipoClick,
  tonoResaltado = "peligro",
  incluirTodos = false,
}: MiniPlanoProps) {
  const grid = useMemo(() => parsearLayoutMiniPlano(laboratorio.layoutJson), [laboratorio.layoutJson]);
  const [marcaActiva, setMarcaActiva] = useState(true);
  useEffect(() => setMarcaActiva(true), [modo, equipoMarcado]);
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const ids = [...new Set(grid.flat().flatMap((slot) => slot.equipoId ? [slot.equipoId] : []))];
  const located = new Set(ids);
  const unplaced = (laboratorio.equipos ?? []).filter((item) => !located.has(item.id));
  const columns = Math.max(0, ...grid.map((row) => row.length));
  const medio = !compacto && tamano === "medio";
  const cellSize = calcularTamanoCeldaMiniPlano(tamano, columns, compacto);

  const select = (id: number) => {
    if (modo === "ver") {
      onEquipoClick?.(id);
      return;
    }
    if (modo === "uno") onSeleccionar?.([id]);
    if (modo === "varios") onSeleccionar?.(alternarSeleccion(seleccion, id));
  };

  const focusArrowTarget = (
    event: React.KeyboardEvent<HTMLButtonElement>,
    row: number,
    column: number,
  ) => {
    const move = ARROW_MOVES[event.key];
    if (!move) return;
    event.preventDefault();
    let nextRow = row + move[0];
    let nextColumn = column + move[1];
    while (grid[nextRow]?.[nextColumn] && !grid[nextRow][nextColumn].equipoId) {
      nextRow += move[0];
      nextColumn += move[1];
    }
    if (grid[nextRow]?.[nextColumn]?.equipoId) {
      buttons.current.get(`${nextRow}-${nextColumn}`)?.focus();
    }
  };

  const renderedCells = grid.flatMap((row, y) =>
    row.map((slot, x) => {
      if (!slot.equipoId) {
        return (
          <div
            key={`${y}-${x}`}
            aria-hidden="true"
            title={getSlotLabel(slot)}
            className="flex aspect-square items-center justify-center rounded-md border"
            style={{ width: "100%", minWidth: 0, aspectRatio: "1 / 1" }}
          >
            <span className={`h-full w-full rounded-[5px] ${getSlotStyle(slot.type)}`} />
          </div>
        );
      }
      const id = slot.equipoId;
      const selected = incluirTodos || (modo === "varios"
        ? seleccion.includes(id)
        : modo === "uno"
          ? seleccion[0] === id
          : modo === "ver" && equiposResaltados.includes(id));
      const marked = (modo === "marcar" && marcaActiva && equipoMarcado === id) || (modo === "ver" && tonoResaltado === "peligro" && equiposResaltados.includes(id));
      return (
        <div key={`${y}-${x}`} ref={(element) => {
          const button = element?.querySelector("button");
          if (button) buttons.current.set(`${y}-${x}`, button);
          else buttons.current.delete(`${y}-${x}`);
        }}>
          <EquipoCell
            slot={slot}
            row={y}
            column={x}
            selected={selected}
            marked={marked}
            medio={medio}
            staticCell={Boolean(enlacePlano)}
            pulse={!marcaEstatica && modo === "marcar"}
            marcaPrimaria={modo === "marcar" && tonoResaltado === "primario"}
            onSelect={select}
            onMarkedInteraction={() => setMarcaActiva(false)}
            onArrow={focusArrowTarget}
          />
        </div>
      );
    }),
  );

  if (!grid.length || columns === 0) {
    return (
      <section
        aria-label={etiquetaAccesible ?? `Plano de ${laboratorio.nombre ?? "laboratorio"}`}
        className="rounded-xl border border-dashed border-zinc-300 p-3 text-sm text-zinc-600 dark:border-zinc-700 dark:text-zinc-300"
      >
        <p>Este laboratorio no tiene un plano válido.</p>
        {(laboratorio.equipos?.length ?? 0) > 0 && (
          <ul className="mt-2 list-inside list-disc">
            {laboratorio.equipos!.map((equipo) => (
              <li key={equipo.id}>{equipo.codigoQR ?? equipo.nombre ?? `Equipo ${equipo.id}`}</li>
            ))}
          </ul>
        )}
      </section>
    );
  }

  return (
    <section
      aria-label={etiquetaAccesible ?? `Plano de ${laboratorio.nombre ?? "laboratorio"}`}
      className="space-y-2"
    >
      {modo === "varios" && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className="rounded-lg border px-2.5 py-1 text-xs dark:border-zinc-700" onClick={() => onSeleccionar?.(seleccionarTodos(ids))}>
            Todo el laboratorio
          </button>
          <button type="button" className="rounded-lg border px-2.5 py-1 text-xs dark:border-zinc-700" onClick={() => onSeleccionar?.(invertirSeleccion(seleccion, ids))}>
            Invertir
          </button>
        </div>
      )}
      <div className="mx-auto max-w-full">
        {enlacePlano ? (
          <Link href={enlacePlano.href} aria-label={enlacePlano.etiqueta} className="mx-auto block max-w-full rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500">
            <div
              className="mx-auto grid max-w-full gap-1 rounded-xl border border-zinc-200 bg-zinc-50 p-2 dark:border-zinc-800 dark:bg-zinc-900"
              style={{ width: `min(100%, ${columns * cellSize + (columns - 1) * 4 + 16}px)`, gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
            >{renderedCells}</div>
          </Link>
        ) : (
          <div
          className="mx-auto grid max-w-full gap-1 rounded-xl border border-zinc-200 bg-zinc-50 p-2 dark:border-zinc-800 dark:bg-zinc-900"
          style={{ width: `min(100%, ${columns * cellSize + (columns - 1) * 4 + 16}px)`, gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
          >{renderedCells}</div>
        )}
      </div>
      {unplaced.length > 0 && (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          Sin ubicar en el plano: {unplaced.map((equipo) => equipo.codigoQR ?? `Equipo ${equipo.id}`).join(", ")}
        </p>
      )}
      <style jsx global>{`
        @keyframes miniplano-pulse {
          50% { outline: 4px solid rgb(245 158 11 / 35%); outline-offset: 3px; }
        }
        .miniplano-pulse { outline: 1px solid rgb(245 158 11 / 20%); animation: miniplano-pulse 900ms ease-in-out infinite; }
        @media (prefers-reduced-motion: reduce) {
          .miniplano-pulse { animation: none; outline: 3px solid currentColor; }
        }
      `}</style>
    </section>
  );
}
