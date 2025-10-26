"use client";

import { useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowLeft, Save, RefreshCw, Grid3x3, Lock, Unlock, Trash2, Paintbrush, AlertTriangle, Lightbulb, Maximize2 } from "lucide-react";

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
  const bcRef = useRef<BroadcastChannel | null>(null);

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

    // Sincronización en tiempo real
    bcRef.current = new BroadcastChannel("pisos-updated");
    bcRef.current.onmessage = (e) => {
      console.log('🔔 Evento pisos-updated recibido en editor de layout:', e?.data);
      if (e?.data?.type === "piso-updated" && e?.data?.pisoId === pisoId) {
        console.log('♻️ Recargando layout del piso...');
        fetchPiso();
      }
    };

    // También escuchar cambios en labs (pueden afectar las asignaciones)
    const bcLabs = new BroadcastChannel("labs");
    bcLabs.onmessage = (e) => {
      console.log('🔔 Evento labs recibido en editor de layout:', e?.data);
      if (e?.data?.type === "labs-updated" || e?.data?.type === "lab-created" || e?.data?.type === "lab-deleted") {
        console.log('♻️ Recargando por cambio en laboratorios...');
        fetchPiso();
      }
    };

    return () => {
      bcRef.current?.close();
      bcRef.current = null;
      bcLabs.close();
    };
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
        toast.error("Error al guardar el layout");
        return;
      }

      if (typeof window !== "undefined") {
        const bc = new BroadcastChannel("labs");
        bc.postMessage({ type: "labs-updated" });
        bc.close();
      }

      initialJson.current = JSON.stringify(newGrid);
      setUnsaved(false);
      toast.success("Layout guardado correctamente");
    } catch (error) {
      console.error("Error al guardar layout:", error);
      toast.error("No se pudo guardar el layout");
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
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="flex flex-col items-center gap-3">
          <RefreshCw className="w-8 h-8 animate-spin text-red-600" />
          <p className="text-gray-600">Cargando layout...</p>
        </div>
      </div>
    );

  return (
    <div
      className="flex flex-col lg:flex-row min-h-screen bg-gray-50"
      onMouseUp={handleMouseUp}
      onMouseLeave={handleMouseUp}
    >

      {/* MAIN */}
      <main className="flex-1 p-4 sm:p-6 relative order-2 lg:order-1">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-6">
          <div>
            <h1 className="text-2xl font-semibold text-gray-800">
              Layout: {piso?.nombre}
            </h1>
            <p className="text-sm text-gray-500 mt-1">
              Diseña la distribución del piso
            </p>
          </div>
          <button
            onClick={() => navigateSafe("/admin/pisos")}
            className="inline-flex items-center gap-2 text-sm px-4 py-2 border border-gray-300 rounded-lg hover:bg-gray-50 transition"
          >
            <ArrowLeft className="w-4 h-4" />
            Volver
          </button>
        </div>

        {/* Alerta de cambios sin guardar */}
        {unsaved && (
          <div className="mb-6 bg-amber-50 border-l-4 border-amber-500 p-4 rounded-lg shadow-sm">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-amber-600 flex-shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-medium text-amber-800">Cambios sin guardar</p>
                <p className="text-xs text-amber-700 mt-1">Recuerda guardar antes de salir</p>
              </div>
            </div>
          </div>
        )}

        {/* Cuadrícula */}
        <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-4 sm:p-6 mb-6 overflow-x-auto scroll-smooth">
          <style jsx>{`
            .scroll-smooth::-webkit-scrollbar {
              height: 8px;
            }
            .scroll-smooth::-webkit-scrollbar-track {
              background: #f1f5f9;
              border-radius: 10px;
            }
            .scroll-smooth::-webkit-scrollbar-thumb {
              background: #cbd5e1;
              border-radius: 10px;
            }
            .scroll-smooth::-webkit-scrollbar-thumb:hover {
              background: #94a3b8;
            }
          `}</style>
          <div className="flex flex-col gap-3 items-center min-w-max mx-auto">
            {grid.map((fila, y) => (
              <div key={y} className="flex gap-2 sm:gap-3">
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
                    className={`
                      w-14 h-14 sm:w-20 sm:h-20
                      border-2 rounded-xl
                      flex flex-col items-center justify-center
                      transition-all cursor-pointer select-none
                      ${
                        celda.bloqueado
                          ? "bg-gray-800 text-white border-gray-900 hover:bg-gray-700"
                          : "bg-white hover:bg-red-50 border-gray-300 hover:border-red-300"
                      }
                    `}
                  >
                    {celda.bloqueado ? (
                      <>
                        <Lock className="w-4 h-4 sm:w-5 sm:h-5 mb-1" />
                        {celda.label && (
                          <span className="text-[10px] sm:text-xs font-medium text-center px-1 leading-tight">
                            {celda.label}
                          </span>
                        )}
                      </>
                    ) : (
                      <Unlock className="w-4 h-4 sm:w-5 sm:h-5 text-gray-300" />
                    )}
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>

        {/* Botón Guardar */}
        <div className="flex justify-center">
          <button
            onClick={handleSave}
            disabled={saving || !unsaved}
            className="inline-flex items-center gap-2 bg-red-600 hover:bg-red-700 text-white px-6 py-3 rounded-lg shadow-md disabled:opacity-50 disabled:cursor-not-allowed transition font-medium"
          >
            <Save className={`w-5 h-5 ${saving ? 'animate-pulse' : ''}`} />
            {saving ? "Guardando..." : "Guardar layout"}
          </button>
        </div>

        {/* MODAL */}
        {modalCelda && (
          <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
            <div className="bg-white rounded-xl shadow-xl p-6 w-full max-w-md relative">
              <h3 className="text-lg font-semibold mb-2 text-gray-800">
                Editar zona bloqueada
              </h3>
              <p className="text-sm text-gray-600 mb-4">
                Asigna un nombre a esta zona especial (máx. 12 caracteres)
              </p>

              <input
                type="text"
                value={modalCelda.label}
                onChange={(e) =>
                  setModalCelda((prev) => prev && { ...prev, label: e.target.value })
                }
                placeholder="Ej: Soporte"
                maxLength={12}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 mb-4 text-sm outline-none focus:ring-2 focus:ring-red-500 focus:border-red-500"
              />

              <div className="flex justify-end gap-2">
                <button
                  onClick={() => setModalCelda(null)}
                  className="px-4 py-2 text-sm border border-gray-300 hover:bg-gray-50 rounded-lg transition"
                >
                  Cancelar
                </button>
                <button
                  onClick={() => {
                    handleLabelChange(modalCelda.x, modalCelda.y, modalCelda.label);
                    setModalCelda(null);
                  }}
                  className="px-4 py-2 text-sm bg-red-600 hover:bg-red-700 text-white rounded-lg transition"
                >
                  Guardar
                </button>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* PANEL LATERAL */}
      <aside className="w-full lg:w-80 bg-white border-b lg:border-b-0 lg:border-l border-gray-200 p-4 sm:p-6 shadow-sm order-1 lg:order-2">
        <div className="flex items-center gap-2 mb-6">
          <Grid3x3 className="w-5 h-5 text-red-600" />
          <h2 className="text-lg font-semibold text-gray-800">Herramientas</h2>
        </div>

        <div className="space-y-5">
          {/* Dimensiones */}
          <div className="space-y-3">
            <div>
              <label className="flex items-center gap-2 text-sm font-medium text-gray-700 mb-2">
                <Maximize2 className="w-4 h-4" />
                Filas (máx. {MAX_FILAS})
              </label>
              <input
                type="number"
                min={1}
                max={MAX_FILAS}
                value={rows}
                onChange={(e) => setRows(Number(e.target.value))}
                className="border border-gray-300 rounded-lg w-full px-3 py-2 focus:ring-2 focus:ring-red-500 focus:border-red-500"
              />
            </div>
            <div>
              <label className="flex items-center gap-2 text-sm font-medium text-gray-700 mb-2">
                <Maximize2 className="w-4 h-4" />
                Columnas (máx. {MAX_COLUMNAS})
              </label>
              <input
                type="number"
                min={1}
                max={MAX_COLUMNAS}
                value={cols}
                onChange={(e) => setCols(Number(e.target.value))}
                className="border border-gray-300 rounded-lg w-full px-3 py-2 focus:ring-2 focus:ring-red-500 focus:border-red-500"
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
              className="w-full inline-flex items-center justify-center gap-2 bg-gray-100 hover:bg-gray-200 py-2.5 rounded-lg transition disabled:opacity-50 disabled:cursor-not-allowed font-medium text-gray-700"
            >
              <RefreshCw className={`w-4 h-4 ${generating ? 'animate-spin' : ''}`} />
              {generating ? "Generando..." : "Generar Layout"}
            </button>
          </div>

          {/* Presets */}
          <div className="pt-4 border-t">
            <p className="text-sm text-gray-700 mb-3 font-medium">Presets rápidos</p>
            <div className="grid grid-cols-3 gap-2">
              {[
                { label: "2x5", r: 2, c: 5 },
                { label: "2x6", r: 2, c: 6 },
                { label: "2x8", r: 2, c: 8 },
                { label: "3x6", r: 3, c: 6 },
                { label: "3x8", r: 3, c: 8 },
                { label: "4x8", r: 4, c: 8 }
              ].map((preset) => (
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
                  className="py-2 rounded-lg bg-gray-100 hover:bg-red-50 hover:text-red-700 text-sm font-medium disabled:opacity-50 disabled:cursor-not-allowed transition border border-transparent hover:border-red-200"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          {/* Modo pintura */}
          <div className="pt-4 border-t">
            <div className="flex items-center justify-between p-3 bg-gray-50 rounded-lg">
              <div className="flex items-center gap-2">
                <Paintbrush className="w-4 h-4 text-gray-700" />
                <span className="text-sm font-medium text-gray-700">Modo Bloqueo</span>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                <input
                  type="checkbox"
                  checked={paintMode}
                  onChange={() => setPaintMode(!paintMode)}
                  className="sr-only peer"
                />
                <div className="w-11 h-6 bg-gray-300 rounded-full peer peer-checked:bg-red-600 after:content-[''] after:absolute after:top-[3px] after:left-[3px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:after:translate-x-full shadow-inner"></div>
              </label>
            </div>

            <div className="mt-3 p-3 bg-blue-50 border border-blue-200 rounded-lg">
              <div className="flex items-start gap-2">
                <Lightbulb className="w-4 h-4 text-blue-600 flex-shrink-0 mt-0.5" />
                <p className="text-xs text-blue-700 leading-relaxed">
                  Activa el modo bloqueo para pintar zonas no ocupables. Haz clic derecho o usa el modo para bloquear/desbloquear celdas.
                </p>
              </div>
            </div>
          </div>

          {/* Quitar bloqueos */}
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
            className="w-full inline-flex items-center justify-center gap-2 bg-red-50 hover:bg-red-100 text-red-700 py-2.5 rounded-lg transition font-medium border border-red-200"
          >
            <Trash2 className="w-4 h-4" />
            Quitar todos los bloqueos
          </button>
        </div>
      </aside>
    </div>
  );
}
