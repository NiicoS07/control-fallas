"use client";
import { etiquetaAccionEquipo, etiquetaEstado } from "@/lib/estados/presentacion";

import { useMemo } from "react";
import Link from "next/link";
import { Activity, Clock, ExternalLink, Wrench } from "lucide-react";
import { Pagination, usePagination } from "@/app/components/Pagination";
import { CLASES, type Clase, claseLabel } from "@/lib/mantenciones";

export type HistorialItem = {
  id: number;
  accion: string;
  detalle?: string | null;
  responsable?: string | null;
  estadoAnterior?: string | null;
  estadoNuevo?: string | null;
  estadoOperativoAnterior?: string | null;
  estadoOperativoNuevo?: string | null;
  estadoTecnicoAnterior?: string | null;
  estadoTecnicoNuevo?: string | null;
  fecha: string;
};

export type MantencionItem = {
  id: number;
  clase: Clase;
  descripcion: string;
  fechaRealizacion: string;
  autorNombre: string;
  ticketId: number | null;
  categoria: { id: number; nombre: string };
};

/**
 * El historial del equipo mezcla dos fuentes por fecha (RF033): los eventos de
 * `HistorialEquipo` y las mantenciones que soporte anotó por su cuenta (RF040).
 * `orden` desempata dos entradas con la misma fecha de forma estable, para que
 * la paginación no baile entre renders.
 */
type Entrada =
  | { kind: "historial"; fecha: string; orden: number; item: HistorialItem }
  | { kind: "mantencion"; fecha: string; orden: number; item: MantencionItem };

const ESTADO_BADGE = "px-2 py-1 rounded bg-gray-200 dark:bg-zinc-600 text-gray-700 dark:text-gray-300 text-xs sm:text-sm";

function Transicion({
  titulo,
  anterior,
  nuevo,
  colorNuevo,
}: {
  titulo: string;
  anterior?: string | null;
  nuevo?: string | null;
  colorNuevo?: string;
}) {
  if (!anterior && !nuevo) return null;
  return (
    <div className="mb-2">
      <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">{titulo}</p>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {anterior && <span className={ESTADO_BADGE}>{etiquetaEstado(anterior)}</span>}
        {anterior && nuevo && <span className="text-gray-400">→</span>}
        {nuevo && (
          <span className={`px-2 py-1 rounded text-xs sm:text-sm ${colorNuevo || "bg-gray-100 text-gray-700"}`}>
            {etiquetaEstado(nuevo)}
          </span>
        )}
      </div>
    </div>
  );
}

function EventoHistorial({
  item,
  formatFecha,
  colorOperativo,
  colorTecnico,
}: {
  item: HistorialItem;
  formatFecha: (fecha: string) => string;
  colorOperativo?: string;
  colorTecnico?: string;
}) {
  return (
    <div className="bg-gray-50 dark:bg-zinc-700/50 rounded-lg p-4 border border-gray-200 dark:border-zinc-700 break-words overflow-hidden">
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2 sm:gap-4 mb-2">
        <div className="min-w-0 flex-1">
          <h3 className="font-medium text-gray-900 dark:text-white break-words">{etiquetaAccionEquipo(item.accion)}</h3>
          {item.responsable && (
            <p className="text-sm text-gray-600 dark:text-gray-400 break-words">Por: {item.responsable}</p>
          )}
        </div>
        <span className="text-xs text-gray-500 dark:text-gray-400 whitespace-nowrap flex-shrink-0">
          {formatFecha(item.fecha)}
        </span>
      </div>

      {item.detalle && (
        <p className="text-sm text-gray-600 dark:text-gray-400 mb-2 break-words">{item.detalle}</p>
      )}

      <Transicion
        titulo="Estado Operativo:"
        anterior={item.estadoOperativoAnterior}
        nuevo={item.estadoOperativoNuevo}
        colorNuevo={colorOperativo}
      />
      <Transicion
        titulo="Estado Técnico:"
        anterior={item.estadoTecnicoAnterior}
        nuevo={item.estadoTecnicoNuevo}
        colorNuevo={colorTecnico}
      />

      {/* Legacy: estado único (para compatibilidad con registros antiguos) */}
      {(item.estadoAnterior || item.estadoNuevo) &&
        !item.estadoOperativoAnterior &&
        !item.estadoTecnicoAnterior && (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            {item.estadoAnterior && <span className={ESTADO_BADGE}>{etiquetaEstado(item.estadoAnterior)}</span>}
            {item.estadoAnterior && item.estadoNuevo && <span className="text-gray-400">→</span>}
            {item.estadoNuevo && (
              <span className="px-2 py-1 rounded bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-400 text-xs sm:text-sm">
                {etiquetaEstado(item.estadoNuevo)}
              </span>
            )}
          </div>
        )}
    </div>
  );
}

/**
 * Se distingue del resto del historial por el icono de llave y el badge de la
 * clase, en colores fríos: una mantención no es una falla.
 */
function EventoMantencion({
  item,
  formatFecha,
}: {
  item: MantencionItem;
  formatFecha: (fecha: string) => string;
}) {
  return (
    <div className="bg-sky-50/70 dark:bg-sky-500/5 rounded-lg p-4 border border-sky-200 dark:border-sky-500/30 break-words overflow-hidden">
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2 sm:gap-4 mb-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${
                CLASES[item.clase]?.badge ?? ""
              }`}
            >
              {claseLabel(item.clase)}
            </span>
            <h3 className="font-medium text-gray-900 dark:text-white break-words">{item.categoria.nombre}</h3>
          </div>
          <p className="text-sm text-gray-600 dark:text-gray-400 break-words">Por: {item.autorNombre}</p>
        </div>
        <span className="text-xs text-gray-500 dark:text-gray-400 whitespace-nowrap flex-shrink-0">
          {formatFecha(item.fechaRealizacion)}
        </span>
      </div>
      <p className="text-sm text-gray-700 dark:text-gray-300 break-words">{item.descripcion}</p>
      {item.ticketId && (
        <Link
          href={`/tickets/${item.ticketId}`}
          className="mt-2 inline-flex items-center gap-1 text-xs text-[var(--brand-primary)] underline-offset-2 hover:underline"
        >
          Ticket #{item.ticketId}
          <ExternalLink className="w-3 h-3" />
        </Link>
      )}
    </div>
  );
}

export function HistorialEquipoTimeline({
  historial,
  mantenciones,
  formatFecha,
  colorEstadoOperativo,
  colorEstadoTecnico,
}: {
  historial: HistorialItem[];
  mantenciones: MantencionItem[];
  formatFecha: (fecha: string) => string;
  /** Resuelve el color del badge del estado nuevo; lo aporta la página dueña. */
  colorEstadoOperativo?: (estado: string) => string | undefined;
  colorEstadoTecnico?: (estado: string) => string | undefined;
}) {
  const entradas = useMemo<Entrada[]>(() => {
    const todas: Entrada[] = [
      ...historial.map((item, orden) => ({ kind: "historial" as const, fecha: item.fecha, orden, item })),
      ...mantenciones.map((item, orden) => ({
        kind: "mantencion" as const,
        fecha: item.fechaRealizacion,
        orden,
        item,
      })),
    ];
    return todas.sort((a, b) => {
      const diferencia = new Date(b.fecha).getTime() - new Date(a.fecha).getTime();
      return diferencia !== 0 ? diferencia : a.orden - b.orden;
    });
  }, [historial, mantenciones]);

  const { currentPage, setCurrentPage, totalPages, paginatedItems, itemsPerPage, totalItems } =
    usePagination(entradas, 10);

  return (
    <div className="bg-white dark:bg-zinc-800 rounded-lg shadow-sm border border-gray-200 dark:border-zinc-700 p-6">
      <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-1 flex items-center gap-2">
        <Activity className="w-5 h-5 text-[var(--brand-primary)]" />
        Historial Completo ({entradas.length})
      </h2>
      <p className="text-xs text-gray-500 dark:text-gray-400 mb-4">
        Incluye los cambios del equipo y las mantenciones que registró soporte.
      </p>

      {entradas.length === 0 ? (
        <p className="text-center text-gray-500 dark:text-gray-400 py-8">No hay historial disponible</p>
      ) : (
        <>
          <div className="space-y-4">
            {paginatedItems.map((entrada, index) => (
              <div key={`${entrada.kind}-${entrada.item.id}`} className="relative">
                {/* Timeline line */}
                {index < paginatedItems.length - 1 && (
                  <div className="absolute left-4 top-8 bottom-0 w-0.5 bg-gray-200 dark:bg-zinc-700" />
                )}

                <div className="flex gap-4">
                  <div className="relative flex-shrink-0">
                    <div
                      className={`w-8 h-8 rounded-full border-2 border-white dark:border-zinc-800 flex items-center justify-center ${
                        entrada.kind === "mantencion"
                          ? "bg-sky-100 dark:bg-sky-500/20"
                          : "bg-[var(--brand-primary)]/10"
                      }`}
                    >
                      {entrada.kind === "mantencion" ? (
                        <Wrench className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                      ) : (
                        <Clock className="w-4 h-4 text-[var(--brand-primary)]" />
                      )}
                    </div>
                  </div>

                  <div className="flex-1 pb-4 min-w-0">
                    {entrada.kind === "mantencion" ? (
                      <EventoMantencion item={entrada.item} formatFecha={formatFecha} />
                    ) : (
                      <EventoHistorial
                        item={entrada.item}
                        formatFecha={formatFecha}
                        colorOperativo={
                          entrada.item.estadoOperativoNuevo
                            ? colorEstadoOperativo?.(entrada.item.estadoOperativoNuevo)
                            : undefined
                        }
                        colorTecnico={
                          entrada.item.estadoTecnicoNuevo
                            ? colorEstadoTecnico?.(entrada.item.estadoTecnicoNuevo)
                            : undefined
                        }
                      />
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>

          {totalPages > 1 && (
            <Pagination
              currentPage={currentPage}
              totalPages={totalPages}
              onPageChange={setCurrentPage}
              totalItems={totalItems}
              itemsPerPage={itemsPerPage}
              className="mt-6 pt-6 border-t border-gray-200 dark:border-zinc-700"
            />
          )}
        </>
      )}
    </div>
  );
}
