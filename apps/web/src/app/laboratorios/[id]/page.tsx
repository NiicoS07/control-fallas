"use client";
import { apiFetch } from "@/lib/api/client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { createPortal } from "react-dom";
import Link from "next/link";
import {
  Monitor,
  User,
  Projector,
  AlertTriangle,
  Settings,
  ArrowLeft,
  Clock,
  FileText,
  CheckCircle,
  XCircle,
  AlertCircle,
  QrCode,
  X,
  History,
  RotateCcw,
  Eye,
  FileDown,
} from "lucide-react";
import { TipoIcon } from "@/components/ui/TipoIcon";
import QRCode from "react-qr-code";
import LoadingSpinner from "@/app/components/LoadingSpinner";
import { useRealtimeSync } from "@/hooks/useRealtimeSync";

type SlotType = "ESTUDIANTE" | "DOCENTE" | "PROYECTOR" | "PASILLO" | "BLOQUEADO" | "VACIO";
type EstadoOperativo = "ACTIVO" | "INACTIVO" | "DADO_BAJA";
type EstadoTecnico = "OK" | "FALLA_REPORTADA" | "EN_REPARACION" | "REPARADO";

interface Equipo {
  id: number;
  codigoQR?: string;
  tipo: { nombre: string; icono: string };
  marca?: { nombre: string };
  modelo?: { nombre: string };
  rol?: "ESTUDIANTE" | "DOCENTE";
  estadoOperativo: EstadoOperativo;
  estadoTecnico: EstadoTecnico;
}

interface Slot {
  id: string;
  x: number;
  y: number;
  type: SlotType;
  label?: string;
  equipoId?: number;
  equipo?: Equipo;
}

interface Laboratorio {
  id: number;
  nombre: string;
  numero?: string;
  pisoId: number | null;
  layoutJson?: Slot[][];
  piso?: {
    id: number;
    nombre: string;
  };
}

// Componente para mostrar el historial de un equipo
function EquipoHistorial({ equipoId }: { equipoId: number }) {
  const [historial, setHistorial] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [showHistorial, setShowHistorial] = useState(false);

  useEffect(() => {
    async function fetchHistorial() {
      try {
        const res = await apiFetch(`/api/equipos/${equipoId}/historial`);
        if (res.ok) {
          const data = await res.json();
          setHistorial(data);
        }
      } catch (e) {
        console.error("Error al cargar historial:", e);
      } finally {
        setLoading(false);
      }
    }

    if (showHistorial) {
      fetchHistorial();
    }
  }, [equipoId, showHistorial]);

  if (!showHistorial) {
    return (
      <button
        onClick={() => setShowHistorial(true)}
        className="mt-3 inline-flex items-center gap-2 text-xs text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200 transition"
      >
        <History className="w-3 h-3" />
        Ver historial del equipo
      </button>
    );
  }

  if (loading) {
    return (
      <div className="mt-3 text-xs text-gray-500 dark:text-gray-400">
        Cargando historial...
      </div>
    );
  }

  if (historial.length === 0) {
    return (
      <div className="mt-3 text-xs text-gray-500 dark:text-gray-400">
        Sin historial disponible
      </div>
    );
  }

  return (
    <div className="mt-3 bg-purple-50/70 dark:bg-purple-500/10 border border-purple-200 dark:border-purple-500/30 rounded-lg p-3">
      <div className="flex items-center justify-between mb-2">
        <p className="text-xs font-semibold text-purple-900 dark:text-purple-300 flex items-center gap-1">
          <History className="w-3 h-3" />
          Historial del Equipo ({historial.length})
        </p>
        <button
          onClick={() => setShowHistorial(false)}
          className="text-purple-600 dark:text-purple-400 hover:text-purple-900 dark:hover:text-purple-200"
        >
          <X className="w-3 h-3" />
        </button>
      </div>
      <div className="space-y-2 max-h-48 overflow-y-auto">
        {historial.map((entry: any) => {
          const accionConfig: Record<string, { icon: string; color: string }> = {
            CAMBIO_ESTADO_TECNICO: { icon: "🔧", color: "text-blue-700 dark:text-blue-300" },
            CAMBIO_ESTADO_OPERATIVO: { icon: "⚡", color: "text-orange-700 dark:text-orange-300" },
            ASIGNACION: { icon: "👤", color: "text-green-700 dark:text-green-300" },
            ACTUALIZACION: { icon: "✏️", color: "text-purple-700 dark:text-purple-300" },
          };
          const config = accionConfig[entry.accion] || { icon: "📝", color: "text-gray-700 dark:text-gray-300" };

          return (
            <div
              key={entry.id}
              className="text-xs bg-white/50 dark:bg-zinc-900/50 rounded p-2"
            >
              <div className="flex items-start gap-2">
                <span className="text-sm">{config.icon}</span>
                <div className="flex-1 min-w-0">
                  <p className={`font-medium ${config.color}`}>
                    {entry.accion.replace(/_/g, " ")}
                  </p>
                  {entry.detalle && (
                    <p className="text-gray-600 dark:text-gray-400 mt-0.5 break-words">
                      {entry.detalle}
                    </p>
                  )}
                  {(entry.estadoTecnicoAnterior && entry.estadoTecnicoNuevo) && (
                    <p className="text-gray-500 dark:text-gray-500 mt-0.5">
                      {entry.estadoTecnicoAnterior} → {entry.estadoTecnicoNuevo}
                    </p>
                  )}
                  <p className="text-gray-400 dark:text-gray-500 mt-1">
                    {new Date(entry.fecha).toLocaleString("es-ES", {
                      day: "2-digit",
                      month: "short",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                    {entry.responsable && ` • ${entry.responsable}`}
                  </p>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function LaboratorioViewPage() {
  const params = useParams();
  const router = useRouter();
  const labId = Number(params.id);

  const [laboratorio, setLaboratorio] = useState<Laboratorio | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedEquipo, setSelectedEquipo] = useState<{
    equipo: Equipo;
    slot?: Slot;
  } | null>(null);
  const [tickets, setTickets] = useState<any[]>([]);
  const [loadingTickets, setLoadingTickets] = useState(true);
  const [selectedTicket, setSelectedTicket] = useState<any | null>(null);
  const [generatingPdf, setGeneratingPdf] = useState(false);
  const [pdfStatus, setPdfStatus] = useState<{ type: "success" | "error" | "info" | ""; message: string }>({ type: "", message: "" });

  // Detectar ticket desde URL query params
  useEffect(() => {
    if (typeof window === "undefined") return;

    const searchParams = new URLSearchParams(window.location.search);
    const ticketId = searchParams.get("ticket");

    if (ticketId && tickets.length > 0) {
      const ticket = tickets.find(t => t.id === Number(ticketId));
      if (ticket) {
        setSelectedTicket(ticket);
        // Limpiar el parámetro de la URL después de abrir el modal
        const newUrl = window.location.pathname;
        window.history.replaceState({}, "", newUrl);
      }
    }
  }, [tickets]);

  // Funciones de carga de datos
  async function fetchData() {
    try {
      const res = await apiFetch(`/api/laboratorios/${labId}`, { cache: "no-store" });
      const data = await res.json();
      setLaboratorio(data);
    } catch (e) {
      console.error("Error al obtener laboratorio:", e);
    } finally {
      setLoading(false);
    }
  }

  async function fetchTickets() {
    try {
      const res = await apiFetch(`/api/tickets?laboratorioId=${labId}`, { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setTickets(data);
      }
    } catch (e) {
      console.error("Error al obtener tickets:", e);
    } finally {
      setLoadingTickets(false);
    }
  }

  async function descargarQrPdf() {
    if (!laboratorio?.layoutJson) return;
    const equiposIds = laboratorio.layoutJson
      .flat()
      .map((s) => s.equipo)
      .filter((eq): eq is Equipo => !!eq && !!eq.codigoQR)
      .map((eq) => eq.id);

    if (equiposIds.length === 0) {
      setPdfStatus({ type: "info", message: "No hay equipos con QR en este laboratorio." });
      return;
    }

    setGeneratingPdf(true);
    setPdfStatus({ type: "", message: "" });
    try {
      const res = await apiFetch("/api/equipos_api/generar-qr-pdf", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() },
        body: JSON.stringify({ equipoIds: equiposIds }),
      });

      if (!res.ok) {
        throw new Error("Error al generar PDF");
      }

      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `qr-lab-${labId}-${Date.now()}.pdf`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);

      setPdfStatus({ type: "success", message: `PDF generado con ${equiposIds.length} equipo(s).` });
    } catch (e) {
      console.error("Error generando PDF de QR:", e);
      setPdfStatus({ type: "error", message: "No se pudo generar el PDF de QR." });
    } finally {
      setGeneratingPdf(false);
    }
  }

  // Cargar datos inicialmente
  useEffect(() => {
    fetchData();
    fetchTickets();
  }, [labId]);

  // Tiempo real sync
  useRealtimeSync('equipos-updated', () => {
    console.log(`🔔 Evento recibido en /laboratorios/${labId}, recargando...`);
    fetchData();
    fetchTickets();
  });
  useRealtimeSync('tickets-updated', () => {
    console.log(`🔔 Evento de ticket recibido en /laboratorios/${labId}, recargando tickets...`);
    fetchTickets();
  });

  // Bloquear scroll cuando el modal está abierto
  useEffect(() => {
    if (!selectedEquipo && !selectedTicket) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [selectedEquipo, selectedTicket]);

  if (loading) {
    return <LoadingSpinner message="Cargando laboratorio..." />;
  }

  if (!laboratorio) {
    return (
      <div className="min-h-screen bg-slate-100 flex items-center justify-center">
        <div className="text-center">
          <p className="text-gray-500 mb-4">Laboratorio no encontrado</p>
          <Link
            href="/inicio"
            className="px-4 py-2 bg-[var(--brand-primary)] hover:bg-[var(--brand-accent)] text-white rounded-lg"
          >
            Volver al inicio
          </Link>
        </div>
      </div>
    );
  }

  // Función helper para obtener estilos combinando ambos estados
  function getEstiloEquipo(estadoOperativo: EstadoOperativo, estadoTecnico: EstadoTecnico): { slot: string; dot: string } {
    // Si está dado de baja, siempre mostrar como dado de baja
    if (estadoOperativo === "DADO_BAJA") {
      return {
        slot: "bg-gray-600 border-gray-700 text-white dark:bg-zinc-700 dark:border-zinc-500 dark:text-gray-100",
        dot: "bg-gray-600",
      };
    }

    // Priorizar estado técnico para el color
    switch (estadoTecnico) {
      case "OK":
        return estadoOperativo === "ACTIVO" ? {
          slot: "bg-green-50 border-green-300 text-green-700 dark:bg-green-500/20 dark:border-green-400/60 dark:text-green-200",
          dot: "bg-green-500",
        } : {
          slot: "bg-blue-50 border-blue-300 text-blue-700 dark:bg-blue-500/20 dark:border-blue-400/60 dark:text-blue-200",
          dot: "bg-blue-500",
        };
      case "FALLA_REPORTADA":
        return {
          slot: "bg-red-50 border-red-300 text-red-800 dark:bg-red-500/20 dark:border-red-400/60 dark:text-red-200",
          dot: "bg-red-500",
        };
      case "EN_REPARACION":
        return {
          slot: "bg-yellow-50 border-yellow-300 text-yellow-800 dark:bg-yellow-500/20 dark:border-yellow-400/60 dark:text-yellow-200",
          dot: "bg-yellow-500",
        };
      case "REPARADO":
        return {
          slot: "bg-teal-50 border-teal-300 text-teal-800 dark:bg-teal-500/20 dark:border-teal-400/60 dark:text-teal-200",
          dot: "bg-teal-500",
        };
      default:
        return {
          slot: "bg-gray-100 border-gray-300 text-gray-700 dark:bg-zinc-700 dark:border-zinc-600 dark:text-gray-200",
          dot: "bg-gray-400",
        };
    }
  }

  function getEstadoColor(estadoOperativo: EstadoOperativo, estadoTecnico: EstadoTecnico): string {
    return getEstiloEquipo(estadoOperativo, estadoTecnico).dot;
  }

  function getEstadoLabel(tipo: "operativo" | "tecnico", estado: string): string {
    if (tipo === "operativo") {
      switch (estado) {
        case "ACTIVO": return "Activo";
        case "INACTIVO": return "Inactivo";
        case "DADO_BAJA": return "Dado de Baja";
        default: return estado;
      }
    } else {
      switch (estado) {
        case "OK": return "OK";
        case "FALLA_REPORTADA": return "Falla Reportada";
        case "EN_REPARACION": return "En Reparación";
        case "REPARADO": return "Reparado";
        default: return estado;
      }
    }
  }

  function renderSlot(slot: Slot) {
    const baseClasses = "w-[2.8rem] h-[2.8rem] sm:w-14 sm:h-14 md:w-[4.5rem] md:h-[4.5rem] rounded-lg flex items-center justify-center text-xs transition-all";

    // Slot bloqueado
    if (slot.type === "BLOQUEADO") {
      return (
        <div className={`${baseClasses} bg-gray-300 border border-gray-400 grid place-items-center text-[0.55rem] sm:text-xs font-medium text-gray-700 text-center px-1`}>
          {slot.label || "Bloqueado"}
        </div>
      );
    }

    // Pasillo
    if (slot.type === "PASILLO") {
      return (
        <div className={`${baseClasses} bg-gray-50 border border-gray-200 shadow-inner opacity-70`}>
        </div>
      );
    }

    // Proyector sin equipo
    if (slot.type === "PROYECTOR" && !slot.equipo) {
      return (
        <div className={`${baseClasses} bg-purple-50 dark:bg-purple-500/15 border-2 border-dashed border-purple-300 dark:border-purple-400/60`}>
          <Projector className="w-4 h-4 sm:w-5 sm:h-5 md:w-6 md:h-6 text-purple-600 dark:text-purple-200" />
        </div>
      );
    }

    // Proyector con equipo
    if (slot.type === "PROYECTOR" && slot.equipo) {
      const equipo = slot.equipo;
      const estadoStyle = getEstiloEquipo(equipo.estadoOperativo, equipo.estadoTecnico);

      return (
        <button
          onClick={() => setSelectedEquipo({ equipo, slot })}
          className={`${baseClasses} border rounded-xl font-semibold hover:scale-[1.04] hover:z-10 relative transition-transform duration-150 ease-out cursor-pointer ${estadoStyle.slot}`}
        >
          <TipoIcon iconName={equipo.tipo.icono} className="w-4 h-4 sm:w-5 sm:h-5 md:w-6 md:h-6" />
          {(equipo.estadoTecnico !== "OK" || equipo.estadoOperativo === "DADO_BAJA" || equipo.estadoOperativo === "INACTIVO") && (
            <AlertTriangle className="absolute -top-1 -right-1 w-3 h-3 sm:w-4 sm:h-4 text-red-600 bg-white rounded-full p-0.5" />
          )}
        </button>
      );
    }

    // Slot vacío
    if (!slot.equipo) {
      const isEmpty = slot.type === "VACIO";
      return (
        <div
          className={`${baseClasses} ${
            isEmpty
              ? "bg-gray-50 border border-gray-200 shadow-inner opacity-70"
              : "bg-white border border-gray-300 rounded-xl shadow-sm"
          } flex items-center justify-center`}
        >
          {(slot.type === "DOCENTE" || slot.type === "ESTUDIANTE") && (
            <Monitor className="w-3 h-3 sm:w-4 sm:h-4 md:w-5 md:h-5 text-gray-400" />
          )}
        </div>
      );
    }

    // Slot con equipo
    const equipo = slot.equipo;
    const estadoStyle = getEstiloEquipo(equipo.estadoOperativo, equipo.estadoTecnico);

    return (
      <button
        onClick={() => setSelectedEquipo({ equipo, slot })}
        className={`${baseClasses} border rounded-xl font-semibold hover:scale-[1.04] hover:z-10 relative transition-transform duration-150 ease-out cursor-pointer ${estadoStyle.slot}`}
      >
        <TipoIcon iconName={equipo.tipo.icono} className="w-4 h-4 sm:w-5 sm:h-5 md:w-6 md:h-6" />
        {equipo.rol === "DOCENTE" && (
          <User className="absolute -bottom-0.5 -right-0.5 w-4 h-4 sm:w-5 sm:h-5 bg-blue-500 text-white rounded-full p-0.5" />
        )}
        {(equipo.estadoTecnico !== "OK" || equipo.estadoOperativo === "DADO_BAJA" || equipo.estadoOperativo === "INACTIVO") && (
          <AlertTriangle className="absolute -top-1 -right-1 w-3 h-3 sm:w-4 sm:h-4 text-red-600 bg-white rounded-full p-0.5" />
        )}
      </button>
    );
  }

  const equiposAsignados = laboratorio.layoutJson?.flat().filter((s) => s.equipo && (s.type === "ESTUDIANTE" || s.type === "DOCENTE")).length || 0;
  const totalSlots = laboratorio.layoutJson
    ?.flat()
    .filter((s) => s.type === "ESTUDIANTE" || s.type === "DOCENTE").length || 0;

  return (
    <div className="min-h-screen bg-slate-100">
      {/* Header */}
      <header className="bg-white shadow-sm border-b">
        <div className="container mx-auto px-4 py-4">
          <div className="flex items-center gap-4 mb-2">
            <button
              onClick={() => router.back()}
              className="p-2 hover:bg-gray-100 rounded-lg transition"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div>
              <h1 className="text-2xl font-bold text-gray-800">
                {laboratorio.nombre}
                {laboratorio.numero && (
                  <span className="ml-2 text-sm bg-gray-100 px-2 py-1 rounded">
                    N° {laboratorio.numero}
                  </span>
                )}
              </h1>
              {laboratorio.piso && (
                <p className="text-sm text-gray-600">{laboratorio.piso.nombre}</p>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Contenido principal */}
      <main className="container mx-auto px-4 py-6">
        <div className="grid grid-cols-1 md:grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Layout del laboratorio (100% en móvil y tablet, 2/3 en desktop) */}
          <div className="lg:col-span-2">
            <div className="bg-white rounded-xl shadow p-4 md:p-6">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-lg font-semibold">Layout del Laboratorio</h2>
                <div className="flex items-center gap-3">
                  <button
                    onClick={descargarQrPdf}
                    disabled={generatingPdf}
                    className="flex items-center gap-2 px-3 py-2 text-sm border border-gray-300 rounded-lg hover:bg-gray-50 transition disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <FileDown className="w-4 h-4" />
                    {generatingPdf ? "Generando..." : "PDF de QR"}
                  </button>
                  <Link
                    href={`/admin/laboratorios/${labId}/equipos`}
                    className="flex items-center gap-1 text-blue-600 hover:text-blue-700 font-medium text-sm"
                  >
                    <Settings className="w-4 h-4" />
                    Asignar equipos
                  </Link>
                </div>
              </div>

              {!laboratorio.layoutJson || laboratorio.layoutJson.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-64">
                  <p className="text-gray-500 mb-3 text-sm text-center">
                    Este laboratorio no tiene un layout definido.
                  </p>
                  <Link
                    href={`/admin/laboratorios/${labId}/layout`}
                    className="px-4 py-2 bg-[var(--brand-primary)] hover:bg-[var(--brand-accent)] text-white text-sm rounded-lg shadow-sm transition"
                  >
                    Definir layout
                  </Link>
                </div>
              ) : (
                <>
                  {/* Grid del layout - scroll solo en móvil */}
                  <div className="w-full relative overflow-x-auto md:overflow-x-visible overflow-y-hidden mb-4">
                    <div className="flex flex-col gap-1.5 md:gap-2 min-w-max md:min-w-0 px-1 pt-2 pb-2">
                      {laboratorio.layoutJson.map((row, y) => (
                        <div key={y} className="flex justify-center gap-1.5 md:gap-2">
                          {row.map((slot, x) => (
                            <div key={`${x}-${y}`}>{renderSlot(slot)}</div>
                          ))}
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Estadísticas */}
                  <div className="flex items-center justify-between text-sm pt-4 border-t">
                    <span className="text-gray-600">
                      {equiposAsignados} / {totalSlots} equipos asignados
                    </span>
                    <div className="flex gap-3 text-xs">
                      <span className="flex items-center gap-1">
                        <span className="w-3 h-3 rounded bg-green-500"></span>
                        Activo
                      </span>
                      <span className="flex items-center gap-1">
                        <span className="w-3 h-3 rounded bg-red-500"></span>
                        Falla
                      </span>
                      <span className="flex items-center gap-1">
                        <span className="w-3 h-3 rounded bg-yellow-500"></span>
                        Reparación
                      </span>
                      <span className="flex items-center gap-1">
                        <span className="w-3 h-3 rounded bg-teal-500"></span>
                        Reparado
                      </span>
                    </div>
                  </div>
                  {pdfStatus.message && (
                    <div
                      className={`mt-3 text-sm ${
                        pdfStatus.type === "success"
                          ? "text-green-700"
                          : pdfStatus.type === "error"
                          ? "text-red-700"
                          : "text-gray-600"
                      }`}
                    >
                      {pdfStatus.message}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>

          {/* Historial de fallas (100% en móvil/tablet, 1/3 en desktop) */}
          <div className="lg:col-span-1">
            <div className="bg-white rounded-xl shadow p-4 md:p-6">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2">
                  <FileText className="w-5 h-5 text-gray-600" />
                  <h2 className="text-lg font-semibold">Tickets Reportados</h2>
                </div>
                {tickets.length > 0 && (
                  <span className="text-xs bg-red-100 text-red-700 px-2 py-1 rounded-full font-semibold">
                    {tickets.length}
                  </span>
                )}
              </div>

              {loadingTickets ? (
                <div className="flex items-center justify-center py-8">
                  <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-[var(--brand-primary)]"></div>
                </div>
              ) : tickets.length === 0 ? (
                <div className="text-center py-8">
                  <div className="mb-3">
                    <CheckCircle className="w-12 h-12 mx-auto text-green-300 dark:text-green-500" />
                  </div>
                  <p className="text-gray-500 dark:text-gray-400 text-sm mb-1">
                    Sin fallas reportadas
                  </p>
                  <p className="text-gray-400 dark:text-gray-500 text-xs">
                    Este laboratorio no tiene tickets activos
                  </p>
                </div>
              ) : (
                <div className="space-y-3 max-h-[600px] overflow-y-auto pr-2 custom-scrollbar">
                  {tickets.map((ticket) => {
                    const estadoConfig = {
                      PENDIENTE: { bg: "bg-yellow-50 dark:bg-yellow-500/10", border: "border-yellow-200 dark:border-yellow-500/30", text: "text-yellow-700 dark:text-yellow-300", icon: AlertCircle },
                      EN_REVISION: { bg: "bg-blue-50 dark:bg-blue-500/10", border: "border-blue-200 dark:border-blue-500/30", text: "text-blue-700 dark:text-blue-300", icon: Clock },
                      REPARADO: { bg: "bg-green-50 dark:bg-green-500/10", border: "border-green-200 dark:border-green-500/30", text: "text-green-700 dark:text-green-300", icon: CheckCircle },
                      CERRADO: { bg: "bg-gray-50 dark:bg-zinc-800", border: "border-gray-200 dark:border-zinc-700", text: "text-gray-700 dark:text-zinc-200", icon: CheckCircle },
                      CANCELADO: { bg: "bg-red-50 dark:bg-red-500/10", border: "border-red-200 dark:border-red-500/30", text: "text-red-700 dark:text-red-300", icon: XCircle },
                    };
                    const config = estadoConfig[ticket.estado as keyof typeof estadoConfig] || estadoConfig.PENDIENTE;
                    const IconEstado = config.icon;

                    return (
                      <button
                        key={ticket.id}
                        onClick={() => setSelectedTicket(ticket)}
                        className={`w-full text-left p-3 rounded-lg border ${config.border} ${config.bg} transition-all hover:shadow-md cursor-pointer`}
                      >
                        <div className="flex items-start justify-between gap-2 mb-2">
                          <h3 className="font-semibold text-sm text-gray-900 dark:text-white line-clamp-1">
                            {ticket.titulo}
                          </h3>
                          <IconEstado className={`w-4 h-4 flex-shrink-0 ${config.text}`} />
                        </div>

                        {ticket.descripcion && (
                          <p className="text-xs text-gray-600 dark:text-gray-400 mb-2 line-clamp-2">
                            {ticket.descripcion}
                          </p>
                        )}

                        <div className="flex items-center justify-between text-xs">
                          <span className={`font-medium ${config.text}`}>
                            {ticket.estado.replace(/_/g, " ")}
                          </span>
                          <span className="text-gray-500 dark:text-gray-400">
                            {ticket.itemsEquipo?.length || 0} equipo{ticket.itemsEquipo?.length !== 1 ? "s" : ""}
                          </span>
                        </div>

                        {ticket.reportadoPorNombre && (
                          <div className="mt-2 pt-2 border-t border-gray-200/50 dark:border-zinc-700/50">
                            <span className="text-xs text-gray-500 dark:text-gray-400">
                              Reportado por: <span className="font-medium text-gray-700 dark:text-gray-300">{ticket.reportadoPorNombre}</span>
                            </span>
                          </div>
                        )}

                        <div className="mt-2 pt-2 border-t border-gray-200/50 dark:border-zinc-700/50">
                          <span className="text-xs text-gray-400 dark:text-gray-500">
                            {new Date(ticket.fechaReporte).toLocaleString("es-ES", {
                              day: "2-digit",
                              month: "short",
                              year: "numeric",
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      </main>

      {/* Modal de información del equipo */}
      {selectedEquipo &&
        createPortal(
          <div className="fixed inset-0 z-[9999]">
            <div
              className="absolute inset-0 bg-black/60"
              onClick={() => setSelectedEquipo(null)}
              aria-hidden="true"
            />
            <div className="relative z-[1] flex min-h-full items-center justify-center p-4">
              <div
                className="bg-white dark:bg-zinc-900 rounded-xl shadow-2xl w-full max-w-md overflow-hidden"
                role="dialog"
                aria-modal="true"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="bg-gradient-to-r from-[var(--brand-primary)] to-[var(--brand-accent)] p-6 text-white">
                  <div className="flex items-center justify-between">
                    <h2 className="text-xl font-bold">Información del Equipo</h2>
                    <button
                      onClick={() => setSelectedEquipo(null)}
                      className="text-white hover:bg-white/20 rounded-full p-1 transition"
                    >
                      <X className="w-6 h-6" />
                    </button>
                  </div>
                </div>

                <div className="p-6 space-y-4 max-h-[70vh] overflow-y-auto">
                  <div className="flex items-center gap-3 pb-4 border-b dark:border-zinc-700">
                    <div className="w-12 h-12 bg-gray-100 dark:bg-zinc-800 rounded-lg flex items-center justify-center relative">
                      <TipoIcon iconName={selectedEquipo.equipo.tipo.icono} className="w-6 h-6 text-gray-600 dark:text-gray-300" />
                      {selectedEquipo.equipo.rol === "DOCENTE" && (
                        <User className="absolute bottom-0.5 right-0.5 w-4 h-4 sm:w-5 sm:h-5 bg-blue-500 text-white rounded-full p-0.5" />
                      )}
                      {(selectedEquipo.equipo.estadoTecnico === "FALLA_REPORTADA" || selectedEquipo.equipo.estadoTecnico === "EN_REPARACION" || selectedEquipo.equipo.estadoOperativo === "INACTIVO" || selectedEquipo.equipo.estadoOperativo === "DADO_BAJA") && (
                        <AlertTriangle className="absolute top-0.5 right-0.5 w-3 h-3 sm:w-4 sm:h-4 text-red-600 bg-white rounded-full p-0.5" />
                      )}
                    </div>
                    <div>
                      <p className="text-sm text-gray-500 dark:text-gray-400">Código</p>
                      <p className="text-lg font-semibold dark:text-white">
                        {selectedEquipo.equipo.codigoQR || `#${selectedEquipo.equipo.id}`}
                      </p>
                    </div>
                  </div>

                  <div className="space-y-3">
                    <div>
                      <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">Tipo</p>
                      <p className="font-medium dark:text-white">{selectedEquipo.equipo.tipo.nombre}</p>
                    </div>

                    {selectedEquipo.equipo.marca && (
                      <div>
                        <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">Marca</p>
                        <p className="font-medium dark:text-white">{selectedEquipo.equipo.marca.nombre}</p>
                      </div>
                    )}

                    {selectedEquipo.equipo.modelo && (
                      <div>
                        <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">Modelo</p>
                        <p className="font-medium dark:text-white">{selectedEquipo.equipo.modelo.nombre}</p>
                      </div>
                    )}

                    <div>
                      <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">Estado</p>
                      <div className="flex flex-wrap gap-2">
                        <span
                          className={`inline-block px-3 py-1 rounded-full text-sm font-medium ${
                            selectedEquipo.equipo.estadoOperativo === "ACTIVO"
                              ? "bg-green-100 text-green-700 dark:bg-green-500/20 dark:text-green-300"
                              : selectedEquipo.equipo.estadoOperativo === "INACTIVO"
                              ? "bg-blue-100 text-blue-700 dark:bg-blue-500/20 dark:text-blue-300"
                              : "bg-gray-100 text-gray-700 dark:bg-zinc-700 dark:text-zinc-200"
                          }`}
                        >
                          {selectedEquipo.equipo.estadoOperativo.replace(/_/g, " ")}
                        </span>
                        <span
                          className={`inline-block px-3 py-1 rounded-full text-sm font-medium ${
                            selectedEquipo.equipo.estadoTecnico === "FALLA_REPORTADA"
                              ? "bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-300"
                              : selectedEquipo.equipo.estadoTecnico === "EN_REPARACION"
                              ? "bg-yellow-100 text-yellow-700 dark:bg-yellow-500/20 dark:text-yellow-300"
                              : selectedEquipo.equipo.estadoTecnico === "REPARADO"
                              ? "bg-teal-100 text-teal-700 dark:bg-teal-500/20 dark:text-teal-300"
                              : "bg-green-100 text-green-700 dark:bg-green-500/20 dark:text-green-300"
                          }`}
                        >
                          {selectedEquipo.equipo.estadoTecnico.replace(/_/g, " ")}
                        </span>
                      </div>
                    </div>

                    {selectedEquipo.equipo.rol && (
                      <div>
                        <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">Rol</p>
                        <span
                          className={`inline-block px-3 py-1 rounded-full text-sm font-medium ${
                            selectedEquipo.equipo.rol === "DOCENTE"
                              ? "bg-blue-100 text-blue-700 dark:bg-blue-500/20 dark:text-blue-300"
                              : "bg-green-100 text-green-700 dark:bg-green-500/20 dark:text-green-300"
                          }`}
                        >
                          {selectedEquipo.equipo.rol}
                        </span>
                      </div>
                    )}

                    {selectedEquipo.equipo.codigoQR && (
                      <div>
                        <p className="text-xs text-gray-500 dark:text-gray-400 mb-2">Código QR</p>
                        <div className="flex flex-col items-center gap-3 p-4 bg-white dark:bg-zinc-800 border border-gray-200 dark:border-zinc-700 rounded-lg">
                          <QRCode
                            value={selectedEquipo.equipo.codigoQR}
                            size={180}
                            level="M"
                          />
                          <p className="font-semibold font-mono text-sm text-gray-700 dark:text-gray-300">
                            {selectedEquipo.equipo.codigoQR}
                          </p>
                        </div>
                      </div>
                    )}

                    <div className="pt-3 border-t dark:border-zinc-700">
                      <p className="text-xs text-gray-500 dark:text-gray-400 mb-2">Estado del QR</p>
                      {selectedEquipo.equipo.codigoQR ? (
                        <div className="bg-green-50 dark:bg-green-500/10 border border-green-200 dark:border-green-500/30 rounded-lg p-3">
                          <div className="flex items-center gap-2">
                            <div className="w-8 h-8 bg-green-100 dark:bg-green-500/20 rounded flex items-center justify-center">
                              <span className="text-green-600 dark:text-green-400 font-bold text-lg">✓</span>
                            </div>
                            <div>
                              <p className="text-sm font-medium text-green-800 dark:text-green-300">QR Generado</p>
                              <p className="text-xs text-green-600 dark:text-green-400 font-mono">
                                {selectedEquipo.equipo.codigoQR}
                              </p>
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 rounded-lg p-3">
                          <div className="flex items-center gap-2">
                            <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400" />
                            <p className="text-sm text-amber-800 dark:text-amber-300">QR no generado</p>
                          </div>
                        </div>
                      )}
                    </div>

                    {selectedEquipo.slot && (
                      <div>
                        <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">Posición</p>
                        <p className="font-medium dark:text-white">
                          Fila {selectedEquipo.slot.y + 1}, Columna {selectedEquipo.slot.x + 1}
                        </p>
                      </div>
                    )}
                  </div>
                </div>

                <div className="bg-gray-50 dark:bg-zinc-800 px-6 py-4 flex flex-col gap-2">
                  <div className="flex gap-2">
                    <Link
                      href={`/admin/equipos/detalle/${selectedEquipo.equipo.id}`}
                      className="flex-1 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-center rounded-lg transition font-medium"
                    >
                      Ver Historial
                    </Link>
                    <button
                      onClick={() => setSelectedEquipo(null)}
                      className="btn-secondary px-4 py-2 rounded-lg transition font-medium"
                    >
                      Cerrar
                    </button>
                  </div>
                  <Link
                    href="/admin/equipos/qr"
                    className="flex items-center justify-center gap-2 px-4 py-2 bg-green-600 hover:bg-green-700 text-white text-center rounded-lg transition font-medium"
                  >
                    <QrCode className="w-4 h-4" />
                    Gestionar Códigos QR
                  </Link>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Modal de detalles del ticket */}
      {selectedTicket &&
        createPortal(
          <div className="fixed inset-0 z-[9999]">
            <div
              className="absolute inset-0 bg-black/60"
              onClick={() => setSelectedTicket(null)}
              aria-hidden="true"
            />
            <div className="relative z-[1] flex min-h-full items-center justify-center p-4">
              <div
                className="bg-white dark:bg-zinc-900 rounded-xl shadow-2xl w-full max-w-3xl max-h-[90vh] overflow-y-auto relative"
                role="dialog"
                aria-modal="true"
              >
                {/* Header */}
                <div className="sticky top-0 bg-white dark:bg-zinc-900 border-b dark:border-zinc-700 px-6 py-4 rounded-t-xl z-10">
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex-1">
                      <div className="flex items-center gap-3 mb-2">
                        <FileText className="w-6 h-6 text-[var(--brand-primary)]" />
                        <h2 className="text-xl font-bold text-gray-900 dark:text-white">
                          {selectedTicket.titulo}
                        </h2>
                      </div>
                      {selectedTicket.descripcion && (
                        <p className="text-sm text-gray-600 dark:text-gray-400">
                          {selectedTicket.descripcion}
                        </p>
                      )}
                    </div>
                    <button
                      onClick={() => setSelectedTicket(null)}
                      className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 transition p-2 hover:bg-gray-100 dark:hover:bg-zinc-800 rounded-lg"
                      aria-label="Cerrar"
                    >
                      <span className="text-2xl leading-none">×</span>
                    </button>
                  </div>

                  {/* Estado y metadata */}
                  <div className="flex flex-wrap items-center gap-3 mt-4">
                    {(() => {
                      const estadoConfig = {
                        PENDIENTE: { bg: "bg-yellow-100 dark:bg-yellow-500/20", text: "text-yellow-800 dark:text-yellow-300", label: "Pendiente" },
                        EN_REVISION: { bg: "bg-blue-100 dark:bg-blue-500/20", text: "text-blue-800 dark:text-blue-300", label: "En Revisión" },
                        REPARADO: { bg: "bg-green-100 dark:bg-green-500/20", text: "text-green-800 dark:text-green-300", label: "Reparado" },
                        CERRADO: { bg: "bg-gray-100 dark:bg-zinc-700", text: "text-gray-800 dark:text-zinc-200", label: "Cerrado" },
                        CANCELADO: { bg: "bg-red-100 dark:bg-red-500/20", text: "text-red-800 dark:text-red-300", label: "Cancelado" },
                      };
                      const config = estadoConfig[selectedTicket.estado as keyof typeof estadoConfig] || estadoConfig.PENDIENTE;
                      return (
                        <span className={`px-3 py-1 rounded-full text-sm font-semibold ${config.bg} ${config.text}`}>
                          {config.label}
                        </span>
                      );
                    })()}
                    <span className="text-sm text-gray-500 dark:text-gray-400">
                      #{selectedTicket.id}
                    </span>
                    <span className="text-sm text-gray-500 dark:text-gray-400">
                      {new Date(selectedTicket.fechaReporte).toLocaleString("es-ES", {
                        day: "2-digit",
                        month: "long",
                        year: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                  </div>
                </div>

                {/* Contenido */}
                <div className="p-6 space-y-6">
                  {/* Información del reporte */}
                  <div className="bg-gray-50 dark:bg-zinc-800 rounded-lg p-4">
                    <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-3">
                      Información del Reporte
                    </h3>
                    <div className="grid grid-cols-2 gap-4 text-sm">
                      <div>
                        <span className="text-gray-600 dark:text-gray-400">Reportado por:</span>
                        <p className="font-medium text-gray-900 dark:text-white">
                          {selectedTicket.reportadoPorNombre || "Sistema"}
                        </p>
                      </div>
                      {selectedTicket.asignadoANombre && (
                        <div>
                          <span className="text-gray-600 dark:text-gray-400">Asignado a:</span>
                          <p className="font-medium text-gray-900 dark:text-white">
                            {selectedTicket.asignadoANombre}
                          </p>
                        </div>
                      )}
                      {selectedTicket.fechaCierre && (
                        <div>
                          <span className="text-gray-600 dark:text-gray-400">Fecha de cierre:</span>
                          <p className="font-medium text-gray-900 dark:text-white">
                            {new Date(selectedTicket.fechaCierre).toLocaleString("es-ES", {
                              day: "2-digit",
                              month: "short",
                              year: "numeric",
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </p>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Botón Ver Detalles */}
                  <div className="mb-4">
                    <Link
                      href={`/tickets/${selectedTicket.id}`}
                      className="inline-flex items-center gap-2 px-4 py-2 bg-[var(--brand-primary)] hover:bg-[var(--brand-accent)] text-white rounded-lg transition font-medium"
                    >
                      <FileText className="w-4 h-4" />
                      Ver Detalles Completos
                    </Link>
                  </div>

                  {/* Historial del Ticket con Reaperturas y Equipos */}
                  {(() => {
                    const eventos: Array<{
                      tipo: string;
                      fecha: string;
                      descripcion: string;
                      detalles?: string;
                      equiposIds?: number[];
                      equiposCount?: number;
                      reapertura?: any;
                      icono: React.ReactNode;
                    }> = [];

                    // Obtener IDs de equipos de la creación (todos los equipos que no están en reaperturas)
                    const equiposReabiertosIds = new Set(
                      selectedTicket.reaperturas?.flatMap((r: any) => r.equiposReabiertos || []) || []
                    );
                    const equiposCreacionIds = selectedTicket.itemsEquipo
                      ?.filter((item: any) => !equiposReabiertosIds.has(item.id))
                      .map((item: any) => item.id) || [];

                    // Evento de creación con equipos
                    eventos.push({
                      tipo: "Creación",
                      fecha: selectedTicket.fechaReporte,
                      descripcion: `Ticket creado por ${selectedTicket.reportadoPorNombre || "Usuario desconocido"}`,
                      equiposCount: selectedTicket.itemsEquipo?.length || 0,
                      equiposIds: selectedTicket.itemsEquipo?.map((item: any) => item.id) || [],
                      icono: <FileText className="w-4 h-4" />
                    });

                    // Reaperturas del ticket
                    if (selectedTicket.reaperturas && selectedTicket.reaperturas.length > 0) {
                      selectedTicket.reaperturas.forEach((reapertura: any, index: number) => {
                        eventos.push({
                          tipo: `Reapertura ${index + 1}`,
                          fecha: reapertura.fechaReapertura,
                          descripcion: `Reabierto por ${reapertura.reabiertoPorNombre || "Usuario desconocido"}`,
                          detalles: reapertura.motivo,
                          equiposIds: reapertura.equiposReabiertos || [],
                          reapertura: reapertura,
                          icono: <RotateCcw className="w-4 h-4" />
                        });
                      });
                    }

                    // Cierre del ticket
                    if (selectedTicket.fechaCierre) {
                      eventos.push({
                        tipo: "Cierre",
                        fecha: selectedTicket.fechaCierre,
                        descripcion: "Ticket cerrado",
                        icono: <CheckCircle className="w-4 h-4" />
                      });
                    }

                    // Ordenar eventos por fecha
                    eventos.sort((a, b) => new Date(a.fecha).getTime() - new Date(b.fecha).getTime());

                    // Siempre mostrar el historial
                    return (
                      <div className="mb-6">
                        <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-4 flex items-center gap-2">
                          <Clock className="w-4 h-4" />
                          Historial del Ticket
                          {selectedTicket.reaperturas && selectedTicket.reaperturas.length > 0 && (
                            <span className="px-2 py-0.5 text-xs font-medium bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400 rounded-full">
                              {selectedTicket.reaperturas.length} reapertura{selectedTicket.reaperturas.length !== 1 ? "s" : ""}
                            </span>
                          )}
                        </h3>
                        <div className="relative space-y-3">
                          {eventos.map((evento, index) => (
                            <div key={index} className="relative flex gap-3">
                              {/* Línea vertical */}
                              {index < eventos.length - 1 && (
                                <div className="absolute left-3 top-7 bottom-0 w-0.5 bg-gray-200 dark:bg-zinc-700" />
                              )}

                              {/* Icono del evento */}
                              <div className={`relative flex-shrink-0 w-6 h-6 rounded-full flex items-center justify-center text-xs ${
                                evento.tipo === "Creación" ? "bg-blue-100 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400" :
                                evento.tipo.startsWith("Reapertura") ? "bg-amber-100 dark:bg-amber-900/30 text-amber-600 dark:text-amber-400" :
                                "bg-green-100 dark:bg-green-900/30 text-green-600 dark:text-green-400"
                              }`}>
                                {evento.icono}
                              </div>

                              {/* Contenido del evento */}
                              <div className="flex-1 pb-3">
                                <div className={`rounded-lg p-3 border text-sm ${
                                  evento.tipo.startsWith("Reapertura")
                                    ? "bg-amber-50 dark:bg-amber-900/10 border-amber-200 dark:border-amber-900/40"
                                    : "bg-gray-50 dark:bg-zinc-800 border-gray-200 dark:border-zinc-700"
                                }`}>
                                  <div className="flex items-start justify-between gap-2 mb-1">
                                    <h4 className="font-semibold text-gray-900 dark:text-white text-xs">
                                      {evento.tipo}
                                    </h4>
                                    <span className="text-xs text-gray-600 dark:text-gray-400 whitespace-nowrap">
                                      {new Date(evento.fecha).toLocaleString("es-ES", {
                                        day: "2-digit",
                                        month: "short",
                                        hour: "2-digit",
                                        minute: "2-digit",
                                      })}
                                    </span>
                                  </div>
                                  <p className="text-xs text-gray-700 dark:text-gray-300 font-medium">
                                    {evento.descripcion}
                                  </p>
                                  {evento.equiposCount !== undefined && (
                                    <div className="mt-1.5 flex items-center gap-1.5">
                                      <Monitor className="w-3 h-3 text-gray-500" />
                                      <p className="text-xs text-gray-600 dark:text-gray-400">
                                        {evento.equiposCount} equipo{evento.equiposCount !== 1 ? "s" : ""} afectado{evento.equiposCount !== 1 ? "s" : ""}
                                      </p>
                                    </div>
                                  )}
                                  {evento.detalles && (
                                    <div className="mt-2 pt-2 border-t border-gray-200 dark:border-zinc-700">
                                      <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-1">
                                        Motivo:
                                      </p>
                                      <p className="text-xs text-gray-700 dark:text-gray-300">
                                        {evento.detalles}
                                      </p>
                                    </div>
                                  )}
                                  {/* Equipos del evento */}
                                  {evento.equiposIds && evento.equiposIds.length > 0 && selectedTicket.itemsEquipo && (
                                    <div className={`mt-2 pt-2 ${
                                      evento.tipo.startsWith("Reapertura")
                                        ? "border-t border-amber-200 dark:border-amber-900/40"
                                        : "border-t border-gray-200 dark:border-zinc-700"
                                    }`}>
                                      <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-2">
                                        {evento.tipo.startsWith("Reapertura") ? "Equipos reabiertos:" : "Equipos afectados:"}
                                      </p>
                                      <div className="space-y-2">
                                        {evento.equiposIds.map((itemId) => {
                                          const item = selectedTicket.itemsEquipo?.find((i: any) => i.id === itemId);
                                          if (!item) return null;

                                          const itemEstadoConfig: any = {
                                            PENDIENTE: { bg: "bg-yellow-50 dark:bg-yellow-500/10", border: "border-yellow-200 dark:border-yellow-500/30", text: "text-yellow-700 dark:text-yellow-300" },
                                            EN_REVISION: { bg: "bg-blue-50 dark:bg-blue-500/10", border: "border-blue-200 dark:border-blue-500/30", text: "text-blue-700 dark:text-blue-300" },
                                            REPARADO: { bg: "bg-green-50 dark:bg-green-500/10", border: "border-green-200 dark:border-green-500/30", text: "text-green-700 dark:text-green-300" },
                                          };
                                          const itemConfig = itemEstadoConfig[item.estado] || itemEstadoConfig.PENDIENTE;

                                          return (
                                            <button
                                              key={itemId}
                                              onClick={() => {
                                                if (item.equipo) {
                                                  setSelectedTicket(null);
                                                  setSelectedEquipo({ equipo: item.equipo });
                                                }
                                              }}
                                              className={`w-full text-left border rounded-lg p-2.5 ${itemConfig.border} ${itemConfig.bg} hover:opacity-80 transition`}
                                            >
                                              <div className="flex items-start justify-between gap-2 mb-2">
                                                <div className="flex items-center gap-2 flex-1">
                                                  <div className="relative w-5 h-5 flex-shrink-0">
                                                    <TipoIcon iconName={item.equipo?.tipo?.icono || "Monitor"} className="w-5 h-5 text-gray-600 dark:text-gray-400" />
                                                    {item.equipo?.rol === "DOCENTE" && (
                                                      <User className="absolute bottom-0 right-0 w-3 h-3 bg-blue-500 text-white rounded-full p-0.5" />
                                                    )}
                                                  </div>
                                                  <div className="flex-1 min-w-0">
                                                    <p className="font-semibold text-sm text-gray-900 dark:text-white truncate">
                                                      {item.equipo?.tipo?.nombre || "Equipo"}
                                                    </p>
                                                    {item.equipo?.codigoQR && (
                                                      <p className="text-xs font-mono text-gray-500 dark:text-gray-400">
                                                        {item.equipo.codigoQR}
                                                      </p>
                                                    )}
                                                  </div>
                                                </div>
                                                <Eye className="w-4 h-4 text-gray-400 dark:text-gray-500 flex-shrink-0" />
                                              </div>

                                              {/* Estados del equipo */}
                                              {item.equipo && (
                                                <div className="mb-2">
                                                  <p className="text-xs text-gray-600 dark:text-gray-400 mb-1.5 font-medium">
                                                    Estado actual del equipo:
                                                  </p>
                                                  <div className="flex flex-wrap gap-1.5">
                                                    <span className={`px-1.5 py-0.5 rounded text-xs font-medium ${
                                                      item.equipo.estadoOperativo === 'ACTIVO' ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400' :
                                                      item.equipo.estadoOperativo === 'INACTIVO' ? 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400' :
                                                      item.equipo.estadoOperativo === 'DADO_BAJA' ? 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400' :
                                                      'bg-gray-100 text-gray-700 dark:bg-zinc-700 dark:text-gray-300'
                                                    }`}>
                                                      Op: {item.equipo.estadoOperativo.replace(/_/g, ' ')}
                                                    </span>
                                                    <span className={`px-1.5 py-0.5 rounded text-xs font-medium ${
                                                      item.equipo.estadoTecnico === 'OK' ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400' :
                                                      item.equipo.estadoTecnico === 'FALLA_REPORTADA' ? 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400' :
                                                      item.equipo.estadoTecnico === 'EN_REPARACION' ? 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400' :
                                                      item.equipo.estadoTecnico === 'REPARADO' ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400' :
                                                      'bg-gray-100 text-gray-700 dark:bg-zinc-700 dark:text-gray-300'
                                                    }`}>
                                                      Tec: {item.equipo.estadoTecnico.replace(/_/g, ' ')}
                                                    </span>
                                                  </div>
                                                </div>
                                              )}

                                              {/* Tipo de falla */}
                                              {item.tipoFalla && (
                                                <div className="mb-2">
                                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-gray-100 dark:bg-zinc-700 rounded text-xs font-medium text-gray-700 dark:text-gray-300">
                                                    <AlertTriangle className="w-3 h-3" />
                                                    {item.tipoFalla.nombre}
                                                  </span>
                                                </div>
                                              )}

                                              {/* Descripción de la falla */}
                                              {(() => {
                                                let descripcion = '';
                                                let esHistoricoIncompleto = false;

                                                if (evento.tipo.startsWith('Reapertura') && evento.reapertura) {
                                                  // Para reaperturas, usar la descripción guardada en el historial
                                                  if (evento.reapertura.descripcionesFallas?.[item.id.toString()]) {
                                                    descripcion = evento.reapertura.descripcionesFallas[item.id.toString()];
                                                  } else {
                                                    // Reapertura antigua sin campo descripcionesFallas
                                                    descripcion = '(Descripción no guardada en historial - reapertura anterior al sistema de historial)';
                                                    esHistoricoIncompleto = true;
                                                  }
                                                } else {
                                                  // Para creación, usar la descripción original
                                                  descripcion = item.descripcionFallaOriginal || item.descripcionFalla;
                                                }

                                                return descripcion ? (
                                                  <div className={`bg-gray-50 dark:bg-zinc-900/50 rounded p-2 text-xs ${esHistoricoIncompleto ? 'text-gray-400 dark:text-gray-500 italic' : 'text-gray-700 dark:text-gray-300'}`}>
                                                    {descripcion}
                                                  </div>
                                                ) : null;
                                              })()}

                                              {/* Notas del técnico */}
                                              {(() => {
                                                let notasTecnico = '';

                                                if (evento.tipo.startsWith('Reapertura') && evento.reapertura) {
                                                  // Para reaperturas, mostrar las notas de la reparación anterior
                                                  notasTecnico = evento.reapertura.notasTecnicasAnteriores?.[item.id.toString()] || '';
                                                } else {
                                                  // Para creación, mostrar las notas ORIGINALES (no las actuales)
                                                  notasTecnico = (item as any).notasTecnicoOriginal || (item as any).notasTecnico || '';
                                                }

                                                return notasTecnico ? (
                                                  <div className="mt-2 bg-blue-50 dark:bg-blue-900/20 border-l-2 border-blue-400 dark:border-blue-500 rounded p-2">
                                                    <p className="text-xs font-semibold text-blue-700 dark:text-blue-400 mb-1">
                                                      Nota del técnico:
                                                    </p>
                                                    <p className="text-xs text-blue-900 dark:text-blue-200">
                                                      {notasTecnico}
                                                    </p>
                                                  </div>
                                                ) : null;
                                              })()}
                                            </button>
                                          );
                                        })}
                                      </div>
                                    </div>
                                  )}
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })()}

                  {/* Comentarios */}
                  {selectedTicket.comentarios && selectedTicket.comentarios.length > 0 && (
                    <div>
                      <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-3">
                        Comentarios ({selectedTicket.comentarios.length})
                      </h3>
                      <div className="space-y-3">
                        {selectedTicket.comentarios.map((comentario: any) => (
                          <div
                            key={comentario.id}
                            className="bg-gray-50 dark:bg-zinc-800 rounded-lg p-3 border border-gray-200 dark:border-zinc-700"
                          >
                            <div className="flex items-start justify-between mb-2">
                              <div>
                                <p className="font-semibold text-sm text-gray-900 dark:text-white">
                                  {comentario.autorNombre}
                                </p>
                                <p className="text-xs text-gray-500 dark:text-gray-400">
                                  {comentario.autorTipo === "DOCENTE" ? "Docente" : "Soporte Técnico"}
                                </p>
                              </div>
                              <span className="text-xs text-gray-400 dark:text-gray-500">
                                {new Date(comentario.createdAt).toLocaleString("es-ES", {
                                  day: "2-digit",
                                  month: "short",
                                  hour: "2-digit",
                                  minute: "2-digit",
                                })}
                              </span>
                            </div>
                            <p className="text-sm text-gray-700 dark:text-gray-300">
                              {comentario.mensaje}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Footer */}
                <div className="sticky bottom-0 bg-gray-50 dark:bg-zinc-800 border-t dark:border-zinc-700 px-6 py-4 rounded-b-xl">
                  <button
                    onClick={() => setSelectedTicket(null)}
                    className="btn-secondary w-full px-4 py-2 rounded-lg font-medium transition"
                  >
                    Cerrar
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Estilos personalizados para scrollbar */}
      <style jsx>{`
        .custom-scrollbar::-webkit-scrollbar {
          width: 6px;
        }
        .custom-scrollbar::-webkit-scrollbar-track {
          background: #f1f5f9;
          border-radius: 10px;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb {
          background: #cbd5e1;
          border-radius: 10px;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb:hover {
          background: #94a3b8;
        }
      `}</style>
    </div>
  );
}
