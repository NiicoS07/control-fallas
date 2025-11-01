"use client";

import { useEffect, useState } from "react";
import {
  BarChart3,
  TrendingUp,
  AlertCircle,
  CheckCircle,
  Clock,
  Loader2
} from "lucide-react";

interface EstadisticasData {
  totalTickets: number;
  ticketsPendientes: number;
  ticketsEnRevision: number;
  ticketsReparados: number;
  ticketsCerrados: number;
  ticketsCancelados: number;
  equiposConFalla: number;
  promedioDiasResolucion: number;
}

export default function EstadisticasPage() {
  const [stats, setStats] = useState<EstadisticasData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function fetchEstadisticas() {
      try {
        setLoading(true);
        setError(null);

        const response = await fetch('/api/tickets', { cache: 'no-store' });

        if (!response.ok) {
          throw new Error('Error al cargar estadísticas');
        }

        const tickets = await response.json();

        // Calcular estadísticas
        const totalTickets = tickets.length;
        const ticketsPendientes = tickets.filter((t: any) => t.estado === 'PENDIENTE').length;
        const ticketsEnRevision = tickets.filter((t: any) => t.estado === 'EN_REVISION').length;
        const ticketsReparados = tickets.filter((t: any) => t.estado === 'REPARADO').length;
        const ticketsCerrados = tickets.filter((t: any) => t.estado === 'CERRADO').length;
        const ticketsCancelados = tickets.filter((t: any) => t.estado === 'CANCELADO').length;

        // Contar equipos únicos con falla
        const equiposSet = new Set();
        tickets.forEach((ticket: any) => {
          ticket.itemsEquipo?.forEach((item: any) => {
            equiposSet.add(item.equipoId);
          });
        });
        const equiposConFalla = equiposSet.size;

        // Calcular promedio de días de resolución (solo tickets cerrados/reparados)
        const ticketsResueltos = tickets.filter((t: any) =>
          t.estado === 'CERRADO' || t.estado === 'REPARADO'
        );

        let promedioDiasResolucion = 0;
        if (ticketsResueltos.length > 0) {
          const totalDias = ticketsResueltos.reduce((acc: number, ticket: any) => {
            const fechaInicio = new Date(ticket.fechaReporte);
            const fechaFin = ticket.fechaCierre ? new Date(ticket.fechaCierre) : new Date();
            const dias = Math.floor((fechaFin.getTime() - fechaInicio.getTime()) / (1000 * 60 * 60 * 24));
            return acc + dias;
          }, 0);
          promedioDiasResolucion = Math.round(totalDias / ticketsResueltos.length);
        }

        setStats({
          totalTickets,
          ticketsPendientes,
          ticketsEnRevision,
          ticketsReparados,
          ticketsCerrados,
          ticketsCancelados,
          equiposConFalla,
          promedioDiasResolucion,
        });
      } catch (err: any) {
        console.error('Error al cargar estadísticas:', err);
        setError(err.message || 'Error al cargar las estadísticas');
      } finally {
        setLoading(false);
      }
    }

    fetchEstadisticas();
  }, []);

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <Loader2 className="w-8 h-8 animate-spin text-red-600 dark:text-red-400" />
      </div>
    );
  }

  if (error || !stats) {
    return (
      <div className="max-w-4xl mx-auto">
        <div className="bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-900/40 rounded-lg p-6 text-center">
          <AlertCircle className="w-12 h-12 text-red-600 dark:text-red-300 mx-auto mb-4" />
          <p className="text-red-800 dark:text-red-200">{error || 'Error al cargar estadísticas'}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto">
      <div className="mb-6">
        <h1 className="text-3xl font-bold text-gray-900 dark:text-white mb-2">
          Estadísticas del Sistema
        </h1>
        <p className="text-gray-600 dark:text-gray-400">
          Vista general del estado de tickets y equipos
        </p>
      </div>

      {/* Tarjetas de estadísticas principales */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        {/* Total Tickets */}
        <div className="bg-white dark:bg-zinc-800 border border-gray-200 dark:border-zinc-700 rounded-lg shadow-sm p-6">
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-sm font-medium text-gray-600 dark:text-gray-400">
              Total Tickets
            </h3>
            <BarChart3 className="w-5 h-5 text-blue-600 dark:text-blue-400" />
          </div>
          <p className="text-3xl font-bold text-gray-900 dark:text-white">
            {stats.totalTickets}
          </p>
        </div>

        {/* Pendientes */}
        <div className="bg-white dark:bg-zinc-800 border border-gray-200 dark:border-zinc-700 rounded-lg shadow-sm p-6">
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-sm font-medium text-gray-600 dark:text-gray-400">
              Pendientes
            </h3>
            <Clock className="w-5 h-5 text-gray-600 dark:text-gray-400" />
          </div>
          <p className="text-3xl font-bold text-gray-900 dark:text-white">
            {stats.ticketsPendientes}
          </p>
        </div>

        {/* En Revisión */}
        <div className="bg-white dark:bg-zinc-800 border border-gray-200 dark:border-zinc-700 rounded-lg shadow-sm p-6">
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-sm font-medium text-gray-600 dark:text-gray-400">
              En Revisión
            </h3>
            <AlertCircle className="w-5 h-5 text-blue-600 dark:text-blue-400" />
          </div>
          <p className="text-3xl font-bold text-gray-900 dark:text-white">
            {stats.ticketsEnRevision}
          </p>
        </div>

        {/* Resueltos */}
        <div className="bg-white dark:bg-zinc-800 border border-gray-200 dark:border-zinc-700 rounded-lg shadow-sm p-6">
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-sm font-medium text-gray-600 dark:text-gray-400">
              Resueltos
            </h3>
            <CheckCircle className="w-5 h-5 text-green-600 dark:text-green-400" />
          </div>
          <p className="text-3xl font-bold text-gray-900 dark:text-white">
            {stats.ticketsReparados + stats.ticketsCerrados}
          </p>
        </div>
      </div>

      {/* Tarjetas secundarias */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Equipos con Falla */}
        <div className="bg-white dark:bg-zinc-800 border border-gray-200 dark:border-zinc-700 rounded-lg shadow-sm p-6">
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-sm font-medium text-gray-600 dark:text-gray-400">
              Equipos con Falla
            </h3>
            <TrendingUp className="w-5 h-5 text-orange-600 dark:text-orange-400" />
          </div>
          <p className="text-3xl font-bold text-gray-900 dark:text-white">
            {stats.equiposConFalla}
          </p>
        </div>

        {/* Tiempo Promedio de Resolución */}
        <div className="bg-white dark:bg-zinc-800 border border-gray-200 dark:border-zinc-700 rounded-lg shadow-sm p-6">
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-sm font-medium text-gray-600 dark:text-gray-400">
              Promedio Resolución
            </h3>
            <Clock className="w-5 h-5 text-purple-600 dark:text-purple-400" />
          </div>
          <p className="text-3xl font-bold text-gray-900 dark:text-white">
            {stats.promedioDiasResolucion}
            <span className="text-lg font-normal text-gray-600 dark:text-gray-400 ml-1">
              días
            </span>
          </p>
        </div>

        {/* Cancelados */}
        <div className="bg-white dark:bg-zinc-800 border border-gray-200 dark:border-zinc-700 rounded-lg shadow-sm p-6">
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-sm font-medium text-gray-600 dark:text-gray-400">
              Cancelados
            </h3>
            <AlertCircle className="w-5 h-5 text-red-600 dark:text-red-400" />
          </div>
          <p className="text-3xl font-bold text-gray-900 dark:text-white">
            {stats.ticketsCancelados}
          </p>
        </div>
      </div>

      {/* Distribución de estados */}
      <div className="mt-6 bg-white dark:bg-zinc-800 border border-gray-200 dark:border-zinc-700 rounded-lg shadow-sm p-6">
        <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
          Distribución de Estados
        </h3>
        <div className="space-y-3">
          {[
            { label: 'Pendientes', value: stats.ticketsPendientes, color: 'bg-gray-500' },
            { label: 'En Revisión', value: stats.ticketsEnRevision, color: 'bg-blue-500' },
            { label: 'Reparados', value: stats.ticketsReparados, color: 'bg-green-500' },
            { label: 'Cerrados', value: stats.ticketsCerrados, color: 'bg-green-600' },
            { label: 'Cancelados', value: stats.ticketsCancelados, color: 'bg-red-500' },
          ].map((item) => {
            const percentage = stats.totalTickets > 0
              ? Math.round((item.value / stats.totalTickets) * 100)
              : 0;

            return (
              <div key={item.label}>
                <div className="flex items-center justify-between mb-1">
                  <span className="text-sm font-medium text-gray-700 dark:text-gray-300">
                    {item.label}
                  </span>
                  <span className="text-sm text-gray-600 dark:text-gray-400">
                    {item.value} ({percentage}%)
                  </span>
                </div>
                <div className="w-full bg-gray-200 dark:bg-zinc-700 rounded-full h-2">
                  <div
                    className={`${item.color} h-2 rounded-full transition-all duration-300`}
                    style={{ width: `${percentage}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
