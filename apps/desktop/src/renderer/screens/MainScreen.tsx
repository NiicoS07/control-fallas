import { getStatusMeta, partitionTickets, partitionTicketsByType } from "../lib/statusPresentation";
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
import SolicitudModal from "../components/SolicitudModal";
import TicketDetailModal from "../components/TicketDetailModal";
import EditTicketModal from "../components/EditTicketModal";
import { invoke } from "../lib/ipc";
import { laboratorioIdDeSesion } from '../lib/desktopLaboratory';
import { describirErrorLaboratorio } from "../lib/labDetailErrors";
import { describirErrorAccionTicket } from "../lib/ticketActionErrors";
import { LOGO_PADDING_DEFAULT, LOGO_RADIUS_PERCENT_DEFAULT, LOGO_SIZE_DESKTOP_DEFAULT, logoRadiusPx } from "@shared/branding";
import {
  MapPin,
  AlertCircle,
  CheckSquare,
  Square,
  FileText,
  ClipboardList,
  X,
  Cpu,
  AlertTriangle,
  Wrench,
  Users,
  RefreshCw,
  MessageSquare,
  Sparkles,
  Clock,
  LogOut,
} from "lucide-react";
import { getRealtimeClient } from "../lib/realtime";
import NotificationCenter, { type Notification } from "../components/NotificationCenter";
import type { Branding } from "../App";

interface MainScreenProps {
  user: {
    id: string;
    username?: string;
    email?: string;
    name?: string;
    descripcion?: string;
    rol?: string;
    type?: string;
    laboratorioId?: number | null;
  laboratorio?: { id: number; nombre: string } | null;
  equiposAsignados?: any[];
  };
  onLogout: () => void;
  branding?: Branding | null;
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
  // RF039 / RF043. Opcionales porque un ticket servido por una API anterior no
  // los trae.
  tipo?: 'FALLA' | 'MANTENCION' | 'SOLICITUD' | null;
  laboratorioId?: number | null;
  laboratorio?: { id?: number; nombre?: string } | null;
  prioridad?: 'BAJA' | 'MEDIA' | 'ALTA' | null;
  fechaReporte?: string;
  fechaActualizacion?: string;
  fechaCierre?: string | null;
  createdAt?: string;
  updatedAt?: string;
  asignadoANombre?: string | null;
  asignadoA?: string | null;
  reportadoPor?: string | null;
  reaperturas?: number;
  itemsEquipo?: Array<{
    id: number;
    equipoId: number;
    descripcionFalla?: string | null;
    estado?: string;
    tipoFalla?: {
      id: number;
      nombre: string;
    };
    equipo?: {
      id: number;
      codigoQR?: string | null;
      identificador?: string | null;
      tipo?: { nombre: string; icono?: string };
      marca?: { nombre: string };
      modelo?: { nombre: string };
      rol?: string | null;
    };
  }>;
  comentarios?: Array<{
    id: number;
    autorNombre?: string | null;
    autorTipo?: string | null;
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


// RF039: tipo de reporte. Sin rojo fijo — el rojo queda reservado para lo que
// significa un problema (estados, alertas). SOLICITUD usa un tono neutro
// (slate) y no uno de los ya usados por estado: la etiqueta solo distingue el
// tipo de ticket, el color sigue siendo cosa del estado.
const TICKET_TIPO_META: Record<string, { label: string; badge: string }> = {
  FALLA: { label: "Falla", badge: "border border-blue-200 bg-blue-50 text-blue-700" },
  MANTENCION: { label: "Mantención", badge: "border border-indigo-200 bg-indigo-50 text-indigo-700" },
  SOLICITUD: { label: "Solicitud", badge: "border border-slate-300 bg-slate-100 text-slate-700" },
};

// RF043: prioridad, como escala de intensidad y no como semáforo.
const TICKET_PRIORIDAD_META: Record<string, { label: string; badge: string }> = {
  BAJA: { label: "Prioridad baja", badge: "border border-slate-200 bg-slate-50 text-slate-600" },
  MEDIA: { label: "Prioridad media", badge: "border border-sky-200 bg-sky-50 text-sky-700" },
  ALTA: { label: "Prioridad alta", badge: "border border-blue-300 bg-blue-600 text-white" },
};

function getTicketStatusMeta(status: string, type?: string | null) {
  return getStatusMeta(status, type);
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

function MainScreen({ user, onLogout, branding }: MainScreenProps) {
  const brandName = branding?.displayName || 'Institución';
  const [laboratorio, setLaboratorio] = useState<Laboratorio | null>(null);
  const [loadingLab, setLoadingLab] = useState(true);
  const [errorLab, setErrorLab] = useState<string | null>(null);
  const [selectedSlot, setSelectedSlot] = useState<any | null>(null);
  const [selectedSlots, setSelectedSlots] = useState<any[]>([]);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedEquipos, setSelectedEquipos] = useState<number[]>([]);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [closedTicketsExpanded, setClosedTicketsExpanded] = useState(false);
  const [ticketTypeFilter, setTicketTypeFilter] = useState("FALLA");
  const [loadingTickets, setLoadingTickets] = useState(true);
  const [refreshingTickets, setRefreshingTickets] = useState(false);
  const [ticketsError, setTicketsError] = useState<string | null>(null);
  const [ticketsUpdatedAt, setTicketsUpdatedAt] = useState<number | null>(null);
  const [selectedTicketId, setSelectedTicketId] = useState<number | null>(null);
  const [showTicketModal, setShowTicketModal] = useState(false);
  const [shouldOpenChat, setShouldOpenChat] = useState(false); // Controlar si debe abrir el chat automáticamente
  const [showEditModal, setShowEditModal] = useState(false);
  const [showSolicitudModal, setShowSolicitudModal] = useState(false);

  // Cache para tipos de falla
  const [tiposFallaCache, setTiposFallaCache] = useState<any[]>([]);

  const userRef = useRef(user);
  const ticketsRef = useRef<Ticket[]>([]);

  // Estado para manejar notificaciones pendientes de abrir
  const pendingNotificationRef = useRef<{ ticketId: number; openChat?: boolean } | null>(null);

  // Estado para notificaciones internas
  const [notifications, setNotifications] = useState<Notification[]>([]);

  useEffect(() => {
    userRef.current = user;
  }, [user]);

  // Cargar tipos de falla al montar el componente (caché)
  useEffect(() => {
    async function fetchTiposFalla() {
      try {
        setTiposFallaCache(await invoke('catalog.failureTypes.list'));
      } catch (err) {
        console.error('Error al cargar tipos de falla en caché:', err);
      }
    }

    fetchTiposFalla();
  }, []);

  const fetchLaboratorio = useCallback(async () => {
    setLoadingLab(true);

    try {
      const currentUser = userRef.current;

      const labId = laboratorioIdDeSesion(currentUser);
      if (labId === null) {
        setErrorLab(describirErrorLaboratorio('CREDENCIAL_SIN_LABORATORIO'));
        setLaboratorio(null);
        return;
      }

      const data = await invoke<Laboratorio>('lab.desktopDetail', { id: labId });
      setLaboratorio(data);
      setErrorLab(null);
    } catch (error: any) {
      console.error("[MainScreen] error al cargar laboratorio:", error);
      setErrorLab(describirErrorLaboratorio(error.code));
    } finally {
      setLoadingLab(false);
    }
  }, []);

  const fetchTickets = useCallback(async () => {
    const currentUser = userRef.current;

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
      const data = await invoke('ticket.listMine');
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
      setTicketsError(describirErrorAccionTicket(error));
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

  // Función para actualizar solo un equipo específico en el layout (sin fetch)
  const updateEquipoInLayout = useCallback((equipoId: number, estadoOperativo?: string, estadoTecnico?: string) => {
    console.log(`✨ Actualizando equipo ${equipoId} en estado local (sin fetch)`, { estadoOperativo, estadoTecnico });

    setLaboratorio((prev) => {
      if (!prev || !prev.layoutJson) return prev;

      let updated = false;

      const newLayout = prev.layoutJson.map((fila) =>
        fila.map((slot) => {
          if (slot.equipo?.id === equipoId) {
            updated = true;
            return {
              ...slot,
              equipo: {
                ...slot.equipo,
                ...(estadoOperativo && { estadoOperativo }),
                ...(estadoTecnico && { estadoTecnico }),
              },
            };
          }
          return slot;
        })
      );

      if (updated) {
        console.log(`✅ Equipo ${equipoId} actualizado en estado local`);
        return {
          ...prev,
          layoutJson: newLayout,
        };
      }

      console.log(`⚠️ Equipo ${equipoId} no encontrado en layout, ignorando`);
      return prev;
    });
  }, []);

  // Función para actualizar solo un ticket específico
  const updateTicket = useCallback(async (ticketId: number) => {
    try {
      const result = await invoke<Ticket | Ticket[]>('ticket.detail', { id: ticketId });
      const ticketActualizado = Array.isArray(result) ? result[0] : result;
      if (!ticketActualizado) return;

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

  // Función para agregar notificación interna
  const addNotification = useCallback((
    type: 'message' | 'ticket-assigned' | 'ticket-updated',
    title: string,
    body: string,
    ticketId: number,
    openChat: boolean = false
  ) => {
    const newNotification: Notification = {
      id: `${Date.now()}-${Math.random()}`,
      type,
      title,
      body,
      ticketId,
      timestamp: new Date(),
      read: false,
      openChat,
    };

    setNotifications(prev => [newNotification, ...prev].slice(0, 50)); // Mantener máximo 50
  }, []);

  // EventIds ya convertidos en notificación de campanita. El worker puede
  // reenviar el mismo frame hasta recibir `realtime.applied`, así que se
  // deduplica aquí para no encender la campanita dos veces.
  const notifiedEventIdsRef = useRef<Set<string>>(new Set());

  /**
   * RF014: deriva la alerta visual al profesor directamente del `EventFrame`
   * v1 (que ya no transporta `payload`). Antes esto vivía en el `switch
   * (data.type)` de más abajo, hoy inalcanzable porque todo frame trae
   * `queryKeys[]` y el handler retorna antes.
   */
  const notifyFromEventFrame = useCallback(async (frame: any) => {
    const eventId: unknown = frame?.eventId;
    const aggregate = frame?.aggregate;
    if (typeof eventId !== 'string' || !eventId) return;
    if (frame?.type !== 'TicketChanged' || aggregate?.type !== 'TICKET') return;
    if (notifiedEventIdsRef.current.has(eventId)) return;

    const ticketId = Number(aggregate?.id);
    if (!Number.isFinite(ticketId)) return;

    const changeKinds: string[] = Array.isArray(frame?.changeKinds) ? frame.changeKinds : [];

    const remember = () => {
      notifiedEventIdsRef.current.add(eventId);
      if (notifiedEventIdsRef.current.size > 200) {
        notifiedEventIdsRef.current = new Set(
          Array.from(notifiedEventIdsRef.current).slice(-200)
        );
      }
    };

    if (changeKinds.includes('commented')) {
      try {
        const result = await invoke<Ticket | Ticket[]>('ticket.detail', { id: ticketId });
        const ticket = Array.isArray(result) ? result[0] : result;
        const comentarios = ticket?.comentarios ?? [];
        const ultimo = comentarios[comentarios.length - 1];
        // Solo avisamos de mensajes de soporte: los del propio profesor
        // llegan con autorTipo 'DOCENTE' (ver principalAuthorType en web).
        if (ultimo && ultimo.autorTipo === 'SOPORTE_TECNICO') {
          const autor = ultimo.autorNombre || 'Soporte técnico';
          const texto = ultimo.mensaje ?? '';
          remember();
          addNotification(
            'message',
            `💬 Nuevo mensaje de ${autor}`,
            texto.length > 100 ? `${texto.slice(0, 100)}…` : texto,
            ticketId,
            true // abrir el chat directamente
          );
        }
      } catch (error) {
        console.error('[MainScreen] No se pudo derivar la notificación de comentario:', error);
      }
      return;
    }

    const updateLabels: Record<string, string> = {
      closed: 'Tu ticket fue cerrado',
      cancelled: 'Tu ticket fue cancelado',
      reopened: 'Tu ticket fue reabierto',
      assigned: 'Tu ticket fue tomado por soporte',
      status: 'El estado de tu ticket cambió',
    };
    const kind = changeKinds.find((value) => value in updateLabels);
    if (kind) {
      remember();
      addNotification('ticket-updated', updateLabels[kind], `Ticket #${ticketId}`, ticketId, false);
    }
  }, [addNotification]);

  // Manejar clic en notificación
  const handleNotificationClick = useCallback((notification: Notification) => {
    // Abrir el modal inmediatamente (el polling ya mantiene los datos actualizados)
    setSelectedTicketId(notification.ticketId);
    setShowTicketModal(true);

    // Si es una notificación de mensaje, indicar que debe abrir el chat automáticamente
    if (notification.openChat) {
      setShouldOpenChat(true);
    }
  }, []);

  // Marcar notificación como leída
  const markAsRead = useCallback((notificationId: string) => {
    setNotifications(prev =>
      prev.map(n => n.id === notificationId ? { ...n, read: true } : n)
    );
  }, []);

  // Marcar todas como leídas
  const markAllAsRead = useCallback(() => {
    setNotifications(prev => prev.map(n => ({ ...n, read: true })));
  }, []);

  // Limpiar todas las notificaciones
  const clearAllNotifications = useCallback(() => {
    setNotifications([]);
  }, []);

  useEffect(() => {
    const realtimeClient = getRealtimeClient();

    const unsubscribe = realtimeClient.subscribe("query-keys", async (data: any) => {
      console.log(`🔔 [Realtime] Evento recibido:`, data);

      // EventFrame v1 carries canonical tenant-prefixed query keys. The
      // renderer never reconstructs tenant routing or legacy channel names.
      if (Array.isArray(data?.queryKeys)) {
        await Promise.all([fetchTickets(), fetchLaboratorio()]);
        await notifyFromEventFrame(data);
        return;
      }

      // Si no hay data o type, solo logueamos y no hacemos nada
      if (!data || !data.type) {
        console.warn('[Realtime] Evento sin tipo, ignorando');
        return;
      }

      // Actualización granular basada en el tipo de evento
      switch (data.type) {
        case 'item-repair-started':
          // Cuando se inicia la reparación, el equipo pasa a EN_REPARACION
          if (data.equipoId) {
            updateEquipoInLayout(data.equipoId, undefined, 'EN_REPARACION');
          }
          // Actualizar el ticket relacionado
          if (data.ticketId) {
            updateTicket(data.ticketId);
          }
          break;

        case 'equipo-updated':
          // Actualizar solo el equipo específico sin hacer fetch
          if (data.equipoId) {
            updateEquipoInLayout(data.equipoId, data.estadoOperativo, data.estadoTecnico);
          }
          // Actualizar el ticket relacionado si existe
          if (data.ticketId) {
            updateTicket(data.ticketId);
          }
          break;

        case 'ticket-created':
          // Recargar solo tickets
          console.log(`🎫 Ticket creado, recargando tickets`);
          fetchTickets();
          // Actualizar equipos afectados sin fetch
          if (data.equipoIds && Array.isArray(data.equipoIds)) {
            data.equipoIds.forEach((equipoId: number) => {
              // Marcar como FALLA_REPORTADA (estado técnico al crear ticket)
              updateEquipoInLayout(equipoId, undefined, 'FALLA_REPORTADA');
            });
          }
          break;

        case 'ticket-closed':
        case 'ticket-cancelled':
          // Recargar tickets
          console.log(`🎫 Ticket cerrado/cancelado, recargando tickets`);
          fetchTickets();
          // Actualizar equipos afectados
          if (data.equipoIds && Array.isArray(data.equipoIds)) {
            data.equipoIds.forEach((equipoId: number) => {
              // Al cerrar/cancelar, los equipos vuelven a OK
              updateEquipoInLayout(equipoId, undefined, 'OK');
            });
          }
          if (data.ticketId) {
            updateTicket(data.ticketId);
          }
          break;

        case 'ticket-reopened':
          // RF029: Ticket reabierto - marcar equipos como FALLA_REPORTADA nuevamente
          console.log(`🔄 Ticket reabierto, recargando tickets`);
          fetchTickets();
          // Actualizar equipos afectados
          if (data.equipoIds && Array.isArray(data.equipoIds)) {
            data.equipoIds.forEach((equipoId: number) => {
              // Al reabrir, los equipos vuelven a FALLA_REPORTADA
              updateEquipoInLayout(equipoId, undefined, 'FALLA_REPORTADA');
            });
          }
          if (data.ticketId) {
            updateTicket(data.ticketId);
          }
          break;

        case 'messages-read':
          // Mensajes marcados como leídos - solo actualizar el ticket específico
          // No necesitamos hacer nada aquí porque el TicketDetailModal ya maneja esto
          if (data.ticketId) {
            console.log(`✅ Mensajes del ticket ${data.ticketId} marcados como leídos por ${data.readBy}`);
          }
          break;

        case 'ticket-updated':
        case 'ticket-assigned':
        case 'ticket-released':
          // Solo actualizar el ticket específico o recargar todos si se liberó
          if (data.ticketId) {
            if (data.type === 'ticket-released') {
              // Recargar todos los tickets cuando se libera uno para actualizar listas
              console.log('🔓 Ticket liberado, recargando lista completa');
              fetchTickets();
            } else {
              updateTicket(data.ticketId);
            }
          }
          break;

        case 'laboratorio-updated':
        case 'aula-updated':
          // Solo recargar si hay cambio de layout (drag & drop)
          if (data.hasLayoutChange) {
            console.log(`🏗️ Layout actualizado, recargando laboratorio`);
            fetchLaboratorio();
          }
          break;

        case 'equipo-deleted':
          // Recargar laboratorio cuando se elimina un equipo
          console.log(`🗑️ Equipo eliminado, recargando laboratorio`);
          fetchLaboratorio();
          break;

        default:
          // Para eventos desconocidos, solo logueamos
          console.warn(`⚠️ Tipo de evento desconocido: ${data.type}`);
          break;
      }
    });

    return () => {
      unsubscribe();
    };
  }, [fetchLaboratorio, fetchTickets, updateEquipoInLayout, updateTicket, addNotification, notifyFromEventFrame]);

  useEffect(() => {
    let restOnlyTimer: ReturnType<typeof setInterval> | null = null;
    const refetchAll = () => void Promise.all([fetchTickets(), fetchLaboratorio()]);
    const applyStatus = (value: any) => {
      if (restOnlyTimer) { clearInterval(restOnlyTimer); restOnlyTimer = null; }
      if (value?.status === 'REST_ONLY') { refetchAll(); restOnlyTimer = setInterval(refetchAll, 30_000); }
    };
    const unsubscribeStatus = window.controlFallas.onRealtimeStatus(applyStatus);
    void window.controlFallas.invoke('realtime.status').then(applyStatus);
    const onFocus = () => refetchAll();
    window.addEventListener('focus', onFocus);
    return () => { unsubscribeStatus(); if (restOnlyTimer) clearInterval(restOnlyTimer); window.removeEventListener('focus', onFocus); };
  }, [fetchTickets, fetchLaboratorio]);

  // Efecto para abrir ticket cuando se hace clic en una notificación
  useEffect(() => {
    if (pendingNotificationRef.current && tickets.length > 0) {
      const { ticketId, openChat } = pendingNotificationRef.current;

      // Buscar el ticket en la lista
      const ticket = tickets.find(t => t.id === ticketId);

      if (ticket) {
        console.log(`🔔 Abriendo ticket ${ticketId} desde notificación${openChat ? ' (chat)' : ''}`);

        // Seleccionar el ticket y abrir el modal
        setSelectedTicketId(ticketId);
        setShowTicketModal(true);
        setShouldOpenChat(!!openChat); // Establecer si debe abrir el chat

        // Limpiar la referencia
        pendingNotificationRef.current = null;
      } else {
        console.warn(`⚠️ Ticket ${ticketId} no encontrado en la lista actual`);
        // No limpiar la referencia aún, tal vez se cargue después
      }
    }
  }, [tickets]);

  function handleSlotClick(slot: any) {
    if (!slot.equipo) {
      return;
    }

    const equipo = slot.equipo;

    // Validation: Cannot report equipment that is DADO_BAJA
    if (equipo.estadoOperativo === 'DADO_BAJA') {
      // Optionally show a notification or warning
      console.warn('No se puede reportar un equipo dado de baja');
      return;
    }

    // Validation: Cannot report if already has FALLA_REPORTADA or EN_REPARACION
    if (equipo.estadoTecnico === 'FALLA_REPORTADA' || equipo.estadoTecnico === 'EN_REPARACION') {
      console.warn('Este equipo ya tiene una falla reportada o está en reparación');
      // Still allow viewing details in non-selection mode
      if (!selectionMode) {
        setSelectedSlot(slot);
      }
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

          // Count based on estadoTecnico (technical status)
          switch (slot.equipo.estadoTecnico) {
            case "OK":
              counters.activos += 1;
              break;
            case "FALLA_REPORTADA":
              counters.reporte += 1;
              break;
            case "EN_REPARACION":
              counters.reparacion += 1;
              break;
            case "REPARADO":
              // Count as active (reparado means ready to use)
              counters.activos += 1;
              break;
            default:
              break;
          }

          // Count based on estadoOperativo (operational status)
          if (slot.equipo.estadoOperativo === "DADO_BAJA") {
            counters.baja += 1;
          } else if (slot.equipo.estadoOperativo === "INACTIVO") {
            counters.inactivos += 1;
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
        iconBg: "bg-gray-100",
        iconClass: "text-gray-600",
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
  const ticketTypes = ["FALLA", "SOLICITUD", ...(tickets.some(ticket => ticket.tipo?.toUpperCase() === "MANTENCION") ? ["MANTENCION"] : [])];
  const selectedTypeIndex = Math.max(0, ticketTypes.indexOf(ticketTypeFilter));

  const isTicketsSkeleton = loadingTickets && tickets.length === 0;

  const handleCancelTicket = useCallback(async (ticketId: number) => {
    await invoke('ticket.cancel', { id: ticketId, body: {} });

    // Recargar todo para asegurar sincronización
    await Promise.all([
      fetchTickets(),
      fetchLaboratorio()
    ]);

    console.log('✅ Ticket cancelado y datos actualizados');
  }, [fetchTickets, fetchLaboratorio]);

  const handleEditTicket = useCallback((ticketId: number) => {
    setSelectedTicketId(ticketId);
    setShowTicketModal(false); // Cerrar modal de detalle
    setShowEditModal(true); // Abrir modal de edición
  }, []);

  // El modal de "Reportar Falla" ofrece editar el ticket activo en vez de
  // crear otro (409 EQUIPO_CON_TICKET_ACTIVO). Se refresca `tickets` antes
  // de abrir EditTicketModal: ese conflicto recien se detecto en el
  // servidor, así que puede ser mas nuevo que la última carga de esta
  // lista, y EditTicketModal necesita encontrarlo ahí (igual que
  // handleEditTicket, que confía en que ya está cargado).
  const handleEditTicketFromReporte = useCallback(async (ticketId: number) => {
    setSelectedSlot(null);
    setSelectedSlots([]);
    await fetchTickets();
    setSelectedTicketId(ticketId);
    setShowEditModal(true);
  }, [fetchTickets]);

  const handleEditSuccess = useCallback(() => {
    // Recargar tickets después de editar
    fetchTickets();
    fetchLaboratorio();
  }, [fetchTickets, fetchLaboratorio]);

  const handleSolicitudSuccess = useCallback(() => {
    fetchTickets();
    fetchLaboratorio();
  }, [fetchTickets, fetchLaboratorio]);

  const handleOpenTicketDetail = useCallback((ticketId: number) => {
    setSelectedTicketId(ticketId);
    setShowTicketModal(true);
  }, []);

  const handleCloseTicketModal = useCallback(() => {
    setShowTicketModal(false);
  }, []);

  const handleCloseEditModal = useCallback(() => {
    setShowEditModal(false);
  }, []);

  const handleMessageSent = useCallback(() => {
    // Actualizar el ticket cuando se envía un mensaje para que aparezca inmediatamente
    if (selectedTicketId) {
      updateTicket(selectedTicketId);
    }
  }, [selectedTicketId, updateTicket]);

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
    <div className="relative flex h-screen flex-col bg-gradient-to-br from-gray-100 via-white to-gray-100 text-gray-900">
      <div className="absolute inset-0 -z-10">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_top,_rgba(248,250,252,1)_0%,_rgba(226,232,240,0.65)_40%,_rgba(226,232,240,0.3)_70%,_rgba(226,232,240,0.15)_100%)]" />
        <div className="pointer-events-none absolute left-[-12%] top-10 h-72 w-72 rounded-full bg-red-400/10 blur-3xl" />
        <div className="pointer-events-none absolute right-[-10%] bottom-[-18%] h-96 w-96 rounded-full bg-gray-400/15 blur-3xl" />
      </div>

      <header
        className="sticky top-0 z-20 border-b shadow-lg backdrop-blur"
        style={{
          color: 'var(--theme-navbar-text)',
          borderColor: 'color-mix(in srgb, var(--theme-navbar-active) 40%, transparent)',
          background: 'linear-gradient(to right, var(--theme-navbar-bg), var(--theme-navbar-active), var(--theme-navbar-active))',
          boxShadow: '0 10px 15px -3px color-mix(in srgb, var(--theme-navbar-active) 20%, transparent)',
        }}
      >
        <div className="mx-auto flex w-full max-w-[95%] items-center justify-between px-4 py-3">
          <div className="flex items-center gap-4">
            {branding?.logoUrl ? (
              (() => {
                const logoHeight = branding.logoSizeDesktop ?? LOGO_SIZE_DESKTOP_DEFAULT;
                return branding.logoFondoActivo ? (
                  <span
                    className="inline-flex items-center justify-center"
                    style={{
                      backgroundColor: branding.logoFondoColor || '#FFFFFF',
                      padding: branding.logoPadding ?? LOGO_PADDING_DEFAULT,
                      borderRadius: logoRadiusPx(branding.logoRadiusPercent ?? LOGO_RADIUS_PERCENT_DEFAULT),
                    }}
                  >
                    <img
                      src={branding.logoUrl}
                      alt={brandName}
                      className="w-auto object-contain"
                      style={{ height: logoHeight }}
                    />
                  </span>
                ) : (
                  <img
                    src={branding.logoUrl}
                    alt={brandName}
                    className="w-auto object-contain drop-shadow"
                    style={{ height: logoHeight }}
                  />
                );
              })()
            ) : (
              <div
                className="flex h-[3.5rem] w-[3.5rem] items-center justify-center rounded-xl bg-white/15 text-xl font-bold text-white"
                aria-hidden="true"
              >
                {brandName.slice(0, 1).toUpperCase()}
              </div>
            )}

            <div>
              <p
                className="text-[0.7rem] font-semibold uppercase tracking-[0.35em]"
                style={{ color: 'color-mix(in srgb, var(--theme-navbar-text) 80%, transparent)' }}
              >
                {"APLICACI\u00D3N DE ESCRITORIO"}
              </p>
              <h1 className="text-lg font-semibold" style={{ color: 'var(--theme-navbar-text)' }}>Control de Fallas</h1>
            </div>
          </div>

          <div className="flex items-center gap-4">
            <p className="text-sm font-semibold" style={{ color: 'var(--theme-navbar-text)' }}>
              {user.name || user.username || "Usuario"}
            </p>

            {/* Centro de notificaciones */}
            <div className="bg-white/10 rounded-lg">
              <NotificationCenter
                notifications={notifications}
                onNotificationClick={handleNotificationClick}
                onMarkAsRead={markAsRead}
                onMarkAllAsRead={markAllAsRead}
                onClearAll={clearAllNotifications}
              />
            </div>

            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-2 rounded-xl border border-white/30 bg-white/10 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-white/15 focus:outline-none focus:ring-2 focus:ring-white/50 focus:ring-offset-2 focus:ring-offset-red-600/50"
            >
              <LogOut className="h-4 w-4" />
              {"Cerrar sesi\u00F3n"}
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-[95%] px-3 py-3">
          {loadingLab ? (
            <div className="overflow-hidden rounded-3xl border border-gray-200 bg-white/90 p-12 text-center shadow-lg">
              <div className="mx-auto flex max-w-sm flex-col items-center gap-4 text-gray-500">
                <div className="h-12 w-12 animate-spin rounded-full border-4 border-gray-200 border-t-red-500" />
                <p className="text-sm font-medium">Preparando tu laboratorio...</p>
                <p className="text-xs text-gray-400">Sincronizando con el servidor institucional.</p>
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
                <div className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-lg">
                  <div className="border-b border-gray-100 bg-gradient-to-r from-white via-white to-gray-50 px-3 py-2">
                    <div className="flex items-center gap-2 text-sm font-medium text-gray-500">
                      <MapPin className="h-4 w-4 text-red-500" />
                      Laboratorio asignado
                    </div>
                    <h2 className="mt-1 text-xl font-semibold text-gray-900">
                      {laboratorio.nombre}
                    </h2>
                    {laboratorio.piso && (
                      <p className="text-sm text-gray-500">{laboratorio.piso.nombre}</p>
                    )}
                  </div>
                  <div className="space-y-2 px-3 py-2">
                    {laboratorio.numero && (
                      <span className="inline-flex items-center rounded-full bg-gray-900 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-white">
                        No. {laboratorio.numero}
                      </span>
                    )}

                  </div>
                </div>

                {summaryCards.length > 0 && (
                  <div className="space-y-2">
                    {summaryCards.map((card) => (
                      <div
                        key={card.label}
                        className="rounded-xl border border-gray-200 bg-white/90 p-2.5 shadow-sm transition hover:-trangray-y-0.5 hover:shadow"
                      >
                        <div className="flex items-start gap-2.5">
                          <div
                            className={`flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg ${card.iconBg}`}
                          >
                            <card.icon className={`h-4 w-4 ${card.iconClass}`} />
                          </div>
                          <div className="flex-1">
                            <p className="text-[0.65rem] font-semibold uppercase tracking-wide text-gray-500">
                              {card.label}
                            </p>
                            <p className="mt-0.5 text-xl font-semibold text-gray-900">
                              {card.value}
                            </p>
                            {card.subtitle ? (
                              <p className="mt-1 text-xs text-gray-500">{card.subtitle}</p>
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
                <div className="rounded-2xl border border-gray-200 bg-white/90 p-3 shadow-md">
                  <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        onClick={toggleSelectionMode}
                        className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${
                          selectionMode
                            ? "bg-orange-500 text-white shadow hover:bg-orange-500/90"
                            : "bg-gray-100 text-gray-700 hover:bg-gray-200"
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
                            className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-gray-200 text-gray-500 transition hover:bg-gray-100"
                            title="Limpiar selección"
                          >
                            <X className="h-4 w-4" />
                          </button>
                        </>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-end gap-3">
                      {selectionMode && selectedEquipos.length > 0 ? (
                        <button
                          onClick={openMultiReportModal}
                          className="inline-flex items-center gap-2 rounded-xl bg-red-600 px-5 py-2 text-sm font-semibold text-white shadow hover:bg-red-500 focus:outline-none focus:ring-2 focus:ring-red-500/40 focus:ring-offset-2 focus:ring-offset-white"
                        >
                          <FileText className="h-4 w-4" />
                          Reportar fallas
                        </button>
                      ) : (
                        <p className="text-xs text-gray-500 md:text-sm">
                          Activa el modo selección para reportar fallas. Cada equipo tendrá seguimiento individual.
                        </p>
                      )}
                      <button
                        type="button"
                        onClick={() => setShowSolicitudModal(true)}
                        className="inline-flex items-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-5 py-2 text-sm font-semibold text-blue-700 shadow-sm hover:bg-blue-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:ring-offset-2 focus:ring-offset-white"
                      >
                        <ClipboardList className="h-4 w-4" />
                        Solicitar instalación o cambio
                      </button>
                    </div>
                  </div>
                </div>

                <div className="grid gap-3 lg:grid-cols-[minmax(0,3fr)_minmax(0,1fr)]">
                  <div className="rounded-2xl border border-gray-200 bg-white/95 shadow-xl h-[calc(100vh-220px)] flex flex-col overflow-hidden">
                    <LabMapView
                      layout={laboratorio.layoutJson || []}
                      onSlotClick={handleSlotClick}
                      selectedEquipos={selectedEquipos}
                      selectionMode={selectionMode}
                    />
                  </div>

                  <div className="space-y-3 flex flex-col h-[calc(100vh-220px)]">
                    <div className="rounded-2xl border border-gray-200 bg-white/95 shadow-md flex flex-col flex-1 min-h-0">
                      <div className="flex items-center justify-between gap-2 border-b border-gray-100 px-3 py-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-gray-500">
                            <MessageSquare className="h-4 w-4 text-red-500 flex-shrink-0" />
                            <span className="truncate">Mis tickets</span>
                          </div>
                          <p className="mt-1 text-xs text-gray-400 truncate">Actualizado: {ticketsUpdatedLabel}</p>
                        </div>
                        <button
                          onClick={fetchTickets}
                          disabled={refreshingTickets}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs font-semibold text-gray-600 transition hover:border-red-300 hover:text-red-600 focus:outline-none focus:ring-2 focus:ring-red-500/30 focus:ring-offset-2 focus:ring-offset-white disabled:cursor-not-allowed disabled:opacity-60 flex-shrink-0"
                        >
                          <RefreshCw className={`h-3.5 w-3.5 ${refreshingTickets ? "animate-spin text-red-500" : ""}`} />
                          <span className="hidden sm:inline">{refreshingTickets ? "Actualizando" : "Actualizar"}</span>
                        </button>
                      </div>

                      <div className="space-y-4 px-4 py-3 flex-1 overflow-y-auto">
                        {isTicketsSkeleton ? (
                          <div className="space-y-2">
                            {[1, 2, 3].map((item) => (
                              <div key={item} className="h-16 animate-pulse rounded-2xl bg-gray-100/80" />
                            ))}
                          </div>
                        ) : ticketsError ? (
                          <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-600 shadow-sm">
                            {ticketsError}
                          </div>
                        ) : tickets.length === 0 ? (
                          <div className="rounded-2xl border border-gray-200 bg-gray-50 px-4 py-6 text-center text-sm text-gray-500">
                            <p className="font-semibold text-gray-700">Sin tickets abiertos</p>
                            <p className="mt-2 text-xs text-gray-400">
                              Cuando registres una falla la veras aqui junto a su estado.
                            </p>
                          </div>
                        ) : (
                          <>
                            <div className="grid grid-cols-2 gap-2 text-xs text-gray-500">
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
                              <div className="rounded-2xl border border-gray-200 bg-gray-50 px-3 py-2">
                                <p className="text-[0.65rem] font-semibold uppercase text-gray-600">
                                  Cerrados
                                </p>
                                <p className="text-lg font-semibold text-gray-700">
                                  {ticketSummary.cerrados}
                                </p>
                              </div>
                            </div>

                            <div className="space-y-2">
                              <div role="tablist" aria-label="Tipo de ticket" className="relative flex rounded-full bg-gray-100 p-1">
                                <span aria-hidden="true" className="pointer-events-none absolute bottom-1 top-1 left-1 rounded-full shadow-sm transition-transform duration-200 ease-out motion-reduce:transition-none" style={{ width: `calc((100% - 8px) / ${ticketTypes.length})`, transform: `translateX(${selectedTypeIndex * 100}%)`, backgroundColor: 'var(--theme-button-primary-bg, var(--color-primary, #dc2626))' }} />
                                {ticketTypes.map(type => { const count = partitionTickets(partitionTicketsByType(tickets)[type as keyof ReturnType<typeof partitionTicketsByType>]).open.length; const label = type === "FALLA" ? "Fallas" : type === "SOLICITUD" ? "Solicitudes" : "Mantención"; const active = ticketTypeFilter === type; return <button key={type} role="tab" aria-selected={active} onClick={() => { setTicketTypeFilter(type); setClosedTicketsExpanded(false); }} style={active ? { color: 'var(--theme-button-primary-text, #fff)' } : undefined} className={`relative z-10 flex-1 rounded-full px-2 py-2 text-xs font-semibold transition-colors duration-150 ${active ? "" : "text-gray-500 hover:text-gray-800"}`}>{label} <span className="ml-1 rounded-full bg-black/5 px-1.5 py-0.5">{count}</span></button>; })}
                              </div>
                              {partitionTickets(partitionTicketsByType(tickets)[ticketTypeFilter as keyof ReturnType<typeof partitionTicketsByType>]).open.length === 0 && partitionTickets(partitionTicketsByType(tickets)[ticketTypeFilter as keyof ReturnType<typeof partitionTicketsByType>]).closed.length === 0 && <p className="rounded-xl border border-dashed border-gray-200 px-3 py-4 text-center text-sm text-gray-500">No hay tickets en esta categoría.</p>}
                              {partitionTickets(partitionTicketsByType(tickets)[ticketTypeFilter as keyof ReturnType<typeof partitionTicketsByType>]).open.map((ticket) => {
                                const meta = getTicketStatusMeta(ticket.estado, ticket.tipo);
                                const tipoMeta = ticket.tipo ? TICKET_TIPO_META[ticket.tipo] : null;
                                const prioridadMeta = ticket.prioridad ? TICKET_PRIORIDAD_META[ticket.prioridad] : null;
                                const lastUpdate =
                                  ticket.fechaActualizacion ||
                                  ticket.updatedAt ||
                                  ticket.fechaReporte ||
                                  ticket.createdAt;

                                return (
                                  <button
                                    key={ticket.id}
                                    type="button"
                                    onClick={() => handleOpenTicketDetail(ticket.id)}
                                    className="group w-full text-left rounded-xl border border-gray-200 bg-gray-50/70 px-3 py-2 transition hover:border-red-300 hover:bg-red-50/60 hover:shadow-md"
                                  >
                                    <div className="flex items-start justify-between gap-2">
                                      <div className="min-w-0 flex-1">
                                        <p className="text-sm font-semibold text-gray-800 group-hover:text-red-700 transition truncate">
                                          {ticket.titulo}
                                        </p>
                                        <p className="text-xs text-gray-500 whitespace-nowrap">
                                          {formatRelativeTime(lastUpdate)}
                                        </p>
                                      </div>
                                      <span
                                        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[0.65rem] font-semibold ${meta.badge} flex-shrink-0`}
                                      >
                                        <span className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} />
                                        <span className="hidden sm:inline">{meta.label}</span>
                                      </span>
                                    </div>

                                    <div className="mt-2 flex flex-wrap items-center gap-2 text-[0.65rem] text-gray-500">
                                      {tipoMeta && (
                                        <span className={`inline-flex items-center rounded-full px-2 py-0.5 font-semibold ${tipoMeta.badge}`}>
                                          {tipoMeta.label}
                                        </span>
                                      )}
                                      {prioridadMeta && (
                                        <span className={`inline-flex items-center rounded-full px-2 py-0.5 font-semibold ${prioridadMeta.badge}`}>
                                          {prioridadMeta.label}
                                        </span>
                                      )}
                                      <span className="inline-flex items-center gap-1 rounded-full border border-gray-200 bg-white/80 px-2 py-0.5 font-medium text-gray-600">
                                        <Cpu className="h-3 w-3 text-red-500 flex-shrink-0" />
                                        <span className="whitespace-nowrap">{ticket.itemsEquipo?.length ?? 0} equipos</span>
                                      </span>
                                      {ticket.asignadoANombre && (
                                        <span className="inline-flex items-center gap-1 rounded-full border border-gray-200 bg-white/80 px-2 py-0.5 font-medium text-gray-600 max-w-[120px]">
                                          <Users className="h-3 w-3 text-gray-500 flex-shrink-0" />
                                          <span className="truncate">{ticket.asignadoANombre}</span>
                                        </span>
                                      )}
                                    </div>
                                  </button>
                                );
                              })}
                              {partitionTickets(partitionTicketsByType(tickets)[ticketTypeFilter as keyof ReturnType<typeof partitionTicketsByType>]).closed.length > 0 && (
                                <>
                                  <button type="button" aria-expanded={closedTicketsExpanded} onClick={() => setClosedTicketsExpanded(v => !v)} className="w-full flex items-center gap-2 rounded-xl border border-gray-200 px-3 py-2 text-left text-sm font-semibold text-gray-600">
                                    {closedTicketsExpanded ? <span aria-hidden="true">⌄</span> : <span aria-hidden="true">›</span>}
                                    Cerrados ({partitionTickets(partitionTicketsByType(tickets)[ticketTypeFilter as keyof ReturnType<typeof partitionTicketsByType>]).closed.length})
                                  </button>
                                  {closedTicketsExpanded && partitionTickets(partitionTicketsByType(tickets)[ticketTypeFilter as keyof ReturnType<typeof partitionTicketsByType>]).closed.map(ticket => {
                                    const meta = getTicketStatusMeta(ticket.estado, ticket.tipo);
                                    return <button key={ticket.id} type="button" onClick={() => handleOpenTicketDetail(ticket.id)} className="w-full text-left rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 opacity-90"><div className="flex justify-between gap-2"><span className="truncate text-sm font-semibold">{ticket.titulo}</span><span className={`rounded-full px-2 py-1 text-xs ${meta.badge}`}>{meta.label}</span></div></button>;
                                  })}
                                </>
                              )}
                            </div>
                          </>
                        )}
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
          tiposFallaCache={tiposFallaCache}
          onEditTicket={handleEditTicketFromReporte}
        />
      )}

      {selectedSlots.length > 0 && (
        <ReporteFallaModal
          slots={selectedSlots}
          onClose={handleCloseModal}
          onSuccess={handleReporteSuccess}
          tiposFallaCache={tiposFallaCache}
          onEditTicket={handleEditTicketFromReporte}
        />
      )}

      {showTicketModal && selectedTicket && (
        <TicketDetailModal
          ticket={selectedTicket}
          onClose={handleCloseTicketModal}
          onCancel={handleCancelTicket}
          onEdit={handleEditTicket}
          credentialId={user.id}
          credentialLaboratoryId={laboratorioIdDeSesion(user)}
          onMessageSent={handleMessageSent}
          openChat={shouldOpenChat}
          onChatOpened={() => {
            // Limpiar notificaciones de este ticket cuando se abre el chat
            setNotifications(prev => prev.filter(n => n.ticketId !== selectedTicket.id));
            setShouldOpenChat(false); // Resetear el flag
          }}
        />
      )}

      {showEditModal && selectedTicket && (
        <EditTicketModal
          ticket={selectedTicket}
          onClose={handleCloseEditModal}
          onSuccess={handleEditSuccess}
          onCancel={handleCancelTicket}
          laboratorioId={laboratorio?.id}
          tiposFallaCache={tiposFallaCache}
        />
      )}

      {showSolicitudModal && (
        <SolicitudModal
          laboratorio={laboratorio}
          onClose={() => setShowSolicitudModal(false)}
          onSuccess={handleSolicitudSuccess}
        />
      )}
    </div>
  );
}

export default MainScreen;
