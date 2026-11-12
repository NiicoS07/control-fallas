"use client";
import { colorEstado, etiquetaEstado } from "@/lib/estados/presentacion";
import { PRIORIDAD_LABEL, TIPO_REPORTE_LABEL, esPrioridad, esTipoReporte } from '@/lib/tickets/clasificacion-labels';
import { apiFetch } from "@/lib/api/client";

import { useEffect, useState } from "react";
import TicketDetalleModal from "@/components/tickets/TicketDetalleModal";
import { useRealtimeSync } from "@/hooks/useRealtimeSync";
import { AlertCircle, Loader2, RefreshCw } from "lucide-react";
import { Pagination, usePagination } from "@/app/components/Pagination";
import SwitchSegmentado from "@/components/ui/SwitchSegmentado";
import { partitionTickets } from "@/lib/estados/presentacion";

interface ListaFallasProps {
  title?: string;
}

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
}


// En esta lista el color se reserva para el estado: la clasificación va en
// neutro (el color de marca de la institución puede ser rojo y confundirse
// con "falla"), y un ticket terminado se apaga por completo.
const ESTADOS_TERMINADOS = ["REPARADO", "CERRADO", "CANCELADO"];
const TIPOS = [
  { valor: "FALLA", etiqueta: "Fallas" },
  { valor: "SOLICITUD", etiqueta: "Solicitudes" },
  { valor: "MANTENCION", etiqueta: "Mantenciones" },
] as const;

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

const BARRA_ESTADO: Record<string, string> = {
  PENDIENTE: 'border-l-gray-400 dark:border-l-zinc-500',
  EN_REVISION: 'border-l-blue-500',
  EN_REPARACION: 'border-l-amber-500',
  REPARADO: 'border-l-teal-500',
};

const PUNTO_PRIORIDAD: Record<string, string> = {
  ALTA: 'bg-red-600',
  MEDIA: 'bg-amber-500',
  BAJA: 'bg-gray-400 dark:bg-zinc-500',
};

function Clasificacion({ tipo, prioridad, terminado }: { tipo: string | null; prioridad: string | null; terminado: boolean }) {
  const tipoLabel = esTipoReporte(tipo) ? TIPO_REPORTE_LABEL[tipo] : null;
  const prioLabel = esPrioridad(prioridad) ? PRIORIDAD_LABEL[prioridad] : null;
  if (!tipoLabel && !prioLabel) return null;
  return (
    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-gray-500 dark:text-gray-400">
      {tipoLabel && (
        <span className="rounded-full border border-gray-200 dark:border-zinc-700 px-2 py-0.5">{tipoLabel}</span>
      )}
      {prioLabel && prioridad && (
        <span className="inline-flex items-center gap-1">
          <span
            aria-hidden="true"
            className={`w-2 h-2 rounded-full ${terminado ? 'bg-gray-300 dark:bg-zinc-600' : PUNTO_PRIORIDAD[prioridad]}`}
          />
          Prioridad {prioLabel.toLowerCase()}
        </span>
      )}
    </div>
  );
}

export default function ListaFallas({ title }: ListaFallasProps = {}) {
  const [ticketAbiertoId, setTicketAbiertoId] = useState<number | null>(null);
  const [fallas, setFallas] = useState<Ticket[]>([]);
  const [tipoActivo, setTipoActivo] = useState<(typeof TIPOS)[number]["valor"]>("FALLA");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Filtros por clasificación (RF039 / RF043). Cadena vacía = sin filtrar.
  const [filtroPrioridad, setFiltroPrioridad] = useState("");

  async function fetchFallas(isRefresh = false) {
    try {
      if (isRefresh) {
        console.log('🔄 ListaFallas: Recargando tickets (refresh=true)...');
        setRefreshing(true);
      } else {
        console.log('🔄 ListaFallas: Cargando tickets iniciales...');
        setLoading(true);
      }
      setError(null);

      // Agregar timestamp para evitar caché del navegador
      const params = new URLSearchParams({ t: String(new Date().getTime()) });
      if (filtroPrioridad) params.set('prioridad', filtroPrioridad);
      const url = `/api/tickets/recientes?${params.toString()}`;
      console.log('🌐 ListaFallas: Fetching desde:', url);

      const response = await apiFetch(url, {
        cache: 'no-store',
        headers: {
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          'Pragma': 'no-cache',
          'Expires': '0'
        }
      });

      if (!response.ok) {
        throw new Error('Error al cargar las fallas');
      }
      const data = await response.json();
      console.log('✅ ListaFallas: Tickets recibidos:', data.length);
      setFallas(data);
    } catch (err: unknown) {
      console.error('❌ Error al cargar fallas recientes:', err);
      setError(err instanceof Error ? err.message : 'Error al cargar las fallas');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  // Cargar fallas al montar y cada vez que cambia un filtro
  useEffect(() => {
    fetchFallas();
  }, [filtroPrioridad]);

  // Escuchar eventos de tiempo real para actualizar
  useRealtimeSync('tickets-updated', (data) => {
    console.log('🔔 Fallas Recientes: Evento tickets-updated recibido, recargando...', data);
    fetchFallas(true);
  });

  useRealtimeSync('equipos-updated', (data) => {
    console.log('🔔 Fallas Recientes: Evento equipos-updated recibido, recargando...', data);
    fetchFallas(true);
  });

  // Función manual de refresh
  const handleRefresh = () => {
    fetchFallas(true);
  };

  // Paginación usando el hook personalizado - DEBE estar antes de los returns condicionales
  const ticketsTipo = fallas.filter((ticket) => tipoDeTicket(ticket) === tipoActivo);
  const { open: ticketsAbiertos, closed: ticketsCerrados } = partitionTickets(ticketsTipo);
  const {
    currentPage,
    setCurrentPage,
    totalPages,
    paginatedItems: fallasPaginadas,
    itemsPerPage,
    totalItems,
  } = usePagination(ticketsAbiertos, 10); // 10 items por página y categoría

  const conteosAbiertos = Object.fromEntries(
    TIPOS.map(({ valor }) => [
      valor,
      partitionTickets(fallas.filter((ticket) => tipoDeTicket(ticket) === valor)).open.length,
    ]),
  );

  // La barra de filtros se renderiza siempre, también cuando el resultado
  // viene vacío: si no, un filtro sin resultados dejaría al usuario sin forma
  // de quitarlo.
  const cabecera = (
    <div className="flex flex-wrap items-center justify-between gap-2">
      {title && (
        <h3 className="text-base font-semibold text-gray-900 dark:text-gray-100">{title}</h3>
      )}
      <div className="flex flex-1 flex-wrap items-center justify-end gap-2">
        <SwitchSegmentado
          etiqueta="Filtrar por prioridad"
          valor={filtroPrioridad}
          onChange={setFiltroPrioridad}
          className="w-full sm:w-auto sm:min-w-[17rem]"
          opciones={[
            { valor: "", etiqueta: "Todas" },
            { valor: "ALTA", etiqueta: PRIORIDAD_LABEL.ALTA },
            { valor: "MEDIA", etiqueta: PRIORIDAD_LABEL.MEDIA },
            { valor: "BAJA", etiqueta: PRIORIDAD_LABEL.BAJA },
          ]}
        />
        <button
          onClick={handleRefresh}
          disabled={refreshing}
          className="flex items-center gap-1.5 px-2.5 py-1 text-xs text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-100 hover:bg-gray-100 dark:hover:bg-zinc-800 rounded-lg transition disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          {refreshing ? 'Actualizando...' : 'Actualizar'}
        </button>
      </div>
    </div>
  );

  const hayFiltro = !!filtroPrioridad;

  if (loading) {
    return (
      <div className="space-y-2">
        {cabecera}
        <div className="flex items-center justify-center py-8">
          <Loader2 className="w-6 h-6 animate-spin text-gray-400 dark:text-gray-500" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="space-y-2">
        {cabecera}
        <div className="bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-900/40 rounded-lg p-4 text-center">
          <AlertCircle className="w-5 h-5 text-red-600 dark:text-red-300 mx-auto mb-2" />
          <p className="text-sm text-red-800 dark:text-red-200">{error}</p>
        </div>
      </div>
    );
  }

  if (fallas.length === 0) {
    return (
      <div className="space-y-2">
        {cabecera}
        <div className="rounded-lg border border-slate-200 bg-white p-6 text-center text-gray-500 dark:border-zinc-700 dark:bg-zinc-900 dark:text-gray-300">
          <p>
            {hayFiltro
              ? "No hay tickets recientes con los filtros aplicados."
              : "No hay tickets recientes registrados."}
          </p>
        </div>
      </div>
    );
  }

  return (
    <>
    <div className="space-y-2">
      {cabecera}

      <SwitchSegmentado
        etiqueta="Tipo de ticket"
        valor={tipoActivo}
        onChange={(tipo) => {
          setTipoActivo(tipo);
          setCurrentPage(0);
        }}
        opciones={TIPOS.map((tipo) => ({
          ...tipo,
          contador: conteosAbiertos[tipo.valor] ?? 0,
        }))}
      />

      {ticketsAbiertos.length > 0 ? (
        <ul className="divide-y divide-gray-200 text-sm dark:divide-zinc-700">
          {fallasPaginadas.map((f) => {
            const esReporteGrupo = f.cantidadEquipos > 1;
            const terminado = ESTADOS_TERMINADOS.includes(f.estado);
            const tipoLabel = esTipoReporte(tipoDeTicket(f))
              ? TIPO_REPORTE_LABEL[tipoDeTicket(f) as keyof typeof TIPO_REPORTE_LABEL]
              : "Ticket";

            return (
              <li
                key={f.id}
                role="button"
                tabIndex={0}
                onClick={() => setTicketAbiertoId(f.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setTicketAbiertoId(f.id);
                  }
                }}
                className={`cursor-pointer rounded-md border-l-4 px-2 py-1.5 transition-colors hover:bg-gray-50 dark:hover:bg-zinc-800/80 ${
                  terminado ? "border-l-transparent opacity-60" : BARRA_ESTADO[f.estado] ?? "border-l-transparent"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-gray-900 dark:text-gray-100">
                      {f.titulo || (esReporteGrupo ? `${tipoLabel} en ${f.laboratorio}` : `${f.tipoFalla} - ${f.tipoEquipo}`)}
                    </p>
                    <p className="truncate text-xs text-gray-500 dark:text-gray-400">{f.laboratorio}</p>
                    {esReporteGrupo ? (
                      <p className="text-xs text-gray-400 dark:text-gray-500">{f.cantidadEquipos} equipos</p>
                    ) : (
                      <p className="truncate text-xs text-gray-400 dark:text-gray-500">{f.tipoFalla}</p>
                    )}
                    <Clasificacion tipo={f.tipo} prioridad={f.prioridad} terminado={terminado} />
                  </div>
                  <span className={`whitespace-nowrap rounded-full px-1.5 py-0.5 text-xs ${colorEstado(f.estado)}`}>
                    {f.estado === "CERRADO" ? "✓ " : ""}{etiquetaEstado(f.estado, f.tipo)}
                  </span>
                </div>
                <div className="mt-1 pl-2 text-[11px] text-gray-400 dark:text-gray-500">
                  {haceCuanto(f.createdAt)}
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="rounded-lg border border-dashed border-gray-200 px-3 py-5 text-center text-sm text-gray-500 dark:border-zinc-700 dark:text-gray-400">
          No hay {tipoActivo === "FALLA" ? "fallas" : tipoActivo === "SOLICITUD" ? "solicitudes" : "mantenciones"} abiertas.
        </p>
      )}

      {/* Paginación */}
      {ticketsAbiertos.length > 0 && (
        <Pagination
          currentPage={currentPage}
          totalPages={totalPages}
          onPageChange={setCurrentPage}
          totalItems={totalItems}
          itemsPerPage={itemsPerPage}
          className="border-t border-gray-200 pt-2 dark:border-zinc-700"
        />
      )}

      {ticketsCerrados.length > 0 && (
        <details className="rounded-lg border border-gray-200 dark:border-zinc-700">
          <summary className="cursor-pointer rounded-lg px-3 py-2 text-sm font-medium text-gray-600 transition-colors hover:bg-gray-50 dark:text-gray-300 dark:hover:bg-zinc-800">
            {TIPOS.find((tipo) => tipo.valor === tipoActivo)?.etiqueta} completadas y cerradas · {ticketsCerrados.length}
          </summary>
          <ul className="divide-y divide-gray-100 px-2 dark:divide-zinc-800">
            {ticketsCerrados.map((ticket) => (
              <li key={ticket.id}>
                <button
                  type="button"
                  onClick={() => setTicketAbiertoId(ticket.id)}
                  className="flex w-full items-center justify-between gap-2 py-2 text-left text-sm hover:text-[var(--brand-primary)]"
                >
                  <span className="min-w-0 truncate">{ticket.titulo || `${ticket.tipoFalla} - ${ticket.tipoEquipo}`}</span>
                  <span className="shrink-0 text-xs text-gray-500">{etiquetaEstado(ticket.estado, ticket.tipo)}</span>
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
      <TicketDetalleModal ticketId={ticketAbiertoId} onClose={() => setTicketAbiertoId(null)} />
    </>
  );
}
