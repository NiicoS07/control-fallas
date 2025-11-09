import React, { useState } from 'react';
import { X, Clock, Cpu, Users, MessageSquare, Edit3, XCircle, AlertTriangle, AlertCircle } from 'lucide-react';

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

interface TicketDetailModalProps {
  ticket: Ticket;
  onClose: () => void;
  onCancel?: (ticketId: number) => Promise<void>;
  onEdit?: (ticketId: number) => void;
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

function TicketDetailModal({ ticket, onClose, onCancel, onEdit }: TicketDetailModalProps) {
  const [cancelling, setCancelling] = useState(false);
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  const meta = getTicketStatusMeta(ticket.estado);
  const lastUpdate =
    ticket.fechaActualizacion ||
    ticket.updatedAt ||
    ticket.fechaReporte ||
    ticket.createdAt;

  const isPending = ticket.estado?.toUpperCase() === 'PENDIENTE';
  const isClosed = ticket.estado?.toUpperCase() === 'CERRADO' || ticket.estado?.toUpperCase() === 'CANCELADO';

  const handleCancelTicket = async () => {
    if (!onCancel) return;

    setCancelling(true);
    setCancelError(null);
    try {
      await onCancel(ticket.id);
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

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm">
      <div className="relative mx-4 w-full max-w-3xl max-h-[90vh] overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="sticky top-0 z-10 border-b border-gray-200 bg-gradient-to-r from-white via-white to-gray-50 px-6 py-4">
          <div className="flex items-start justify-between gap-4">
            <div className="flex-1">
              <div className="flex items-center gap-3">
                <h2 className="text-xl font-bold text-gray-900">{ticket.titulo}</h2>
                <span className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-semibold ${meta.badge}`}>
                  <span className={`h-2 w-2 rounded-full ${meta.dot}`} />
                  {meta.label}
                </span>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-3 text-sm text-gray-500">
                <span className="inline-flex items-center gap-1.5">
                  <span className="font-mono text-xs font-semibold text-gray-600">#{ticket.id}</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Clock className="h-4 w-4" />
                  {formatRelativeTime(lastUpdate)}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Cpu className="h-4 w-4 text-red-500" />
                  {ticket.itemsEquipo?.length ?? 0} equipos
                </span>
                {ticket.asignadoANombre && (
                  <span className="inline-flex items-center gap-1.5">
                    <Users className="h-4 w-4" />
                    {ticket.asignadoANombre}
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
          {ticket.descripcion?.trim() && (
            <div className="rounded-xl border border-blue-200 bg-blue-50 p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-blue-700 mb-2">
                Notas generales
              </p>
              <p className="text-sm leading-relaxed text-blue-900">
                {ticket.descripcion}
              </p>
            </div>
          )}

          {/* Equipos */}
          <div>
            <h3 className="mb-3 text-sm font-bold text-gray-800">
              Equipos con Seguimiento Individual
            </h3>
            <div className="space-y-2">
              {(ticket.itemsEquipo || []).map((item, idx) => {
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

          {/* Chat/Comentarios - Placeholder para RF012 */}
          <div className="rounded-xl border border-dashed border-gray-300 bg-gray-50 p-4">
            <div className="flex items-start gap-3 mb-3">
              <MessageSquare className="h-5 w-5 text-red-500" />
              <div>
                <p className="text-sm font-semibold text-gray-800">
                  Comunicación con Soporte
                </p>
                <p className="mt-1 text-xs text-gray-600">
                  Chat bidireccional en desarrollo
                </p>
              </div>
            </div>

            {/* Comentarios existentes */}
            {ticket.comentarios && ticket.comentarios.length > 0 && (
              <div className="space-y-2 mt-3">
                {ticket.comentarios.map((comentario) => (
                  <div key={comentario.id} className="rounded-lg bg-white border border-gray-200 p-3">
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs font-semibold text-gray-700">
                        {comentario.autorNombre || 'Usuario'}
                      </span>
                      <span className="text-xs text-gray-500">
                        {formatRelativeTime(comentario.createdAt)}
                      </span>
                    </div>
                    <p className="text-sm text-gray-700">{comentario.mensaje}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Footer con botones de acción */}
        <div className="sticky bottom-0 border-t border-gray-200 bg-white px-6 py-4">
          {/* Mensaje de error */}
          {cancelError && (
            <div className="mb-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 flex items-center gap-2">
              <AlertCircle className="h-5 w-5 text-red-600 flex-shrink-0" />
              <p className="text-sm font-medium text-red-700">{cancelError}</p>
            </div>
          )}

          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              {/* Botón Editar - RF017 */}
              {!isClosed && onEdit && (
                <button
                  onClick={() => onEdit(ticket.id)}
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
