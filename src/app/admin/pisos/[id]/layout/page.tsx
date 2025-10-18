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
  const [paintMode, setPaintMode] = useState(false);
  const [isMouseDown, setIsMouseDown] = useState(false);
  const [modalCelda, setModalCelda] = useState<{ x: number; y: number; label: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [generating, setGenerating] = useState(false);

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
    setSaving(true);
    try {
      const pisoRes = await fetch(`/api/pisos/${pisoId}`, { cache: "no-store" });
      const pisoData = await pisoRes.json();

      const labsEnLayout =
        pisoData?.laboratorios?.flatMap((l: any) => ({
          id: l.id,
          nombre: l.nombre,
          layoutJson: l.layoutJson,
        })) ?? [];

      const newGrid = grid.map((fila) =>
        fila.map((celda) => {
          if (celda.bloqueado) {
            return { ...celda, labId: null, labNombre: null };
          }
          return celda;
        })
      );

      for (const lab of labsEnLayout) {
        if (!lab.layoutJson) continue;
        const bloqueadas = lab.layoutJson.flat().filter((c: any) => c.bloqueado);
        if (bloqueadas.length > 0) {
          await fetch(`/api/laboratorios/${lab.id}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ pisoId: null }),
          });
        }
      }

      const res = await fetch(`/api/pisos/${pisoId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ layoutJson: newGrid }),
      });

      if (!res.ok) {
        const errText = await res.text();
        console.error("Error al guardar layout:", errText);
        toast.error("❌ Error al guardar el layout");
        return;
      }

      if (typeof window !== "undefined") {
        const bc = new BroadcastChannel("labs");
        bc.postMessage({ type: "labs-updated" });
        bc.close();
      }

      initialJson.current = JSON.stringify(newGrid);
      setUnsaved(false);
      toast.success("✅ Layout guardado correctamente");
    } catch (error) {
      console.error("Error al guardar layout:", error);
      toast.error("❌ No se pudo guardar el layout");
    } finally {
      setSaving(false);
    }
  }

  function navigateSafe(href: string) {
    if (unsaved && !confirm("Tienes cambios sin guardar. ¿Deseas salir igualmente?")) {
      return;
    }
    router.push(href);
  }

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
                  onMouseDown={(e) => {
                    e.preventDefault();
                    if (paintMode) {
                      toggleBloqueado(x, y);
                    }
                  }}
                  onMouseEnter={() => handleMouseEnter(x, y)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    toggleBloqueado(x, y);
                  }}
                  onClick={() => {
                    if (celda.bloqueado && !paintMode) {
                      setModalCelda({ x, y, label: celda.label || "" });
                    }
                  }}
                  className={`w-16 h-16 sm:w-20 sm:h-20 border rounded-xl flex items-center justify-center transition-all cursor-pointer select-none shadow-sm ${
                    celda.bloqueado
                      ? "bg-gray-300 text-gray-700 border-gray-400"
                      : "bg-white hover:bg-sky-50 border-gray-300"
                  }`}
                >
                  <span
                    className={`text-xs ${
                      celda.bloqueado
                        ? "font-medium text-gray-700"
                        : "text-gray-400"
                    }`}
                  >
                    {celda.label || ""}
                  </span>
                </div>
              ))}
            </div>
          ))}
        </div>

        <div className="pt-6 text-center">
          <button
            onClick={handleSave}
            disabled={saving}
            className="bg-red-600 hover:bg-red-700 text-white px-5 py-2 rounded-lg shadow disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {saving ? "💾 Guardando..." : "💾 Guardar layout"}
          </button>
        </div>

        {/* MODAL */}
        {modalCelda && (
          <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50">
            <div className="bg-white rounded-xl shadow-lg p-6 w-80 relative">
              <h3 className="text-lg font-semibold mb-2 text-gray-800">
                Editar celda bloqueada
              </h3>
              <p className="text-sm text-gray-500 mb-4">
                Asigna un nombre o descripción a esta zona especial.
              </p>

              <input
                type="text"
                value={modalCelda.label}
                onChange={(e) =>
                  setModalCelda((prev) => prev && { ...prev, label: e.target.value })
                }
                placeholder="Ej: Soporte Técnico"
                className="w-full border border-gray-300 rounded-lg px-3 py-2 mb-4 text-sm outline-none focus:ring-2 focus:ring-sky-400"
              />

              <div className="flex justify-end gap-2">
                <button
                  onClick={() => setModalCelda(null)}
                  className="px-3 py-1 text-sm bg-gray-100 hover:bg-gray-200 rounded"
                >
                  Cancelar
                </button>
                <button
                  onClick={() => {
                    handleLabelChange(modalCelda.x, modalCelda.y, modalCelda.label);
                    setModalCelda(null);
                  }}
                  className="px-3 py-1 text-sm bg-sky-600 hover:bg-sky-700 text-white rounded"
                >
                  Guardar
                </button>
              </div>

              <button
                onClick={() => setModalCelda(null)}
                className="absolute top-2 right-3 text-gray-400 hover:text-gray-600 text-lg"
              >
                ×
              </button>
            </div>
          </div>
        )}
      </main>

      {/* PANEL */}
      <aside className="w-full lg:w-72 bg-white border-t lg:border-t-0 lg:border-l border-gray-200 p-4 shadow-sm">
        <h2 className="text-lg font-semibold mb-3">Herramientas</h2>

        <div className="space-y-3">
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
            onClick={() => {
              setGenerating(true);
              setTimeout(() => {
                generarNuevoLayout(rows, cols);
                setGenerating(false);
              }, 100);
            }}
            disabled={generating}
            className="w-full bg-gray-100 hover:bg-gray-200 py-2 rounded mt-2 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {generating ? "🔄 Generando..." : "🔄 Generar Layout"}
          </button>

          {/* Presets */}
          <div className="pt-3 border-t mt-3">
            <p className="text-sm text-gray-700 mb-2 font-medium">Presets rápidos</p>
            <div className="flex gap-2">
              {[{ label: "2x5", r: 2, c: 5 }, { label: "2x6", r: 2, c: 6 }, { label: "2x8", r: 2, c: 8 }].map((preset) => (
                <button
                  key={preset.label}
                  onClick={() => {
                    setGenerating(true);
                    setTimeout(() => {
                      generarNuevoLayout(preset.r, preset.c);
                      setGenerating(false);
                    }, 100);
                  }}
                  disabled={generating}
                  className="flex-1 py-1 rounded bg-gray-100 hover:bg-sky-100 text-sm font-medium disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          {/* Modo pintura */}
          <div className="pt-4 border-t mt-4 flex items-center justify-between">
            <span className="text-sm font-medium text-gray-700">🖌️ Modo Bloqueo</span>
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
            💡 Clic derecho o activa “Modo Bloqueo” para pintar celdas no ocupables. 
            Puedes editar el nombre de cada zona haciendo click sobre una bloqueada.
          </p>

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
        </div>
      </aside>
    </div>
  );
}
