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
  id: number;
  nombre: string;
  laboratorios: Laboratorio[];
}

interface Casilla {
  id?: number;
  estado?: Estado;
  sala?: string;
  issues?: string[];
  label?: string;
}

type Fila = Casilla[];
type Plano = Fila[];

export default function MapaPisos() {
  const [pisos, setPisos] = useState<Piso[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<Casilla | null>(null);
  

  // Obtener pisos reales desde la BD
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

 


  // Renderizar un piso (como grid)
  function renderPlano(labs: Laboratorio[], pisoNombre: string) {
    // simula 2 filas con los labs distribuidos (luego se usará layoutJson)
    const plano: Plano = [];
    const fila1: Fila = [];
    const fila2: Fila = [];

    labs.forEach((lab, i) => {
      const casilla: Casilla = {
        id: lab.id,
        estado: i % 3 === 0 ? "ok" : i % 2 === 0 ? "warn" : "down",
        sala: lab.nombre,
        label: lab.nombre,
        issues:
          i % 2 === 0
            ? ["Equipo lento", "Mouse sin conexión"]
            : ["Falla menor detectada"],
      };
      if (i < Math.ceil(labs.length / 2)) fila1.push(casilla);
      else fila2.push(casilla);
    });

    plano.push(fila1, fila2);

    return (
      <section className="bg-white rounded-xl shadow p-4">
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-semibold">{pisoNombre}</h3>
          <span className="text-sm bg-gray-100 px-2 py-1 rounded">
            {labs.length} laboratorios
          </span>
        </div>
        {plano.map((fila, rowIndex) => (
          <div key={rowIndex} className="flex gap-3 justify-center">
            {fila.map((c, colIndex) =>
              c.id ? (
                <button
                  key={colIndex}
                  onClick={() => setSelected(c)}
                  className={`w-20 h-20 rounded-lg font-semibold border flex items-center justify-center text-sm
                    ${
                      c.estado === "ok"
                        ? "bg-green-50 border-green-300 text-green-700"
                        : ""
                    }
                    ${
                      c.estado === "warn"
                        ? "bg-yellow-50 border-yellow-300 text-yellow-800"
                        : ""
                    }
                    ${
                      c.estado === "down"
                        ? "bg-red-50 border-red-300 text-red-800"
                        : ""
                    }
                    ${selected?.id === c.id ? "ring-2 ring-red-600" : ""}`}
                >
                  {c.label}
                </button>
              ) : null
            )}
          </div>
        ))}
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
    <div className="min-h-screen bg-slate-100">
      {/* HEADER */}
      <header className="container mx-auto px-4 py-6 flex items-center justify-between">
        <div>

        </div>

      </header>

      {/* LAYOUT PRINCIPAL */}
      <main className="container mx-auto px-4 pb-10">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {/* Columna izquierda → mapas */}
          <div className="md:col-span-2 space-y-6">
            {pisos.map((piso) => renderPlano(piso.laboratorios, piso.nombre))}
          </div>
        </div>
      </main>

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
    </div>
  );
}
