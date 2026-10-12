"use client";
import { apiFetch } from "@/lib/api/client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  Monitor,
  MapPin,
  QrCode as QrCodeIcon,
  Tag,
  Activity,
  AlertCircle,
  CheckCircle,
  Clock,
  FileText,
  TrendingUp,
  Package,
  Users,
  User,
  Calendar,
  RefreshCcw,
  ExternalLink,
  Wrench,
} from "lucide-react";
import QRCode from "react-qr-code";
import { TipoIcon } from "@/components/ui/TipoIcon";
import {
  HistorialEquipoTimeline,
  type HistorialItem,
  type MantencionItem,
} from "@/app/components/HistorialEquipoTimeline";


type Ticket = {
  id: number;
  titulo: string;
  estado: string;
  fechaReporte: string;
  descripcionFalla: string;
  tipoFalla?: { nombre: string } | null;
};

type Equipo = {
  id: number;
  codigoQR?: string | null;
  estadoOperativo: string;
  estadoTecnico: string;
  rol?: string | null;
  descripcion?: string | null;
  tipo: { id: number; nombre: string; icono: string };
  marca?: { id: number; nombre: string } | null;
  modelo?: { id: number; nombre: string } | null;
  laboratorio?: {
    id: number;
    nombre: string;
    numero?: string;
    piso?: { nombre: string };
  } | null;
  aula?: {
    id: number;
    nombre: string;
    numero?: string;
    piso?: { nombre: string };
  } | null;
  credencialDocente?: {
    username: string;
    descripcion?: string;
  } | null;
  historial: HistorialItem[];
  ticketItems: Array<{
    id: number;
    descripcionFalla: string;
    tipoFalla?: { nombre: string } | null;
    ticket: {
      id: number;
      titulo: string;
      estado: string;
      fechaReporte: string;
    };
  }>;
};

type DetalleResponse = {
  equipo: Equipo;
  mantenciones: MantencionItem[];
  estadisticas: {
    totalHistorial: number;
    totalTickets: number;
    ticketsAbiertos: number;
    totalMantenciones: number;
    reparaciones: number;
    ticketsCerrados: number;
    cambiosEstado: number;
    fallasReportadas: number;
  };
};

const ESTADOS_OPERATIVOS: Record<string, { label: string; color: string; icon: any }> = {
  ACTIVO: { label: "Activo", color: "bg-green-100 text-green-800 border-green-200 dark:bg-green-500/20 dark:text-green-200 dark:border-green-800", icon: CheckCircle },
  INACTIVO: { label: "Inactivo", color: "bg-gray-100 text-gray-800 border-gray-200 dark:bg-zinc-700 dark:text-gray-200 dark:border-zinc-600", icon: AlertCircle },
  DADO_BAJA: { label: "Dado de Baja", color: "bg-red-100 text-red-800 border-red-200 dark:bg-red-500/20 dark:text-red-200 dark:border-red-800", icon: AlertCircle },
};

const ESTADOS_TECNICOS: Record<string, { label: string; color: string; icon: any }> = {
  OK: { label: "OK", color: "bg-green-100 text-green-800 border-green-200 dark:bg-green-500/20 dark:text-green-200 dark:border-green-800", icon: CheckCircle },
  FALLA_REPORTADA: { label: "Falla Reportada", color: "bg-red-100 text-red-800 border-red-200 dark:bg-red-500/20 dark:text-red-200 dark:border-red-800", icon: AlertCircle },
  EN_REPARACION: { label: "En Reparación", color: "bg-yellow-100 text-yellow-800 border-yellow-200 dark:bg-yellow-500/20 dark:text-yellow-200 dark:border-yellow-800", icon: Activity },
  REPARADO: { label: "Reparado", color: "bg-teal-100 text-teal-800 border-teal-200 dark:bg-teal-500/20 dark:text-teal-200 dark:border-teal-800", icon: CheckCircle },
};

const ESTADOS_TICKET: Record<string, { label: string; color: string }> = {
  PENDIENTE: { label: "Pendiente", color: "bg-gray-100 text-gray-800" },
  EN_REVISION: { label: "En Revisión", color: "bg-blue-100 text-blue-800" },
  REPARADO: { label: "Reparado", color: "bg-green-100 text-green-800" },
  CERRADO: { label: "Cerrado", color: "bg-gray-100 text-gray-600" },
  CANCELADO: { label: "Cancelado", color: "bg-red-100 text-red-800" },
};

export default function EquipoDetallePage() {
  const params = useParams();
  const router = useRouter();
  const equipoId = params.id as string;

  const [data, setData] = useState<DetalleResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchDetalle();
  }, [equipoId]);

  async function fetchDetalle() {
    try {
      setLoading(true);
      setError(null);
      const res = await apiFetch(`/api/equipos/${equipoId}/detalle`);
      if (res.ok) {
        // La API responde en inglés (`equipment`/`maintenance`/`statistics`);
        // esta vista usa los nombres del dominio en español.
        const payload = await res.json();
        setData({
          equipo: payload.equipment,
          mantenciones: payload.maintenance ?? [],
          estadisticas: {
            totalHistorial: payload.statistics?.historyCount ?? 0,
            totalTickets: payload.statistics?.ticketCount ?? 0,
            ticketsAbiertos: payload.statistics?.openTickets ?? 0,
            totalMantenciones: payload.statistics?.maintenanceCount ?? 0,
            reparaciones: payload.statistics?.repairs ?? 0,
            ticketsCerrados: payload.statistics?.closedTickets ?? 0,
            cambiosEstado: payload.statistics?.statusChanges ?? 0,
            fallasReportadas: payload.statistics?.reportedFailures ?? 0,
          },
        });
      } else {
        setError("No se pudo cargar la información del equipo");
      }
    } catch (err) {
      console.error("Error al cargar detalle:", err);
      setError("Error al cargar la información del equipo");
    } finally {
      setLoading(false);
    }
  }

  const formatFecha = (fecha: string) => {
    return new Date(fecha).toLocaleString("es-ES", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-zinc-900 px-4 pb-8">
        <div className="max-w-7xl mx-auto">
          <div className="flex items-center justify-center py-12">
            <RefreshCcw className="w-8 h-8 text-[var(--brand-primary)] animate-spin" />
          </div>
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-zinc-900 px-4 pb-8">
        <div className="max-w-7xl mx-auto">
          <div className="bg-white dark:bg-zinc-800 rounded-lg shadow-sm border border-gray-200 dark:border-zinc-700 p-12 text-center">
            <AlertCircle className="w-12 h-12 text-red-500 mx-auto mb-4" />
            <p className="text-gray-600 dark:text-gray-400 mb-4">
              {error || "No se encontró el equipo"}
            </p>
            <Link
              href="/admin/historial-equipos"
              className="inline-flex items-center gap-2 px-4 py-2 bg-[var(--brand-primary)] hover:bg-[var(--brand-accent)] text-white rounded-lg transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              Volver al listado
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const { equipo, mantenciones, estadisticas } = data;
  const EstadoOperativoIcon = ESTADOS_OPERATIVOS[equipo.estadoOperativo]?.icon || AlertCircle;
  const EstadoTecnicoIcon = ESTADOS_TECNICOS[equipo.estadoTecnico]?.icon || AlertCircle;

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-zinc-900 px-4 pb-8">
      <div className="max-w-7xl mx-auto">
        {/* Header */}
        <div className="mb-6">
          <Link
            href="/admin/historial-equipos"
            className="inline-flex items-center gap-2 text-sm text-gray-600 dark:text-gray-400 hover:text-[var(--brand-accent)] dark:hover:text-[var(--brand-accent)] mb-4"
          >
            <ArrowLeft className="w-4 h-4" />
            Volver al listado
          </Link>

          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="p-3 bg-[var(--brand-primary)]/10 rounded-lg relative">
                <TipoIcon iconName={equipo.tipo.icono} className="w-8 h-8 text-red-600 dark:text-red-400" />
                {equipo.rol === "DOCENTE" && (
                  <User className="absolute -bottom-0.5 -right-0.5 w-4 h-4 sm:w-5 sm:h-5 bg-blue-500 text-white rounded-full p-0.5" />
                )}
              </div>
              <div>
                <h1 className="text-2xl font-bold text-gray-900 dark:text-white">
                  {equipo.tipo.nombre}
                </h1>
                <p className="text-sm text-gray-600 dark:text-gray-400">
                  {equipo.marca?.nombre} {equipo.modelo?.nombre}
                </p>
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <span
                className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-sm font-medium border ${
                  ESTADOS_OPERATIVOS[equipo.estadoOperativo]?.color || ESTADOS_OPERATIVOS.INACTIVO.color
                }`}
              >
                <EstadoOperativoIcon className="w-4 h-4" />
                Operativo: {ESTADOS_OPERATIVOS[equipo.estadoOperativo]?.label || equipo.estadoOperativo}
              </span>
              <span
                className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-sm font-medium border ${
                  ESTADOS_TECNICOS[equipo.estadoTecnico]?.color || ESTADOS_TECNICOS.OK.color
                }`}
              >
                <EstadoTecnicoIcon className="w-4 h-4" />
                Técnico: {ESTADOS_TECNICOS[equipo.estadoTecnico]?.label || equipo.estadoTecnico}
              </span>
            </div>
          </div>
        </div>

        {/* Stats Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4 mb-6">
          <div className="bg-white dark:bg-zinc-800 rounded-lg shadow-sm border border-gray-200 dark:border-zinc-700 p-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-gray-600 dark:text-gray-400">Total Historial</p>
                <p className="text-2xl font-bold text-gray-900 dark:text-white">
                  {estadisticas.totalHistorial}
                </p>
              </div>
              <Activity className="w-8 h-8 text-blue-500" />
            </div>
          </div>

          <div className="bg-white dark:bg-zinc-800 rounded-lg shadow-sm border border-gray-200 dark:border-zinc-700 p-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-gray-600 dark:text-gray-400">Tickets Total</p>
                <p className="text-2xl font-bold text-gray-900 dark:text-white">
                  {estadisticas.totalTickets}
                </p>
              </div>
              <FileText className="w-8 h-8 text-purple-500" />
            </div>
          </div>

          <div className="bg-white dark:bg-zinc-800 rounded-lg shadow-sm border border-gray-200 dark:border-zinc-700 p-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-gray-600 dark:text-gray-400">Tickets Abiertos</p>
                <p className="text-2xl font-bold text-yellow-600 dark:text-yellow-400">
                  {estadisticas.ticketsAbiertos}
                </p>
              </div>
              <AlertCircle className="w-8 h-8 text-yellow-500" />
            </div>
          </div>

          <div className="bg-white dark:bg-zinc-800 rounded-lg shadow-sm border border-gray-200 dark:border-zinc-700 p-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-gray-600 dark:text-gray-400">Reparaciones</p>
                <p className="text-2xl font-bold text-green-600 dark:text-green-400">
                  {estadisticas.reparaciones}
                </p>
              </div>
              <CheckCircle className="w-8 h-8 text-green-500" />
            </div>
          </div>

          <div className="bg-white dark:bg-zinc-800 rounded-lg shadow-sm border border-gray-200 dark:border-zinc-700 p-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-gray-600 dark:text-gray-400">Mantenciones</p>
                <p className="text-2xl font-bold text-sky-600 dark:text-sky-400">
                  {estadisticas.totalMantenciones}
                </p>
              </div>
              <Wrench className="w-8 h-8 text-sky-500" />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Left Column - Info */}
          <div className="lg:col-span-1 space-y-6">
            {/* Información General */}
            <div className="bg-white dark:bg-zinc-800 rounded-lg shadow-sm border border-gray-200 dark:border-zinc-700 p-6">
              <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-4 flex items-center gap-2">
                <Package className="w-5 h-5 text-[var(--brand-primary)]" />
                Información General
              </h2>
              <div className="space-y-3">
                {equipo.codigoQR && (
                  <div className="flex flex-col gap-2">
                    <div className="flex items-center gap-2">
                      <QrCodeIcon className="w-5 h-5 text-gray-400" />
                      <p className="text-sm text-gray-600 dark:text-gray-400">Código QR</p>
                    </div>
                    <div className="flex flex-col items-center gap-3 p-4 bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-600 rounded-lg">
                      <QRCode
                        value={equipo.codigoQR}
                        size={180}
                        level="M"
                      />
                      <p className="font-semibold font-mono text-sm text-gray-700 dark:text-gray-300">
                        {equipo.codigoQR}
                      </p>
                    </div>
                  </div>
                )}

                {equipo.rol && (
                  <div className="flex items-start gap-3">
                    <Users className="w-5 h-5 text-gray-400 mt-0.5" />
                    <div>
                      <p className="text-sm text-gray-600 dark:text-gray-400">Rol</p>
                      <p className="font-medium text-gray-900 dark:text-white">{equipo.rol}</p>
                    </div>
                  </div>
                )}

                {(equipo.laboratorio || equipo.aula) && (
                  <div className="flex items-start gap-3">
                    <MapPin className="w-5 h-5 text-gray-400 mt-0.5" />
                    <div className="flex-1">
                      <p className="text-sm text-gray-600 dark:text-gray-400">Ubicación</p>
                      <p className="font-medium text-gray-900 dark:text-white">
                        {equipo.laboratorio?.nombre || equipo.aula?.nombre}
                      </p>
                      {(equipo.laboratorio?.piso || equipo.aula?.piso) && (
                        <p className="text-sm text-gray-500 dark:text-gray-400">
                          {equipo.laboratorio?.piso?.nombre || equipo.aula?.piso?.nombre}
                        </p>
                      )}
                      <Link
                        href={equipo.laboratorio ? `/laboratorios/${equipo.laboratorio.id}` : `/aulas/${equipo.aula?.id}`}
                        className="inline-flex items-center gap-1.5 mt-2 px-3 py-1.5 text-xs font-medium text-[var(--brand-primary)] hover:text-[var(--brand-accent)] dark:text-red-400 dark:hover:text-[var(--brand-accent)] bg-red-50 hover:bg-red-100 dark:bg-red-900/20 dark:hover:bg-red-900/30 rounded-lg transition-colors"
                      >
                        Ver vista del {equipo.laboratorio ? 'laboratorio' : 'aula'}
                        <ExternalLink className="w-3.5 h-3.5" />
                      </Link>
                    </div>
                  </div>
                )}

                {equipo.credencialDocente && (
                  <div className="flex items-start gap-3">
                    <Users className="w-5 h-5 text-gray-400 mt-0.5" />
                    <div>
                      <p className="text-sm text-gray-600 dark:text-gray-400">Asignado a</p>
                      <p className="font-medium text-gray-900 dark:text-white">
                        {equipo.credencialDocente.descripcion || equipo.credencialDocente.username}
                      </p>
                    </div>
                  </div>
                )}

                {equipo.descripcion && (
                  <div className="flex items-start gap-3">
                    <Tag className="w-5 h-5 text-gray-400 mt-0.5" />
                    <div>
                      <p className="text-sm text-gray-600 dark:text-gray-400">Descripción</p>
                      <p className="font-medium text-gray-900 dark:text-white">
                        {equipo.descripcion}
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Estadísticas Detalladas */}
            <div className="bg-white dark:bg-zinc-800 rounded-lg shadow-sm border border-gray-200 dark:border-zinc-700 p-6">
              <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-4 flex items-center gap-2">
                <TrendingUp className="w-5 h-5 text-[var(--brand-primary)]" />
                Estadísticas
              </h2>
              <div className="space-y-3">
                <div className="flex justify-between items-center">
                  <span className="text-sm text-gray-600 dark:text-gray-400">
                    Cambios de estado
                  </span>
                  <span className="font-semibold text-gray-900 dark:text-white">
                    {estadisticas.cambiosEstado}
                  </span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-sm text-gray-600 dark:text-gray-400">
                    Fallas reportadas
                  </span>
                  <span className="font-semibold text-gray-900 dark:text-white">
                    {estadisticas.fallasReportadas}
                  </span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-sm text-gray-600 dark:text-gray-400">
                    Tickets cerrados
                  </span>
                  <span className="font-semibold text-gray-900 dark:text-white">
                    {estadisticas.ticketsCerrados}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Right Column - Timeline */}
          <div className="lg:col-span-2 space-y-6">
            {/* Tickets */}
            <div className="bg-white dark:bg-zinc-800 rounded-lg shadow-sm border border-gray-200 dark:border-zinc-700 p-6">
              <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-4 flex items-center gap-2">
                <FileText className="w-5 h-5 text-[var(--brand-primary)]" />
                Tickets Relacionados ({equipo.ticketItems.length})
              </h2>
              {equipo.ticketItems.length === 0 ? (
                <p className="text-center text-gray-500 dark:text-gray-400 py-8">
                  No hay tickets relacionados
                </p>
              ) : (
                <div className="space-y-3">
                  {equipo.ticketItems.map((item) => (
                    <div
                      key={item.id}
                      className="border border-gray-200 dark:border-zinc-700 rounded-lg p-4 hover:bg-gray-50 dark:hover:bg-zinc-700/50 transition-colors"
                    >
                      <div className="flex items-start justify-between gap-4 mb-2">
                        <div className="flex-1">
                          <Link
                            href={equipo.laboratorio ? `/laboratorios/${equipo.laboratorio.id}?ticket=${item.ticket.id}` : `/tickets/${item.ticket.id}`}
                            className="font-medium text-gray-900 dark:text-white hover:text-[var(--brand-accent)] dark:hover:text-[var(--brand-accent)]"
                          >
                            #{item.ticket.id} - {item.ticket.titulo}
                          </Link>
                          {item.tipoFalla && (
                            <p className="text-sm text-gray-600 dark:text-gray-400">
                              {item.tipoFalla.nombre}
                            </p>
                          )}
                        </div>
                        <span
                          className={`inline-flex px-2 py-1 rounded-full text-xs font-medium ${
                            ESTADOS_TICKET[item.ticket.estado]?.color || "bg-gray-100 text-gray-800"
                          }`}
                        >
                          {ESTADOS_TICKET[item.ticket.estado]?.label || item.ticket.estado}
                        </span>
                      </div>
                      <p className="text-sm text-gray-600 dark:text-gray-400 mb-2">
                        {item.descripcionFalla}
                      </p>
                      <div className="flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400">
                        <Calendar className="w-3 h-3" />
                        {formatFecha(item.ticket.fechaReporte)}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <HistorialEquipoTimeline
              historial={equipo.historial}
              mantenciones={mantenciones}
              formatFecha={formatFecha}
              colorEstadoOperativo={(estado) => ESTADOS_OPERATIVOS[estado]?.color}
              colorEstadoTecnico={(estado) => ESTADOS_TECNICOS[estado]?.color}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
