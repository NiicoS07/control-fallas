"use client";

import { useEffect, useState } from "react";

type Estado = "ok" | "warn" | "down";

interface Laboratorio {
  id: number;
  nombre: string;
  numero?: string;
  layoutJson?: any;
}

interface Piso {
  layoutJson: any;
  id: number;
  nombre: string;
  laboratorios: Laboratorio[];
}

interface Casilla {
  id?: string | number;
  label?: string;
  labId?: number | null;
  labNombre?: string | null;
  x?: number;
  y?: number;
  sala?: string;
  estado?: Estado;
  issues?: string[];
}

type Fila = Casilla[];
type Plano = Fila[];

export default function MapaPisos() {
  const [pisos, setPisos] = useState<Piso[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<Casilla | null>(null);

  useEffect(() => {
    async function fetchPisos() {
      try {
        const res = await fetch("/api/pisos");
        const data = await res.json();
        setPisos(data);
      } catch (error) {
        console.error("Error al obtener pisos:", error);
      } finally {
        setLoading(false);
      }
    }
    fetchPisos();
  }, []);

  function renderPlano(piso: Piso) {
  const layout = piso.layoutJson; // viene de la BD
  if (!layout || layout.length === 0)
    return (
      <p className="text-gray-500 text-sm">
        Este piso no tiene layout definido.
      </p>
    );

  return (
    <section
      key={piso.nombre}
      className="bg-white rounded-xl shadow p-4 flex flex-col gap-3"
    >
      <div className="flex items-center justify-between mb-2">
        <h3 className="font-semibold">{piso.nombre}</h3>
        <span className="text-sm bg-gray-100 px-2 py-1 rounded">
          {layout.flat().filter((c: Casilla) => c.labId).length} laboratorios
        </span>
      </div>

{/* Render del layout real */}
<div className="w-full relative overflow-x-auto overflow-y-hidden min-h-fit max-h-none">
 <div className="flex flex-col gap-2 min-w-max px-1 pt-2 pb-2">

    {layout.length === 0 ||
    layout.flat().filter((c: Casilla) => c.labId || c.labNombre).length === 0 ? (
      <div className="flex flex-col items-center justify-center h-48">
        <p className="text-gray-500 mb-3 text-sm text-center">
          No hay laboratorios asignados a este piso.
        </p>
        <button
          onClick={() => (window.location.href = "/admin/laboratorios")}
          className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-sm rounded-lg shadow-sm transition"
        >
          Asignar laboratorio
        </button>
      </div>
    ) : (
      layout.map((fila: Casilla[], y: number) => (
        <div
          key={y}
          className="flex justify-center gap-2 sm:gap-3"
        >
          {fila.map((c: Casilla, x: number) => {
            const estado =
              (x + y) % 3 === 0
                ? "ok"
                : (x + y) % 2 === 0
                ? "warn"
                : "down";

            if (!c.labId && !c.labNombre) {
              return (
                <div
                  key={`${x}-${y}`}
                  className="w-[2.8rem] h-[2.8rem] sm:w-14 sm:h-14 md:w-[4.5rem] md:h-[4.5rem] lg:w-[5rem] lg:h-[5rem]
                    bg-gray-50 border border-gray-200 rounded-md shadow-inner opacity-70"
                />
              );
            }

            return (
              <button
                key={c.id || `${x}-${y}`}
                onClick={() =>
                  setSelected({
                    id: c.labId || 0,
                    sala: c.labNombre || c.label,
                    estado,
                    issues:
                      estado === "ok"
                        ? []
                        : estado === "warn"
                        ? ["Revisión pendiente"]
                        : ["Error crítico detectado"],
                  })
                }
                className={`w-[2.8rem] h-[2.8rem] sm:w-14 sm:h-14 md:w-[4.5rem] md:h-[4.5rem] lg:w-[5rem] lg:h-[5rem]
                  rounded-lg font-semibold border flex flex-col items-center justify-center
                  text-[0.48rem] sm:text-[0.6rem] md:text-xs lg:text-sm leading-tight text-center
                  ${
                    estado === "ok"
                      ? "bg-green-50 border-green-300 text-green-700"
                      : estado === "warn"
                      ? "bg-yellow-50 border-yellow-300 text-yellow-800"
                      : "bg-red-50 border-red-300 text-red-800"
                  }
                  ${selected?.id === c.labId ? "ring-2 ring-red-600" : ""}
                  hover:scale-[1.04] hover:z-10 relative transition-transform duration-150 ease-out

                `}
              >
                <div className="flex flex-col items-center justify-center leading-tight text-center">
                  <span className="font-medium">{c.labNombre?.split(" ")[0]}</span>
                  <span className="text-[0.55rem] sm:text-[0.625rem] md:text-xs lg:text-sm">
                    {c.labNombre?.split(" ")[1] || ""}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      ))
    )}
  </div>
</div>



    </section>
  );
}


  if (loading) {
    return (
      <div className="flex items-center justify-center h-64 text-gray-500">
        Cargando pisos...
      </div>
    );
  }

  if (pisos.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-64 border rounded-lg bg-gray-50">
        <p className="text-gray-600 mb-4">No existen pisos registrados.</p>
        <button
          onClick={() => (window.location.href = "/admin/pisos")}
          className="px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700"
        >
          Crear nuevo piso
        </button>
      </div>
    );
  }

  return (
    <>
      {pisos.map((piso) => renderPlano(piso))}


      {/* Modal detalle */}
      {selected && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50">
          <div className="bg-white p-6 rounded-lg shadow w-96 relative">
            <button
              onClick={() => setSelected(null)}
              className="absolute top-2 right-2 text-gray-500 hover:text-black"
            >
              ✕
            </button>
            <h4 className="font-bold text-lg mb-2">
              {selected.sala || "Laboratorio"} {selected.id ?? ""}
            </h4>
            <span
              className={`inline-block px-2 py-1 text-xs rounded mb-4 
                ${selected.estado === "ok" ? "bg-green-100 text-green-700" : ""}
                ${
                  selected.estado === "warn"
                    ? "bg-yellow-100 text-yellow-800"
                    : ""
                }
                ${
                  selected.estado === "down" ? "bg-red-100 text-red-800" : ""
                }`}
            >
              Estado:{" "}
              {selected.estado === "ok"
                ? "OK"
                : selected.estado === "warn"
                ? "Atención"
                : selected.estado === "down"
                ? "Crítico"
                : "Sin estado"}
            </span>

            <p className="font-medium">Fallas reportadas:</p>
            <ul className="list-disc list-inside text-sm text-gray-700 mb-4">
              {selected.issues && selected.issues.length > 0 ? (
                selected.issues.map((issue, i) => <li key={i}>{issue}</li>)
              ) : (
                <li className="text-gray-400">Sin fallas registradas.</li>
              )}
            </ul>
          </div>
        </div>
      )}
    </>
  );
}
