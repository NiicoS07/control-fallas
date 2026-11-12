"use client";
import { etiquetaEstado } from "@/lib/estados/presentacion";
import { apiFetch } from "@/lib/api/client";
import { fechaParaNombreArchivo } from "@/lib/fechas";
import { EstadoError } from "@/components/ui/EstadoError";
import { SkeletonCard } from "@/components/ui/Skeleton";

import { useEffect, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import {
  BarChart3,
  TrendingUp,
  AlertCircle,
  CheckCircle,
  Clock,
  Loader2,
  Download,
} from "lucide-react";

const GraficoCargando = () => <div aria-hidden="true" className="h-[300px] animate-pulse rounded-lg bg-slate-100 dark:bg-zinc-900" />;
const BarChart = dynamic(() => import("recharts").then((module) => module.BarChart), { ssr: false, loading: GraficoCargando });
const Bar = dynamic(() => import("recharts").then((module) => module.Bar), { ssr: false });
const PieChart = dynamic(() => import("recharts").then((module) => module.PieChart), { ssr: false, loading: GraficoCargando });
const Pie = dynamic(() => import("recharts").then((module) => module.Pie), { ssr: false });
const LineChart = dynamic(() => import("recharts").then((module) => module.LineChart), { ssr: false, loading: GraficoCargando });
const Line = dynamic(() => import("recharts").then((module) => module.Line), { ssr: false });
const XAxis = dynamic(() => import("recharts").then((module) => module.XAxis), { ssr: false });
const YAxis = dynamic(() => import("recharts").then((module) => module.YAxis), { ssr: false });
const CartesianGrid = dynamic(() => import("recharts").then((module) => module.CartesianGrid), { ssr: false });
const Tooltip = dynamic(() => import("recharts").then((module) => module.Tooltip), { ssr: false });
const Legend = dynamic(() => import("recharts").then((module) => module.Legend), { ssr: false });
const ResponsiveContainer = dynamic(() => import("recharts").then((module) => module.ResponsiveContainer), { ssr: false, loading: GraficoCargando });
const Cell = dynamic(() => import("recharts").then((module) => module.Cell), { ssr: false });

interface EstadisticasData {
  totalTickets: number;
  ticketsPendientes: number;
  ticketsEnRevision: number;
  ticketsReparados: number;
  ticketsCerrados: number;
  ticketsCancelados: number;
  promedioDiasResolucion: number;
  pisos: Array<{ piso: string; cantidad: number }>;
  tipos: Array<{ tipo: string; cantidad: number }>;
  ubicaciones: Array<{ ubicacion: string; cantidad: number }>;
  estadisticasMensuales: Array<{
    mes: string;
    total: number;
    pendientes: number;
    enRevision: number;
    reparados: number;
    cerrados: number;
    cancelados: number;
  }>;
  distribucionEstados: Array<{
    estado: string;
    cantidad: number;
    porcentaje: number;
  }>;
  estadisticasSemanales?: Array<{
    semana: string;
    total: number;
    pendientes: number;
    enRevision: number;
    reparados: number;
    cerrados: number;
    cancelados: number;
  }>;
  estadisticasDiarias?: Array<{
    dia: string;
    total: number;
    pendientes: number;
    enRevision: number;
    reparados: number;
    cerrados: number;
    cancelados: number;
  }>;
}

const COLORS = ['#ef4444', '#f59e0b', '#10b981', '#3b82f6', '#8b5cf6'];

/** Formatos de exportación que acepta la API (RF047). */
type FormatoExport = 'csv' | 'xlsx' | 'pdf';

const FORMATOS: Array<{ valor: FormatoExport; etiqueta: string }> = [
  { valor: 'csv', etiqueta: 'CSV' },
  { valor: 'xlsx', etiqueta: 'Excel' },
  { valor: 'pdf', etiqueta: 'PDF' },
];

const ESTADOS_TICKET = ['PENDIENTE', 'EN_REVISION', 'REPARADO', 'CERRADO', 'CANCELADO'];

function etiquetaFormato(formato: FormatoExport): string {
  return FORMATOS.find((f) => f.valor === formato)?.etiqueta ?? formato;
}

type FiltrosExport = {
  fechaInicio: string;
  fechaFin: string;
  laboratorioId: string;
  estado: string;
};

const FILTROS_VACIOS: FiltrosExport = { fechaInicio: '', fechaFin: '', laboratorioId: '', estado: '' };

/**
 * Parámetros de filtro del export. El preview y la descarga usan esta misma
 * función, así el conteo que se muestra y las filas del archivo no se pueden
 * desalinear (RF047).
 */
function paramsFiltros(filtros: FiltrosExport, extra: Record<string, string> = {}): URLSearchParams {
  const params = new URLSearchParams(extra);
  if (filtros.fechaInicio) params.append('fechaInicio', filtros.fechaInicio);
  if (filtros.fechaFin) params.append('fechaFin', filtros.fechaFin);
  if (filtros.laboratorioId) params.append('laboratorioId', filtros.laboratorioId);
  if (filtros.estado) params.append('estado', filtros.estado);
  return params;
}

/**
 * La API decide el nombre del archivo (lleva institución y fecha), así que se
 * lee de la cabecera en vez de rearmarlo acá.
 */
function nombreArchivoDeRespuesta(response: Response, respaldo: string): string {
  const disposition = response.headers.get('content-disposition') ?? '';
  const match = /filename="([^"]+)"/i.exec(disposition);
  return match?.[1] ?? respaldo;
}

type ModalVariant = "default" | "danger" | "success";

function Modal({
  open,
  title,
  description,
  variant = "default",
  confirmText = "Entendido",
  cancelText,
  confirmDisabled = false,
  onClose,
  onConfirm,
}: {
  open: boolean;
  title: string;
  description?: ReactNode;
  variant?: ModalVariant;
  confirmText?: string;
  cancelText?: string;
  confirmDisabled?: boolean;
  onClose: () => void;
  onConfirm?: () => void;
}) {
  if (!open) return null;

  const variantStyles =
    variant === "danger"
      ? "text-gray-900 bg-white dark:text-gray-50 dark:bg-zinc-950"
      : variant === "success"
      ? "text-gray-900 bg-white dark:text-gray-50 dark:bg-zinc-950"
      : "text-gray-900 bg-white dark:text-gray-50 dark:bg-zinc-950";

  const buttonStyles =
    variant === "danger"
      ? "bg-red-600 hover:bg-red-700 focus:ring-2 focus:ring-red-400/50 dark:bg-red-700 dark:hover:bg-red-800"
      : variant === "success"
      ? "bg-green-600 hover:bg-green-700 focus:ring-2 focus:ring-green-400/50 dark:bg-green-700 dark:hover:bg-green-800"
      : "bg-gray-900 hover:bg-black focus:ring-2 focus:ring-gray-400/50 dark:bg-white dark:text-gray-900 dark:hover:bg-gray-200";

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" role="dialog" aria-modal="true">
      <div className={`w-full max-w-md rounded-xl border shadow-lg ${variantStyles}`}>
        <div className="px-5 py-4 border-b border-black/5">
          <h3 className="text-lg font-semibold">{title}</h3>
        </div>
        {description && <div className="px-5 py-4 text-sm leading-relaxed">{description}</div>}
        <div className="flex justify-end px-5 py-4 border-t border-black/5 gap-2">
          {cancelText && (
            <button
              onClick={onClose}
              className="btn-secondary inline-flex items-center justify-center rounded-lg px-4 py-2 text-sm font-semibold transition"
            >
              {cancelText}
            </button>
          )}
          <button
            onClick={() => {
              if (onConfirm) onConfirm();
              else onClose();
            }}
            disabled={confirmDisabled}
            className={`inline-flex items-center justify-center rounded-lg px-4 py-2 text-sm font-semibold text-white transition disabled:opacity-60 disabled:cursor-not-allowed ${buttonStyles}`}
          >
            {confirmText}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function EstadisticasPage() {
  const [stats, setStats] = useState<EstadisticasData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [modal, setModal] = useState<{
    open: boolean;
    title: string;
    description?: string | ReactNode;
    variant?: ModalVariant;
  }>({ open: false, title: "" });
  const [laboratorios, setLaboratorios] = useState<Array<{ id: number; nombre: string }>>([]);
  const [filtrosExport, setFiltrosExport] = useState<FiltrosExport>(FILTROS_VACIOS);
  const [previewCount, setPreviewCount] = useState<number | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [exportModal, setExportModal] = useState<{ open: boolean }>({ open: false });
  const [formatoExport, setFormatoExport] = useState<FormatoExport>('xlsx');
  const [chartMode, setChartMode] = useState<'meses' | 'semanas' | 'dias'>('meses');

  useEffect(() => {
    async function fetchEstadisticas() {
      try {
        setLoading(true);
        setError(null);

        const response = await apiFetch('/api/estadisticas/dashboard', {
          cache: 'no-store'
        });

        if (!response.ok) {
          throw new Error('Error al cargar estadísticas');
        }

        const data = await response.json();
        setStats({
          ...data,
          estadisticasSemanales: data.estadisticasSemanales ?? [],
          estadisticasDiarias: data.estadisticasDiarias ?? [],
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

  useEffect(() => {
    const cargarLaboratorios = async () => {
      try {
        const res = await apiFetch("/api/laboratorios", { cache: "no-store" });
        if (!res.ok) throw new Error(String(res.status));
        const data = await res.json();
        setLaboratorios(data);
      } catch (e) {
        console.error("Error cargando laboratorios para exportación:", e);
        setLaboratorios([]);
      }
    };
    cargarLaboratorios();
  }, []);

  useEffect(() => {
    const controller = new AbortController();

    const fetchPreview = async () => {
      if (!exportModal.open) return;

      // Validar rango antes de consultar
      if (filtrosExport.fechaInicio && filtrosExport.fechaFin && filtrosExport.fechaInicio > filtrosExport.fechaFin) {
        setPreviewCount(null);
        return;
      }

      setLoadingPreview(true);
      try {
        const params = paramsFiltros(filtrosExport, { preview: 'true' });

        const res = await apiFetch(`/api/reportes/tickets/export?${params.toString()}`, { signal: controller.signal });
        if (!res.ok) throw new Error(String(res.status));
        const data = await res.json();
        setPreviewCount(data.total ?? null);
      } catch (e) {
        if ((e as any).name !== 'AbortError') {
          console.error('Error obteniendo preview de exportación:', e);
          setPreviewCount(null);
        }
      } finally {
        setLoadingPreview(false);
      }
    };

    fetchPreview();
    return () => controller.abort();
  }, [exportModal.open, filtrosExport]);

  const handleExport = async (formato: FormatoExport) => {
    setExporting(true);
    setModal((m) => ({ ...m, open: false }));

    // Validaciones de rango
    if (filtrosExport.fechaInicio && filtrosExport.fechaFin && filtrosExport.fechaInicio > filtrosExport.fechaFin) {
      setModal({
        open: true,
        title: "Rango de fechas inválido",
        description: "La fecha de inicio no puede ser mayor a la fecha fin.",
        variant: "danger",
      });
      setExporting(false);
      return;
    }

    try {
      const params = paramsFiltros(filtrosExport, { format: formato });

      const response = await apiFetch(`/api/reportes/tickets/export?${params.toString()}`);

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || 'Error al exportar');
      }

      // Descargar el archivo con el nombre que arma la API
      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = nombreArchivoDeRespuesta(
        response,
        // Mismo día chileno que arma la API, por si no viene el nombre.
        `reporte-tickets-${fechaParaNombreArchivo()}.${formato}`,
      );
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);

      setModal({
          open: true,
          title: `Exportación ${etiquetaFormato(formato)} lista`,
          description: "La descarga se inició. Revisa tu carpeta de descargas si no se abre automáticamente.",
          variant: "success",
        });
    } catch (error: any) {
      console.error('Error al exportar:', error);
      setModal({
        open: true,
        title: "Error al exportar",
        description: error?.message || "Ocurrió un problema al generar el archivo. Inténtalo nuevamente.",
        variant: "danger",
      });
    } finally {
      setExporting(false);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6" aria-busy="true">
        <div className="space-y-2">
          <div className="h-8 w-72 animate-pulse rounded bg-slate-200 dark:bg-zinc-700" />
          <div className="h-4 w-96 max-w-full animate-pulse rounded bg-slate-200 dark:bg-zinc-700" />
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{Array.from({ length: 4 }, (_, index) => <SkeletonCard className="h-28" key={index} />)}</div>
        <div className="grid gap-4 lg:grid-cols-2"><SkeletonCard className="h-80" /><SkeletonCard className="h-80" /></div>
      </div>
    );
  }

  if (error || !stats) {
    return (
      <div className="mx-auto max-w-4xl p-6">
        <EstadoError mensaje={error || 'Error al cargar estadísticas'} onReintentar={() => window.location.reload()} />
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto p-6">
      {/* Header + control de exportación */}
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-3xl font-bold text-gray-900 dark:text-white mb-2">
            Estadísticas del Sistema
          </h1>
          <p className="text-gray-600 dark:text-gray-400">
            Vista general del estado de tickets y equipos
          </p>
          </div>

        {/* Un solo control de exportación: el formato se elige en el modal (RF047) */}
        <div className="flex items-center gap-3">
          <button
            onClick={() => setExportModal({ open: true })}
            disabled={exporting}
            className="inline-flex items-center gap-2 rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm font-semibold text-gray-800 transition hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]/30 disabled:cursor-not-allowed disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-800 dark:text-gray-100 dark:hover:bg-zinc-700"
          >
            {exporting ? <Loader2 className="h-5 w-5 animate-spin" /> : <Download className="h-5 w-5" />}
            Exportar
          </button>
        </div>
      </div>

      {/* Modal de filtros para exportar */}
      <Modal
        open={exportModal.open}
        title="Exportar reporte de tickets"
        description={
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1 sm:col-span-2">
              <label className="text-xs font-semibold text-gray-600 dark:text-gray-400">Formato</label>
              <div className="inline-flex self-start rounded-lg border border-gray-200 dark:border-zinc-700 overflow-hidden">
                {FORMATOS.map((f) => (
                  <button
                    key={f.valor}
                    type="button"
                    onClick={() => setFormatoExport(f.valor)}
                    aria-pressed={formatoExport === f.valor}
                    className={`px-4 py-1.5 text-xs font-semibold transition ${
                      formatoExport === f.valor
                        ? 'bg-[var(--brand-primary)] text-white'
                        : 'bg-white text-gray-700 hover:bg-gray-50 dark:bg-zinc-800 dark:text-gray-200 dark:hover:bg-zinc-700'
                    }`}
                  >
                    {f.etiqueta}
                  </button>
                ))}
              </div>
            </div>
            <div className="sm:col-span-2 flex items-center justify-between rounded-lg border border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-900 px-3 py-2">
              <div className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-200">
                {loadingPreview ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Calculando tickets...
                  </>
                ) : (
                  <>
                    <span className="font-semibold">{previewCount ?? 0}</span>
                    <span>tickets coinciden con los filtros</span>
                  </>
                )}
              </div>
              {previewCount === 0 && !loadingPreview && (
                <span className="text-xs text-red-600 dark:text-red-300">No hay resultados</span>
              )}
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-xs font-semibold text-gray-600 dark:text-gray-400">Desde</label>
              <input
                type="date"
                value={filtrosExport.fechaInicio}
                onChange={(e) => setFiltrosExport((f) => ({ ...f, fechaInicio: e.target.value }))}
                className="rounded-lg border border-gray-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3 py-2 text-sm text-gray-800 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]/40"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-xs font-semibold text-gray-600 dark:text-gray-400">Hasta</label>
              <input
                type="date"
                value={filtrosExport.fechaFin}
                onChange={(e) => setFiltrosExport((f) => ({ ...f, fechaFin: e.target.value }))}
                className="rounded-lg border border-gray-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3 py-2 text-sm text-gray-800 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]/40"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-xs font-semibold text-gray-600 dark:text-gray-400">Laboratorio</label>
              <select
                value={filtrosExport.laboratorioId}
                onChange={(e) => setFiltrosExport((f) => ({ ...f, laboratorioId: e.target.value }))}
                className="rounded-lg border border-gray-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3 py-2 text-sm text-gray-800 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]/40"
              >
                <option value="">Todos</option>
                {laboratorios.map((lab) => (
                  <option key={lab.id} value={lab.id}>
                    {lab.nombre}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-xs font-semibold text-gray-600 dark:text-gray-400">Estado</label>
              <select
                value={filtrosExport.estado}
                onChange={(e) => setFiltrosExport((f) => ({ ...f, estado: e.target.value }))}
                className="rounded-lg border border-gray-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3 py-2 text-sm text-gray-800 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]/40"
              >
                <option value="">Todos</option>
                {ESTADOS_TICKET.map((estado) => (
                  <option key={estado} value={estado}>
                    {etiquetaEstado(estado)}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-center justify-between sm:col-span-2">
              <button
                type="button"
                onClick={() => setFiltrosExport(FILTROS_VACIOS)}
                className="text-xs font-semibold text-red-700 dark:text-red-300 hover:underline"
              >
                Limpiar filtros
              </button>
              {exporting && (
                <div className="flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Generando...
                </div>
              )}
            </div>
          </div>
        }
        confirmText={`Exportar ${etiquetaFormato(formatoExport)}`}
        cancelText="Cancelar"
        onClose={() => {
          setExportModal({ open: false });
          setPreviewCount(null);
        }}
        onConfirm={() => {
          setExportModal({ open: false });
          handleExport(formatoExport);
        }}
        confirmDisabled={
          loadingPreview ||
          exporting ||
          previewCount === null ||
          previewCount === 0 ||
          Boolean(
            filtrosExport.fechaInicio &&
            filtrosExport.fechaFin &&
            filtrosExport.fechaInicio > filtrosExport.fechaFin
          )
        }
      />

      <Modal
        open={modal.open}
        title={modal.title}
        description={modal.description}
        variant={modal.variant}
        onClose={() => setModal((m) => ({ ...m, open: false }))}
      />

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
            <Clock className="w-5 h-5 text-amber-600 dark:text-amber-400" />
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

      {/* Gráfica de evolución - meses / semanas / días */}
      <div className="mb-6 bg-white dark:bg-zinc-800 border border-gray-200 dark:border-zinc-700 rounded-lg shadow-sm p-6 overflow-hidden">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-lg font-semibold text-gray-900 dark:text-white">
            {chartMode === 'meses'
              ? 'Evolución Mensual de Tickets'
              : chartMode === 'semanas'
              ? 'Evolución Semanal de Tickets'
              : 'Evolución Diaria de Tickets'}
          </h3>
          <div className="inline-flex rounded-lg border border-gray-200 dark:border-zinc-700 overflow-hidden shrink-0">
            <button
              type="button"
              onClick={() => setChartMode('meses')}
              className={`px-3 py-1.5 text-xs font-semibold transition ${
                chartMode === 'meses'
                  ? 'bg-[var(--brand-primary)] text-white'
                  : 'bg-white text-gray-700 hover:bg-gray-50 dark:bg-zinc-800 dark:text-gray-200 dark:hover:bg-zinc-700'
              }`}
            >
              Meses
            </button>
            <button
              type="button"
              onClick={() => setChartMode('semanas')}
              className={`px-3 py-1.5 text-xs font-semibold transition ${
                chartMode === 'semanas'
                  ? 'bg-[var(--brand-primary)] text-white'
                  : 'bg-white text-gray-700 hover:bg-gray-50 dark:bg-zinc-800 dark:text-gray-200 dark:hover:bg-zinc-700'
              }`}
            >
              Semanas
            </button>
            <button
              type="button"
              onClick={() => setChartMode('dias')}
              className={`px-3 py-1.5 text-xs font-semibold transition ${
                chartMode === 'dias'
                  ? 'bg-[var(--brand-primary)] text-white'
                  : 'bg-white text-gray-700 hover:bg-gray-50 dark:bg-zinc-800 dark:text-gray-200 dark:hover:bg-zinc-700'
              }`}
            >
              Días
            </button>
          </div>
        </div>

        {(() => {
          const chartData =
            chartMode === 'meses'
              ? stats.estadisticasMensuales
              : chartMode === 'semanas'
              ? stats.estadisticasSemanales
              : stats.estadisticasDiarias;
          const hasData = chartData && chartData.length > 0;

          if (!hasData) {
            return (
              <div className="text-sm text-gray-500 dark:text-gray-400 bg-gray-50 dark:bg-zinc-900 border border-dashed border-gray-200 dark:border-zinc-700 rounded-lg p-4">
                No hay datos {chartMode === 'meses' ? 'mensuales' : chartMode === 'semanas' ? 'semanales' : 'diarios'} disponibles.
              </div>
            );
          }

          return (
            <div className="overflow-x-auto">
              <div className="min-w-[320px]">
                <ResponsiveContainer width="100%" height={300}>
                  <LineChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" className="stroke-gray-200 dark:stroke-zinc-700" />
                    <XAxis dataKey={chartMode === 'meses' ? 'mes' : chartMode === 'semanas' ? 'semana' : 'dia'} className="text-xs" />
                    <YAxis className="text-xs" />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: 'rgba(255, 255, 255, 0.95)',
                        border: '1px solid #e5e7eb',
                        borderRadius: '0.5rem',
                      }}
                    />
                    <Legend />
                    <Line type="monotone" dataKey="total" stroke="#3b82f6" strokeWidth={2} name="Total" />
                    <Line type="monotone" dataKey="cerrados" stroke="#10b981" strokeWidth={2} name="Cerrados" />
                    <Line type="monotone" dataKey="pendientes" stroke="#f59e0b" strokeWidth={2} name="Pendientes" />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          );
        })()}
      </div>

      {/* Gráficas por piso y tipo */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
        {/* Tickets por Piso */}
        <div className="bg-white dark:bg-zinc-800 border border-gray-200 dark:border-zinc-700 rounded-lg shadow-sm p-6 overflow-hidden">
          <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
            Tickets por Piso
          </h3>
          <div className="overflow-x-auto">
            <div className="min-w-[320px]">
              <ResponsiveContainer width="100%" height={300}>
                <BarChart data={stats.pisos}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#3f3f46" strokeOpacity={0.35} />
                  <XAxis dataKey="piso" className="text-xs" tick={{ fill: '#d4d4d8' }} />
                  <YAxis className="text-xs" tick={{ fill: '#d4d4d8' }} />
                  <Tooltip
                    cursor={{ fill: 'rgba(63,63,70,0.35)' }}
                contentStyle={{
                  backgroundColor: 'rgba(24, 24, 27, 0.9)',
                  border: '1px solid #3f3f46',
                  borderRadius: '0.5rem',
                  color: '#e5e7eb',
                }}
              />
                <Bar
                  dataKey="cantidad"
                  fill="#ef4444"
                  activeBar={{ fill: '#ef4444', opacity: 0.9 }}
                  name="Tickets"
                />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>

        {/* Tickets por Tipo de Equipo */}
        <div className="bg-white dark:bg-zinc-800 border border-gray-200 dark:border-zinc-700 rounded-lg shadow-sm p-6 overflow-hidden">
          <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
            Tipos de Equipo con más Fallas
          </h3>
          <div className="overflow-x-auto">
            <div className="min-w-[320px]">
              <ResponsiveContainer width="100%" height={300}>
                <BarChart data={stats.tipos}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#3f3f46" strokeOpacity={0.35} />
                  <XAxis dataKey="tipo" className="text-xs" angle={-45} textAnchor="end" height={100} tick={{ fill: '#d4d4d8' }} />
                  <YAxis className="text-xs" tick={{ fill: '#d4d4d8' }} />
                  <Tooltip
                    cursor={{ fill: 'rgba(63,63,70,0.35)' }}
                contentStyle={{
                  backgroundColor: 'rgba(24, 24, 27, 0.9)',
                  border: '1px solid #3f3f46',
                  borderRadius: '0.5rem',
                  color: '#e5e7eb',
                }}
              />
                <Bar
                  dataKey="cantidad"
                  fill="#3b82f6"
                  activeBar={{ fill: '#3b82f6', opacity: 0.9 }}
                  name="Tickets"
                />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      </div>

      {/* Gráficas de distribución y ubicaciones */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
        {/* Distribución por Estado */}
        <div className="bg-white dark:bg-zinc-800 border border-gray-200 dark:border-zinc-700 rounded-lg shadow-sm p-6">
          <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
            Distribución por Estado de Tickets
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center">
            {/* Gráfico de Pie */}
            <div>
              <ResponsiveContainer width="100%" height={200}>
                <PieChart>
                  <Pie
                    data={stats.distribucionEstados}
                    dataKey="cantidad"
                    nameKey="estado"
                    cx="50%"
                    cy="50%"
                    outerRadius={80}
                    innerRadius={40}
                  >
                    {stats.distribucionEstados.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            </div>

            {/* Leyenda personalizada */}
            <div className="space-y-2">
              {stats.distribucionEstados.map((entry, index) => (
                <div key={index} className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 flex-1">
                    <div
                      className="w-3 h-3 rounded-full flex-shrink-0"
                      style={{ backgroundColor: COLORS[index % COLORS.length] }}
                    />
                    <span className="text-sm text-gray-700 dark:text-gray-300 truncate">
                      {etiquetaEstado(entry.estado)}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 flex-shrink-0">
                    <span className="text-sm font-semibold text-gray-900 dark:text-white">
                      {entry.cantidad}
                    </span>
                    <span className="text-xs text-gray-500 dark:text-gray-400">
                      ({entry.porcentaje}%)
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Top Ubicaciones con Fallas */}
        <div className="bg-white dark:bg-zinc-800 border border-gray-200 dark:border-zinc-700 rounded-lg shadow-sm p-6 overflow-hidden">
          <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
            Ubicaciones con más Fallas
          </h3>
          <div className="overflow-x-auto">
            <div className="min-w-[320px]">
              <ResponsiveContainer width="100%" height={300}>
                <BarChart data={stats.ubicaciones} layout="vertical">
                  <CartesianGrid strokeDasharray="3 3" stroke="#3f3f46" strokeOpacity={0.35} />
                  <XAxis type="number" className="text-xs" tick={{ fill: '#d4d4d8' }} />
                  <YAxis dataKey="ubicacion" type="category" className="text-xs" width={120} tick={{ fill: '#d4d4d8' }} />
                  <Tooltip
                    cursor={{ fill: 'rgba(63,63,70,0.35)' }}
                contentStyle={{
                  backgroundColor: 'rgba(24, 24, 27, 0.9)',
                  border: '1px solid #3f3f46',
                  borderRadius: '0.5rem',
                  color: '#e5e7eb',
                }}
              />
                <Bar
                  dataKey="cantidad"
                  fill="#10b981"
                  activeBar={{ fill: '#10b981', opacity: 0.9 }}
                  name="Tickets"
                />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      </div>

    </div>
  );
}
