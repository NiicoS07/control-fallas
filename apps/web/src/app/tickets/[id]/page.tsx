"use client";
import { apiFetch } from "@/lib/api/client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  Calendar,
  User,
  AlertCircle,
  CheckCircle,
  Clock,
  MapPin,
  Monitor,
  AlertTriangle,
  Loader2,
  RotateCcw,
  FileText,
  Eye
} from "lucide-react";
import { TipoIcon } from "@/components/ui/TipoIcon";
import { useRealtimeTicketDetail } from "@/hooks/useRealtimeTicket";
import ChatTicket from "./ChatTicket";
import { PrioridadBadge, TipoReporteBadge } from "@/components/ui/ClasificacionTicket";
import CambiarPrioridad from "./CambiarPrioridad";
import { formatearFechaHoraOGuion } from "@/lib/fechas";
import { tipoRefetchParaEvento, type TipoRefetchTicket } from "@/lib/tickets/realtime-refetch";

interface Equipo {
  id: number;
  codigoQR?: string;
  estadoOperativo: "ACTIVO" | "INACTIVO" | "DADO_BAJA";
  estadoTecnico: "OK" | "FALLA_REPORTADA" | "EN_REPARACION" | "REPARADO";
  tipo: { nombre: string; icono: string };
  marca?: { nombre: string };
  modelo?: { nombre: string };
  rol?: "ESTUDIANTE" | "DOCENTE";
}

interface ItemEquipo {
  id: number;
  equipoId: number;
  equipo?: Equipo;
  descripcionFalla: string;
  descripcionFallaOriginal?: string;
  notasTecnico?: string;
  tipoFalla?: { nombre: string };
  estado: string;
}

interface Comentario {
  id: number;
  mensaje: string;
  autorId: string;
  autorNombre: string;
  autorTipo: string;
  esSistema: boolean;
  createdAt: string;
}

interface Reapertura {
  id: number;
  reabiertoPor?: string;
  reabiertoPorNombre?: string;
  reabiertoPorTipo?: string;
  motivo: string;
  equiposReabiertos: number[];
  descripcionesFallas?: Record<string, string>;
  notasTecnicasAnteriores?: Record<string, string>;
  fechaReapertura: string;
  createdAt: string;
}

interface Ticket {
  id: number;
  titulo: string | null;
  descripcion: string | null;
  estado: string;
  tipo?: string | null;
  prioridad?: string | null;
  ubicacion: string;
  laboratorioId: number | null;
  aulaId: number | null;
  tipoEquipo: string;
  tipoFalla: string;
  cantidadEquipos: number;
  createdAt: string;
  updatedAt: string;
  fechaCierre?: string | null;
  reportadoPor: string;
  itemsEquipo?: ItemEquipo[];
  comentarios?: Comentario[];
  reaperturas?: Reapertura[];
}

export default function DetalleTicketPage() {
  const params = useParams();
  const router = useRouter();
  const ticketId = params.id;

  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Un refetch silencioso que falla no puede romper la vista, pero tampoco
  // puede quedar muda: estos dos avisos la hacen diagnosticable.
  const [refrescoFallido, setRefrescoFallido] = useState(false);
  const [accesoPerdido, setAccesoPerdido] = useState(false);

  // Un solo refetch en vuelo a la vez: los eventos pueden llegar en ráfaga
  // (un comentario y un cambio de estado seguidos) y dos respuestas fuera de
  // orden dejarían la ficha con datos viejos. Si llega algo mientras hay uno
  // en curso, se anota el tipo pendiente (el `completo` siempre gana sobre
  // `comentarios`) y se ejecuta recién al terminar el actual.
  const refetchEnVueloRef = useRef(false);
  const refetchPendienteRef = useRef<TipoRefetchTicket | null>(null);

  /**
   * `silencioso` es la recarga que dispara un evento de tiempo real: no toca
   * `loading`, así que el chat no se desmonta y no se pierde ni el texto a
   * medio escribir ni la posición del scroll.
   */
  const cargarTicket = useCallback(async (silencioso = false) => {
    if (!ticketId) return;
    try {
      if (!silencioso) {
        setLoading(true);
        // Solo la carga explícita limpia el error: si lo limpiara el refetch
        // silencioso, la pantalla de error quedaría con un texto que no
        // corresponde.
        setError(null);
      }
      const response = await apiFetch(`/api/tickets/${ticketId}`);

      if (!response.ok) {
        // 401/403 en un refetch no es un problema de red: el ticket se cerró,
        // se liberó o cambió la sesión, y ya no se puede leer.
        if (response.status === 401 || response.status === 403) {
          setAccesoPerdido(true);
          setRefrescoFallido(false);
          if (silencioso) return;
          throw new Error('Ya no tienes acceso a este ticket');
        }
        throw new Error('No se pudo cargar el ticket');
      }

      const data = await response.json();
      setTicket(data);
      setAccesoPerdido(false);
      setRefrescoFallido(false);
    } catch (err: any) {
      console.error('Error al cargar ticket:', err);
      if (silencioso) {
        setRefrescoFallido(true);
      } else {
        setError(err.message || 'Error al cargar el ticket');
      }
    } finally {
      if (!silencioso) setLoading(false);
    }
  }, [ticketId]);

  /**
   * Refetch liviano de RF024 (deuda del hallazgo 7): cuando el único cambio
   * de un evento es `commented`, alcanza con pedir de nuevo los comentarios
   * en vez del detalle completo (ítems, equipo, reaperturas). Siempre
   * silencioso: nunca lo dispara la carga inicial.
   */
  const cargarComentarios = useCallback(async () => {
    if (!ticketId) return;
    try {
      const response = await apiFetch(`/api/tickets/${ticketId}/comentarios`);
      if (!response.ok) {
        if (response.status === 401 || response.status === 403) {
          setAccesoPerdido(true);
          setRefrescoFallido(false);
          return;
        }
        throw new Error('No se pudieron actualizar los comentarios');
      }
      const comentarios = await response.json();
      setTicket((prev) => (prev ? { ...prev, comentarios } : prev));
      setAccesoPerdido(false);
      setRefrescoFallido(false);
    } catch (err) {
      console.error('Error al refrescar los comentarios:', err);
      setRefrescoFallido(true);
    }
  }, [ticketId]);

  const ejecutarRefetch = useCallback(
    async (tipo: TipoRefetchTicket, opts: { silencioso?: boolean } = {}) => {
      if (refetchEnVueloRef.current) {
        // El completo siempre gana: si ya hay uno pendiente y llega un
        // "comentarios", o viceversa, el más completo es el que se respeta.
        refetchPendienteRef.current =
          refetchPendienteRef.current === 'completo' || tipo === 'completo' ? 'completo' : 'comentarios';
        return;
      }
      refetchEnVueloRef.current = true;
      try {
        if (tipo === 'completo') await cargarTicket(opts.silencioso ?? true);
        else await cargarComentarios();
      } finally {
        refetchEnVueloRef.current = false;
        const pendiente = refetchPendienteRef.current;
        if (pendiente) {
          refetchPendienteRef.current = null;
          void ejecutarRefetch(pendiente);
        }
      }
    },
    [cargarTicket, cargarComentarios],
  );

  useEffect(() => {
    void ejecutarRefetch('completo', { silencioso: false });
  }, [ejecutarRefetch]);

  // RF024: comentarios y cambios de estado del ticket, en vivo.
  const ticketIdNumerico = Number(Array.isArray(ticketId) ? ticketId[0] : ticketId);
  const esIdValido = Number.isInteger(ticketIdNumerico) && ticketIdNumerico > 0;

  const alLlegarEvento = useCallback(
    (data: any) => {
      const tipo = tipoRefetchParaEvento(data);
      console.log(`🔔 Detalle de ticket: evento recibido (${tipo}), recargando...`, data);
      void ejecutarRefetch(tipo);
    },
    [ejecutarRefetch],
  );

  useRealtimeTicketDetail(esIdValido ? ticketIdNumerico : null, alLlegarEvento);

  const getEstadoBadge = (estado: string) => {
    switch (estado) {
      case 'PENDIENTE':
        return 'bg-gray-100 text-gray-800 dark:bg-zinc-700 dark:text-gray-200';
      case 'EN_REVISION':
        return 'bg-blue-100 text-blue-800 dark:bg-blue-500/20 dark:text-blue-200';
      case 'REPARADO':
        return 'bg-green-100 text-green-800 dark:bg-green-500/20 dark:text-green-200';
      case 'CERRADO':
        return 'bg-green-100 text-green-800 dark:bg-green-500/20 dark:text-green-200';
      case 'CANCELADO':
        return 'bg-red-100 text-red-800 dark:bg-red-500/20 dark:text-red-200';
      default:
        return 'bg-gray-100 text-gray-800 dark:bg-zinc-700 dark:text-gray-200';
    }
  };

  const getEstadoIcon = (estado: string) => {
    switch (estado) {
      case 'PENDIENTE':
        return <Clock className="w-5 h-5 text-gray-600 dark:text-gray-400" />;
      case 'EN_REVISION':
        return <AlertCircle className="w-5 h-5 text-blue-600 dark:text-blue-400" />;
      case 'REPARADO':
        return <CheckCircle className="w-5 h-5 text-green-600 dark:text-green-400" />;
      case 'CERRADO':
        return <CheckCircle className="w-5 h-5 text-green-600 dark:text-green-400" />;
      case 'CANCELADO':
        return <AlertTriangle className="w-5 h-5 text-red-600 dark:text-red-400" />;
      default:
        return <AlertTriangle className="w-5 h-5 text-gray-600 dark:text-gray-400" />;
    }
  };

  const getEstadoOperativoBadge = (estado: string) => {
    switch (estado) {
      case 'ACTIVO':
        return 'bg-green-100 text-green-800 dark:bg-green-500/20 dark:text-green-200';
      case 'INACTIVO':
        return 'bg-gray-100 text-gray-800 dark:bg-zinc-700 dark:text-gray-200';
      case 'DADO_BAJA':
        return 'bg-red-100 text-red-800 dark:bg-red-500/20 dark:text-red-200';
      default:
        return 'bg-gray-100 text-gray-800 dark:bg-zinc-700 dark:text-gray-200';
    }
  };

  const getEstadoTecnicoBadge = (estado: string) => {
    switch (estado) {
      case 'OK':
        return 'bg-green-100 text-green-700 dark:bg-green-500/20 dark:text-green-200';
      case 'FALLA_REPORTADA':
        return 'bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-200';
      case 'EN_REPARACION':
        return 'bg-yellow-100 text-yellow-700 dark:bg-yellow-500/20 dark:text-yellow-200';
      case 'REPARADO':
        return 'bg-teal-100 text-teal-700 dark:bg-teal-500/20 dark:text-teal-200';
      default:
        return 'bg-gray-100 text-gray-700 dark:bg-zinc-700 dark:text-gray-200';
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <Loader2 className="w-8 h-8 animate-spin text-[var(--brand-primary)] " />
      </div>
    );
  }

  if (error || !ticket) {
    return (
      <div className="max-w-4xl mx-auto">
        <div className="bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-900/40 rounded-lg p-6 text-center">
          <AlertCircle className="w-12 h-12 text-red-600 dark:text-red-300 mx-auto mb-4" />
          <h2 className="text-xl font-semibold text-red-800 dark:text-red-200 mb-2">
            Error al cargar el ticket
          </h2>
          <p className="text-red-700 dark:text-red-300 mb-4">
            {error || 'No se encontró el ticket'}
          </p>
          <button
            onClick={() => router.back()}
            className="inline-flex items-center gap-2 px-4 py-2 bg-[var(--theme-button-primary-bg)] hover:bg-[var(--theme-button-primary-hover-bg)] text-[var(--theme-button-primary-text)] rounded-lg transition"
          >
            <ArrowLeft className="w-4 h-4" />
            Volver
          </button>
        </div>
      </div>
    );
  }

  // Un ticket cerrado o cancelado ya no admite conversación: la API lo rechaza
  // con 409 `TICKET_CLOSED` y acá se oculta el cuadro de texto.
  const bloqueoChat = accesoPerdido
    ? 'Ya no tienes acceso a este ticket; recarga la página o vuelve al listado.'
    : ticket.estado === 'CERRADO'
      ? 'El ticket está cerrado; reábrelo para seguir conversando.'
      : ticket.estado === 'CANCELADO'
        ? 'El ticket está cancelado; no se puede seguir conversando.'
        : undefined;

  return (
    <div className="max-w-4xl mx-auto">
      {/* Header */}
      <div className="mb-6">
        <button
          onClick={() => router.back()}
          className="inline-flex items-center gap-2 text-gray-600 dark:text-gray-400 hover:text-[var(--brand-accent)] dark:hover:text-[var(--brand-accent)] transition mb-4"
        >
          <ArrowLeft className="w-4 h-4" />
          Volver
        </button>

        {accesoPerdido && (
          <div className="mb-4 flex items-center gap-2 rounded-lg border border-amber-200 dark:border-amber-900/40 bg-amber-50 dark:bg-amber-900/20 px-3 py-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-300 flex-shrink-0" />
            <p className="text-sm text-amber-800 dark:text-amber-200">
              Ya no tienes acceso a este ticket. Lo que ves es la última versión que se pudo cargar.
            </p>
          </div>
        )}

        {!accesoPerdido && refrescoFallido && (
          <div className="mb-4 flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400">
            <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" />
            <span>No se pudo actualizar; puede haber cambios más nuevos.</span>
            <button
              onClick={() => void ejecutarRefetch('completo')}
              className="font-medium underline hover:text-[var(--brand-accent)] transition"
            >
              Reintentar
            </button>
          </div>
        )}

        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-gray-900 dark:text-white mb-2">
              {ticket.titulo || `Ticket #${ticket.id}`}
            </h1>
            {/* Clasificación del reporte (RF039 / RF043) */}
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <TipoReporteBadge tipo={ticket.tipo} />
              <PrioridadBadge prioridad={ticket.prioridad} />
              <CambiarPrioridad
                ticketId={ticket.id}
                prioridad={ticket.prioridad}
                estado={ticket.estado}
                onPrioridadChange={(prioridad) => {
                  // Las dos cosas, a propósito: el `setTicket` pinta el badge
                  // nuevo al instante (la respuesta del PATCH ya trae la
                  // prioridad aplicada) y el refetch silencioso de RF024 trae
                  // después el estado autoritativo, con el aviso de sistema que
                  // el cambio deja en el historial. Es el mismo patrón que usa
                  // el chat en `onComentarioEnviado`. Completo porque el
                  // changeKind real (`updated`) no es `commented`.
                  setTicket((prev) => (prev ? { ...prev, prioridad } : prev));
                  void ejecutarRefetch('completo');
                }}
              />
            </div>
            <p className="text-gray-600 dark:text-gray-400">
              {ticket.tipoFalla} - {ticket.tipoEquipo}
            </p>
          </div>

          <div className="flex items-center gap-2">
            {getEstadoIcon(ticket.estado)}
            <span className={`px-3 py-1 rounded-full text-sm font-medium ${getEstadoBadge(ticket.estado)}`}>
              {ticket.estado}
            </span>
          </div>
        </div>
      </div>

      {/* Información principal */}
      <div className="bg-white dark:bg-zinc-800 border border-gray-200 dark:border-zinc-700 rounded-lg shadow-sm p-6 mb-6">
        <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
          Detalles del Ticket
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="flex items-start gap-3">
            <MapPin className="w-5 h-5 text-gray-400 mt-0.5" />
            <div>
              <p className="text-sm font-medium text-gray-500 dark:text-gray-400">Ubicación</p>
              {ticket.laboratorioId ? (
                <Link
                  href={`/laboratorios/${ticket.laboratorioId}`}
                  className="text-gray-900 dark:text-white hover:text-[var(--brand-accent)] dark:hover:text-[var(--brand-accent)] hover:underline transition"
                >
                  {ticket.ubicacion}
                </Link>
              ) : (
                <p className="text-gray-900 dark:text-white">{ticket.ubicacion}</p>
              )}
            </div>
          </div>

          <div className="flex items-start gap-3">
            <Monitor className="w-5 h-5 text-gray-400 mt-0.5" />
            <div>
              <p className="text-sm font-medium text-gray-500 dark:text-gray-400">Equipos afectados</p>
              <p className="text-gray-900 dark:text-white">{ticket.cantidadEquipos}</p>
            </div>
          </div>

          <div className="flex items-start gap-3">
            <User className="w-5 h-5 text-gray-400 mt-0.5" />
            <div>
              <p className="text-sm font-medium text-gray-500 dark:text-gray-400">Reportado por</p>
              <p className="text-gray-900 dark:text-white">{ticket.reportadoPor}</p>
            </div>
          </div>

          <div className="flex items-start gap-3">
            <Calendar className="w-5 h-5 text-gray-400 mt-0.5" />
            <div>
              <p className="text-sm font-medium text-gray-500 dark:text-gray-400">Fecha de creación</p>
              <p className="text-gray-900 dark:text-white">
                {formatearFechaHoraOGuion(ticket.createdAt)}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Descripción */}
      {ticket.descripcion && (
        <div className="bg-white dark:bg-zinc-800 border border-gray-200 dark:border-zinc-700 rounded-lg shadow-sm p-6 mb-6">
          <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
            Descripción
          </h2>
          <p className="text-gray-700 dark:text-gray-300 whitespace-pre-wrap">
            {ticket.descripcion}
          </p>
        </div>
      )}

      {/* Historial del Ticket */}
      {(() => {
        const eventos: Array<{
          tipo: string;
          fecha: string;
          descripcion: string;
          detalles?: string;
          equiposCount?: number;
          equiposIds?: number[];
          reapertura?: Reapertura;
          icono: React.ReactNode;
        }> = [];

        // Evento: Creación del ticket
        eventos.push({
          tipo: 'Creación',
          fecha: ticket.createdAt,
          descripcion: `Ticket creado por ${ticket.reportadoPor}`,
          equiposCount: ticket.cantidadEquipos,
          equiposIds: ticket.itemsEquipo?.map(i => i.id),
          icono: <FileText className="w-4 h-4" />
        });

        // Reaperturas del ticket (usando el modelo TicketReapertura)
        if (ticket.reaperturas && ticket.reaperturas.length > 0) {
          ticket.reaperturas.forEach((reapertura, index) => {
            eventos.push({
              tipo: `Reapertura ${index + 1}`,
              fecha: reapertura.fechaReapertura,
              descripcion: `Reabierto por ${reapertura.reabiertoPorNombre || 'Usuario desconocido'}`,
              detalles: reapertura.motivo,
              equiposCount: reapertura.equiposReabiertos.length,
              equiposIds: reapertura.equiposReabiertos,
              reapertura: reapertura,
              icono: <RotateCcw className="w-4 h-4" />
            });
          });
        }

        // Evento: Cierre del ticket
        if (ticket.fechaCierre) {
          eventos.push({
            tipo: 'Cierre',
            fecha: ticket.fechaCierre,
            descripcion: 'Ticket cerrado',
            icono: <CheckCircle className="w-4 h-4" />
          });
        }

        // Ordenar eventos por fecha
        eventos.sort((a, b) => new Date(a.fecha).getTime() - new Date(b.fecha).getTime());

        // Siempre mostrar el historial del ticket
        return (
          <div className="bg-white dark:bg-zinc-800 border border-gray-200 dark:border-zinc-700 rounded-lg shadow-sm p-6 mb-6">
            <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-4 flex items-center gap-2">
              <Clock className="w-5 h-5 text-gray-500" />
              Historial del Ticket
              {ticket.reaperturas && ticket.reaperturas.length > 0 && (
                <span className="ml-2 px-2 py-1 text-xs font-medium bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400 rounded-full">
                  {ticket.reaperturas.length} reapertura{ticket.reaperturas.length !== 1 ? 's' : ''}
                </span>
              )}
            </h2>
            <div className="relative space-y-4">
              {eventos.map((evento, index) => (
                <div key={index} className="relative flex gap-4">
                  {/* Línea vertical */}
                  {index < eventos.length - 1 && (
                    <div className="absolute left-4 top-8 bottom-0 w-0.5 bg-gray-200 dark:bg-zinc-700" />
                  )}

                  {/* Icono del evento */}
                  <div className={`relative flex-shrink-0 w-8 h-8 rounded-full flex items-center justify-center ${
                    evento.tipo === 'Creación' ? 'bg-blue-100 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400' :
                    evento.tipo.startsWith('Reapertura') ? 'bg-amber-100 dark:bg-amber-900/30 text-amber-600 dark:text-amber-400' :
                    'bg-green-100 dark:bg-green-900/30 text-green-600 dark:text-green-400'
                  }`}>
                    {evento.icono}
                  </div>

                  {/* Contenido del evento */}
                  <div className="flex-1 pb-4">
                    <div className={`rounded-lg p-4 border ${
                      evento.tipo.startsWith('Reapertura')
                        ? 'bg-amber-50 dark:bg-amber-900/10 border-amber-200 dark:border-amber-900/40'
                        : 'bg-gray-50 dark:bg-zinc-700/50 border-gray-200 dark:border-zinc-700'
                    }`}>
                      <div className="flex items-start justify-between gap-2 mb-2">
                        <h3 className="font-semibold text-gray-900 dark:text-white">
                          {evento.tipo}
                        </h3>
                        <span className="text-xs font-medium text-gray-600 dark:text-gray-400 whitespace-nowrap bg-white dark:bg-zinc-800 px-2 py-1 rounded border border-gray-200 dark:border-zinc-600">
                          {formatearFechaHoraOGuion(evento.fecha)}
                        </span>
                      </div>
                      <p className="text-sm text-gray-700 dark:text-gray-300 font-medium">
                        {evento.descripcion}
                      </p>
                      {evento.equiposCount !== undefined && (
                        <div className="mt-2 flex items-center gap-2">
                          <Monitor className="w-4 h-4 text-gray-500" />
                          <p className="text-xs text-gray-600 dark:text-gray-400 font-medium">
                            {evento.equiposCount} equipo{evento.equiposCount !== 1 ? 's' : ''} afectado{evento.equiposCount !== 1 ? 's' : ''}
                          </p>
                        </div>
                      )}
                      {evento.detalles && (
                        <div className="mt-3 pt-3 border-t border-gray-200 dark:border-zinc-600">
                          <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-1">
                            Motivo de reapertura:
                          </p>
                          <p className="text-sm text-gray-700 dark:text-gray-300">
                            {evento.detalles}
                          </p>
                        </div>
                      )}
                      {/* Equipos del evento */}
                      {evento.equiposIds && evento.equiposIds.length > 0 && ticket.itemsEquipo && (
                        <div className="mt-2 pt-2 border-t">
                          <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-2">
                            {evento.tipo.startsWith('Reapertura') ? 'Equipos reabiertos:' : 'Equipos afectados:'}
                          </p>
                          <div className="space-y-2">
                            {evento.equiposIds.map((itemId) => {
                              const item = ticket.itemsEquipo?.find(i => i.id === itemId);
                              if (!item) return null;
                              return (
                                <Link
                                  key={itemId}
                                  href={`/admin/equipos/detalle/${item.equipoId}`}
                                  className="w-full block border border-gray-200 dark:border-zinc-700 rounded-lg p-2.5 hover:bg-gray-100 dark:hover:bg-zinc-700 transition-colors"
                                >
                                  <div className="flex items-start justify-between gap-2 mb-2">
                                    <div className="flex items-center gap-2 flex-1">
                                      <div className="relative w-5 h-5 flex-shrink-0">
                                        <TipoIcon iconName={item.equipo?.tipo?.icono || "Monitor"} className="w-5 h-5 text-gray-600 dark:text-gray-400" />
                                        {item.equipo?.rol === "DOCENTE" && (
                                          <User className="absolute bottom-0 right-0 w-3 h-3 bg-blue-500 text-white rounded-full p-0.5" />
                                        )}
                                      </div>
                                      <div className="flex-1 min-w-0">
                                        <p className="font-semibold text-sm text-gray-900 dark:text-white truncate">
                                          {item.equipo?.tipo?.nombre || 'Equipo'}
                                        </p>
                                        {item.equipo?.codigoQR && (
                                          <p className="text-xs font-mono text-gray-500 dark:text-gray-400">
                                            {item.equipo.codigoQR}
                                          </p>
                                        )}
                                      </div>
                                    </div>
                                    <Eye className="w-4 h-4 text-gray-400 dark:text-gray-500 flex-shrink-0" />
                                  </div>

                                  {/* Estados del equipo */}
                                  {item.equipo && (
                                    <div className="mb-2">
                                      <p className="text-xs text-gray-600 dark:text-gray-400 mb-1.5 font-medium">
                                        Estado actual del equipo:
                                      </p>
                                      <div className="flex flex-wrap gap-1.5">
                                        <span className={`px-1.5 py-0.5 rounded text-xs font-medium ${
                                        item.equipo.estadoOperativo === 'ACTIVO' ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400' :
                                        item.equipo.estadoOperativo === 'INACTIVO' ? 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400' :
                                        item.equipo.estadoOperativo === 'DADO_BAJA' ? 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400' :
                                        'bg-gray-100 text-gray-700 dark:bg-zinc-700 dark:text-gray-300'
                                      }`}>
                                        Op: {item.equipo.estadoOperativo.replace(/_/g, ' ')}
                                      </span>
                                      <span className={`px-1.5 py-0.5 rounded text-xs font-medium ${
                                        item.equipo.estadoTecnico === 'OK' ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400' :
                                        item.equipo.estadoTecnico === 'FALLA_REPORTADA' ? 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400' :
                                        item.equipo.estadoTecnico === 'EN_REPARACION' ? 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400' :
                                        item.equipo.estadoTecnico === 'REPARADO' ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400' :
                                        'bg-gray-100 text-gray-700 dark:bg-zinc-700 dark:text-gray-300'
                                      }`}>
                                        Tec: {item.equipo.estadoTecnico.replace(/_/g, ' ')}
                                      </span>
                                      </div>
                                    </div>
                                  )}

                                  {/* Tipo de falla */}
                                  {item.tipoFalla && (
                                    <div className="mb-2">
                                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-gray-100 dark:bg-zinc-700 rounded text-xs font-medium text-gray-700 dark:text-gray-300">
                                        <AlertTriangle className="w-3 h-3" />
                                        {item.tipoFalla.nombre}
                                      </span>
                                    </div>
                                  )}

                                  {/* Descripción de la falla */}
                                  {(() => {
                                    let descripcion = '';
                                    let esHistoricoIncompleto = false;

                                    if (evento.tipo.startsWith('Reapertura') && evento.reapertura) {
                                      // Para reaperturas, usar la descripción guardada en el historial
                                      if (evento.reapertura.descripcionesFallas?.[item.id.toString()]) {
                                        descripcion = evento.reapertura.descripcionesFallas[item.id.toString()];
                                      } else {
                                        // Reapertura antigua sin campo descripcionesFallas
                                        descripcion = '(Descripción no guardada en historial - reapertura anterior al sistema de historial)';
                                        esHistoricoIncompleto = true;
                                      }
                                    } else {
                                      // Para creación, usar la descripción original
                                      descripcion = item.descripcionFallaOriginal || item.descripcionFalla;
                                    }

                                    return descripcion ? (
                                      <div className={`bg-gray-50 dark:bg-zinc-900/50 rounded p-2 text-xs ${esHistoricoIncompleto ? 'text-gray-400 dark:text-gray-500 italic' : 'text-gray-700 dark:text-gray-300'}`}>
                                        {descripcion}
                                      </div>
                                    ) : null;
                                  })()}

                                  {/* Notas del técnico */}
                                  {(() => {
                                    let notasTecnico = '';

                                    if (evento.tipo.startsWith('Reapertura') && evento.reapertura) {
                                      // Para reaperturas, mostrar las notas de la reparación anterior
                                      notasTecnico = evento.reapertura.notasTecnicasAnteriores?.[item.id.toString()] || '';
                                    } else {
                                      // Para creación, mostrar las notas ORIGINALES (no las actuales)
                                      notasTecnico = (item as any).notasTecnicoOriginal || item.notasTecnico || '';
                                    }

                                    return notasTecnico ? (
                                      <div className="mt-2 bg-blue-50 dark:bg-blue-900/20 border-l-2 border-blue-400 dark:border-blue-500 rounded p-2">
                                        <p className="text-xs font-semibold text-blue-700 dark:text-blue-400 mb-1">
                                          Nota del técnico:
                                        </p>
                                        <p className="text-xs text-blue-900 dark:text-blue-200">
                                          {notasTecnico}
                                        </p>
                                      </div>
                                    ) : null;
                                  })()}
                                </Link>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        );
      })()}

      {/* Chat en vivo con el docente / soporte (RF024) */}
      {esIdValido && (
        <ChatTicket
          ticketId={ticketIdNumerico}
          comentarios={ticket.comentarios ?? []}
          onComentarioEnviado={(opts) => void ejecutarRefetch(opts.completo ? 'completo' : 'comentarios')}
          bloqueado={!!bloqueoChat}
          motivoBloqueo={bloqueoChat}
        />
      )}
    </div>
  );
}
