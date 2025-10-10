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
import {
  restrictToWindowEdges,
  snapCenterToCursor,
  createSnapModifier,
} from "@dnd-kit/modifiers";

/* ----------------- Tipos ----------------- */
type Estado = "ok" | "warn" | "down";

interface Piso {
  id: number;
  nombre: string;
  layoutJson?: Casilla[][];
}
interface Laboratorio {
  id: number;
  nombre: string;
  numero?: string;
  pisoId: number | null;
}
interface Casilla {
  id: string;
  label?: string;
  labId?: number | null;
  labNombre?: string | null;
  x: number;
  y: number;
}

/* ----------------- Constantes ----------------- */
const DROP_ID_SIN_ASIGNAR = "sin-asignar";
const gridSize = 80;
const snapToGrid = createSnapModifier(gridSize);

// Paginación responsiva
const EDGE_THRESHOLD_PX = 30;
const PAGE_SWITCH_COOLDOWN_MS = 250;

// Tamaños fijos
const CELL_PX = 64; // 16 * 4
const GAP_PX = 8;   // gap-2

// Flechas
const ARROW_W = 34;
const ARROW_OFFSET = 10;




// 🔗 Cambia esta ruta si tu CRUD de labs está en otra URL
const RUTA_GESTION_LABS = "/admin/laboratorios/gestion";

export default function GestorLaboratoriosPage() {
  const [pisos, setPisos] = useState<Piso[]>([]);
  const [labs, setLabs] = useState<Laboratorio[]>([]);
  const [loading, setLoading] = useState(true);

  // Página actual por piso
  const [pageByPiso, setPageByPiso] = useState<Record<number, number>>({});

  // Dirección del último cambio por piso
  const dirByPisoRef = useRef<Record<number, "left" | "right">>({});

  // DragOverlay (única copia visible)
  const [activeLab, setActiveLab] = useState<Laboratorio | null>(null);

  // refs y throttling
  const containerRefs = useRef<Record<number, HTMLDivElement | null>>({});
  const lastFlipRef = useRef<number>(0);



  // 🔹 Cols por página RESPONSIVO
  const [colsPerPage, setColsPerPage] = useState(8);


  useEffect(() => {
    const computeCols = () => {
      const w = window.innerWidth;
      if (w < 380) setColsPerPage(4);
      else if (w < 480) setColsPerPage(5);
      else if (w < 640) setColsPerPage(6);
      else setColsPerPage(8);
    };
    computeCols();
    window.addEventListener("resize", computeCols);
    return () => window.removeEventListener("resize", computeCols);
  }, []);

  // 🔹 Ancho de página derivado del colsPerPage (capado a viewport)
  const pageWidth = useMemo(
    () => colsPerPage * CELL_PX + (colsPerPage - 1) * GAP_PX,
    [colsPerPage]
  );

  // 🔹 Si el grid “choca” con el viewport, saco flechas hacia afuera también en móvil
  const [outsideMobile, setOutsideMobile] = useState(false);
  useEffect(() => {
    const compute = () => {
      const vw = Math.min(window.innerWidth, document.documentElement.clientWidth || window.innerWidth);
      setOutsideMobile(pageWidth >= vw - 16); // ~8px margen por lado
    };
    compute();
    window.addEventListener("resize", compute);
    return () => window.removeEventListener("resize", compute);
  }, [pageWidth]);

  const mouseSensor = useSensor(MouseSensor, {
    activationConstraint: { distance: 5 },
  });
  const touchSensor = useSensor(TouchSensor, {
    activationConstraint: { delay: 150, tolerance: 5 },
  });
  const sensors = useSensors(mouseSensor, touchSensor);

  /* ----------------- Data ----------------- */

const bcRef = useRef<BroadcastChannel | null>(null);


useEffect(() => {
  async function fetchData() {
    const [resPisos, resLabs] = await Promise.all([
      fetch("/api/pisos", { cache: "no-store" }),
      fetch("/api/laboratorios", { cache: "no-store" }),
    ]);
    const pisosData: Piso[] = await resPisos.json();
    const labsData: Laboratorio[] = await resLabs.json();

    const initial: Record<number, number> = {};
    pisosData.forEach((p) => (initial[p.id] = 0));

    setPisos(pisosData);
    setLabs(labsData);
    setPageByPiso(initial);
    setLoading(false);
  }

  fetchData();

  const onVis = () => {
    if (document.visibilityState === "visible") fetchData();
  };
  document.addEventListener("visibilitychange", onVis);

  if (typeof window !== "undefined") {
    bcRef.current = new BroadcastChannel("labs");
    bcRef.current.onmessage = (e) => {
      if (e?.data?.type === "labs-updated") fetchData();
    };
  }

  return () => {
    document.removeEventListener("visibilitychange", onVis);
    bcRef.current?.close();
    bcRef.current = null;
  };
}, []);


  /* ----------------- Helpers de paginación ----------------- */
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
    if (rows <= 0) return CELL_PX;
    return rows * CELL_PX + (rows - 1) * GAP_PX;
  }

  // Cambia página y guarda dirección (para animación)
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

  /* ----------------- Drag helpers ----------------- */
  function getLabName(labId: number) {
    const lab = labs.find((l) => l.id === labId);
    return lab ? lab.nombre : "Laboratorio";
  }

  function handleDragStart(event: any) {
    const id = Number(event.active.id);
    const lab = labs.find((l) => l.id === id);
    if (lab) setActiveLab(lab);
  }

  function handleDragMove(event: any) {
    const { over, draggingRect } = event;
    if (!over || !draggingRect) return;

    // id de celda: x-y-pisoId
    const parts = String(over.id).split("-");
    const pisoId = Number(parts[2]);
    if (!pisoId) return;

    const cont = containerRefs.current[pisoId];
    if (!cont) return;

    const now = Date.now();
    if (now - lastFlipRef.current < PAGE_SWITCH_COOLDOWN_MS) return;

    const rect = cont.getBoundingClientRect();
    const curr = pageByPiso[pisoId] ?? 0;
    const total = totalPagesFor(pisos.find((p) => p.id === pisoId)!);

    // borde derecho → siguiente página
    if (draggingRect.right > rect.right - EDGE_THRESHOLD_PX && curr < total - 1) {
      setPageAnimated(pisoId, curr + 1);
      lastFlipRef.current = now;
      return;
    }
    // borde izquierdo → página anterior
    if (draggingRect.left < rect.left + EDGE_THRESHOLD_PX && curr > 0) {
      setPageAnimated(pisoId, curr - 1);
      lastFlipRef.current = now;
      return;
    }
  }

  function handleDragOver(event: any) {
    const { over } = event;
    if (!over) return;
    const id = String(over.id);

    // Puntos del pager
    if (id.startsWith("pager-")) {
      const [, pisoStr, idxStr] = id.split("-");
      const pisoId = Number(pisoStr);
      const idx = Number(idxStr);
      const total = totalPagesFor(pisos.find((p) => p.id === pisoId)!);
      const clamped = clamp(idx, 0, total - 1);
      setPageAnimated(pisoId, clamped);
      return;
    }

    // Flechas laterales
    if (id.startsWith("arrow-")) {
      const [, side, pisoStr] = id.split("-");
      const pisoId = Number(pisoStr);
      const now = Date.now();
      if (now - lastFlipRef.current < PAGE_SWITCH_COOLDOWN_MS) return;

      const curr = pageByPiso[pisoId] ?? 0;
      const total = totalPagesFor(pisos.find((p) => p.id === pisoId)!);

      if (side === "right" && curr < total - 1) {
        setPageAnimated(pisoId, curr + 1);
        lastFlipRef.current = now;
      }
      if (side === "left" && curr > 0) {
        setPageAnimated(pisoId, curr - 1);
        lastFlipRef.current = now;
      }
    }
  }

async function handleDragEnd(event: any) {
    setActiveLab(null);
    const { active, over } = event;
    if (!over) return;

    const labIdOrigen = Number(active.id);

    // Drop sobre celda del piso
    if (
      over.id !== DROP_ID_SIN_ASIGNAR &&
      !String(over.id).startsWith("pager-") &&
      !String(over.id).startsWith("arrow-")
    ) {
      const [targetX, targetY, targetPisoId] = String(over.id).split("-").map(Number);

      setPisos((prev) => {
        const updatedPisos = prev.map((p) => ({
          ...p,
          layoutJson: p.layoutJson
            ? p.layoutJson.map((fila) => fila.map((celda) => ({ ...celda })))
            : undefined,
        }));

        const pisoOrigen = updatedPisos.find((p) =>
          p.layoutJson?.some((fila) => fila.some((c) => c.labId === labIdOrigen))
        );
        const pisoDestino = updatedPisos.find((p) => p.id === targetPisoId);

        if (!pisoDestino || !pisoDestino.layoutJson) return updatedPisos;

        // celda destino por coordenadas absolutas
        const destinoCelda = pisoDestino.layoutJson
          .flat()
          .find((c) => c.x === targetX && c.y === targetY);
        if (!destinoCelda) return updatedPisos;

        const origenCelda = pisoOrigen
          ? pisoOrigen.layoutJson?.flat().find((c) => c.labId === labIdOrigen)
          : null;

        const labDestinoId = destinoCelda.labId;
        const labDestinoNombre = destinoCelda.labNombre;

        if (labDestinoId) {
          // swap
          destinoCelda.labId = labIdOrigen;
          destinoCelda.labNombre = getLabName(labIdOrigen);
          if (origenCelda) {
            origenCelda.labId = labDestinoId;
            origenCelda.labNombre = labDestinoNombre;
          }
        } else {
          // mover
          destinoCelda.labId = labIdOrigen;
          destinoCelda.labNombre = getLabName(labIdOrigen);
          if (origenCelda) {
            origenCelda.labId = null;
            origenCelda.labNombre = null;
          }
        }

        // Guardar ambos pisos modificados
        handleSaveLayout(pisoDestino.id, pisoDestino.layoutJson!);
        if (pisoOrigen && pisoOrigen.id !== pisoDestino.id && pisoOrigen.layoutJson)
          handleSaveLayout(pisoOrigen.id, pisoOrigen.layoutJson);

        return updatedPisos;
      });

      await fetch(`/api/laboratorios/${labIdOrigen}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pisoId: Number(targetPisoId) }),
      });
      return;
    }

    // Drop sobre “sin asignar”
    if (over.id === DROP_ID_SIN_ASIGNAR) {
      setPisos((prev) =>
        prev.map((p) => {
          const newLayout = p.layoutJson?.map((fila) =>
            fila.map((c) => (c.labId === labIdOrigen ? { ...c, labId: null, labNombre: null } : c))
          );
          if (newLayout && JSON.stringify(newLayout) !== JSON.stringify(p.layoutJson)) {
            handleSaveLayout(p.id, newLayout);
          }
          return { ...p, layoutJson: newLayout };
        })
      );

      await fetch(`/api/laboratorios/${labIdOrigen}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pisoId: null }),
      });
    }
  }

  /* ----------------- Render ----------------- */
  if (loading)
    return (
      <div className="flex items-center justify-center h-64 text-gray-500">
        Cargando...
      </div>
    );

  const labsSinAsignar = labs.filter(
    (l) =>
      !pisos.some((p) =>
        p.layoutJson?.some((fila) => fila.some((c) => c.labId === l.id))
      )
  );

  return (
    // 👇 quitamos min-h-screen para no competir con el layout padre
    <div className="bg-slate-100">
      <header className="max-w-4xl mx-auto px-4 py-6 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold">Gestión de Laboratorios</h2>
          <p className="text-gray-600">
            Arrastra los laboratorios sobre los pisos para asignarlos o desasignarlos.
          </p>
        </div>
        <div className="mt-5">
          <Link
            href={RUTA_GESTION_LABS}
            className="inline-flex items-center justify-center px-1 py-1 rounded-lg bg-red-600 hover:bg-red-700 text-white text-sm font-medium shadow"
          >
            Gestionar laboratorios
          </Link>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 pb-10">
        <DndContext
          sensors={sensors}
          collisionDetection={rectIntersection}
          modifiers={[restrictToWindowEdges, snapCenterToCursor]}
          onDragStart={handleDragStart}
          onDragMove={handleDragMove}
          onDragOver={handleDragOver}
          onDragEnd={handleDragEnd}
        >
          {/* Sin asignar */}
          <section className="bg-white rounded-xl shadow p-4 mb-6">
            <h3 className="font-semibold mb-3 text-gray-700">Laboratorios sin asignar</h3>
            <DroppableSinAsignar>
              {labsSinAsignar.length === 0 ? (
                <div className="w-full flex flex-col justify-center items-center py-8 text-gray-400 text-sm gap-2">
                  <span>No hay laboratorios disponibles para asignar.</span>
                  <Link
                    href={RUTA_GESTION_LABS}
                    className="text-blue-600 hover:underline text-xs font-medium"
                  >
                    Gestionar laboratorios aquí
                  </Link>
                </div>
              ) : (
                labsSinAsignar.map((lab) => <DraggableLab key={lab.id} lab={lab} />)
              )}
            </DroppableSinAsignar>
          </section>

          {/* Pisos con paginación */}
          <div className="flex flex-col gap-6">
            {pisos.map((p) => {
              const totalPages = totalPagesFor(p);
              const currentPage = clamp(pageByPiso[p.id] ?? 0, 0, totalPages - 1);
              const rows = sliceRowsForPage(p, currentPage);
              const gHeight = gridHeightFor(p);
              const dir = dirByPisoRef.current[p.id] ?? "right";

              return (
                <section
                  key={p.id}
                  className="bg-white rounded-xl shadow-sm border border-gray-100 p-4 flex flex-col gap-3"
                >
                  <div className="flex items-center justify-between">
                    <h2 className="font-semibold text-lg">{p.nombre}</h2>
                    <span className="text-sm bg-gray-100 px-2 py-1 rounded">
                      {p.layoutJson?.flat().filter((c) => c.labId).length || 0} laboratorios
                    </span>
                  </div>

                  {p.layoutJson ? (
                    <>
                      {/* Contenedor visible de una sola página */}
                      <div
                        ref={(el) => {
                          containerRefs.current[p.id] = el;
                        }}
                        className="relative mx-auto"
                        style={{
                          width: pageWidth,      // ancho ideal según columnas actuales
                          maxWidth: "100vw",     // nunca más ancho que la pantalla
                          minHeight: gHeight,
                        }}
                      >
                        {/* Flecha izquierda (dinámica según outsideMobile) */}
                        {totalPages > 1 && (
                          <ArrowPager
                            id={`arrow-left-${p.id}`}
                            side="left"
                            disabled={currentPage === 0}
                            top={(gHeight - ARROW_W) / 2}
                            onClick={() =>
                              setPageAnimated(
                                p.id,
                                clamp((pageByPiso[p.id] ?? 0) - 1, 0, totalPages - 1)
                              )
                            }
                            outsideMobile={outsideMobile}
                          />
                        )}

                        {/* Grilla (animación dependiente de dirección) */}
                        <div
                          key={`${p.id}-${currentPage}-${dir}`}
                          className={`flex flex-col gap-2 items-center will-change-transform ${
                            dir === "right" ? "page-in-right" : "page-in-left"
                          }`}
                        >
                          {rows.map((fila, y) => (
                            <div key={y} className="flex justify-center gap-2">
                              {fila.map((celda) => (
                                <DroppableCell key={celda.id} celda={celda} pisoId={p.id}>
                                  {celda.labId ? (
                                    <DraggableLab
                                      lab={{
                                        id: celda.labId,
                                        nombre: getLabName(celda.labId), // ✅ siempre desde labs[]
                                        pisoId: p.id,
                                      }}
                                      asignado
                                    />
                                  ) : (
                                    <div className="w-16 h-16 bg-white border border-gray-300 rounded-xl shadow-[0_1px_4px_rgba(0,0,0,0.06)] flex items-center justify-center text-xs text-gray-400">
                                      {celda.label || ""}
                                    </div>
                                  )}
                                </DroppableCell>
                              ))}
                            </div>
                          ))}
                        </div>

                        {/* Flecha derecha */}
                        {totalPages > 1 && (
                          <ArrowPager
                            id={`arrow-right-${p.id}`}
                            side="right"
                            disabled={currentPage === totalPages - 1}
                            top={(gHeight - ARROW_W) / 2}
                            onClick={() =>
                              setPageAnimated(
                                p.id,
                                clamp((pageByPiso[p.id] ?? 0) + 1, 0, totalPages - 1)
                              )
                            }
                            outsideMobile={outsideMobile}
                          />
                        )}

                        {/* Indicador con puntos droppables */}
                        <DotPagerDroppable
                          pisoId={p.id}
                          total={totalPages}
                          current={currentPage}
                          onChange={(idx) =>
                            setPageAnimated(p.id, clamp(idx, 0, totalPages - 1))
                          }
                        />
                      </div>
                    </>
                  ) : (
                    <p className="text-gray-500 text-sm">Este piso no tiene layout generado.</p>
                  )}
                </section>
              );
            })}
          </div>

          {/* Overlay del elemento arrastrado (única copia visible) */}
          <DragOverlay dropAnimation={null}>
            {activeLab ? (
              <div className="w-16 h-16 flex flex-col items-center justify-center rounded-xl text-xs text-center border shadow-lg bg-blue-100 border-blue-300 text-blue-800">
                <p className="text-[0.7rem] font-semibold break-words max-w-full">
                  {activeLab.nombre}
                </p>
                {activeLab.numero && (
                  <p className="text-[0.65rem] text-blue-700 font-medium">
                    N° {activeLab.numero}
                  </p>
                )}
              </div>
            ) : null}
          </DragOverlay>
        </DndContext>
      </main>

      {/* Animaciones globales */}
      <style jsx global>{`
        @keyframes pageSlideInRight {
          from { opacity: 0; transform: translateX(14px); }
          to   { opacity: 1; transform: translateX(0); }
        }
        @keyframes pageSlideInLeft {
          from { opacity: 0; transform: translateX(-14px); }
          to   { opacity: 1; transform: translateX(0); }
        }
        .page-in-right { animation: pageSlideInRight 220ms cubic-bezier(.2,.8,.2,1); }
        .page-in-left  { animation: pageSlideInLeft  220ms cubic-bezier(.2,.8,.2,1); }
      `}</style>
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
  const { isOver, setNodeRef } = useDroppable({
    id: `${celda.x}-${celda.y}-${pisoId}`, // coordenadas absolutas
  });
  return (
    <div
      ref={setNodeRef}
      className={`w-16 h-16 rounded-xl flex items-center justify-center transition
        ${isOver ? "bg-blue-50 shadow-[0_0_0_2px_rgba(59,130,246,0.5)]" : "bg-transparent"}`}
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
      className={`relative min-h-[120px] flex flex-wrap gap-2 rounded-lg p-3 border-2 transition
        ${isOver ? "border-red-500 bg-red-50" : "border-dashed border-gray-300 bg-gray-50"}`}
    >
      {children}
    </div>
  );
}

function DraggableLab({
  lab,
  asignado = false,
}: {
  lab: Laboratorio;
  asignado?: boolean;
}) {
  const { attributes, listeners, setNodeRef, transform, isDragging } =
    useDraggable({ id: lab.id });

  const style: React.CSSProperties = {
    transform: transform ? `translate3d(${transform.x}px, ${transform.y}px, 0)` : undefined,
    // Evita el duplicado: el original se oculta mientras arrastro
    visibility: isDragging ? ("hidden" as const) : ("visible" as const),
    transition: isDragging ? "transform 0.02s linear" : "transform 0.15s ease-out",
  };

  return (
    <div
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      style={style}
      className={`w-16 h-16 flex flex-col items-center justify-center rounded-xl text-xs text-center cursor-move border shadow-sm transition
        ${asignado ? "bg-blue-100 border-blue-300 text-blue-800" : "bg-white border-gray-300 text-gray-700"}
        hover:shadow-md`}
    >
      <div className="flex flex-col items-center justify-center leading-tight text-center">
        <p className="text-[0.7rem] font-semibold break-words max-w-full">
          {lab.nombre}
        </p>
        {lab.numero && (
          <p className="text-[0.65rem] text-blue-700 font-medium">N° {lab.numero}</p>
        )}
      </div>
    </div>
  );
}

/* ---------- Indicador de páginas (puntos droppables, sin salto) ---------- */

function DotPagerDroppable({
  pisoId,
  total,
  current,
  onChange,
}: {
  pisoId: number;
  total: number;
  current: number;
  onChange: (idx: number) => void;
}) {
  if (total <= 1) return null;

  const DOT = 10;
  const GAP = 12;
  const trackWidth = DOT + (total - 1) * GAP;

  useEffect(() => {
    const handler = (e: any) => {
      if (e?.detail?.pisoId === pisoId) onChange(e.detail.idx);
    };
    window.addEventListener("pager-click", handler);
    return () => window.removeEventListener("pager-click", handler);
  }, [pisoId, onChange]);

  return (
    <div className="mt-3 flex justify-center select-none">
      <div className="relative" style={{ width: trackWidth, height: DOT }}>
        {/* Puntos grises droppables */}
        {Array.from({ length: total }).map((_, i) => (
          <DotDrop key={i} pisoId={pisoId} idx={i} left={i * GAP} />
        ))}

        {/* Punto rojo que viaja */}
        <span
          className="absolute top-1/2 -translate-y-1/2 rounded-full bg-red-500 shadow-sm pointer-events-none will-change-transform"
          style={{
            width: DOT,
            height: DOT,
            transform: `translate3d(${current * GAP}px, -50%, 0)`,
            transition: "transform 220ms cubic-bezier(.2,.8,.2,1)",
          }}
        />
      </div>
    </div>
  );
}

function DotDrop({ pisoId, idx, left }: { pisoId: number; idx: number; left: number }) {
  const { setNodeRef, isOver } = useDroppable({ id: `pager-${pisoId}-${idx}` });
  return (
    <span
      ref={setNodeRef}
      className={`absolute top-1/2 -translate-y-1/2 rounded-full transition-colors ${
        isOver ? "bg-gray-400" : "bg-gray-300"
      }`}
      style={{ left, width: 6, height: 6 }}
      onClick={(e) => {
        e.stopPropagation();
        const ev = new CustomEvent("pager-click", { detail: { pisoId, idx } });
        window.dispatchEvent(ev);
      }}
    />
  );
}

/* ---------- Flechas laterales (droppables + click) ---------- */

function ArrowPager({
  id,
  side,
  disabled,
  top,
  onClick,
  outsideMobile = false, // 👈 nueva prop para decidir si van afuera en móvil
}: {
  id: string;
  side: "left" | "right";
  disabled: boolean;
  top: number;
  onClick: () => void;
  outsideMobile?: boolean;
}) {
  const { setNodeRef, isOver } = useDroppable({ id });

  const common =
    "absolute z-10 rounded-full flex items-center justify-center transition select-none backdrop-blur";
  const enabledBase =
    "bg-green-50 text-green-600 border border-green-200 shadow-sm hover:bg-green-100 hover:shadow-md active:scale-95";
  const disabledBase = "bg-gray-200/90 text-gray-400 border border-gray-200";
  const glow = isOver && !disabled ? "ring-2 ring-red-500 shadow-lg" : "ring-1 ring-black/5";

  // 44 = ARROW_W (34) + ARROW_OFFSET (10)
  // 👉 si outsideMobile, saco afuera incluso en móvil
  const sideClasses =
    side === "left"
      ? (outsideMobile ? "-left-[44px]" : "left-2 md:-left-[44px]")
      : (outsideMobile ? "-right-[44px]" : "right-2 md:-right-[44px]");

  const style: React.CSSProperties = {
    width: ARROW_W,
    height: ARROW_W,
    top,
    cursor: disabled ? "not-allowed" : "pointer",
    opacity: disabled ? 0.75 : 1,
  };

  return (
    <button
      id={id}
      ref={setNodeRef}
      type="button"
      className={`${common} ${sideClasses} ${disabled ? disabledBase : enabledBase} ${glow}`}
      style={style}
      onClick={() => !disabled && onClick()}
      aria-label={side === "left" ? "Página anterior" : "Página siguiente"}
      title={side === "left" ? "Página anterior" : "Página siguiente"}
    >
      <span className="text-[18px] leading-none">{side === "left" ? "‹" : "›"}</span>
    </button>
  );
}
