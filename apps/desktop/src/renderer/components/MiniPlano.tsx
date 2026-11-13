import React, { useEffect, useMemo, useRef, useState } from "react";
import { Lock, Monitor, Projector, User } from "lucide-react";
import {
  alternarSeleccion,
  calcularTamanoCeldaMiniPlano,
  clasesEstadoCeldaMiniPlano,
  equipoActivoMiniPlano,
  estadoCeldaMiniPlano,
  leyendaMiniPlano,
  parsearLayoutMiniPlano,
  type MiniPlanoSlot,
} from "../lib/miniplano";
import { statusLabel } from "../lib/statusPresentation";

type Mode = "ver" | "marcar" | "uno" | "varios";
type Props = {
  laboratorio: {
    id?: number;
    nombre?: string;
    layoutJson?: unknown;
    equipos?: Array<{ id: number; codigoQR?: string | null; nombre?: string | null }>;
  };
  modo?: Mode;
  equiposResaltados?: number[];
  equipoMarcado?: number | null;
  seleccion?: number[];
  onSeleccionar?: (ids: number[]) => void;
  tamano?: "mini" | "medio" | "grande";
  marcaEstatica?: boolean;
  tonoResaltado?: "peligro" | "primario";
  onEquipoClick?: (id: number) => void;
  ticketTipo?: string | null;
  bloqueado?: boolean;
  incluirTodos?: boolean;
  mostrarEstadoTecnico?: boolean;
};

const ARROW_MOVES: Record<string, [number, number]> = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
};
const SLOT_LABELS: Record<string, string> = {
  PASILLO: "Pasillo",
  VACIO: "Vacío",
  BLOQUEADO: "Bloqueado",
  DOCENTE: "Puesto docente",
  ESTUDIANTE: "Puesto de estudiante",
  PROYECTOR: "Proyector",
};

function getSlotLabel(slot: MiniPlanoSlot, includeStatus = false): string {
  if (slot.equipo) {
    const name = slot.equipo.nombre || slot.equipo.tipo?.nombre || "Equipo";
    const code = slot.equipo.codigoQR ? ` · ${slot.equipo.codigoQR}` : "";
    const status = includeStatus && slot.equipo.estadoTecnico
      ? ` · Estado: ${statusLabel(slot.equipo.estadoTecnico)}`
      : "";
    return `${name}${code}${status}`;
  }
  return slot.label || SLOT_LABELS[slot.type] || slot.type;
}

function getSlotStyle(type: string): string {
  if (type === "PASILLO") {
    return "border-transparent bg-gradient-to-br from-gray-100/20 to-gray-200/40";
  }
  if (type === "VACIO") {
    return "border-gray-200/50 bg-gradient-to-br from-gray-50/60 to-gray-100/50";
  }
  if (type === "BLOQUEADO") return "border-amber-200/70 bg-amber-50/60";
  if (type === "PROYECTOR") return "border-dashed border-violet-300 bg-violet-50";
  if (type === "DOCENTE") return "border-sky-200 bg-sky-50/60";
  if (type === "ESTUDIANTE") return "border-gray-200 bg-gray-50";
  return "border-dashed border-gray-200/70 bg-transparent";
}

function getSpecialSlotIcon(type: string) {
  if (type === "PROYECTOR") return <Projector aria-hidden="true" className="h-4 w-4 text-violet-700" />;
  if (type === "DOCENTE") return <User aria-hidden="true" className="h-4 w-4 text-sky-700" />;
  if (type === "ESTUDIANTE") return <Monitor aria-hidden="true" className="h-4 w-4 text-gray-400" />;
  if (type === "BLOQUEADO") return <Lock aria-hidden="true" className="h-3.5 w-3.5 text-amber-800" />;
  return null;
}

export default function MiniPlano({
  laboratorio,
  modo = "ver",
  equiposResaltados = [],
  equipoMarcado,
  seleccion = [],
  onSeleccionar,
  tamano = "medio",
  marcaEstatica = false,
  onEquipoClick,
  bloqueado = false,
  incluirTodos = false,
  mostrarEstadoTecnico = false,
}: Props) {
  const grid = useMemo(
    () => parsearLayoutMiniPlano(laboratorio.layoutJson),
    [laboratorio.layoutJson],
  );
  const columns = Math.max(0, ...grid.map((row) => row.length));
  const cellSize = calcularTamanoCeldaMiniPlano(tamano, columns);
  const [marcaActiva, setMarcaActiva] = useState(true);
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const markedIds = modo === "marcar" ? (equipoMarcado ? [equipoMarcado] : []) : equiposResaltados;
  const markedKey = markedIds.join(",");

  useEffect(() => {
    setMarcaActiva(true);
    const firstId = markedIds[0];
    if (!firstId) return;
    const location = grid.flatMap((row, y) => row.map((slot, x) => ({ slot, y, x })))
      .find(({ slot }) => slot.equipoId === firstId);
    if (location) buttons.current.get(`${location.y}-${location.x}`)?.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "nearest" });
  }, [modo, equipoMarcado, markedKey, grid]);

  const locatedIds = new Set(grid.flat().flatMap((slot) => (slot.equipoId ? [slot.equipoId] : [])));
  const unplaced = (laboratorio.equipos || []).filter((item) => !locatedIds.has(item.id));

  const selectEquipment = (id: number) => {
    if (bloqueado) return;
    if (modo === "ver") onEquipoClick?.(id);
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

  if (!grid.length || columns === 0) {
    return (
      <section
        aria-label={`Plano de ${laboratorio.nombre || "laboratorio"}`}
        className="rounded-xl border border-dashed border-gray-300 p-3 text-sm text-gray-600"
      >
        <p>Este laboratorio no tiene un plano válido.</p>
        {!!laboratorio.equipos?.length && (
          <ul className="mt-2 space-y-1">
            {laboratorio.equipos.map((item) => (
              <li key={item.id}>
                {item.codigoQR || item.nombre || `Equipo ${item.id}`} · Sin ubicar en el plano
              </li>
            ))}
          </ul>
        )}
      </section>
    );
  }

  const maxWidth = columns * cellSize + (columns - 1) * 4 + 16;

  return (
    <section aria-label={`Plano de ${laboratorio.nombre || "laboratorio"}`} className="space-y-2">
      <div
        className="mx-auto grid max-w-full gap-1 rounded-xl border border-gray-200 bg-gray-50 p-2"
        style={{
          width: `min(100%, ${maxWidth}px)`,
          gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
        }}
      >
        {grid.flatMap((row, y) =>
          row.map((slot, x) => {
            const id = slot.equipoId;
            const label = getSlotLabel(slot, mostrarEstadoTecnico);
            if (!id) {
              return (
                <div
                  key={`${y}-${x}`}
                  aria-hidden="true"
                  title={label}
                  className={`relative flex aspect-square min-w-0 items-center justify-center rounded-lg border ${getSlotStyle(slot.type)}`}
                >
                  {getSpecialSlotIcon(slot.type)}
                </div>
              );
            }

            const marked = modo === "marcar"
              ? marcaActiva && equipoMarcado === id
              : modo === "ver" && equiposResaltados.includes(id);
            const selected = incluirTodos || (
              modo === "uno" ? seleccion[0] === id : modo === "varios" && seleccion.includes(id)
            );
            const unavailable = (modo === "uno" || modo === "varios")
              && slot.equipo?.estadoOperativo === "DADO_BAJA";
            const disabled = bloqueado || unavailable;
            const cellState = modo === "ver"
              ? estadoCeldaMiniPlano({ selected, activo: equipoActivoMiniPlano(slot.equipo) })
              : estadoCeldaMiniPlano({ selected });
            const isPulsing = marked && !marcaEstatica;
            const title = `${label} · Fila ${y + 1}, posición ${x + 1}`;
            const iconSize = tamano === "mini" ? 14 : tamano === "grande" ? 24 : 20;
            const markClass = marked
              ? isPulsing ? "miniplano-pulse" : "miniplano-mark-static"
              : "";

            return (
              <button
                key={`${y}-${x}`}
                ref={(element) => {
                  if (element) buttons.current.set(`${y}-${x}`, element);
                  else buttons.current.delete(`${y}-${x}`);
                }}
                type="button"
                title={title}
                aria-label={`${title}${selected ? ", seleccionado" : ""}${marked ? ", marcado" : ""}`}
                aria-pressed={selected || marked}
                onClick={() => selectEquipment(id)}
                onPointerEnter={isPulsing ? () => setMarcaActiva(false) : undefined}
                onFocus={isPulsing ? () => setMarcaActiva(false) : undefined}
                onKeyDown={(event) => focusArrowTarget(event, y, x)}
                disabled={disabled}
                className={`relative flex aspect-square min-w-0 items-center justify-center rounded-lg border text-gray-500 transition-colors duration-150 hover:border-gray-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-300 ${clasesEstadoCeldaMiniPlano(cellState)} ${markClass}`}
              >
                <Monitor
                  aria-hidden="true"
                  style={{ width: `min(${iconSize}px, 55%)`, height: `min(${iconSize}px, 55%)` }}
                  strokeWidth={1.8}
                />
                {slot.type === "PROYECTOR" && (
                  <Projector aria-hidden="true" className="absolute left-0.5 top-0.5 h-3 w-3 text-violet-600" />
                )}
                {slot.type === "DOCENTE" && (
                  <span aria-hidden="true" className="absolute right-1 top-1 h-2 w-2 rounded-full bg-blue-500" />
                )}
              </button>
            );
          }),
        )}
      </div>

      {unplaced.length > 0 && (
        <div className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
          <p>Sin ubicar en el plano</p>
          <ul className="mt-1 list-inside list-disc">
            {unplaced.map((item) => (
              <li key={item.id}>{item.codigoQR || item.nombre || `Equipo ${item.id}`}</li>
            ))}
          </ul>
        </div>
      )}

      {modo === "uno" && onSeleccionar && (
        <button
          type="button"
          className="rounded-lg border border-gray-200 px-2.5 py-1 text-xs"
          onClick={() => onSeleccionar([])}
        >
          Limpiar selección
        </button>
      )}

      {tamano !== "mini" && (
        <details className="text-xs text-gray-600">
          <summary className="w-fit cursor-pointer select-none">¿Qué significan las casillas?</summary>
          <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1.5">
            {leyendaMiniPlano(tamano)
              .map((item) => (
              <li key={item.tipo} className="inline-flex items-center gap-1.5">
                {item.tipo === "equipo" && <Monitor aria-hidden="true" className="h-3.5 w-3.5" />}
                {item.tipo === "proyector" && <Projector aria-hidden="true" className="h-3.5 w-3.5 text-violet-600" />}
                {item.tipo === "docente" && <User aria-hidden="true" className="h-3.5 w-3.5 text-sky-600" />}
                {item.tipo === "pasillo" && <span aria-hidden="true" className="h-3 w-3 rounded bg-gray-200/50" />}
                {item.tipo === "vacio" && <span aria-hidden="true" className="h-3 w-3 rounded border border-dashed border-gray-400" />}
                {item.tipo === "seleccion" && <span aria-hidden="true" className="h-3 w-3 rounded border border-blue-300 bg-blue-50" />}
                <span>{item.etiqueta}</span>
              </li>
            ))}
          </ul>
        </details>
      )}

      <style>{`
        @keyframes miniplano-mark {
          0%, 100% { box-shadow: 0 0 0 1.5px rgb(59 130 246 / 0%); }
          50% { box-shadow: 0 0 0 1.5px rgb(59 130 246 / 45%); }
        }
        .miniplano-pulse { animation: miniplano-mark 1.1s ease-in-out 2; }
        .miniplano-mark-static { box-shadow: 0 0 0 1.5px rgb(59 130 246 / 60%); }
        @keyframes miniplano-reduced { 0%, 99% { box-shadow: 0 0 0 1.5px rgb(59 130 246 / 40%); } 100% { box-shadow: 0 0 0 1.5px rgb(59 130 246 / 0%); } }
        @media (prefers-reduced-motion: reduce) {
          .miniplano-pulse { animation: miniplano-reduced 3s linear forwards; }
        }
      `}</style>
    </section>
  );
}
