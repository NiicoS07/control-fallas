"use client";

import React, { useEffect, useRef, useState, useMemo } from "react";
import Link from "next/link";
import {
  DndContext,
  rectIntersection,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  MouseSensor,
  TouchSensor,
  DragOverlay,
} from "@dnd-kit/core";
import { restrictToWindowEdges, snapCenterToCursor, createSnapModifier } from "@dnd-kit/modifiers";
import { toast } from "sonner";

/* ----------------- Tipos ----------------- */
type Estado = "ok" | "warn" | "down";

interface Piso {
  id: number;
  nombre: string;
  tipo: "LABORATORIO" | "AULA";
  layoutJson?: Casilla[][];
}

interface Aula {
  id: number;
  nombre: string;
  numero?: string;
  pisoId: number | null;
}

interface Casilla {
  id: string;
  label?: string;
  salaId?: number | null;      // 👈 clave única para aulas
  salaNombre?: string | null;  // opcional (solo visual)
  x: number;
  y: number;
  bloqueado?: boolean;
}

/* ----------------- Constantes ----------------- */
const DROP_ID_SIN_ASIGNAR = "sin-asignar";
const gridSize = 80;
const snapToGrid = createSnapModifier(gridSize);

// Paginación responsiva
const EDGE_THRESHOLD_PX = 30;
const PAGE_SWITCH_COOLDOWN_MS = 500; // ✅ Cooldown para control de paginación

// Tamaños fijos
const CELL_PX = 64;
const GAP_PX = 8;

// Flechas
const ARROW_W = 34;
const ARROW_OFFSET = 10;

const RUTA_GESTION_AULAS = "/admin/aulas/gestion";

export default function GestorAulasPage() {
  const [pisos, setPisos] = useState<Piso[]>([]);
  const [aulas, setAulas] = useState<Aula[]>([]);
  const [loading, setLoading] = useState(true);

  // Página actual por piso
  const [pageByPiso, setPageByPiso] = useState<Record<number, number>>({});

  // Dirección del último cambio por piso
  const dirByPisoRef = useRef<Record<number, "left" | "right">>({});

  // DragOverlay (única copia visible)
  const [activeAula, setActiveAula] = useState<Aula | null>(null);

  // refs y throttling
  const containerRefs = useRef<Record<number, HTMLDivElement | null>>({});
  const lastFlipRef = useRef<number>(0);

  // Cols por página RESPONSIVO
  const [colsPerPage, setColsPerPage] = useState(8);

  const mouseSensor = useSensor(MouseSensor, { activationConstraint: { distance: 5 } });
  const touchSensor = useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 5 } });
  const sensors = useSensors(mouseSensor, touchSensor);

  const bcRef = useRef<BroadcastChannel | null>(null);

  function notify() {
    bcRef.current?.postMessage({ type: "aulas-updated" });
  }

  /* ----------------- Init ----------------- */
  useEffect(() => {
    if (typeof window !== "undefined") bcRef.current = new BroadcastChannel("aulas");
    return () => {
      bcRef.current?.close();
      bcRef.current = null;
    };
  }, []);

  useEffect(() => {
    async function fetchData() {
      const [resPisos, resAulas] = await Promise.all([
        fetch("/api/pisos", { cache: "no-store" }),
        fetch("/api/aulas", { cache: "no-store" }),
      ]);
      const allPisos = await resPisos.json();
      const pisosData: Piso[] = Array.isArray(allPisos)
        ? allPisos.filter((p: { tipo: string; }) => p.tipo === "AULA")
        : [];
      const aulasData: Aula[] = await resAulas.json();

      const initialPages: Record<number, number> = {};
      pisosData.forEach((p) => (initialPages[p.id] = 0));

      setPisos(pisosData);
      setAulas(aulasData);
      setPageByPiso(initialPages);
      setLoading(false);
    }

    fetchData();

    if (typeof window !== "undefined") {
      bcRef.current = new BroadcastChannel("aulas");
      bcRef.current.onmessage = (e) => {
        if (e?.data?.type === "aulas-updated") fetchData();
      };
    }

    return () => bcRef.current?.close();
  }, []);

  /* ----------------- Responsividad ----------------- */
  useEffect(() => {
    const computeCols = () => {
      const w = window.innerWidth;
      // Ajustamos para que quepa bien en móvil considerando padding del card
      if (w < 400) setColsPerPage(3);        // móviles pequeños: 3 slots
      else if (w < 500) setColsPerPage(4);   // móviles medianos: 4 slots
      else if (w < 640) setColsPerPage(5);   // móviles grandes: 5 slots
      else if (w < 768) setColsPerPage(6);   // tablets pequeñas: 6 slots
      else setColsPerPage(8);                // desktop: 8 slots
    };
    computeCols();
    window.addEventListener("resize", computeCols);
    return () => window.removeEventListener("resize", computeCols);
  }, []);

  const pageWidth = useMemo(
    () => colsPerPage * CELL_PX + (colsPerPage - 1) * GAP_PX,
    [colsPerPage]
  );

  /* ----------------- Helpers ----------------- */
  function totalPagesFor(p: Piso) {
    const cols = p.layoutJson?.[0]?.length ?? 0;
    return Math.max(1, Math.ceil(cols / colsPerPage));
  }

  function sliceRowsForPage(p: Piso, pageIdx: number): Casilla[][] {
    if (!p.layoutJson) return [];
    const start = pageIdx * colsPerPage;
    const end = start + colsPerPage;
    return p.layoutJson.map((fila) => fila.slice(start, end));
  }

  function clamp(n: number, min: number, max: number) {
    return Math.max(min, Math.min(max, n));
  }

  function gridHeightFor(p: Piso) {
    const rows = p.layoutJson?.length ?? 0;
    return rows > 0 ? rows * CELL_PX + (rows - 1) * GAP_PX : CELL_PX;
  }

  function setPageAnimated(pisoId: number, newIdx: number) {
    setPageByPiso((prev) => {
      const curr = prev[pisoId] ?? 0;
      dirByPisoRef.current[pisoId] = newIdx > curr ? "right" : "left";
      return { ...prev, [pisoId]: newIdx };
    });
  }

  /* ----------------- Persistencia ----------------- */
  async function handleSaveLayout(pisoId: number, newGrid: Casilla[][]) {
    await fetch(`/api/pisos/${pisoId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ layoutJson: newGrid }),
    });
  }

  /* ----------------- Drag & Drop ----------------- */
  function getAulaName(id: number) {
    const a = aulas.find((x) => x.id === id);
    return a ? a.nombre : "Aula";
  }

  function handleDragStart(event: any) {
    const id = Number(event.active.id);
    const aula = aulas.find((a) => a.id === id);
    if (aula) setActiveAula(aula);
  }

  async function handleDragEnd(event: any) {
    setActiveAula(null);
    const { active, over } = event;
    if (!over) return;

    const aulaId = Number(active.id);

    // Soltar en "sin asignar"
    if (over.id === DROP_ID_SIN_ASIGNAR) {
      setPisos((prev) =>
        prev.map((p) => {
          const newLayout = p.layoutJson?.map((fila) =>
            fila.map((c) => (c.salaId === aulaId ? { ...c, salaId: null, salaNombre: null } : c))
          );
          if (newLayout && JSON.stringify(newLayout) !== JSON.stringify(p.layoutJson)) {
            handleSaveLayout(p.id, newLayout);
          }
          return { ...p, layoutJson: newLayout };
        })
      );

      await fetch(`/api/aulas/${aulaId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pisoId: null }),
      });
      notify();
      return;
    }

    // Soltar en una celda
    const [targetX, targetY, targetPisoId] = String(over.id).split("-").map(Number);

    setPisos((prev) => {
      const updated = prev.map((p) => ({
        ...p,
        layoutJson: p.layoutJson
          ? p.layoutJson.map((fila) => fila.map((celda) => ({ ...celda })))
          : undefined,
      }));

      const pisoDestino = updated.find((p) => p.id === targetPisoId);
      if (!pisoDestino || !pisoDestino.layoutJson) return updated;

      const destino = pisoDestino.layoutJson.flat().find((c) => c.x === targetX && c.y === targetY);
      if (!destino || destino.bloqueado) {
        toast.error("❌ Zona bloqueada, no puedes colocar un aula aquí.");
        return updated;
      }

      // localizar origen (si ya estaba en otra celda)
      const pisoOrigen = updated.find((p) =>
        p.layoutJson?.some((fila) => fila.some((c) => c.salaId === aulaId))
      );
      const origenCelda = pisoOrigen?.layoutJson?.flat().find((c) => c.salaId === aulaId) ?? null;

      // si hay otra aula en destino -> swap
      const aulaDestinoId = destino.salaId;
      const aulaDestinoNombre = destino.salaNombre;

      if (aulaDestinoId && aulaDestinoId !== aulaId) {
        destino.salaId = aulaId;
        destino.salaNombre = getAulaName(aulaId);
        if (origenCelda) {
          origenCelda.salaId = aulaDestinoId;
          origenCelda.salaNombre = aulaDestinoNombre ?? getAulaName(aulaDestinoId);
        }
      } else {
        // mover normal
        destino.salaId = aulaId;
        destino.salaNombre = getAulaName(aulaId);
        if (origenCelda) {
          origenCelda.salaId = null;
          origenCelda.salaNombre = null;
        }
      }

      // guardar layouts tocados
      handleSaveLayout(pisoDestino.id, pisoDestino.layoutJson!);
      if (pisoOrigen && pisoOrigen.id !== pisoDestino.id && pisoOrigen.layoutJson)
        handleSaveLayout(pisoOrigen.id, pisoOrigen.layoutJson);

      return updated;
    });

    await fetch(`/api/aulas/${aulaId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pisoId: Number(targetPisoId) }),
    });
    notify();
  }

  /* ----------------- Render ----------------- */
  if (loading)
    return <div className="flex items-center justify-center h-64 text-gray-500">Cargando...</div>;

  const aulasSinAsignar = aulas.filter(
    (a) =>
      !pisos.some((p) =>
        p.layoutJson?.some((fila) => fila.some((c) => c.salaId === a.id))
      )
  );

  return (
    <div className="bg-slate-100">
      <header className="max-w-4xl mx-auto px-4 py-6 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold">Gestión de Aulas</h2>
          <p className="text-gray-600">
            Arrastra las aulas sobre los pisos para asignarlas o desasignarlas.
          </p>
        </div>
        <div className="mt-5">
          <Link
            href={RUTA_GESTION_AULAS}
            className="inline-flex items-center justify-center px-1 py-1 rounded-lg bg-red-600 hover:bg-red-700 text-white text-sm font-medium shadow"
          >
            Gestionar aulas
          </Link>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 pb-10">
        <DndContext
          sensors={sensors}
          collisionDetection={rectIntersection}
          modifiers={[restrictToWindowEdges, snapCenterToCursor]}
          onDragStart={handleDragStart}
          onDragEnd={handleDragEnd}
        >
          {/* SIN ASIGNAR */}
          <section className="bg-white rounded-xl shadow p-4 mb-6">
            <h3 className="font-semibold mb-3 text-gray-700">Aulas sin asignar</h3>
            <DroppableSinAsignar>
              {aulasSinAsignar.length === 0 ? (
                <div className="w-full flex flex-col justify-center items-center py-8 text-gray-400 text-sm gap-2">
                  <span>No hay aulas disponibles para asignar.</span>
                  <Link
                    href={RUTA_GESTION_AULAS}
                    className="text-blue-600 hover:underline text-xs font-medium"
                  >
                    Gestionar aulas aquí
                  </Link>
                </div>
              ) : (
                aulasSinAsignar.map((aula) => <DraggableAula key={aula.id} aula={aula} />)
              )}
            </DroppableSinAsignar>
          </section>

          {/* PISOS */}
          {pisos.length === 0 ? (
            <section className="bg-white rounded-xl shadow-sm border border-gray-100 p-4">
              <h2 className="font-semibold text-lg mb-3">Pisos de aulas</h2>
              <div className="flex flex-col items-center justify-center py-12">
                <p className="text-gray-500 mb-4 text-sm text-center">
                  No existen pisos de tipo Aula registrados.
                </p>
                <button
                  onClick={() => (window.location.href = "/admin/pisos")}
                  className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-sm rounded-lg shadow-sm transition"
                >
                  Crear piso de aulas
                </button>
              </div>
            </section>
          ) : (
            pisos.map((p) => {
              // Contador y pluralización
              const countAulas = p.layoutJson?.flat().filter((c) => c.salaId).length || 0;
              const labelAulas = countAulas === 1 ? "aula" : "aulas";

              return (
                <section
                  key={p.id}
                  className="bg-white rounded-xl shadow-sm border border-gray-100 p-4 mb-4"
                >
                  <div className="flex items-center justify-between mb-2">
                    <h2 className="font-semibold text-lg">{p.nombre}</h2>
                    <span className="text-sm bg-gray-100 px-2 py-1 rounded">
                      {countAulas} {labelAulas}
                    </span>
                  </div>

                {p.layoutJson ? (
                  <div className="flex flex-col gap-2 items-center">
                    {p.layoutJson.map((fila, y) => (
                      <div key={y} className="flex justify-center gap-2">
                        {fila.map((celda) => (
                          <DroppableCell key={celda.id} celda={celda} pisoId={p.id}>
                            {celda.bloqueado ? (
                              <div className="w-16 h-16 bg-gray-300 border border-gray-400 rounded-xl flex items-center justify-center text-xs text-gray-700 font-medium">
                                {celda.label || "Bloq."}
                              </div>
                            ) : celda.salaId ? (
                              <DraggableAula
                                aula={{
                                  id: celda.salaId,
                                  nombre: getAulaName(celda.salaId),
                                  pisoId: p.id,
                                }}
                                asignado
                              />
                            ) : (
                              <div className="w-16 h-16 bg-white border border-gray-300 rounded-xl flex items-center justify-center text-xs text-gray-400" />
                            )}
                          </DroppableCell>
                        ))}
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-gray-500 text-sm">Este piso no tiene layout definido.</p>
                )}
              </section>
              );
            })
          )}

          <DragOverlay dropAnimation={null}>
            {activeAula ? (
              <div className="w-16 h-16 flex flex-col items-center justify-center rounded-xl text-xs text-center border shadow-lg bg-sky-100 border-sky-300 text-sky-800">
                <p className="text-[0.7rem] font-semibold">{activeAula.nombre}</p>
                {activeAula.numero && (
                  <p className="text-[0.65rem] text-sky-700 font-medium">N° {activeAula.numero}</p>
                )}
              </div>
            ) : null}
          </DragOverlay>
        </DndContext>
      </main>
    </div>
  );
}

/* ---------- Subcomponentes ---------- */

function DroppableCell({
  celda,
  children,
  pisoId,
}: {
  celda: Casilla;
  children?: React.ReactNode;
  pisoId: number;
}) {
  const { isOver, setNodeRef } = useDroppable({ id: `${celda.x}-${celda.y}-${pisoId}` });
  return (
    <div
      ref={setNodeRef}
      className={`w-16 h-16 rounded-xl flex items-center justify-center transition ${
        isOver ? "bg-sky-50 shadow-[0_0_0_2px_rgba(56,189,248,0.6)]" : ""
      }`}
    >
      {children}
    </div>
  );
}

function DroppableSinAsignar({ children }: { children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: DROP_ID_SIN_ASIGNAR });
  return (
    <div
      ref={setNodeRef}
      className={`relative min-h-[120px] flex flex-wrap gap-2 rounded-lg p-3 border-2 transition ${
        isOver ? "border-sky-500 bg-sky-50" : "border-dashed border-gray-300 bg-gray-50"
      }`}
    >
      {children}
    </div>
  );
}

function DraggableAula({ aula, asignado = false }: { aula: Aula; asignado?: boolean }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: aula.id });

  const style: React.CSSProperties = {
    transform: transform ? `translate3d(${transform.x}px, ${transform.y}px, 0)` : undefined,
    visibility: isDragging ? "hidden" : "visible",
    transition: isDragging ? "transform 0.02s linear" : "transform 0.15s ease-out",
  };

  return (
    <div
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      style={style}
      className={`w-16 h-16 flex flex-col items-center justify-center rounded-xl text-xs text-center cursor-move border shadow-sm transition ${
        asignado ? "bg-sky-100 border-sky-300 text-sky-800" : "bg-white border-gray-300 text-gray-700"
      }`}
    >
      <p className="text-[0.7rem] font-semibold break-words max-w-full">{aula.nombre}</p>
      {aula.numero && <p className="text-[0.65rem] text-sky-700 font-medium">N° {aula.numero}</p>}
    </div>
  );
}
