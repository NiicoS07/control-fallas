import { isClosedTicket } from "../lib/statusPresentation";
import { getStatusMeta } from "../lib/statusPresentation";
import React, { useState, useRef, useEffect, useLayoutEffect } from 'react';
import { X, Clock, Cpu, Users, MessageSquare, Edit3, XCircle, AlertTriangle, AlertCircle, Send, Check, CheckCheck, RotateCcw } from 'lucide-react';
import { getRealtimeClient } from '../lib/realtime';
import { invoke } from '../lib/ipc';
import { describirErrorAccionTicket, puedeActuarEnTicket, puedeCancelarTicket } from '../lib/ticketActionErrors';
import MiniPlano from './MiniPlano';

interface Ticket {
  id: number;
  titulo: string;
  descripcion?: string | null;
  estado: string;
  // RF039. Opcional porque un ticket servido por una API anterior no lo trae
  // (se asume FALLA, como en el resto del escritorio).
  tipo?: 'FALLA' | 'MANTENCION' | 'SOLICITUD' | null;
  laboratorioId?: number | null;
  laboratorio?: { id?: number; nombre?: string } | null;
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
    tipoFalla?: { id: number; nombre: string } | null;
    estado?: string;
    // Solo en una SOLICITUD: resultado por equipo y el detalle que deja
    // soporte al marcarlo (version, metodo o el sintoma de la falla). El
    // docente los ve, pero no los edita: eso es del soporte asignado.
    resultado?: 'PENDIENTE' | 'APLICADO' | 'CON_FALLA' | 'OMITIDO' | null;
    detalle?: string | null;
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
    id: number | string;
    autorNombre?: string | null;
    autorTipo?: string | null;
    mensaje: string;
    createdAt: string;
    status?: 'sending' | 'sent' | 'read';
  }>;
}

interface TicketDetailModalProps {
  ticket: Ticket;
  onClose: () => void;
  onCancel?: (ticketId: number) => Promise<void>;
  onEdit?: (ticketId: number) => void;
  credentialId: string;
  onMessageSent?: () => void; // Callback para actualizar el ticket después de enviar mensaje
  openChat?: boolean; // Nueva prop para abrir el chat automáticamente
  onChatOpened?: () => void; // Callback para limpiar notificaciones cuando se abre el chat
  laboratorySnapshot?: any;
  credentialLaboratoryId?: number | null;
}


function getTicketStatusMeta(status: string, type?: string | null) {
  return getStatusMeta(status, type);
}

// RF039: etiqueta que distingue el tipo de ticket. Tono neutro (slate) para
// SOLICITUD: el color sigue reservado para el estado (de equipo o de ticket),
// no para el tipo.
const TICKET_TIPO_META: Record<string, { label: string; badge: string }> = {
  FALLA: { label: "Falla", badge: "border border-blue-200 bg-blue-50 text-blue-700" },
  MANTENCION: { label: "Mantención", badge: "border border-indigo-200 bg-indigo-50 text-indigo-700" },
  SOLICITUD: { label: "Solicitud", badge: "border border-slate-300 bg-slate-100 text-slate-700" },
};

function getTicketTipoMeta(tipo?: string | null) {
  const normalized = tipo?.toUpperCase?.() ?? "FALLA";
  return TICKET_TIPO_META[normalized] || TICKET_TIPO_META.FALLA;
}

// Resultado por equipo de una SOLICITUD (ver ticket "solicitud-modelo-api").
// No es el `estado` del item (que es el de una falla): una solicitud nunca
// toca estadoTecnico, asi que lo que el docente necesita ver es el avance por
// equipo que marca soporte.
function getResultadoMeta(resultado?: string | null) {
  const meta = getStatusMeta(resultado);
  return resultado ? meta : { ...meta, label: "Sin resultado" };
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
    ? `Hace ${years} año${yearSuffix}`
    : `En ${years} año${yearSuffix}`;
}

function TicketDetailModal({ ticket, onClose, onCancel, onEdit, credentialId, onMessageSent, openChat = false, onChatOpened, credentialLaboratoryId, laboratorySnapshot }: TicketDetailModalProps) {
  const [cancelling, setCancelling] = useState(false);
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [ticketLaboratory, setTicketLaboratory] = useState<{ id?: number; nombre?: string; layoutJson?: unknown; equipos?: Array<{ id: number; codigoQR?: string | null; nombre?: string | null }> } | null>(null);

  useEffect(() => {
    if (laboratorySnapshot?.id === credentialLaboratoryId) setTicketLaboratory(laboratorySnapshot);
  }, [laboratorySnapshot, credentialLaboratoryId]);

  // Estados para reabrir ticket (RF029)
  const [reopening, setReopening] = useState(false);
  const [showReopenConfirm, setShowReopenConfirm] = useState(false);
  const [reopenError, setReopenError] = useState<string | null>(null);
  const [chatOpen, setChatOpen] = useState(openChat); // Usar prop para abrir el chat
  const [reopenMotivo, setReopenMotivo] = useState('');
  const [selectedEquipos, setSelectedEquipos] = useState<number[]>([]); // IDs de TicketEquipoItem seleccionados
  const [equipoFallas, setEquipoFallas] = useState<Record<number, { descripcion: string; tipoFallaId?: number }>>({});
  const [expandedEquipo, setExpandedEquipo] = useState<number | null>(null); // Para controlar qué card está expandido

  // Estado local para el ticket que se actualiza con polling
  // Asegurar que los comentarios estén en orden ascendente (más viejos primero)
  const [localTicket, setLocalTicket] = useState<Ticket>(() => ({
    ...ticket,
    comentarios: ticket.comentarios ? [...ticket.comentarios].sort((a, b) =>
      new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    ) : []
  }));

  useEffect(() => {
    let active = true;
    if (!laboratorySnapshot) setTicketLaboratory(null);
    (async () => {
      try {
        const response = await invoke<any>('ticket.detail', { id: ticket.id });
        const fresh = Array.isArray(response) ? response[0] : response;
        if (active && fresh) setLocalTicket(previous => ({ ...previous, ...fresh }));
        const ticketLabId = Number(fresh?.laboratorioId ?? fresh?.laboratorio?.id ?? ticket.laboratorioId ?? ticket.laboratorio?.id);
        // lab.desktopDetail is scoped by the authenticated desktop credential. Never
        // request or render a different laboratory than the credential owns.
        if (!Number.isSafeInteger(ticketLabId) || ticketLabId <= 0 || ticketLabId !== credentialLaboratoryId) return;
        if (laboratorySnapshot?.id === credentialLaboratoryId) return;
        const lab = await invoke<any>('lab.desktopDetail', { id: credentialLaboratoryId });
        if (active && lab?.id === credentialLaboratoryId) setTicketLaboratory(lab);
      } catch {
        if (active) setTicketLaboratory(null);
      }
    })();
    return () => { active = false; };
  }, [ticket.id, ticket.laboratorioId, ticket.laboratorio?.id, credentialLaboratoryId]);

  useEffect(() => {
    setLocalTicket({
      ...ticket,
      comentarios: [...(ticket.comentarios ?? [])].sort((a, b) =>
        new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()),
    });
  }, [ticket]);

  // Estados del chat
  const [mensajeNuevo, setMensajeNuevo] = useState('');
  const [errorMensaje, setErrorMensaje] = useState<string | null>(null);
  const chatContainerRef = useRef<HTMLDivElement>(null);

  // Mantener mensajes optimistas separados del estado del servidor
  const [pendingComments, setPendingComments] = useState<Array<{
    id: string;
    mensaje: string;
    createdAt: string;
    autorNombre: string;
    autorTipo: string;
    status: 'sending' | 'sent';
  }>>([]);

  // Ref para evitar marcar como leídos múltiples veces
  const hasMarkedAsReadRef = useRef(false);

  // Ref para controlar fetch inicial desde notificación
  const hasInitialFetchRef = useRef(false);

  const meta = getTicketStatusMeta(localTicket.estado, localTicket.tipo);
  const lastUpdate =
    localTicket.fechaActualizacion ||
    localTicket.updatedAt ||
    localTicket.fechaReporte ||
    localTicket.createdAt;

  const isPending = localTicket.estado?.toUpperCase() === 'PENDIENTE';
  const isClosed = isClosedTicket(localTicket.estado ?? "");
  const isCerrado = localTicket.estado?.toUpperCase() === 'CERRADO'; // Solo CERRADO, no CANCELADO (para reabrir)
  // Una SOLICITUD no se edita ni se reabre desde el escritorio: editar aqui
  // asume la forma de una falla (tipo de falla por equipo) y reabrir lo
  // rechaza el servidor con 403 para la credencial que la pidio (reabrir
  // resetea el resultado de cada equipo, que es trabajo del soporte
  // asignado). Cancelar si sigue disponible: la API lo permite igual.
  const esSolicitud = localTicket.tipo?.toUpperCase() === 'SOLICITUD';
  const actionAccess = puedeActuarEnTicket(localTicket, credentialId);
  const cancelAccess = puedeCancelarTicket(localTicket, credentialId);
  const tipoMeta = getTicketTipoMeta(localTicket.tipo);

  // Combinar comentarios del servidor con mensajes optimistas pendientes
  // Un mensaje ya enviado que el servidor devolvió (mismo texto, enviado tras el
  // optimista) no se vuelve a mostrar: antes salía duplicado cuando el ticket se
  // refrescaba por una vía que no limpiaba los pendientes.
  const serverComments = localTicket.comentarios || [];
  const visiblePending = pendingComments.filter(p => !(
    p.status === 'sent' && serverComments.some(c =>
      c.mensaje === p.mensaje &&
      new Date(c.createdAt).getTime() >= new Date(p.createdAt).getTime() - 60_000
    )
  ));
  const allComments = [...serverComments, ...visiblePending]
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

  const handleCancelTicket = async () => {
    if (!onCancel) return;

    setCancelling(true);
    setCancelError(null);
    try {
      await onCancel(localTicket.id);
      setShowCancelConfirm(false);
      onClose();
    } catch (error: any) {
      console.error('Error al cancelar ticket:', error);
      setCancelError(describirErrorAccionTicket(error));
      setShowCancelConfirm(false);
    } finally {
      setCancelling(false);
    }
  };

  // RF029: Reabrir ticket cerrado
  const handleReopenTicket = async () => {
    if (selectedEquipos.length === 0) {
      setReopenError('Debe seleccionar al menos un equipo para reabrir');
      return;
    }

    setReopening(true);
    setReopenError(null);

    try {
      // Preparar datos de equipos con sus nuevas descripciones de falla
      const equiposData = selectedEquipos.map(itemId => ({
        itemId,
        nuevaDescripcion: equipoFallas[itemId]?.descripcion || undefined
      }));

      const result = await invoke('ticket.reopen', { id: localTicket.id, body: {
          motivo: reopenMotivo.trim() || 'El problema persiste',
          equiposSeleccionados: selectedEquipos, // IDs de TicketEquipoItem seleccionados (mantener para compatibilidad)
          equiposData, // Nuevos datos con descripciones de falla
        } });
      console.log('✅ Ticket reabierto correctamente:', result);

      // Actualizar el ticket local con el estado reabierto
      setLocalTicket(prev => ({
        ...prev,
        estado: 'PENDIENTE',
        fechaCierre: null,
      }));

      setShowReopenConfirm(false);
      setReopenMotivo('');
      setSelectedEquipos([]);

      // Notificar al padre si hay callback
      if (onMessageSent) {
        onMessageSent();
      }

      // Cerrar el modal después de reabrir
      setTimeout(() => {
        onClose();
      }, 1000);
    } catch (error: any) {
      console.error('Error al reabrir ticket:', error);
      setReopenError(describirErrorAccionTicket(error));
      setShowReopenConfirm(false);
    } finally {
      setReopening(false);
    }
  };

  // Función para manejar la selección/deselección de equipos
  const toggleEquipoSelection = (itemId: number) => {
    setSelectedEquipos(prev => {
      if (prev.includes(itemId)) {
        // Deseleccionar: remover del array y del objeto de fallas
        setEquipoFallas(prevFallas => {
          const newFallas = {...prevFallas};
          delete newFallas[itemId];
          return newFallas;
        });
        return prev.filter(id => id !== itemId);
      } else {
        // Seleccionar: agregar al array con descripción vacía (debe llenarla obligatoriamente)
        const item = localTicket.itemsEquipo?.find(i => i.id === itemId);
        if (item) {
          setEquipoFallas(prevFallas => ({
            ...prevFallas,
            [itemId]: {
              descripcion: '', // Campo vacío - debe llenarse obligatoriamente
              tipoFallaId: undefined,
            }
          }));
        }
        return [...prev, itemId];
      }
    });
  };

  // Función para seleccionar/deseleccionar todos los equipos
  const toggleSelectAll = () => {
    if (selectedEquipos.length === localTicket.itemsEquipo?.length) {
      setSelectedEquipos([]);
      setEquipoFallas({});
    } else {
      const allIds = localTicket.itemsEquipo?.map(item => item.id) || [];
      setSelectedEquipos(allIds);

      // Inicializar fallas para todos los equipos con descripción vacía (obligatorio llenar)
      const fallas: Record<number, { descripcion: string; tipoFallaId?: number }> = {};
      localTicket.itemsEquipo?.forEach(item => {
        fallas[item.id] = {
          descripcion: '', // Campo vacío - debe llenarse obligatoriamente
          tipoFallaId: undefined,
        };
      });
      setEquipoFallas(fallas);
    }
  };

  // Scroll inicial síncrono (antes del paint) para evitar flicker
  const lastTicketIdRef = useRef<number | null>(null);

  useLayoutEffect(() => {
    // Si es un ticket nuevo o es la primera vez, hacer scroll al final inmediatamente
    if (lastTicketIdRef.current !== localTicket.id && allComments.length > 0) {
      if (chatContainerRef.current) {
        chatContainerRef.current.scrollTop = chatContainerRef.current.scrollHeight;
      }
      lastTicketIdRef.current = localTicket.id;
    }
  }, [localTicket.id, allComments]);

  // Auto-scroll suave para mensajes nuevos (después de la primera carga)
  const previousCommentsLengthRef = useRef(allComments.length);
  useEffect(() => {
    if (!chatContainerRef.current) return;

    const container = chatContainerRef.current;
    const newMessagesArrived = allComments.length > previousCommentsLengthRef.current;

    // Solo hacer auto-scroll si hay mensajes nuevos Y el usuario está cerca del final
    if (newMessagesArrived) {
      const isNearBottom = container.scrollHeight - container.scrollTop - container.clientHeight < 100;
      if (isNearBottom) {
        container.scrollTop = container.scrollHeight;
      }
    }

    previousCommentsLengthRef.current = allComments.length;
  }, [allComments]);

  // Notificar cuando se abre el chat para limpiar notificaciones
  useEffect(() => {
    if (chatOpen) {
      if (onChatOpened) {
        onChatOpened();
      }

    }

    // Resetear la bandera cuando se cierra el chat
    if (!chatOpen) {
      hasMarkedAsReadRef.current = false;
    }
  }, [chatOpen, onChatOpened]);

  // Fetch inicial cuando se abre desde notificación
  useEffect(() => {
    if (openChat && !hasInitialFetchRef.current) {
      hasInitialFetchRef.current = true;
      console.log('🔔 [Chat] Abriendo desde notificación, haciendo fetch inicial...');

      (async () => {
        try {
          const tickets: any = await invoke('ticket.detail', { id: localTicket.id });
            if (tickets && tickets.length > 0) {
              console.log('✅ [Chat] Fetch inicial completado, comentarios:', tickets[0].comentarios?.length);
              setLocalTicket(prevTicket => ({
                ...tickets[0],
                comentarios: tickets[0].comentarios ? [...tickets[0].comentarios].sort((a, b) =>
                  new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
                ) : []
              }));

              // Limpiar mensajes optimistas pendientes
              setPendingComments([]);
            }
        } catch (error) {
          console.error('❌ [Chat] Error en fetch inicial:', error);
        }
      })();
    }
  }, [openChat, localTicket.id]);

  // Realtime: Escuchar eventos de comentarios nuevos y mensajes leídos
  useEffect(() => {
    const realtimeClient = getRealtimeClient();

    const unsubscribe = realtimeClient.subscribe("query-keys", async (data: any) => {
      if (Array.isArray(data?.queryKeys)) {
        const relevant = data.gapDetected || data.queryKeys.some((key: string) =>
          key.endsWith(`:tickets:detail:${localTicket.id}`));
        if (!relevant) return;
        const tickets = await invoke<any>('ticket.detail', { id: localTicket.id });
        const fresh = Array.isArray(tickets) ? tickets[0] : tickets;
        if (!fresh) return;
        setLocalTicket({ ...fresh, comentarios: fresh.comentarios ? [...fresh.comentarios].sort((a: any, b: any) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()) : [] });
        setPendingComments([]);
        return;
      }
      if (!data || !data.type) return;

      // Evento de mensajes marcados como leídos
      if (data.type === 'messages-read' && data.ticketId === localTicket.id) {
        console.log('✅ [Chat Realtime] Mensajes marcados como leídos:', data);

        // Actualizar el estado de los mensajes en el ticket local
        setLocalTicket(prevTicket => ({
          ...prevTicket,
          comentarios: prevTicket.comentarios?.map(comentario => {
            // Si el comentario es del tipo DOCENTE y fue marcado como leído por DOCENTE, ignorar
            // Si el comentario es del tipo SOPORTE_TECNICO y fue marcado como leído por SOPORTE_TECNICO, ignorar
            const esPropio = (
              (comentario.autorTipo === 'DOCENTE' || comentario.autorTipo === 'PROFESOR') && data.readBy === 'DOCENTE'
            ) || (
              comentario.autorTipo === 'SOPORTE_TECNICO' && data.readBy === 'SOPORTE_TECNICO'
            );

            if (esPropio) {
              return comentario; // No cambiar mis propios mensajes
            }

            // Marcar como leído los mensajes del otro usuario
            return {
              ...comentario,
              status: 'read' as const,
            };
          }) || []
        }));
      }
    });

    return () => {
      unsubscribe();
    };
  }, [localTicket.id]);

  const handleEnviarMensaje = async (e: React.FormEvent) => {
    e.preventDefault();

    const mensaje = mensajeNuevo.trim();
    if (!mensaje) return;

    // Limpiar input inmediatamente para UX fluida
    setMensajeNuevo('');
    setErrorMensaje(null);

    // Crear mensaje optimista con ID temporal
    const tempId = `temp-${Date.now()}`;
    const optimisticComment = {
      id: tempId,
      mensaje: mensaje,
      createdAt: new Date().toISOString(),
      autorNombre: 'Tú',
      autorTipo: 'DOCENTE',
      status: 'sending' as const, // Agregar estado para indicador visual
    };

    // Agregar mensaje optimista a pendingComments (separado del estado del servidor)
    setPendingComments(prev => [...prev, optimisticComment]);

    // Enviar al servidor sin bloquear UI
    (async () => {
      try {
        const comentarioReal = (await invoke('ticket.comment', { id: localTicket.id, body: { mensaje } })) as NonNullable<Ticket['comentarios']>[number] | null;

        // El servidor ya devolvió el comentario real: se reemplaza al optimista
        // (si no, quedaban los dos hasta el siguiente refresco).
        if (comentarioReal && comentarioReal.id !== undefined) {
          setLocalTicket(prev => (prev.comentarios || []).some(c => c.id === comentarioReal.id)
            ? prev
            : { ...prev, comentarios: [...(prev.comentarios || []), comentarioReal] });
          setPendingComments(prev => prev.filter(c => c.id !== tempId));
        } else {
          setPendingComments(prev => prev.map(c =>
            c.id === tempId ? { ...c, status: 'sent' as const } : c
          ));
        }

        console.log('✅ Mensaje enviado correctamente');

        // Notificar al padre para que actualice el ticket (sin esperar)
        if (onMessageSent) {
          onMessageSent();
        }
      } catch (error: any) {
        console.error('Error al enviar mensaje:', error);
        setErrorMensaje(describirErrorAccionTicket(error));

        // Remover mensaje optimista si falla
        setPendingComments(prev => prev.filter(c => c.id !== tempId));
      }
    })();
  };

  return (
    <>
      <style>{`
        .ticket-dialog {
          --ticket-left: calc(50% - 21rem);
          --chat-left: calc(var(--ticket-left) - 20rem);
        }
        .ticket-dialog[data-chat-open="true"] {
          --ticket-left: max(23.5rem, calc(50% - 21rem));
        }
        .ticket-dialog-detail {
          position: fixed;
          left: var(--ticket-left);
          width: 42rem;
          margin: 0;
          transition: left 300ms ease-out;
        }
        .ticket-dialog-chat {
          left: var(--chat-left);
          transition: left 300ms ease-out;
        }
        .ticket-dialog-chat-tab {
          left: calc(var(--ticket-left) - 2.5rem);
          transition: left 300ms ease-out;
        }
        .ticket-dialog[data-chat-open="true"] .ticket-dialog-chat-tab {
          left: calc(var(--chat-left) - 2.5rem);
        }
        .ticket-dialog-views { display: none; }
        @media (max-width: 1063px) {
          .ticket-dialog-views {
            display: flex;
            position: fixed;
            top: 5vh;
            left: max(1rem, calc(50% - 21rem));
            width: min(42rem, calc(100% - 2rem));
            height: 2.5rem;
            gap: .25rem;
            padding: .25rem;
            border-radius: .75rem;
            background: white;
            z-index: 55;
          }
          .ticket-dialog-views button {
            flex: 1;
            border-radius: .5rem;
            font-size: .875rem;
            font-weight: 600;
            color: #475569;
          }
          .ticket-dialog-views button[aria-pressed="true"] {
            background: #dc2626;
            color: white;
          }
          .ticket-dialog-chat-tab { display: none; }
          .ticket-dialog-detail, .ticket-dialog-chat {
            left: max(1rem, calc(50% - 21rem));
            top: calc(5vh + 3rem);
            width: min(42rem, calc(100% - 2rem));
            max-height: calc(90vh - 3rem);
            transform: none;
            transition: none;
          }
          .ticket-dialog-chat-panel {
            width: 100%;
            height: calc(90vh - 3rem);
          }
          .ticket-dialog[data-chat-open="true"] .ticket-dialog-detail,
          .ticket-dialog[data-chat-open="false"] .ticket-dialog-chat {
            display: none;
          }
        }
        @media (prefers-reduced-motion: reduce) {
          .ticket-dialog-detail, .ticket-dialog-chat, .ticket-dialog-chat-tab {
            transition: none;
          }
        }
      `}</style>

      {/* Modal de Reapertura - Overlay separado */}
      {showReopenConfirm && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 backdrop-blur-sm">
          <div className="relative mx-4 w-full max-w-2xl max-h-[90vh] flex flex-col rounded-xl bg-white shadow-2xl overflow-hidden">
            {/* Header */}
            <div className="flex items-center justify-between p-4 sm:p-6 bg-gradient-to-r from-green-600 to-green-500 rounded-t-xl">
              <div>
                <h2 className="text-lg sm:text-xl font-bold text-white">Reabrir Ticket</h2>
                <p className="text-sm text-green-100">
                  {localTicket.titulo} - #{localTicket.id}
                </p>
              </div>
              <button
                onClick={() => {
                  setShowReopenConfirm(false);
                  setReopenMotivo('');
                  setSelectedEquipos([]);
                  setEquipoFallas({});
                  setExpandedEquipo(null);
                }}
                className="text-white/80 hover:text-white transition"
              >
                <X className="h-6 w-6" />
              </button>
            </div>

            {/* Formulario de Reapertura */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-6">
              <div className="flex flex-col gap-3 w-full">
                <div className="flex items-center gap-2 rounded-xl border border-green-300 bg-green-50 px-3 py-2">
                  <AlertTriangle className="h-4 w-4 text-green-600" />
                  <span className="text-sm font-medium text-green-700">Selecciona los equipos a reabrir</span>
                </div>

                {/* Selección de equipos */}
                <div className="rounded-xl border-2 border-green-200 bg-white p-2 max-h-96 overflow-y-auto">
                  {/* Checkbox para seleccionar todos */}
                  <label className="flex items-center gap-2 pb-2 mb-2 border-b border-gray-200 cursor-pointer hover:bg-gray-50 px-2 py-1 rounded">
                    <input
                      type="checkbox"
                      checked={selectedEquipos.length === localTicket.itemsEquipo?.length && localTicket.itemsEquipo?.length > 0}
                      onChange={toggleSelectAll}
                      className="w-4 h-4 text-green-600 rounded focus:ring-green-500"
                    />
                    <span className="text-sm font-semibold text-gray-700">
                      Seleccionar todos ({localTicket.itemsEquipo?.length || 0})
                    </span>
                  </label>

                  {/* Cards de equipos expandibles */}
                  <div className="space-y-2">
                    {(localTicket.itemsEquipo || []).map((item, idx) => {
                      const isSelected = selectedEquipos.includes(item.id);
                      const isExpanded = expandedEquipo === item.id;
                      const hasDescription = equipoFallas[item.id]?.descripcion?.trim();

                      return (
                        <div
                          key={item.id}
                          className={`relative rounded-xl border-2 transition-all ${
                            isSelected
                              ? 'border-green-400 bg-gradient-to-br from-green-50 to-green-100/50 shadow-md'
                              : 'border-gray-200 bg-white hover:border-gray-300'
                          }`}
                        >
                          {/* Badge de número */}
                          <div className="absolute -top-2 -left-2 flex h-6 w-6 items-center justify-center rounded-full bg-gradient-to-br from-green-500 to-green-600 text-xs font-bold text-white shadow-lg border-2 border-white z-10">
                            {idx + 1}
                          </div>

                          {/* Warning badge si falta descripción */}
                          {isSelected && !hasDescription && (
                            <div className="absolute -top-2 -right-2 flex h-6 w-6 items-center justify-center rounded-full bg-gradient-to-br from-orange-500 to-orange-600 text-white shadow-lg border-2 border-white z-10">
                              <AlertTriangle className="h-3.5 w-3.5" />
                            </div>
                          )}

                          {/* Header del card */}
                          <div className="flex items-center gap-3 p-3">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => {
                                toggleEquipoSelection(item.id);
                                if (!isSelected) {
                                  setExpandedEquipo(item.id);
                                }
                              }}
                              className="w-4 h-4 text-green-600 rounded focus:ring-green-500 cursor-pointer"
                            />

                            <div className={`flex h-9 w-9 items-center justify-center rounded-lg transition-colors ${
                              isSelected
                                ? 'bg-gradient-to-br from-green-600 to-green-700 text-white'
                                : 'bg-gradient-to-br from-gray-100 to-gray-200 text-gray-600'
                            }`}>
                              <Cpu className="h-5 w-5" />
                            </div>

                            <button
                              onClick={() => {
                                if (isSelected) {
                                  setExpandedEquipo(isExpanded ? null : item.id);
                                }
                              }}
                              disabled={!isSelected}
                              className="flex-1 flex items-center justify-between gap-2 text-left group"
                            >
                              <div>
                                <p className="text-sm font-bold text-gray-900">
                                  {item.equipo?.tipo?.nombre || "Equipo"}
                                </p>
                                {item.equipo?.identificador && (
                                  <p className="text-xs text-gray-500 font-mono">
                                    ID: {item.equipo.identificador}
                                  </p>
                                )}
                              </div>

                              {isSelected && (
                                <svg
                                  className={`h-5 w-5 text-green-600 transition-transform ${isExpanded ? 'rotate-180' : ''}`}
                                  fill="none"
                                  viewBox="0 0 24 24"
                                  stroke="currentColor"
                                  strokeWidth={2.5}
                                >
                                  <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                                </svg>
                              )}
                            </button>
                          </div>

                          {/* Contenido expandible */}
                          {isSelected && isExpanded && (
                            <div className="px-3 pb-3 space-y-2 border-t border-green-200/60">
                              {/* Info del equipo */}
                              <div className="mt-2 p-2 bg-white/70 rounded-lg space-y-1.5">
                                {item.equipo?.marca && (
                                  <div className="flex items-center gap-2 text-xs">
                                    <span className="font-semibold text-gray-600">Marca:</span>
                                    <span className="text-gray-700">{item.equipo.marca.nombre} {item.equipo.modelo?.nombre || ''}</span>
                                  </div>
                                )}
                                {item.tipoFalla && (
                                  <div className="flex items-center gap-2 text-xs">
                                    <span className="font-semibold text-gray-600">Tipo:</span>
                                    <span className="inline-flex items-center gap-1 rounded-md bg-blue-50 px-2 py-0.5 text-xs font-medium text-blue-700 border border-blue-200">
                                      {item.tipoFalla.nombre}
                                    </span>
                                  </div>
                                )}
                              </div>

                              {/* Falla original */}
                              <div>
                                <p className="text-[10px] font-bold text-gray-600 uppercase tracking-wide mb-1">
                                  Falla original:
                                </p>
                                <div className="bg-white border border-gray-200 rounded-lg px-3 py-2 text-xs text-gray-700">
                                  {(item as any).descripcionFallaOriginal || item.descripcionFalla || "Sin descripción"}
                                </div>
                              </div>

                              {/* Nueva falla */}
                              <div>
                                <p className="text-[10px] font-bold text-green-700 uppercase tracking-wide mb-1 flex items-center gap-1">
                                  Nueva falla:
                                  <span className="text-red-500">*</span>
                                </p>
                                <textarea
                                  value={equipoFallas[item.id]?.descripcion || ''}
                                  onChange={(e) => {
                                    setEquipoFallas(prev => ({
                                      ...prev,
                                      [item.id]: {
                                        ...prev[item.id],
                                        descripcion: e.target.value
                                      }
                                    }));
                                  }}
                                  placeholder="Describe la nueva falla reportada..."
                                  rows={3}
                                  className="w-full text-sm border-2 border-green-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-green-500 focus:border-green-500 resize-none"
                                />
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Contador de equipos seleccionados */}
                <div className="text-center text-sm text-gray-600">
                  {selectedEquipos.length} de {localTicket.itemsEquipo?.length || 0} equipos seleccionados
                </div>

                {/* Motivo de reapertura */}
                <input
                  type="text"
                  value={reopenMotivo}
                  onChange={(e) => setReopenMotivo(e.target.value)}
                  placeholder="Motivo de reapertura (ej: El problema persiste)"
                  className="w-full rounded-xl border border-gray-300 bg-white px-4 py-2 text-sm focus:border-green-500 focus:outline-none focus:ring-2 focus:ring-green-500/20"
                />

                {/* Mensaje de validación */}
                {(selectedEquipos.length === 0 ||
                  !reopenMotivo.trim() ||
                  selectedEquipos.some(itemId => !equipoFallas[itemId]?.descripcion?.trim())) && (
                  <div className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-700">
                    <p className="font-semibold mb-1">⚠️ Completa todos los campos obligatorios:</p>
                    <ul className="list-disc list-inside space-y-0.5">
                      {selectedEquipos.length === 0 && <li>Selecciona al menos un equipo</li>}
                      {!reopenMotivo.trim() && <li>Ingresa el motivo de reapertura</li>}
                      {selectedEquipos.some(itemId => !equipoFallas[itemId]?.descripcion?.trim()) && (
                        <li>Describe la nueva falla de cada equipo seleccionado</li>
                      )}
                    </ul>
                  </div>
                )}

                {/* Mensaje de error */}
                {reopenError && (
                  <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 flex items-center gap-2">
                    <AlertCircle className="h-5 w-5 text-red-600 flex-shrink-0" />
                    <p className="text-sm font-medium text-red-700">{reopenError}</p>
                  </div>
                )}

                {/* Botones de acción */}
                <div className="flex items-center gap-2">
                  <button
                    onClick={handleReopenTicket}
                    disabled={
                      reopening ||
                      selectedEquipos.length === 0 ||
                      !reopenMotivo.trim() ||
                      selectedEquipos.some(itemId => !equipoFallas[itemId]?.descripcion?.trim())
                    }
                    className="inline-flex items-center gap-2 rounded-xl bg-green-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-green-500 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {reopening ? 'Reabriendo...' : `Reabrir ${selectedEquipos.length} equipo${selectedEquipos.length !== 1 ? 's' : ''}`}
                  </button>
                  <button
                    onClick={() => {
                      setShowReopenConfirm(false);
                      setReopenMotivo('');
                      setSelectedEquipos([]);
                      setEquipoFallas({});
                      setExpandedEquipo(null);
                    }}
                    disabled={reopening}
                    className="inline-flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-4 py-2 text-sm font-semibold text-gray-700 transition hover:bg-gray-50"
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="ticket-dialog fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm" data-chat-open={chatOpen}>
        <div className="ticket-dialog-views" role="group" aria-label="Vista del ticket">
          <button type="button" aria-pressed={!chatOpen} onClick={() => setChatOpen(false)}>Ticket</button>
          <button type="button" aria-pressed={chatOpen} onClick={() => setChatOpen(true)}>Chat con Soporte</button>
        </div>
        {/* Botón Tab para abrir/cerrar - Separado del contenedor del chat pero se mueve con él */}
        <button
          onClick={() => setChatOpen(!chatOpen)}
          className="ticket-dialog-chat-tab fixed top-1/2 -translate-y-1/2 bg-red-600 hover:bg-red-700 text-white px-2.5 py-5 rounded-l-xl shadow-xl flex flex-col items-center gap-1.5 transition-all duration-400 ease-out"
          style={{
            zIndex: 60
          }}
          title={chatOpen ? "Cerrar Chat" : "Abrir Chat con Soporte"}
        >
          <MessageSquare className="h-5 w-5" />
          <svg
            className={`h-4 w-4 transition-transform duration-300 ${chatOpen ? 'rotate-180' : ''}`}
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2.5}
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
          </svg>
          {allComments && allComments.length > 0 && (
            <span
              className="absolute -top-1 -right-1 h-5 w-5 rounded-full bg-red-500 text-white text-[10px] flex items-center justify-center font-bold shadow-lg border-2 border-white"
              style={{ zIndex: 70 }}
            >
              {allComments.length}
            </span>
          )}
        </button>

        {/* Contenedor del Chat - Se mueve independientemente pero sincronizado */}
        <div
          className="ticket-dialog-chat fixed top-1/2 -translate-y-1/2"
          aria-hidden={!chatOpen}
          style={{
            visibility: chatOpen ? 'visible' : 'hidden',
            zIndex: 40
          }}
        >
          {/* Panel Lateral de Chat */}
          <div
            className={`ticket-dialog-chat-panel h-[55vh] w-80 bg-white shadow-2xl flex flex-col rounded-xl overflow-hidden transition-opacity duration-400 ${
              chatOpen ? 'opacity-100' : 'opacity-0 pointer-events-none'
            }`}
          >

        {/* Header del Chat */}
        <div className="bg-gradient-to-r from-red-600 to-red-500 px-4 py-3 flex items-center justify-between shrink-0 rounded-t-xl">
          <div className="flex items-center gap-3">
            <MessageSquare className="h-5 w-5 text-white" />
            <div>
              <p className="text-sm font-semibold text-white">
                Chat con Soporte
              </p>
              <p className="text-xs text-red-100">
                {allComments && allComments.length > 0
                  ? `${allComments.length} mensaje${allComments.length === 1 ? '' : 's'}`
                  : 'Sin mensajes aún'}
              </p>
            </div>
          </div>
          <button
            onClick={() => setChatOpen(false)}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-white/80 transition hover:bg-white/20"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Área de mensajes */}
        <div
          ref={chatContainerRef}
          className="flex-1 overflow-y-auto p-4 space-y-3 bg-gray-50"
        >
          {allComments && allComments.length > 0 ? (
            allComments.map((comentario) => {
              const esProfesor = comentario.autorTipo === 'PROFESOR' || comentario.autorTipo === 'DOCENTE';

              return (
                <div
                  key={comentario.id}
                  className={`flex ${esProfesor ? 'justify-end' : 'justify-start'}`}
                >
                  <div className={`max-w-[75%] ${esProfesor ? 'items-end' : 'items-start'} flex flex-col gap-1`}>
                    {/* Nombre del autor */}
                    <span className="text-xs font-semibold text-gray-600">
                      {comentario.autorNombre || 'Usuario'}
                    </span>

                    {/* Burbuja del mensaje */}
                    <div
                      className={`rounded-2xl px-4 py-2.5 ${
                        esProfesor
                          ? 'bg-gradient-to-br from-red-500 to-red-600 text-white rounded-br-sm'
                          : 'bg-gray-100 text-gray-800 border border-gray-200 rounded-bl-sm'
                      }`}
                    >
                      <p className="text-sm leading-relaxed break-words">
                        {comentario.mensaje}
                      </p>
                    </div>

                    {/* Timestamp con indicadores de estado */}
                    <div className="flex items-center gap-1 text-xs text-gray-500">
                      <span>{formatRelativeTime(comentario.createdAt)}</span>
                      {esProfesor && (
                        <>
                          {comentario.status === 'sending' ? (
                            <Clock className="h-3 w-3 text-gray-400" />
                          ) : comentario.status === 'read' ? (
                            <CheckCheck className="h-3.5 w-3.5 text-blue-500" />
                          ) : (
                            <CheckCheck className="h-3.5 w-3.5 text-gray-400" />
                          )}
                        </>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          ) : (
            <div className="h-full flex items-center justify-center">
              <div className="text-center text-gray-400">
                <MessageSquare className="h-12 w-12 mx-auto mb-2 opacity-50" />
                <p className="text-sm font-medium">Sin mensajes aún</p>
                <p className="text-xs mt-1">Inicia la conversación</p>
              </div>
            </div>
          )}
        </div>

        {/* Input para enviar mensaje - Fijo al final */}
        <div className="border-t border-gray-200 bg-white p-3 shrink-0">
          {errorMensaje && (
            <div className="mb-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 flex items-center gap-2">
              <AlertCircle className="h-4 w-4 text-red-600 flex-shrink-0" />
              <p className="text-xs font-medium text-red-700">{errorMensaje}</p>
            </div>
          )}

          {!isClosed ? (
            <form onSubmit={handleEnviarMensaje} className="flex flex-col gap-2">
              <input
                type="text"
                value={mensajeNuevo}
                onChange={(e) => setMensajeNuevo(e.target.value)}
                placeholder="Escribe tu mensaje..."
                className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm focus:border-red-500 focus:outline-none focus:ring-2 focus:ring-red-500/20"
              />
              <button
                type="submit"
                disabled={!mensajeNuevo.trim()}
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-red-500 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Send className="h-4 w-4" />
                Enviar
              </button>
            </form>
          ) : (
            <div className="text-center py-3">
              <p className="text-sm text-gray-500 italic">
                Este ticket está cerrado. No se pueden enviar más mensajes.
              </p>
            </div>
          )}
        </div>
          </div>
        </div>

      <div className="ticket-dialog-detail max-h-[90vh] flex flex-col rounded-xl bg-white shadow-2xl z-50 overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between p-4 sm:p-6 bg-gradient-to-r from-red-600 to-red-500 rounded-t-xl">
          <div>
            <h2 className="text-lg sm:text-xl font-bold text-white">{localTicket.titulo}</h2>
            <p className="text-sm text-red-100">
              #{localTicket.id} · {meta.label}
            </p>
          </div>
          <button
            onClick={onClose}
            className="text-white/80 hover:text-white transition"
          >
            <X className="h-6 w-6" />
          </button>
        </div>

        {/* Main Content */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          <div className="space-y-6">
            {/* Información del Ticket */}
            <div>
              <h3 className="text-sm font-semibold text-gray-700 mb-3">Información del Ticket</h3>
              <div className="bg-gray-50 rounded-lg p-4 space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-gray-600">Tipo:</span>
                  <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${tipoMeta.badge}`}>
                    {tipoMeta.label}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-600">Estado:</span>
                  <span className={`font-semibold ${meta.badge.includes('green') ? 'text-green-700' : meta.badge.includes('yellow') ? 'text-yellow-700' : meta.badge.includes('blue') ? 'text-blue-700' : meta.badge.includes('slate') ? 'text-slate-600' : 'text-red-700'}`}>
                    {meta.label}
                  </span>
                </div>
                {localTicket.createdAt && (
                  <div className="flex justify-between">
                    <span className="text-gray-600">Fecha de creación:</span>
                    <span className="font-semibold text-gray-900">
                      {new Date(localTicket.createdAt).toLocaleDateString('es-ES', {
                        day: '2-digit',
                        month: '2-digit',
                        year: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit'
                      })}
                    </span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-gray-600">Equipos:</span>
                  <span className="font-semibold text-gray-900">{localTicket.itemsEquipo?.length ?? 0}</span>
                </div>
                {localTicket.asignadoANombre && (
                  <div className="flex justify-between">
                    <span className="text-gray-600">Asignado a:</span>
                    <span className="font-semibold text-gray-900">{localTicket.asignadoANombre}</span>
                  </div>
                )}
                {localTicket.reaperturas !== undefined && localTicket.reaperturas > 0 && (
                  <div className="flex justify-between">
                    <span className="text-gray-600">Reaperturas:</span>
                    <span className="font-semibold text-orange-600">{localTicket.reaperturas}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-gray-600">Actualizado:</span>
                  <span className="font-semibold text-gray-900">{formatRelativeTime(lastUpdate)}</span>
                </div>
              </div>
            </div>

            {/* Descripción General */}
            {localTicket.descripcion?.trim() && (
              <div>
                <h3 className="text-sm font-semibold text-gray-700 mb-2">Notas Generales</h3>
                <p className="text-sm text-gray-600 bg-gray-50 rounded-lg p-4">
                  {localTicket.descripcion}
                </p>
              </div>
            )}

            {/* Equipos */}
            <section className="mb-5 rounded-2xl border border-gray-200 bg-white p-4">
              <h3 className="mb-3 text-sm font-semibold text-gray-800">Ubicación y equipos afectados</h3>
              {ticketLaboratory?.nombre && <p className="mb-2 text-xs text-gray-500">{ticketLaboratory.nombre}</p>}
              {ticketLaboratory ? <MiniPlano laboratorio={{ ...ticketLaboratory, equipos: ticketLaboratory.equipos || [] }} modo="ver" equiposResaltados={(localTicket.itemsEquipo || []).map(item => item.equipo?.id ?? item.equipoId)} marcaEstatica tamano="medio" /> : <p className="rounded-xl border border-dashed border-gray-200 bg-gray-50 px-3 py-4 text-sm text-gray-500">Plano no disponible para este laboratorio.</p>}
              {(localTicket.itemsEquipo || []).length > 0 && <ul className="mt-3 flex flex-wrap gap-2" aria-label="Equipos afectados">{localTicket.itemsEquipo!.map(item => <li key={item.id} className="rounded-full border border-gray-200 bg-white px-2.5 py-1 text-xs text-gray-600">{item.equipo?.codigoQR || item.equipo?.identificador || item.equipo?.tipo?.nombre || `Equipo ${item.equipoId}`}</li>)}</ul>}
            </section>
            <div>
              <h3 className="text-sm font-semibold text-gray-700 mb-3">
                {esSolicitud ? 'Equipos de la Solicitud' : 'Equipos Reportados'}
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {(localTicket.itemsEquipo || []).map((item, idx) => {
                  const itemMeta = esSolicitud ? getResultadoMeta(item.resultado) : getTicketStatusMeta(item.estado || 'PENDIENTE', localTicket.tipo);
                  return (
                    <div
                      key={item.id}
                      className="relative bg-gradient-to-br from-white to-gray-50 border border-gray-200 rounded-xl p-4 hover:shadow-md transition-all hover:border-gray-300 group"
                    >
                      {/* Badge de número */}
                      <div className="absolute -top-2 -left-2 flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-br from-red-500 to-red-600 text-xs font-bold text-white shadow-lg border-2 border-white">
                        {idx + 1}
                      </div>

                      {/* Badge de estado */}
                      <div className="absolute -top-2 -right-2">
                        <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold shadow-md ${itemMeta.badge}`}>
                          <span className={`h-1.5 w-1.5 rounded-full ${itemMeta.dot}`} />
                          {itemMeta.label}
                        </span>
                      </div>

                      {/* Contenido del card */}
                      <div className="mt-3">
                        {/* Icono y nombre del equipo */}
                        <div className="flex items-start gap-3 mb-3">
                          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-gradient-to-br from-red-100 to-red-50 text-red-600 group-hover:from-red-200 group-hover:to-red-100 transition-colors">
                            <Cpu className="h-5 w-5" />
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-bold text-gray-900 truncate">
                              {item.equipo?.tipo?.nombre || "Equipo"}
                            </p>
                            {item.equipo?.identificador && (
                              <p className="text-xs text-gray-500 font-mono mt-0.5">
                                ID: {item.equipo.identificador}
                              </p>
                            )}
                          </div>
                        </div>

                        {/* Información adicional */}
                        <div className="space-y-2">
                          {item.equipo?.marca && (
                            <div className="flex items-center gap-2 text-xs text-gray-600">
                              <span className="font-medium">Marca:</span>
                              <span>{item.equipo.marca.nombre} {item.equipo.modelo?.nombre || ''}</span>
                            </div>
                          )}
                          {item.tipoFalla && (
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-medium text-gray-600">Tipo:</span>
                              <span className="inline-flex items-center gap-1 rounded-md bg-blue-50 px-2 py-0.5 text-xs font-medium text-blue-700 border border-blue-200">
                                {item.tipoFalla.nombre}
                              </span>
                            </div>
                          )}
                        </div>

                        {/* Descripción / detalle del equipo */}
                        <div className="mt-3 pt-3 border-t border-gray-200 space-y-2">
                          <div>
                            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">
                              {esSolicitud ? "Lo pedido:" : "Descripción:"}
                            </p>
                            <p className="text-sm text-gray-700 leading-relaxed">
                              {item.descripcionFalla || "Sin descripción de la falla"}
                            </p>
                          </div>
                          {esSolicitud && (
                            <div>
                              <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">
                                Detalle de soporte:
                              </p>
                              <p className="text-sm text-gray-700 leading-relaxed">
                                {item.detalle || "Soporte aún no deja un detalle"}
                              </p>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {/* Footer con botones de acción */}
        <div className="border-t border-gray-200 bg-white p-4 sm:p-6">
          {/* Mensajes de error */}
          {cancelError && (
            <div className="mb-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 flex items-center gap-2">
              <AlertCircle className="h-5 w-5 text-red-600 flex-shrink-0" />
              <p className="text-sm font-medium text-red-700">{cancelError}</p>
            </div>
          )}
          {reopenError && (
            <div className="mb-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 flex items-center gap-2">
              <AlertCircle className="h-5 w-5 text-red-600 flex-shrink-0" />
              <p className="text-sm font-medium text-red-700">{reopenError}</p>
            </div>
          )}

          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              {/* Botón Editar - RF017 - Solo disponible cuando el ticket está PENDIENTE (no ha sido tomado por soporte).
                  No se ofrece en una SOLICITUD: el formulario de edición asume la forma de una falla
                  (tipo de falla por equipo), que una solicitud no tiene. */}
              {onEdit && !esSolicitud && actionAccess.allowed && (
                <button
                  onClick={() => onEdit(localTicket.id)}
                  className="inline-flex items-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-4 py-2 text-sm font-semibold text-blue-700 transition hover:bg-blue-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                >
                  <Edit3 className="h-4 w-4" />
                  Editar Ticket
                </button>
              )}
              {onEdit && !esSolicitud && !actionAccess.allowed && (
                <p className="max-w-sm text-sm text-gray-600">{actionAccess.reason}</p>
              )}

              {/* Botón Cancelar - RF016 */}
              {isPending && onCancel && cancelAccess.allowed && (
                <>
                  {!showCancelConfirm ? (
                    <button
                      onClick={() => setShowCancelConfirm(true)}
                      className="inline-flex items-center gap-2 rounded-xl border border-orange-200 bg-orange-50 px-4 py-2 text-sm font-semibold text-orange-700 transition hover:bg-orange-100 focus:outline-none focus:ring-2 focus:ring-orange-500/40"
                    >
                      <XCircle className="h-4 w-4" />
                      Cancelar Ticket
                    </button>
                  ) : (
                    <div className="flex items-center gap-2">
                      <div className="flex items-center gap-2 rounded-xl border border-red-300 bg-red-50 px-3 py-2">
                        <AlertTriangle className="h-4 w-4 text-red-600" />
                        <span className="text-sm font-medium text-red-700">¿Confirmar cancelación?</span>
                      </div>
                      <button
                        onClick={handleCancelTicket}
                        disabled={cancelling}
                        className="inline-flex items-center gap-2 rounded-xl bg-red-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-red-500 disabled:opacity-50"
                      >
                        {cancelling ? 'Cancelando...' : 'Sí, cancelar'}
                      </button>
                      <button
                        onClick={() => setShowCancelConfirm(false)}
                        disabled={cancelling}
                        className="inline-flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-4 py-2 text-sm font-semibold text-gray-700 transition hover:bg-gray-50"
                      >
                        No
                      </button>
                    </div>
                  )}
                </>
              )}
              {isPending && onCancel && !cancelAccess.allowed && esSolicitud && (
                <p className="max-w-sm text-sm text-gray-600">{cancelAccess.reason}</p>
              )}

              {/* Botón Reabrir - RF029. No se ofrece en una SOLICITUD cerrada: el
                  servidor ya responde 403 a la credencial que la pidió (reabrir
                  es cosa de soporte asignado o admin, ver SOLICITUD_REOPEN). */}
              {isCerrado && !esSolicitud && (
                <button
                  onClick={() => {
                    setShowReopenConfirm(true);
                    // Auto-seleccionar todos los equipos por defecto e inicializar sus fallas
                    const allIds = localTicket.itemsEquipo?.map(item => item.id) || [];
                    setSelectedEquipos(allIds);

                    const fallas: Record<number, { descripcion: string; tipoFallaId?: number }> = {};
                    localTicket.itemsEquipo?.forEach(item => {
                      fallas[item.id] = {
                        descripcion: '', // Campo vacío - debe llenarse obligatoriamente
                        tipoFallaId: undefined,
                      };
                    });
                    setEquipoFallas(fallas);
                  }}
                  className="inline-flex items-center gap-2 rounded-xl border border-green-200 bg-green-50 px-4 py-2 text-sm font-semibold text-green-700 transition hover:bg-green-100 focus:outline-none focus:ring-2 focus:ring-green-500/40"
                >
                  <RotateCcw className="h-4 w-4" />
                  Reabrir Ticket
                </button>
              )}

              {/* NOTA: El formulario de reapertura ahora está en un modal separado (líneas 472-685) que se muestra cuando showReopenConfirm es true */}
            </div>

            <button
              onClick={onClose}
              className="inline-flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-4 py-2 text-sm font-semibold text-gray-700 transition hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-gray-500/40"
            >
              Cerrar
            </button>
          </div>
        </div>
      </div>
    </div>
  </>
  );
}

export default TicketDetailModal;
