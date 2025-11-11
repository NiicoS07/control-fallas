"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  ArrowLeft,
  RefreshCw,
  Monitor,
  Projector,
  Filter,
  X,
  LayoutGrid,
  Lightbulb,
  AlertTriangle,
} from "lucide-react";
import { AulaBlueprintOverlay } from "../../components/AulaBlueprintOverlay";

type SlotType = "PROYECTOR" | "VACIO";
type EstadoOperativo = "ACTIVO" | "INACTIVO" | "DADO_BAJA";
type EstadoTecnico = "OK" | "FALLA_REPORTADA" | "EN_REPARACION" | "REPARADO";

interface Equipo {
  id: number;
  codigoQR?: string;
  tipo: { nombre: string };
  marca?: { nombre: string };
  modelo?: { nombre: string };
  rol?: "ESTUDIANTE" | "DOCENTE";
  estadoOperativo: EstadoOperativo;
  estadoTecnico: EstadoTecnico;
  aulaId?: number;
}

interface Slot {
  id: string;
  x: number;
  y: number;
  type: SlotType;
  label?: string;
  equipoId?: number;
  equipo?: Equipo;
}

interface Aula {
  id: number;
  nombre: string;
  numero?: string;
  layoutJson?: Slot[][];
}

export default function AsignarEquiposAulaPage() {
  const params = useParams();
  const router = useRouter();
  const aulaId = Number(params.id);

  const [aula, setAula] = useState<Aula | null>(null);
  const [grid, setGrid] = useState<Slot[][]>([]);
  const [equiposDisponibles, setEquiposDisponibles] = useState<Equipo[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingEquipos, setLoadingEquipos] = useState(false);

  // Drag and drop
  const [draggedEquipo, setDraggedEquipo] = useState<Equipo | null>(null);
  const [draggedFromSlot, setDraggedFromSlot] = useState<{ x: number; y: number } | null>(null);

  // Drop zone visual feedback
  const [isOverDropZone, setIsOverDropZone] = useState(false);

  // Filtros
  const [estadoOperativoFiltro, setEstadoOperativoFiltro] = useState<EstadoOperativo[]>(["INACTIVO"]);
  const [estadoTecnicoFiltro, setEstadoTecnicoFiltro] = useState<EstadoTecnico[]>(["OK", "FALLA_REPORTADA", "EN_REPARACION", "REPARADO"]);
  const [tiposFiltro, setTiposFiltro] = useState<string[]>([]);
  const [tiposDisponibles, setTiposDisponibles] = useState<string[]>([]);

  // Modal de información
  const [equipoSeleccionado, setEquipoSeleccionado] = useState<Equipo | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [loadingModal, setLoadingModal] = useState(false);

  // Paginación
  const [currentPage, setCurrentPage] = useState(0);
  const ITEMS_PER_PAGE = 10;

  // ------------------- Fetch data -------------------
  useEffect(() => {
    fetchData();
  }, [aulaId]);

  async function abrirModalEquipo(equipo: Equipo) {
    setEquipoSeleccionado(equipo);
    setModalOpen(true);
    setLoadingModal(true);

    try {
      const res = await fetch(`/api/equipos_api/${equipo.id}`, { cache: "no-store" });
      const equipoActualizado = await res.json();
      setEquipoSeleccionado(equipoActualizado);
    } catch (error) {
      console.error("Error al cargar equipo:", error);
    } finally {
      setLoadingModal(false);
    }
  }

  async function fetchData() {
    setLoading(true);
    try {
      const aulaRes = await fetch(`/api/aulas/${aulaId}`, { cache: "no-store" });
      const aulaData = await aulaRes.json();

      if (!aulaData.layoutJson || aulaData.layoutJson.length === 0) {
        toast.error("Primero debes configurar el layout del aula");
        router.push(`/admin/aulas/${aulaId}/layout`);
        return;
      }

      const gridWithEquipos = aulaData.layoutJson.map((row: Slot[]) =>
        row.map((slot: Slot) => ({
          ...slot,
          equipo: slot.equipo || undefined,
        }))
      );

      setGrid(gridWithEquipos);
      setAula({ ...aulaData, layoutJson: gridWithEquipos });

      await fetchEquiposDisponibles(gridWithEquipos);
    } catch (error) {
      console.error("Error al cargar datos:", error);
      toast.error("Error al cargar el aula");
    } finally {
      setLoading(false);
    }
  }

  async function fetchEquiposDisponibles(currentGrid?: Slot[][]) {
    setLoadingEquipos(true);
    try {
      const estadosOperativos = estadoOperativoFiltro.length > 0
        ? estadoOperativoFiltro.join(",")
        : "ACTIVO,INACTIVO,DADO_BAJA";
      const estadosTecnicos = estadoTecnicoFiltro.length > 0
        ? estadoTecnicoFiltro.join(",")
        : "OK,FALLA_REPORTADA,EN_REPARACION,REPARADO";

      const res = await fetch(
        `/api/equipos_api?estadosOperativos=${estadosOperativos}&estadosTecnicos=${estadosTecnicos}`,
        { cache: "no-store" }
      );
      const data = await res.json();

      const disponibles = data.filter(
        (eq: Equipo) => !eq.aulaId || eq.aulaId === aulaId
      );

      const gridToUse = currentGrid || grid;
      const equiposEnGrid = gridToUse.flat().filter((slot) => slot.equipoId).map((slot) => slot.equipoId);
      const equiposLibres = disponibles.filter((eq: Equipo) => !equiposEnGrid.includes(eq.id));

      // Filtrar solo proyectores
      const proyectores = equiposLibres.filter((eq: Equipo) =>
        eq.tipo.nombre.toLowerCase().includes("proyector")
      );

      setEquiposDisponibles(proyectores);

      const tipos = Array.from(new Set(proyectores.map((eq: Equipo) => eq.tipo.nombre))).sort() as string[];
      setTiposDisponibles(tipos);
    } catch (error) {
      console.error("Error al cargar equipos:", error);
    } finally {
      setLoadingEquipos(false);
    }
  }

  useEffect(() => {
    if (!loading) {
      fetchEquiposDisponibles(grid);
    }
  }, [estadoOperativoFiltro, estadoTecnicoFiltro]);

  // ------------------- Drag and Drop -------------------
  function handleDragStartEquipo(equipo: Equipo) {
    setDraggedEquipo(equipo);
    setDraggedFromSlot(null);
  }

  function handleDragStartFromSlot(equipo: Equipo, x: number, y: number) {
    setDraggedEquipo(equipo);
    setDraggedFromSlot({ x, y });
  }

  function handleDragOver(e: React.DragEvent) {
    e.preventDefault();
  }

  function handleDropToAvailableZone(e: React.DragEvent) {
    e.preventDefault();
    setIsOverDropZone(false);

    if (!draggedEquipo || !draggedFromSlot) {
      setDraggedEquipo(null);
      setDraggedFromSlot(null);
      return;
    }

    const nuevoEstadoOperativo = draggedEquipo.estadoOperativo === "ACTIVO" ? "INACTIVO" : draggedEquipo.estadoOperativo;

    const updatedGrid = grid.map((row) => row.map((s) => {
      if (s.y === draggedFromSlot.y && s.x === draggedFromSlot.x) {
        return { ...s, equipoId: undefined, equipo: undefined };
      }
      return s;
    }));

    setGrid(updatedGrid);

    const equipoActualizado = { ...draggedEquipo, estadoOperativo: nuevoEstadoOperativo, aulaId: undefined };
    setEquiposDisponibles(prev => {
      if (prev.find(eq => eq.id === draggedEquipo.id)) {
        return prev;
      }
      return [...prev, equipoActualizado];
    });

    const mensaje = nuevoEstadoOperativo === "INACTIVO"
      ? "Equipo removido y cambiado a INACTIVO"
      : `Equipo removido del aula (mantiene estado: ${nuevoEstadoOperativo})`;
    toast.success(mensaje);

    const updatePromises = [
      fetch(`/api/aulas/${aulaId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ layoutJson: updatedGrid }),
      }),
      fetch(`/api/equipos_api/${draggedEquipo.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          estadoOperativo: nuevoEstadoOperativo,
          aulaId: null,
        }),
      })
    ];

    Promise.all(updatePromises).catch(err => {
      console.error("Error guardando cambios:", err);
      toast.error("Error al guardar, por favor recarga la página");
    });

    setDraggedEquipo(null);
    setDraggedFromSlot(null);
  }

  function handleDragOverAvailableZone(e: React.DragEvent) {
    e.preventDefault();
    if (draggedFromSlot) {
      setIsOverDropZone(true);
    }
  }

  function handleDragLeaveAvailableZone() {
    setIsOverDropZone(false);
  }

  async function handleDrop(x: number, y: number) {
    if (!draggedEquipo) return;

    const slot = grid[y][x];

    if (slot.type !== "PROYECTOR") {
      toast.error("Solo puedes colocar proyectores en este slot");
      setDraggedEquipo(null);
      setDraggedFromSlot(null);
      return;
    }

    if (!draggedEquipo.tipo.nombre.toLowerCase().includes("proyector")) {
      toast.error("Solo proyectores pueden ir en este slot");
      setDraggedEquipo(null);
      setDraggedFromSlot(null);
      return;
    }

    const prevEquipo = slot.equipo;

    const nuevoEstadoOperativoDragged = draggedEquipo.estadoOperativo === "INACTIVO" ? "ACTIVO" : draggedEquipo.estadoOperativo;
    const nuevoEstadoOperativoPrev = prevEquipo && prevEquipo.estadoOperativo === "ACTIVO" ? "INACTIVO" : prevEquipo?.estadoOperativo;

    const updatedGrid = grid.map((row) => row.map((s) => {
      if (draggedFromSlot && s.y === draggedFromSlot.y && s.x === draggedFromSlot.x) {
        if (prevEquipo) {
          return { ...s, equipoId: prevEquipo.id, equipo: prevEquipo };
        }
        return { ...s, equipoId: undefined, equipo: undefined };
      }

      if (s.y === y && s.x === x) {
        const equipoActualizado = { ...draggedEquipo, estadoOperativo: nuevoEstadoOperativoDragged, aulaId: aulaId };
        return { ...s, equipoId: draggedEquipo.id, equipo: equipoActualizado };
      }

      return s;
    }));

    setGrid(updatedGrid);

    if (!draggedFromSlot) {
      setEquiposDisponibles(prev => prev.filter(eq => eq.id !== draggedEquipo.id));
    }
    if (prevEquipo && !draggedFromSlot) {
      const equipoParaLista = { ...prevEquipo, estadoOperativo: nuevoEstadoOperativoPrev as EstadoOperativo, aulaId: undefined };
      setEquiposDisponibles(prev => [...prev, equipoParaLista]);
    }

    const mensajeAsignacion = nuevoEstadoOperativoDragged === "ACTIVO"
      ? "Equipo asignado y activado correctamente"
      : `Equipo asignado (mantiene estado: ${nuevoEstadoOperativoDragged})`;
    toast.success(mensajeAsignacion);

    try {
      const layoutPromise = fetch(`/api/aulas/${aulaId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ layoutJson: updatedGrid }),
      });

      const updatePromises = [layoutPromise];

      updatePromises.push(
        fetch(`/api/equipos_api/${draggedEquipo.id}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            estadoOperativo: nuevoEstadoOperativoDragged,
            aulaId: aulaId,
            _allowSetActive: true, // Permitir cambiar a ACTIVO desde el layout
          }),
        })
      );

      if (prevEquipo) {
        if (draggedFromSlot) {
          updatePromises.push(
            fetch(`/api/equipos_api/${prevEquipo.id}`, {
              method: "PUT",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                estadoOperativo: prevEquipo.estadoOperativo,
                aulaId: aulaId,
              }),
            })
          );
        } else {
          updatePromises.push(
            fetch(`/api/equipos_api/${prevEquipo.id}`, {
              method: "PUT",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                estadoOperativo: nuevoEstadoOperativoPrev,
                aulaId: null,
              }),
            })
          );
        }
      }

      Promise.all(updatePromises).catch(err => {
        console.error("Error guardando cambios:", err);
        toast.error("Error al guardar, por favor recarga la página");
      });
    } catch (error) {
      console.error("Error al asignar equipo:", error);
      toast.error("Error al asignar el equipo");
    }

    setDraggedEquipo(null);
    setDraggedFromSlot(null);
  }

  async function quitarEquipo(x: number, y: number) {
    const slot = grid[y][x];
    if (!slot.equipo || !slot.equipoId) return;

    const nuevoEstadoOperativo = slot.equipo.estadoOperativo === "ACTIVO" ? "INACTIVO" : slot.equipo.estadoOperativo;

    const updatedGrid = grid.map((row) => row.map((s) => {
      if (s.y === y && s.x === x) {
        return { ...s, equipoId: undefined, equipo: undefined };
      }
      return s;
    }));

    setGrid(updatedGrid);

    const equipoActualizado = { ...slot.equipo, estadoOperativo: nuevoEstadoOperativo, aulaId: undefined };
    setEquiposDisponibles(prev => [...prev, equipoActualizado]);

    const mensaje = nuevoEstadoOperativo === "INACTIVO"
      ? "Equipo removido y cambiado a INACTIVO"
      : `Equipo removido del aula (mantiene estado: ${nuevoEstadoOperativo})`;
    toast.success(mensaje);

    try {
      const updatePromises = [
        fetch(`/api/aulas/${aulaId}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ layoutJson: updatedGrid }),
        }),
        fetch(`/api/equipos_api/${slot.equipoId}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            estadoOperativo: nuevoEstadoOperativo,
            aulaId: null,
          }),
        })
      ];

      Promise.all(updatePromises).catch(err => {
        console.error("Error guardando cambios:", err);
        toast.error("Error al guardar, por favor recarga la página");
      });
    } catch (error) {
      console.error("Error al quitar equipo:", error);
      toast.error("Error al quitar el equipo");
    }
  }

  const equiposFiltrados = equiposDisponibles.filter((eq) => {
    const matchesTipo =
      tiposFiltro.length === 0 || tiposFiltro.includes(eq.tipo.nombre);

    return matchesTipo;
  });

  // Paginación
  const totalPages = Math.ceil(equiposFiltrados.length / ITEMS_PER_PAGE);
  const paginatedEquipos = equiposFiltrados.slice(
    currentPage * ITEMS_PER_PAGE,
    (currentPage + 1) * ITEMS_PER_PAGE
  );

  // Resetear a página 0 cuando cambien los filtros
  useEffect(() => {
    setCurrentPage(0);
  }, [tiposFiltro, estadoOperativoFiltro, estadoTecnicoFiltro]);

  // Auto-ajustar página si la actual ya no es válida
  useEffect(() => {
    if (totalPages > 0 && currentPage >= totalPages) {
      setCurrentPage(totalPages - 1);
    }
  }, [totalPages, currentPage]);

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="flex flex-col items-center gap-3">
          <RefreshCw className="w-8 h-8 animate-spin text-red-600" />
          <p className="text-gray-600">Cargando...</p>
        </div>
      </div>
    );
  }

  const proyectorAsignado = grid.flat().find((s) => s.type === "PROYECTOR" && s.equipoId);

  return (
    <div className="flex flex-col min-h-screen bg-gray-50 dark:bg-zinc-950">
      <main className="flex-1 p-4 sm:p-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-6">
          <div>
            <h1 className="text-2xl font-semibold text-gray-800">
              Asignar Proyector: {aula?.nombre}
            </h1>
            <p className="text-sm text-gray-500 mt-1">
              Arrastra un proyector al slot del aula
            </p>
          </div>
          <div className="flex gap-2">
            <button
              onClick={() => router.push(`/admin/aulas/${aulaId}/layout`)}
              className="inline-flex items-center gap-2 text-sm px-4 py-2 border border-gray-300 rounded-lg hover:bg-gray-50 transition"
            >
              <LayoutGrid className="w-4 h-4" />
              Editar Layout
            </button>
            <button
              onClick={() => router.push("/admin/aulas")}
              className="inline-flex items-center gap-2 text-sm px-4 py-2 border border-gray-300 rounded-lg hover:bg-gray-50 transition"
            >
              <ArrowLeft className="w-4 h-4" />
              Volver
            </button>
          </div>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-6">
          <div className="bg-white dark:bg-zinc-900 rounded-lg border border-gray-200 dark:border-zinc-700 p-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-purple-100 dark:bg-purple-500/20 rounded-lg flex items-center justify-center">
                <Projector className="w-5 h-5 text-purple-600" />
              </div>
              <div>
                <p className="text-sm text-gray-500">Estado del Proyector</p>
                <p className="text-xl font-semibold">
                  {proyectorAsignado ? "Asignado" : "Sin asignar"}
                </p>
              </div>
            </div>
          </div>
          <div className="bg-white dark:bg-zinc-900 rounded-lg border border-gray-200 dark:border-zinc-700 p-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-amber-100 dark:bg-amber-500/20 rounded-lg flex items-center justify-center">
                <Monitor className="w-5 h-5 text-amber-600" />
              </div>
              <div>
                <p className="text-sm text-gray-500">Proyectores Disponibles</p>
                <p className="text-xl font-semibold">{equiposFiltrados.length}</p>
              </div>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Grid */}
          <div className="lg:col-span-2 bg-white dark:bg-zinc-900 rounded-xl shadow-sm border border-gray-200 dark:border-zinc-700 p-4 sm:p-6">
            <h2 className="text-lg font-semibold text-gray-800 mb-4">Vista del Aula</h2>

            <div className="relative w-full max-w-2xl mx-auto aspect-[4/3] rounded-lg overflow-hidden border-2 border-gray-200 dark:border-zinc-700 bg-slate-100/80 dark:bg-zinc-900/80 shadow-sm backdrop-blur-[1px]">
              <AulaBlueprintOverlay />
              <div className="absolute inset-0 z-10 flex justify-center items-center">
                {grid.map((row, y) => (
                  <div key={y} className="flex">
                    {row.map((slot, x) => {
                      if (slot.type !== "PROYECTOR") return null;

                      return (
                        <div
                          key={slot.id}
                          onDragOver={handleDragOver}
                          onDrop={() => handleDrop(x, y)}
                          className={`relative w-20 h-20 sm:w-24 sm:h-24 flex flex-col items-center justify-center transition-all rounded-lg cursor-pointer hover:shadow-xl hover:scale-110 backdrop-blur-sm ${
                            slot.equipo
                              ? "bg-purple-50/90 border-2 border-purple-400 dark:bg-purple-500/20 dark:border-purple-400/60"
                              : "bg-purple-50/70 border-2 border-dashed border-purple-300 dark:bg-purple-500/20 dark:border-purple-400/50"
                          }`}
                        >
                          {slot.equipo ? (
                            <div
                              draggable
                              onDragStart={() => {
                                handleDragStartFromSlot(slot.equipo!, x, y);
                              }}
                              onDragEnd={() => {
                                setDraggedEquipo(null);
                                setDraggedFromSlot(null);
                              }}
                              onClick={() => abrirModalEquipo(slot.equipo!)}
                              className="w-full h-full flex flex-col items-center justify-center cursor-move group"
                            >
                              <Projector className="w-8 h-8 text-purple-700" />
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  quitarEquipo(x, y);
                                }}
                                className="absolute top-0.5 right-0.5 bg-red-500 text-white rounded-full w-5 h-5 flex items-center justify-center text-xs hover:bg-red-600 opacity-0 group-hover:opacity-100 transition z-10"
                                aria-label="Quitar proyector"
                                type="button"
                              >
                                &times;
                              </button>
                            </div>
                          ) : (
                            <div className="flex flex-col items-center justify-center">
                              <Projector className="w-8 h-8 text-purple-600" />
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Panel de equipos */}
          <div
            className={`bg-white dark:bg-zinc-900 rounded-xl shadow-sm border-2 border-gray-200 dark:border-zinc-700 p-4 sm:p-6 transition-all duration-300 flex flex-col ${
              isOverDropZone
                ? "border-indigo-400 bg-indigo-50/50 ring-2 ring-indigo-200/50 shadow-lg"
                : "border-gray-200/60 dark:border-zinc-700/60"
            }`}
            onDrop={handleDropToAvailableZone}
            onDragOver={handleDragOverAvailableZone}
            onDragLeave={handleDragLeaveAvailableZone}
          >
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-semibold text-gray-800">Proyectores Disponibles</h2>
              {isOverDropZone && draggedFromSlot && (
                <span className="text-xs font-medium text-indigo-600 animate-pulse flex items-center gap-1">
                  <span className="w-2 h-2 bg-indigo-600 rounded-full animate-ping"></span>
                  Suelta aquí para desasignar
                </span>
              )}
            </div>

            {/* Filtros */}
            <div className="mb-4 space-y-3">
              <div className="flex justify-between items-center mb-2">
                <p className="text-xs font-medium text-gray-700">Filtros</p>
                {(estadoOperativoFiltro.length > 0 || estadoTecnicoFiltro.length > 0 || tiposFiltro.length > 0) && (
                  <button
                    onClick={() => {
                      setEstadoOperativoFiltro([]);
                      setEstadoTecnicoFiltro([]);
                      setTiposFiltro([]);
                    }}
                    className="text-xs text-indigo-600 hover:text-indigo-700 flex items-center gap-1 font-medium transition-colors"
                  >
                    <X className="w-3 h-3" />
                    Limpiar
                  </button>
                )}
              </div>

              <div className="p-3 bg-gray-50/50 dark:bg-zinc-900/60 rounded-lg border border-gray-100 dark:border-zinc-700/60">
                <p className="text-xs font-medium text-gray-700 mb-2 flex items-center gap-2">
                  <Filter className="w-3 h-3" />
                  Estados Técnicos:
                </p>
                <div className="flex flex-wrap gap-2">
                  {(["OK", "FALLA_REPORTADA", "EN_REPARACION", "REPARADO"] as EstadoTecnico[]).map((estado) => (
                    <button
                      key={estado}
                      onClick={() => {
                        if (estadoTecnicoFiltro.includes(estado)) {
                          setEstadoTecnicoFiltro(estadoTecnicoFiltro.filter((e) => e !== estado));
                        } else {
                          setEstadoTecnicoFiltro([...estadoTecnicoFiltro, estado]);
                        }
                      }}
                      disabled={loadingEquipos}
                      className={`px-3 py-1.5 text-xs rounded-lg transition-all duration-200 font-medium disabled:opacity-50 disabled:cursor-not-allowed ${
                        estadoTecnicoFiltro.includes(estado)
                          ? "bg-indigo-500 text-white shadow-sm hover:bg-indigo-600"
                          : "bg-white dark:bg-zinc-900 text-gray-600 dark:text-gray-200 border border-gray-200 dark:border-zinc-700 hover:border-indigo-300 hover:bg-indigo-50 dark:hover:bg-zinc-800"
                      }`}
                    >
                      {estado.replace(/_/g, " ")}
                    </button>
                  ))}
                </div>
              </div>

              {loadingEquipos ? (
                <div className="p-3 bg-blue-50/40 rounded-lg border border-blue-100">
                  <p className="text-xs font-medium text-gray-700 mb-2 flex items-center gap-2">
                    <LayoutGrid className="w-3 h-3" />
                    Tipos de equipo:
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {[1, 2, 3].map((i) => (
                      <div key={i} className="h-8 w-24 bg-gray-200 rounded-lg animate-pulse" />
                    ))}
                  </div>
                </div>
              ) : tiposDisponibles.length > 0 ? (
                <div className="p-3 bg-blue-50/40 rounded-lg border border-blue-100">
                  <p className="text-xs font-medium text-gray-700 mb-2 flex items-center gap-2">
                    <LayoutGrid className="w-3 h-3" />
                    Tipos de equipo:
                  </p>
                  <div className="flex flex-wrap gap-2 max-h-32 overflow-y-auto">
                    {tiposDisponibles.map((tipo) => (
                      <button
                        key={tipo}
                        onClick={() => {
                          if (tiposFiltro.includes(tipo)) {
                            setTiposFiltro(tiposFiltro.filter((t) => t !== tipo));
                          } else {
                            setTiposFiltro([...tiposFiltro, tipo]);
                          }
                        }}
                        className={`px-3 py-1.5 text-xs rounded-lg transition-all duration-200 font-medium ${
                          tiposFiltro.includes(tipo)
                            ? "bg-blue-500 text-white shadow-sm hover:bg-blue-600"
                            : "bg-white dark:bg-zinc-900 text-gray-600 dark:text-gray-200 border border-gray-200 dark:border-zinc-700 hover:border-blue-300 hover:bg-blue-50 dark:hover:bg-zinc-800"
                        }`}
                      >
                        {tipo}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>

            {/* Lista de equipos */}
            <div className="grid grid-cols-1 gap-3 flex-1 overflow-y-auto p-1 mb-4">
              {loadingEquipos ? (
                <>
                  {[1, 2, 3].map((i) => (
                    <div key={i} className="p-3 bg-gray-100 border border-gray-200 rounded-xl animate-pulse">
                      <div className="flex flex-col gap-2">
                        <div className="flex items-center justify-between">
                          <div className="w-7 h-7 bg-gray-300 rounded-lg" />
                          <div className="h-4 w-16 bg-gray-300 rounded-full" />
                        </div>
                        <div className="h-4 w-20 bg-gray-300 rounded" />
                        <div className="h-3 w-full bg-gray-300 rounded" />
                        <div className="h-5 w-full bg-gray-300 rounded-full" />
                      </div>
                    </div>
                  ))}
                </>
              ) : equiposFiltrados.length === 0 ? (
                <p className="text-sm text-gray-500 text-center py-8">
                  No hay proyectores disponibles con los filtros seleccionados
                </p>
              ) : (
                paginatedEquipos.map((equipo) => (
                  <div
                    key={equipo.id}
                    draggable
                    onDragStart={() => {
                      handleDragStartEquipo(equipo);
                    }}
                    onDragEnd={() => {
                      setDraggedEquipo(null);
                      setDraggedFromSlot(null);
                    }}
                    className="p-3 bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-700 rounded-xl hover:border-indigo-300 hover:shadow-md transition-all duration-200 cursor-move group active:scale-[0.97] flex flex-col justify-between"
                  >
                    <div className="flex flex-col gap-2">
                      <div className="flex items-center justify-between">
                        <div className="w-7 h-7 bg-gradient-to-br from-purple-50 to-purple-100 rounded-lg flex items-center justify-center flex-shrink-0">
                          <Projector className="w-3.5 h-3.5 text-purple-600" />
                        </div>
                        <span className="text-[9px] px-1.5 py-0.5 rounded-full font-medium bg-purple-100 dark:bg-purple-500/30 text-purple-700 dark:text-purple-200">
                          PROYECTOR
                        </span>
                      </div>
                      <span className="text-xs font-semibold text-gray-800 line-clamp-1">
                        {equipo.codigoQR || `#${equipo.id}`}
                      </span>
                      <p className="text-[10px] text-gray-600 line-clamp-2 leading-tight">
                        {equipo.tipo.nombre}
                        {equipo.marca && ` • ${equipo.marca.nombre}`}
                      </p>
                    </div>
                    <div className="mt-2">
                      <span
                        className={`inline-flex items-center text-[9px] px-2 py-1 rounded-full font-medium w-full justify-center ${
                          equipo.estadoTecnico === "FALLA_REPORTADA"
                            ? "bg-red-100 text-red-700"
                            : equipo.estadoTecnico === "EN_REPARACION"
                            ? "bg-amber-100 text-amber-700"
                            : equipo.estadoTecnico === "REPARADO"
                            ? "bg-teal-100 text-teal-700"
                            : "bg-slate-100 text-slate-700"
                        }`}
                      >
                        <span className={`w-1 h-1 rounded-full mr-1 ${
                          equipo.estadoTecnico === "FALLA_REPORTADA"
                            ? "bg-red-500"
                            : equipo.estadoTecnico === "EN_REPARACION"
                            ? "bg-amber-500"
                            : equipo.estadoTecnico === "REPARADO"
                            ? "bg-teal-500"
                            : "bg-slate-500"
                        }`}></span>
                        {equipo.estadoTecnico === "FALLA_REPORTADA" ? "FALLA" : equipo.estadoTecnico === "EN_REPARACION" ? "REPARACIÓN" : equipo.estadoTecnico === "REPARADO" ? "REPARADO" : equipo.estadoTecnico}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Paginación */}
            {totalPages > 1 && (
              <div className="flex items-center justify-center gap-2 py-3">
                <button
                  onClick={() => setCurrentPage(Math.max(0, currentPage - 1))}
                  disabled={currentPage === 0}
                  className="px-3 py-1.5 text-sm rounded-lg border transition disabled:opacity-50 disabled:cursor-not-allowed hover:bg-gray-50"
                >
                  ←
                </button>
                <span className="text-sm text-gray-600 px-2">
                  {currentPage + 1} / {totalPages}
                </span>
                <button
                  onClick={() => setCurrentPage(Math.min(totalPages - 1, currentPage + 1))}
                  disabled={currentPage === totalPages - 1}
                  className="px-3 py-1.5 text-sm rounded-lg border transition disabled:opacity-50 disabled:cursor-not-allowed hover:bg-gray-50"
                >
                  →
                </button>
              </div>
            )}

            {/* Instrucciones */}
            <div className="p-3 bg-indigo-50/50 border border-indigo-100 rounded-lg space-y-2 mt-auto">
              <div className="flex items-start gap-2">
                <div className="w-5 h-5 bg-indigo-100 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5">
                  <Lightbulb className="w-3 h-3 text-indigo-600" />
                </div>
                <p className="text-xs text-indigo-900 leading-relaxed">
                  <strong className="font-semibold">Asignar:</strong> Arrastra un proyector al slot del aula
                </p>
              </div>
              <div className="flex items-start gap-2">
                <div className="w-5 h-5 bg-indigo-100 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5">
                  <Lightbulb className="w-3 h-3 text-indigo-600" />
                </div>
                <p className="text-xs text-indigo-900 leading-relaxed">
                  <strong className="font-semibold">Desasignar:</strong> Arrastra desde el slot a esta zona
                </p>
              </div>
            </div>
          </div>
        </div>
      </main>

      {/* Modal de información de equipo */}
      {modalOpen && equipoSeleccionado && (
        <div
          className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4"
          onClick={() => setModalOpen(false)}
        >
          <div
            className="bg-white dark:bg-zinc-900 rounded-xl shadow-2xl max-w-md w-full overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-gradient-to-r from-red-600 to-red-700 p-6 text-white">
              <div className="flex items-center justify-between">
                <h2 className="text-xl font-bold">Información del Equipo</h2>
                <button
                  onClick={() => setModalOpen(false)}
                  className="text-white hover:bg-white/20 rounded-full p-1 transition"
                >
                  <X className="w-6 h-6" />
                </button>
              </div>
            </div>

            <div className="p-6 space-y-4">
              {loadingModal ? (
                <div className="flex flex-col items-center justify-center py-12">
                  <RefreshCw className="w-8 h-8 animate-spin text-red-600 mb-3" />
                  <p className="text-sm text-gray-500">Cargando información actualizada...</p>
                </div>
              ) : (
                <>
                  <div className="flex items-center gap-3 pb-4 border-b">
                    <div className="w-12 h-12 bg-gray-100 dark:bg-zinc-800 rounded-lg flex items-center justify-center">
                      <Monitor className="w-6 h-6 text-gray-600" />
                    </div>
                    <div>
                      <p className="text-sm text-gray-500">Código QR</p>
                      <p className="text-lg font-semibold">
                        {equipoSeleccionado.codigoQR || `#${equipoSeleccionado.id}`}
                      </p>
                    </div>
                  </div>

                  <div className="space-y-3">
                    <div>
                      <p className="text-xs text-gray-500 mb-1">Tipo</p>
                      <p className="font-medium">{equipoSeleccionado.tipo.nombre}</p>
                    </div>

                    {equipoSeleccionado.marca && (
                      <div>
                        <p className="text-xs text-gray-500 mb-1">Marca</p>
                        <p className="font-medium">{equipoSeleccionado.marca.nombre}</p>
                      </div>
                    )}

                    {equipoSeleccionado.modelo && (
                      <div>
                        <p className="text-xs text-gray-500 mb-1">Modelo</p>
                        <p className="font-medium">{equipoSeleccionado.modelo.nombre}</p>
                      </div>
                    )}

                    <div>
                      <p className="text-xs text-gray-500 mb-1">Estado</p>
                      <div className="flex flex-wrap gap-2">
                        <span
                          className={`inline-block px-3 py-1 rounded-full text-sm font-medium ${
                            equipoSeleccionado.estadoOperativo === "ACTIVO"
                              ? "bg-green-100 text-green-700"
                              : equipoSeleccionado.estadoOperativo === "INACTIVO"
                              ? "bg-blue-100 text-blue-700"
                              : "bg-gray-100 text-gray-700"
                          }`}
                        >
                          {equipoSeleccionado.estadoOperativo.replace(/_/g, " ")}
                        </span>
                        <span
                          className={`inline-block px-3 py-1 rounded-full text-sm font-medium ${
                            equipoSeleccionado.estadoTecnico === "FALLA_REPORTADA"
                              ? "bg-red-100 text-red-700"
                              : equipoSeleccionado.estadoTecnico === "EN_REPARACION"
                              ? "bg-yellow-100 text-yellow-700"
                              : equipoSeleccionado.estadoTecnico === "REPARADO"
                              ? "bg-teal-100 text-teal-700"
                              : "bg-green-100 text-green-700"
                          }`}
                        >
                          {equipoSeleccionado.estadoTecnico.replace(/_/g, " ")}
                        </span>
                      </div>
                    </div>

                    <div className="pt-3 border-t">
                      <p className="text-xs text-gray-500 mb-2">Código QR</p>
                      {equipoSeleccionado.codigoQR ? (
                        <div className="bg-green-50 border border-green-200 rounded-lg p-3">
                          <div className="flex items-center gap-2">
                            <div className="w-8 h-8 bg-green-100 rounded flex items-center justify-center">
                              <span className="text-green-600 font-bold text-lg">✔</span>
                            </div>
                            <div>
                              <p className="text-sm font-medium text-green-800">QR Generado</p>
                              <p className="text-xs text-green-600 font-mono">
                                {equipoSeleccionado.codigoQR}
                              </p>
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="bg-amber-50 border border-amber-200 rounded-lg p-3">
                          <div className="flex items-center gap-2">
                            <AlertTriangle className="w-5 h-5 text-amber-600" />
                            <p className="text-sm text-amber-800">QR no generado</p>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>

            <div className="bg-gray-50 px-6 py-4 flex justify-between gap-3">
              <div className="flex gap-2">
                <button
                  onClick={() => router.push(`/admin/equipos/detalle/${equipoSeleccionado.id}`)}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg transition font-medium"
                  disabled={loadingModal}
                >
                  Ver Historial
                </button>
                <button
                  onClick={() => router.push("/admin/equipos/qr")}
                  className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-lg transition font-medium"
                  disabled={loadingModal}
                >
                  Ver Códigos QR
                </button>
              </div>
              <button
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 bg-gray-600 hover:bg-gray-700 text-white rounded-lg transition font-medium"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

