"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  ArrowLeft,
  RefreshCw,
  Monitor,
  User,
  Users,
  Projector,
  Lightbulb,
  Filter,
  X,
  LayoutGrid,
  AlertTriangle,
  QrCode,
  Trash2,
} from "lucide-react";
import { Pagination, usePagination } from "@/app/components/Pagination";
import { TipoIcon } from "@/components/ui/TipoIcon";
import QRCode from "react-qr-code";

type SlotType = "ESTUDIANTE" | "DOCENTE" | "PROYECTOR" | "PASILLO" | "BLOQUEADO";
type EstadoOperativo = "ACTIVO" | "INACTIVO" | "DADO_BAJA";
type EstadoTecnico = "OK" | "FALLA_REPORTADA" | "EN_REPARACION" | "REPARADO";

interface Equipo {
  id: number;
  codigoQR?: string;
  tipo: { nombre: string; icono: string };
  marca?: { nombre: string };
  modelo?: { nombre: string };
  rol?: "ESTUDIANTE" | "DOCENTE";
  estadoOperativo: EstadoOperativo;
  estadoTecnico: EstadoTecnico;
  laboratorioId?: number;
  credencialDocenteId?: string;
  credencialDocente?: {
    id: string;
    username: string;
  };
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

interface Laboratorio {
  id: number;
  nombre: string;
  numero?: string;
  layoutJson?: Slot[][];
}

// Función para obtener colores según estados (combina operativo y técnico)
function getEstadoColors(estadoOperativo: EstadoOperativo, estadoTecnico: EstadoTecnico) {
  // Si está dado de baja, mostrar rojo oscuro independientemente del estado técnico
  if (estadoOperativo === "DADO_BAJA") {
    return {
      bg: "from-gray-600 to-gray-700",
      border: "border-gray-800",
      text: "text-white",
      badgeBg: "bg-gray-700",
      badgeText: "text-white",
      iconBg: "from-gray-700 to-gray-800"
    };
  }

  // Priorizar el estado técnico para el color
  switch (estadoTecnico) {
    case "OK":
      return estadoOperativo === "ACTIVO" ? {
        bg: "from-green-50 to-green-100",
        border: "border-green-300",
        text: "text-green-700",
        badgeBg: "bg-green-100",
        badgeText: "text-green-700",
        iconBg: "from-green-100 to-green-200"
      } : {
        bg: "from-blue-50 to-blue-100",
        border: "border-blue-300",
        text: "text-blue-700",
        badgeBg: "bg-blue-100",
        badgeText: "text-blue-700",
        iconBg: "from-blue-100 to-blue-200"
      };
    case "FALLA_REPORTADA":
      return {
        bg: "from-red-50 to-red-100",
        border: "border-red-300",
        text: "text-red-700",
        badgeBg: "bg-red-100",
        badgeText: "text-red-700",
        iconBg: "from-red-100 to-red-200"
      };
    case "EN_REPARACION":
      return {
        bg: "from-amber-50 to-amber-100",
        border: "border-amber-300",
        text: "text-amber-700",
        badgeBg: "bg-amber-100",
        badgeText: "text-amber-700",
        iconBg: "from-amber-100 to-amber-200"
      };
    case "REPARADO":
      return {
        bg: "from-teal-50 to-teal-100",
        border: "border-teal-300",
        text: "text-teal-700",
        badgeBg: "bg-teal-100",
        badgeText: "text-teal-700",
        iconBg: "from-teal-100 to-teal-200"
      };
    default:
      return {
        bg: "from-gray-50 to-gray-100",
        border: "border-gray-300",
        text: "text-gray-700",
        badgeBg: "bg-gray-100",
        badgeText: "text-gray-700",
        iconBg: "from-gray-100 to-gray-200"
      };
  }
}

export default function AsignarEquiposPage() {
  const params = useParams();
  const router = useRouter();
  const labId = Number(params.id);

  const [laboratorio, setLaboratorio] = useState<Laboratorio | null>(null);
  const [grid, setGrid] = useState<Slot[][]>([]);
  const [equiposDisponibles, setEquiposDisponibles] = useState<Equipo[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingEquipos, setLoadingEquipos] = useState(false);

  // Drag and drop
  const [draggedEquipo, setDraggedEquipo] = useState<Equipo | null>(null);
  const [draggedFromSlot, setDraggedFromSlot] = useState<{ x: number; y: number } | null>(null);

  // Touch support for mobile
  const [touchStartPos, setTouchStartPos] = useState<{ x: number; y: number } | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [draggedElement, setDraggedElement] = useState<HTMLElement | null>(null);

  // Drop zone visual feedback
  const [isOverDropZone, setIsOverDropZone] = useState(false);

  // Filtros
  const [searchTerm, setSearchTerm] = useState("");
  const [estadoTecnicoFiltro, setEstadoTecnicoFiltro] = useState<EstadoTecnico[]>([]);
  const [tiposFiltro, setTiposFiltro] = useState<string[]>([]);
  const [tiposDisponibles, setTiposDisponibles] = useState<string[]>([]);

  // Modal de información
  const [equipoSeleccionado, setEquipoSeleccionado] = useState<Equipo | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [loadingModal, setLoadingModal] = useState(false);
  const [bloqueoTickets, setBloqueoTickets] = useState<{ activo: boolean; mensaje: string; cantidad: number }>({
    activo: false,
    mensaje: "",
    cantidad: 0,
  });
  const [autoAssignOpen, setAutoAssignOpen] = useState(false);
  const [selectedAutoEquipos, setSelectedAutoEquipos] = useState<number[]>([]);
  const [autoAssigning, setAutoAssigning] = useState(false);
  const [removeAllModal, setRemoveAllModal] = useState(false);
  const [removeAllChecks, setRemoveAllChecks] = useState({ confirmUso: false, confirmEstado: false });
  const [removingAll, setRemovingAll] = useState(false);

  // Credenciales docente
  const [credenciales, setCredenciales] = useState<Array<{ id: string; username: string; activo: boolean }>>([]);
  const [asignandoCredencial, setAsignandoCredencial] = useState(false);

  // ------------------- Fetch data -------------------
  useEffect(() => {
    fetchData();
  }, [labId]);

  async function abrirModalEquipo(equipo: Equipo) {
    setEquipoSeleccionado(equipo);
    setModalOpen(true);
    setLoadingModal(true);

    // Fetch datos actualizados del equipo y credenciales (si es DOCENTE)
    try {
      const res = await fetch(`/api/equipos_api/${equipo.id}`, { cache: "no-store" });
      const equipoActualizado = await res.json();
      setEquipoSeleccionado(equipoActualizado);

      // Si es equipo DOCENTE, cargar credenciales disponibles
      if (equipoActualizado.rol === "DOCENTE") {
        const credsRes = await fetch('/api/credenciales-docente', { cache: 'no-store' });
        if (credsRes.ok) {
          const credsData = await credsRes.json();
          setCredenciales(credsData);
        }
      }
    } catch (error) {
      console.error("Error al cargar equipo:", error);
    } finally {
      setLoadingModal(false);
    }
  }

  function toggleSelectAutoEquipo(id: number) {
    setSelectedAutoEquipos((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  function resetAutoAssignSelection() {
    setSelectedAutoEquipos([]);
  }

  function resetRemoveAllModal() {
    setRemoveAllChecks({ confirmUso: false, confirmEstado: false });
    setRemoveAllModal(false);
  }

  async function asignarCredencial(equipoId: number, credencialId: string | null) {
    if (!equipoSeleccionado) return;

    setAsignandoCredencial(true);
    try {
      const res = await fetch(`/api/equipos_api/${equipoId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ credencialDocenteId: credencialId }),
      });

      if (res.ok) {
        const equipoActualizado = await res.json();
        setEquipoSeleccionado(equipoActualizado);
        toast.success(credencialId ? 'Credencial asignada' : 'Credencial removida');

        // Recargar el equipo para obtener la credencial actualizada
        const resActualizado = await fetch(`/api/equipos_api/${equipoId}`, { cache: "no-store" });
        const equipoConCredencial = await resActualizado.json();
        setEquipoSeleccionado(equipoConCredencial);
      } else {
        toast.error('Error al asignar credencial');
      }
    } catch (error) {
      console.error('Error al asignar credencial:', error);
      toast.error('Error al asignar credencial');
    } finally {
      setAsignandoCredencial(false);
    }
  }

  async function fetchData(showLoading = true) {
    if (showLoading) setLoading(true);
    try {
      const labRes = await fetch(`/api/laboratorios/${labId}`, { cache: "no-store" });
      const labData = await labRes.json();

      if (!labData.layoutJson || labData.layoutJson.length === 0) {
        toast.error("Primero debes configurar el layout del laboratorio");
        router.push(`/admin/laboratorios/${labId}/layout`);
        return;
      }

      // Los equipos ya vienen completos en el layoutJson
      // Solo necesitamos cargarlos desde allí
      const gridWithEquipos = labData.layoutJson.map((row: Slot[]) =>
        row.map((slot: Slot) => ({
          ...slot,
          // El equipo ya viene en el slot.equipo del layoutJson
          equipo: slot.equipo || undefined,
        }))
      );

      setGrid(gridWithEquipos);
      setLaboratorio({ ...labData, layoutJson: gridWithEquipos });

      // Verificar tickets abiertos/en curso en el laboratorio
      try {
        const ticketsRes = await fetch(`/api/tickets?laboratorioId=${labId}`, { cache: "no-store" });
        if (ticketsRes.ok) {
          const tickets = await ticketsRes.json();
          const abiertos = (tickets || []).filter(
            (t: any) => t.estado !== "CERRADO" && t.estado !== "CANCELADO"
          );
          if (abiertos.length > 0) {
            setBloqueoTickets({
              activo: true,
              mensaje: `No se pueden mover equipos porque hay ${abiertos.length} ticket(s) abiertos o en revisión en este laboratorio.`,
              cantidad: abiertos.length,
            });
          } else {
            setBloqueoTickets({ activo: false, mensaje: "", cantidad: 0 });
          }
        }
      } catch (e) {
        console.error("Error al verificar tickets abiertos:", e);
      }

      // Fetch equipos disponibles según filtros (por defecto: ACTIVO e INACTIVO, todos los estados técnicos)
      // Pasar el grid actualizado para evitar usar el estado antiguo
      await fetchEquiposDisponibles(gridWithEquipos);
    } catch (error) {
      console.error("Error al cargar datos:", error);
      toast.error("Error al cargar el laboratorio");
    } finally {
      setLoading(false);
    }
  }

  async function fetchEquiposDisponibles(currentGrid?: Slot[][]) {
    setLoadingEquipos(true);
    try {
      // Siempre traer equipos ACTIVO e INACTIVO, con todos los estados técnicos
      const res = await fetch(
        `/api/equipos_api?estadosOperativos=ACTIVO,INACTIVO&estadosTecnicos=OK,FALLA_REPORTADA,EN_REPARACION,REPARADO`,
        { cache: "no-store" }
      );
      const data = await res.json();

      // Filtrar equipos que no estén asignados a ningún laboratorio o que estén asignados a este laboratorio
      const disponibles = data.filter(
        (eq: Equipo) => !eq.laboratorioId || eq.laboratorioId === labId
      );

      // Excluir equipos ya en el grid - usar el grid pasado como parámetro o el del estado
      const gridToUse = currentGrid || grid;
      const equiposEnGrid = gridToUse.flat().filter((slot) => slot.equipoId).map((slot) => slot.equipoId);
      const equiposLibres = disponibles.filter((eq: Equipo) => !equiposEnGrid.includes(eq.id));

      setEquiposDisponibles(equiposLibres);

      // Extraer tipos únicos para el filtro (todos los disponibles, no filtrados)
      const tipos = Array.from(new Set(equiposLibres.map((eq: Equipo) => eq.tipo.nombre))).sort() as string[];
      setTiposDisponibles(tipos);
    } catch (error) {
      console.error("Error al cargar equipos:", error);
    } finally {
      setLoadingEquipos(false);
    }
  }

  function slotDisponibleParaTipo(slot: Slot, equipo: Equipo) {
    if (slot.equipoId || slot.type === "PASILLO" || slot.type === "BLOQUEADO") return false;
    const nombreTipo = equipo.tipo?.nombre?.toLowerCase?.() || "";
    if (slot.type === "PROYECTOR") return nombreTipo.includes("proyector");
    if (slot.type === "DOCENTE") return equipo.rol === "DOCENTE";
    if (slot.type === "ESTUDIANTE") return equipo.rol !== "DOCENTE";
    return false;
  }

  async function asignarEquiposAutomaticamente() {
    if (bloqueoTickets.activo) {
      toast.info(bloqueoTickets.mensaje || "No se pueden mover equipos mientras haya tickets abiertos en este laboratorio.");
      return;
    }
    if (selectedAutoEquipos.length === 0) {
      toast.info("Selecciona al menos un equipo disponible.");
      return;
    }
    setAutoAssigning(true);
    try {
      const equiposSeleccionados = equiposDisponibles.filter((eq) => selectedAutoEquipos.includes(eq.id));
      const newGrid = grid.map((row) => row.map((s) => ({ ...s })));
      const asignados: Equipo[] = [];
      const noAsignados: Equipo[] = [];

      for (const equipo of equiposSeleccionados) {
        const targetType = equipo.tipo?.nombre?.toLowerCase?.().includes("proyector")
          ? "PROYECTOR"
          : equipo.rol === "DOCENTE"
          ? "DOCENTE"
          : "ESTUDIANTE";

        let placed = false;
        for (let y = 0; y < newGrid.length && !placed; y++) {
          for (let x = 0; x < newGrid[y].length && !placed; x++) {
            const slot = newGrid[y][x];
            if (slot.type !== targetType) continue;
            if (!slotDisponibleParaTipo(slot, equipo)) continue;
            const estadoOperativo: EstadoOperativo = equipo.estadoOperativo === "DADO_BAJA" ? "DADO_BAJA" : "ACTIVO";
            slot.equipoId = equipo.id;
            slot.equipo = { ...equipo, estadoOperativo, laboratorioId: labId };
            placed = true;
            asignados.push(equipo);
          }
        }
        if (!placed) {
          noAsignados.push(equipo);
        }
      }

      if (asignados.length === 0) {
        toast.error("No hay espacios disponibles para los equipos seleccionados.");
        return;
      }

      setGrid(newGrid);
      setEquiposDisponibles((prev) => prev.filter((eq) => !selectedAutoEquipos.includes(eq.id)));
      setTiposDisponibles((prev) => {
        const remaining = equiposDisponibles.filter((eq) => !selectedAutoEquipos.includes(eq.id));
        return Array.from(new Set(remaining.map((eq) => eq.tipo.nombre))).sort() as string[];
      });
      setLaboratorio((prev) => (prev ? { ...prev, layoutJson: newGrid } : prev));
      resetAutoAssignSelection();
      setAutoAssignOpen(false);

      // Persistir
      const updateLab = fetch(`/api/laboratorios/${labId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ layoutJson: newGrid }),
      });
      const updateEquipos = asignados.map((eq) =>
        fetch(`/api/equipos_api/${eq.id}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            laboratorioId: labId,
            estadoOperativo: eq.estadoOperativo === "DADO_BAJA" ? "DADO_BAJA" : "ACTIVO",
          }),
        })
      );
      await Promise.all([updateLab, ...updateEquipos]);

      toast.success(`Equipos asignados automáticamente: ${asignados.length}`);
      if (noAsignados.length > 0) {
        toast.message(`Sin espacio para ${noAsignados.length} equipo(s)`, {
          description: "Verifica slots libres o tipos compatibles.",
        });
      }
    } catch (error) {
      console.error("Error asignando automáticamente:", error);
      toast.error("No se pudieron asignar los equipos automáticamente.");
    } finally {
      setAutoAssigning(false);
    }
  }

  async function quitarTodosLosEquipos() {
    if (bloqueoTickets.activo) {
      toast.info(bloqueoTickets.mensaje || "No se pueden mover equipos mientras haya tickets abiertos en este laboratorio.");
      return;
    }
    setRemovingAll(true);
    try {
      const equiposEnSlots = grid
        .flat()
        .filter((s) => s.equipo && s.equipoId)
        .map((s) => s.equipo!) as Equipo[];

      if (equiposEnSlots.length === 0) {
        toast.info("No hay equipos asignados en este laboratorio.");
        setRemovingAll(false);
        resetRemoveAllModal();
        return;
      }

      const updatedGrid = grid.map((row) =>
        row.map((s) => (s.equipoId ? { ...s, equipoId: undefined, equipo: undefined } : s))
      );

      const equiposActualizados = equiposEnSlots.map((eq) => ({
        ...eq,
        estadoOperativo: eq.estadoOperativo === "ACTIVO" ? "INACTIVO" : eq.estadoOperativo,
        laboratorioId: undefined,
      }));

      // Actualizar UI
      setGrid(updatedGrid);
      setLaboratorio((prev) => (prev ? { ...prev, layoutJson: updatedGrid } : prev));
      setEquiposDisponibles((prev) => {
        const prevIds = new Set(prev.map((p) => p.id));
        const nuevos = equiposActualizados.filter((eq) => !prevIds.has(eq.id));
        const merged = [...prev, ...nuevos];
        setTiposDisponibles(Array.from(new Set(merged.map((eq) => eq.tipo.nombre))).sort() as string[]);
        return merged;
      });

      // Persistir
      const updateLab = fetch(`/api/laboratorios/${labId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ layoutJson: updatedGrid }),
      });
      const updateEquipos = equiposActualizados.map((eq) =>
        fetch(`/api/equipos_api/${eq.id}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            laboratorioId: null,
            estadoOperativo: eq.estadoOperativo,
          }),
        })
      );
      await Promise.all([updateLab, ...updateEquipos]);

      toast.success(`Equipos removidos: ${equiposActualizados.length}`);
      resetRemoveAllModal();
    } catch (error) {
      console.error("Error al quitar todos los equipos:", error);
      toast.error("No se pudieron quitar los equipos.");
    } finally {
      setRemovingAll(false);
    }
  }

  // Ya no necesitamos refetch cuando cambian filtros porque filtramos localmente


  // ------------------- Drag and Drop -------------------
  function handleDragStartEquipo(equipo: Equipo) {
    if (bloqueoTickets.activo) {
      toast.info(bloqueoTickets.mensaje || "No se pueden mover equipos mientras haya tickets abiertos en este laboratorio.");
      return;
    }
    setDraggedEquipo(equipo);
    setDraggedFromSlot(null);
  }

  function handleDragStartFromSlot(equipo: Equipo, x: number, y: number) {
    if (bloqueoTickets.activo) {
      toast.info(bloqueoTickets.mensaje || "No se pueden mover equipos mientras haya tickets abiertos en este laboratorio.");
      return;
    }
    setDraggedEquipo(equipo);
    setDraggedFromSlot({ x, y });
  }

  function handleDragOver(e: React.DragEvent) {
    e.preventDefault();
  }

  // ------------------- Touch handlers for mobile -------------------
  function handleTouchStartEquipo(e: React.TouchEvent, equipo: Equipo) {
    if (bloqueoTickets.activo) {
      toast.info(bloqueoTickets.mensaje || "No se pueden mover equipos mientras haya tickets abiertos en este laboratorio.");
      return;
    }
    e.preventDefault();
    const touch = e.touches[0];
    const target = e.currentTarget as HTMLElement;

    setTouchStartPos({ x: touch.clientX, y: touch.clientY });
    setDraggedEquipo(equipo);
    setDraggedFromSlot(null);
    setIsDragging(true);
    setDraggedElement(target);

    // Feedback visual
    target.style.opacity = "0.5";
    target.style.transform = "scale(0.95)";
  }

  function handleTouchStartFromSlot(e: React.TouchEvent, equipo: Equipo, x: number, y: number) {
    if (bloqueoTickets.activo) {
      toast.info(bloqueoTickets.mensaje || "No se pueden mover equipos mientras haya tickets abiertos en este laboratorio.");
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    const touch = e.touches[0];
    const target = e.currentTarget as HTMLElement;

    setTouchStartPos({ x: touch.clientX, y: touch.clientY });
    setDraggedEquipo(equipo);
    setDraggedFromSlot({ x, y });
    setIsDragging(true);
    setDraggedElement(target);

    // Feedback visual
    target.style.opacity = "0.5";
    target.style.transform = "scale(0.95)";
  }

  function handleTouchMove(e: React.TouchEvent) {
    if (!isDragging || !draggedElement) return;
    e.preventDefault();
  }

  function handleTouchEndOnSlot(e: React.TouchEvent, x: number, y: number) {
    e.preventDefault();

    if (!isDragging || !draggedEquipo) {
      resetDragState();
      return;
    }

    if (bloqueoTickets.activo) {
      toast.info(bloqueoTickets.mensaje || "No se pueden mover equipos mientras haya tickets abiertos en este laboratorio.");
      resetDragState();
      return;
    }

    handleDrop(x, y);
    resetDragState();
  }

  function resetDragState() {
    if (draggedElement) {
      draggedElement.style.opacity = "";
      draggedElement.style.transform = "";
    }
    setIsDragging(false);
    setDraggedEquipo(null);
    setDraggedFromSlot(null);
    setTouchStartPos(null);
    setDraggedElement(null);
    setIsOverDropZone(false);
  }

  // Manejar drop en zona de equipos disponibles (para desasignar)
  function handleDropToAvailableZone(e: React.DragEvent) {
    e.preventDefault();
    setIsOverDropZone(false);

    if (bloqueoTickets.activo) {
      toast.info(bloqueoTickets.mensaje || "No se pueden mover equipos mientras haya tickets abiertos en este laboratorio.");
      resetDragState();
      return;
    }

    // Solo permitir si el equipo viene de un slot (tiene draggedFromSlot)
    if (!draggedEquipo || !draggedFromSlot) {
      setDraggedEquipo(null);
      setDraggedFromSlot(null);
      return;
    }

    // Determinar nuevo estado operativo al quitar (ACTIVO → INACTIVO)
    const nuevoEstadoOperativo: EstadoOperativo = draggedEquipo.estadoOperativo === "ACTIVO" ? "INACTIVO" : draggedEquipo.estadoOperativo;

    // Preparar el grid actualizado quitando el equipo del slot
    const updatedGrid = grid.map((row) => row.map((s) => {
      if (s.y === draggedFromSlot.y && s.x === draggedFromSlot.x) {
        return { ...s, equipoId: undefined, equipo: undefined };
      }
      return s;
    }));

    // ✅ ACTUALIZACIÓN OPTIMISTA: Actualizar UI PRIMERO (instantáneo)
    setGrid(updatedGrid);

    // Agregar el equipo a la lista de disponibles
    const equipoActualizado = { ...draggedEquipo, estadoOperativo: nuevoEstadoOperativo, laboratorioId: undefined };
    setEquiposDisponibles(prev => {
      // Verificar que no esté ya en la lista (prevenir duplicados)
      if (prev.find(eq => eq.id === draggedEquipo.id)) {
        return prev;
      }
      return [...prev, equipoActualizado];
    });

    const mensaje = nuevoEstadoOperativo === "INACTIVO"
      ? "Equipo removido y cambiado a INACTIVO"
      : `Equipo removido del laboratorio (mantiene estado: ${nuevoEstadoOperativo})`;
    toast.success(mensaje);

    // ✅ GUARDAR EN BACKGROUND (no bloqueante)
    const updatePromises = [
      fetch(`/api/laboratorios/${labId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ layoutJson: updatedGrid }),
      }),
      fetch(`/api/equipos_api/${draggedEquipo.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          estadoOperativo: nuevoEstadoOperativo,
          laboratorioId: null,
        }),
      })
    ];

    Promise.all(updatePromises)
      .then(() => {
        // Publicar evento SOLO para otras ventanas
        try {
          const bc = new BroadcastChannel('equipos-updated');
          bc.postMessage({
            type: 'laboratorio-updated',
            laboratorioId: labId,
            timestamp: Date.now()
          });
          console.log('📢 Evento publicado para otras ventanas');
          setTimeout(() => bc.close(), 100);
        } catch (e) {
          console.warn('No se pudo publicar evento:', e);
        }
      })
      .catch(err => {
        console.error("Error guardando cambios:", err);
        toast.error("Error al guardar, por favor recarga la página");
      });

    setDraggedEquipo(null);
    setDraggedFromSlot(null);
  }

  function handleDragOverAvailableZone(e: React.DragEvent) {
    e.preventDefault();
    // Solo mostrar feedback si viene de un slot
    if (draggedFromSlot) {
      setIsOverDropZone(true);
    }
  }

  function handleDragLeaveAvailableZone() {
    setIsOverDropZone(false);
  }

  async function handleDrop(x: number, y: number) {
    if (bloqueoTickets.activo) {
      toast.info(bloqueoTickets.mensaje || "No se pueden mover equipos mientras haya tickets abiertos en este laboratorio.");
      resetDragState();
      return;
    }
    if (!draggedEquipo) return;

    const slot = grid[y][x];

    // Validaciones
    if (slot.type === "PASILLO" || slot.type === "BLOQUEADO") {
      toast.error("No puedes colocar equipos en este slot");
      setDraggedEquipo(null);
      setDraggedFromSlot(null);
      return;
    }

    if (slot.type === "PROYECTOR" && !draggedEquipo.tipo.nombre.toLowerCase().includes("proyector")) {
      toast.error("Solo proyectores pueden ir en este slot");
      setDraggedEquipo(null);
      setDraggedFromSlot(null);
      return;
    }

    if (slot.type === "DOCENTE" && draggedEquipo.rol !== "DOCENTE") {
      toast.error("Solo equipos con rol DOCENTE pueden ir aquí");
      setDraggedEquipo(null);
      setDraggedFromSlot(null);
      return;
    }

    if (slot.type === "ESTUDIANTE" && draggedEquipo.rol === "DOCENTE") {
      toast.error("Equipos DOCENTE deben ir en slots de docente");
      setDraggedEquipo(null);
      setDraggedFromSlot(null);
      return;
    }

    // Si ya hay equipo en el slot, intercambiar
    const prevEquipo = slot.equipo;

    // Determinar nuevo estado del equipo que se está colocando
    // Cambiar a ACTIVO cuando se asigna (excepto si está DADO_BAJA)
    // El estado técnico (FALLA_REPORTADA, EN_REPARACION) se mantiene independiente
    const nuevoEstadoDragged: EstadoOperativo = draggedEquipo.estadoOperativo === "DADO_BAJA" ? "DADO_BAJA" : "ACTIVO";
    const nuevoEstadoPrev: EstadoOperativo | undefined = prevEquipo && prevEquipo.estadoOperativo === "ACTIVO" ? "INACTIVO" : prevEquipo?.estadoOperativo;

    // Preparar el grid actualizado con los equipos completos
    const updatedGrid = grid.map((row) => row.map((s) => {
      // Quitar del slot anterior si viene de otro slot
      if (draggedFromSlot && s.y === draggedFromSlot.y && s.x === draggedFromSlot.x) {
        if (prevEquipo) {
          // Si había equipo previo, intercambiar (mantiene su estado)
          return { ...s, equipoId: prevEquipo.id, equipo: prevEquipo };
        }
        // Si no había equipo previo, limpiar el slot
        return { ...s, equipoId: undefined, equipo: undefined };
      }

      // Colocar en nuevo slot con el equipo completo actualizado
      if (s.y === y && s.x === x) {
        const equipoActualizado = { ...draggedEquipo, estadoOperativo: nuevoEstadoDragged, laboratorioId: labId };
        return { ...s, equipoId: draggedEquipo.id, equipo: equipoActualizado };
      }

      return s;
    }));

    // ✅ ACTUALIZACIÓN OPTIMISTA: Actualizar UI PRIMERO (instantáneo)
    setGrid(updatedGrid);

    // Actualizar la lista de equipos disponibles localmente
    if (!draggedFromSlot) {
      setEquiposDisponibles(prev => prev.filter(eq => eq.id !== draggedEquipo.id));
    }
    if (prevEquipo && !draggedFromSlot) {
      const equipoParaLista = { ...prevEquipo, estadoOperativo: nuevoEstadoPrev as EstadoOperativo, laboratorioId: undefined };
      setEquiposDisponibles(prev => [...prev, equipoParaLista]);
    }

    const mensajeAsignacion = nuevoEstadoDragged === "ACTIVO"
      ? "Equipo asignado y activado correctamente"
      : `Equipo asignado (estado: ${nuevoEstadoDragged})`;
    toast.success(mensajeAsignacion);

    // ✅ GUARDAR EN BACKGROUND (no bloqueante)
    try {
      // 1. Guardar layout
      const layoutPromise = fetch(`/api/laboratorios/${labId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ layoutJson: updatedGrid }),
      });

      // 2. Actualizar estados de equipos
      const updatePromises = [layoutPromise];

      updatePromises.push(
        fetch(`/api/equipos_api/${draggedEquipo.id}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            estadoOperativo: nuevoEstadoDragged,
            laboratorioId: labId,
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
                laboratorioId: labId,
              }),
            })
          );
        } else {
          updatePromises.push(
            fetch(`/api/equipos_api/${prevEquipo.id}`, {
              method: "PUT",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                estadoOperativo: nuevoEstadoPrev,
                laboratorioId: null,
              }),
            })
          );
        }
      }

      // Ejecutar todo en background sin await
      Promise.all(updatePromises)
        .then(() => {
          // Publicar evento SOLO para otras ventanas (MapaPisos, etc.)
          // NO para esta ventana (ya tenemos actualización optimista)
          try {
            const bc = new BroadcastChannel('equipos-updated');
            bc.postMessage({
              type: 'laboratorio-updated',
              laboratorioId: labId,
              timestamp: Date.now()
            });
            console.log('📢 Evento publicado para otras ventanas');
            setTimeout(() => bc.close(), 100);
          } catch (e) {
            console.warn('No se pudo publicar evento:', e);
          }
        })
        .catch(err => {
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
    if (bloqueoTickets.activo) {
      toast.info(bloqueoTickets.mensaje || "No se pueden mover equipos mientras haya tickets abiertos en este laboratorio.");
      return;
    }
    const slot = grid[y][x];
    if (!slot.equipo || !slot.equipoId) return;

    // Determinar nuevo estado al quitar:
    // - ACTIVO → INACTIVO
    // - Otros estados (FALLA_REPORTADA, EN_REPARACION) → mantener
    const nuevoEstado: EstadoOperativo = slot.equipo.estadoOperativo === "ACTIVO" ? "INACTIVO" : slot.equipo.estadoOperativo;

    // Preparar el grid actualizado
    const updatedGrid = grid.map((row) => row.map((s) => {
      if (s.y === y && s.x === x) {
        return { ...s, equipoId: undefined, equipo: undefined };
      }
      return s;
    }));

    // ✅ ACTUALIZACIÓN OPTIMISTA: Actualizar UI PRIMERO (instantáneo)
    setGrid(updatedGrid);

    // Actualizar la lista de equipos disponibles localmente
    const equipoActualizado = { ...slot.equipo, estadoOperativo: nuevoEstado, laboratorioId: undefined };
    setEquiposDisponibles(prev => {
      const nuevosEquipos = [...prev, equipoActualizado];
      // Actualizar tipos disponibles
      const nuevosTipos = Array.from(new Set(nuevosEquipos.map(eq => eq.tipo.nombre))).sort() as string[];
      setTiposDisponibles(nuevosTipos);
      return nuevosEquipos;
    });

    const mensaje = nuevoEstado === "INACTIVO"
      ? "Equipo removido y cambiado a INACTIVO"
      : `Equipo removido del laboratorio (mantiene estado: ${nuevoEstado})`;
    toast.success(mensaje);

    // ✅ GUARDAR EN BACKGROUND (no bloqueante)
    try {
      const updatePromises = [
        fetch(`/api/laboratorios/${labId}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ layoutJson: updatedGrid }),
        }),
        fetch(`/api/equipos_api/${slot.equipoId}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            estadoOperativo: nuevoEstado,
            laboratorioId: null,
          }),
        })
      ];

      Promise.all(updatePromises)
        .then(() => {
          // Publicar evento SOLO para otras ventanas
          try {
            const bc = new BroadcastChannel('equipos-updated');
            bc.postMessage({
              type: 'laboratorio-updated',
              laboratorioId: labId,
              timestamp: Date.now()
            });
            console.log('📢 Evento publicado para otras ventanas');
            setTimeout(() => bc.close(), 100);
          } catch (e) {
            console.warn('No se pudo publicar evento:', e);
          }
        })
        .catch(err => {
          console.error("Error guardando cambios:", err);
          toast.error("Error al guardar, por favor recarga la página");
        });
    } catch (error) {
      console.error("Error al quitar equipo:", error);
      toast.error("Error al quitar el equipo");
    }
  }


  // ------------------- UI Helpers -------------------
  function getSlotColor(type: SlotType, hasEquipo: boolean) {
    if (type === "PASILLO") return "bg-gray-100 dark:bg-zinc-800/60 cursor-not-allowed";
    if (type === "BLOQUEADO") return "bg-gray-300 border-gray-400 dark:bg-zinc-700 dark:border-zinc-500 cursor-not-allowed";
    if (type === "PROYECTOR") {
      return hasEquipo
        ? "bg-purple-100 border-purple-400 dark:bg-purple-500/20 dark:border-purple-400/60"
        : "bg-purple-50 border-purple-300 border-dashed dark:bg-purple-500/20 dark:border-purple-400/50";
    }
    if (type === "DOCENTE") {
      return hasEquipo
        ? "bg-blue-100 border-blue-400 dark:bg-blue-500/20 dark:border-blue-400/60"
        : "bg-blue-50 border-blue-300 border-dashed dark:bg-blue-500/20 dark:border-blue-400/50";
    }
    return hasEquipo
      ? "bg-green-100 border-green-400 dark:bg-green-500/20 dark:border-green-400/60"
      : "bg-white border-gray-300 border-dashed dark:bg-zinc-800 dark:border-zinc-600";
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
      default:
        return null;
    }
  }

  const equiposFiltrados = equiposDisponibles.filter((eq) => {
    const searchLower = searchTerm.toLowerCase();
    const matchesSearch =
      eq.codigoQR?.toLowerCase().includes(searchLower) ||
      eq.tipo.nombre.toLowerCase().includes(searchLower) ||
      eq.marca?.nombre.toLowerCase().includes(searchLower) ||
      eq.modelo?.nombre.toLowerCase().includes(searchLower);

    const matchesTipo =
      tiposFiltro.length === 0 || tiposFiltro.includes(eq.tipo.nombre);

    const matchesEstadoTecnico =
      estadoTecnicoFiltro.length === 0 || estadoTecnicoFiltro.includes(eq.estadoTecnico);

    return matchesSearch && matchesTipo && matchesEstadoTecnico;
  });

  // Paginación usando el hook personalizado
  const {
    currentPage,
    setCurrentPage,
    totalPages,
    paginatedItems: paginatedEquipos,
    resetPage,
    itemsPerPage,
    totalItems,
  } = usePagination(equiposFiltrados, 10);

  // Resetear a página 0 cuando cambien los filtros
  useEffect(() => {
    resetPage();
  }, [searchTerm, tiposFiltro, estadoTecnicoFiltro, resetPage]);

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-gray-50 dark:bg-zinc-950">
        <div className="flex flex-col items-center gap-3">
          <RefreshCw className="w-8 h-8 animate-spin text-red-600" />
          <p className="text-gray-600">Cargando...</p>
        </div>

        {bloqueoTickets.activo && (
          <div className="mb-4 bg-amber-50 border border-amber-200 text-amber-900 rounded-xl p-4 shadow-sm">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-amber-600 mt-0.5" />
              <div>
                <p className="text-sm font-semibold">Movimiento bloqueado</p>
                <p className="text-sm mt-1">{bloqueoTickets.mensaje || "Hay tickets abiertos en este laboratorio. Cierra o mueve los tickets antes de reorganizar los equipos."}</p>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  const totalSlots = grid.flat().filter((s) => s.type !== "PASILLO" && s.type !== "BLOQUEADO").length;
  const slotsOcupados = grid.flat().filter((s) => s.equipoId).length;

  return (
    <div className="flex flex-col min-h-screen bg-gray-50 dark:bg-zinc-950">
      <main className="flex-1 p-4 sm:p-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-6">
          <div>
            <h1 className="text-2xl font-semibold text-gray-800">
              Asignar Equipos: {laboratorio?.nombre}
            </h1>
            <p className="text-sm text-gray-500 mt-1">
              Arrastra equipos a los slots del laboratorio
            </p>
          </div>
          <div className="flex gap-2">
            <button
              onClick={() => router.push(`/admin/laboratorios/${labId}/layout`)}
              className="inline-flex items-center gap-2 text-sm px-4 py-2 border border-gray-300 rounded-lg hover:bg-gray-50 transition"
            >
              <LayoutGrid className="w-4 h-4" />
              Editar Layout
            </button>
            <button
              onClick={() => setAutoAssignOpen(true)}
              disabled={bloqueoTickets.activo || equiposDisponibles.length === 0}
              className="inline-flex items-center gap-2 text-sm px-4 py-2 border border-gray-300 rounded-lg hover:bg-gray-50 transition disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Users className="w-4 h-4" />
              Asignar autom&aacute;tico
            </button>
            <button
              onClick={() => {
                if (bloqueoTickets.activo) {
                  toast.info(bloqueoTickets.mensaje || "No se pueden mover equipos mientras haya tickets abiertos en este laboratorio.");
                  return;
                }
                setRemoveAllModal(true);
              }}
              className="inline-flex items-center gap-2 text-sm px-4 py-2 border border-red-200 text-red-700 rounded-lg hover:bg-red-50 transition"
            >
              <Trash2 className="w-4 h-4" />
              Quitar todos
            </button>
            <button
              onClick={() => router.push(`/laboratorios/${labId}`)}
              className="inline-flex items-center gap-2 text-sm px-4 py-2 border border-gray-300 rounded-lg hover:bg-gray-50 transition"
            >
              <Monitor className="w-4 h-4" />
              Ver laboratorio
            </button>
            <button
              onClick={() => router.push("/admin/laboratorios/gestion")}
              className="inline-flex items-center gap-2 text-sm px-4 py-2 border border-gray-300 rounded-lg hover:bg-gray-50 transition"
            >
              <ArrowLeft className="w-4 h-4" />
              Volver
            </button>
          </div>
        </div>

        {bloqueoTickets.activo && (
          <div className="mb-6 bg-amber-50 border border-amber-200 text-amber-900 rounded-xl p-4 shadow-sm">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-amber-600 mt-0.5" />
              <div>
                <p className="text-sm font-semibold">Movimiento bloqueado</p>
                <p className="text-sm mt-1">{bloqueoTickets.mensaje || "Hay tickets abiertos en este laboratorio. Cierra o mueve los tickets antes de reorganizar los equipos."}</p>
              </div>
            </div>
          </div>
        )}

        {/* Stats */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
          <div className="bg-white dark:bg-zinc-900 rounded-lg border border-gray-200 dark:border-zinc-700 p-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-blue-100 rounded-lg flex items-center justify-center">
                <Monitor className="w-5 h-5 text-blue-600" />
              </div>
              <div>
                <p className="text-sm text-gray-500">Slots Totales</p>
                <p className="text-xl font-semibold">{totalSlots}</p>
              </div>
            </div>
          </div>
          <div className="bg-white dark:bg-zinc-900 rounded-lg border border-gray-200 dark:border-zinc-700 p-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-green-100 rounded-lg flex items-center justify-center">
                <Monitor className="w-5 h-5 text-green-600" />
              </div>
              <div>
                <p className="text-sm text-gray-500">Slots Ocupados</p>
                <p className="text-xl font-semibold">{slotsOcupados}</p>
              </div>
            </div>
          </div>
          <div className="bg-white dark:bg-zinc-900 rounded-lg border border-gray-200 dark:border-zinc-700 p-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-amber-100 rounded-lg flex items-center justify-center">
                <Monitor className="w-5 h-5 text-amber-600" />
              </div>
              <div>
                <p className="text-sm text-gray-500">Disponibles</p>
                <p className="text-xl font-semibold">{equiposFiltrados.length}</p>
              </div>
            </div>
          </div>
        </div>


        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Grid */}
          <div className="lg:col-span-2 bg-white dark:bg-zinc-900 rounded-xl shadow-sm border border-gray-200 dark:border-zinc-700 p-4 sm:p-6">
            <h2 className="text-lg font-semibold text-gray-800 mb-4">Layout del Laboratorio</h2>

            <div className="overflow-x-auto xl:overflow-visible pb-4">
              <div className="inline-block min-w-full">
                <div className="flex flex-col gap-1">
                  {grid.map((row, y) => (
                    <div key={y} className="flex gap-1 justify-center">
                      {row.map((slot, x) => {
                        const isPasillo = slot.type === "PASILLO";
                        const isProyector = slot.type === "PROYECTOR";

                        // Si es proyector, renderizar con diseño especial
                        if (isProyector) {
                          // Detectar pasillos adyacentes para orientación del pasillo de fondo
                          const hasLeftPasillo = x > 0 && (grid[y][x - 1]?.type === "PASILLO" || grid[y][x - 1]?.type === "PROYECTOR");
                          const hasRightPasillo = x < grid[y].length - 1 && (grid[y][x + 1]?.type === "PASILLO" || grid[y][x + 1]?.type === "PROYECTOR");
                          const hasTopPasillo = y > 0 && (grid[y - 1]?.[x]?.type === "PASILLO" || grid[y - 1]?.[x]?.type === "PROYECTOR");
                          const hasBottomPasillo = y < grid.length - 1 && (grid[y + 1]?.[x]?.type === "PASILLO" || grid[y + 1]?.[x]?.type === "PROYECTOR");

                          // Determinar bordes del pasillo de fondo
                          const pasilloFondoBorders = ["border-0"];
                          if (!hasTopPasillo) pasilloFondoBorders.push("border-t-2 border-t-gray-300 dark:border-t-zinc-600");
                          if (!hasBottomPasillo) pasilloFondoBorders.push("border-b-2 border-b-gray-300 dark:border-b-zinc-600");
                          if (!hasLeftPasillo) pasilloFondoBorders.push("border-l-2 border-l-gray-300 dark:border-l-zinc-600");
                          if (!hasRightPasillo) pasilloFondoBorders.push("border-r-2 border-r-gray-300 dark:border-r-zinc-600");

                          return (
                            <div key={`${slot.id}-${slot.equipoId || 'empty'}`} className="relative w-16 h-16 sm:w-20 sm:h-20 flex items-start justify-center">
                              {/* Pasillo de fondo */}
                              <div className={`absolute inset-0 bg-gray-100 dark:bg-zinc-800/60 ${pasilloFondoBorders.join(" ")}`} />

                              {/* Proyector flotante más pequeño */}
                              <div
                                onDragOver={handleDragOver}
                                onDrop={() => handleDrop(x, y)}
                                onTouchEnd={(e) => handleTouchEndOnSlot(e, x, y)}
                                className={`
                                  relative mt-1 w-12 h-10 sm:w-14 sm:h-12 z-10
                                  flex flex-col items-center justify-center transition-all
                                  ${slot.equipo && (slot.equipo.estadoTecnico === "FALLA_REPORTADA" || slot.equipo.estadoTecnico === "EN_REPARACION" || slot.equipo.estadoOperativo === "INACTIVO" || slot.equipo.estadoOperativo === "DADO_BAJA")
                                    ? "bg-red-100 border-red-400 dark:bg-red-500/20 dark:border-red-400/60"
                                    : slot.equipo
                                    ? "bg-purple-100 border-purple-400 dark:bg-purple-500/20 dark:border-purple-400/60"
                                    : "bg-purple-50 border-purple-300 border-dashed dark:bg-purple-500/20 dark:border-purple-400/50"
                                  }
                                  border-2 rounded-lg
                                  cursor-pointer hover:shadow-md active:scale-95
                                `}
                              >
                                {slot.equipo ? (
                                  <div
                                    draggable={!bloqueoTickets.activo}
                                    onDragStart={(e) => {
                                      if (bloqueoTickets.activo) {
                                        e.preventDefault();
                                        toast.info(bloqueoTickets.mensaje || "No se pueden mover equipos mientras haya tickets abiertos en este laboratorio.");
                                        return;
                                      }
                                      handleDragStartFromSlot(slot.equipo!, x, y);
                                      if (e.currentTarget instanceof HTMLElement) {
                                        e.currentTarget.style.opacity = "0.4";
                                      }
                                    }}
                                    onDragEnd={(e) => {
                                      if (e.currentTarget instanceof HTMLElement) {
                                        e.currentTarget.style.opacity = "1";
                                      }
                                      resetDragState();
                                    }}
                                    onTouchStart={(e) => handleTouchStartFromSlot(e, slot.equipo!, x, y)}
                                    onTouchMove={handleTouchMove}
                                    onClick={() => abrirModalEquipo(slot.equipo!)}
                                    className="w-full h-full flex flex-col items-center justify-center cursor-move group touch-none transition-opacity duration-150 relative"
                                  >
                                    <TipoIcon iconName={slot.equipo.tipo.icono} className={`w-5 h-5 ${getEstadoColors(slot.equipo.estadoOperativo, slot.equipo.estadoTecnico).text.replace('text-', 'text-purple-')}`} />
                                    {slot.equipo.rol === "DOCENTE" && (
                                      <User className="absolute bottom-0.5 right-0.5 w-4 h-4 sm:w-5 sm:h-5 bg-blue-500 text-white rounded-full p-0.5" />
                                    )}
                                    {(slot.equipo.estadoTecnico === "FALLA_REPORTADA" || slot.equipo.estadoTecnico === "EN_REPARACION" || slot.equipo.estadoOperativo === "INACTIVO" || slot.equipo.estadoOperativo === "DADO_BAJA") && (
                                      <AlertTriangle className="absolute top-0.5 right-0.5 w-3 h-3 sm:w-4 sm:h-4 text-red-600 bg-white rounded-full p-0.5" />
                                    )}
                                    <button
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        quitarEquipo(x, y);
                                      }}
                                      className={`absolute top-0 right-0 bg-red-500 text-white rounded-full w-4 h-4 flex items-center justify-center text-[10px] hover:bg-red-600 opacity-0 group-hover:opacity-100 transition z-10 ${bloqueoTickets.activo ? "opacity-50 pointer-events-none" : ""}`}
                                      disabled={bloqueoTickets.activo}
                                    >
                                      ×
                                    </button>
                                  </div>
                                ) : (
                                  <div className="flex flex-col items-center justify-center">
                                    <Projector className="w-4 h-4 text-purple-600" />
                                    <span className="text-[7px] sm:text-[8px] text-gray-500 mt-0.5 text-center leading-tight">
                                      {slot.label}
                                    </span>
                                  </div>
                                )}
                              </div>
                            </div>
                          );
                        }

                        // Si es pasillo, renderizar con puentes visuales
                        if (isPasillo) {
                          const pasilloInfo = getPasilloStyles(x, y);

                          return (
                            <div
                              key={`${slot.id}-${slot.equipoId || 'empty'}`}
                              className={`
                                relative w-16 h-16 sm:w-20 sm:h-20
                                flex flex-col items-center justify-center transition-all
                                ${getSlotColor(slot.type, !!slot.equipo)}
                                ${pasilloInfo.borders}
                              `}
                            >
                              {/* Puentes */}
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
                            </div>
                          );
                        }

                        return (
                        <div
                          key={`${slot.id}-${slot.equipoId || 'empty'}`}
                          onDragOver={handleDragOver}
                          onDrop={() => handleDrop(x, y)}
                          onTouchEnd={(e) => handleTouchEndOnSlot(e, x, y)}
                          className={`
                            relative w-16 h-16 sm:w-20 sm:h-20
                            flex flex-col items-center justify-center transition-all
                            ${slot.equipo && (slot.equipo.estadoTecnico === "FALLA_REPORTADA" || slot.equipo.estadoTecnico === "EN_REPARACION" || slot.equipo.estadoOperativo === "INACTIVO" || slot.equipo.estadoOperativo === "DADO_BAJA")
                              ? "bg-red-100 border-red-400 dark:bg-red-500/20 dark:border-red-400/60"
                              : getSlotColor(slot.type, !!slot.equipo)
                            }
                            border-2
                            ${getSlotBorderRadius(slot, x, y)}
                            ${
                              !isPasillo && slot.type !== "BLOQUEADO"
                                ? "cursor-pointer hover:shadow-md active:scale-95"
                                : ""
                            }
                          `}
                        >
                          {slot.equipo ? (
                            <div
                              draggable
                              onDragStart={(e) => {
                                handleDragStartFromSlot(slot.equipo!, x, y);
                                if (e.currentTarget instanceof HTMLElement) {
                                  e.currentTarget.style.opacity = "0.4";
                                }
                              }}
                              onDragEnd={(e) => {
                                if (e.currentTarget instanceof HTMLElement) {
                                  e.currentTarget.style.opacity = "1";
                                }
                                resetDragState();
                              }}
                              onTouchStart={(e) => handleTouchStartFromSlot(e, slot.equipo!, x, y)}
                              onTouchMove={handleTouchMove}
                              onClick={() => abrirModalEquipo(slot.equipo!)}
                              className="w-full h-full flex flex-col items-center justify-center p-1 cursor-move group touch-none transition-opacity duration-150 relative"
                            >
                              <TipoIcon iconName={slot.equipo.tipo.icono} className={`w-6 h-6 ${getEstadoColors(slot.equipo.estadoOperativo, slot.equipo.estadoTecnico).text}`} />
                              {slot.equipo.rol === "DOCENTE" && (
                                <User className="absolute bottom-0.5 right-0.5 w-4 h-4 sm:w-5 sm:h-5 bg-blue-500 text-white rounded-full p-0.5" />
                              )}
                              {(slot.equipo.estadoTecnico === "FALLA_REPORTADA" || slot.equipo.estadoTecnico === "EN_REPARACION" || slot.equipo.estadoOperativo === "INACTIVO" || slot.equipo.estadoOperativo === "DADO_BAJA") && (
                                <AlertTriangle className="absolute top-0.5 right-0.5 w-3 h-3 sm:w-4 sm:h-4 text-red-600 bg-white rounded-full p-0.5" />
                              )}
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  quitarEquipo(x, y);
                                }}
                                className="absolute top-0.5 right-0.5 bg-red-500 text-white rounded-full w-5 h-5 flex items-center justify-center text-xs hover:bg-red-600 opacity-0 group-hover:opacity-100 transition z-10"
                              >
                                ×
                              </button>
                            </div>
                          ) : (
                            <div className="flex flex-col items-center justify-center p-1">
                              {getSlotIcon(slot.type)}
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

            {/* Leyenda */}
            <div className="mt-6 pt-4 border-t border-gray-200">
              <div className="flex flex-wrap gap-4 justify-center text-xs">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 bg-blue-100 border-2 border-blue-400 rounded-lg flex items-center justify-center">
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
                  <div className="w-8 h-8 bg-gray-100 dark:bg-zinc-800 border-2 border-gray-300 dark:border-zinc-600 rounded-lg"></div>
                  <span className="text-gray-600">Pasillo</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 bg-gray-300 border-2 border-gray-400 rounded-lg flex items-center justify-center">
                    <X className="w-4 h-4 text-gray-600" />
                  </div>
                  <span className="text-gray-600">Bloqueado</span>
                </div>
              </div>
            </div>
          </div>

          {/* Panel de equipos */}
          <div
            className={`bg-white rounded-xl shadow-sm border-2 p-4 sm:p-6 transition-all duration-300 flex flex-col ${
              isOverDropZone
                ? "border-indigo-400 bg-indigo-50/50 ring-2 ring-indigo-200/50 shadow-lg"
                : "border-gray-200/60"
            }`}
            onDrop={handleDropToAvailableZone}
            onDragOver={handleDragOverAvailableZone}
            onDragLeave={handleDragLeaveAvailableZone}
          >
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-semibold text-gray-800">Equipos Disponibles</h2>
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
                {(estadoTecnicoFiltro.length > 0 || tiposFiltro.length > 0) && (
                  <button
                    onClick={() => {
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

              <div className="p-3 bg-amber-50/50 rounded-lg border border-amber-100">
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
                          ? "bg-amber-500 text-white shadow-sm hover:bg-amber-600"
                          : "bg-white text-gray-600 border border-gray-200 hover:border-amber-300 hover:bg-amber-50"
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
                            : "bg-white text-gray-600 border border-gray-200 hover:border-blue-300 hover:bg-blue-50"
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
            <div className="grid grid-cols-2 gap-3 flex-1 overflow-y-auto p-1 mb-4">
              {loadingEquipos ? (
                <>
                  {[1, 2, 3, 4, 5, 6].map((i) => (
                    <div key={i} className="aspect-square p-3 bg-gray-100 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-700 rounded-xl animate-pulse">
                      <div className="flex flex-col gap-2 h-full">
                        <div className="flex items-center justify-between">
                          <div className="w-7 h-7 bg-gray-300 rounded-lg" />
                          <div className="h-4 w-16 bg-gray-300 rounded-full" />
                        </div>
                        <div className="h-4 w-20 bg-gray-300 rounded" />
                        <div className="h-3 w-full bg-gray-300 rounded" />
                        <div className="mt-auto h-5 w-full bg-gray-300 rounded-full" />
                      </div>
                    </div>
                  ))}
                </>
              ) : equiposFiltrados.length === 0 ? (
                <p className="text-sm text-gray-500 text-center py-8 col-span-2">
                  No hay equipos disponibles con los filtros seleccionados
                </p>
              ) : (
                paginatedEquipos.map((equipo) => (
                  <div
                    key={equipo.id}
                    draggable={!bloqueoTickets.activo}
                    onDragStart={(e) => {
                      if (bloqueoTickets.activo) {
                        e.preventDefault();
                        toast.info(bloqueoTickets.mensaje || "No se pueden mover equipos mientras haya tickets abiertos en este laboratorio.");
                        return;
                      }
                      handleDragStartEquipo(equipo);
                      if (e.dataTransfer) {
                        e.dataTransfer.effectAllowed = "move";
                        // Crear una imagen de arrastre más pequeña
                        const dragImage = e.currentTarget.cloneNode(true) as HTMLElement;
                        dragImage.style.width = '60px';
                        dragImage.style.height = '60px';
                        dragImage.style.position = 'absolute';
                        dragImage.style.top = '-1000px';
                        document.body.appendChild(dragImage);
                        e.dataTransfer.setDragImage(dragImage, 30, 30);
                        setTimeout(() => document.body.removeChild(dragImage), 0);
                      }
                      if (e.currentTarget instanceof HTMLElement) {
                        e.currentTarget.style.opacity = "0.5";
                        e.currentTarget.style.transform = "scale(0.8)";
                      }
                    }}
                    onDragEnd={(e) => {
                      if (e.currentTarget instanceof HTMLElement) {
                        e.currentTarget.style.opacity = "1";
                        e.currentTarget.style.transform = "scale(1)";
                      }
                      setDraggedEquipo(null);
                      setDraggedFromSlot(null);
                    }}
                    onTouchStart={(e) => handleTouchStartEquipo(e, equipo)}
                    onTouchMove={handleTouchMove}
                    onTouchEnd={resetDragState}
                    className={`aspect-square p-3 bg-gradient-to-br ${getEstadoColors(equipo.estadoOperativo, equipo.estadoTecnico).bg} border-2 ${getEstadoColors(equipo.estadoOperativo, equipo.estadoTecnico).border} rounded-xl hover:shadow-md transition-all duration-200 cursor-move hover:border-indigo-300 group active:scale-[0.97] touch-none flex flex-col justify-between`}
                  >
                    <div className="flex flex-col gap-2">
                      <div className="flex items-center justify-between">
                        <div className={`w-7 h-7 bg-gradient-to-br ${getEstadoColors(equipo.estadoOperativo, equipo.estadoTecnico).iconBg} rounded-lg flex items-center justify-center flex-shrink-0 relative`}>
                          <TipoIcon iconName={equipo.tipo.icono} className={`w-3.5 h-3.5 ${getEstadoColors(equipo.estadoOperativo, equipo.estadoTecnico).text}`} />
                          {equipo.rol === "DOCENTE" && (
                            <User className="absolute -bottom-0.5 -right-0.5 w-4 h-4 sm:w-5 sm:h-5 bg-blue-500 text-white rounded-full p-0.5" />
                          )}
                          {(equipo.estadoTecnico === "FALLA_REPORTADA" || equipo.estadoTecnico === "EN_REPARACION" || equipo.estadoOperativo === "INACTIVO" || equipo.estadoOperativo === "DADO_BAJA") && (
                            <AlertTriangle className="absolute -top-1 -right-1 w-3 h-3 text-red-600 bg-white rounded-full p-0.5" />
                          )}
                        </div>
                        {equipo.tipo.nombre.toLowerCase().includes("proyector") ? (
                          <span className="text-[9px] px-1.5 py-0.5 rounded-full font-medium bg-purple-100 text-purple-700">
                            PROYECTOR
                          </span>
                        ) : equipo.rol && (
                          <span
                            className={`text-[9px] px-1.5 py-0.5 rounded-full font-medium ${
                              equipo.rol === "DOCENTE"
                                ? "bg-blue-100 text-blue-700"
                                : "bg-emerald-100 text-emerald-700"
                            }`}
                          >
                            {equipo.rol}
                          </span>
                        )}
                      </div>
                      <span className={`text-xs font-semibold ${getEstadoColors(equipo.estadoOperativo, equipo.estadoTecnico).text} line-clamp-1`}>
                        {equipo.codigoQR || `#${equipo.id}`}
                      </span>
                      <p className={`text-[10px] ${getEstadoColors(equipo.estadoOperativo, equipo.estadoTecnico).text} opacity-90 line-clamp-2 leading-tight`}>
                        {equipo.tipo.nombre}
                        {equipo.marca && ` • ${equipo.marca.nombre}`}
                      </p>
                    </div>
                    <div className="mt-auto">
                      <span
                        className={`inline-flex items-center text-[9px] px-2 py-1 rounded-full font-medium w-full justify-center ${getEstadoColors(equipo.estadoOperativo, equipo.estadoTecnico).badgeBg} ${getEstadoColors(equipo.estadoOperativo, equipo.estadoTecnico).badgeText}`}
                      >
                        <span className={`w-1 h-1 rounded-full mr-1 ${
                          equipo.estadoTecnico === "FALLA_REPORTADA"
                            ? "bg-red-500"
                            : equipo.estadoTecnico === "EN_REPARACION"
                            ? "bg-amber-500"
                            : equipo.estadoOperativo === "ACTIVO"
                            ? "bg-green-500"
                            : equipo.estadoOperativo === "INACTIVO"
                            ? "bg-blue-500"
                            : "bg-gray-500"
                        }`}></span>
                        {equipo.estadoTecnico === "FALLA_REPORTADA" ? "FALLA" : equipo.estadoTecnico === "EN_REPARACION" ? "REPARACIÓN" : equipo.estadoOperativo === "ACTIVO" ? "ACTIVO" : equipo.estadoOperativo === "INACTIVO" ? "INACTIVO" : `${equipo.estadoOperativo}/${equipo.estadoTecnico}`}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Paginación */}
            <Pagination
              currentPage={currentPage}
              totalPages={totalPages}
              onPageChange={setCurrentPage}
              totalItems={totalItems}
              itemsPerPage={itemsPerPage}
              className="py-3"
            />

            {/* Instrucciones - al final */}
            <div className="p-3 bg-indigo-50/50 border border-indigo-100 rounded-lg space-y-2 mt-auto">
              <div className="flex items-start gap-2">
                <div className="w-5 h-5 bg-indigo-100 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5">
                  <Lightbulb className="w-3 h-3 text-indigo-600" />
                </div>
                <p className="text-xs text-indigo-900 leading-relaxed">
                  <strong className="font-semibold">Asignar:</strong> Arrastra equipos al grid para activarlos
                </p>
              </div>
              <div className="flex items-start gap-2">
                <div className="w-5 h-5 bg-indigo-100 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5">
                  <Lightbulb className="w-3 h-3 text-indigo-600" />
                </div>
                <p className="text-xs text-indigo-900 leading-relaxed">
                  <strong className="font-semibold">Desasignar:</strong> Arrastra desde el grid a esta zona
                </p>
              </div>
              <div className="flex items-start gap-2">
                <div className="w-5 h-5 bg-amber-100 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5">
                  <Lightbulb className="w-3 h-3 text-amber-600" />
                </div>
                <p className="text-xs text-amber-900 leading-relaxed">
                  Los equipos con fallas mantienen su estado al moverlos
                </p>
              </div>
            </div>
          </div>
        </div>

      </main>

      {/* Modal asignación automática */}
      {autoAssignOpen && (
        <div
          className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4"
          onClick={() => {
            if (!autoAssigning) {
              setAutoAssignOpen(false);
              resetAutoAssignSelection();
            }
          }}
        >
          <div
            className="bg-white dark:bg-zinc-900 rounded-xl shadow-2xl w-full max-w-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 dark:border-zinc-800">
              <div>
                <h3 className="text-lg font-semibold text-gray-900 dark:text-white">Asignar equipos automáticamente</h3>
                <p className="text-sm text-gray-600 dark:text-gray-400">Selecciona equipos disponibles para colocarlos en el layout según su tipo.</p>
              </div>
              <button
                onClick={() => {
                  if (!autoAssigning) {
                    setAutoAssignOpen(false);
                    resetAutoAssignSelection();
                  }
                }}
                className="text-gray-500 hover:text-gray-700 dark:hover:text-gray-200"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4 max-h-[70vh] overflow-y-auto">
              {equiposDisponibles.length === 0 ? (
                <p className="text-sm text-gray-600">No hay equipos disponibles para asignar.</p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {equiposDisponibles.map((eq) => {
                    const checked = selectedAutoEquipos.includes(eq.id);
                    return (
                      <label
                        key={eq.id}
                        className={`flex items-center gap-3 border rounded-lg p-3 cursor-pointer transition ${checked ? "border-red-500 bg-red-50 dark:bg-red-500/10" : "border-gray-200 dark:border-zinc-700"}`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleSelectAutoEquipo(eq.id)}
                          className="h-4 w-4 text-red-600 border-gray-300 rounded"
                        />
                        <div className="flex flex-col">
                          <span className="text-sm font-medium text-gray-900 dark:text-white">{eq.tipo?.nombre || "Equipo"}</span>
                          <span className="text-xs text-gray-600 dark:text-gray-400">{eq.codigoQR || `#${eq.id}`} · {eq.rol || "ESTUDIANTE"}</span>
                        </div>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="px-6 py-4 border-t border-gray-200 dark:border-zinc-800 flex justify-end gap-2">
              <button
                onClick={() => {
                  if (!autoAssigning) {
                    setAutoAssignOpen(false);
                    resetAutoAssignSelection();
                  }
                }}
                className="px-4 py-2 text-sm border border-gray-300 rounded-lg hover:bg-gray-50 transition"
                disabled={autoAssigning}
              >
                Cancelar
              </button>
              <button
                onClick={asignarEquiposAutomaticamente}
                disabled={autoAssigning || selectedAutoEquipos.length === 0}
                className="px-4 py-2 text-sm bg-red-600 hover:bg-red-700 text-white rounded-lg transition disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {autoAssigning ? "Asignando..." : "Asignar seleccionados"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal quitar todos los equipos */}
      {removeAllModal && (
        <div
          className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4"
          onClick={() => {
            if (!removingAll) resetRemoveAllModal();
          }}
        >
          <div
            className="bg-white dark:bg-zinc-900 rounded-xl shadow-2xl w-full max-w-xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 dark:border-zinc-800">
              <div>
                <h3 className="text-lg font-semibold text-gray-900 dark:text-white">Quitar todos los equipos</h3>
                <p className="text-sm text-gray-600 dark:text-gray-400">
                  Los equipos se desasignarán y quedarán disponibles. Los que estaban activos pasarán a INACTIVO.
                </p>
              </div>
              <button
                onClick={() => {
                  if (!removingAll) resetRemoveAllModal();
                }}
                className="text-gray-500 hover:text-gray-700 dark:hover:text-gray-200"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div className="flex items-start gap-3 bg-amber-50 border border-amber-200 text-amber-900 rounded-lg p-3">
                <AlertTriangle className="w-5 h-5 mt-0.5" />
                <div className="text-sm">
                  <p className="font-semibold">¿Seguro que deseas quitar todos?</p>
                  <p className="mt-1">
                    Esto desasignará todos los equipos del laboratorio, los moverá a la lista de disponibles y cambiará su estado
                    operativo a INACTIVO (si estaban ACTIVO).
                  </p>
                </div>
              </div>

              <label className="flex items-start gap-2 text-sm text-gray-800 dark:text-gray-200">
                <input
                  type="checkbox"
                  className="mt-1 h-4 w-4 text-red-600 border-gray-300 rounded"
                  checked={removeAllChecks.confirmUso}
                  onChange={(e) => setRemoveAllChecks((prev) => ({ ...prev, confirmUso: e.target.checked }))}
                />
                <span>Entiendo que los equipos se desasignarán y pasarán a la lista de disponibles.</span>
              </label>
              <label className="flex items-start gap-2 text-sm text-gray-800 dark:text-gray-200">
                <input
                  type="checkbox"
                  className="mt-1 h-4 w-4 text-red-600 border-gray-300 rounded"
                  checked={removeAllChecks.confirmEstado}
                  onChange={(e) => setRemoveAllChecks((prev) => ({ ...prev, confirmEstado: e.target.checked }))}
                />
                <span>Entiendo que los equipos activos pasarán a estado INACTIVO.</span>
              </label>
            </div>

            <div className="px-6 py-4 border-t border-gray-200 dark:border-zinc-800 flex justify-end gap-2">
              <button
                onClick={() => {
                  if (!removingAll) resetRemoveAllModal();
                }}
                className="px-4 py-2 text-sm border border-gray-300 rounded-lg hover:bg-gray-50 transition"
                disabled={removingAll}
              >
                Cancelar
              </button>
              <button
                onClick={quitarTodosLosEquipos}
                disabled={removingAll || !removeAllChecks.confirmUso || !removeAllChecks.confirmEstado}
                className="px-4 py-2 text-sm bg-red-600 hover:bg-red-700 text-white rounded-lg transition disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {removingAll ? "Quitando..." : "Quitar todos"}
              </button>
            </div>
          </div>
        </div>
      )}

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
                    <div className="w-12 h-12 bg-gray-100 dark:bg-zinc-900 rounded-lg flex items-center justify-center relative">
                      <TipoIcon iconName={equipoSeleccionado.tipo.icono} className="w-6 h-6 text-gray-600" />
                      {equipoSeleccionado.rol === "DOCENTE" && (
                        <User className="absolute -bottom-0.5 -right-0.5 w-4 h-4 sm:w-5 sm:h-5 bg-blue-500 text-white rounded-full p-0.5" />
                      )}
                      {(equipoSeleccionado.estadoTecnico === "FALLA_REPORTADA" || equipoSeleccionado.estadoTecnico === "EN_REPARACION" || equipoSeleccionado.estadoOperativo === "INACTIVO" || equipoSeleccionado.estadoOperativo === "DADO_BAJA") && (
                        <AlertTriangle className="absolute -top-1 -right-1 w-3 h-3 sm:w-4 sm:h-4 text-red-600 bg-white rounded-full p-0.5" />
                      )}
                    </div>
                    <div>
                      <p className="text-sm text-gray-500">Código QR</p>
                      <p className="text-lg font-semibold">
                        {equipoSeleccionado.codigoQR || `#${equipoSeleccionado.id}`}
                      </p>
                    </div>
                  </div>

              <div className="space-y-3">
                {equipoSeleccionado.tipo && (
                  <div>
                    <p className="text-xs text-gray-500 mb-1">Tipo</p>
                    <p className="font-medium">{equipoSeleccionado.tipo.nombre}</p>
                  </div>
                )}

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
                          : "bg-gray-100 dark:bg-zinc-800 text-gray-700 dark:text-zinc-200"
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

                {equipoSeleccionado.rol && (
                  <div>
                    <p className="text-xs text-gray-500 mb-1">Rol</p>
                    <span
                      className={`inline-block px-3 py-1 rounded-full text-sm font-medium ${
                        equipoSeleccionado.rol === "DOCENTE"
                          ? "bg-blue-100 text-blue-700"
                          : "bg-green-100 text-green-700"
                      }`}
                    >
                      {equipoSeleccionado.rol}
                    </span>
                  </div>
                )}

                {equipoSeleccionado.codigoQR && (
                  <div>
                    <p className="text-xs text-gray-500 mb-2">Código QR</p>
                    <div className="flex flex-col items-center gap-3 p-4 bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-700 rounded-lg">
                      <QRCode
                        value={equipoSeleccionado.codigoQR}
                        size={180}
                        level="M"
                      />
                      <p className="font-semibold font-mono text-sm text-gray-700 dark:text-gray-300">
                        {equipoSeleccionado.codigoQR}
                      </p>
                    </div>
                  </div>
                )}

                {/* Sección de Credenciales (solo para DOCENTE) */}
                {equipoSeleccionado.rol === "DOCENTE" && (
                  <div className="pt-3 border-t">
                    <p className="text-xs text-gray-500 mb-2">Credencial Asignada</p>
                    {equipoSeleccionado.credencialDocente ? (
                      <div className="bg-green-50 border border-green-200 rounded-lg p-3 mb-3">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <div className="w-8 h-8 bg-green-100 rounded flex items-center justify-center">
                              <span className="text-green-600 font-bold text-lg">✓</span>
                            </div>
                            <div>
                              <p className="text-sm font-medium text-green-800">Credencial Activa</p>
                              <p className="text-xs text-green-600 font-mono">
                                {equipoSeleccionado.credencialDocente.username}
                              </p>
                            </div>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 mb-3">
                        <div className="flex items-center gap-2">
                          <AlertTriangle className="w-5 h-5 text-amber-600" />
                          <p className="text-sm text-amber-800">Sin credencial asignada</p>
                        </div>
                      </div>
                    )}

                    <select
                      value={equipoSeleccionado.credencialDocenteId || ''}
                      onChange={(e) => asignarCredencial(equipoSeleccionado.id, e.target.value || null)}
                      disabled={asignandoCredencial}
                      className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:ring-2 focus:ring-red-500 focus:border-red-500 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      <option value="">Sin asignar</option>
                      {credenciales
                        .filter((c) => c.activo)
                        .map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.username}
                          </option>
                        ))}
                    </select>
                    {asignandoCredencial && (
                      <p className="text-xs text-gray-500 mt-1">Asignando...</p>
                    )}
                  </div>
                )}

                <div className="pt-3 border-t">
                  <p className="text-xs text-gray-500 mb-2">Código QR</p>
                  {equipoSeleccionado.codigoQR ? (
                    <div className="bg-green-50 border border-green-200 rounded-lg p-3">
                      <div className="flex items-center gap-2">
                        <div className="w-8 h-8 bg-green-100 rounded flex items-center justify-center">
                          <span className="text-green-600 font-bold text-lg">✓</span>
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

            <div className="bg-gray-50 dark:bg-zinc-800 px-6 py-4 flex flex-col gap-2">
              <div className="flex gap-2">
                <button
                  onClick={() => router.push(`/admin/equipos/detalle/${equipoSeleccionado.id}`)}
                  className="flex-1 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg transition font-medium"
                  disabled={loadingModal}
                >
                  Ver Historial
                </button>
                <button
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 bg-gray-600 hover:bg-gray-700 text-white rounded-lg transition font-medium"
                >
                  Cerrar
                </button>
              </div>
              <button
                onClick={() => router.push("/admin/equipos/qr")}
                className="flex items-center justify-center gap-2 px-4 py-2 bg-green-600 hover:bg-green-700 text-white rounded-lg transition font-medium"
                disabled={loadingModal}
              >
                <QrCode className="w-4 h-4" />
                Gestionar Códigos QR
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
