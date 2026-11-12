"use client";

import { ArrowLeftRight, LockKeyhole, Monitor, Projector, UserRound } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  alternarSeleccion,
  calcularTamanoCeldaMiniPlano,
  equipoActivoMiniPlano,
  invertirSeleccion,
  leyendaMiniPlano,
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
  tamano?: "mini" | "medio" | "grande";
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
  ESTUDIANTE: "Puesto de estudiante",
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
  if (type === "PASILLO") return "border-transparent bg-gradient-to-br from-zinc-100/25 to-zinc-200/40 dark:from-zinc-700/20 dark:to-zinc-800/40";
  if (type === "BLOQUEADO") return "border-amber-200/70 bg-amber-50/60 dark:border-amber-400/40 dark:bg-amber-500/10";
  if (type === "PROYECTOR") return "border-dashed border-violet-300 bg-violet-50 dark:border-violet-400/60 dark:bg-violet-500/15";
  if (type === "DOCENTE") return "border-sky-200 bg-sky-50/60 dark:border-sky-400/40 dark:bg-sky-500/10";
  if (type === "ESTUDIANTE") return "border-zinc-200 bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900";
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
  activo: boolean;
  onSelect: (id: number) => void;
  onMarkedInteraction: () => void;
  onArrow: (event: React.KeyboardEvent<HTMLButtonElement>, row: number, column: number) => void;
}

function EquipoCell({ slot, row, column, selected, marked, medio, staticCell, pulse, marcaPrimaria, activo, onSelect, onMarkedInteraction, onArrow }: EquipoCellProps) {
  const id = slot.equipoId!;
  const fullLabel = getSlotLabel(slot);
  const label = `${fullLabel}${selected ? ", seleccionado" : ""}${marked ? ", equipo marcado" : ""}, fila ${row + 1}, posición ${column + 1}`;

  const className = `relative flex aspect-square min-w-0 flex-col items-center justify-center gap-0.5 rounded-lg border border-zinc-200 bg-white text-zinc-700 transition-colors dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200 ${
    activo ? "border-green-300 bg-green-50 text-green-700 dark:border-green-400/60 dark:bg-green-500/20 dark:text-green-200" : ""
  } ${
    selected
      ? "border-blue-300 bg-blue-50 text-blue-700 dark:border-blue-400/60 dark:bg-blue-500/20 dark:text-blue-200"
      : activo ? "" : "border-zinc-200 dark:border-zinc-700"
  } ${marked ? `${pulse ? (marcaPrimaria ? "miniplano-pulse-primary" : "miniplano-pulse-danger") : ""} ${marcaPrimaria ? "border-blue-300 bg-blue-50 text-blue-700 dark:border-blue-400/60 dark:bg-blue-500/20 dark:text-blue-200" : "border-red-300 bg-red-50 text-red-700 dark:border-red-400/60 dark:bg-red-500/20 dark:text-red-200"}` : ""} hover:border-zinc-300 dark:hover:border-zinc-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-300/70`;
  const content = (
    <Monitor
      aria-hidden="true"
      className="shrink-0"
      style={{ width: medio ? "min(28px, 72%)" : "min(20px, 72%)", height: medio ? "min(28px, 72%)" : "min(20px, 72%)" }}
      strokeWidth={1.8}
    />
  );

  if (staticCell) {
    return <div aria-hidden="true" title={fullLabel} className={className} style={{ width: "100%", minWidth: 0, aspectRatio: "1 / 1" }}>
      {content}
      {slot.type === "PROYECTOR" && <Projector aria-hidden="true" className="absolute left-0.5 top-0.5 h-3 w-3 text-violet-600 dark:text-violet-200" />}
      {slot.type === "DOCENTE" && slot.equipo?.rol === "DOCENTE" && <UserRound aria-hidden="true" className="absolute right-0.5 top-0.5 h-2.5 w-2.5 rounded-full bg-blue-500 p-0.5 text-white" />}
    </div>;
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
      {slot.type === "PROYECTOR" && <Projector aria-hidden="true" className="absolute left-0.5 top-0.5 h-3 w-3 text-violet-600 dark:text-violet-200" />}
      {slot.type === "DOCENTE" && slot.equipo?.rol === "DOCENTE" && <UserRound aria-hidden="true" className="absolute right-0.5 top-0.5 h-2.5 w-2.5 rounded-full bg-blue-500 p-0.5 text-white" />}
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
  tonoResaltado = "primario",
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
  const medio = !compacto && tamano !== "mini";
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
            className="flex aspect-square min-w-0 items-center justify-center rounded-lg border border-zinc-200 bg-white dark:border-zinc-700 dark:bg-zinc-950"
            style={{ width: "100%", minWidth: 0, aspectRatio: "1 / 1" }}
          >
          <span className={`relative flex h-full w-full items-center justify-center rounded-[5px] ${getSlotStyle(slot.type)}`}>
            {slot.type === "PROYECTOR" && <Projector aria-hidden="true" className="h-4 w-4 text-violet-700 dark:text-violet-200" />}
            {slot.type === "DOCENTE" && <UserRound aria-hidden="true" className="h-4 w-4 text-sky-700 dark:text-sky-200" />}
            {slot.type === "ESTUDIANTE" && <Monitor aria-hidden="true" className="h-4 w-4 text-gray-400 dark:text-gray-400" />}
            {slot.type === "BLOQUEADO" && <LockKeyhole aria-hidden="true" className="h-3.5 w-3.5 text-amber-800 dark:text-amber-200" />}
            {slot.type === "PASILLO" && <ArrowLeftRight aria-hidden="true" className="h-3.5 w-3.5 text-zinc-500 dark:text-zinc-400" />}
          </span>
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
            activo={equipoActivoMiniPlano(slot.equipo)}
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
          Algunos equipos no tienen ubicación en el plano.
        </p>
      )}
      {leyendaMiniPlano(compacto ? "mini" : tamano).length > 0 && (
        <details className="text-xs text-zinc-600 dark:text-zinc-300">
          <summary className="w-fit cursor-pointer select-none">¿Qué significan las casillas?</summary>
          <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1.5">
            {leyendaMiniPlano(compacto ? "mini" : tamano).map((item) => (
              <li key={item.tipo} className="inline-flex items-center gap-1.5">
                {item.tipo === "equipo" && <Monitor aria-hidden="true" className="h-3.5 w-3.5" />}
                {item.tipo === "proyector" && <Projector aria-hidden="true" className="h-3.5 w-3.5 text-violet-600" />}
                {item.tipo === "docente" && <UserRound aria-hidden="true" className="h-3.5 w-3.5 text-sky-600" />}
                {item.tipo === "pasillo" && <ArrowLeftRight aria-hidden="true" className="h-3.5 w-3.5" />}
                {item.tipo === "vacio" && <span aria-hidden="true" className="h-3 w-3 rounded border border-dashed border-zinc-400" />}
                {item.tipo === "seleccion" && <span aria-hidden="true" className="h-3 w-3 rounded border border-blue-300 bg-blue-50 dark:border-blue-400/60 dark:bg-blue-500/20" />}
                {item.tipo === "falla" && <span aria-hidden="true" className="h-3 w-3 rounded border border-red-300 bg-red-50 dark:border-red-400/60 dark:bg-red-500/20" />}
                <span>{item.etiqueta}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
      <style jsx global>{`
        @keyframes miniplano-pulse-danger {
          50% { outline: 3px solid rgb(239 68 68 / 20%); outline-offset: 2px; }
        }
        @keyframes miniplano-pulse-primary {
          50% { outline: 3px solid rgb(59 130 246 / 20%); outline-offset: 2px; }
        }
        .miniplano-pulse-danger { animation: miniplano-pulse-danger 900ms ease-in-out infinite; }
        .miniplano-pulse-primary { animation: miniplano-pulse-primary 900ms ease-in-out infinite; }
        @media (prefers-reduced-motion: reduce) {
          .miniplano-pulse-danger, .miniplano-pulse-primary { animation: none; }
        }
      `}</style>
    </section>
  );
}
