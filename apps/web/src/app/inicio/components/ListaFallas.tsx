"use client";

import { useCallback, useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { Pagination, usePagination } from "@/app/components/Pagination";
import SwitchSegmentado from "@/components/ui/SwitchSegmentado";
import TicketDetalleModal from "@/components/tickets/TicketDetalleModal";
import { useRealtimeSync } from "@/hooks/useRealtimeSync";
import { apiFetch } from "@/lib/api/client";
import Link from "next/link";
import { esClicNormal } from "@/lib/esClicNormal";
import MiniPlano from "@/components/laboratorios/MiniPlano";
import { idsEquiposEnPlanoMantencion } from "@/lib/mantenciones/detalle";
import { parsearLayoutMiniPlano, type MiniPlanoEquipo } from "@/lib/miniplano";
import { colorEstado, etiquetaEstado, partitionTickets } from "@/lib/estados/presentacion";
import {
  PRIORIDAD_LABEL,
  TIPO_REPORTE_LABEL,
  esPrioridad,
  esTipoReporte,
} from "@/lib/tickets/clasificacion-labels";

interface Ticket {
  id: number;
  titulo: string | null;
  descripcion: string | null;
  estado: string;
  tipo: string | null;
  prioridad: string | null;
  laboratorio: string;
  laboratorioId: number | null;
  tipoEquipo: string;
  tipoFalla: string;
  cantidadEquipos: number;
  createdAt: Date | string;
  reportadoPor: string;
  planoMantencion?: { layoutJson: unknown; equipos: MiniPlanoEquipo[] } | null;
}

type TipoPlanificado = "SOLICITUD" | "MANTENCION";

const ESTADOS_TERMINADOS = ["REPARADO", "CERRADO", "CANCELADO"];
const OPCIONES_PRIORIDAD = [
  { valor: "", etiqueta: "Todas" },
  { valor: "ALTA", etiqueta: PRIORIDAD_LABEL.ALTA },
  { valor: "MEDIA", etiqueta: PRIORIDAD_LABEL.MEDIA },
  { valor: "BAJA", etiqueta: PRIORIDAD_LABEL.BAJA },
];

const BARRA_ESTADO: Record<string, string> = {
  PENDIENTE: "border-l-gray-400 dark:border-l-zinc-500",
  EN_REVISION: "border-l-blue-500",
  EN_REPARACION: "border-l-amber-500",
  REPARADO: "border-l-teal-500",
};

const PUNTO_PRIORIDAD: Record<string, string> = {
  ALTA: "bg-red-600",
  MEDIA: "bg-amber-500",
  BAJA: "bg-gray-400 dark:bg-zinc-500",
};

function tipoDeTicket(ticket: Ticket): string {
  return ticket.tipo?.toUpperCase() || "FALLA";
}

function haceCuanto(fecha: Date | string): string {
  const minutos = Math.floor((Date.now() - new Date(fecha).getTime()) / 60_000);
  if (!Number.isFinite(minutos) || minutos < 1) return "recién";
  if (minutos < 60) return `hace ${minutos} min`;

  const horas = Math.floor(minutos / 60);
  if (horas < 24) return `hace ${horas} h`;

  const dias = Math.floor(horas / 24);
  return `hace ${dias} ${dias === 1 ? "día" : "días"}`;
}

function etiquetaTipo(tipo: string | null): string {
  return esTipoReporte(tipo) ? TIPO_REPORTE_LABEL[tipo] : "Ticket";
}

function Clasificacion({
  tipo,
  prioridad,
  terminado,
}: {
  tipo: string | null;
  prioridad: string | null;
  terminado: boolean;
}) {
  const tipoLabel = esTipoReporte(tipo) ? TIPO_REPORTE_LABEL[tipo] : null;
  const prioLabel = esPrioridad(prioridad) ? PRIORIDAD_LABEL[prioridad] : null;
  if (!tipoLabel && !prioLabel) return null;

  return (
    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-gray-500 dark:text-gray-400">
      {tipoLabel && (
        <span className="rounded-full border border-gray-200 px-2 py-0.5 dark:border-zinc-700">
          {tipoLabel}
        </span>
      )}
      {prioLabel && prioridad && (
        <span className="inline-flex items-center gap-1">
          <span
            aria-hidden="true"
            className={`h-2 w-2 rounded-full ${
              terminado ? "bg-gray-300 dark:bg-zinc-600" : PUNTO_PRIORIDAD[prioridad]
            }`}
          />
          Prioridad {prioLabel.toLowerCase()}
        </span>
      )}
    </div>
  );
}

function TicketItem({ ticket, onOpen }: { ticket: Ticket; onOpen: (id: number) => void }) {
  const terminado = ESTADOS_TERMINADOS.includes(ticket.estado);
  const esGrupo = ticket.cantidadEquipos > 1;
  const titulo = ticket.titulo || (esGrupo
    ? `${etiquetaTipo(ticket.tipo)} en ${ticket.laboratorio}`
    : `${ticket.tipoFalla} - ${ticket.tipoEquipo}`);
  const layout = parsearLayoutMiniPlano(ticket.planoMantencion?.layoutJson);
  const equiposResaltados = idsEquiposEnPlanoMantencion(ticket.planoMantencion?.equipos.map(({ id }) => id) ?? [], layout.flat().filter(({ equipoId }) => equipoId != null));

  return (
    <li className="py-1">
      <Link
        href={`/tickets/${ticket.id}`}
        onClick={(event) => {
          if (!esClicNormal(event)) return;
          event.preventDefault();
          onOpen(ticket.id);
        }}
        aria-label={`Abrir ticket #${ticket.id}: ${titulo}`}
        className={`block w-full cursor-pointer rounded-md border-l-4 px-2 py-2 text-left transition-colors hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)] dark:hover:bg-zinc-800/80 ${
          BARRA_ESTADO[ticket.estado] ?? "border-l-transparent"
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-gray-900 dark:text-gray-100">{titulo}</p>
            <p className="truncate text-xs text-gray-500 dark:text-gray-400">{ticket.laboratorio}</p>
            {esGrupo ? (
              <p className="text-xs text-gray-400 dark:text-gray-500">{ticket.cantidadEquipos} equipos</p>
            ) : (
              <p className="truncate text-xs text-gray-400 dark:text-gray-500">{ticket.tipoFalla}</p>
            )}
            <Clasificacion tipo={ticket.tipo} prioridad={ticket.prioridad} terminado={terminado} />
          </div>
          <span className={`whitespace-nowrap rounded-full px-1.5 py-0.5 text-xs ${colorEstado(ticket.estado)}`}>
            {ticket.estado === "CERRADO" ? "✓ " : ""}{etiquetaEstado(ticket.estado, ticket.tipo)}
          </span>
        </div>
        <div className="mt-1 pl-2 text-[11px] text-gray-400 dark:text-gray-500">
          {haceCuanto(ticket.createdAt)}
        </div>
      </Link>
      {tipoDeTicket(ticket) === "MANTENCION" && ticket.laboratorioId && equiposResaltados.length > 0 && layout.some((fila) => fila.length > 0) && (
        <div className="mx-2 mb-2 rounded-lg border border-gray-200 bg-gray-50 p-2 dark:border-zinc-700 dark:bg-zinc-900">
          <p className="mb-1 text-xs font-medium text-gray-600 dark:text-gray-300">Plano del laboratorio</p>
          <MiniPlano
            laboratorio={{ id: ticket.laboratorioId, nombre: ticket.laboratorio, layoutJson: ticket.planoMantencion?.layoutJson, equipos: ticket.planoMantencion?.equipos ?? [] }}
            modo="ver"
            equiposResaltados={equiposResaltados}
            tamano="mini"
            compacto
            etiquetaAccesible={`Plano de ${ticket.laboratorio} con equipos de la mantención resaltados`}
            enlacePlano={{ href: `/laboratorios/${ticket.laboratorioId}?equipos=${equiposResaltados.join(",")}&marca=info`, etiqueta: `Ver equipos de la mantención en ${ticket.laboratorio}` }}
          />
        </div>
      )}
    </li>
  );
}

function EsqueletoTickets() {
  return (
    <ul role="status" aria-label="Cargando tickets" className="divide-y divide-gray-200 text-sm dark:divide-zinc-700">
      <li className="sr-only">Cargando tickets…</li>
      {[0, 1, 2].map((fila) => (
        <li key={fila} className="block w-full px-2 py-2">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1 space-y-2">
              <div className="skeleton-shimmer h-4 w-3/4 rounded" />
              <div className="skeleton-shimmer h-3 w-1/2 rounded" />
              <div className="skeleton-shimmer h-3 w-2/3 rounded" />
              <div className="skeleton-shimmer h-4 w-24 rounded-full" />
            </div>
            <div className="skeleton-shimmer h-5 w-16 shrink-0 rounded-full" />
          </div>
          <div className="skeleton-shimmer mt-1 h-3 w-20 rounded" />
        </li>
      ))}
    </ul>
  );
}

function ListaTickets({
  tickets,
  categoria,
  cargando,
  error,
  alAbrir,
}: {
  tickets: Ticket[];
  categoria: string;
  cargando: boolean;
  error: string | null;
  alAbrir: (id: number) => void;
}) {
  const { open, closed } = partitionTickets(tickets);
  const {
    currentPage,
    setCurrentPage,
    totalPages,
    paginatedItems,
    itemsPerPage,
    totalItems,
  } = usePagination(open, 10);

  if (cargando) return <EsqueletoTickets />;
  if (error) {
    return (
      <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-4 text-sm text-red-800 dark:border-red-900/40 dark:bg-red-900/30 dark:text-red-200">
        No se pudieron cargar {categoria.toLowerCase()}. {error}
      </p>
    );
  }

  return (
    <div className="space-y-2">
      {open.length > 0 ? (
        <ul className="divide-y divide-gray-200 text-sm dark:divide-zinc-700">
          {paginatedItems.map((ticket) => (
            <TicketItem key={ticket.id} ticket={ticket} onOpen={alAbrir} />
          ))}
        </ul>
      ) : (
        <p className="rounded-lg border border-dashed border-gray-200 px-3 py-5 text-center text-sm text-gray-500 dark:border-zinc-700 dark:text-gray-400">
          No hay {categoria.toLowerCase()} abiertas.
        </p>
      )}

      {open.length > 0 && (
        <Pagination
          currentPage={currentPage}
          totalPages={totalPages}
          onPageChange={setCurrentPage}
          totalItems={totalItems}
          itemsPerPage={itemsPerPage}
          className="border-t border-gray-200 pt-2 dark:border-zinc-700"
        />
      )}

      {closed.length > 0 && (
        <details className="rounded-lg border border-gray-200 dark:border-zinc-700">
          <summary className="cursor-pointer rounded-lg px-3 py-2 text-sm font-medium text-gray-600 transition-colors hover:bg-gray-50 dark:text-gray-300 dark:hover:bg-zinc-800">
            {categoria} completadas y cerradas · {closed.length}
          </summary>
          <ul className="divide-y divide-gray-100 px-2 dark:divide-zinc-800">
            {closed.map((ticket) => (
              <TicketItem key={ticket.id} ticket={ticket} onOpen={alAbrir} />
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

export default function ListaFallas() {
  const [ticketAbiertoId, setTicketAbiertoId] = useState<number | null>(null);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [tipoPlanificado, setTipoPlanificado] = useState<TipoPlanificado>("SOLICITUD");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filtroPrioridad, setFiltroPrioridad] = useState("");

  const fetchTickets = useCallback(async (isRefresh = false) => {
    try {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);

      const params = new URLSearchParams({ t: String(Date.now()) });
      if (filtroPrioridad) params.set("prioridad", filtroPrioridad);
      const response = await apiFetch(`/api/tickets/recientes?${params.toString()}`, {
        cache: "no-store",
        headers: {
          "Cache-Control": "no-cache, no-store, must-revalidate",
          Pragma: "no-cache",
          Expires: "0",
        },
      });

      if (!response.ok) throw new Error("Error al cargar los tickets recientes");
      setTickets(await response.json());
    } catch (err: unknown) {
      console.error("Error al cargar tickets recientes:", err);
      setError(err instanceof Error ? err.message : "Error al cargar los tickets recientes");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [filtroPrioridad]);

  useEffect(() => {
    void fetchTickets();
  }, [fetchTickets]);

  useRealtimeSync("tickets-updated", () => void fetchTickets(true));
  useRealtimeSync("equipos-updated", () => void fetchTickets(true));

  const ticketsFallas = tickets.filter((ticket) => tipoDeTicket(ticket) === "FALLA");
  const ticketsSolicitudes = tickets.filter((ticket) => tipoDeTicket(ticket) === "SOLICITUD");
  const ticketsMantenciones = tickets.filter((ticket) => tipoDeTicket(ticket) === "MANTENCION");
  const solicitudesAbiertas = partitionTickets(ticketsSolicitudes).open.length;
  const mantencionesAbiertas = partitionTickets(ticketsMantenciones).open.length;
  const tieneMantencionesVisibles = ticketsMantenciones.length > 0;
  const ticketsPlanificados = tipoPlanificado === "SOLICITUD" ? ticketsSolicitudes : ticketsMantenciones;

  useEffect(() => {
    if (!tieneMantencionesVisibles && tipoPlanificado === "MANTENCION") {
      setTipoPlanificado("SOLICITUD");
    }
  }, [tieneMantencionesVisibles, tipoPlanificado]);

  const actualizar = () => void fetchTickets(true);
  const abrirTicket = (id: number) => setTicketAbiertoId(id);
  const { open: fallasAbiertas } = partitionTickets(ticketsFallas);
  const cantidadFallasAbiertas = fallasAbiertas.length;

  return (
    <>
      <div className="space-y-4">
        <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-zinc-700 dark:bg-zinc-900">
          <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
            {loading ? <div className="flex items-center gap-2" aria-hidden="true"><div className="skeleton-shimmer h-5 w-14 rounded" /><div className="skeleton-shimmer h-5 w-20 rounded-full" /></div> : <h3 className="flex items-center gap-2 text-base font-semibold text-gray-900 dark:text-gray-100">
              Fallas
              <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-600 dark:bg-zinc-800 dark:text-gray-300">
                {cantidadFallasAbiertas} abiertas
              </span>
            </h3>}
            <div className="flex flex-wrap items-center justify-end gap-2">
              {loading && <div aria-hidden="true" className="skeleton-shimmer h-9 w-40 rounded-lg" />}
              <SwitchSegmentado
                etiqueta="Filtrar por prioridad"
                valor={filtroPrioridad}
                onChange={setFiltroPrioridad}
                tamano="compacto"
                opciones={OPCIONES_PRIORIDAD}
              />
              <button
                type="button"
                onClick={actualizar}
                disabled={refreshing}
                aria-label="Actualizar"
                title="Actualizar"
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)] disabled:cursor-not-allowed disabled:opacity-50 dark:text-gray-400 dark:hover:bg-zinc-800 dark:hover:text-gray-100"
              >
                <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} aria-hidden="true" />
              </button>
            </div>
          </header>
          <ListaTickets
            tickets={ticketsFallas}
            categoria="Fallas"
            cargando={loading}
            error={error}
            alAbrir={abrirTicket}
          />
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-zinc-700 dark:bg-zinc-900">
          <header className="mb-3 flex flex-wrap items-center justify-between gap-3">
            {loading ? <div aria-hidden="true" className="skeleton-shimmer h-5 w-56 rounded" /> : <h3 className="flex items-center gap-2 text-base font-semibold text-gray-900 dark:text-gray-100">
              Solicitudes y mantenciones
              {!tieneMantencionesVisibles && (
                <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-600 dark:bg-zinc-800 dark:text-gray-300">
                  {solicitudesAbiertas} abiertas
                </span>
              )}
            </h3>}
            {loading && <div aria-hidden="true" className="skeleton-shimmer h-8 w-36 rounded-lg" />}
            {tieneMantencionesVisibles && (
              <SwitchSegmentado
                etiqueta="Tipo de trabajo planificado"
                valor={tipoPlanificado}
                onChange={setTipoPlanificado}
                tamano="compacto"
                opciones={[
                  { valor: "SOLICITUD", etiqueta: "Solicitudes", contador: solicitudesAbiertas },
                  { valor: "MANTENCION", etiqueta: "Mantenciones", contador: mantencionesAbiertas },
                ]}
              />
            )}
          </header>
          <ListaTickets
            tickets={ticketsPlanificados}
            categoria={tipoPlanificado === "SOLICITUD" ? "Solicitudes" : "Mantenciones"}
            cargando={loading}
            error={error}
            alAbrir={abrirTicket}
          />
        </section>
      </div>
      <TicketDetalleModal ticketId={ticketAbiertoId} onClose={() => setTicketAbiertoId(null)} />
    </>
  );
}
