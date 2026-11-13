"use client";
import { apiFetch } from "@/lib/api/client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { esClicNormal } from "@/lib/esClicNormal";
import { useParams, useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowLeft, Save, RefreshCw, Grid3x3, Lock, Unlock, Trash2, Paintbrush, AlertTriangle, Lightbulb, Maximize2 } from "lucide-react";
import { getRealtimeClient, getRealtimeProviderName } from "@/lib/realtime";
import { queryKeys } from "@/lib/realtime/query-keys";
import { useTenantId } from "@/hooks/useRealtimeLabs";
import { SkeletonCard } from "@/components/ui/Skeleton";
import PlanoSkeleton from "@/components/laboratorios/PlanoSkeleton";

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
  const tenantId = useTenantId();

  const [piso, setPiso] = useState<Piso | null>(null);
  const [grid, setGrid] = useState<Casilla[][]>([]);
  const [rows, setRows] = useState(2);
  const [cols, setCols] = useState(5);
  const [loading, setLoading] = useState(true);
  const [unsaved, setUnsaved] = useState(false);
  const [paintMode, setPaintMode] = useState(false);
  const [nameBrushMode, setNameBrushMode] = useState(false);
  const [isMouseDown, setIsMouseDown] = useState(false);
  const [tieneLabs, setTieneLabs] = useState(false);
  const [modalCelda, setModalCelda] = useState<{ x: number; y: number; label: string } | null>(null);
  const [confirmModal, setConfirmModal] = useState<{
    open: boolean;
    title: string;
    message: string;
    confirmText?: string;
    cancelText?: string;
  }>({ open: false, title: "", message: "", confirmText: "Confirmar", cancelText: "Cancelar" });
  const confirmActionRef = useRef<(() => void) | null>(null);
  const [saving, setSaving] = useState(false);
  const [generating, setGenerating] = useState(false);

  const initialJson = useRef<string>("");

  // ------------------- Fetch piso -------------------
  useEffect(() => {
    async function fetchPiso() {
      const res = await apiFetch(`/api/pisos/${pisoId}`);
      const data = await res.json();
      setPiso(data);
      const labsCount = Array.isArray(data?.laboratorios) ? data.laboratorios.length : 0;
      setTieneLabs(labsCount > 0);
      if (labsCount > 0) {
        setPaintMode(false);
        setNameBrushMode(false);
      }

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

    // Sincronización en tiempo real con Firebase o BroadcastChannel
    const client = getRealtimeClient();

    const isSocket = getRealtimeProviderName() === "socket";
    const pisosChannels = isSocket
      ? (tenantId ? [queryKeys.floorLayout(tenantId, pisoId)] : [])
      : ["pisos-updated"];
    const labsChannels = isSocket ? (tenantId ? [queryKeys.mapGlobal(tenantId)] : []) : ["labs"];

    const unsubsPisos = pisosChannels.map((channel) => client.subscribe(channel, (data) => {
      console.log('🔔 Evento pisos-updated recibido en editor de layout:', data);
      if (data?.type === "piso-updated" && data?.pisoId === pisoId) {
        console.log('♻️ Recargando layout del piso...');
        fetchPiso();
      }
    }));

    // También escuchar cambios en labs (pueden afectar las asignaciones)
    const unsubsLabs = labsChannels.map((channel) => client.subscribe(channel, (data) => {
      console.log('🔔 Evento labs recibido en editor de layout:', data);
      if (data?.type === "labs-updated" || data?.type === "lab-created" || data?.type === "lab-deleted") {
        console.log('♻️ Recargando por cambio en laboratorios...');
        fetchPiso();
      }
    }));

    return () => {
      unsubsPisos.forEach((unsub) => unsub());
      unsubsLabs.forEach((unsub) => unsub());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pisoId, tenantId]);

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
    if (tieneLabs) return;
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
    if (tieneLabs) return;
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
    if (tieneLabs) return;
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

  function openConfirm(options: {
    title: string;
    message: string;
    confirmText?: string;
    cancelText?: string;
    onConfirm: () => void;
  }) {
    confirmActionRef.current = options.onConfirm;
    setConfirmModal({
      open: true,
      title: options.title,
      message: options.message,
      confirmText: options.confirmText ?? "Confirmar",
      cancelText: options.cancelText ?? "Cancelar",
    });
  }

  function handleConfirmAccept() {
    const action = confirmActionRef.current;
    setConfirmModal((prev) => ({ ...prev, open: false }));
    if (action) action();
    confirmActionRef.current = null;
  }

  async function handleSave() {
    setSaving(true);
    try {
      const pisoRes = await apiFetch(`/api/pisos/${pisoId}`, { cache: "no-store" });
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
          await apiFetch(`/api/laboratorios/${lab.id}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ pisoId: null }),
          });
        }
      }

      const res = await apiFetch(`/api/pisos/${pisoId}`, {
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
        getRealtimeClient().publish("labs", { type: "labs-updated" });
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
    if (unsaved) {
      openConfirm({
        title: "Cambios sin guardar",
        message: "Tienes cambios sin guardar. ¿Deseas salir igualmente?",
        confirmText: "Salir sin guardar",
        cancelText: "Cancelar",
        onConfirm: () => router.push(href),
      });
      return;
    }
    router.push(href);
  }

  function handleMouseDown(x: number, y: number) {
    if (tieneLabs) return;
    if (paintMode) {
      setIsMouseDown(true);
      toggleBloqueado(x, y);
      return;
    }
    if (nameBrushMode && grid?.[y]?.[x]?.bloqueado) {
      setModalCelda({ x, y, label: grid[y][x].label || "" });
    }
  }

  function handleMouseEnter(x: number, y: number) {
    if (tieneLabs) return;
    if (paintMode && isMouseDown) toggleBloqueado(x, y);
  }

  function handleMouseUp() {
    setIsMouseDown(false);
  }

  if (loading)
    return (
      <main className="mx-auto max-w-7xl space-y-5 p-4 sm:p-6" aria-busy="true" aria-label="Cargando distribución del piso">
        <div className="h-8 w-72 animate-pulse rounded bg-slate-200 motion-reduce:animate-none dark:bg-zinc-700" />
        <SkeletonCard className="h-24" />
        <div className="min-h-[30rem] rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-700 dark:bg-zinc-900"><PlanoSkeleton columnas={7} filas={5} geometria="editor-piso" huecos={[3, 8, 25]} /></div>
      </main>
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
          <div className="flex flex-wrap gap-2">
            <Link
              href="/admin/pisos"
              onClick={(event) => {
                if (!esClicNormal(event)) return;
                event.preventDefault();
                navigateSafe("/admin/pisos");
              }}
              className="btn-secondary inline-flex items-center gap-2 text-sm px-4 py-2 rounded-lg transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)]"
            >
              <ArrowLeft className="w-4 h-4" />
              Volver
            </Link>
            <Link
              href="/admin/laboratorios"
              onClick={(event) => {
                if (!esClicNormal(event)) return;
                event.preventDefault();
                navigateSafe("/admin/laboratorios");
              }}
              className="inline-flex items-center gap-2 text-sm px-4 py-2 border border-gray-300 rounded-lg hover:bg-gray-50 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)]"
            >
              <ArrowLeft className="w-4 h-4 rotate-180" />
              Laboratorios
            </Link>
          </div>
        </div>
        {tieneLabs && (
          <div className="mb-6 bg-amber-50 border border-amber-200 text-amber-900 rounded-xl p-4 shadow-sm">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-amber-600 mt-0.5" />
              <div>
                <p className="text-sm font-semibold">Edición bloqueada</p>
                <p className="text-sm mt-1">
                  Este piso tiene laboratorios asignados. Para evitar inconsistencias, primero elimina o mueve esos laboratorios antes de modificar el layout.
                </p>
              </div>
            </div>
          </div>
        )}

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
          <div
            className={`flex flex-col gap-3 items-center min-w-max mx-auto ${tieneLabs ? "opacity-60 pointer-events-none select-none" : ""
              }`}
          >
            {grid.map((fila, y) => (
              <div key={y} className="flex gap-2 sm:gap-3">
                {fila.map((celda, x) => (
                  <div
                    key={celda.id}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      handleMouseDown(x, y);
                    }}
                    onMouseEnter={() => handleMouseEnter(x, y)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      toggleBloqueado(x, y);
                    }}
                    onClick={() => {
                      if (nameBrushMode && celda.bloqueado) {
                        setModalCelda({ x, y, label: celda.label || "" });
                        return;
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
            disabled={saving || !unsaved || tieneLabs}
            className="inline-flex items-center gap-2 bg-[var(--theme-button-primary-bg)] hover:bg-[var(--theme-button-primary-hover-bg)] text-[var(--theme-button-primary-text)] px-6 py-3 rounded-lg shadow-md disabled:opacity-50 disabled:cursor-not-allowed transition font-medium"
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
                className="w-full border border-gray-300 rounded-lg px-3 py-2 mb-4 text-sm outline-none focus:ring-2 focus:ring-[var(--brand-primary)] focus:border-[var(--brand-primary)]"
              />

              <div className="flex justify-end gap-2">
                <button
                  onClick={() => setModalCelda(null)}
                  className="btn-secondary px-4 py-2 text-sm rounded-lg transition"
                >
                  Cancelar
                </button>
                <button
                  onClick={() => {
                    handleLabelChange(modalCelda.x, modalCelda.y, modalCelda.label);
                    setModalCelda(null);
                  }}
                  className="px-4 py-2 text-sm bg-[var(--theme-button-primary-bg)] hover:bg-[var(--theme-button-primary-hover-bg)] text-[var(--theme-button-primary-text)] rounded-lg transition"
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
          <Grid3x3 className="w-5 h-5 text-[var(--brand-primary)]" />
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
                disabled={tieneLabs}
                className="border border-gray-300 rounded-lg w-full px-3 py-2 focus:ring-2 focus:ring-[var(--brand-primary)] focus:border-[var(--brand-primary)] disabled:opacity-50 disabled:cursor-not-allowed"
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
                disabled={tieneLabs}
                className="border border-gray-300 rounded-lg w-full px-3 py-2 focus:ring-2 focus:ring-[var(--brand-primary)] focus:border-[var(--brand-primary)] disabled:opacity-50 disabled:cursor-not-allowed"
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
              disabled={generating || tieneLabs}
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
                  disabled={generating || tieneLabs}
                  className="py-2 rounded-lg bg-gray-100 hover:bg-red-50 hover:text-[var(--brand-accent)] text-sm font-medium disabled:opacity-50 disabled:cursor-not-allowed transition border border-transparent hover:border-red-200"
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
                  onChange={() =>
                    setPaintMode((prev) => {
                      const next = !prev;
                      if (next) {
                        setNameBrushMode(false);
                        setIsMouseDown(false);
                      }
                      return next;
                    })
                  }
                  disabled={tieneLabs}
                  className="sr-only peer"
                />
                <div className="w-11 h-6 bg-gray-300 rounded-full peer peer-checked:bg-[var(--brand-primary)] after:content-[''] after:absolute after:top-[3px] after:left-[3px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:after:translate-x-full shadow-inner peer-disabled:opacity-50"></div>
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

          {/* Pincel de nombres */}
          <div className="pt-4 border-t space-y-3">
            <div className="flex items-center justify-between p-3 bg-gray-50 rounded-lg">
              <div className="flex items-center gap-2">
                <Paintbrush className="w-4 h-4 text-gray-700" />
                <span className="text-sm font-medium text-gray-700">Pincel de nombres</span>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                <input
                  type="checkbox"
                  checked={nameBrushMode}
                  onChange={() =>
                    setNameBrushMode((prev) => {
                      const next = !prev;
                      if (next) {
                        setPaintMode(false);
                        setIsMouseDown(false);
                      }
                      return next;
                    })
                  }
                  disabled={tieneLabs}
                  className="sr-only peer"
                />
                <div className="w-11 h-6 bg-gray-300 rounded-full peer peer-checked:bg-[var(--brand-primary)] after:content-[''] after:absolute after:top-[3px] after:left-[3px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:after:translate-x-full shadow-inner peer-disabled:opacity-50"></div>
              </label>
            </div>
            <p className="text-xs text-gray-600 leading-relaxed">
              Activa este pincel y haz clic sobre una celda bloqueada para abrir el modal de nombre. Solo se puede nombrar cuando el pincel est&aacute; activo.
            </p>
          </div>

          {/* Quitar bloqueos */}
          <button
            onClick={() => {
              openConfirm({
                title: "Quitar bloqueos",
                message: "Se quitarán todas las zonas bloqueadas del layout. ¿Deseas continuar?",
                confirmText: "Quitar bloqueos",
                cancelText: "Cancelar",
                onConfirm: () => {
                  setGrid((prev) =>
                    prev.map((fila) =>
                      fila.map((c) =>
                        c.bloqueado ? { ...c, bloqueado: false, label: "" } : c
                      )
                    )
                  );
                  setUnsaved(true);
                },
              });
            }}
            disabled={tieneLabs}
            className="w-full inline-flex items-center justify-center gap-2 bg-red-50 hover:bg-red-100 text-red-700 py-2.5 rounded-lg transition font-medium border border-red-200 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Trash2 className="w-4 h-4" />
            Quitar todos los bloqueos
          </button>
        </div>
      </aside>

      {/* Modal de confirmación */}
      {confirmModal.open && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl shadow-xl p-6 w-full max-w-md">
            <h3 className="text-lg font-semibold text-gray-900 mb-2">{confirmModal.title}</h3>
            <p className="text-sm text-gray-700 mb-5">{confirmModal.message}</p>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setConfirmModal((prev) => ({ ...prev, open: false }))}
                className="px-4 py-2 text-sm border border-gray-300 hover:bg-gray-50 rounded-lg transition"
              >
                {confirmModal.cancelText ?? "Cancelar"}
              </button>
              <button
                onClick={handleConfirmAccept}
                className="px-4 py-2 text-sm bg-[var(--theme-button-primary-bg)] hover:bg-[var(--theme-button-primary-hover-bg)] text-[var(--theme-button-primary-text)] rounded-lg transition"
              >
                {confirmModal.confirmText ?? "Confirmar"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
