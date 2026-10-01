"use client";
import { apiFetch } from "@/lib/api/client";

import { useEffect, useState, useRef } from "react";
import { useParams, useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  ArrowLeft,
  Save,
  RefreshCw,
  Projector,
  AlertTriangle,
  Lightbulb,
  Trash2,
  LayoutGrid,
  Monitor,
  X
} from "lucide-react";
import { AulaBlueprintOverlay } from "../../components/AulaBlueprintOverlay";

// Tipos de slots permitidos para Aulas
type SlotType = "PROYECTOR" | "VACIO";

interface Slot {
  id: string;
  x: number;
  y: number;
  type: SlotType;
  label?: string;
}

interface LayoutConfig {
  rows: number;
  cols: number;
  proyectores: { x: number; y: number; label?: string }[];
}

interface Aula {
  id: number;
  nombre: string;
  numero?: string;
  layoutJson?: Slot[][];
}

export default function LayoutAulaPage() {
  const params = useParams();
  const router = useRouter();
  const aulaId = Number(params.id);

  const [aula, setAula] = useState<Aula | null>(null);
  const [grid, setGrid] = useState<Slot[][]>([]);
  const [config, setConfig] = useState<LayoutConfig>({
    rows: 1,
    cols: 1,
    proyectores: [],
  });
  const [loading, setLoading] = useState(true);
  const [unsaved, setUnsaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [currentTool, setCurrentTool] = useState<SlotType | null>(null);

  const initialJson = useRef<string>("");

  useEffect(() => {
    async function fetchData() {
      try {
        const aulaRes = await apiFetch(`/api/aulas/${aulaId}`, { cache: "no-store" });
        const aulaData = await aulaRes.json();
        setAula(aulaData);

        if (aulaData.layoutJson && Array.isArray(aulaData.layoutJson) && aulaData.layoutJson.length > 0) {
          setGrid(aulaData.layoutJson);
          initialJson.current = JSON.stringify(aulaData.layoutJson);

          const rows = aulaData.layoutJson.length;
          const cols = aulaData.layoutJson[0]?.length || 0;
          const proyectores: { x: number; y: number; label?: string }[] = [];

          aulaData.layoutJson.forEach((row: Slot[], y: number) => {
            row.forEach((slot: Slot, x: number) => {
              if (slot.type === "PROYECTOR") proyectores.push({ x, y, label: slot.label });
            });
          });

          setConfig({ rows, cols, proyectores });
        } else {
          generarNuevoLayout({ rows: 1, cols: 1, proyectores: [] });
        }
      } catch (error) {
        console.error("Error al cargar datos:", error);
        toast.error("Error al cargar el aula");
      } finally {
        setLoading(false);
      }
    }
    fetchData();
  }, [aulaId]);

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

  function generarNuevoLayout(cfg: LayoutConfig) {
    const newGrid: Slot[][] = [];
    for (let y = 0; y < cfg.rows; y++) {
      const row: Slot[] = [];
      for (let x = 0; x < cfg.cols; x++) {
        const proyector = cfg.proyectores.find((p) => p.x === x && p.y === y);
        row.push({
          id: `${x}-${y}`,
          x,
          y,
          type: proyector ? "PROYECTOR" : "VACIO",
          label: proyector ? proyector.label : undefined,
        });
      }
      newGrid.push(row);
    }
    setGrid(newGrid);
    setUnsaved(true);
  }

  function handleCellClick(x: number, y: number) {
    if (!currentTool) return;

    setGrid((prev) => {
      const newGrid = prev.map((row) => row.map((s) => ({ ...s })));
      const currentType = newGrid[y][x].type;

      if (currentTool === "PROYECTOR") {
        if (currentType === "PROYECTOR") {
          // Si ya es proyector, lo quita
          newGrid[y][x].type = "VACIO";
          newGrid[y][x].label = undefined;
        } else {
          // Limpiar cualquier otro proyector
          newGrid.forEach(r => r.forEach(s => {
            if (s.type === "PROYECTOR") {
              s.type = "VACIO";
              s.label = undefined;
            }
          }));
          // Establecer el nuevo proyector
          newGrid[y][x].type = "PROYECTOR";
          newGrid[y][x].label = "Proyector";
        }
      } else if (currentTool === "VACIO") {
        newGrid[y][x].type = "VACIO";
        newGrid[y][x].label = undefined;
      }
      
      return newGrid;
    });
    setUnsaved(true);
  }

  async function handleSave() {
    setSaving(true);
    try {
      const cleanGrid = grid.map((row) =>
        row.map((slot) => ({
          ...slot,
          equipoId: undefined,
          equipo: undefined,
        }))
      );

      const res = await apiFetch(`/api/aulas/${aulaId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ layoutJson: cleanGrid }),
      });

      if (!res.ok) {
        throw new Error("Error al guardar");
      }

      setGrid(cleanGrid);
      initialJson.current = JSON.stringify(cleanGrid);
      setUnsaved(false);
      toast.success("Layout guardado correctamente.");
    } catch (error) {
      console.error("Error al guardar:", error);
      toast.error("No se pudo guardar el layout");
    } finally {
      setSaving(false);
    }
  }

  function limpiarLayout() {
    if (!confirm("¿Deseas limpiar el layout? Se perderán todos los cambios.")) return;
    generarNuevoLayout({ rows: 1, cols: 1, proyectores: [] });
    setConfig({ rows: 1, cols: 1, proyectores: [] });
    toast.success("Layout limpiado");
  }

  function getSlotColor(type: SlotType) {
    switch (type) {
      case "PROYECTOR":
        return "bg-purple-100 border-purple-400 dark:bg-purple-500/20 dark:border-purple-400/60";
      case "VACIO":
        return "bg-gray-50 border-gray-200 border-dashed dark:bg-zinc-800/60 dark:border-zinc-600";
      default:
        return "bg-white border-gray-300 dark:bg-zinc-800 dark:border-zinc-600";
    }
  }

  function getSlotIcon(type: SlotType) {
    switch (type) {
      case "PROYECTOR":
        return <Projector className="w-5 h-5 sm:w-6 sm:h-6 text-purple-600" />;
      case "VACIO":
        return <div className="w-5 h-5 sm:w-6 sm:h-6" />; // Placeholder for size
      default:
        return null;
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="flex flex-col items-center gap-3">
          <RefreshCw className="w-8 h-8 animate-spin text-[var(--brand-primary)]" />
          <p className="text-gray-600">Cargando layout...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col min-h-screen bg-gray-50 dark:bg-zinc-950">

      <main className="flex-1 p-4 sm:p-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-6">
          <div>
            <h1 className="text-2xl font-semibold text-gray-800">
              Configurar Layout: {aula?.nombre}
            </h1>
            <p className="text-sm text-gray-500 mt-1">
              Define la posición del proyector en el aula.
            </p>
          </div>
          <div className="flex gap-2">
            <button
              onClick={() => {
                if (unsaved) {
                  if (confirm("Tienes cambios sin guardar. ¿Deseas continuar sin guardar?")) {
                    router.push(`/admin/aulas/${aulaId}/equipos`);
                  }
                } else {
                  router.push(`/admin/aulas/${aulaId}/equipos`);
                }
              }}
              className="inline-flex items-center gap-2 text-sm px-4 py-2 bg-green-600 hover:bg-green-700 text-white rounded-lg transition font-medium"
            >
              <Monitor className="w-4 h-4" />
              Asignar Equipos
            </button>
            <button
              onClick={() => router.push(`/admin/aulas`)}
              className="inline-flex items-center gap-2 text-sm px-4 py-2 border border-gray-300 dark:border-zinc-700 rounded-lg hover:bg-gray-50 dark:hover:bg-zinc-800 transition"
            >
              <ArrowLeft className="w-4 h-4" />
              Volver
            </button>
          </div>
        </div>

        {/* Alerta */}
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

        {/* Contenido principal */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Grid Layout - CENTRO */}
          <div className="lg:col-span-2 bg-white dark:bg-zinc-900 rounded-xl shadow-sm border border-gray-200 dark:border-zinc-700 p-4 sm:p-6">
            <h2 className="text-lg font-semibold text-gray-800 mb-4">Vista del Aula</h2>

            <div className="relative w-full max-w-2xl mx-auto aspect-[4/3] rounded-lg overflow-hidden border-2 border-gray-200 dark:border-zinc-700 bg-slate-100/80 dark:bg-zinc-900/80 shadow-sm backdrop-blur-[1px]">
              <AulaBlueprintOverlay />
              <div className="absolute inset-0 z-10 flex justify-center items-center">
                {grid.map((row, y) => (
                  <div key={y} className="flex">
                    {row.map((slot, x) => (
                      <div
                        key={slot.id}
                        onClick={() => handleCellClick(x, y)}
                        className={`
                          relative w-16 h-16 sm:w-20 sm:h-20
                          rounded-lg flex flex-col items-center justify-center transition-all shadow-lg
                          ${getSlotColor(slot.type)}
                          border-2
                          ${currentTool ? "cursor-pointer hover:shadow-xl hover:scale-110" : "cursor-default"}
                        `}
                      >
                        {getSlotIcon(slot.type)}
                        {slot.label && (
                          <span className="text-[10px] mt-1 text-gray-700 font-medium">{slot.label}</span>
                        )}
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Panel de Herramientas - DERECHA */}
          <div className="lg:col-span-1 space-y-4">
            <div className="bg-white dark:bg-zinc-900 rounded-xl shadow-sm border border-gray-200 dark:border-zinc-700 p-4">
              <h3 className="font-semibold text-sm mb-3 flex items-center gap-2">
                <LayoutGrid className="w-4 h-4 text-red-600" />
                Herramientas
              </h3>
              <div className="space-y-2">
                <button
                  onClick={() => setCurrentTool(currentTool === "PROYECTOR" ? null : "PROYECTOR")}
                  className={`w-full px-3 py-2 rounded-lg border-2 transition flex items-center gap-2 ${
                    currentTool === "PROYECTOR"
                      ? "border-purple-500 bg-purple-50 text-purple-700 dark:bg-purple-500/20 dark:text-purple-200"
                      : "border-gray-300 dark:border-zinc-700 hover:border-purple-300 dark:hover:border-purple-300 dark:hover:bg-zinc-800"
                  }`}
                >
                  <Projector className="w-4 h-4" />
                  <span className="text-sm">Proyector</span>
                </button>
                <button
                  onClick={() => setCurrentTool(currentTool === "VACIO" ? null : "VACIO")}
                  className={`w-full px-3 py-2 rounded-lg border-2 transition flex items-center gap-2 ${
                    currentTool === "VACIO"
                      ? "border-red-500 bg-red-50 text-red-700"
                      : "border-gray-300 hover:border-red-300"
                  }`}
                >
                  <Trash2 className="w-4 h-4" />
                  <span className="text-sm">Borrar/Vaciar</span>
                </button>
              </div>
              <div className="mt-3 p-2 bg-blue-50 border border-blue-200 rounded-lg">
                <p className="text-xs text-blue-700">
                  {currentTool
                    ? "Haz clic en la casilla para aplicar la herramienta."
                    : "Selecciona una herramienta para empezar."}
                </p>
              </div>
            </div>

            <div className="bg-blue-50 border border-blue-200 rounded-lg p-3">
              <div className="flex items-start gap-2">
                <Lightbulb className="w-4 h-4 text-blue-600 flex-shrink-0 mt-0.5" />
                <div className="text-xs text-blue-700 space-y-1">
                  <p className="font-medium">Instrucciones:</p>
                  <ul className="list-disc list-inside space-y-1">
                    <li>Selecciona la herramienta "Proyector".</li>
                    <li>Haz clic en la casilla para marcar la ubicación del proyector.</li>
                    <li>Solo puede haber un proyector por aula.</li>
                  </ul>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Botones de acción */}
        <div className="flex justify-center gap-3 mt-6">
          <button
            onClick={limpiarLayout}
            className="inline-flex items-center gap-2 bg-gray-100 hover:bg-gray-200 text-gray-700 px-6 py-3 rounded-lg shadow-md transition font-medium"
          >
            <Trash2 className="w-5 h-5" />
            Limpiar
          </button>
          <button
            onClick={handleSave}
            disabled={saving || !unsaved}
            className="inline-flex items-center gap-2 bg-[var(--brand-primary)] hover:bg-[var(--brand-accent)] text-white px-6 py-3 rounded-lg shadow-md disabled:opacity-50 disabled:cursor-not-allowed transition font-medium"
          >
            <Save className={`w-5 h-5 ${saving ? "animate-pulse" : ""}`} />
            {saving ? "Guardando..." : "Guardar Layout"}
          </button>
        </div>
      </main>
    </div>
  );
}


