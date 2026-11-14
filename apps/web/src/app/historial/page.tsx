"use client";

import { esTicketCerrado } from "@/lib/tickets/estados";
import { apiFetch } from "@/lib/api/client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  CheckCircle,
  Clock,
  Search,
  Filter,
  Calendar
} from "lucide-react";
import { Pagination, usePagination } from "@/app/components/Pagination";
import {
  PRIORIDAD_LABEL,
  PrioridadBadge,
  TipoReporteBadge,
} from "@/components/ui/ClasificacionTicket";
import { etiquetaEstado } from "@/lib/estados/presentacion";
import { usaPrioridad } from "@/lib/tickets/clasificacion-labels";
import { formatearFechaHoraOGuion } from "@/lib/fechas";
import TomadoPor from "@/components/tickets/TomadoPor";
import { SkeletonList } from "@/components/ui/Skeleton";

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
  createdAt: string;
  reportadoPor: string;
  asignadoANombre?: string | null;
}

export default function HistorialPage() {
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filtroEstado, setFiltroEstado] = useState<string>("");
  // Filtros por clasificación (RF039 / RF043).
  const [filtroTipo, setFiltroTipo] = useState<string>("");
  const [filtroPrioridad, setFiltroPrioridad] = useState<string>("");
  const [busqueda, setBusqueda] = useState("");
  const [busquedaAplicada, setBusquedaAplicada] = useState("");

  const fetchTickets = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);

      const params = new URLSearchParams();
      if (filtroEstado) params.append("estado", filtroEstado);
      if (filtroTipo) params.append("tipo", filtroTipo);
      if (filtroPrioridad && usaPrioridad(filtroTipo)) params.append("prioridad", filtroPrioridad);
      if (busquedaAplicada) params.append("search", busquedaAplicada);

      const response = await apiFetch(`/api/tickets?${params.toString()}`, {
        cache: 'no-store'
      });

      if (!response.ok) {
        throw new Error('Error al cargar el historial');
      }

      const data = await response.json();

      // Formatear datos para el frontend
      const formattedTickets = data.map((ticket: {
        id: number; titulo: string | null; descripcion: string | null; estado: string; tipo?: string | null; prioridad?: string | null;
        laboratorio?: { nombre: string; numero?: string | number | null } | null;
        aula?: { nombre: string; numero?: string | number | null } | null;
        laboratorioId: number | null; itemsEquipo: Array<{ equipo?: { tipo?: { nombre?: string | null } | null } | null; tipoFalla?: { nombre?: string | null } | null }>;
        fechaReporte: string; reportadoPorNombre?: string | null; asignadoANombre?: string | null;
      }) => {
        // Obtener ubicación con nombre completo
        let ubicacion = 'Sin ubicación';
        if (ticket.laboratorio) {
          ubicacion = ticket.laboratorio.numero
            ? `${ticket.laboratorio.nombre} ${ticket.laboratorio.numero}`
            : ticket.laboratorio.nombre;
        } else if (ticket.aula) {
          ubicacion = ticket.aula.numero
            ? `${ticket.aula.nombre} ${ticket.aula.numero}`
            : ticket.aula.nombre;
        }

        return {
          id: ticket.id,
          titulo: ticket.titulo,
          descripcion: ticket.descripcion,
          estado: ticket.estado,
          tipo: ticket.tipo ?? null,
          prioridad: ticket.prioridad ?? null,
          laboratorio: ubicacion,
          laboratorioId: ticket.laboratorioId,
          tipoEquipo: ticket.itemsEquipo[0]?.equipo?.tipo?.nombre || 'Sin tipo',
          tipoFalla: ticket.itemsEquipo[0]?.tipoFalla?.nombre || 'Sin categoría',
          cantidadEquipos: ticket.itemsEquipo.length,
          createdAt: ticket.fechaReporte,
          reportadoPor: ticket.reportadoPorNombre || 'Desconocido',
          asignadoANombre: ticket.asignadoANombre,
        };
      });

      setTickets(formattedTickets);
    } catch (err: unknown) {
      console.error('Error al cargar historial:', err);
      setError(err instanceof Error ? err.message : 'Error al cargar el historial');
    } finally {
      setLoading(false);
    }
  }, [filtroEstado, filtroTipo, filtroPrioridad, busquedaAplicada]);

  useEffect(() => {
    fetchTickets();
  }, [fetchTickets]);

  const handleBuscar = (e: React.FormEvent) => {
    e.preventDefault();
    setBusquedaAplicada(busqueda);
  };

  // Paginación usando el hook personalizado - DEBE estar antes de los returns condicionales
  const {
    currentPage,
    setCurrentPage,
    totalPages,
    paginatedItems: ticketsPaginados,
    resetPage,
    itemsPerPage,
    totalItems,
  } = usePagination(tickets, 10); // 10 items por página

  // Resetear a página 0 cuando cambien los filtros
  useEffect(() => {
    resetPage();
  }, [filtroEstado, filtroTipo, filtroPrioridad, busqueda, resetPage]);

  const getEstadoBadge = (estado: string) => {
    switch (estado) {
      case 'PENDIENTE':
        return 'bg-gray-100 text-gray-800 dark:bg-zinc-700 dark:text-gray-200';
      case 'EN_REVISION':
        return 'bg-blue-100 text-blue-800 dark:bg-blue-500/20 dark:text-blue-200';
      case 'REPARADO':
        return 'bg-green-100 text-green-800 dark:bg-green-500/20 dark:text-green-200';
      case 'CERRADO':
        return 'border border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300';
      case 'CANCELADO':
        return 'bg-red-100 text-red-800 dark:bg-red-500/20 dark:text-red-200';
      default:
        return 'bg-gray-100 text-gray-800 dark:bg-zinc-700 dark:text-gray-200';
    }
  };

  const getEstadoIcon = (estado: string) => {
    switch (estado) {
      case 'PENDIENTE':
        return <Clock className="w-4 h-4" />;
      case 'EN_REVISION':
        return <AlertCircle className="w-4 h-4" />;
      case 'REPARADO':
        return <CheckCircle className="w-4 h-4" />;
      case 'CERRADO':
        return <CheckCircle className="w-4 h-4" />;
      case 'CANCELADO':
        return <AlertCircle className="w-4 h-4" />;
      default:
        return <AlertCircle className="w-4 h-4" />;
    }
  };

  return (
    <div className="max-w-7xl mx-auto">
      <div className="mb-6">
        <h1 className="text-3xl font-bold text-gray-900 dark:text-white mb-2">
          Historial de tickets
        </h1>
        <p className="text-gray-600 dark:text-gray-400">
          Registro completo de tickets reportados
        </p>
      </div>

      {/* Filtros y búsqueda */}
      <div className="bg-white dark:bg-zinc-800 border border-gray-200 dark:border-zinc-700 rounded-lg shadow-sm p-4 mb-6">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Búsqueda */}
          <form onSubmit={handleBuscar} className="relative md:col-span-2">
            <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 w-4 h-4 text-gray-400" />
            <input
              type="text"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar por título, descripción o responsable..."
              className="w-full pl-10 pr-4 py-2 border border-gray-300 dark:border-zinc-600 rounded-lg bg-white dark:bg-zinc-900 text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]"
            />
          </form>

          {/* Filtro por estado */}
          <div className="relative">
            <Filter className="absolute left-3 top-1/2 transform -translate-y-1/2 w-4 h-4 text-gray-400" />
            <select
              value={filtroEstado}
              onChange={(e) => setFiltroEstado(e.target.value)}
              className="w-full pl-10 pr-4 py-2 border border-gray-300 dark:border-zinc-600 rounded-lg bg-white dark:bg-zinc-900 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]"
            >
              <option value="">Todos los estados</option>
              <option value="PENDIENTE">Pendiente</option>
              <option value="EN_REVISION">En revisión</option>
              <option value="REPARADO">Reparado</option>
              <option value="CERRADO">Cerrado</option>
              <option value="CANCELADO">Cancelado</option>
            </select>
          </div>

          {/* Filtro segmentado por tipo de reporte */}
          <div className="md:col-span-2 flex flex-wrap gap-2" role="group" aria-label="Filtrar historial por tipo">
            {([
              ["", "Todos"],
              ["FALLA", "Fallas"],
              ["SOLICITUD", "Solicitudes"],
              ["MANTENCION", "Mantenciones"],
            ] as const).map(([tipo, label]) => (
              <button
                key={tipo || "todos"}
                type="button"
                aria-pressed={filtroTipo === tipo}
                onClick={() => setFiltroTipo(tipo)}
                className={`rounded-full border px-3 py-2 text-sm font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--brand-primary)] ${filtroTipo === tipo ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white" : "border-gray-300 bg-white text-gray-700 hover:bg-gray-50 dark:border-zinc-600 dark:bg-zinc-900 dark:text-gray-200 dark:hover:bg-zinc-700"}`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Filtro por prioridad (RF043): las solicitudes no tienen prioridad */}
          {usaPrioridad(filtroTipo) && <div className="relative">
            <Filter className="absolute left-3 top-1/2 transform -translate-y-1/2 w-4 h-4 text-gray-400" />
            <select
              value={filtroPrioridad}
              onChange={(e) => setFiltroPrioridad(e.target.value)}
              aria-label="Filtrar por prioridad"
              className="w-full pl-10 pr-4 py-2 border border-gray-300 dark:border-zinc-600 rounded-lg bg-white dark:bg-zinc-900 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]"
            >
              <option value="">Todas las prioridades</option>
              <option value="ALTA">{PRIORIDAD_LABEL.ALTA}</option>
              <option value="MEDIA">{PRIORIDAD_LABEL.MEDIA}</option>
              <option value="BAJA">{PRIORIDAD_LABEL.BAJA}</option>
            </select>
          </div>}
        </div>
      </div>

      {/* Lista de tickets */}
      {loading ? (
        <SkeletonList rows={6} />
      ) : error ? (
        <div className="bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-900/40 rounded-lg p-6 text-center">
          <AlertCircle className="w-12 h-12 text-red-600 dark:text-red-300 mx-auto mb-4" />
          <p className="text-red-800 dark:text-red-200">{error}</p>
        </div>
      ) : tickets.length === 0 ? (
        <div className="bg-white dark:bg-zinc-800 border border-gray-200 dark:border-zinc-700 rounded-lg p-12 text-center">
          <p className="text-gray-500 dark:text-gray-400">
            No se encontraron tickets con los filtros aplicados
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4">
            {ticketsPaginados.map((ticket) => (
              <Link
                key={ticket.id}
                href={`/tickets/${ticket.id}`}
                className="block bg-white dark:bg-zinc-800 border border-gray-200 dark:border-zinc-700 rounded-lg transition-colors hover:border-[var(--brand-primary)]/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)] p-4"
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-2">
                      {getEstadoIcon(ticket.estado)}
                      <h3 className="font-semibold text-gray-900 dark:text-white truncate">
                        {ticket.titulo || `Ticket #${ticket.id}`}
                      </h3>
                      <TipoReporteBadge tipo={ticket.tipo} />
                      {usaPrioridad(ticket.tipo) && <PrioridadBadge prioridad={ticket.prioridad} />}
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-2 text-sm text-gray-600 dark:text-gray-400">
                      <div className="flex items-center gap-1">
                        <span className="font-medium">Ubicación:</span>
                        <span>{ticket.laboratorio}</span>
                      </div>
                      <div className="flex items-center gap-1">
                        <span className="font-medium">Tipo:</span>
                        <span>{ticket.tipoFalla} - {ticket.tipoEquipo}</span>
                      </div>
                      <div className="flex items-center gap-1">
                        <span className="font-medium">Equipos:</span>
                        <span>{ticket.cantidadEquipos}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-4 mt-2 text-xs text-gray-500 dark:text-gray-400">
                      <div className="flex items-center gap-1">
                        <Calendar className="w-3 h-3" />
                        {formatearFechaHoraOGuion(ticket.createdAt)}
                      </div>
                      <div>
                        Reportado por: {ticket.reportadoPor}
                      </div>
                    </div>
                    {ticket.tipo !== "MANTENCION" && <div className="mt-2"><TomadoPor nombre={ticket.asignadoANombre} compacto ocultarSinTomar={esTicketCerrado(ticket.estado)} /></div>}
                  </div>

                  <span className={`px-3 py-1 rounded-full text-sm font-medium whitespace-nowrap ${getEstadoBadge(ticket.estado)}`}>
                    {etiquetaEstado(ticket.estado, ticket.tipo)}
                  </span>
                </div>
              </Link>
            ))}
          </div>

          {/* Paginación */}
          <Pagination
            currentPage={currentPage}
            totalPages={totalPages}
            onPageChange={setCurrentPage}
            totalItems={totalItems}
            itemsPerPage={itemsPerPage}
            className="pt-4"
          />
        </div>
      )}
    </div>
  );
}
