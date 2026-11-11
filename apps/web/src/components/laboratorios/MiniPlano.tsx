"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { alternarSeleccion, parsearLayoutMiniPlano, seleccionarTodos, invertirSeleccion, type MiniPlanoEquipo } from "@/lib/miniplano";

export type MiniPlanoModo = "ver" | "marcar" | "uno" | "varios";
export interface MiniPlanoProps {
  laboratorio: { id?: number; nombre?: string; layoutJson?: unknown; equipos?: MiniPlanoEquipo[] };
  modo?: MiniPlanoModo;
  equiposResaltados?: number[];
  equipoMarcado?: number | null;
  seleccion?: number[];
  onSeleccionar?: (ids: number[]) => void;
  compacto?: boolean;
  etiquetaAccesible?: string;
}

const NOMBRES: Record<string, string> = { PASILLO: "Pasillo", BLOQUEADO: "Bloqueado", VACIO: "Vacío", PROYECTOR: "Proyector", DOCENTE: "Docente" };
export default function MiniPlano({ laboratorio, modo = "ver", equiposResaltados = [], equipoMarcado, seleccion = [], onSeleccionar, compacto = false, etiquetaAccesible }: MiniPlanoProps) {
  const grid = useMemo(() => parsearLayoutMiniPlano(laboratorio.layoutJson), [laboratorio.layoutJson]);
  const [marcaActiva, setMarcaActiva] = useState(true);
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const ids = [...new Set(grid.flat().map((slot) => slot.equipoId).filter((id): id is number => id !== undefined))];
  const located = new Set(ids);
  const unplaced = (laboratorio.equipos ?? []).filter((item) => !located.has(item.id));
  useEffect(() => {
    if (modo !== "marcar" || equipoMarcado == null) return;
    setMarcaActiva(true);
    const timer = window.setTimeout(() => setMarcaActiva(false), 8000);
    return () => window.clearTimeout(timer);
  }, [modo, equipoMarcado]);
  const clearMark = () => { if (modo === "marcar") setMarcaActiva(false); };
  const select = (id: number) => { if (modo === "uno") onSeleccionar?.([id]); else if (modo === "varios") onSeleccionar?.(alternarSeleccion(seleccion, id)); };
  const title = (slot: (typeof grid)[number][number]) => slot.equipo ? `${slot.equipo.nombre ?? slot.equipo.tipo?.nombre ?? "Equipo"}${slot.equipo.codigoQR ? ` · ${slot.equipo.codigoQR}` : ""}` : slot.label ?? NOMBRES[slot.type] ?? slot.type;
  if (!grid.length || !grid.some((row) => row.length)) return <section aria-label={etiquetaAccesible ?? `Plano de ${laboratorio.nombre ?? "laboratorio"}`} className="rounded-xl border border-dashed border-zinc-300 p-4 text-sm text-zinc-600 dark:border-zinc-700 dark:text-zinc-300"><p>Este laboratorio no tiene un plano válido.</p>{(laboratorio.equipos?.length ?? 0) > 0 && <ul className="mt-2 list-inside list-disc">{laboratorio.equipos!.map((eq) => <li key={eq.id}>{eq.codigoQR ?? eq.nombre ?? `Equipo ${eq.id}`}</li>)}</ul>}</section>;
  return <section aria-label={etiquetaAccesible ?? `Plano de ${laboratorio.nombre ?? "laboratorio"}`} onMouseMove={clearMark} onTouchStart={clearMark} className="space-y-3">
    {modo === "varios" && <div className="flex flex-wrap gap-2"><button type="button" className="rounded-lg border px-3 py-1.5 text-sm dark:border-zinc-700" onClick={() => onSeleccionar?.(seleccionarTodos(ids))}>Todo el laboratorio</button><button type="button" className="rounded-lg border px-3 py-1.5 text-sm dark:border-zinc-700" onClick={() => onSeleccionar?.(invertirSeleccion(seleccion, ids))}>Invertir</button></div>}
    <div className="overflow-x-auto rounded-xl border border-zinc-200 bg-zinc-50 p-2 dark:border-zinc-800 dark:bg-zinc-900"><div className="grid min-w-[280px] gap-1.5" style={{ gridTemplateColumns: `repeat(${Math.max(...grid.map((r) => r.length))}, minmax(0, 1fr))` }}>
      {grid.flatMap((row, y) => row.map((slot, x) => {
        if (!slot.equipoId) return <div key={`${y}-${x}`} aria-hidden="true" title={title(slot)} className={`aspect-square min-w-0 rounded-md border border-zinc-200 dark:border-zinc-700 ${slot.type === "PASILLO" ? "bg-zinc-200/70 dark:bg-zinc-800" : slot.type === "BLOQUEADO" ? "bg-amber-100 dark:bg-amber-950/50" : "bg-white dark:bg-zinc-950"}`} />;
        const id = slot.equipoId; const selected = modo === "varios" ? seleccion.includes(id) : modo === "uno" ? seleccion[0] === id : equiposResaltados.includes(id); const marked = modo === "marcar" && marcaActiva && equipoMarcado === id;
        return <button ref={(el) => { const k = `${y}-${x}`; if (el) buttons.current.set(k, el); else buttons.current.delete(k); }} key={`${y}-${x}`} type="button" aria-label={`${title(slot)}${selected ? ", seleccionado" : ""}${marked ? ", equipo marcado" : ""}, fila ${y + 1}, posición ${x + 1}`} aria-pressed={modo === "uno" || modo === "varios" ? selected : undefined} title={title(slot)} onClick={() => select(id)} onKeyDown={(event) => { const moves: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }; const move = moves[event.key]; if (!move) return; event.preventDefault(); let yy = y + move[0], xx = x + move[1]; while (grid[yy]?.[xx] && !grid[yy][xx].equipoId) { yy += move[0]; xx += move[1]; } if (grid[yy]?.[xx]?.equipoId) buttons.current.get(`${yy}-${xx}`)?.focus(); }} className={`relative flex aspect-square min-w-0 items-center justify-center rounded-md border text-[10px] font-semibold sm:text-xs ${compacto ? "p-0.5" : "p-1"} ${selected ? "border-sky-600 bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-100" : "border-zinc-300 bg-white text-zinc-700 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200"} ${marked ? "miniplano-pulse border-amber-600 ring-2 ring-amber-500" : ""} ${modo === "uno" || modo === "varios" ? "cursor-pointer hover:border-sky-500" : "cursor-default"} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500`}>{slot.equipo?.codigoQR ?? `#${id}`}{marked && <span className="sr-only">Marcado; se desactiva al mover el puntero o en ocho segundos.</span>}</button>;
      }))}
    </div></div>
    {unplaced.length > 0 && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">Sin ubicar en el plano: {unplaced.map((eq) => eq.codigoQR ?? `Equipo ${eq.id}`).join(", ")}</p>}
    <style jsx>{`@keyframes miniplano-pulse { 50% { outline-offset: 4px; } } .miniplano-pulse { animation: miniplano-pulse 900ms ease-in-out infinite; } @media (prefers-reduced-motion: reduce) { .miniplano-pulse { animation: none; outline: 3px solid currentColor; } }`}</style>
  </section>;
}
