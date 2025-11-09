import React, {
  useEffect,
  useState,
  useCallback,
  useRef,
  useMemo,
} from "react";
import type { LucideIcon } from "lucide-react";
import LabMapView from "../components/LabMapView";
import ReporteFallaModal from "../components/ReporteFallaModal";
import {
  MapPin,
  AlertCircle,
  CheckSquare,
  Square,
  FileText,
  X,
  Cpu,
  AlertTriangle,
  Wrench,
  Users,
  RefreshCw,
  MessageSquare,
  Sparkles,
  Clock,
} from "lucide-react";
import { getApiUrl } from "../config/api";
import { getRealtimeClient } from "../lib/realtime";

interface MainScreenProps {
  user: {
    id: string;
    username?: string;
    email?: string;
    name?: string;
    descripcion?: string;
    rol?: string;
    type?: string;
    token?: string;
    equiposAsignados?: any[];
  };
  onLogout: () => void;
}

interface Laboratorio {
  id: number;
  nombre: string;
  numero?: string;
  layoutJson?: any[][];
  piso?: {
    id: number;
    nombre: string;
  };
}

interface Ticket {
  id: number;
  titulo: string;
  descripcion?: string | null;
  estado: string;
  fechaReporte?: string;
  fechaActualizacion?: string;
  fechaCierre?: string | null;
  createdAt?: string;
  updatedAt?: string;
  asignadoANombre?: string | null;
  itemsEquipo?: Array<{
    id: number;
    equipoId: number;
    descripcionFalla?: string | null;
    estado?: string;
    equipo?: {
      id: number;
      codigoQR?: string | null;
      tipo?: { nombre: string };
      marca?: { nombre: string };
      modelo?: { nombre: string };
      rol?: string | null;
    };
  }>;
  comentarios?: Array<{
    id: number;
    autorNombre?: string | null;
    mensaje: string;
    createdAt: string;
  }>;
}

interface SummaryCard {
  label: string;
  value: number;
  subtitle?: string;
  icon: LucideIcon;
  iconBg: string;
  iconClass: string;
  chip?: string | null;
  chipClass?: string;
}

const TICKET_STATUS_META: Record<
  string,
  { label: string; badge: string; dot: string }
> = {
  PENDIENTE: {
    label: "Pendiente",
    badge: "border border-amber-200 bg-amber-100 text-amber-700",
    dot: "bg-amber-500",
  },
  EN_REVISION: {
    label: "En revisión",
    badge: "border border-blue-200 bg-blue-100 text-blue-700",
    dot: "bg-blue-500",
  },
  REPARADO: {
    label: "Reparado",
    badge: "border border-emerald-200 bg-emerald-100 text-emerald-700",
    dot: "bg-emerald-500",
  },
  CERRADO: {
    label: "Cerrado",
    badge: "border border-slate-300 bg-slate-200 text-slate-700",
    dot: "bg-slate-500",
  },
  CANCELADO: {
    label: "Cancelado",
    badge: "border border-slate-200 bg-slate-100 text-slate-600",
    dot: "bg-slate-400",
  },
};

function getTicketStatusMeta(status: string) {
  const normalized = status?.toUpperCase?.() ?? "";
  return (
    TICKET_STATUS_META[normalized] || {
      label: normalized || "Desconocido",
      badge: "border border-slate-200 bg-slate-100 text-slate-600",
      dot: "bg-slate-400",
    }
  );
}

function formatTicketStatus(status: string) {
  return getTicketStatusMeta(status).label;
}

function formatRelativeTime(input?: string | number | Date | null) {
  if (!input) {
    return "Sin registro";
  }

  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) {
    return "Sin registro";
  }

  const diffMs = Date.now() - date.getTime();
  const absMs = Math.abs(diffMs);

  if (absMs < 45_000) return diffMs >= 0 ? "Hace instantes" : "En instantes";
  if (absMs < 90_000) return diffMs >= 0 ? "Hace 1 min" : "En 1 min";

  const minutes = Math.round(absMs / 60_000);
  if (minutes < 60) return diffMs >= 0 ? `Hace ${minutes} min` : `En ${minutes} min`;

  const hours = Math.round(minutes / 60);
  if (hours < 24) return diffMs >= 0 ? `Hace ${hours} h` : `En ${hours} h`;

  const days = Math.round(hours / 24);
  if (days < 7) return diffMs >= 0 ? `Hace ${days} d` : `En ${days} d`;

  const weeks = Math.round(days / 7);
  if (weeks < 5) return diffMs >= 0 ? `Hace ${weeks} sem` : `En ${weeks} sem`;

  const months = Math.round(days / 30);
  if (months < 12) {
    return diffMs >= 0
      ? `Hace ${months} mes${months === 1 ? "" : "es"}`
      : `En ${months} mes${months === 1 ? "" : "es"}`;
  }

  const years = Math.round(days / 365);
  const yearSuffix = years === 1 ? "" : "s";
  return diffMs >= 0
    ? `Hace ${years} anio${yearSuffix}`
    : `En ${years} anio${yearSuffix}`;
}

function formatDateTime(input?: string | null) {
  if (!input) return "Sin registro";
  const date = new Date(input);
  if (Number.isNaN(date.getTime())) return "Sin registro";
  return date.toLocaleString("es-CL", {
    dateStyle: "short",
    timeStyle: "short",
  });
}

function MainScreen({ user, onLogout }: MainScreenProps) {
  const API_URL = getApiUrl();
  const [laboratorio, setLaboratorio] = useState<Laboratorio | null>(null);
  const [loadingLab, setLoadingLab] = useState(true);
  const [errorLab, setErrorLab] = useState<string | null>(null);
  const [currentEquipoId, setCurrentEquipoId] = useState<number | null>(null);
  const [selectedSlot, setSelectedSlot] = useState<any | null>(null);
  const [selectedSlots, setSelectedSlots] = useState<any[]>([]);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedEquipos, setSelectedEquipos] = useState<number[]>([]);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [loadingTickets, setLoadingTickets] = useState(true);
  const [refreshingTickets, setRefreshingTickets] = useState(false);
  const [ticketsError, setTicketsError] = useState<string | null>(null);
  const [ticketsUpdatedAt, setTicketsUpdatedAt] = useState<number | null>(null);
  const [selectedTicketId, setSelectedTicketId] = useState<number | null>(null);

  const userRef = useRef(user);
  const apiUrlRef = useRef(API_URL);
  const ticketsRef = useRef<Ticket[]>([]);

  useEffect(() => {
    userRef.current = user;
    apiUrlRef.current = API_URL;
  }, [user, API_URL]);

  const fetchLaboratorio = useCallback(async () => {
    setLoadingLab(true);

    try {
      const currentUser = userRef.current;
      const currentApiUrl = apiUrlRef.current;

      if (!currentUser.equiposAsignados || currentUser.equiposAsignados.length === 0) {
        setErrorLab("No tienes equipos asignados. Contacta al administrador.");
        setLaboratorio(null);
        return;
      }

      const primerEquipo = currentUser.equiposAsignados[0];
      setCurrentEquipoId(primerEquipo.id);

      if (!primerEquipo.laboratorio || !primerEquipo.laboratorio.id) {
        setErrorLab("El equipo no tiene laboratorio asignado.");
        return;
      }

      const labId = primerEquipo.laboratorio.id;

      const headers: HeadersInit = {
        "Content-Type": "application/json",
      };

      if (currentUser.token) {
        headers.Authorization = `Bearer ${currentUser.token}`;
      }

      const response = await fetch(`${currentApiUrl}/api/laboratorios/desktop/${labId}`, {
        cache: "no-store",
        headers,
      });

      if (!response.ok) {
        throw new Error("Error al obtener el laboratorio");
      }

      const data = await response.json();
      setLaboratorio(data);
      setErrorLab(null);
    } catch (error: any) {
      console.error("[MainScreen] error al cargar laboratorio:", error);
      setErrorLab(error.message || "No se pudo cargar el laboratorio.");
    } finally {
      setLoadingLab(false);
    }
  }, []);

  const fetchTickets = useCallback(async () => {
    const currentUser = userRef.current;
    const currentApiUrl = apiUrlRef.current;

    if (!currentUser?.id) {
      ticketsRef.current = [];
      setTickets([]);
      setSelectedTicketId(null);
      setLoadingTickets(false);
      setRefreshingTickets(false);
      return;
    }

    setTicketsError(null);

    const hasExisting = ticketsRef.current.length > 0;
    if (!hasExisting) {
      setLoadingTickets(true);
    } else {
      setRefreshingTickets(true);
    }

    try {
      const headers: HeadersInit = {
        "Content-Type": "application/json",
      };

      if (currentUser.token) {
        headers.Authorization = `Bearer ${currentUser.token}`;
      }

      const url = new URL(`${currentApiUrl}/api/tickets`);
      url.searchParams.set("reportadoPor", currentUser.id);

      const response = await fetch(url.toString(), {
        cache: "no-store",
        headers,
      });

      if (!response.ok) {
        throw new Error("No se pudieron cargar tus tickets");
      }

      const data = await response.json();
      const parsed: Ticket[] = Array.isArray(data) ? data : [];

      ticketsRef.current = parsed;
      setTickets(parsed);
      setTicketsUpdatedAt(Date.now());
      setSelectedTicketId((prev) => {
        if (prev && parsed.some((ticket) => ticket.id === prev)) {
          return prev;
        }
        return parsed[0]?.id ?? null;
      });
    } catch (error: any) {
      console.error("[MainScreen] error al cargar tickets:", error);
      setTicketsError(error.message || "No se pudieron cargar tus tickets");
    } finally {
      setLoadingTickets(false);
      setRefreshingTickets(false);
    }
  }, []);

  useEffect(() => {
    fetchLaboratorio();
  }, [fetchLaboratorio]);

  useEffect(() => {
    fetchTickets();
  }, [fetchTickets]);

  // Función para actualizar solo un equipo específico en el layout
  const updateEquipoInLayout = useCallback(async (equipoId: number) => {
    try {
      const currentUser = userRef.current;
      const currentApiUrl = apiUrlRef.current;

      if (!currentUser.token) return;

      const headers: HeadersInit = {
        "Content-Type": "application/json",
        Authorization: `Bearer ${currentUser.token}`,
      };

      // Obtener solo el equipo actualizado
      const response = await fetch(`${currentApiUrl}/api/equipos/${equipoId}/detalle`, {
        cache: "no-store",
        headers,
      });

      if (!response.ok) return;

      const data = await response.json();
      const equipoActualizado = data.equipo;

      if (!equipoActualizado) return;

      // Actualizar el equipo en el layout existente sin recargar todo
      setLaboratorio((prev) => {
        if (!prev || !prev.layoutJson) return prev;

        const newLayout = prev.layoutJson.map((fila) =>
          fila.map((slot) => {
            if (slot.equipo?.id === equipoId) {
              return {
                ...slot,
                equipo: {
                  ...slot.equipo,
                  estado: equipoActualizado.estado,
                },
              };
            }
            return slot;
          })
        );

        return {
          ...prev,
          layoutJson: newLayout,
        };
      });
    } catch (error) {
      console.error("[MainScreen] Error al actualizar equipo:", error);
    }
  }, []);

  // Función para actualizar solo un ticket específico
  const updateTicket = useCallback(async (ticketId: number) => {
    try {
      const currentUser = userRef.current;
      const currentApiUrl = apiUrlRef.current;

      if (!currentUser.token) return;

      const headers: HeadersInit = {
        "Content-Type": "application/json",
        Authorization: `Bearer ${currentUser.token}`,
      };

      const response = await fetch(`${currentApiUrl}/api/tickets/${ticketId}`, {
        cache: "no-store",
        headers,
      });

      if (!response.ok) return;

      const ticketActualizado = await response.json();

      setTickets((prev) => {
        const index = prev.findIndex((t) => t.id === ticketId);
        if (index === -1) {
          // Ticket nuevo, agregarlo
          return [...prev, ticketActualizado];
        }
        // Ticket existente, actualizarlo
        const newTickets = [...prev];
        newTickets[index] = ticketActualizado;
        return newTickets;
      });
    } catch (error) {
      console.error("[MainScreen] Error al actualizar ticket:", error);
    }
  }, []);

  useEffect(() => {
    const realtimeClient = getRealtimeClient();

    const unsubscribe = realtimeClient.subscribe("equipos-updated", (data: any) => {
      // Si no hay data o type, recargamos todo por seguridad
      if (!data || !data.type) {
        fetchLaboratorio();
        fetchTickets();
        return;
      }

      // Actualización granular basada en el tipo de evento
      switch (data.type) {
        case 'item-repair-started':
        case 'item-resolved':
          // Solo actualizar el equipo específico
          if (data.equipoId) {
            updateEquipoInLayout(data.equipoId);
          }
          // Actualizar el ticket relacionado
          if (data.ticketId) {
            updateTicket(data.ticketId);
          }
          break;

        case 'ticket-created':
          // Recargar solo tickets cuando se crea uno nuevo
          fetchTickets();
          break;

        case 'ticket-closed':
          // Actualizar los equipos afectados y el ticket
          if (data.equiposIds && Array.isArray(data.equiposIds)) {
            data.equiposIds.forEach((equipoId: number) => {
              updateEquipoInLayout(equipoId);
            });
          }
          if (data.ticketId) {
            updateTicket(data.ticketId);
          }
          break;

        case 'ticket-comment':
        case 'ticket-updated':
          // Solo actualizar el ticket específico
          if (data.ticketId) {
            updateTicket(data.ticketId);
          }
          break;

        default:
          // Para cualquier otro tipo de evento, recargamos todo
          fetchLaboratorio();
          fetchTickets();
          break;
      }
    });

    return () => {
      unsubscribe();
    };
  }, [fetchLaboratorio, fetchTickets, updateEquipoInLayout, updateTicket]);

  function handleSlotClick(slot: any) {
    if (!slot.equipo) {
      return;
    }

    if (selectionMode) {
      const equipoId = slot.equipo.id;
      setSelectedEquipos((prev) =>
        prev.includes(equipoId) ? prev.filter((id) => id !== equipoId) : [...prev, equipoId],
      );
    } else {
      setSelectedSlot(slot);
    }
  }

  function toggleSelectionMode() {
    setSelectionMode((prev) => !prev);
    if (!selectionMode) {
      setSelectedEquipos([]);
    }
  }

  function clearSelection() {
    setSelectedEquipos([]);
    setSelectedSlots([]);
  }

  function openMultiReportModal() {
    if (!laboratorio || selectedEquipos.length === 0) {
      return;
    }

    const equiposSeleccionados: any[] = [];

    laboratorio.layoutJson?.forEach((fila) => {
      fila.forEach((slot: any) => {
        if (slot.equipo && selectedEquipos.includes(slot.equipo.id)) {
          equiposSeleccionados.push(slot);
        }
      });
    });

    setSelectedSlots(equiposSeleccionados);
  }

  function handleCloseModal() {
    setSelectedSlot(null);
    setSelectedSlots([]);
  }
  const labSummary = useMemo(() => {
    if (!laboratorio?.layoutJson) {
      return null;
    }

    const counters = {
      total: 0,
      activos: 0,
      inactivos: 0,
      reporte: 0,
      reparacion: 0,
      baja: 0,
      docentes: 0,
      estudiantes: 0,
    };

    laboratorio.layoutJson.forEach((row: any[]) => {
      row.forEach((slot: any) => {
        if (slot?.equipo) {
          counters.total += 1;
          switch (slot.equipo.estado) {
            case "ACTIVO":
              counters.activos += 1;
              break;
            case "FALLA_REPORTADA":
              counters.reporte += 1;
              break;
            case "EN_REPARACION":
              counters.reparacion += 1;
              break;
            case "INACTIVO":
              counters.inactivos += 1;
              break;
            case "DADO_BAJA":
              counters.baja += 1;
              break;
            default:
              break;
          }

          if (slot.equipo.rol === "DOCENTE") {
            counters.docentes += 1;
          } else {
            counters.estudiantes += 1;
          }
        }
      });
    });

    return counters;
  }, [laboratorio]);

  const summaryCards = useMemo<SummaryCard[]>(() => {
    if (!labSummary) {
      return [];
    }

    const total = labSummary.total || 0;
    const percent = (value: number) => (total ? Math.round((value / total) * 100) : 0);

    return [
      {
        label: "Equipos activos",
        value: labSummary.activos,
        subtitle: `${percent(labSummary.activos)}% del laboratorio`,
        icon: Cpu,
        iconBg: "bg-green-100",
        iconClass: "text-green-600",
        chip: total ? `${labSummary.total} en total` : null,
        chipClass: "bg-green-600/10 text-green-700",
      },
      {
        label: "Fallas reportadas",
        value: labSummary.reporte,
        subtitle: labSummary.reporte === 0 ? "Sin incidencias" : "Pendientes por revisar",
        icon: AlertTriangle,
        iconBg: "bg-red-100",
        iconClass: "text-red-600",
        chip: labSummary.reporte > 0 ? "Prioridad" : null,
        chipClass: "bg-red-600/10 text-red-700",
      },
      {
        label: "En reparación",
        value: labSummary.reparacion,
        subtitle: "Seguimiento técnico",
        icon: Wrench,
        iconBg: "bg-amber-100",
        iconClass: "text-amber-600",
        chip: labSummary.inactivos > 0 ? `${labSummary.inactivos} inactivos` : null,
        chipClass: "bg-amber-500/10 text-amber-700",
      },
      {
        label: "Asignaciones docentes",
        value: labSummary.docentes,
        subtitle: `${labSummary.estudiantes} estudiantes`,
        icon: Users,
        iconBg: "bg-slate-100",
        iconClass: "text-slate-600",
        chip: null,
        chipClass: "",
      },
    ];
  }, [labSummary]);

  const ticketSummary = useMemo(() => {
    const base = {
      total: tickets.length,
      pendientes: 0,
      enRevision: 0,
      reparados: 0,
      cerrados: 0,
      cancelados: 0,
    };

    tickets.forEach((ticket) => {
      const estado = ticket.estado?.toUpperCase?.() ?? "";
      switch (estado) {
        case "PENDIENTE":
          base.pendientes += 1;
          break;
        case "EN_REVISION":
          base.enRevision += 1;
          break;
        case "REPARADO":
          base.reparados += 1;
          break;
        case "CERRADO":
          base.cerrados += 1;
          break;
        case "CANCELADO":
          base.cancelados += 1;
          break;
        default:
          break;
      }
    });

    return base;
  }, [tickets]);

  const selectedTicket = useMemo(
    () => tickets.find((ticket) => ticket.id === selectedTicketId) || null,
    [tickets, selectedTicketId],
  );

  const ticketsUpdatedLabel = ticketsUpdatedAt
    ? formatRelativeTime(ticketsUpdatedAt)
    : "Sin registro";

  const isTicketsSkeleton = loadingTickets && tickets.length === 0;

  function handleReporteSuccess() {
    setLoadingLab(true);
    setSelectedSlot(null);
    setSelectedSlots([]);
    setSelectedEquipos([]);
    setSelectionMode(false);
    fetchLaboratorio();
    fetchTickets();
  }
  return (
    <div className="relative flex h-screen flex-col bg-gradient-to-br from-slate-100 via-white to-slate-100 text-slate-900">
      <div className="absolute inset-0 -z-10">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_top,_rgba(248,250,252,1)_0%,_rgba(226,232,240,0.65)_40%,_rgba(226,232,240,0.3)_70%,_rgba(226,232,240,0.15)_100%)]" />
        <div className="pointer-events-none absolute left-[-12%] top-10 h-72 w-72 rounded-full bg-red-400/10 blur-3xl" />
        <div className="pointer-events-none absolute right-[-10%] bottom-[-18%] h-96 w-96 rounded-full bg-slate-400/15 blur-3xl" />
      </div>

      <header className="sticky top-0 z-20 border-b border-slate-200/70 bg-white/85 backdrop-blur">
        <div className="mx-auto flex w-full max-w-[95%] items-center justify-between px-3 py-3">
          <div className="flex items-center gap-4">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-red-600 to-red-500 text-base font-semibold text-white shadow-md">
              CF
            </div>
            <div>
              <p className="text-[0.7rem] font-semibold uppercase tracking-[0.35em] text-slate-400">
                Aplicacion desktop
              </p>
              <h1 className="text-lg font-semibold text-slate-900">Control de Fallas</h1>
            </div>
          </div>

          <div className="flex items-center gap-4">
            <div className="text-right">
              <p className="text-sm font-semibold text-slate-900">
                {user.name || user.username || "Usuario"}
              </p>
              <p className="text-xs text-slate-500">
                {user.email || user.descripcion || user.username || ""}
              </p>
            </div>
            <button
              onClick={onLogout}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-red-600 to-red-500 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:from-red-500 hover:to-red-500 focus:outline-none focus:ring-2 focus:ring-red-500/40 focus:ring-offset-2 focus:ring-offset-white"
            >
              Cerrar sesión
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-[95%] px-3 py-3">
          {loadingLab ? (
            <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white/90 p-12 text-center shadow-lg">
              <div className="mx-auto flex max-w-sm flex-col items-center gap-4 text-slate-500">
                <div className="h-12 w-12 animate-spin rounded-full border-4 border-slate-200 border-t-red-500" />
                <p className="text-sm font-medium">Preparando tu laboratorio...</p>
                <p className="text-xs text-slate-400">Sincronizando con el servidor institucional.</p>
              </div>
            </div>
          ) : errorLab ? (
            <div className="overflow-hidden rounded-3xl border border-red-200 bg-red-50/90 p-6 shadow-lg">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-red-100">
                  <AlertCircle className="h-5 w-5 text-red-600" />
                </div>
                <div>
                  <p className="text-base font-semibold text-red-700">
                    No pudimos cargar el laboratorio
                  </p>
                  <p className="mt-1 text-sm text-red-600">{errorLab}</p>
                  <p className="mt-3 text-xs text-red-500">
                    Verifica tu conexión o solicita asistencia al administrador.
                  </p>
                </div>
              </div>
            </div>
          ) : laboratorio ? (
            <div className="flex flex-col lg:flex-row gap-3">
              <aside className="w-full lg:w-52 xl:w-56 flex-shrink-0 space-y-2.5">
                <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-lg">
                  <div className="border-b border-slate-100 bg-gradient-to-r from-white via-white to-slate-50 px-3 py-2">
                    <div className="flex items-center gap-2 text-sm font-medium text-slate-500">
                      <MapPin className="h-4 w-4 text-red-500" />
                      Laboratorio asignado
                    </div>
                    <h2 className="mt-1 text-xl font-semibold text-slate-900">
                      {laboratorio.nombre}
                    </h2>
                    {laboratorio.piso && (
                      <p className="text-sm text-slate-500">{laboratorio.piso.nombre}</p>
                    )}
                  </div>
                  <div className="space-y-2 px-3 py-2">
                    {laboratorio.numero && (
                      <span className="inline-flex items-center rounded-full bg-slate-900 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-white">
                        No. {laboratorio.numero}
                      </span>
                    )}
                    {currentEquipoId && (
                      <span className="inline-flex items-center rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-600 shadow-sm">
                        Equipo actual ID: {currentEquipoId}
                      </span>
                    )}
                  </div>
                </div>

                {summaryCards.length > 0 && (
                  <div className="space-y-2">
                    {summaryCards.map((card) => (
                      <div
                        key={card.label}
                        className="rounded-xl border border-slate-200 bg-white/90 p-2.5 shadow-sm transition hover:-translate-y-0.5 hover:shadow"
                      >
                        <div className="flex items-start gap-2.5">
                          <div
                            className={`flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg ${card.iconBg}`}
                          >
                            <card.icon className={`h-4 w-4 ${card.iconClass}`} />
                          </div>
                          <div className="flex-1">
                            <p className="text-[0.65rem] font-semibold uppercase tracking-wide text-slate-500">
                              {card.label}
                            </p>
                            <p className="mt-0.5 text-xl font-semibold text-slate-900">
                              {card.value}
                            </p>
                            {card.subtitle ? (
                              <p className="mt-1 text-xs text-slate-500">{card.subtitle}</p>
                            ) : null}
                          </div>
                        </div>
                        {card.chip ? (
                          <span className={`mt-2 inline-flex rounded-full px-2 py-0.5 text-[0.6rem] font-semibold ${card.chipClass}`}>
                            {card.chip}
                          </span>
                        ) : null}
                      </div>
                    ))}
                  </div>
                )}
              </aside>

              <div className="flex-1 min-w-0 space-y-4">
                <div className="rounded-2xl border border-slate-200 bg-white/90 p-3 shadow-md">
                  <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        onClick={toggleSelectionMode}
                        className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${
                          selectionMode
                            ? "bg-orange-500 text-white shadow hover:bg-orange-500/90"
                            : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                        }`}
                      >
                        {selectionMode ? <CheckSquare className="h-4 w-4" /> : <Square className="h-4 w-4" />}
                        {selectionMode ? "Modo selección" : "Selección múltiple"}
                      </button>

                      {selectionMode && selectedEquipos.length > 0 && (
                        <>
                          <div className="inline-flex items-center gap-2 rounded-xl border border-orange-200 bg-orange-50 px-4 py-2 text-sm font-semibold text-orange-700 shadow-sm">
                            {selectedEquipos.length} equipo
                            {selectedEquipos.length !== 1 ? "s" : ""} seleccionado
                            {selectedEquipos.length !== 1 ? "s" : ""}
                          </div>
                          <button
                            onClick={clearSelection}
                            className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 text-slate-500 transition hover:bg-slate-100"
                            title="Limpiar selección"
                          >
                            <X className="h-4 w-4" />
                          </button>
                        </>
                      )}
                    </div>

                    {selectionMode && selectedEquipos.length > 0 ? (
                      <button
                        onClick={openMultiReportModal}
                        className="inline-flex items-center gap-2 rounded-xl bg-red-600 px-5 py-2 text-sm font-semibold text-white shadow hover:bg-red-500 focus:outline-none focus:ring-2 focus:ring-red-500/40 focus:ring-offset-2 focus:ring-offset-white"
                      >
                        <FileText className="h-4 w-4" />
                        Reportar fallas
                      </button>
                    ) : (
                      <p className="text-xs text-slate-500 md:text-sm">
                        Activa el modo selección para reportar fallas. Cada equipo tendrá seguimiento individual.
                      </p>
                    )}
                  </div>
                </div>

                <div className="grid gap-3 lg:grid-cols-[minmax(0,3fr)_minmax(0,1fr)]">
                  <div className="rounded-2xl border border-slate-200 bg-white/95 shadow-xl h-[calc(100vh-220px)] flex flex-col overflow-hidden">
                    <LabMapView
                      layout={laboratorio.layoutJson || []}
                      onSlotClick={handleSlotClick}
                      currentEquipoId={currentEquipoId || undefined}
                      selectedEquipos={selectedEquipos}
                      selectionMode={selectionMode}
                    />
                  </div>

                  <div className="space-y-3 flex flex-col h-[calc(100vh-220px)]">
                    <div className="rounded-2xl border border-slate-200 bg-white/95 shadow-md flex flex-col flex-1 min-h-0">
                      <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3">
                        <div>
                          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.25em] text-slate-500">
                            <MessageSquare className="h-4 w-4 text-red-500" />
                            Mis tickets
                          </div>
                          <p className="mt-1 text-xs text-slate-400">Actualizado: {ticketsUpdatedLabel}</p>
                        </div>
                        <button
                          onClick={fetchTickets}
                          disabled={refreshingTickets}
                          className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-600 transition hover:border-red-300 hover:text-red-600 focus:outline-none focus:ring-2 focus:ring-red-500/30 focus:ring-offset-2 focus:ring-offset-white disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          <RefreshCw className={`h-4 w-4 ${refreshingTickets ? "animate-spin text-red-500" : ""}`} />
                          {refreshingTickets ? "Actualizando" : "Actualizar"}
                        </button>
                      </div>

                      <div className="space-y-4 px-4 py-3 flex-1 overflow-y-auto">
                        {isTicketsSkeleton ? (
                          <div className="space-y-2">
                            {[1, 2, 3].map((item) => (
                              <div key={item} className="h-16 animate-pulse rounded-2xl bg-slate-100/80" />
                            ))}
                          </div>
                        ) : ticketsError ? (
                          <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-600 shadow-sm">
                            {ticketsError}
                          </div>
                        ) : tickets.length === 0 ? (
                          <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-6 text-center text-sm text-slate-500">
                            <p className="font-semibold text-slate-700">Sin tickets abiertos</p>
                            <p className="mt-2 text-xs text-slate-400">
                              Cuando registres una falla la veras aqui junto a su estado.
                            </p>
                          </div>
                        ) : (
                          <>
                            <div className="grid grid-cols-2 gap-2 text-xs text-slate-500">
                              <div className="rounded-2xl border border-amber-200 bg-amber-50 px-3 py-2">
                                <p className="text-[0.65rem] font-semibold uppercase text-amber-600">
                                  Pendientes
                                </p>
                                <p className="text-lg font-semibold text-amber-700">
                                  {ticketSummary.pendientes}
                                </p>
                              </div>
                              <div className="rounded-2xl border border-blue-200 bg-blue-50 px-3 py-2">
                                <p className="text-[0.65rem] font-semibold uppercase text-blue-600">
                                  En revisión
                                </p>
                                <p className="text-lg font-semibold text-blue-700">
                                  {ticketSummary.enRevision}
                                </p>
                              </div>
                              <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-3 py-2">
                                <p className="text-[0.65rem] font-semibold uppercase text-emerald-600">
                                  Reparados
                                </p>
                                <p className="text-lg font-semibold text-emerald-700">
                                  {ticketSummary.reparados}
                                </p>
                              </div>
                              <div className="rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2">
                                <p className="text-[0.65rem] font-semibold uppercase text-slate-600">
                                  Cerrados
                                </p>
                                <p className="text-lg font-semibold text-slate-700">
                                  {ticketSummary.cerrados}
                                </p>
                              </div>
                            </div>

                            <div className="max-h-[300px] space-y-2 overflow-y-auto pr-1">
                              {tickets.map((ticket) => {
                                const isActive = selectedTicketId === ticket.id;
                                const meta = getTicketStatusMeta(ticket.estado);
                                const lastUpdate =
                                  ticket.fechaActualizacion ||
                                  ticket.updatedAt ||
                                  ticket.fechaReporte ||
                                  ticket.createdAt;

                                return (
                                  <button
                                    key={ticket.id}
                                    type="button"
                                    onClick={() => setSelectedTicketId(ticket.id)}
                                    className={`group w-full text-left rounded-xl border px-3 py-2 transition ${
                                      isActive
                                        ? "border-red-300 bg-red-50/80 shadow-lg"
                                        : "border-slate-200 bg-slate-50/70 hover:border-red-300 hover:bg-red-50/60"
                                    }`}
                                  >
                                    <div className="flex items-start justify-between gap-2">
                                      <div>
                                        <p
                                          className={`text-sm font-semibold ${
                                            isActive ? "text-red-700" : "text-slate-800"
                                          }`}
                                        >
                                          {ticket.titulo}
                                        </p>
                                        <p className="text-xs text-slate-500">
                                          {formatRelativeTime(lastUpdate)}
                                        </p>
                                      </div>
                                      <span
                                        className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-[0.7rem] font-semibold ${meta.badge}`}
                                      >
                                        <span className={`h-2 w-2 rounded-full ${meta.dot}`} />
                                        {meta.label}
                                      </span>
                                    </div>

                                    <div className="mt-3 flex flex-wrap items-center gap-3 text-[0.7rem] text-slate-500">
                                      <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white/80 px-2.5 py-1 font-medium text-slate-600">
                                        <Cpu className="h-3 w-3 text-red-500" />
                                        {ticket.itemsEquipo?.length ?? 0} equipos
                                      </span>
                                      {ticket.asignadoANombre && (
                                        <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white/80 px-2.5 py-1 font-medium text-slate-600">
                                          <Users className="h-3 w-3 text-slate-500" />
                                          {ticket.asignadoANombre}
                                        </span>
                                      )}
                                    </div>
                                  </button>
                                );
                              })}
                            </div>
                          </>
                        )}

                        {selectedTicket && (
                          <div className="rounded-2xl border border-slate-200 bg-gradient-to-br from-slate-50 to-white px-3 py-3 text-xs text-slate-600 shadow-lg">
                            <div className="flex items-center justify-between mb-2">
                              <p className="text-sm font-semibold text-slate-800">Detalle del Ticket</p>
                              <span className="text-xs font-mono text-slate-500 bg-white px-2 py-1 rounded-lg border border-slate-200">
                                #{selectedTicket.id}
                              </span>
                            </div>

                            {selectedTicket.descripcion?.trim() && (
                              <div className="mb-3 p-2 bg-blue-50 rounded-lg border border-blue-200">
                                <p className="text-[0.65rem] font-semibold text-blue-700 uppercase tracking-wide mb-1">
                                  Notas generales
                                </p>
                                <p className="text-xs leading-relaxed text-blue-800">
                                  {selectedTicket.descripcion}
                                </p>
                              </div>
                            )}

                            <div className="mb-3 flex flex-wrap items-center gap-2 text-[0.7rem] text-slate-500">
                              <span className="inline-flex items-center gap-1 bg-white px-2 py-1 rounded-lg border border-slate-200">
                                <Clock className="h-3.5 w-3.5 text-slate-400" />
                                {formatRelativeTime(selectedTicket.fechaActualizacion || selectedTicket.updatedAt || selectedTicket.fechaReporte)}
                              </span>
                              <span className="inline-flex items-center gap-1 bg-white px-2 py-1 rounded-lg border border-slate-200">
                                <Cpu className="h-3.5 w-3.5 text-red-500" />
                                {selectedTicket.itemsEquipo?.length ?? 0} equipos
                              </span>
                            </div>

                            {/* Mostrar equipos individuales con su estado */}
                            <div className="space-y-2">
                              <div className="flex items-center justify-between">
                                <p className="text-xs font-bold text-slate-700">Equipos (seguimiento individual)</p>
                                {selectedTicket.itemsEquipo && selectedTicket.itemsEquipo.length > 3 && (
                                  <span className="text-[0.65rem] px-2 py-0.5 bg-slate-200 text-slate-600 rounded-full font-medium">
                                    Mostrando 3 de {selectedTicket.itemsEquipo.length}
                                  </span>
                                )}
                              </div>

                              {(selectedTicket.itemsEquipo || []).slice(0, 3).map((item, idx) => {
                                const itemMeta = getTicketStatusMeta(item.estado || 'PENDIENTE');
                                return (
                                  <div
                                    key={item.id}
                                    className="flex flex-col gap-2 rounded-xl border-2 border-slate-200 bg-white px-3 py-2 shadow-sm hover:border-red-300 transition-colors"
                                  >
                                    <div className="flex items-start justify-between gap-2">
                                      <div className="flex items-center gap-2">
                                        <div className="h-6 w-6 rounded-lg bg-gradient-to-br from-red-500 to-red-600 flex items-center justify-center text-white font-bold text-[0.65rem]">
                                          {idx + 1}
                                        </div>
                                        <div>
                                          <p className="text-xs font-bold text-slate-800">
                                            {item.equipo?.tipo?.nombre || "Equipo"}
                                          </p>
                                          {item.equipo?.marca && (
                                            <p className="text-[0.65rem] text-slate-500">
                                              {item.equipo.marca.nombre} {item.equipo.modelo?.nombre || ''}
                                            </p>
                                          )}
                                        </div>
                                      </div>
                                      <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[0.6rem] font-semibold ${itemMeta.badge}`}>
                                        <span className={`h-1.5 w-1.5 rounded-full ${itemMeta.dot}`} />
                                        {itemMeta.label}
                                      </span>
                                    </div>
                                    <div className="pl-8">
                                      <p className="text-[0.7rem] text-slate-600 leading-snug">
                                        {item.descripcionFalla || "Sin descripción"}
                                      </p>
                                    </div>
                                  </div>
                                );
                              })}

                              {selectedTicket.itemsEquipo && selectedTicket.itemsEquipo.length > 3 && (
                                <div className="text-center py-2">
                                  <p className="text-[0.7rem] font-medium text-slate-500">
                                    +{selectedTicket.itemsEquipo.length - 3} equipos adicionales con seguimiento individual
                                  </p>
                                </div>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="rounded-2xl border border-dashed border-slate-200 bg-white/70 px-4 py-3 shadow-inner">
                      <div className="flex items-start gap-3">
                        <Sparkles className="h-5 w-5 text-red-500" />
                        <div>
                          <p className="text-sm font-semibold text-slate-800">
                            Comunicación con soporte
                          </p>
                          <p className="mt-1 text-xs text-slate-500">
                            Pronto agregaremos mensajes bidireccionales para conversar con soporte desde la aplicación.
                          </p>
                        </div>
                      </div>
                      <div className="mt-4 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-500">
                        Mientras tanto, cada ticket mostrara su estado actualizado en este panel.
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          ) : null}
        </div>
      </main>

      {selectedSlot && selectedSlot.equipo && (
        <ReporteFallaModal
          slot={selectedSlot}
          onClose={handleCloseModal}
          onSuccess={handleReporteSuccess}
          userToken={user.token}
        />
      )}

      {selectedSlots.length > 0 && (
        <ReporteFallaModal
          slots={selectedSlots}
          onClose={handleCloseModal}
          onSuccess={handleReporteSuccess}
          userToken={user.token}
        />
      )}
    </div>
  );
}

export default MainScreen;
