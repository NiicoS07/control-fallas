"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";

interface Piso {
  id: number;
  nombre: string;
  layoutJson?: Casilla[][];
}

interface Casilla {
  id: string;
  label?: string;
  x: number;
  y: number;
}

export default function PisoLayoutGeneratorPage() {
  const params = useParams();
  const pisoId = Number(params.id);

  const [piso, setPiso] = useState<Piso | null>(null);
  const [grid, setGrid] = useState<Casilla[][]>([]);
  const [rows, setRows] = useState(5);
  const [cols, setCols] = useState(5);
  const [loading, setLoading] = useState(true);

  // Cargar piso existente
  useEffect(() => {
    async function fetchPiso() {
      const res = await fetch(`/api/pisos/${pisoId}`);
      const data = await res.json();
      setPiso(data);

      // Cargar layout si existe, o crear vacío
      if (data.layoutJson) {
        setGrid(data.layoutJson);
        setRows(data.layoutJson.length);
        setCols(data.layoutJson[0]?.length || 5);
      } else {
        generarNuevoLayout(5, 5);
      }

      setLoading(false);
    }
    fetchPiso();
  }, [pisoId]);

  function generarNuevoLayout(r: number, c: number) {
    const newGrid = Array.from({ length: r }, (_, y) =>
      Array.from({ length: c }, (_, x) => ({
        id: `${x}-${y}`,
        x,
        y,
        label: "",
      }))
    );
    setGrid(newGrid);
  }

  function handleLabelChange(x: number, y: number, label: string) {
    setGrid((prev) =>
      prev.map((fila, fy) =>
        fy === y
          ? fila.map((celda, fx) =>
              fx === x ? { ...celda, label } : celda
            )
          : fila
      )
    );
  }

  async function handleSaveLayout() {
    const res = await fetch(`/api/pisos/${pisoId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ layoutJson: grid }),
    });

    if (res.ok) alert("Layout guardado correctamente.");
  }

  if (loading)
    return <div className="p-10 text-center text-gray-500">Cargando...</div>;

  return (
    <div className="container mx-auto p-6 space-y-6">
      <h1 className="text-2xl font-semibold">
        Generar layout para {piso?.nombre}
      </h1>
      <p className="text-gray-600">
        Configura la estructura del piso (filas, columnas, etiquetas).
      </p>

      {/* Controles */}
      <div className="flex gap-4 items-center">
        <label className="text-sm text-gray-600">
          Filas:
          <input
            type="number"
            min={1}
            max={10}
            value={rows}
            onChange={(e) => setRows(Number(e.target.value))}
            className="border rounded px-2 py-1 ml-2 w-16"
          />
        </label>
        <label className="text-sm text-gray-600">
          Columnas:
          <input
            type="number"
            min={1}
            max={10}
            value={cols}
            onChange={(e) => setCols(Number(e.target.value))}
            className="border rounded px-2 py-1 ml-2 w-16"
          />
        </label>
        <button
          onClick={() => generarNuevoLayout(rows, cols)}
          className="bg-gray-200 hover:bg-gray-300 px-3 py-1 rounded"
        >
          Generar
        </button>
      </div>

      {/* Cuadrícula */}
      <div className="flex flex-col gap-2">
        {grid.map((fila, y) => (
          <div key={y} className="flex gap-2 justify-center">
            {fila.map((celda, x) => (
              <div
                key={celda.id}
                className="w-20 h-20 border border-gray-300 rounded flex items-center justify-center bg-white"
              >
                <input
                  type="text"
                  value={celda.label}
                  placeholder="Espacio para laboratorio disponible"
                  onChange={(e) =>
                    handleLabelChange(x, y, e.target.value.slice(0, 6))
                  }
                  className="text-center text-xs w-16 outline-none"
                />
              </div>
            ))}
          </div>
        ))}
      </div>

      {/* Guardar */}
      <div className="pt-4">
        <button
          onClick={handleSaveLayout}
          className="bg-red-600 hover:bg-red-700 text-white px-4 py-2 rounded"
        >
          Guardar layout
        </button>
      </div>
    </div>
  );
}
