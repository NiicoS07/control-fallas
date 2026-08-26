"use client";
import { apiFetch } from "@/lib/api/client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useRealtimeSync } from "@/hooks/useRealtimeSync";
import { AlertCircle, Loader2, RefreshCw } from "lucide-react";
import { Pagination, usePagination } from "@/app/components/Pagination";

interface ListaFallasProps {
  title?: string;
}

interface Ticket {
  id: number;
  titulo: string | null;
  descripcion: string | null;
  estado: string;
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
      const timestamp = new Date().getTime();
      const url = `/api/tickets/recientes?t=${timestamp}`;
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

  // Cargar fallas al montar
  useEffect(() => {
    fetchFallas();
  }, []);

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

  if (loading) {
    return (
      <div className="flex items-center justify-center py-8">
        <Loader2 className="w-6 h-6 animate-spin text-gray-400 dark:text-gray-500" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-900/40 rounded-lg p-4 text-center">
        <AlertCircle className="w-5 h-5 text-red-600 dark:text-red-300 mx-auto mb-2" />
        <p className="text-sm text-red-800 dark:text-red-200">{error}</p>
      </div>
    );
  }

  if (fallas.length === 0) {
    return (
      <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 p-6 rounded-lg shadow text-center text-gray-500 dark:text-gray-300">
        <p>No hay fallas recientes registradas.</p>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {/* Botón de refresh */}
      <div className="flex items-center justify-between gap-2">
        {title && (
          <h3 className="text-base font-semibold text-gray-900 dark:text-gray-100">{title}</h3>
        )}
        <div className="flex justify-end flex-1">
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
