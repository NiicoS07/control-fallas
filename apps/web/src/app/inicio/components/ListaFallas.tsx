"use client";
import { apiFetch } from "@/lib/api/client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useRealtimeSync } from "@/hooks/useRealtimeSync";
import { AlertCircle, Loader2, RefreshCw } from "lucide-react";
import { Pagination, usePagination } from "@/app/components/Pagination";
import {
  PRIORIDAD_LABEL,
  PrioridadBadge,
  TIPO_REPORTE_LABEL,
  TipoReporteBadge,
} from "@/components/ui/ClasificacionTicket";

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
  createdAt: Date;
  reportadoPor: string;
}

export default function ListaFallas({ title }: ListaFallasProps = {}) {
  const router = useRouter();
  const [fallas, setFallas] = useState<Ticket[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Filtros por clasificación (RF039 / RF043). Cadena vacía = sin filtrar.
  const [filtroTipo, setFiltroTipo] = useState("");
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
      if (filtroTipo) params.set('tipo', filtroTipo);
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
    } catch (err: any) {
      console.error('❌ Error al cargar fallas recientes:', err);
      setError(err.message || 'Error al cargar las fallas');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  // Cargar fallas al montar y cada vez que cambia un filtro
  useEffect(() => {
    fetchFallas();
  }, [filtroTipo, filtroPrioridad]);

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
  const {
    currentPage,
    setCurrentPage,
    totalPages,
    paginatedItems: fallasPaginadas,
    itemsPerPage,
    totalItems,
  } = usePagination(fallas, 10); // 10 items por página

  const selectFiltro =
    "rounded-lg border border-gray-300 dark:border-zinc-600 bg-white dark:bg-zinc-900 px-2 py-1 text-xs text-gray-700 dark:text-gray-200 focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]";

  // La barra de filtros se renderiza siempre, también cuando el resultado
  // viene vacío: si no, un filtro sin resultados dejaría al usuario sin forma
  // de quitarlo.
  const cabecera = (
    <div className="flex flex-wrap items-center justify-between gap-2">
      {title && (
        <h3 className="text-base font-semibold text-gray-900 dark:text-gray-100">{title}</h3>
      )}
      <div className="flex flex-1 flex-wrap items-center justify-end gap-2">
        <select
          value={filtroTipo}
          onChange={(e) => setFiltroTipo(e.target.value)}
          aria-label="Filtrar por tipo de reporte"
          className={selectFiltro}
        >
          <option value="">Todo tipo</option>
          <option value="FALLA">{TIPO_REPORTE_LABEL.FALLA}</option>
          <option value="MANTENCION">{TIPO_REPORTE_LABEL.MANTENCION}</option>
        </select>
        <select
          value={filtroPrioridad}
          onChange={(e) => setFiltroPrioridad(e.target.value)}
          aria-label="Filtrar por prioridad"
          className={selectFiltro}
        >
          <option value="">Toda prioridad</option>
          <option value="ALTA">{PRIORIDAD_LABEL.ALTA}</option>
          <option value="MEDIA">{PRIORIDAD_LABEL.MEDIA}</option>
          <option value="BAJA">{PRIORIDAD_LABEL.BAJA}</option>
        </select>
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

  const hayFiltro = !!filtroTipo || !!filtroPrioridad;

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
        <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 p-6 rounded-lg shadow text-center text-gray-500 dark:text-gray-300">
          <p>
            {hayFiltro
              ? 'No hay reportes recientes con los filtros aplicados.'
              : 'No hay fallas recientes registradas.'}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {cabecera}

      <ul className="divide-y divide-gray-200 dark:divide-zinc-700 text-sm">
        {fallasPaginadas.map((f) => {
          const esReporteGrupo = f.cantidadEquipos > 1;

          return (
            <li
              key={f.id}
              onClick={() => router.push(`/tickets/${f.id}`)}
              className="py-1.5 px-2 cursor-pointer hover:bg-gray-50 dark:hover:bg-zinc-800/80 transition-colors rounded-md"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex-1 min-w-0">
                  {esReporteGrupo ? (
                    // Reporte de grupo: Título personalizado, Laboratorio, Cantidad
                    <>
                      <p className="font-medium text-sm text-gray-900 dark:text-gray-100 truncate">
                        {f.titulo || `Fallas en ${f.laboratorio}`}
                      </p>
                      <p className="text-xs text-gray-500 dark:text-gray-400 truncate">
                        {f.laboratorio}
                      </p>
                      <p className="text-xs text-gray-400 dark:text-gray-500">
                        {f.cantidadEquipos} equipos
                      </p>
                    </>
                  ) : (
                    // Reporte individual: Título auto-generado, Tipo de falla
                    <>
                      <p className="font-medium text-sm text-gray-900 dark:text-gray-100 truncate">
                        {f.titulo || `${f.tipoFalla} - ${f.tipoEquipo}`}
                      </p>
                      <p className="text-xs text-gray-500 dark:text-gray-400 truncate">
                        {f.tipoFalla}
                      </p>
                    </>
                  )}
                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
                    <TipoReporteBadge tipo={f.tipo} />
                    <PrioridadBadge prioridad={f.prioridad} />
                  </div>
                </div>
                <span
                  className={`text-xs px-1.5 py-0.5 rounded-full whitespace-nowrap ${
                    f.estado === 'PENDIENTE'
                      ? 'bg-gray-100 text-gray-800 dark:bg-zinc-700 dark:text-gray-200'
                      : f.estado === 'EN_REVISION'
                      ? 'bg-blue-100 text-blue-800 dark:bg-blue-500/20 dark:text-blue-200'
                      : f.estado === 'REPARADO'
                      ? 'bg-green-100 text-green-800 dark:bg-green-500/20 dark:text-green-200'
                      : f.estado === 'CERRADO'
                      ? 'bg-green-100 text-green-800 dark:bg-green-500/20 dark:text-green-200'
                      : f.estado === 'CANCELADO'
                      ? 'bg-red-100 text-red-800 dark:bg-red-500/20 dark:text-red-200'
                      : 'bg-gray-100 text-gray-800 dark:bg-zinc-700 dark:text-gray-200'
                  }`}
                >
                  {f.estado}
                </span>
              </div>
            </li>
          );
        })}
      </ul>

      {/* Paginación */}
      <Pagination
        currentPage={currentPage}
        totalPages={totalPages}
        onPageChange={setCurrentPage}
        totalItems={totalItems}
        itemsPerPage={itemsPerPage}
        className="pt-2 border-t border-gray-200 dark:border-zinc-700"
      />
    </div>
  );
}
