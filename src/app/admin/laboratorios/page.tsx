"use client";

import React, { useEffect, useState } from "react";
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
} from "@dnd-kit/core";
import {
  restrictToWindowEdges,
  snapCenterToCursor,
  createSnapModifier,
} from "@dnd-kit/modifiers";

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





const DROP_ID_SIN_ASIGNAR = "sin-asignar";
const gridSize = 80;
const snapToGrid = createSnapModifier(gridSize);

// 🔗 Cambia esta ruta si tu CRUD de labs está en otra URL
const RUTA_GESTION_LABS = "/admin/laboratorios/gestion";

export default function GestorLaboratoriosPage() {
  const [pisos, setPisos] = useState<Piso[]>([]);
  const [labs, setLabs] = useState<Laboratorio[]>([]);
  const [loading, setLoading] = useState(true);


const mouseSensor = useSensor(MouseSensor, {
  activationConstraint: { distance: 5 }, // pequeño retardo para no arrastrar por error
});

const touchSensor = useSensor(TouchSensor, {
  activationConstraint: { delay: 150, tolerance: 5 },
});

const sensors = useSensors(mouseSensor, touchSensor);




  useEffect(() => {
    async function fetchData() {
      const [resPisos, resLabs] = await Promise.all([
        fetch("/api/pisos"),
        fetch("/api/laboratorios"),
      ]);
      setPisos(await resPisos.json());
      setLabs(await resLabs.json());
      setLoading(false);
    }
    fetchData();
  }, []);

  async function handleSaveLayout(pisoId: number, newGrid: Casilla[][]) {
    await fetch(`/api/pisos/${pisoId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ layoutJson: newGrid }),
    });
  }

  

async function handleDragEnd(event: any) {
  const { active, over } = event;
  if (!over) return;

  const labIdOrigen = Number(active.id);
  const labNombreOrigen = getLabName(labIdOrigen);

  // Si se suelta en una celda
  if (over.id !== DROP_ID_SIN_ASIGNAR) {
    const [targetX, targetY, targetPisoId] = over.id.split("-").map(Number);

    setPisos((prev) => {
  // Creamos una copia profunda de todos los pisos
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

  // Encontrar celda destino
  const destinoCelda = pisoDestino.layoutJson
    .flat()
    .find((c) => c.x === targetX && c.y === targetY);
  if (!destinoCelda) return updatedPisos;

  // Encontrar celda origen (si existe)
  const origenCelda = pisoOrigen
    ? pisoOrigen.layoutJson?.flat().find((c) => c.labId === labIdOrigen)
    : null;

  const labDestinoId = destinoCelda.labId;
  const labDestinoNombre = destinoCelda.labNombre;

  // Si hay otro lab en destino → swap
  if (labDestinoId) {
    destinoCelda.labId = labIdOrigen;
    destinoCelda.labNombre = getLabName(labIdOrigen);

    if (origenCelda) {
      origenCelda.labId = labDestinoId;
      origenCelda.labNombre = labDestinoNombre;
    } else {
      // Si venía desde "sin asignar" → solo limpia el destino anterior
      // (ya no mutamos prev directamente)
    }
  } else {
    // Si no hay lab en destino → mover
    destinoCelda.labId = labIdOrigen;
    destinoCelda.labNombre = getLabName(labIdOrigen);
    if (origenCelda) {
      origenCelda.labId = null;
      origenCelda.labNombre = null;
    }
  }

  // Guardamos los dos pisos que cambiaron
  handleSaveLayout(pisoDestino.id, pisoDestino.layoutJson!);
  if (pisoOrigen && pisoOrigen.id !== pisoDestino.id && pisoOrigen.layoutJson)
    handleSaveLayout(pisoOrigen.id, pisoOrigen.layoutJson);

  return updatedPisos;
});

    

    // Actualizar backend
    await fetch(`/api/laboratorios/${labIdOrigen}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pisoId: targetPisoId }),
    });
  }

  // 🧩 Caso especial: si se suelta en “sin asignar”
  if (over.id === DROP_ID_SIN_ASIGNAR) {
    let labIntercambiado: number | null = null;
    let labIntercambiadoNombre: string | null = null;

    // Buscar si se arrastró un lab desde una celda ocupada
    setPisos((prev) =>
      prev.map((p) => {
        const newLayout = p.layoutJson?.map((fila) =>
          fila.map((c) => {
            if (c.labId === labIdOrigen) {
              labIntercambiado = c.labId;
              labIntercambiadoNombre = c.labNombre ?? null;
              return { ...c, labId: null, labNombre: null };
            }
            return c;
          })
        );
        if (newLayout && JSON.stringify(newLayout) !== JSON.stringify(p.layoutJson)) {
          handleSaveLayout(p.id, newLayout);
        }
        return { ...p, layoutJson: newLayout };
      })
    );

    // Si había un laboratorio “sin asignar” con el mismo lugar → swap visual
    if (labIntercambiado) {
      const yaSinAsignar = labs.find(
        (l) =>
          !pisos.some((p) =>
            p.layoutJson?.some((fila) =>
              fila.some((c) => c.labId === l.id)
            )
          )
      );
      if (yaSinAsignar) {
        await fetch(`/api/laboratorios/${yaSinAsignar.id}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ pisoId: null }),
        });
      }
    }

    await fetch(`/api/laboratorios/${labIdOrigen}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pisoId: null }),
    });
  }
}



  function getLabName(labId: number) {
    const lab = labs.find((l) => l.id === labId);
    return lab ? lab.nombre : "Laboratorio";
  }

  if (loading)
    return <div className="flex items-center justify-center h-64 text-gray-500">Cargando...</div>;

  const labsSinAsignar = labs.filter(
    (l) =>
      !pisos.some((p) =>
        p.layoutJson?.some((fila) => fila.some((c) => c.labId === l.id))
      )
  );

  return (
    <div className="min-h-screen bg-slate-100">
      <header className="max-w-5xl mx-auto px-4 py-6 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold">Gestión de Laboratorios</h2>
          <p className="text-gray-600">
            Arrastra los laboratorios sobre los pisos para asignarlos o desasignarlos.
          </p>
        </div>

        {/* 📍 Nuevo botón para ir al CRUD de laboratorios */}
        <Link
          href={RUTA_GESTION_LABS}
          className="inline-flex items-center justify-center px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-sm font-medium shadow"
        >
          Gestionar laboratorios
        </Link>
      </header>

      <main className="max-w-5xl mx-auto px-4 pb-10">
        <DndContext
          sensors={sensors}
          collisionDetection={rectIntersection}
          onDragEnd={handleDragEnd}
          modifiers={[restrictToWindowEdges, snapCenterToCursor]}
        >
          {/* Lista de laboratorios sin asignar (sin botón de agregar) */}
          <section className="bg-white rounded-xl shadow p-4 mb-6">
            <h3 className="font-semibold mb-3 text-gray-700">Laboratorios sin asignar</h3>
            <DroppableSinAsignar>
              {labsSinAsignar.map((lab) => (
                <DraggableLab key={lab.id} lab={lab} />
              ))}
            </DroppableSinAsignar>
          </section>

          {/* Render de pisos */}
          <div className="flex flex-col gap-6">
            {pisos.map((p) => (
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
                  <div className="flex flex-col gap-1 sm:gap-2 md:gap-3">
                    {p.layoutJson.map((fila, y) => (
                      <div key={y} className="flex justify-center gap-1 sm:gap-2 md:gap-3">
                        {fila.map((celda, x) => (
                          <DroppableCell key={celda.id} celda={celda} pisoId={p.id}>
                            {celda.labId ? (
                              <DraggableLab
                                lab={{
                                  id: celda.labId,
                                  nombre: celda.labNombre || "Lab",
                                  pisoId: p.id,
                                }}
                                asignado
                              />
                            ) : (
                              <div className="w-14 h-14 sm:w-16 sm:h-16 md:w-20 md:h-20 bg-white border border-gray-300 rounded-xl shadow-[0_1px_4px_rgba(0,0,0,0.06)] flex items-center justify-center text-xs text-gray-400">
                                {celda.label || ""}
                              </div>
                            )}
                          </DroppableCell>
                        ))}
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-gray-500 text-sm">
                    Este piso no tiene layout generado.
                  </p>
                )}
              </section>
            ))}
          </div>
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
  const { isOver, setNodeRef } = useDroppable({
    id: `${celda.x}-${celda.y}-${pisoId}`,
  });
  return (
    <div
      ref={setNodeRef}
      className={`w-14 h-14 sm:w-16 sm:h-16 md:w-20 md:h-20 rounded-xl flex items-center justify-center transition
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
      className={`relative min-h-[120px] flex flex-wrap gap-2 sm:gap-3 rounded-lg p-3 border-2 transition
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
    opacity: isDragging ? 0.8 : 1,
    transition: isDragging ? "transform 0.02s linear" : "transform 0.15s ease-out",
  };

  return (
    <div
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      style={style}
      className={`w-14 h-14 sm:w-16 sm:h-16 md:w-20 md:h-20 flex flex-col items-center justify-center rounded-xl text-xs text-center cursor-move border shadow-sm transition
        ${asignado ? "bg-blue-100 border-blue-300 text-blue-800" : "bg-white border-gray-300 text-gray-700"}
        hover:shadow-md`}
    >
      <div className="flex flex-col items-center justify-center leading-tight text-center">
<p className="text-[0.6rem] sm:text-[0.7rem] md:text-[0.8rem] lg:text-[0.8rem] font-semibold break-words max-w-full">
  {lab.nombre}
</p>

        {lab.numero && (
          <p className="text-[0.45rem] sm:text-[0.55rem] md:text-[0.65rem] lg:text-xs text-blue-700 font-medium">
            N° {lab.numero}
          </p>
        )}
      </div>
    </div>
  );
}
