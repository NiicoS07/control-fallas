"use client";

import { useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { toast, Toaster } from "sonner";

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
  bloqueado?: boolean;
}

const MAX_FILAS = 5;
const MAX_COLUMNAS = 10;

export default function PisoLayoutGeneratorPage() {
  const params = useParams();
  const router = useRouter();
  const pisoId = Number(params.id);

  const [piso, setPiso] = useState<Piso | null>(null);
  const [grid, setGrid] = useState<Casilla[][]>([]);
  const [rows, setRows] = useState(2);
  const [cols, setCols] = useState(5);
  const [loading, setLoading] = useState(true);
  const [unsaved, setUnsaved] = useState(false);
  const [paintMode, setPaintMode] = useState(false); // 🖌️ modo bloquear
  const [isMouseDown, setIsMouseDown] = useState(false);

  const initialJson = useRef<string>("");

  // ------------------- Fetch piso -------------------
  useEffect(() => {
    async function fetchPiso() {
      const res = await fetch(`/api/pisos/${pisoId}`);
      const data = await res.json();
      setPiso(data);

      if (data.layoutJson) {
        setGrid(data.layoutJson);
        setRows(data.layoutJson.length);
        setCols(data.layoutJson[0]?.length || 5);
        initialJson.current = JSON.stringify(data.layoutJson);
      } else {
        generarNuevoLayout(2, 5);
      }
      setLoading(false);
    }
    fetchPiso();
  }, [pisoId]);

  // ------------------- Confirmación al salir -------------------
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (unsaved) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [unsaved]);

  // ------------------- Funciones -------------------
  function generarNuevoLayout(r: number, c: number) {
    const filas = Math.min(r, MAX_FILAS);
    const columnas = Math.min(c, MAX_COLUMNAS);
    const newGrid = Array.from({ length: filas }, (_, y) =>
      Array.from({ length: columnas }, (_, x) => ({
        id: `${x}-${y}`,
        x,
        y,
        label: "",
        bloqueado: false,
      }))
    );
    setGrid(newGrid);
    setUnsaved(true);
  }

  function toggleBloqueado(x: number, y: number) {
    setGrid((prev) =>
      prev.map((fila, fy) =>
        fy === y
          ? fila.map((celda, fx) =>
              fx === x ? { ...celda, bloqueado: !celda.bloqueado } : celda
            )
          : fila
      )
    );
    setUnsaved(true);
  }

  function handleLabelChange(x: number, y: number, value: string) {
    setGrid((prev) =>
      prev.map((fila, fy) =>
        fy === y
          ? fila.map((celda, fx) =>
              fx === x ? { ...celda, label: value.slice(0, 12) } : celda
            )
          : fila
      )
    );
    setUnsaved(true);
  }

async function handleSave() {
  await fetch(`/api/pisos/${pisoId}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ layoutJson: grid }),
  });

  // Notificar cambios globales
  if (typeof window !== "undefined") {
    const bc = new BroadcastChannel("labs");
    bc.postMessage({ type: "labs-updated" });
    bc.close();
  }

  initialJson.current = JSON.stringify(grid);
  setUnsaved(false);
  toast.success("✅ Layout guardado correctamente");
}


  function navigateSafe(href: string) {
    if (unsaved && !confirm("Tienes cambios sin guardar. ¿Deseas salir igualmente?")) {
      return;
    }
    router.push(href);
  }

  // ------------------- Eventos de pintura -------------------
  function handleMouseDown(x: number, y: number) {
    if (!paintMode) return;
    setIsMouseDown(true);
    toggleBloqueado(x, y);
  }

  function handleMouseEnter(x: number, y: number) {
    if (paintMode && isMouseDown) toggleBloqueado(x, y);
  }

  function handleMouseUp() {
    setIsMouseDown(false);
  }

  if (loading)
    return <div className="p-10 text-center text-gray-500">Cargando...</div>;

  return (
    <div
      className="flex flex-col lg:flex-row min-h-screen"
      onMouseUp={handleMouseUp}
      onMouseLeave={handleMouseUp}
    >
      <Toaster position="top-center" richColors />

      {/* MAIN */}
      <main className="flex-1 p-4 sm:p-6 bg-slate-50 relative">
        <div className="flex justify-between items-center mb-4">
          <h1 className="text-2xl font-semibold">
            Layout del piso: {piso?.nombre}
          </h1>
          <button
            onClick={() => navigateSafe("/admin/pisos")}
            className="text-sm text-blue-600 hover:underline"
          >
            ← Volver
          </button>
        </div>

        {unsaved && (
          <div className="mb-4 bg-yellow-100 border border-yellow-400 text-yellow-800 px-3 py-2 rounded-lg text-sm font-medium shadow-sm">
            ⚠️ Hay cambios sin guardar
          </div>
        )}

        {/* Cuadrícula */}
        <div className="flex flex-col gap-2 items-center">
          {grid.map((fila, y) => (
            <div key={y} className="flex gap-2 justify-center flex-wrap">
              {fila.map((celda, x) => (
                <div
                  key={celda.id}
                  onMouseDown={() => handleMouseDown(x, y)}
                  onMouseEnter={() => handleMouseEnter(x, y)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    toggleBloqueado(x, y);
                  }}
                  className={`w-16 h-16 sm:w-20 sm:h-20 border rounded-xl flex items-center justify-center transition-all cursor-pointer select-none shadow-sm ${
                    celda.bloqueado
                      ? "bg-gray-300 text-gray-700 border-gray-400"
                      : "bg-white hover:bg-sky-50 border-gray-300"
                  }`}
                >
                  {celda.bloqueado ? (
                    <input
                      type="text"
                      placeholder="Nombre"
                      value={celda.label}
                      onChange={(e) =>
                        handleLabelChange(x, y, e.target.value)
                      }
                      className="text-center text-xs w-16 bg-transparent outline-none font-medium text-gray-700"
                    />
                  ) : (
                    <span className="text-xs text-gray-400">
                      {celda.label || ""}
                    </span>
                  )}
                </div>
              ))}
            </div>
          ))}
        </div>

        <div className="pt-6 text-center">
          <button
            onClick={handleSave}
            className="bg-red-600 hover:bg-red-700 text-white px-5 py-2 rounded-lg shadow"
          >
            💾 Guardar layout
          </button>
        </div>
      </main>

      {/* PANEL */}
      <aside className="w-full lg:w-72 bg-white border-t lg:border-t-0 lg:border-l border-gray-200 p-4 shadow-sm">
        <h2 className="text-lg font-semibold mb-3">Herramientas</h2>

        <div className="space-y-3">
          {/* Fila / Columna */}
          <div>
            <label className="block text-sm text-gray-600 mb-1">Filas:</label>
            <input
              type="number"
              min={1}
              max={MAX_FILAS}
              value={rows}
              onChange={(e) => setRows(Number(e.target.value))}
              className="border rounded w-full px-2 py-1"
            />
          </div>
          <div>
            <label className="block text-sm text-gray-600 mb-1">Columnas:</label>
            <input
              type="number"
              min={1}
              max={MAX_COLUMNAS}
              value={cols}
              onChange={(e) => setCols(Number(e.target.value))}
              className="border rounded w-full px-2 py-1"
            />
          </div>

          <button
            onClick={() => generarNuevoLayout(rows, cols)}
            className="w-full bg-gray-100 hover:bg-gray-200 py-2 rounded mt-2"
          >
            🔄 Generar Layout
          </button>

          {/* Presets */}
          <div className="pt-3 border-t mt-3">
            <p className="text-sm text-gray-700 mb-2 font-medium">
              Presets rápidos
            </p>
            <div className="flex gap-2">
              {[
                { label: "2x5", r: 2, c: 5 },
                { label: "2x6", r: 2, c: 6 },
                { label: "2x8", r: 2, c: 8 },
              ].map((preset) => (
                <button
                  key={preset.label}
                  onClick={() => generarNuevoLayout(preset.r, preset.c)}
                  className="flex-1 py-1 rounded bg-gray-100 hover:bg-sky-100 text-sm font-medium"
                >
                  {preset.label}
                </button>






              ))}
            </div>
          </div>

          {/* Modo pintura */}
          <div className="pt-4 border-t mt-4 flex items-center justify-between">
            <span className="text-sm font-medium text-gray-700">
              🖌️ Modo Bloqueo
            </span>
            <label className="relative inline-flex items-center cursor-pointer">
              <input
                type="checkbox"
                checked={paintMode}
                onChange={() => setPaintMode(!paintMode)}
                className="sr-only peer"
              />
              <div className="w-11 h-6 bg-gray-200 rounded-full peer peer-checked:bg-sky-500 after:content-[''] after:absolute after:top-[3px] after:left-[3px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:after:translate-x-full"></div>
            </label>
          </div>

          <p className="text-xs text-gray-500 mt-3">
            💡 Clic derecho o activa “Modo Bloqueo” para pintar celdas no
            ocupables. Puedes escribir un nombre dentro de las bloqueadas.
          </p>
        </div>



<button
  onClick={() => {
    if (!confirm("¿Deseas quitar todas las zonas bloqueadas?")) return;
    setGrid((prev) =>
      prev.map((fila) =>
        fila.map((c) =>
          c.bloqueado ? { ...c, bloqueado: false, label: "" } : c
        )
      )
    );
    setUnsaved(true);
  }}
  className="w-full bg-red-50 hover:bg-red-100 text-red-700 py-2 rounded mt-3 text-sm font-medium"
>
  🔁 Quitar bloqueos
</button>








      </aside>
    </div>
  );
}
