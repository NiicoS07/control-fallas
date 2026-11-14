"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  AlertCircle,
  CalendarRange,
  Download,
  Filter,
  Pencil,
  Plus,
  RefreshCcw,
  Trash2,
  Wrench,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/api/client";
import { Pagination } from "@/app/components/Pagination";
import { SkeletonList } from "@/components/ui/Skeleton";
import { useTenantId } from "@/hooks/useRealtimeLabs";
import { getRealtimeClient, getRealtimeProviderName } from "@/lib/realtime";
import { queryKeys } from "@/lib/realtime/query-keys";
import {
  CLASES,
  CLASES_ORDEN,
  type Clase,
  claseLabel,
  fechaInput,
  formatFechaCorta,
  formatFechaHora,
} from "@/lib/mantenciones";
import {
  EditarMantencionDialog,
  type Registro,
} from "@/app/mantenciones/EditarMantencionDialog";
import {
  cargarOpcionesMantenciones,
  cargarResumenYLista,
} from "@/lib/mantenciones/cargas";

type Resumen = {
  total: number;
  porCategoria: Array<{
    categoriaId: number;
    categoria: string;
    cantidad: number;
  }>;
  porLaboratorio: Array<{
    laboratorioId: number;
    laboratorio: string;
    cantidad: number;
  }>;
  porClase: Array<{ clase: Clase; cantidad: number }>;
  porMes: Array<{ clave: string; mes: string; cantidad: number }>;
};

type Categoria = { id: number; nombre: string };
type Laboratorio = { id: number; nombre: string; numero?: string | null };

type Filtros = {
  fechaInicio: string;
  fechaFin: string;
  laboratorioId: string;
  categoriaId: string;
  clase: string;
};

const LIMITE = 20;

const cardClass =
  "rounded-xl border border-gray-200 bg-white p-5 shadow-sm dark:border-zinc-700 dark:bg-zinc-800";
const inputClass = [
  "w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900",
  "outline-none transition focus:border-[var(--brand-primary)]",
  "focus:ring-2 focus:ring-[var(--brand-primary)]/30 dark:border-zinc-600",
  "dark:bg-zinc-800 dark:text-white",
].join(" ");
const chartTooltip = {
  contentStyle: {
    backgroundColor: "rgba(24, 24, 27, 0.92)",
    border: "1px solid #3f3f46",
    borderRadius: "0.75rem",
    color: "#e5e7eb",
  },
} as const;

/** Últimos seis meses: el panel arranca con algo que mirar, no vacío. */
function filtrosIniciales(): Filtros {
  const hasta = new Date();
  const desde = new Date(hasta.getFullYear(), hasta.getMonth() - 5, 1);
  return {
    fechaInicio: fechaInput(desde),
    fechaFin: fechaInput(hasta),
    laboratorioId: "",
    categoriaId: "",
    clase: "",
  };
}

function queryDe(
  filtros: Filtros,
  extra: Record<string, string | number> = {},
): string {
  const params = new URLSearchParams();
  for (const [clave, valor] of Object.entries({ ...filtros, ...extra })) {
    if (valor !== "" && valor !== undefined && valor !== null)
      params.set(clave, String(valor));
  }
  return params.toString();
}

export default function PanelMantencionesPage() {
  const tenantId = useTenantId();
  const [filtros, setFiltros] = useState<Filtros>(filtrosIniciales);
  const [resumen, setResumen] = useState<Resumen | null>(null);
  const [registros, setRegistros] = useState<Registro[]>([]);
  const [total, setTotal] = useState(0);
  const [pagina, setPagina] = useState(1);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [formatoExport, setFormatoExport] = useState<"csv" | "xlsx" | "pdf">(
    "xlsx",
  );
  const [exportando, setExportando] = useState(false);

  const [categorias, setCategorias] = useState<Categoria[]>([]);
  const [laboratorios, setLaboratorios] = useState<Laboratorio[]>([]);
  const [editando, setEditando] = useState<Registro | null>(null);
  const [borrando, setBorrando] = useState<Registro | null>(null);
  const solicitudActual = useRef(0);
  const cargarRef = useRef<() => Promise<void>>(async () => {});
  const temporizadorRealtime = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );

  // Es una cadena primitiva: no cambia al re-renderizar por sesión, carga o
  // datos, solo cuando cambia realmente un filtro.
  const query = queryDe(filtros);

  const cargar = useCallback(
    async (signal?: AbortSignal) => {
      const solicitud = ++solicitudActual.current;
      setCargando(true);
      setError(null);
      try {
        const [resResumen, resLista] = await cargarResumenYLista(
          query,
          pagina,
          LIMITE,
          apiFetch,
          signal,
        );
        if (signal?.aborted || solicitud !== solicitudActual.current) return;
        if (resResumen.status === 403 || resLista.status === 403) {
          setError("No tienes permiso para ver el registro de mantenciones.");
          return;
        }
        if (!resResumen.ok || !resLista.ok) {
          const data = await resLista.json().catch(() => null);
          setError(
            data?.error ?? "No se pudo cargar el panel de mantenciones.",
          );
          return;
        }
        const datosResumen: Resumen = await resResumen.json();
        const datosLista = await resLista.json();
        setResumen(datosResumen);
        setRegistros(datosLista.registros ?? []);
        setTotal(datosLista.total ?? 0);
      } catch (problema) {
        if (signal?.aborted || solicitud !== solicitudActual.current) return;
        console.error("Error al cargar el panel de mantenciones:", problema);
        setError("Ocurrió un error al cargar el panel.");
      } finally {
        if (!signal?.aborted && solicitud === solicitudActual.current)
          setCargando(false);
      }
    },
    [query, pagina],
  );

  cargarRef.current = () => cargar();

  useEffect(() => {
    const controller = new AbortController();
    void cargar(controller.signal);
    return () => controller.abort();
  }, [cargar]);

  useEffect(() => {
    const controller = new AbortController();
    void cargarOpcionesMantenciones(apiFetch, controller.signal)
      .then(async ([categoriasRes, laboratoriosRes]) => {
        if (controller.signal.aborted) return;
        const [categoriasData, laboratoriosData] = await Promise.all([
          categoriasRes.ok ? categoriasRes.json() : [],
          laboratoriosRes.ok ? laboratoriosRes.json() : [],
        ]);
        if (controller.signal.aborted) return;
        setCategorias(categoriasData);
        setLaboratorios(laboratoriosData);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setCategorias([]);
          setLaboratorios([]);
        }
      });
    return () => controller.abort();
  }, []);

  // El outbox emite MaintenanceChanged a las salas de rol de soporte y admin,
  // así que el panel abierto de otro técnico se refresca solo.
  useEffect(() => {
    if (!tenantId || getRealtimeProviderName() !== "socket") return;
    const cliente = getRealtimeClient();
    const programarCarga = () => {
      if (temporizadorRealtime.current)
        clearTimeout(temporizadorRealtime.current);
      // Un evento MaintenanceChanged invalida a la vez la lista y el resumen;
      // agrupa ambos callbacks en una sola recarga de la vista.
      temporizadorRealtime.current = setTimeout(() => {
        temporizadorRealtime.current = null;
        void cargarRef.current();
      }, 150);
    };
    const bajas = [
      cliente.subscribe(queryKeys.maintenanceList(tenantId), programarCarga),
      cliente.subscribe(queryKeys.maintenanceSummary(tenantId), programarCarga),
    ];
    return () => {
      bajas.forEach((baja) => baja());
      if (temporizadorRealtime.current)
        clearTimeout(temporizadorRealtime.current);
      temporizadorRealtime.current = null;
    };
  }, [tenantId]);

  const totalPaginas = Math.max(1, Math.ceil(total / LIMITE));
  const hayFiltrosExtra = Boolean(
    filtros.laboratorioId || filtros.categoriaId || filtros.clase,
  );

  const datosClase = useMemo(
    () =>
      CLASES_ORDEN.map((clase) => ({
        clase,
        label: CLASES[clase].label,
        cantidad:
          resumen?.porClase.find((row) => row.clase === clase)?.cantidad ?? 0,
      })),
    [resumen],
  );

  function cambiarFiltro<K extends keyof Filtros>(clave: K, valor: Filtros[K]) {
    setFiltros((actual) => ({ ...actual, [clave]: valor }));
    setPagina(1);
  }

  async function eliminar(registro: Registro) {
    try {
      const res = await apiFetch(`/api/mantenciones/${registro.id}`, {
        method: "DELETE",
      });
      if (!res.ok && res.status !== 204) {
        const data = await res.json().catch(() => null);
        toast.error(data?.error ?? "No se pudo eliminar el registro");
        return;
      }
      toast.success("Registro eliminado");
      setBorrando(null);
      await cargar();
    } catch (problema) {
      console.error("Error al eliminar el registro de mantención:", problema);
      toast.error("Ocurrió un error al eliminar");
    }
  }

  async function exportar() {
    setExportando(true);
    try {
      const params = new URLSearchParams(
        queryDe(filtros, { format: formatoExport }),
      );
      const response = await apiFetch(
        `/api/mantenciones/export?${params.toString()}`,
      );
      if (!response.ok)
        throw new Error("No se pudo exportar el reporte de mantenciones");
      const disposition = response.headers.get("content-disposition") ?? "";
      const nombre = /filename="([^"]+)"/i.exec(disposition)?.[1];
      const url = window.URL.createObjectURL(await response.blob());
      const enlace = document.createElement("a");
      enlace.href = url;
      enlace.download = nombre ?? `reporte-mantenciones.${formatoExport}`;
      enlace.click();
      window.URL.revokeObjectURL(url);
    } catch (problema) {
      toast.error(
        problema instanceof Error ? problema.message : "No se pudo exportar",
      );
    } finally {
      setExportando(false);
    }
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <div className="rounded-xl bg-[var(--brand-primary)]/10 p-2.5">
            <Wrench className="h-6 w-6 text-[var(--brand-primary)]" />
          </div>
          <div>
            <h1 className="text-2xl font-semibold text-gray-900 dark:text-white">
              Panel de mantenciones
            </h1>
            <p className="text-sm text-gray-600 dark:text-gray-400">
              Historial del trabajo realizado: lo que soporte registró a mano y
              lo que cerraron las mantenciones programadas.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <select
            aria-label="Formato de exportación"
            value={formatoExport}
            onChange={(event) =>
              setFormatoExport(event.target.value as "csv" | "xlsx" | "pdf")
            }
            className={inputClass}
          >
            <option value="xlsx">Excel</option>
            <option value="csv">CSV</option>
            <option value="pdf">PDF</option>
          </select>
          <button
            onClick={() => void exportar()}
            disabled={exportando}
            className="btn-secondary inline-flex h-10 items-center justify-center gap-2 rounded-xl px-3 text-sm font-medium disabled:opacity-50"
          >
            <Download className="h-4 w-4" />
            Exportar
          </button>
          <button
            onClick={() => void cargar()}
            disabled={cargando}
            className="btn-secondary inline-flex h-10 items-center justify-center gap-2 rounded-xl px-3 text-sm font-medium disabled:opacity-50"
          >
            <RefreshCcw
              className={`h-4 w-4 ${cargando ? "animate-spin" : ""}`}
            />
            <span className="hidden sm:inline">Actualizar</span>
          </button>
          <Link
            href="/mantenciones/nueva"
            className={[
              "inline-flex h-10 items-center justify-center gap-2 rounded-xl",
              "whitespace-nowrap bg-[var(--theme-button-primary-bg)] px-4 text-sm font-medium",
              "text-[var(--theme-button-primary-text)] transition",
              "hover:bg-[var(--theme-button-primary-hover-bg)]",
            ].join(" ")}
          >
            <Plus className="h-4 w-4" />
            Registrar trabajo realizado
          </Link>
        </div>
      </div>

      {/* Filtros */}
      <section className={cardClass}>
        <div className="mb-3 flex items-center gap-2 text-sm font-medium text-gray-700 dark:text-gray-300">
          <Filter className="h-4 w-4" />
          Filtros
          {hayFiltrosExtra && (
            <button
              onClick={() => {
                setFiltros((actual) => ({
                  ...actual,
                  laboratorioId: "",
                  categoriaId: "",
                  clase: "",
                }));
                setPagina(1);
              }}
              className="ml-auto inline-flex items-center gap-1 text-xs font-normal text-gray-500 underline-offset-2 hover:underline dark:text-gray-400"
            >
              <X className="h-3 w-3" />
              Limpiar
            </button>
          )}
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div>
            <label className="mb-1 block text-xs text-gray-500 dark:text-gray-400">
              Desde
            </label>
            <input
              type="date"
              className={inputClass}
              value={filtros.fechaInicio}
              max={filtros.fechaFin || undefined}
              onChange={(event) =>
                cambiarFiltro("fechaInicio", event.target.value)
              }
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-gray-500 dark:text-gray-400">
              Hasta
            </label>
            <input
              type="date"
              className={inputClass}
              value={filtros.fechaFin}
              min={filtros.fechaInicio || undefined}
              onChange={(event) =>
                cambiarFiltro("fechaFin", event.target.value)
              }
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-gray-500 dark:text-gray-400">
              Laboratorio
            </label>
            <select
              className={inputClass}
              value={filtros.laboratorioId}
              onChange={(event) =>
                cambiarFiltro("laboratorioId", event.target.value)
              }
            >
              <option value="">Todos</option>
              {laboratorios.map((lab) => (
                <option key={lab.id} value={lab.id}>
                  {lab.nombre}
                  {lab.numero ? ` (${lab.numero})` : ""}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs text-gray-500 dark:text-gray-400">
              Categoría
            </label>
            <select
              className={inputClass}
              value={filtros.categoriaId}
              onChange={(event) =>
                cambiarFiltro("categoriaId", event.target.value)
              }
            >
              <option value="">Todas</option>
              {categorias.map((categoria) => (
                <option key={categoria.id} value={categoria.id}>
                  {categoria.nombre}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs text-gray-500 dark:text-gray-400">
              Tipo de trabajo
            </label>
            <select
              className={inputClass}
              value={filtros.clase}
              onChange={(event) => cambiarFiltro("clase", event.target.value)}
            >
              <option value="">Todos</option>
              {CLASES_ORDEN.map((clase) => (
                <option key={clase} value={clase}>
                  {CLASES[clase].label}
                </option>
              ))}
            </select>
          </div>
        </div>
      </section>

      {error ? (
        <div
          className={[
            "flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm",
            "text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200",
          ].join(" ")}
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          {error}
        </div>
      ) : (
        <>
          {/* Totales */}
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <div className={cardClass}>
              <p className="text-sm text-gray-600 dark:text-gray-400">
                Total en el rango
              </p>
              <p className="mt-1 text-3xl font-bold text-gray-900 dark:text-white">
                {resumen?.total ?? 0}
              </p>
            </div>
            {datosClase.map(({ clase, label, cantidad }) => (
              <div key={clase} className={cardClass}>
                <p className="text-sm text-gray-600 dark:text-gray-400">
                  {label}
                </p>
                <p
                  className="mt-1 text-3xl font-bold"
                  style={{ color: CLASES[clase].chart }}
                >
                  {cantidad}
                </p>
              </div>
            ))}
          </div>

          {/* Por mes */}
          <section className={cardClass}>
            <h2 className="mb-4 flex items-center gap-2 text-lg font-semibold text-gray-900 dark:text-white">
              <CalendarRange className="h-5 w-5 text-[var(--brand-primary)]" />
              Mantenciones por mes
            </h2>
            {!resumen?.porMes.length ? (
              <p
                className={[
                  "rounded-xl border border-dashed border-gray-200 bg-gray-50 p-4 text-sm text-gray-500",
                  "dark:border-zinc-700 dark:bg-zinc-900 dark:text-gray-400",
                ].join(" ")}
              >
                No hay mantenciones registradas en el rango elegido.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <div className="min-w-[320px]">
                  <ResponsiveContainer width="100%" height={260}>
                    <LineChart data={resumen.porMes}>
                      <CartesianGrid
                        strokeDasharray="3 3"
                        stroke="#a1a1aa"
                        strokeOpacity={0.3}
                      />
                      <XAxis
                        dataKey="mes"
                        className="text-xs"
                        tick={{ fill: "#a1a1aa" }}
                      />
                      <YAxis
                        allowDecimals={false}
                        className="text-xs"
                        tick={{ fill: "#a1a1aa" }}
                      />
                      <Tooltip {...chartTooltip} />
                      <Line
                        type="monotone"
                        dataKey="cantidad"
                        name="Mantenciones"
                        stroke="var(--brand-primary)"
                        strokeWidth={2}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}
          </section>

          {/* Por categoría y por laboratorio, con navegación al detalle filtrado */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <section className={cardClass}>
              <h2 className="mb-1 text-lg font-semibold text-gray-900 dark:text-white">
                Por categoría
              </h2>
              <p className="mb-4 text-xs text-gray-500 dark:text-gray-400">
                Toca una barra para filtrar la lista por esa categoría.
              </p>
              {!resumen?.porCategoria.length ? (
                <p className="text-sm text-gray-500 dark:text-gray-400">
                  Sin datos en el rango.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <div className="min-w-[320px]">
                    <ResponsiveContainer width="100%" height={280}>
                      <BarChart
                        data={resumen.porCategoria}
                        layout="vertical"
                        margin={{ left: 12 }}
                      >
                        <CartesianGrid
                          strokeDasharray="3 3"
                          stroke="#a1a1aa"
                          strokeOpacity={0.3}
                        />
                        <XAxis
                          type="number"
                          allowDecimals={false}
                          className="text-xs"
                          tick={{ fill: "#a1a1aa" }}
                        />
                        <YAxis
                          type="category"
                          dataKey="categoria"
                          width={140}
                          className="text-xs"
                          tick={{ fill: "#a1a1aa" }}
                        />
                        <Tooltip
                          {...chartTooltip}
                          cursor={{ fill: "rgba(161,161,170,0.2)" }}
                        />
                        <Bar
                          dataKey="cantidad"
                          name="Mantenciones"
                          radius={[0, 6, 6, 0]}
                          cursor="pointer"
                          // recharts entrega el rectángulo, no la fila: el dato
                          // original viaja en `payload`.
                          onClick={(barra) => {
                            const fila = (
                              barra as unknown as {
                                payload?: { categoriaId?: number };
                              }
                            ).payload;
                            if (fila?.categoriaId)
                              cambiarFiltro(
                                "categoriaId",
                                String(fila.categoriaId),
                              );
                          }}
                        >
                          {resumen.porCategoria.map((row) => (
                            <Cell
                              key={row.categoriaId}
                              fill="var(--brand-primary)"
                            />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              )}
            </section>

            <section className={cardClass}>
              <h2 className="mb-1 text-lg font-semibold text-gray-900 dark:text-white">
                Por laboratorio
              </h2>
              <p className="mb-4 text-xs text-gray-500 dark:text-gray-400">
                Toca un laboratorio para ver solo sus mantenciones.
              </p>
              {!resumen?.porLaboratorio.length ? (
                <p className="text-sm text-gray-500 dark:text-gray-400">
                  Sin datos en el rango.
                </p>
              ) : (
                <ul className="divide-y divide-gray-200 dark:divide-zinc-700">
                  {resumen.porLaboratorio.map((row) => {
                    const activo =
                      filtros.laboratorioId === String(row.laboratorioId);
                    const porcentaje = resumen.total
                      ? Math.round((row.cantidad / resumen.total) * 100)
                      : 0;
                    return (
                      <li key={row.laboratorioId}>
                        <button
                          onClick={() =>
                            cambiarFiltro(
                              "laboratorioId",
                              activo ? "" : String(row.laboratorioId),
                            )
                          }
                          aria-pressed={activo}
                          className={`flex w-full items-center gap-3 rounded-lg px-2 py-3 text-left transition hover:bg-gray-50 dark:hover:bg-zinc-700/50 ${
                            activo ? "bg-[var(--brand-primary)]/5" : ""
                          }`}
                        >
                          <span className="flex-1 text-sm text-gray-900 dark:text-white">
                            {row.laboratorio}
                          </span>
                          <span className="hidden h-1.5 w-28 overflow-hidden rounded-full bg-gray-200 sm:block dark:bg-zinc-700">
                            <span
                              className="block h-full rounded-full bg-[var(--brand-primary)]"
                              style={{ width: `${Math.max(porcentaje, 3)}%` }}
                            />
                          </span>
                          <span className="w-10 text-right text-sm font-semibold text-gray-900 dark:text-white">
                            {row.cantidad}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </div>

          {/* Lista detallada */}
          <section className={cardClass}>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-semibold text-gray-900 dark:text-white">
                Detalle{" "}
                {total > 0 && (
                  <span className="text-sm font-normal text-gray-500">
                    ({total})
                  </span>
                )}
              </h2>
              {hayFiltrosExtra && (
                <span className="rounded-full bg-[var(--brand-primary)]/10 px-3 py-1 text-xs text-[var(--brand-primary)]">
                  Lista filtrada
                </span>
              )}
            </div>

            {cargando ? (
              <SkeletonList rows={5} />
            ) : registros.length === 0 ? (
              <p className="py-10 text-center text-sm text-gray-500 dark:text-gray-400">
                No hay mantenciones que cumplan los filtros.
              </p>
            ) : (
              <>
                <ul className="space-y-3">
                  {registros.map((registro) => (
                    <li
                      key={registro.id}
                      className="relative rounded-xl border border-gray-200 p-4 transition hover:border-[var(--brand-primary)]/40 dark:border-zinc-700"
                    >
                      <Link
                        href={`/mantenciones/${registro.id}`}
                        aria-label={`Ver detalle de mantención ${registro.id}`}
                        className="absolute inset-0 z-0 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)]"
                      />
                      <div className="pointer-events-none relative z-10 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                        <div className="min-w-0 flex-1">
                          <div className="mb-1.5 flex flex-wrap items-center gap-2">
                            <span
                              className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${
                                CLASES[registro.clase]?.badge ?? ""
                              }`}
                            >
                              {claseLabel(registro.clase)}
                            </span>
                            <span className="rounded-full bg-gray-100 px-2.5 py-0.5 text-xs text-gray-700 dark:bg-zinc-700 dark:text-gray-200">
                              {registro.categoria.nombre}
                            </span>
                            <span className="text-xs text-gray-500 dark:text-gray-400">
                              {formatFechaCorta(registro.fechaRealizacion)}
                            </span>
                          </div>
                          <p className="break-words text-sm text-gray-900 dark:text-white">
                            {registro.descripcion}
                          </p>
                          <p className="mt-1.5 text-xs text-gray-500 dark:text-gray-400">
                            {registro.laboratorio.nombre}
                            {registro.laboratorio.numero
                              ? ` (${registro.laboratorio.numero})`
                              : ""}
                            {" · "}
                            {registro.equipo
                              ? `${registro.equipo.tipo?.nombre ?? "Equipo"}${
                                  registro.equipo.codigoQR
                                    ? ` ${registro.equipo.codigoQR}`
                                    : ""
                                }`
                              : "Toda la sala"}
                            {" · "}
                            {registro.autorNombre}
                            {registro.ticketId ? " · " : ""}
                            {registro.ticketId && (
                              <Link
                                href={`/tickets/${registro.ticketId}`}
                                className="pointer-events-auto relative z-20 underline-offset-2 hover:underline"
                              >
                                Ticket #{registro.ticketId}
                              </Link>
                            )}
                          </p>
                        </div>
                        <div className="pointer-events-auto flex shrink-0 gap-1">
                          {registro.equipo && (
                            <Link
                              href={`/equipos/detalle/${registro.equipo.id}`}
                              className={[
                                "rounded-lg px-2.5 py-1.5 text-xs font-medium text-gray-600 transition",
                                "hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-zinc-700",
                              ].join(" ")}
                            >
                              Ver equipo
                            </Link>
                          )}
                          <button
                            onClick={() => setEditando(registro)}
                            className={[
                              "inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium",
                              "text-gray-600 transition hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-zinc-700",
                            ].join(" ")}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            Editar
                          </button>
                          <button
                            onClick={() => setBorrando(registro)}
                            className={[
                              "inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium",
                              "text-red-600 transition hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-500/10",
                            ].join(" ")}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Eliminar
                          </button>
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>

                {totalPaginas > 1 && (
                  <Pagination
                    currentPage={pagina}
                    totalPages={totalPaginas}
                    onPageChange={setPagina}
                    totalItems={total}
                    itemsPerPage={LIMITE}
                    className="mt-5 border-t border-gray-200 pt-5 dark:border-zinc-700"
                  />
                )}
              </>
            )}
          </section>
        </>
      )}

      {editando && (
        <EditarMantencionDialog
          registro={editando}
          categorias={categorias}
          laboratorios={laboratorios}
          onClose={() => setEditando(null)}
          onSaved={() => {
            setEditando(null);
            void cargar();
          }}
        />
      )}

      {borrando && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-xl bg-white shadow-lg dark:bg-zinc-800">
            <div className="border-b border-gray-200 px-5 py-4 dark:border-zinc-700">
              <h3 className="text-lg font-semibold text-gray-900 dark:text-white">
                Eliminar mantención
              </h3>
            </div>
            <div className="px-5 py-4 text-sm text-gray-700 dark:text-gray-300">
              <p>
                ¿Seguro que quieres eliminar este registro? No se puede
                deshacer.
              </p>
              <p className="mt-2 rounded-lg bg-gray-50 p-3 text-xs text-gray-600 dark:bg-zinc-900 dark:text-gray-400">
                {claseLabel(borrando.clase)} · {borrando.categoria.nombre} ·{" "}
                {formatFechaHora(borrando.fechaRealizacion)}
                <br />
                {borrando.descripcion}
              </p>
            </div>
            <div className="flex items-center justify-end gap-2 border-t border-gray-200 px-5 py-4 dark:border-zinc-700">
              <button
                onClick={() => setBorrando(null)}
                className="btn-secondary h-9 rounded-xl px-3 text-sm"
              >
                Cancelar
              </button>
              <button
                onClick={() => void eliminar(borrando)}
                className="h-9 rounded-xl bg-red-600 px-3 text-sm text-white transition hover:bg-red-700"
              >
                Sí, eliminar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
