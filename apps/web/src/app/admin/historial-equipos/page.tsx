"use client";
import { etiquetaEstado, etiquetaAccionEquipo } from "@/lib/estados/presentacion";
import { apiFetch } from "@/lib/api/client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Monitor, Search, RefreshCcw, ExternalLink, Activity, Clock, AlertCircle } from "lucide-react";
import { Pagination, usePagination } from "@/app/components/Pagination";
import FiltroUbicacionEquipos from "@/components/equipos/FiltroUbicacionEquipos";
import { usePisosUbicacion } from "@/hooks/usePisosUbicacion";
import { SIN_FILTRO_UBICACION, coincideUbicacion, type FiltroUbicacion } from "@/lib/equipos/ubicacion";
import { formatearFechaHoraOGuion } from "@/lib/fechas";
import { SkeletonTable } from "@/components/ui/Skeleton";

type Equipo = {
  id: number;
  codigoQR?: string | null;
  estadoOperativo: string;
  estadoTecnico: string;
  rol?: string | null;
  tipo: { nombre: string };
  marca?: { nombre: string } | null;
  modelo?: { nombre: string } | null;
  laboratorio?: { id: number; nombre: string; numero?: string } | null;
  aula?: { id: number; nombre: string; numero?: string } | null;
  credencialDocente?: { username: string; descripcion?: string } | null;
  historial: Array<{ id: number; accion: string; createdAt: string }>;
  estadisticas: {
    /** Eventos del equipo más sus mantenciones, igual que el detalle (RF033). */
    totalHistorial: number;
    totalEventos: number;
    totalMantenciones: number;
    ultimaAccion?: string;
    ultimaFecha?: string;
    ticketsTotal: number;
    ticketsAbiertos: number;
  };
};

const ESTADOS_TECNICOS: Record<string, { label: string; color: string }> = {
  OK: { label: "OK", color: "bg-green-100 text-green-800 border-green-200" },
  FALLA_REPORTADA: { label: "Falla Reportada", color: "bg-red-100 text-red-800 border-red-200" },
  EN_REPARACION: { label: "En Reparación", color: "bg-yellow-100 text-yellow-800 border-yellow-200" },
  REPARADO: { label: "Reparado", color: "bg-teal-100 text-teal-800 border-teal-200" },
};

const ESTADOS_OPERATIVOS: Record<string, { label: string; color: string }> = {
  ACTIVO: { label: "Activo", color: "bg-green-100 text-green-800 border-green-200" },
  INACTIVO: { label: "Inactivo", color: "bg-blue-100 text-blue-800 border-blue-200" },
  DADO_BAJA: { label: "Dado de Baja", color: "bg-gray-100 text-gray-800 border-gray-200" },
};

export default function HistorialEquiposPage() {
  const [equipos, setEquipos] = useState<Equipo[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState("");
  const [estadoFilter, setEstadoFilter] = useState<string>("TODOS");
  const [ubicacion, setUbicacion] = useState<FiltroUbicacion>(SIN_FILTRO_UBICACION);
  const pisos = usePisosUbicacion();

  useEffect(() => {
    fetchEquipos();
  }, []);

  async function fetchEquipos() {
    try {
      setLoading(true);
      const res = await apiFetch("/api/equipos-historial");
      if (res.ok) {
        const data = await res.json();
        setEquipos(data);
      }
    } catch (error) {
      console.error("Error al cargar equipos:", error);
    } finally {
      setLoading(false);
    }
  }

  const equiposFiltrados = equipos.filter((equipo) => {
    const matchSearch =
      !searchTerm ||
      equipo.tipo.nombre.toLowerCase().includes(searchTerm.toLowerCase()) ||
      equipo.codigoQR?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      equipo.marca?.nombre?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      equipo.modelo?.nombre?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      equipo.laboratorio?.nombre.toLowerCase().includes(searchTerm.toLowerCase()) ||
      equipo.aula?.nombre.toLowerCase().includes(searchTerm.toLowerCase());

    const matchEstado = estadoFilter === "TODOS" || equipo.estadoTecnico === estadoFilter || equipo.estadoOperativo === estadoFilter;

    const matchUbicacion = coincideUbicacion(equipo, ubicacion, pisos);

    return matchSearch && matchEstado && matchUbicacion;
  });

  // Paginación usando el hook personalizado - DEBE estar antes de los returns condicionales
  const {
    currentPage,
    setCurrentPage,
    totalPages,
    paginatedItems: equiposPaginados,
    resetPage,
    itemsPerPage,
    totalItems,
  } = usePagination(equiposFiltrados, 10); // 10 items por página

  // Resetear a página 0 cuando cambien los filtros
  useEffect(() => {
    resetPage();
  }, [searchTerm, estadoFilter, ubicacion, resetPage]);

  const formatFecha = formatearFechaHoraOGuion;

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-zinc-900 px-4 pb-8">
      <div className="max-w-7xl mx-auto">
        {/* Header */}
        <div className="mb-6">
          <div className="flex items-center gap-3 mb-2">
            <div className="p-2 bg-[var(--brand-primary)]/10 rounded-lg">
              <Monitor className="w-6 h-6 text-[var(--brand-primary)]" />
            </div>
            <div>
              <h1 className="text-2xl font-bold text-gray-900 dark:text-white">
                Historial de Equipos
              </h1>
              <p className="text-sm text-gray-600 dark:text-gray-400">
                Equipos que han tenido fallas o cambios de estado
              </p>
            </div>
          </div>
        </div>

        {/* Filters */}
        <div className="bg-white dark:bg-zinc-800 rounded-lg shadow-sm border border-gray-200 dark:border-zinc-700 p-4 mb-6">
          <div className="flex flex-col md:flex-row gap-4">
            {/* Search */}
            <div className="flex-1">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                <input
                  type="text"
                  placeholder="Buscar por tipo, código QR, marca, modelo, ubicación..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full pl-10 pr-4 py-2 border border-gray-300 dark:border-zinc-600 rounded-lg focus:ring-2 focus:ring-[var(--brand-primary)] focus:border-transparent dark:bg-zinc-700 dark:text-white"
                />
              </div>
            </div>

            {/* Estado Filter */}
            <div className="md:w-48">
              <select
                value={estadoFilter}
                onChange={(e) => setEstadoFilter(e.target.value)}
                className="w-full px-3 py-2 border border-gray-300 dark:border-zinc-600 rounded-lg focus:ring-2 focus:ring-[var(--brand-primary)] focus:border-transparent dark:bg-zinc-700 dark:text-white"
              >
                <option value="TODOS">Todos los estados</option>
                <optgroup label="Estados Técnicos">
                  {Object.entries(ESTADOS_TECNICOS).map(([key, { label }]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Estados Operativos">
                  {Object.entries(ESTADOS_OPERATIVOS).map(([key, { label }]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </optgroup>
              </select>
            </div>

            {/* Ubicación: piso y sala */}
            <FiltroUbicacionEquipos pisos={pisos} valor={ubicacion} onChange={setUbicacion} />

            {/* Refresh Button */}
            <button
              onClick={fetchEquipos}
              disabled={loading}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 bg-[var(--theme-button-primary-bg)] hover:bg-[var(--theme-button-primary-hover-bg)] text-[var(--theme-button-primary-text)] rounded-lg transition-colors disabled:opacity-50"
            >
              <RefreshCcw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
              Actualizar
            </button>
          </div>

          {/* Stats */}
          <div className="mt-4 pt-4 border-t border-gray-200 dark:border-zinc-700 flex flex-wrap gap-4 text-sm">
            <div className="flex items-center gap-2">
              <span className="text-gray-600 dark:text-gray-400">Total:</span>
              <span className="font-semibold text-gray-900 dark:text-white">{equiposFiltrados.length}</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-gray-600 dark:text-gray-400">Con tickets abiertos:</span>
              <span className="font-semibold text-yellow-600 dark:text-yellow-400">
                {equiposFiltrados.filter((e) => e.estadisticas.ticketsAbiertos > 0).length}
              </span>
            </div>
          </div>
        </div>

        {/* Table */}
        {loading ? (
          <SkeletonTable rows={7} columns={5} />
        ) : equiposFiltrados.length === 0 ? (
          <div className="bg-white dark:bg-zinc-800 rounded-lg shadow-sm border border-gray-200 dark:border-zinc-700 p-12 text-center">
            <AlertCircle className="w-12 h-12 text-gray-400 mx-auto mb-4" />
            <p className="text-gray-600 dark:text-gray-400">
              No se encontraron equipos con historial
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Vista móvil - Cards */}
            <div className="md:hidden space-y-3">
              {equiposPaginados.map((equipo) => (
                <div
                  key={equipo.id}
                  className="bg-white dark:bg-zinc-800 rounded-lg p-4 border border-gray-200 dark:border-zinc-700 shadow-sm"
                >
                  <div className="space-y-3">
                    {/* Equipo */}
                    <div>
                      <p className="text-xs text-gray-500 dark:text-gray-400 font-medium mb-1">Equipo</p>
                      <p className="text-sm font-semibold text-gray-900 dark:text-white">
                        {equipo.tipo.nombre}
                      </p>
                      {equipo.codigoQR && (
                        <p className="text-xs text-gray-500 dark:text-gray-400">
                          QR: {equipo.codigoQR}
                        </p>
                      )}
                      {(equipo.marca || equipo.modelo) && (
                        <p className="text-xs text-gray-500 dark:text-gray-400">
                          {equipo.marca?.nombre} {equipo.modelo?.nombre}
                        </p>
                      )}
                    </div>

                    {/* Ubicación y Estados */}
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <p className="text-xs text-gray-500 dark:text-gray-400 font-medium mb-1">Ubicación</p>
                        <p className="text-sm text-gray-900 dark:text-white">
                          {equipo.laboratorio?.nombre || equipo.aula?.nombre || "Sin ubicación"}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-gray-500 dark:text-gray-400 font-medium mb-1">Estados</p>
                        <div className="flex flex-col gap-1">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border ${
                              ESTADOS_OPERATIVOS[equipo.estadoOperativo]?.color || ESTADOS_OPERATIVOS.INACTIVO.color
                            }`}
                          >
                            {etiquetaEstado(equipo.estadoOperativo)}
                          </span>
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border ${
                              ESTADOS_TECNICOS[equipo.estadoTecnico]?.color || ESTADOS_TECNICOS.OK.color
                            }`}
                          >
                            {etiquetaEstado(equipo.estadoTecnico)}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Última Actividad */}
                    <div>
                      <p className="text-xs text-gray-500 dark:text-gray-400 font-medium mb-1">Última Actividad</p>
                      {equipo.estadisticas.ultimaAccion && (
                        <p className="text-sm text-gray-900 dark:text-white font-medium">
                          {etiquetaAccionEquipo(equipo.estadisticas.ultimaAccion)}
                        </p>
                      )}
                      <p className="text-xs text-gray-500 dark:text-gray-400 flex items-center gap-1 mt-1">
                        <Clock className="w-3 h-3" />
                        {formatFecha(equipo.estadisticas.ultimaFecha)}
                      </p>
                    </div>

                    {/* Historial y Tickets */}
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <p className="text-xs text-gray-500 dark:text-gray-400 font-medium mb-1">Historial</p>
                        <p className="text-sm text-gray-900 dark:text-white flex items-center gap-1">
                          <Activity className="w-4 h-4 text-gray-400" />
                          {equipo.estadisticas.totalHistorial} eventos
                        </p>
                        {equipo.estadisticas.totalMantenciones > 0 && (
                          <p className="text-xs text-sky-600 dark:text-sky-400">
                            {equipo.estadisticas.totalMantenciones} mantención(es)
                          </p>
                        )}
                      </div>
                      <div>
                        <p className="text-xs text-gray-500 dark:text-gray-400 font-medium mb-1">Tickets</p>
                        <p className="text-sm text-gray-900 dark:text-white">
                          {equipo.estadisticas.ticketsTotal} total
                        </p>
                        {equipo.estadisticas.ticketsAbiertos > 0 && (
                          <p className="text-xs text-yellow-600 dark:text-yellow-400 font-medium">
                            {equipo.estadisticas.ticketsAbiertos} abiertos
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Botón Ver Detalle */}
                    <div className="pt-3 border-t border-gray-200 dark:border-zinc-700">
                      <Link
                        href={`/admin/equipos/detalle/${equipo.id}`}
                        className="w-full flex items-center justify-center gap-1.5 px-3 py-2 text-sm font-medium bg-[var(--theme-button-primary-bg)] hover:bg-[var(--theme-button-primary-hover-bg)] text-[var(--theme-button-primary-text)] rounded-lg transition-colors"
                      >
                        Ver Detalle
                        <ExternalLink className="w-3.5 h-3.5" />
                      </Link>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Vista desktop/tablet - Tabla */}
            <div className="hidden md:block bg-white dark:bg-zinc-800 rounded-lg shadow-sm border border-gray-200 dark:border-zinc-700 overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead className="bg-gray-50 dark:bg-zinc-700">
                    <tr>
                      <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                        Equipo
                      </th>
                      <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                        Ubicación
                      </th>
                      <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                        Estado Actual
                      </th>
                      <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                        Última Actividad
                      </th>
                      <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                        Historial
                      </th>
                      <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                        Tickets
                      </th>
                      <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                        Acciones
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200 dark:divide-zinc-700">
                    {equiposPaginados.map((equipo) => (
                    <tr
                      key={equipo.id}
                      className="hover:bg-gray-50 dark:hover:bg-zinc-700/50 transition-colors"
                    >
                      {/* Equipo */}
                      <td className="px-4 py-4">
                        <div>
                          <Link href={`/equipos/detalle/${equipo.id}`} aria-label={`Ver detalle de equipo ${equipo.codigoQR ?? equipo.tipo.nombre}`} className="font-medium text-gray-900 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)] dark:text-white">
                            {equipo.tipo.nombre}
                          </Link>
                          {equipo.codigoQR && (
                            <div className="text-xs text-gray-500 dark:text-gray-400">
                              QR: {equipo.codigoQR}
                            </div>
                          )}
                          {(equipo.marca || equipo.modelo) && (
                            <div className="text-xs text-gray-500 dark:text-gray-400">
                              {equipo.marca?.nombre} {equipo.modelo?.nombre}
                            </div>
                          )}
                        </div>
                      </td>

                      {/* Ubicación */}
                      <td className="px-4 py-4">
                        <div className="text-sm text-gray-900 dark:text-white">
                          {equipo.laboratorio?.nombre || equipo.aula?.nombre || (
                            <span className="text-gray-400">Sin ubicación</span>
                          )}
                        </div>
                      </td>

                      {/* Estado */}
                      <td className="px-4 py-4">
                        <div className="flex flex-col gap-1">
                          <span
                            className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border ${
                              ESTADOS_OPERATIVOS[equipo.estadoOperativo]?.color || ESTADOS_OPERATIVOS.INACTIVO.color
                            }`}
                          >
                            {etiquetaEstado(equipo.estadoOperativo)}
                          </span>
                          <span
                            className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border ${
                              ESTADOS_TECNICOS[equipo.estadoTecnico]?.color || ESTADOS_TECNICOS.OK.color
                            }`}
                          >
                            {etiquetaEstado(equipo.estadoTecnico)}
                          </span>
                        </div>
                      </td>

                      {/* Última Actividad */}
                      <td className="px-4 py-4">
                        <div className="text-sm">
                          {equipo.estadisticas.ultimaAccion && (
                            <div className="text-gray-900 dark:text-white font-medium">
                              {etiquetaAccionEquipo(equipo.estadisticas.ultimaAccion)}
                            </div>
                          )}
                          <div className="text-xs text-gray-500 dark:text-gray-400 flex items-center gap-1 mt-1">
                            <Clock className="w-3 h-3" />
                            {formatFecha(equipo.estadisticas.ultimaFecha)}
                          </div>
                        </div>
                      </td>

                      {/* Historial */}
                      <td className="px-4 py-4">
                        <div className="flex items-center gap-1 text-sm text-gray-900 dark:text-white">
                          <Activity className="w-4 h-4 text-gray-400" />
                          {equipo.estadisticas.totalHistorial} eventos
                        </div>
                        {equipo.estadisticas.totalMantenciones > 0 && (
                          <div className="text-xs text-sky-600 dark:text-sky-400">
                            {equipo.estadisticas.totalMantenciones} mantención(es)
                          </div>
                        )}
                      </td>

                      {/* Tickets */}
                      <td className="px-4 py-4">
                        <div className="text-sm">
                          <div className="text-gray-900 dark:text-white">
                            {equipo.estadisticas.ticketsTotal} total
                          </div>
                          {equipo.estadisticas.ticketsAbiertos > 0 && (
                            <div className="text-xs text-yellow-600 dark:text-yellow-400 font-medium">
                              {equipo.estadisticas.ticketsAbiertos} abiertos
                            </div>
                          )}
                        </div>
                      </td>

                      {/* Acciones */}
                      <td className="px-4 py-4 text-right">
                        <Link
                          href={`/admin/equipos/detalle/${equipo.id}`}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium text-[var(--brand-primary)] hover:text-[var(--brand-accent)] dark:text-red-400 dark:hover:text-[var(--brand-accent)] hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg transition-colors"
                        >
                          Ver Detalle
                          <ExternalLink className="w-3.5 h-3.5" />
                        </Link>
                      </td>
                    </tr>
                  ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Paginación */}
            <Pagination
              currentPage={currentPage}
              totalPages={totalPages}
              onPageChange={setCurrentPage}
              totalItems={totalItems}
              itemsPerPage={itemsPerPage}
              className="bg-white dark:bg-zinc-800 rounded-lg shadow-sm border border-gray-200 dark:border-zinc-700 p-4"
            />
          </div>
        )}
      </div>
    </div>
  );
}
