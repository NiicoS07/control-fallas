"use client";

import React from "react";
import { useEffect, useState } from "react";

import {
  DndContext,
  rectIntersection,
  useDraggable,
  useDroppable,
} from "@dnd-kit/core";

import {
  restrictToWindowEdges,
  restrictToParentElement,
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
const gridSize = 80; // ajusta según el tamaño de tus casillas
const snapToGrid = createSnapModifier(gridSize);



export default function GestorLaboratoriosPage() {
  const [pisos, setPisos] = useState<Piso[]>([]);
  const [labs, setLabs] = useState<Laboratorio[]>([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [nuevoLab, setNuevoLab] = useState({ nombre: "", numero: "" });

  // 🔹 Cargar pisos y laboratorios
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




  // 🔹 Crear laboratorio (desde modal)
  async function handleCrear(e: React.FormEvent) {
    e.preventDefault();
    if (!nuevoLab.nombre.trim()) {
      alert("Debes ingresar un nombre de laboratorio.");
      return;
    }

    const res = await fetch("/api/laboratorios", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nombre: nuevoLab.nombre, numero: nuevoLab.numero }),
    });

    if (res.ok) {
      const data = await res.json();
      setLabs((prev) => [...prev, data]);
      setNuevoLab({ nombre: "", numero: "" });
      setShowModal(false);
    }
  }

  // 🔹 Guardar layout actualizado del piso
  async function handleSaveLayout(pisoId: number, newGrid: Casilla[][]) {
    await fetch(`/api/pisos/${pisoId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ layoutJson: newGrid }),
    });
  }

  // 🔹 Lógica global de drag & drop
 
async function handleDragEnd(event: any) {
  const { active, over } = event;
  if (!over) return;

  const labId = Number(active.id);

  // 🧩 Caso 1: Se soltó en el bloque de "sin asignar"
  if (over.id === DROP_ID_SIN_ASIGNAR) {
    console.log("➡️ Desasignando laboratorio", labId);

    // 1️⃣ Quitar de todos los pisos en el estado local
    setPisos((prev) =>
      prev.map((p) => {
        const newLayout = p.layoutJson?.map((fila) =>
          fila.map((celda) =>
            celda.labId === labId
              ? { ...celda, labId: null, labNombre: null }
              : celda
          )
        );
        // guardar cambio del piso si fue modificado
        if (newLayout && JSON.stringify(newLayout) !== JSON.stringify(p.layoutJson)) {
          handleSaveLayout(p.id, newLayout);
        }
        return { ...p, layoutJson: newLayout };
      })
    );

    // 2️⃣ Actualizar BD (desasignar piso)
    await fetch(`/api/laboratorios/${labId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pisoId: null }),
    });

    return; // ✅ salir, no seguir con el resto
  }

  // 🧩 Caso 2: Se soltó sobre un piso
  const [targetX, targetY, targetPisoId] = over.id.split("-").map(Number);

  setPisos((prev) =>
    prev.map((p) => {
      // Limpiar duplicados
      const cleanedLayout = p.layoutJson?.map((fila) =>
        fila.map((celda) =>
          celda.labId === labId
            ? { ...celda, labId: null, labNombre: null }
            : celda
        )
      );

      // Piso destino
      if (p.id === targetPisoId) {
        const newLayout = cleanedLayout?.map((fila, fy) =>
          fila.map((celda, fx) =>
            fx === targetX && fy === targetY
              ? { ...celda, labId, labNombre: getLabName(labId) }
              : celda
          )
        );

        handleSaveLayout(p.id, newLayout!);

        fetch(`/api/laboratorios/${labId}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ pisoId: p.id }),
        });

        return { ...p, layoutJson: newLayout };
      }

      return { ...p, layoutJson: cleanedLayout };
    })
  );
}




  function getLabName(labId: number) {
    const lab = labs.find((l) => l.id === labId);
    return lab ? lab.nombre : "Laboratorio";
  }

  if (loading)
    return <div className="p-10 text-center text-gray-500">Cargando...</div>;

  // 🔹 Labs sin asignar → no están en ningún layout
  const labsSinAsignar = labs
    .filter(
      (l) =>
        !pisos.some((p) =>
          p.layoutJson?.some((fila) =>
            fila.some((c) => c.labId === l.id)
          )
        )
    )
    .sort((a, b) => a.id - b.id);

  return (
    <div className="container mx-auto p-6 space-y-10">
      <h1 className="text-2xl font-semibold">Gestión de Laboratorios</h1>
      <p className="text-gray-600">
        Crea nuevos laboratorios y arrástralos sobre los pisos para asignarlos.
      </p>

      <DndContext
  collisionDetection={rectIntersection}
  onDragEnd={handleDragEnd}
  modifiers={[restrictToWindowEdges, snapCenterToCursor]}
>



        {/* 🔴 Bloque: Laboratorios sin asignar */}
<section className="bg-gray-50 border border-gray-200 rounded-xl shadow p-4 flex flex-col gap-3">
  <h3 className="font-semibold text-gray-700">
    Laboratorios sin asignar
  </h3>
  <DroppableSinAsignar>
    <button
      onClick={() => setShowModal(true)}
      className="w-20 h-20 flex items-center justify-center rounded-lg bg-red-600 hover:bg-red-700 text-white font-semibold text-xs shadow-md transition"
    >
      + Agregar
    </button>

    {labsSinAsignar.length > 0 &&
      labsSinAsignar.map((lab) => <DraggableLab key={lab.id} lab={lab} />)}
  </DroppableSinAsignar>
</section>




        {/* 🧱 Renderizar pisos */}
        {pisos.map((p) => (
          <section
            key={p.id}
            className="bg-blue-50 border border-blue-200 rounded-xl shadow-md p-4"
          >
            <h2 className="font-semibold text-lg text-blue-700 mb-4">
              {p.nombre}
            </h2>

            {p.layoutJson ? (
              <div className="flex flex-col gap-2">
                {p.layoutJson.map((fila, y) => (
                  <div key={y} className="flex gap-2 justify-center">
                    {fila.map((celda, x) => (
                      <DroppableCell
                        key={celda.id}
                        celda={celda}
                        pisoId={p.id}
                      >
                        {celda.labId ? (
                          <DraggableLab
                            lab={{
                              id: celda.labId,
                              nombre: celda.labNombre || "Lab",
                              pisoId: p.id,
                            }}
                          />
                        ) : (
                          <span className="text-xs text-gray-400 select-none">
                            {celda.label || "Vacío"}
                          </span>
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
      </DndContext>

      {/* 🧾 Modal de creación */}
      {showModal && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center">
          <div className="bg-white p-6 rounded-lg shadow-lg w-full max-w-sm relative">
            <button
              onClick={() => setShowModal(false)}
              className="absolute top-2 right-2 text-gray-500 hover:text-black"
            >
              ✕
            </button>
            <h3 className="text-lg font-semibold mb-4">Nuevo laboratorio</h3>
            <form onSubmit={handleCrear} className="space-y-4">
              <div>
                <label className="block mb-1 text-sm font-medium text-gray-700">
                  Nombre del laboratorio
                </label>
                <input
                  type="text"
                  value={nuevoLab.nombre}
                  onChange={(e) =>
                    setNuevoLab({ ...nuevoLab, nombre: e.target.value })
                  }
                  className="border border-gray-300 text-gray-900 text-sm rounded-lg focus:ring-blue-500 focus:border-blue-500 block w-full p-2.5"
                  placeholder="Ej: Laboratorio 407"
                  required
                />
              </div>
              <div>
                <label className="block mb-1 text-sm font-medium text-gray-700">
                  Número o código (opcional)
                </label>
                <input
                  type="text"
                  value={nuevoLab.numero}
                  onChange={(e) =>
                    setNuevoLab({ ...nuevoLab, numero: e.target.value })
                  }
                  className="border border-gray-300 text-gray-900 text-sm rounded-lg focus:ring-blue-500 focus:border-blue-500 block w-full p-2.5"
                  placeholder="Ej: 407"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2 bg-gray-200 rounded hover:bg-gray-300"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-red-600 text-white rounded hover:bg-red-700"
                >
                  Crear
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}




/* 🔹 Casillas dropeables */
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
      className={`w-20 h-20 border-2 rounded flex items-center justify-center transition ${
        isOver ? "border-blue-500 bg-blue-100" : "border-gray-300 bg-white"
      }`}
    >
      {children}
    </div>
  );
}


/* 🔹 Componente droppable para "sin asignar" */
function DroppableSinAsignar({ children }: { children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: DROP_ID_SIN_ASIGNAR });

  return (
    <div
      ref={setNodeRef}
      className={`relative min-h-[120px] flex flex-wrap gap-3 rounded-lg p-3 justify-start items-start border-2 transition
        ${
          isOver
            ? "border-red-500 bg-red-50 shadow-inner"
            : "border-dashed border-gray-300 bg-gray-50"
        }`}
    >
      {/* Texto de ayuda cuando no hay laboratorios */}
      {React.Children.count(children) === 0 && (
        <div className="absolute inset-0 flex items-center justify-center text-gray-400 text-sm select-none">
          Arrastra aquí para desasignar
        </div>
      )}

      {children}
    </div>
  );
}



/* 🔹 Laboratorios arrastrables */
function DraggableLab({ lab }: { lab: Laboratorio }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } =
    useDraggable({
      id: lab.id,
    });

const style: React.CSSProperties = {
  transform: transform
    ? `translate3d(${transform.x}px, ${transform.y}px, 0)`
    : undefined,
  opacity: isDragging ? 0.8 : 1,
  transition: isDragging ? "transform 0.02s linear" : "transform 0.15s ease-out",
  willChange: "transform", // 👈 activa aceleración por GPU
};


  return (
    <div
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      style={style}
      className="cursor-move bg-white border border-gray-300 rounded-md p-2 shadow-sm hover:shadow-md transition w-20 text-center text-xs"
    >
      <p className="font-medium">{lab.nombre}</p>
      {lab.numero && (
        <p className="text-[10px] text-gray-500">N° {lab.numero}</p>
      )}
    </div>
  );
}
