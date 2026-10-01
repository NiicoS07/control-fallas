"use client";
import { apiFetch } from "@/lib/api/client";

import { useEffect, useState } from "react";
import {
  ScrollText,
  Filter,
  Calendar,
  User,
  FileText,
  Search,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Download,
  RefreshCw
} from "lucide-react";

interface AuditLog {
  id: number;
  accion: string;
  entidad: string;
  entidadId: string | null;
  usuarioId: string | null;
  usuarioNombre: string | null;
  usuarioTipo: string | null;
  descripcion: string;
  metadata: any;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
}

export default function AuditoriaPage() {
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filtros
  const [filtroAccion, setFiltroAccion] = useState("");
  const [filtroEntidad, setFiltroEntidad] = useState("");
  const [filtroUsuario, setFiltroUsuario] = useState("");
  const [filtroFechaInicio, setFiltroFechaInicio] = useState("");
  const [filtroFechaFin, setFiltroFechaFin] = useState("");

  // Paginación
  const [paginaActual, setPaginaActual] = useState(1);
  const [totalPaginas, setTotalPaginas] = useState(1);
  const itemsPorPagina = 15;
  const [logsCache, setLogsCache] = useState<Record<number, AuditLog[]>>({});

  const fetchLogs = async (page: number, { prefetch = false } = {}) => {
    try {
      if (!prefetch) {
        setLoading(true);
        setError(null);
      }

      const params = new URLSearchParams({
        pagina: page.toString(),
        limite: itemsPorPagina.toString(),
      });

      if (filtroAccion) params.append("accion", filtroAccion);
      if (filtroEntidad) params.append("entidad", filtroEntidad);
      if (filtroUsuario) params.append("usuario", filtroUsuario);
      if (filtroFechaInicio) params.append("fechaInicio", filtroFechaInicio);
      if (filtroFechaFin) params.append("fechaFin", filtroFechaFin);

      const response = await apiFetch(`/api/auditoria?${params.toString()}`);

      if (!response.ok) {
        throw new Error("Error al cargar los registros de auditoría");
      }

      const payload = await response.json();
      const data = payload;
      setLogsCache((prev) => ({ ...prev, [page]: data.logs }));
      setTotalPaginas(data.totalPaginas);

      if (!prefetch) {
        setLogs(data.logs);
      }

      // Prefetch siguientes dos páginas si existen y no están en cache
      const siguientes = [page + 1, page + 2].filter((p) => p <= data.totalPaginas && !logsCache[p]);
      if (siguientes.length) {
        siguientes.forEach((p) => fetchLogs(p, { prefetch: true }));
      }
    } catch (err: any) {
      console.error("Error al cargar auditoría:", err);
      setError(err.message || "Error al cargar los registros");
    } finally {
      if (!prefetch) {
        setLoading(false);
      }
    }
  };

  // Limpiar cache al cambiar filtros
  useEffect(() => {
    setLogsCache({});
    setLogs([]);
    setTotalPaginas(1);
  }, [filtroAccion, filtroEntidad, filtroUsuario, filtroFechaInicio, filtroFechaFin]);

  useEffect(() => {
    if (logsCache[paginaActual]) {
      setLogs(logsCache[paginaActual]);
      // Aun así prefetch siguientes páginas con el total conocido
      const total = totalPaginas;
      if (total) {
        const siguientes = [paginaActual + 1, paginaActual + 2].filter((p) => p <= total && !logsCache[p]);
        if (siguientes.length) {
          siguientes.forEach((p) => fetchLogs(p, { prefetch: true }));
        }
      }
      return;
    }
    fetchLogs(paginaActual);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paginaActual, filtroAccion, filtroEntidad, filtroUsuario, filtroFechaInicio, filtroFechaFin]);

  const handleLimpiarFiltros = () => {
    setFiltroAccion("");
    setFiltroEntidad("");
    setFiltroUsuario("");
    setFiltroFechaInicio("");
    setFiltroFechaFin("");
    setPaginaActual(1);
  };

  const getAccionColor = (accion: string) => {
    switch (accion.toUpperCase()) {
      case "CREAR":
        return "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300";
      case "ACTUALIZAR":
      case "MODIFICAR":
        return "bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300";
      case "ELIMINAR":
        return "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300";
      case "LOGIN":
        return "bg-purple-100 text-purple-800 dark:bg-purple-900/30 dark:text-purple-300";
      case "LOGOUT":
        return "bg-gray-100 text-gray-800 dark:bg-gray-900/30 dark:text-gray-300";
      case "ASIGNAR":
        return "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300";
      default:
        return "bg-gray-100 text-gray-800 dark:bg-gray-900/30 dark:text-gray-300";
    }
  };

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-zinc-900 pt-6 pb-6">
      <div className="max-w-screen-2xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Header */}
        <div className="mb-4">
          <div className="flex items-center gap-3 mb-2">
            <div className="p-3 bg-red-100 dark:bg-red-900/30 rounded-xl">
              <ScrollText className="w-8 h-8 text-red-600 dark:text-red-400" />
            </div>
            <div>
              <h1 className="text-3xl font-bold text-gray-900 dark:text-white">
                Auditoría del Sistema
              </h1>
              <p className="text-gray-600 dark:text-gray-400 mt-1">
                Registro completo de todas las acciones realizadas en el sistema
              </p>
            </div>
          </div>
        </div>

        {/* Filtros */}
        <div className="bg-white dark:bg-zinc-800 rounded-xl shadow-sm border border-gray-200 dark:border-zinc-700 p-6 mb-6">
          <div className="flex items-center gap-2 mb-4">
            <Filter className="w-5 h-5 text-gray-600 dark:text-gray-400" />
            <h2 className="text-lg font-semibold text-gray-900 dark:text-white">
              Filtros
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                Acción
              </label>
              <input
                type="text"
                value={filtroAccion}
                onChange={(e) => {
                  setFiltroAccion(e.target.value);
                  setPaginaActual(1);
                }}
                placeholder="Ej: CREAR, ACTUALIZAR..."
                className="w-full px-3 py-2 border border-gray-300 dark:border-zinc-600 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 dark:bg-zinc-700 dark:text-white text-sm"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                Entidad
              </label>
              <input
                type="text"
                value={filtroEntidad}
                onChange={(e) => {
                  setFiltroEntidad(e.target.value);
                  setPaginaActual(1);
                }}
                placeholder="Ej: Usuario, Equipo..."
                className="w-full px-3 py-2 border border-gray-300 dark:border-zinc-600 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 dark:bg-zinc-700 dark:text-white text-sm"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                Usuario
              </label>
              <input
                type="text"
                value={filtroUsuario}
                onChange={(e) => {
                  setFiltroUsuario(e.target.value);
                  setPaginaActual(1);
                }}
                placeholder="Nombre de usuario..."
                className="w-full px-3 py-2 border border-gray-300 dark:border-zinc-600 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 dark:bg-zinc-700 dark:text-white text-sm"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                Fecha Inicio
              </label>
              <input
                type="date"
                value={filtroFechaInicio}
                onChange={(e) => {
                  setFiltroFechaInicio(e.target.value);
                  setPaginaActual(1);
                }}
                className="w-full px-3 py-2 border border-gray-300 dark:border-zinc-600 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 dark:bg-zinc-700 dark:text-white text-sm"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                Fecha Fin
              </label>
              <input
                type="date"
                value={filtroFechaFin}
                onChange={(e) => {
                  setFiltroFechaFin(e.target.value);
                  setPaginaActual(1);
                }}
                className="w-full px-3 py-2 border border-gray-300 dark:border-zinc-600 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 dark:bg-zinc-700 dark:text-white text-sm"
              />
            </div>
          </div>

          <div className="flex items-center gap-2 mt-4">
            <button
              onClick={handleLimpiarFiltros}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-gray-700 dark:text-gray-300 bg-white dark:bg-zinc-700 border border-gray-300 dark:border-zinc-600 rounded-lg hover:bg-gray-50 dark:hover:bg-zinc-600 transition-colors"
            >
              <RefreshCw className="w-4 h-4" />
              Limpiar Filtros
            </button>

            <button
              onClick={() => fetchLogs(paginaActual)}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-red-600 rounded-lg hover:bg-red-700 transition-colors"
            >
              <Search className="w-4 h-4" />
              Buscar
            </button>
          </div>
        </div>

        {/* Tabla de Logs */}
        <div className="bg-white dark:bg-zinc-800 rounded-xl shadow-sm border border-gray-200 dark:border-zinc-700 overflow-hidden">
          {loading ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 className="w-8 h-8 text-[var(--brand-primary)] animate-spin" />
            </div>
          ) : error ? (
            <div className="text-center py-12">
              <p className="text-red-600 dark:text-red-400">{error}</p>
            </div>
          ) : logs.length === 0 ? (
            <div className="text-center py-12">
              <ScrollText className="w-12 h-12 mx-auto mb-4 text-gray-400 dark:text-gray-600" />
              <p className="text-gray-600 dark:text-gray-400">
                No se encontraron registros de auditoría
              </p>
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead className="bg-gray-50 dark:bg-zinc-700/50 border-b border-gray-200 dark:border-zinc-600">
                    <tr>
                      <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                        Fecha/Hora
                      </th>
                      <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                        Acción
                      </th>
                      <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                        Entidad
                      </th>
                      <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                        Usuario
                      </th>
                      <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                        Descripción
                      </th>
                      <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                        IP
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200 dark:divide-zinc-700">
                    {logs.map((log) => (
                      <tr
                        key={log.id}
                        className="hover:bg-gray-50 dark:hover:bg-zinc-700/50 transition-colors"
                      >
                        <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900 dark:text-gray-100">
                          {new Date(log.createdAt).toLocaleString("es-CL", {
                            day: "2-digit",
                            month: "2-digit",
                            year: "numeric",
                            hour: "2-digit",
                            minute: "2-digit",
                            second: "2-digit",
                          })}
                        </td>
                        <td className="px-6 py-4 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${getAccionColor(
                              log.accion
                            )}`}
                          >
                            {log.accion}
                          </span>
                        </td>
                        <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900 dark:text-gray-100">
                          <div>
                            <div className="font-medium">{log.entidad}</div>
                            {log.entidadId && (
                              <div className="text-xs text-gray-500 dark:text-gray-400">
                                ID: {log.entidadId}
                              </div>
                            )}
                          </div>
                        </td>
                        <td className="px-6 py-4 whitespace-nowrap text-sm">
                          <div>
                            <div className="font-medium text-gray-900 dark:text-gray-100">
                              {log.usuarioNombre || "Sistema"}
                            </div>
                            {log.usuarioTipo && (
                              <div className="text-xs text-gray-500 dark:text-gray-400">
                                {log.usuarioTipo}
                              </div>
                            )}
                          </div>
                        </td>
                        <td className="px-6 py-4 text-sm text-gray-700 dark:text-gray-300 max-w-md">
                          <div className="line-clamp-2">{log.descripcion}</div>
                        </td>
                        <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500 dark:text-gray-400">
                          {log.ipAddress || "-"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Paginación */}
              <div className="bg-gray-50 dark:bg-zinc-700/50 px-6 py-4 border-t border-gray-200 dark:border-zinc-600">
                <div className="flex items-center justify-between">
                  <div className="text-sm text-gray-700 dark:text-gray-300">
                    Página <span className="font-medium">{paginaActual}</span> de{" "}
                    <span className="font-medium">{totalPaginas}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setPaginaActual((prev) => Math.max(1, prev - 1))}
                      disabled={paginaActual === 1}
                      className="inline-flex items-center gap-1 px-3 py-2 text-sm font-medium text-gray-700 dark:text-gray-300 bg-white dark:bg-zinc-700 border border-gray-300 dark:border-zinc-600 rounded-lg hover:bg-gray-50 dark:hover:bg-zinc-600 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                    >
                      <ChevronLeft className="w-4 h-4" />
                      Anterior
                    </button>
                    <button
                      onClick={() =>
                        setPaginaActual((prev) => Math.min(totalPaginas, prev + 1))
                      }
                      disabled={paginaActual === totalPaginas}
                      className="inline-flex items-center gap-1 px-3 py-2 text-sm font-medium text-gray-700 dark:text-gray-300 bg-white dark:bg-zinc-700 border border-gray-300 dark:border-zinc-600 rounded-lg hover:bg-gray-50 dark:hover:bg-zinc-600 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                    >
                      Siguiente
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
