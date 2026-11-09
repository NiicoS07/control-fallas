"use client";

import Link from "next/link";
import { useSession } from "next-auth/react";
import {
  Calendar,
  User,
  AlertCircle,
  CheckCircle,
  Clock,
  MapPin,
  Monitor,
  AlertTriangle,
  FileText,
  RotateCcw,
  Eye,
  ExternalLink,
} from "lucide-react";
import { TipoIcon } from "@/components/ui/TipoIcon";
import { PrioridadBadge, TipoReporteBadge, type PrioridadTicket } from "@/components/ui/ClasificacionTicket";
import { formatearFechaHoraOGuion } from "@/lib/fechas";
import {
  muestraAvisoExcepciones,
  puedeEjecutarSolicitud,
  TEXTO_CERRADO_CON_EXCEPCIONES,
} from "@/lib/tickets/solicitud-ejecucion";
import MantencionProgramadaDetalle from './MantencionProgramadaDetalle';
import CambiarPrioridad from "./CambiarPrioridad";
import ChatTicket from "./ChatTicket";
import SolicitudCerrar from "./SolicitudCerrar";
import SolicitudEquipos from "./SolicitudEquipos";
import SolicitudReabrir from "./SolicitudReabrir";
import type { Reapertura, TicketDetalle } from "./ticket-detalle-types";

/**
 * El cuerpo del detalle de un ticket: estado, información principal,
 * descripción, historial y chat. Lo comparten `/tickets/[id]` (la página) y
 * el modal del tablero (tablero-modal-ticket) para que las dos vistas no
 * puedan mostrar cosas distintas del mismo ticket — cada una le pone su
 * propio marco (la página con "Volver"; el modal con el enlace a la página
 * completa), pero el contenido es este mismo componente.
 */

function getEstadoBadge(estado: string) {
  switch (estado) {
    case "PENDIENTE":
      return "bg-gray-100 text-gray-800 dark:bg-zinc-700 dark:text-gray-200";
    case "EN_REVISION":
      return "bg-blue-100 text-blue-800 dark:bg-blue-500/20 dark:text-blue-200";
    case "REPARADO":
      return "bg-green-100 text-green-800 dark:bg-green-500/20 dark:text-green-200";
    case "CERRADO":
      return "bg-green-100 text-green-800 dark:bg-green-500/20 dark:text-green-200";
    case "CANCELADO":
      return "bg-red-100 text-red-800 dark:bg-red-500/20 dark:text-red-200";
    default:
      return "bg-gray-100 text-gray-800 dark:bg-zinc-700 dark:text-gray-200";
  }
}

function getEstadoIcon(estado: string) {
  switch (estado) {
    case "PENDIENTE":
      return <Clock className="w-5 h-5 text-gray-600 dark:text-gray-400" />;
    case "EN_REVISION":
      return <AlertCircle className="w-5 h-5 text-blue-600 dark:text-blue-400" />;
    case "REPARADO":
      return <CheckCircle className="w-5 h-5 text-green-600 dark:text-green-400" />;
    case "CERRADO":
      return <CheckCircle className="w-5 h-5 text-green-600 dark:text-green-400" />;
    case "CANCELADO":
      return <AlertTriangle className="w-5 h-5 text-red-600 dark:text-red-400" />;
    default:
      return <AlertTriangle className="w-5 h-5 text-gray-600 dark:text-gray-400" />;
  }
}

export default function TicketDetalleContenido({
  ticket,
  accesoPerdido,
  refrescoFallido,
  onReintentar,
  bloqueoChat,
  onPrioridadChange,
  onComentarioEnviado,
  onSolicitudCambiada,
}: {
  ticket: TicketDetalle;
  accesoPerdido: boolean;
  refrescoFallido: boolean;
  onReintentar: () => void;
  bloqueoChat: string | undefined;
  onPrioridadChange: (prioridad: PrioridadTicket) => void;
  onComentarioEnviado: (opts: { completo: boolean }) => void;
  /** Refresca el detalle tras marcar el resultado de un equipo, abrir una falla enlazada o cerrar la solicitud. */
  onSolicitudCambiada: () => void;
}) {
  const { data: session } = useSession();
  const usuario = session?.user as { id?: string; rol?: string } | undefined;
  const esSolicitud = ticket.tipo === "SOLICITUD";

  if (ticket.mantencionProgramada) return <MantencionProgramadaDetalle ticket={ticket} onCambiado={onSolicitudCambiada} bloqueado={accesoPerdido} />;

  return (
    <div>
      {esSolicitud && !ticket.mantencionesDerivadas?.length && usuario?.rol === 'ADMIN' && ticket.laboratorioId && !['CERRADO', 'CANCELADO'].includes(ticket.estado) && !!ticket.itemsEquipo?.length && ticket.itemsEquipo.every(i => i.resultado === 'PENDIENTE') && <Link href={`/mantenciones/programadas/nueva?solicitudOrigenId=${ticket.id}`} className="mb-4 inline-block rounded-xl bg-[var(--brand-primary)] px-4 py-2 text-sm text-white">Convertir en mantención</Link>}
      {!!ticket.mantencionesDerivadas?.length && <div className="mb-4 rounded-xl border p-4 text-sm">Convertida en {ticket.mantencionesDerivadas.map(m => <Link key={m.id} className="ml-2 underline" href={`/mantenciones/programadas/${m.id}`}>mantención #{m.id}</Link>)}</div>}
      {accesoPerdido && (
        <div className="mb-4 flex items-center gap-2 rounded-lg border border-amber-200 dark:border-amber-900/40 bg-amber-50 dark:bg-amber-900/20 px-3 py-2">
          <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-300 flex-shrink-0" />
          <p className="text-sm text-amber-800 dark:text-amber-200">
            Ya no tienes acceso a este ticket. Lo que ves es la última versión que se pudo cargar.
          </p>
        </div>
      )}

      {ticket.tipo === "FALLA" && ticket.solicitudItemOrigen && (
        <div className="mb-4 flex items-center gap-2 rounded-lg border border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-900/40 px-3 py-2">
          <ExternalLink className="w-4 h-4 text-gray-500 dark:text-gray-400 flex-shrink-0" />
          <p className="text-sm text-gray-700 dark:text-gray-300">
            Nació de la{" "}
            <Link
              href={`/tickets/${ticket.solicitudItemOrigen.ticketId}`}
              className="font-medium underline hover:text-[var(--brand-accent)] transition"
            >
              solicitud #{ticket.solicitudItemOrigen.ticketId}
            </Link>
            .
          </p>
        </div>
      )}

      {!accesoPerdido && refrescoFallido && (
        <div className="mb-4 flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400">
          <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" />
          <span>No se pudo actualizar; puede haber cambios más nuevos.</span>
          <button
            onClick={onReintentar}
            className="font-medium underline hover:text-[var(--brand-accent)] transition"
          >
            Reintentar
          </button>
        </div>
      )}

      <div className="flex items-start justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white mb-2">
            {ticket.titulo || `Ticket #${ticket.id}`}
          </h1>
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <TipoReporteBadge tipo={ticket.tipo} />
            <PrioridadBadge prioridad={ticket.prioridad} />
            <CambiarPrioridad
              ticketId={ticket.id}
              prioridad={ticket.prioridad}
              estado={ticket.estado}
              onPrioridadChange={onPrioridadChange}
            />
          </div>
          <p className="text-gray-600 dark:text-gray-400">
            {ticket.tipoFalla} - {ticket.tipoEquipo}
          </p>
        </div>

        <div className="flex flex-col items-end gap-1 shrink-0">
          <div className="flex items-center gap-2">
            {getEstadoIcon(ticket.estado)}
            <span className={`px-3 py-1 rounded-full text-sm font-medium ${getEstadoBadge(ticket.estado)}`}>
              {ticket.estado}
            </span>
          </div>
          {esSolicitud && muestraAvisoExcepciones(ticket) && (
            <span className="rounded-full border border-gray-200 dark:border-zinc-700 px-2 py-0.5 text-xs text-gray-500 dark:text-gray-400">
              {TEXTO_CERRADO_CON_EXCEPCIONES}
            </span>
          )}
        </div>
      </div>

      {/* Información principal */}
      <div className="bg-white dark:bg-zinc-800 border border-gray-200 dark:border-zinc-700 rounded-xl shadow-sm p-6 mb-6">
        <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">Detalles del Ticket</h2>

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
              <p className="text-gray-900 dark:text-white">{formatearFechaHoraOGuion(ticket.createdAt)}</p>
            </div>
          </div>
        </div>
      </div>

      {/* Descripción */}
      {ticket.descripcion && (
        <div className="bg-white dark:bg-zinc-800 border border-gray-200 dark:border-zinc-700 rounded-xl shadow-sm p-6 mb-6">
          <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">Descripción</h2>
          <p className="text-gray-700 dark:text-gray-300 whitespace-pre-wrap">{ticket.descripcion}</p>
        </div>
      )}

      {/* Equipos y cierre de una SOLICITUD: no hay flujo de reparación, cada
          equipo lleva su propio resultado (ver el ticket de la propuesta). */}
      {esSolicitud && (
        <>
          <SolicitudEquipos
            ticketId={ticket.id}
            items={ticket.itemsEquipo ?? []}
            alcanceEspacioCompleto={ticket.alcanceEspacioCompleto}
            ubicacion={ticket.ubicacion}
            puedeEjecutar={puedeEjecutarSolicitud(usuario, ticket)}
            onCambiado={onSolicitudCambiada}
          />
          <SolicitudCerrar ticket={ticket} onCambiado={onSolicitudCambiada} />
          <SolicitudReabrir ticket={ticket} onCambiado={onSolicitudCambiada} />
        </>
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

        eventos.push({
          tipo: "Creación",
          fecha: ticket.createdAt,
          descripcion: `Ticket creado por ${ticket.reportadoPor}`,
          equiposCount: ticket.cantidadEquipos,
          equiposIds: ticket.itemsEquipo?.map((i) => i.id),
          icono: <FileText className="w-4 h-4" />,
        });

        if (ticket.reaperturas && ticket.reaperturas.length > 0) {
          ticket.reaperturas.forEach((reapertura, index) => {
            eventos.push({
              tipo: `Reapertura ${index + 1}`,
              fecha: reapertura.fechaReapertura,
              descripcion: `Reabierto por ${reapertura.reabiertoPorNombre || "Usuario desconocido"}`,
              detalles: reapertura.motivo,
              equiposCount: reapertura.equiposReabiertos.length,
              equiposIds: reapertura.equiposReabiertos,
              reapertura,
              icono: <RotateCcw className="w-4 h-4" />,
            });
          });
        }

        if (ticket.fechaCierre) {
          eventos.push({
            tipo: "Cierre",
            fecha: ticket.fechaCierre,
            descripcion: "Ticket cerrado",
            icono: <CheckCircle className="w-4 h-4" />,
          });
        }

        eventos.sort((a, b) => new Date(a.fecha).getTime() - new Date(b.fecha).getTime());

        return (
          <div className="bg-white dark:bg-zinc-800 border border-gray-200 dark:border-zinc-700 rounded-xl shadow-sm p-6 mb-6">
            <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-4 flex items-center gap-2">
              <Clock className="w-5 h-5 text-gray-500" />
              Historial del Ticket
              {ticket.reaperturas && ticket.reaperturas.length > 0 && (
                <span className="ml-2 px-2 py-1 text-xs font-medium bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400 rounded-full">
                  {ticket.reaperturas.length} reapertura{ticket.reaperturas.length !== 1 ? "s" : ""}
                </span>
              )}
            </h2>
            <div className="relative space-y-4">
              {eventos.map((evento, index) => (
                <div key={index} className="relative flex gap-4">
                  {index < eventos.length - 1 && (
                    <div className="absolute left-4 top-8 bottom-0 w-0.5 bg-gray-200 dark:bg-zinc-700" />
                  )}

                  <div
                    className={`relative flex-shrink-0 w-8 h-8 rounded-full flex items-center justify-center ${
                      evento.tipo === "Creación"
                        ? "bg-blue-100 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400"
                        : evento.tipo.startsWith("Reapertura")
                          ? "bg-amber-100 dark:bg-amber-900/30 text-amber-600 dark:text-amber-400"
                          : "bg-green-100 dark:bg-green-900/30 text-green-600 dark:text-green-400"
                    }`}
                  >
                    {evento.icono}
                  </div>

                  <div className="flex-1 pb-4">
                    <div
                      className={`rounded-lg p-4 border ${
                        evento.tipo.startsWith("Reapertura")
                          ? "bg-amber-50 dark:bg-amber-900/10 border-amber-200 dark:border-amber-900/40"
                          : "bg-gray-50 dark:bg-zinc-700/50 border-gray-200 dark:border-zinc-700"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2 mb-2">
                        <h3 className="font-semibold text-gray-900 dark:text-white">{evento.tipo}</h3>
                        <span className="text-xs font-medium text-gray-600 dark:text-gray-400 whitespace-nowrap bg-white dark:bg-zinc-800 px-2 py-1 rounded border border-gray-200 dark:border-zinc-600">
                          {formatearFechaHoraOGuion(evento.fecha)}
                        </span>
                      </div>
                      <p className="text-sm text-gray-700 dark:text-gray-300 font-medium">{evento.descripcion}</p>
                      {evento.equiposCount !== undefined && (
                        <div className="mt-2 flex items-center gap-2">
                          <Monitor className="w-4 h-4 text-gray-500" />
                          <p className="text-xs text-gray-600 dark:text-gray-400 font-medium">
                            {evento.equiposCount} equipo{evento.equiposCount !== 1 ? "s" : ""} afectado
                            {evento.equiposCount !== 1 ? "s" : ""}
                          </p>
                        </div>
                      )}
                      {evento.detalles && (
                        <div className="mt-3 pt-3 border-t border-gray-200 dark:border-zinc-600">
                          <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-1">
                            Motivo de reapertura:
                          </p>
                          <p className="text-sm text-gray-700 dark:text-gray-300">{evento.detalles}</p>
                        </div>
                      )}
                      {evento.equiposIds && evento.equiposIds.length > 0 && ticket.itemsEquipo && (
                        <div className="mt-2 pt-2 border-t">
                          <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-2">
                            {evento.tipo.startsWith("Reapertura") ? "Equipos reabiertos:" : "Equipos afectados:"}
                          </p>
                          <div className="space-y-2">
                            {evento.equiposIds.map((itemId) => {
                              const item = ticket.itemsEquipo?.find((i) => i.id === itemId);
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
                                        <TipoIcon
                                          iconName={item.equipo?.tipo?.icono || "Monitor"}
                                          className="w-5 h-5 text-gray-600 dark:text-gray-400"
                                        />
                                        {item.equipo?.rol === "DOCENTE" && (
                                          <User className="absolute bottom-0 right-0 w-3 h-3 bg-blue-500 text-white rounded-full p-0.5" />
                                        )}
                                      </div>
                                      <div className="flex-1 min-w-0">
                                        <p className="font-semibold text-sm text-gray-900 dark:text-white truncate">
                                          {item.equipo?.tipo?.nombre || "Equipo"}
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

                                  {item.equipo && (
                                    <div className="mb-2">
                                      <p className="text-xs text-gray-600 dark:text-gray-400 mb-1.5 font-medium">
                                        Estado actual del equipo:
                                      </p>
                                      <div className="flex flex-wrap gap-1.5">
                                        <span
                                          className={`px-1.5 py-0.5 rounded text-xs font-medium ${
                                            item.equipo.estadoOperativo === "ACTIVO"
                                              ? "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400"
                                              : item.equipo.estadoOperativo === "INACTIVO"
                                                ? "bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400"
                                                : item.equipo.estadoOperativo === "DADO_BAJA"
                                                  ? "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400"
                                                  : "bg-gray-100 text-gray-700 dark:bg-zinc-700 dark:text-gray-300"
                                          }`}
                                        >
                                          Op: {item.equipo.estadoOperativo.replace(/_/g, " ")}
                                        </span>
                                        <span
                                          className={`px-1.5 py-0.5 rounded text-xs font-medium ${
                                            item.equipo.estadoTecnico === "OK"
                                              ? "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400"
                                              : item.equipo.estadoTecnico === "FALLA_REPORTADA"
                                                ? "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400"
                                                : item.equipo.estadoTecnico === "EN_REPARACION"
                                                  ? "bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400"
                                                  : item.equipo.estadoTecnico === "REPARADO"
                                                    ? "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400"
                                                    : "bg-gray-100 text-gray-700 dark:bg-zinc-700 dark:text-gray-300"
                                          }`}
                                        >
                                          Tec: {item.equipo.estadoTecnico.replace(/_/g, " ")}
                                        </span>
                                      </div>
                                    </div>
                                  )}

                                  {item.tipoFalla && (
                                    <div className="mb-2">
                                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-gray-100 dark:bg-zinc-700 rounded text-xs font-medium text-gray-700 dark:text-gray-300">
                                        <AlertTriangle className="w-3 h-3" />
                                        {item.tipoFalla.nombre}
                                      </span>
                                    </div>
                                  )}

                                  {(() => {
                                    let descripcion = "";
                                    let esHistoricoIncompleto = false;

                                    if (evento.tipo.startsWith("Reapertura") && evento.reapertura) {
                                      if (evento.reapertura.descripcionesFallas?.[item.id.toString()]) {
                                        descripcion = evento.reapertura.descripcionesFallas[item.id.toString()];
                                      } else {
                                        descripcion =
                                          "(Descripción no guardada en historial - reapertura anterior al sistema de historial)";
                                        esHistoricoIncompleto = true;
                                      }
                                    } else {
                                      descripcion = item.descripcionFallaOriginal || item.descripcionFalla;
                                    }

                                    return descripcion ? (
                                      <div
                                        className={`bg-gray-50 dark:bg-zinc-900/50 rounded p-2 text-xs ${
                                          esHistoricoIncompleto
                                            ? "text-gray-400 dark:text-gray-500 italic"
                                            : "text-gray-700 dark:text-gray-300"
                                        }`}
                                      >
                                        {descripcion}
                                      </div>
                                    ) : null;
                                  })()}

                                  {(() => {
                                    let notasTecnico = "";

                                    if (evento.tipo.startsWith("Reapertura") && evento.reapertura) {
                                      notasTecnico = evento.reapertura.notasTecnicasAnteriores?.[item.id.toString()] || "";
                                    } else {
                                      notasTecnico = (item as any).notasTecnicoOriginal || item.notasTecnico || "";
                                    }

                                    return notasTecnico ? (
                                      <div className="mt-2 bg-blue-50 dark:bg-blue-900/20 border-l-2 border-blue-400 dark:border-blue-500 rounded p-2">
                                        <p className="text-xs font-semibold text-blue-700 dark:text-blue-400 mb-1">
                                          Nota del técnico:
                                        </p>
                                        <p className="text-xs text-blue-900 dark:text-blue-200">{notasTecnico}</p>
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
      <ChatTicket
        ticketId={ticket.id}
        comentarios={ticket.comentarios ?? []}
        onComentarioEnviado={onComentarioEnviado}
        bloqueado={!!bloqueoChat}
        motivoBloqueo={bloqueoChat}
      />
    </div>
  );
}
