"use client";
import { RestClientError, apiFetch, apiJson } from "@/lib/api/client";
import {
  calcularImpactoLayout,
  extraerEquiposDeLayout,
  parseEquiposDesasignadosDeDetalle,
  type EquipoResumenLayout,
  type SlotLayout,
  type SlotType,
} from "@/lib/layout-equipment-impact";

import { useEffect, useState, useRef } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { toast } from "sonner";
import { SkeletonCard } from "@/components/ui/Skeleton";
import PlanoSkeleton from "@/components/laboratorios/PlanoSkeleton";
import {
  ArrowLeft,
  Save,
  User,
  Users,
  Projector,
  AlertTriangle,
  Lightbulb,
  Grid3x3,
  Trash2,
  Plus,
  Minus,
  LayoutGrid,
  Monitor,
  Rows,
  Columns,
  X
} from "lucide-react";

type Slot = SlotLayout;

interface LayoutConfig {
  rows: number;
  cols: number;
  pasillos: { x: number; y: number }[];
  proyectores: { x: number; y: number; label?: string }[];
  docentes: { x: number; y: number; label?: string }[];
}

interface Laboratorio {
  id: number;
  nombre: string;
  numero?: string;
  layoutJson?: Slot[][];
}

const PRESETS = [
  {
    name: "Estándar Inacap (4x8)",
    config: {
      rows: 5,
      cols: 9,
      pasillos: [
        // Fila 0: Pasillo completo
        { x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }, { x: 3, y: 0 }, { x: 4, y: 0 },
        { x: 5, y: 0 }, { x: 6, y: 0 }, { x: 7, y: 0 }, { x: 8, y: 0 },
        // Columna 4: Pasillo vertical
        { x: 4, y: 1 }, { x: 4, y: 3 }, { x: 4, y: 4 }
      ],
      proyectores: [{ x: 4, y: 2, label: "Proyector" }],
      docentes: [{ x: 0, y: 0, label: "PC Docente" }],
    },
  },
  {
    name: "Estándar Inacap Espejo (4x8)",
    config: {
      rows: 5,
      cols: 9,
      pasillos: [
        // Fila 0: Pasillo completo
        { x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }, { x: 3, y: 0 }, { x: 4, y: 0 },
        { x: 5, y: 0 }, { x: 6, y: 0 }, { x: 7, y: 0 }, { x: 8, y: 0 },
        // Columna 4: Pasillo vertical
        { x: 4, y: 1 }, { x: 4, y: 3 }, { x: 4, y: 4 }
      ],
      proyectores: [{ x: 4, y: 2, label: "Proyector" }],
      docentes: [{ x: 8, y: 0, label: "PC Docente" }],
    },
  },
  {
    name: "Estándar Inacap Pequeño (3+2)",
    config: {
      rows: 5,
      cols: 6,
      pasillos: [
        // Fila 0: Pasillo completo
        { x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }, { x: 3, y: 0 }, { x: 4, y: 0 }, { x: 5, y: 0 },
        // Columna 3: Pasillo vertical
        { x: 3, y: 1 }, { x: 3, y: 3 }, { x: 3, y: 4 }
      ],
      proyectores: [{ x: 3, y: 2, label: "Proyector" }],
      docentes: [{ x: 0, y: 0, label: "PC Docente" }],
    },
  },
  {
    name: "Estándar Inacap Pequeño Espejo (2+3)",
    config: {
      rows: 5,
      cols: 6,
      pasillos: [
        // Fila 0: Pasillo completo
        { x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }, { x: 3, y: 0 }, { x: 4, y: 0 }, { x: 5, y: 0 },
        // Columna 2: Pasillo vertical
        { x: 2, y: 1 }, { x: 2, y: 3 }, { x: 2, y: 4 }
      ],
      proyectores: [{ x: 2, y: 2, label: "Proyector" }],
      docentes: [{ x: 5, y: 0, label: "PC Docente" }],
    },
  },
];

export default function LayoutLaboratorioPage() {
  const params = useParams();
  const labId = Number(params.id);

  const [laboratorio, setLaboratorio] = useState<Laboratorio | null>(null);
  const [grid, setGrid] = useState<Slot[][]>([]);
  const [config, setConfig] = useState<LayoutConfig>({
    rows: 5,
    cols: 9,
    pasillos: [
      { x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }, { x: 3, y: 0 }, { x: 4, y: 0 },
      { x: 5, y: 0 }, { x: 6, y: 0 }, { x: 7, y: 0 }, { x: 8, y: 0 },
      { x: 4, y: 1 }, { x: 4, y: 3 }, { x: 4, y: 4 }
    ],
    proyectores: [{ x: 4, y: 2, label: "Proyector" }],
    docentes: [{ x: 0, y: 0, label: "PC Docente" }],
  });
  const [loading, setLoading] = useState(true);
  const [unsaved, setUnsaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [currentTool, setCurrentTool] = useState<SlotType | null>(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [pendingSave, setPendingSave] = useState<{ equiposDesasignados: EquipoResumenLayout[]; gridParaGuardar: Slot[][] } | null>(null);

  const initialJson = useRef<string>("");
  const equiposAsignadosRef = useRef<Map<number, EquipoResumenLayout>>(new Map());

  useEffect(() => {
    async function fetchData() {
      try {
        const labRes = await apiFetch(`/api/laboratorios/${labId}`, { cache: "no-store" });
        const labData = await labRes.json();
        setLaboratorio(labData);

        if (labData.layoutJson && Array.isArray(labData.layoutJson) && labData.layoutJson.length > 0) {
          setGrid(labData.layoutJson);
          initialJson.current = JSON.stringify(labData.layoutJson);
          equiposAsignadosRef.current = extraerEquiposDeLayout(labData.layoutJson);

          const rows = labData.layoutJson.length;
          const cols = labData.layoutJson[0]?.length || 0;
          const pasillos: { x: number; y: number }[] = [];
          const proyectores: { x: number; y: number; label?: string }[] = [];
          const docentes: { x: number; y: number; label?: string }[] = [];

          labData.layoutJson.forEach((row: Slot[], y: number) => {
            row.forEach((slot: Slot, x: number) => {
              if (slot.type === "PASILLO") pasillos.push({ x, y });
              if (slot.type === "PROYECTOR") proyectores.push({ x, y, label: slot.label });
              if (slot.type === "DOCENTE") docentes.push({ x, y, label: slot.label });
            });
          });

          setConfig({ rows, cols, pasillos, proyectores, docentes });
        } else {
          generarNuevoLayout(config);
        }
      } catch (error) {
        console.error("Error al cargar datos:", error);
        toast.error("Error al cargar el laboratorio");
      } finally {
        setLoading(false);
      }
    }
    fetchData();
  }, [labId]);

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
        let type: SlotType = "ESTUDIANTE";
        let label: string | undefined;

        const isPasillo = cfg.pasillos.some((p) => p.x === x && p.y === y);
        if (isPasillo) {
          type = "PASILLO";
        }

        const proyector = cfg.proyectores.find((p) => p.x === x && p.y === y);
        if (proyector) {
          type = "PROYECTOR";
          label = proyector.label;
        }

        const docente = cfg.docentes.find((d) => d.x === x && d.y === y);
        if (docente) {
          type = "DOCENTE";
          label = docente.label;
        }

        row.push({
          id: `${x}-${y}`,
          x,
          y,
          type,
          label,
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

      if (currentTool === "BLOQUEADO") {
        newGrid[y][x].type = newGrid[y][x].type === "BLOQUEADO" ? "ESTUDIANTE" : "BLOQUEADO";
        newGrid[y][x].label = undefined;
      } else if (currentTool === "VACIO") {
        // Herramienta de borrado
        newGrid[y][x].type = "VACIO";
        newGrid[y][x].label = undefined;
      } else {
        // Cambiar tipo
        newGrid[y][x].type = currentTool;

        // Asignar labels automáticos
        if (currentTool === "PROYECTOR") {
          newGrid[y][x].label = "Proyector";
          const exists = config.proyectores.some((p) => p.x === x && p.y === y);
          if (!exists) {
            setConfig({ ...config, proyectores: [...config.proyectores, { x, y, label: "Proyector" }] });
          }
        } else if (currentTool === "DOCENTE") {
          newGrid[y][x].label = "PC Docente";
          const exists = config.docentes.some((d) => d.x === x && d.y === y);
          if (!exists) {
            setConfig({ ...config, docentes: [...config.docentes, { x, y, label: "PC Docente" }] });
          }
        } else if (currentTool === "PASILLO") {
          newGrid[y][x].label = undefined;
          const exists = config.pasillos.some((p) => p.x === x && p.y === y);
          if (!exists) {
            setConfig({ ...config, pasillos: [...config.pasillos, { x, y }] });
          }
        } else {
          // Otros tipos no tienen label
          newGrid[y][x].label = undefined;
        }
      }

      return newGrid;
    });
    setUnsaved(true);
  }

  function handleMouseEnter(x: number, y: number) {
    if (isDrawing && currentTool) {
      handleCellClick(x, y);
    }
  }

  function agregarFila() {
    if (config.rows >= 8) {
      toast.error("Máximo 8 filas");
      return;
    }
    const newConfig = { ...config, rows: config.rows + 1 };
    setConfig(newConfig);
    generarNuevoLayout(newConfig);
  }

  function quitarFila() {
    if (config.rows <= 2) {
      toast.error("Mínimo 2 filas");
      return;
    }
    const newConfig = { ...config, rows: config.rows - 1 };
    setConfig(newConfig);
    generarNuevoLayout(newConfig);
  }

  function agregarColumna() {
    if (config.cols >= 12) {
      toast.error("Máximo 12 columnas");
      return;
    }
    const newConfig = { ...config, cols: config.cols + 1 };
    setConfig(newConfig);
    generarNuevoLayout(newConfig);
  }

  function quitarColumna() {
    if (config.cols <= 4) {
      toast.error("Mínimo 4 columnas");
      return;
    }
    const newConfig = { ...config, cols: config.cols - 1 };
    setConfig(newConfig);
    generarNuevoLayout(newConfig);
  }

  function handleSave() {
    const impacto = calcularImpactoLayout(grid, equiposAsignadosRef.current);
    if (impacto.equiposDesasignados.length > 0) {
      setPendingSave(impacto);
      return;
    }
    ejecutarGuardado(impacto);
  }

  // Un solo comando de layout: el servidor (`applyAuthoritativeEquipmentLayout`)
  // reconcilia FK, estado operativo, historial y auditoria atomicamente contra
  // el grid propuesto. `confirmUnassign` manda los equipoId que esta vista
  // previa local encontro; si la membresia REAL en la base desasigna a
  // alguien que no esta en esa lista (un equipo asignado por fuera del
  // editor, o un guardado ajeno que ya se commiteo mientras esta pagina
  // seguia abierta con datos viejos), el servidor rechaza el guardado entero
  // con 409 LAYOUT_IMPACT_MISMATCH en vez de desasignarlo en silencio, y el
  // catch de abajo reabre el modal con la lista real que vino en el error.
  async function ejecutarGuardado(impacto: { equiposDesasignados: EquipoResumenLayout[]; gridParaGuardar: Slot[][] }) {
    setSaving(true);
    try {
      await apiJson(`/api/laboratorios/${labId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          layoutJson: impacto.gridParaGuardar,
          confirmUnassign: impacto.equiposDesasignados.map((equipo) => equipo.id),
        }),
      });

      setGrid(impacto.gridParaGuardar);
      initialJson.current = JSON.stringify(impacto.gridParaGuardar);
      for (const equipo of impacto.equiposDesasignados) {
        equiposAsignadosRef.current.delete(equipo.id);
      }
      setUnsaved(false);
      setPendingSave(null);
      toast.success(
        impacto.equiposDesasignados.length > 0
          ? `Layout guardado. Equipos desasignados: ${impacto.equiposDesasignados.length}.`
          : "Layout guardado correctamente."
      );
    } catch (error) {
      if (error instanceof RestClientError && error.code === "LAYOUT_IMPACT_MISMATCH") {
        setPendingSave({ equiposDesasignados: parseEquiposDesasignadosDeDetalle(error.details), gridParaGuardar: impacto.gridParaGuardar });
        toast.error("El laboratorio cambió desde que abriste el editor. Revisa la lista actualizada y confirma de nuevo.");
        return;
      }
      console.error("Error al guardar:", error);
      toast.error("No se pudo guardar el layout");
    } finally {
      setSaving(false);
    }
  }

  function limpiarLayout() {
    if (!confirm("¿Deseas limpiar todo el layout? Se perderán todos los cambios.")) return;
    generarNuevoLayout({
      rows: 5,
      cols: 9,
      pasillos: [],
      proyectores: [],
      docentes: [],
    });
    setConfig({
      rows: 5,
      cols: 9,
      pasillos: [],
      proyectores: [],
      docentes: [],
    });
    toast.success("Layout limpiado");
  }

  function aplicarPreset(preset: typeof PRESETS[0]) {
    setConfig(preset.config);
    generarNuevoLayout(preset.config);
    toast.success(`Preset "${preset.name}" aplicado`);
  }

  function getSlotColor(type: SlotType) {
    switch (type) {
      case "PASILLO":
        return "bg-gray-100 dark:bg-zinc-800/60";
      case "PROYECTOR":
        return "bg-purple-100 border-purple-400 dark:bg-purple-500/20 dark:border-purple-400/60";
      case "DOCENTE":
        return "bg-blue-100 border-blue-400 dark:bg-blue-500/20 dark:border-blue-400/60";
      case "BLOQUEADO":
        return "bg-gray-300 border-gray-400 dark:bg-zinc-700 dark:border-zinc-500";
      case "VACIO":
        return "bg-gray-50 border-gray-200 border-dashed dark:bg-zinc-800/60 dark:border-zinc-600";
      default:
        return "bg-white border-gray-300 dark:bg-zinc-800 dark:border-zinc-600";
    }
  }

  function getPasilloStyles(x: number, y: number) {
    // Detectar pasillos adyacentes (o proyector que también tiene pasillo)
    const hasLeftPasillo = x > 0 && (grid[y][x - 1]?.type === "PASILLO" || grid[y][x - 1]?.type === "PROYECTOR");
    const hasRightPasillo = x < grid[y].length - 1 && (grid[y][x + 1]?.type === "PASILLO" || grid[y][x + 1]?.type === "PROYECTOR");
    const hasTopPasillo = y > 0 && (grid[y - 1]?.[x]?.type === "PASILLO" || grid[y - 1]?.[x]?.type === "PROYECTOR");
    const hasBottomPasillo = y < grid.length - 1 && (grid[y + 1]?.[x]?.type === "PASILLO" || grid[y + 1]?.[x]?.type === "PROYECTOR");

    // Construir clases de border - sin bordes donde hay conexión
    const borderClasses = ["border-0"];

    // Solo agregar bordes donde NO hay conexión
    if (!hasTopPasillo) borderClasses.push("border-t-2 border-t-gray-300 dark:border-t-zinc-600");
    if (!hasBottomPasillo) borderClasses.push("border-b-2 border-b-gray-300 dark:border-b-zinc-600");
    if (!hasLeftPasillo) borderClasses.push("border-l-2 border-l-gray-300 dark:border-l-zinc-600");
    if (!hasRightPasillo) borderClasses.push("border-r-2 border-r-gray-300 dark:border-r-zinc-600");

    // Construir clases de border-radius
    const corners = [];
    if (!hasTopPasillo && !hasLeftPasillo) corners.push("rounded-tl-lg");
    if (!hasTopPasillo && !hasRightPasillo) corners.push("rounded-tr-lg");
    if (!hasBottomPasillo && !hasLeftPasillo) corners.push("rounded-bl-lg");
    if (!hasBottomPasillo && !hasRightPasillo) corners.push("rounded-br-lg");

    return {
      borders: [...borderClasses, ...corners].join(" "),
      hasLeftPasillo,
      hasRightPasillo,
      hasTopPasillo,
      hasBottomPasillo,
    };
  }

  function getSlotBorderRadius(slot: Slot, x: number, y: number) {
    // Si no es pasillo, usar border radius normal
    if (slot.type !== "PASILLO") return "rounded-lg";

    // Para pasillos, la función getPasilloStyles maneja todo
    return "";
  }

  function getSlotIcon(type: SlotType) {
    switch (type) {
      case "PROYECTOR":
        return <Projector className="w-4 h-4 text-purple-600" />;
      case "DOCENTE":
        return <User className="w-4 h-4 text-blue-600" />;
      case "ESTUDIANTE":
        return <Users className="w-4 h-4 text-green-600" />;
      case "BLOQUEADO":
        return <X className="w-4 h-4 text-gray-600" />;
      case "VACIO":
        return null;
      case "PASILLO":
        return null;
      default:
        return null;
    }
  }

  if (loading) {
    return (
      <main className="mx-auto max-w-7xl space-y-5 p-4 sm:p-6" aria-busy="true" aria-label="Cargando distribución del laboratorio">
        <div className="h-8 w-72 animate-pulse rounded bg-slate-200 motion-reduce:animate-none dark:bg-zinc-700" />
        <SkeletonCard className="h-24" />
        <div className="min-h-[30rem] rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-700 dark:bg-zinc-900"><PlanoSkeleton columnas={8} filas={5} geometria="editor-laboratorio" huecos={[4, 11, 27]} /></div>
      </main>
    );
  }

  return (
    <div className="flex flex-col min-h-screen bg-gray-50 dark:bg-zinc-950">

      <main className="flex-1 p-4 sm:p-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-6">
          <div>
            <h1 className="text-2xl font-semibold text-gray-800">
              Configurar Layout: {laboratorio?.nombre}
            </h1>
            <p className="text-sm text-gray-500 mt-1">
              Diseña la distribución física del laboratorio
            </p>
          </div>
          <div className="flex gap-2">
            <Link
              href={`/admin/laboratorios/${labId}/equipos`}
              className="inline-flex items-center gap-2 text-sm px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)]"
            >
              <Monitor className="w-4 h-4" />
              Asignar Equipos
            </Link>
            <Link
              href="/admin/laboratorios/gestion"
              className="btn-secondary inline-flex items-center gap-2 text-sm px-4 py-2 rounded-lg transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)]"
            >
              <ArrowLeft className="w-4 h-4" />
              Volver
            </Link>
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
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
          {/* Plantillas - IZQUIERDA EN PC */}
          <div className="lg:col-span-1 space-y-4 order-1">
            <div className="bg-white dark:bg-zinc-900 rounded-xl shadow-sm border border-gray-200 dark:border-zinc-700 p-4">
              <h3 className="font-semibold text-sm mb-3">Plantillas Inacap</h3>
              <div className="space-y-2">
                {PRESETS.map((preset) => (
                  <button
                    key={preset.name}
                    onClick={() => aplicarPreset(preset)}
                    className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-zinc-700 rounded-lg hover:bg-gray-50 dark:hover:bg-zinc-800 transition text-left"
                  >
                    {preset.name}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Grid Layout - CENTRO */}
          <div className="lg:col-span-3 bg-white dark:bg-zinc-900 rounded-xl shadow-sm border border-gray-200 dark:border-zinc-700 p-4 sm:p-6 order-2">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-semibold text-gray-800">Vista del Laboratorio</h2>
              <div className="text-sm text-gray-500">
                {config.rows} × {config.cols} = {config.rows * config.cols} slots
              </div>
            </div>

            {/* Grid */}
            <div className="overflow-x-auto pb-4">
              <div className="inline-block min-w-full select-none" onMouseLeave={() => setIsDrawing(false)}>
                <div className="flex flex-col gap-1">
                  {grid.map((row, y) => (
                    <div key={y} className="flex gap-1 justify-center">
                      {row.map((slot, x) => {
                        const isPasillo = slot.type === "PASILLO";
                        const isProyector = slot.type === "PROYECTOR";

                        // Si es proyector, renderizar con diseño especial
                        if (isProyector) {
                          // Detectar pasillos adyacentes al proyector para extender el pasillo de fondo
                          const hasLeftPasillo = x > 0 && (grid[y][x - 1]?.type === "PASILLO" || grid[y][x - 1]?.type === "PROYECTOR");
                          const hasRightPasillo = x < grid[y].length - 1 && (grid[y][x + 1]?.type === "PASILLO" || grid[y][x + 1]?.type === "PROYECTOR");
                          const hasTopPasillo = y > 0 && (grid[y - 1]?.[x]?.type === "PASILLO" || grid[y - 1]?.[x]?.type === "PROYECTOR");
                          const hasBottomPasillo = y < grid.length - 1 && (grid[y + 1]?.[x]?.type === "PASILLO" || grid[y + 1]?.[x]?.type === "PROYECTOR");

                          // Construir bordes del pasillo de fondo
                          const pasilloFondoBorders = [];
                          if (!hasTopPasillo) pasilloFondoBorders.push("border-t-2 border-t-gray-300 dark:border-t-zinc-600");
                          if (!hasBottomPasillo) pasilloFondoBorders.push("border-b-2 border-b-gray-300 dark:border-b-zinc-600");
                          if (!hasLeftPasillo) pasilloFondoBorders.push("border-l-2 border-l-gray-300 dark:border-l-zinc-600");
                          if (!hasRightPasillo) pasilloFondoBorders.push("border-r-2 border-r-gray-300 dark:border-r-zinc-600");

                          // Padding para extender el pasillo y conectar
                          const pasilloFondoPadding = [];
                          if (hasLeftPasillo) pasilloFondoPadding.push("pl-[10px]");
                          if (hasRightPasillo) pasilloFondoPadding.push("pr-[10px]");
                          if (hasTopPasillo) pasilloFondoPadding.push("pt-[10px]");
                          if (hasBottomPasillo) pasilloFondoPadding.push("pb-[10px]");

                          return (
                            <div
                              key={slot.id}
                              onMouseDown={() => {
                                setIsDrawing(true);
                                handleCellClick(x, y);
                              }}
                              onMouseUp={() => setIsDrawing(false)}
                              onMouseEnter={() => handleMouseEnter(x, y)}
                              className="relative w-14 h-14 sm:w-16 sm:h-16 flex items-start justify-center"
                            >
                              {/* Pasillo de fondo con conexión a pasillos adyacentes */}
                              <div className={`absolute inset-0 bg-gray-100 dark:bg-zinc-800/60 border-0 ${pasilloFondoBorders.join(" ")} ${pasilloFondoPadding.join(" ")}`} />

                              {/* Proyector flotante más pequeño */}
                              <div
                                className={`
                                  relative mt-1 w-10 h-8 sm:w-12 sm:h-10 z-10
                                  flex flex-col items-center justify-center transition-all
                                  bg-purple-100 border-2 border-purple-400 dark:bg-purple-500/20 dark:border-purple-400/60 rounded-lg
                                  ${currentTool ? "cursor-crosshair" : "cursor-default"}
                                  hover:shadow-md hover:scale-105
                                `}
                              >
                                <Projector className="w-4 h-4 text-purple-600" />
                              </div>
                            </div>
                          );
                        }

                        // Si es pasillo, renderizar con puentes visuales
                        if (isPasillo) {
                          const pasilloInfo = getPasilloStyles(x, y);

                          return (
                            <div
                              key={slot.id}
                              onMouseDown={() => {
                                setIsDrawing(true);
                                handleCellClick(x, y);
                              }}
                              onMouseUp={() => setIsDrawing(false)}
                              onMouseEnter={() => handleMouseEnter(x, y)}
                              className={`
                                relative w-14 h-14 sm:w-16 sm:h-16
                                flex flex-col items-center justify-center transition-all
                                ${getSlotColor(slot.type)}
                                ${pasilloInfo.borders}
                                ${currentTool ? "cursor-crosshair" : "cursor-default"}
                              `}
                            >
                              {/* Puente hacia arriba si hay pasillo arriba */}
                              {pasilloInfo.hasTopPasillo && (
                                <div className={`absolute -top-1 h-1 bg-gray-100 dark:bg-zinc-800/60 z-10 border-0
                                  ${!pasilloInfo.hasLeftPasillo ? 'left-0 border-l-2 border-l-gray-300 dark:border-l-zinc-600' : '-left-1'}
                                  ${!pasilloInfo.hasRightPasillo ? 'right-0 border-r-2 border-r-gray-300 dark:border-r-zinc-600' : '-right-1'}`}
                                  style={{
                                    left: pasilloInfo.hasLeftPasillo ? '-0.25rem' : '0',
                                    right: pasilloInfo.hasRightPasillo ? '-0.25rem' : '0'
                                  }}
                                ></div>
                              )}
                              {/* Puente hacia abajo si hay pasillo abajo */}
                              {pasilloInfo.hasBottomPasillo && (
                                <div className={`absolute -bottom-1 h-1 bg-gray-100 dark:bg-zinc-800/60 z-10 border-0
                                  ${!pasilloInfo.hasLeftPasillo ? 'left-0 border-l-2 border-l-gray-300 dark:border-l-zinc-600' : '-left-1'}
                                  ${!pasilloInfo.hasRightPasillo ? 'right-0 border-r-2 border-r-gray-300 dark:border-r-zinc-600' : '-right-1'}`}
                                  style={{
                                    left: pasilloInfo.hasLeftPasillo ? '-0.25rem' : '0',
                                    right: pasilloInfo.hasRightPasillo ? '-0.25rem' : '0'
                                  }}
                                ></div>
                              )}
                              {/* Puente hacia izquierda si hay pasillo a la izquierda */}
                              {pasilloInfo.hasLeftPasillo && (
                                <div className={`absolute -left-1 w-1 bg-gray-100 dark:bg-zinc-800/60 z-10 border-0
                                  ${!pasilloInfo.hasTopPasillo ? 'top-0 border-t-2 border-t-gray-300 dark:border-t-zinc-600' : '-top-1'}
                                  ${!pasilloInfo.hasBottomPasillo ? 'bottom-0 border-b-2 border-b-gray-300 dark:border-b-zinc-600' : '-bottom-1'}`}
                                  style={{
                                    top: pasilloInfo.hasTopPasillo ? '-0.25rem' : '0',
                                    bottom: pasilloInfo.hasBottomPasillo ? '-0.25rem' : '0'
                                  }}
                                ></div>
                              )}
                              {/* Puente hacia derecha si hay pasillo a la derecha */}
                              {pasilloInfo.hasRightPasillo && (
                                <div className={`absolute -right-1 w-1 bg-gray-100 dark:bg-zinc-800/60 z-10 border-0
                                  ${!pasilloInfo.hasTopPasillo ? 'top-0 border-t-2 border-t-gray-300 dark:border-t-zinc-600' : '-top-1'}
                                  ${!pasilloInfo.hasBottomPasillo ? 'bottom-0 border-b-2 border-b-gray-300 dark:border-b-zinc-600' : '-bottom-1'}`}
                                  style={{
                                    top: pasilloInfo.hasTopPasillo ? '-0.25rem' : '0',
                                    bottom: pasilloInfo.hasBottomPasillo ? '-0.25rem' : '0'
                                  }}
                                ></div>
                              )}
                              <div className="flex flex-col items-center justify-center relative z-20">
                                {getSlotIcon(slot.type)}
                              </div>
                            </div>
                          );
                        }

                        // Para celdas normales, no necesitan márgenes (el gap del grid las separa)
                        return (
                        <div
                          key={slot.id}
                          onMouseDown={() => {
                            setIsDrawing(true);
                            handleCellClick(x, y);
                          }}
                          onMouseUp={() => setIsDrawing(false)}
                          onMouseEnter={() => handleMouseEnter(x, y)}
                          className={`
                            relative w-14 h-14 sm:w-16 sm:h-16
                            ${getSlotBorderRadius(slot, x, y)}
                            flex flex-col items-center justify-center transition-all
                            ${getSlotColor(slot.type)}
                            border-2
                            ${currentTool ? "cursor-crosshair" : "cursor-default"}
                            ${!isPasillo ? "hover:shadow-md hover:scale-105" : ""}
                          `}
                        >
                          <div className="flex flex-col items-center justify-center">
                            {getSlotIcon(slot.type)}
                          </div>
                        </div>
                        );
                      })}
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Leyenda */}
            <div className="mt-6 pt-4 border-t border-gray-200">
              <div className="flex flex-wrap gap-4 justify-center text-xs">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 bg-blue-100 border-2 border-blue-400 dark:bg-blue-500/20 dark:border-blue-400/60 rounded-lg flex items-center justify-center">
                    <User className="w-4 h-4 text-blue-600" />
                  </div>
                  <span className="text-gray-600">Docente</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 bg-purple-100 border-2 border-purple-400 dark:bg-purple-500/20 dark:border-purple-400/60 rounded-lg flex items-center justify-center">
                    <Projector className="w-4 h-4 text-purple-600" />
                  </div>
                  <span className="text-gray-600">Proyector</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 bg-white dark:bg-zinc-800 border-2 border-gray-300 dark:border-zinc-600 rounded-lg flex items-center justify-center">
                    <Users className="w-4 h-4 text-green-600" />
                  </div>
                  <span className="text-gray-600">Estudiante</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 bg-gray-100 border-2 border-gray-300 rounded-lg"></div>
                  <span className="text-gray-600">Pasillo</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 bg-gray-300 border-2 border-gray-400 rounded-lg flex items-center justify-center">
                    <X className="w-4 h-4 text-gray-600" />
                  </div>
                  <span className="text-gray-600">Bloqueado</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 bg-gray-50 border-2 border-gray-200 border-dashed dark:bg-zinc-800 dark:border-zinc-600 rounded-lg"></div>
                  <span className="text-gray-600">Vacío</span>
                </div>
              </div>
            </div>
          </div>

          {/* Panel de Herramientas - DERECHA */}
          <div className="lg:col-span-1 space-y-4 order-3">
            {/* Dimensiones */}
            <div className="bg-white dark:bg-zinc-900 rounded-xl shadow-sm border border-gray-200 dark:border-zinc-700 p-4">
              <h3 className="font-semibold text-sm mb-3 flex items-center gap-2">
                <LayoutGrid className="w-4 h-4 text-[var(--brand-primary)]" />
                Dimensiones
              </h3>

              <div className="space-y-3">
                <div>
                  <label className="text-xs text-gray-600 mb-2 flex items-center gap-1">
                    <Rows className="w-3 h-3" />
                    Filas: {config.rows}
                  </label>
                  <div className="flex gap-2">
                    <button
                      onClick={quitarFila}
                      className="flex-1 px-3 py-2 border border-gray-300 dark:border-zinc-700 rounded-lg hover:bg-gray-50 dark:hover:bg-zinc-800 transition flex items-center justify-center gap-1"
                    >
                      <Minus className="w-4 h-4" />
                    </button>
                    <button
                      onClick={agregarFila}
                      className="flex-1 px-3 py-2 border border-gray-300 dark:border-zinc-700 rounded-lg hover:bg-gray-50 dark:hover:bg-zinc-800 transition flex items-center justify-center gap-1"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div>
                  <label className="text-xs text-gray-600 mb-2 flex items-center gap-1">
                    <Columns className="w-3 h-3" />
                    Columnas: {config.cols}
                  </label>
                  <div className="flex gap-2">
                    <button
                      onClick={quitarColumna}
                      className="flex-1 px-3 py-2 border border-gray-300 dark:border-zinc-700 rounded-lg hover:bg-gray-50 dark:hover:bg-zinc-800 transition flex items-center justify-center gap-1"
                    >
                      <Minus className="w-4 h-4" />
                    </button>
                    <button
                      onClick={agregarColumna}
                      className="flex-1 px-3 py-2 border border-gray-300 dark:border-zinc-700 rounded-lg hover:bg-gray-50 dark:hover:bg-zinc-800 transition flex items-center justify-center gap-1"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Herramientas de dibujo */}
            <div className="bg-white dark:bg-zinc-900 rounded-xl shadow-sm border border-gray-200 dark:border-zinc-700 p-4">
              <h3 className="font-semibold text-sm mb-3 flex items-center gap-2">
                <Grid3x3 className="w-4 h-4 text-[var(--brand-primary)]" />
                Herramientas
              </h3>

              <div className="space-y-2">
                <button
                  onClick={() => setCurrentTool(currentTool === "ESTUDIANTE" ? null : "ESTUDIANTE")}
                  className={`w-full px-3 py-2 rounded-lg border-2 transition flex items-center gap-2 ${
                    currentTool === "ESTUDIANTE"
                      ? "border-green-500 bg-green-50 text-green-700"
                      : "border-gray-300 hover:border-green-300"
                  }`}
                >
                  <Users className="w-4 h-4" />
                  <span className="text-sm">Estudiante</span>
                </button>

                <button
                  onClick={() => setCurrentTool(currentTool === "DOCENTE" ? null : "DOCENTE")}
                  className={`w-full px-3 py-2 rounded-lg border-2 transition flex items-center gap-2 ${
                    currentTool === "DOCENTE"
                      ? "border-blue-500 bg-blue-50 text-blue-700"
                      : "border-gray-300 hover:border-blue-300"
                  }`}
                >
                  <User className="w-4 h-4" />
                  <span className="text-sm">Docente</span>
                </button>

                <button
                  onClick={() => setCurrentTool(currentTool === "PROYECTOR" ? null : "PROYECTOR")}
                  className={`w-full px-3 py-2 rounded-lg border-2 transition flex items-center gap-2 ${
                    currentTool === "PROYECTOR"
                      ? "border-purple-500 bg-purple-50 text-purple-700"
                      : "border-gray-300 hover:border-purple-300"
                  }`}
                >
                  <Projector className="w-4 h-4" />
                  <span className="text-sm">Proyector</span>
                </button>

                <button
                  onClick={() => setCurrentTool(currentTool === "PASILLO" ? null : "PASILLO")}
                  className={`w-full px-3 py-2 rounded-lg border-2 transition flex items-center gap-2 ${
                    currentTool === "PASILLO"
                      ? "border-gray-500 bg-gray-50 dark:bg-zinc-900 text-gray-700 dark:text-zinc-200"
                      : "border-gray-300 hover:border-gray-400"
                  }`}
                >
                  <div className="w-4 h-4 bg-gray-400 rounded"></div>
                  <span className="text-sm">Pasillo</span>
                </button>

                <button
                  onClick={() => setCurrentTool(currentTool === "BLOQUEADO" ? null : "BLOQUEADO")}
                  className={`w-full px-3 py-2 rounded-lg border-2 transition flex items-center gap-2 ${
                    currentTool === "BLOQUEADO"
                      ? "border-gray-800 bg-gray-800 text-white"
                      : "border-gray-300 hover:border-gray-800"
                  }`}
                >
                  <span className="text-sm">🚫</span>
                  <span className="text-sm">Bloquear</span>
                </button>

                <button
                  onClick={() => setCurrentTool(currentTool === "VACIO" ? null : "VACIO")}
                  className={`w-full px-3 py-2 rounded-lg border-2 transition flex items-center gap-2 ${
                    currentTool === "VACIO"
                      ? "border-[var(--brand-primary)] bg-[var(--brand-primary)]/10"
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
                    ? "Haz clic en las celdas para aplicar la herramienta"
                    : "Selecciona una herramienta para empezar"}
                </p>
              </div>
            </div>

            {/* Ayuda */}
            <div className="bg-blue-50 border border-blue-200 rounded-lg p-3">
              <div className="flex items-start gap-2">
                <Lightbulb className="w-4 h-4 text-blue-600 flex-shrink-0 mt-0.5" />
                <div className="text-xs text-blue-700 space-y-1">
                  <p className="font-medium">Consejos:</p>
                  <ul className="list-disc list-inside space-y-1">
                    <li>Selecciona una herramienta y haz clic en las celdas</li>
                    <li>Mantén presionado para dibujar rápidamente</li>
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
            className="btn-secondary inline-flex items-center gap-2 px-6 py-3 rounded-lg shadow-md transition font-medium"
          >
            <Trash2 className="w-5 h-5" />
            Limpiar Todo
          </button>
          <button
            onClick={handleSave}
            disabled={saving || !unsaved}
            className="inline-flex items-center gap-2 bg-[var(--theme-button-primary-bg)] hover:bg-[var(--theme-button-primary-hover-bg)] text-[var(--theme-button-primary-text)] px-6 py-3 rounded-lg shadow-md disabled:opacity-50 disabled:cursor-not-allowed transition font-medium"
          >
            <Save className={`w-5 h-5 ${saving ? "animate-pulse" : ""}`} />
            {saving ? "Guardando..." : "Guardar Layout"}
          </button>
        </div>
      </main>

      {pendingSave && (
        <div
          className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4"
          onClick={() => { if (!saving) setPendingSave(null); }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="layout-impacto-titulo"
            className="bg-white dark:bg-zinc-900 rounded-xl shadow-2xl w-full max-w-lg overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 dark:border-zinc-800">
              <h3 id="layout-impacto-titulo" className="text-lg font-semibold text-gray-900 dark:text-white">Este guardado desasignará equipos</h3>
              <button
                onClick={() => { if (!saving) setPendingSave(null); }}
                className="text-gray-500 hover:text-gray-700 dark:hover:text-gray-200"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div className="flex items-start gap-3 bg-amber-50 border border-amber-200 text-amber-900 rounded-lg p-3">
                <AlertTriangle className="w-5 h-5 mt-0.5 flex-shrink-0" />
                <div className="text-sm">
                  <p className="font-semibold">
                    {pendingSave.equiposDesasignados.length === 1
                      ? "Se desasignará 1 equipo."
                      : `Se desasignarán ${pendingSave.equiposDesasignados.length} equipos.`}
                  </p>
                  <p className="mt-1">Quedarán sin laboratorio y pasarán a estado INACTIVO.</p>
                </div>
              </div>

              <ul className="max-h-48 overflow-y-auto divide-y divide-gray-100 dark:divide-zinc-800 text-sm">
                {pendingSave.equiposDesasignados.map((equipo) => (
                  <li key={equipo.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                    <span>{equipo.tipoNombre}{equipo.codigoQR ? ` · ${equipo.codigoQR}` : ""}</span>
                    {equipo.credencialDocenteId && (
                      <span className="text-xs text-red-700 bg-red-50 border border-red-200 rounded px-2 py-0.5">
                        La credencial {equipo.credencialUsername ?? equipo.credencialDocenteId} dejará de acceder a este equipo; seguirá vinculada al laboratorio
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </div>

            <div className="px-6 py-4 border-t border-gray-200 dark:border-zinc-800 flex justify-end gap-2">
              <button
                onClick={() => { if (!saving) setPendingSave(null); }}
                disabled={saving}
                className="btn-secondary px-4 py-2 text-sm rounded-lg transition"
              >
                Cancelar
              </button>
              <button
                onClick={() => ejecutarGuardado(pendingSave)}
                disabled={saving}
                className="px-4 py-2 text-sm bg-red-600 hover:bg-red-700 text-white rounded-lg transition disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {saving ? "Guardando..." : "Confirmar y guardar"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
