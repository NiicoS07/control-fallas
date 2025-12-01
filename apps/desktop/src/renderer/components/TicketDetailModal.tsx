import React, { useState, useRef, useEffect, useLayoutEffect } from 'react';
import { X, Clock, Cpu, Users, MessageSquare, Edit3, XCircle, AlertTriangle, AlertCircle, Send, Check, CheckCheck, RotateCcw } from 'lucide-react';
import { getApiUrl } from '../config/api';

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
  onMessageSent?: () => void; // Callback para actualizar el ticket después de enviar mensaje
  userToken?: string;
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
    badge: "border border-gray-300 bg-gray-200 text-gray-700",
    dot: "bg-gray-500",
  },
  CANCELADO: {
    label: "Cancelado",
    badge: "border border-gray-200 bg-gray-100 text-gray-600",
    dot: "bg-gray-400",
  },
};

function getTicketStatusMeta(status: string) {
  const normalized = status?.toUpperCase?.() ?? "";
  return (
    TICKET_STATUS_META[normalized] || {
      label: normalized || "Desconocido",
      badge: "border border-gray-200 bg-gray-100 text-gray-600",
      dot: "bg-gray-400",
    }
  );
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

function TicketDetailModal({ ticket, onClose, onCancel, onEdit, onMessageSent, userToken }: TicketDetailModalProps) {
  const API_URL = getApiUrl();
  const [cancelling, setCancelling] = useState(false);
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  // Estados para reabrir ticket (RF029)
  const [reopening, setReopening] = useState(false);
  const [showReopenConfirm, setShowReopenConfirm] = useState(false);
  const [reopenError, setReopenError] = useState<string | null>(null);
  const [reopenMotivo, setReopenMotivo] = useState('');
  const [selectedEquipos, setSelectedEquipos] = useState<number[]>([]); // IDs de TicketEquipoItem seleccionados
  const [equipoFallas, setEquipoFallas] = useState<Record<number, { descripcion: string; tipoFallaId?: number }>>({});

  // Estado local para el ticket que se actualiza con polling
  // Asegurar que los comentarios estén en orden ascendente (más viejos primero)
  const [localTicket, setLocalTicket] = useState<Ticket>(() => ({
    ...ticket,
    comentarios: ticket.comentarios ? [...ticket.comentarios].sort((a, b) =>
      new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    ) : []
  }));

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
    status: 'sending';
  }>>([]);

  const meta = getTicketStatusMeta(localTicket.estado);
  const lastUpdate =
    localTicket.fechaActualizacion ||
    localTicket.updatedAt ||
    localTicket.fechaReporte ||
    localTicket.createdAt;

  const isPending = localTicket.estado?.toUpperCase() === 'PENDIENTE';
  const isClosed = localTicket.estado?.toUpperCase() === 'CERRADO' || localTicket.estado?.toUpperCase() === 'CANCELADO';
  const isCerrado = localTicket.estado?.toUpperCase() === 'CERRADO'; // Solo CERRADO, no CANCELADO (para reabrir)

  // Combinar comentarios del servidor con mensajes optimistas pendientes
  const allComments = [...(localTicket.comentarios || []), ...pendingComments]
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
      setCancelError(error.message || 'Error al cancelar el ticket');
      setShowCancelConfirm(false);
    } finally {
      setCancelling(false);
    }
  };

  // RF029: Reabrir ticket cerrado
  const handleReopenTicket = async () => {
    if (!userToken) {
      setReopenError('No hay token de autenticación disponible');
      return;
    }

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

      const response = await fetch(`${API_URL}/api/tickets/${localTicket.id}/reabrir`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${userToken}`,
        },
        body: JSON.stringify({
          motivo: reopenMotivo.trim() || 'El problema persiste',
          equiposSeleccionados: selectedEquipos, // IDs de TicketEquipoItem seleccionados (mantener para compatibilidad)
          equiposData, // Nuevos datos con descripciones de falla
        }),
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || 'Error al reabrir ticket');
      }

      const result = await response.json();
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
      setReopenError(error.message || 'Error al reabrir el ticket');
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
        // Seleccionar: agregar al array e inicializar su falla
        const item = localTicket.itemsEquipo?.find(i => i.id === itemId);
        if (item) {
          setEquipoFallas(prevFallas => ({
            ...prevFallas,
            [itemId]: {
              descripcion: item.descripcionFalla || '',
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

      // Inicializar fallas para todos los equipos
      const fallas: Record<number, { descripcion: string; tipoFallaId?: number }> = {};
      localTicket.itemsEquipo?.forEach(item => {
        fallas[item.id] = {
          descripcion: item.descripcionFalla || '',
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

  // Polling para actualizar el ticket cada 3 segundos
  useEffect(() => {
    const interval = setInterval(async () => {
      try {
        const response = await fetch(`${API_URL}/api/tickets?ticketId=${localTicket.id}`, {
          headers: userToken ? { 'Authorization': `Bearer ${userToken}` } : {},
        });

        if (response.ok) {
          const tickets = await response.json();
          if (tickets && tickets.length > 0) {
            setLocalTicket(tickets[0]);
          }
        }
      } catch (error) {
        console.error('Error al actualizar ticket:', error);
        // Silenciar errores de polling para no interrumpir la UX
      }
    }, 3000); // Actualizar cada 3 segundos

    return () => clearInterval(interval);
  }, [localTicket.id, API_URL, userToken]);

  const handleEnviarMensaje = async (e: React.FormEvent) => {
    e.preventDefault();

    const mensaje = mensajeNuevo.trim();
    if (!mensaje || !userToken) return;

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
        const response = await fetch(`${API_URL}/api/tickets/${localTicket.id}/comentarios`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${userToken}`,
          },
          body: JSON.stringify({ mensaje }),
        });

        if (!response.ok) {
          const errorData = await response.json();
          throw new Error(errorData.error || 'Error al enviar mensaje');
        }

        const comentarioReal = await response.json();

        // Remover mensaje optimista - el polling traerá el mensaje real del servidor
        setPendingComments(prev => prev.filter(c => c.id !== tempId));

        console.log('✅ Mensaje enviado correctamente');

        // Notificar al padre para que actualice el ticket (sin esperar)
        if (onMessageSent) {
          onMessageSent();
        }
      } catch (error: any) {
        console.error('Error al enviar mensaje:', error);
        setErrorMensaje(error.message || 'Error al enviar el mensaje');

        // Remover mensaje optimista si falla
        setPendingComments(prev => prev.filter(c => c.id !== tempId));
      }
    })();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm">
      <div className="relative mx-4 w-full max-w-3xl max-h-[90vh] overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="sticky top-0 z-10 border-b border-gray-200 bg-gradient-to-r from-white via-white to-gray-50 px-6 py-4">
          <div className="flex items-start justify-between gap-4">
            <div className="flex-1">
              <div className="flex items-center gap-3">
                <h2 className="text-xl font-bold text-gray-900">{localTicket.titulo}</h2>
                <span className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-semibold ${meta.badge}`}>
                  <span className={`h-2 w-2 rounded-full ${meta.dot}`} />
                  {meta.label}
                </span>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-3 text-sm text-gray-500">
                <span className="inline-flex items-center gap-1.5">
                  <span className="font-mono text-xs font-semibold text-gray-600">#{localTicket.id}</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Clock className="h-4 w-4" />
                  {formatRelativeTime(lastUpdate)}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Cpu className="h-4 w-4 text-red-500" />
                  {localTicket.itemsEquipo?.length ?? 0} equipos
                </span>
                {localTicket.asignadoANombre && (
                  <span className="inline-flex items-center gap-1.5">
                    <Users className="h-4 w-4" />
                    {localTicket.asignadoANombre}
                  </span>
                )}
              </div>
            </div>
            <button
              onClick={onClose}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-gray-400 transition hover:bg-gray-100 hover:text-gray-600"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="overflow-y-auto max-h-[calc(90vh-200px)] px-6 py-4 space-y-4">
          {/* Descripción General */}
          {localTicket.descripcion?.trim() && (
            <div className="rounded-xl border border-blue-200 bg-blue-50 p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-blue-700 mb-2">
                Notas generales
              </p>
              <p className="text-sm leading-relaxed text-blue-900">
                {localTicket.descripcion}
              </p>
            </div>
          )}

          {/* Equipos */}
          <div>
            <h3 className="mb-3 text-sm font-bold text-gray-800">
              Equipos con Seguimiento Individual
            </h3>
            <div className="space-y-2">
              {(localTicket.itemsEquipo || []).map((item, idx) => {
                const itemMeta = getTicketStatusMeta(item.estado || 'PENDIENTE');
                return (
                  <div
                    key={item.id}
                    className="flex flex-col gap-2 rounded-xl border-2 border-gray-200 bg-white px-4 py-3 shadow-sm hover:border-red-300 transition-colors"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-3">
                        <div className="h-8 w-8 rounded-lg bg-gradient-to-br from-red-500 to-red-600 flex items-center justify-center text-white font-bold text-sm">
                          {idx + 1}
                        </div>
                        <div>
                          <p className="text-sm font-bold text-gray-800">
                            {item.equipo?.tipo?.nombre || "Equipo"}
                          </p>
                          {item.equipo?.marca && (
                            <p className="text-xs text-gray-500">
                              {item.equipo.marca.nombre} {item.equipo.modelo?.nombre || ''}
                            </p>
                          )}
                        </div>
                      </div>
                      <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${itemMeta.badge}`}>
                        <span className={`h-2 w-2 rounded-full ${itemMeta.dot}`} />
                        {itemMeta.label}
                      </span>
                    </div>
                    <div className="pl-11">
                      <p className="text-sm text-gray-700 leading-relaxed">
                        {item.descripcionFalla || "Sin descripción de la falla"}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Chat Bidireccional - RF012 */}
          <div className="rounded-xl border-2 border-blue-200 bg-gradient-to-br from-blue-50 to-white overflow-hidden">
            {/* Header del Chat */}
            <div className="bg-gradient-to-r from-blue-600 to-blue-500 px-4 py-3 flex items-center gap-3">
              <MessageSquare className="h-5 w-5 text-white" />
              <div className="flex-1">
                <p className="text-sm font-semibold text-white">
                  Chat con Soporte Técnico
                </p>
                <p className="text-xs text-blue-100">
                  {allComments && allComments.length > 0
                    ? `${allComments.length} mensaje${allComments.length === 1 ? '' : 's'}`
                    : 'Sin mensajes aún'}
                </p>
              </div>
            </div>

            {/* Área de mensajes */}
            <div
              ref={chatContainerRef}
              className="h-64 overflow-y-auto p-4 space-y-3 bg-white"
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
                        <span className={`text-xs font-semibold ${esProfesor ? 'text-blue-700' : 'text-gray-600'}`}>
                          {comentario.autorNombre || 'Usuario'}
                        </span>

                        {/* Burbuja del mensaje */}
                        <div
                          className={`rounded-2xl px-4 py-2.5 ${
                            esProfesor
                              ? 'bg-gradient-to-br from-blue-500 to-blue-600 text-white rounded-br-sm'
                              : 'bg-gray-100 text-gray-800 border border-gray-200 rounded-bl-sm'
                          }`}
                        >
                          <p className="text-sm leading-relaxed break-words">
                            {comentario.mensaje}
                          </p>
                        </div>

                        {/* Timestamp con indicadores de estado */}
                        <div className={`flex items-center gap-1 text-xs ${esProfesor ? 'text-blue-600' : 'text-gray-500'}`}>
                          <span>{formatRelativeTime(comentario.createdAt)}</span>
                          {esProfesor && (
                            <>
                              {comentario.status === 'sending' ? (
                                <Clock className="h-3 w-3 text-gray-400" />
                              ) : comentario.status === 'sent' ? (
                                <CheckCheck className="h-3.5 w-3.5 text-gray-400" />
                              ) : (
                                <CheckCheck className="h-3.5 w-3.5 text-blue-500" />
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
                    <p className="text-xs mt-1">Inicia la conversación con soporte técnico</p>
                  </div>
                </div>
              )}
            </div>

            {/* Input para enviar mensaje */}
            <div className="border-t-2 border-blue-100 bg-gray-50 p-3">
              {errorMensaje && (
                <div className="mb-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 flex items-center gap-2">
                  <AlertCircle className="h-4 w-4 text-red-600 flex-shrink-0" />
                  <p className="text-xs font-medium text-red-700">{errorMensaje}</p>
                </div>
              )}

              <form onSubmit={handleEnviarMensaje} className="flex gap-2">
                <input
                  type="text"
                  value={mensajeNuevo}
                  onChange={(e) => setMensajeNuevo(e.target.value)}
                  placeholder="Escribe tu mensaje..."
                  className="flex-1 rounded-xl border border-gray-300 bg-white px-4 py-2.5 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                />
                <button
                  type="submit"
                  disabled={!mensajeNuevo.trim()}
                  className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-500 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Send className="h-4 w-4" />
                  Enviar
                </button>
              </form>
            </div>
          </div>
        </div>

        {/* Footer con botones de acción */}
        <div className="sticky bottom-0 border-t border-gray-200 bg-white px-6 py-4">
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
              {/* Botón Editar - RF017 */}
              {!isClosed && onEdit && (
                <button
                  onClick={() => onEdit(localTicket.id)}
                  className="inline-flex items-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-4 py-2 text-sm font-semibold text-blue-700 transition hover:bg-blue-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                >
                  <Edit3 className="h-4 w-4" />
                  Editar Ticket
                </button>
              )}

              {/* Botón Cancelar - RF016 */}
              {isPending && onCancel && (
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

              {/* Botón Reabrir - RF029 */}
              {isCerrado && userToken && (
                <>
                  {!showReopenConfirm ? (
                    <button
                      onClick={() => {
                        setShowReopenConfirm(true);
                        // Auto-seleccionar todos los equipos por defecto e inicializar sus fallas
                        const allIds = localTicket.itemsEquipo?.map(item => item.id) || [];
                        setSelectedEquipos(allIds);

                        const fallas: Record<number, { descripcion: string; tipoFallaId?: number }> = {};
                        localTicket.itemsEquipo?.forEach(item => {
                          fallas[item.id] = {
                            descripcion: item.descripcionFalla || '',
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
                  ) : (
                    <div className="flex flex-col gap-3 w-full">
                      <div className="flex items-center gap-2 rounded-xl border border-green-300 bg-green-50 px-3 py-2">
                        <AlertTriangle className="h-4 w-4 text-green-600" />
                        <span className="text-sm font-medium text-green-700">Selecciona los equipos a reabrir</span>
                      </div>

                      {/* Selección de equipos */}
                      <div className="rounded-xl border-2 border-green-200 bg-white p-3 max-h-96 overflow-y-auto">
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

                        {/* Lista de equipos con checkboxes y campos editables */}
                        <div className="space-y-2">
                          {(localTicket.itemsEquipo || []).map((item, idx) => {
                            const isSelected = selectedEquipos.includes(item.id);
                            return (
                              <div
                                key={item.id}
                                className={`rounded-lg border-2 transition ${
                                  isSelected
                                    ? 'border-green-400 bg-green-50'
                                    : 'border-gray-200 bg-gray-50'
                                }`}
                              >
                                {/* Header con checkbox y nombre del equipo */}
                                <label className="flex items-start gap-2 cursor-pointer px-3 py-2">
                                  <input
                                    type="checkbox"
                                    checked={isSelected}
                                    onChange={() => toggleEquipoSelection(item.id)}
                                    className="w-4 h-4 text-green-600 rounded focus:ring-green-500 mt-0.5"
                                  />
                                  <div className="flex-1 min-w-0">
                                    <p className="text-sm font-semibold text-gray-800">
                                      {idx + 1}. {item.equipo?.tipo?.nombre || "Equipo"}
                                      {item.equipo?.marca && ` - ${item.equipo.marca.nombre}`}
                                    </p>
                                    {!isSelected && (
                                      <p className="text-xs text-gray-500 mt-0.5">
                                        Falla actual: {item.descripcionFalla || "Sin descripción"}
                                      </p>
                                    )}
                                  </div>
                                </label>

                                {/* Editor de falla (solo si está seleccionado) */}
                                {isSelected && (
                                  <div className="px-3 pb-3 space-y-2">
                                    <div className="text-xs font-semibold text-gray-600 uppercase tracking-wide">
                                      Falla actual:
                                    </div>
                                    <div className="bg-white border border-gray-200 rounded px-2 py-1.5 text-xs text-gray-600">
                                      {item.descripcionFalla || "Sin descripción"}
                                    </div>
                                    <div className="text-xs font-semibold text-green-700 uppercase tracking-wide mt-2">
                                      Nueva descripción de falla:
                                    </div>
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
                                      placeholder="Describe la nueva falla o modifica la existente..."
                                      rows={2}
                                      className="w-full text-xs border border-green-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-green-500 focus:border-transparent resize-none"
                                    />
                                    <p className="text-xs text-gray-500 italic">
                                      Puedes modificar la descripción o dejarla igual si persiste el mismo problema
                                    </p>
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

                      {/* Botones de acción */}
                      <div className="flex items-center gap-2">
                        <button
                          onClick={handleReopenTicket}
                          disabled={reopening || selectedEquipos.length === 0}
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
                          }}
                          disabled={reopening}
                          className="inline-flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-4 py-2 text-sm font-semibold text-gray-700 transition hover:bg-gray-50"
                        >
                          Cancelar
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}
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
  );
}

export default TicketDetailModal;
