"use client";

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

export default function LaboratorioViewPage() {
  const params = useParams();
  const router = useRouter();
  const labId = Number(params.id);

  const [laboratorio, setLaboratorio] = useState<Laboratorio | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedEquipo, setSelectedEquipo] = useState<{
    equipo: Equipo;
    slot: Slot;
  } | null>(null);
  const [tickets, setTickets] = useState<any[]>([]);
  const [loadingTickets, setLoadingTickets] = useState(true);
  const [selectedTicket, setSelectedTicket] = useState<any | null>(null);

  // Funciones de carga de datos
  async function fetchData() {
    try {
      const res = await fetch(`/api/laboratorios/${labId}`, { cache: "no-store" });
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
      const res = await fetch(`/api/tickets?laboratorioId=${labId}`, { cache: "no-store" });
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
            className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-lg"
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
          <User className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 sm:w-3 sm:h-3 bg-blue-500 text-white rounded-full p-0.5" />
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
                <Link
                  href={`/admin/laboratorios/${labId}/equipos`}
                  className="flex items-center gap-1 text-blue-600 hover:text-blue-700 font-medium text-sm"
                >
                  <Settings className="w-4 h-4" />
                  Asignar equipos
                </Link>
              </div>

              {!laboratorio.layoutJson || laboratorio.layoutJson.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-64">
                  <p className="text-gray-500 mb-3 text-sm text-center">
                    Este laboratorio no tiene un layout definido.
                  </p>
                  <Link
                    href={`/admin/laboratorios/${labId}/layout`}
                    className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-sm rounded-lg shadow-sm transition"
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
                  <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-red-600"></div>
                </div>
              ) : tickets.length === 0 ? (
                <div className="text-center py-8">
                  <div className="mb-3">
                    <CheckCircle className="w-12 h-12 mx-auto text-green-300" />
                  </div>
                  <p className="text-gray-500 text-sm mb-1">
                    Sin fallas reportadas
                  </p>
                  <p className="text-gray-400 text-xs">
                    Este laboratorio no tiene tickets activos
                  </p>
                </div>
              ) : (
                <div className="space-y-3 max-h-[600px] overflow-y-auto pr-2 custom-scrollbar">
                  {tickets.map((ticket) => {
                    const estadoConfig = {
                      PENDIENTE: { bg: "bg-yellow-50", border: "border-yellow-200", text: "text-yellow-700", icon: AlertCircle },
                      EN_REVISION: { bg: "bg-blue-50", border: "border-blue-200", text: "text-blue-700", icon: Clock },
                      REPARADO: { bg: "bg-green-50", border: "border-green-200", text: "text-green-700", icon: CheckCircle },
                      CERRADO: { bg: "bg-gray-50", border: "border-gray-200", text: "text-gray-700", icon: CheckCircle },
                      CANCELADO: { bg: "bg-red-50", border: "border-red-200", text: "text-red-700", icon: XCircle },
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
                          <h3 className="font-semibold text-sm text-gray-900 line-clamp-1">
                            {ticket.titulo}
                          </h3>
                          <IconEstado className={`w-4 h-4 flex-shrink-0 ${config.text}`} />
                        </div>

                        {ticket.descripcion && (
                          <p className="text-xs text-gray-600 mb-2 line-clamp-2">
                            {ticket.descripcion}
                          </p>
                        )}

                        <div className="flex items-center justify-between text-xs">
                          <span className={`font-medium ${config.text}`}>
                            {ticket.estado.replace(/_/g, " ")}
                          </span>
                          <span className="text-gray-500">
                            {ticket.itemsEquipo?.length || 0} equipo{ticket.itemsEquipo?.length !== 1 ? "s" : ""}
                          </span>
                        </div>

                        {ticket.reportadoPorNombre && (
                          <div className="mt-2 pt-2 border-t border-gray-200/50">
                            <span className="text-xs text-gray-500">
                              Reportado por: <span className="font-medium text-gray-700">{ticket.reportadoPorNombre}</span>
                            </span>
                          </div>
                        )}

                        <div className="mt-2 pt-2 border-t border-gray-200/50">
                          <span className="text-xs text-gray-400">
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
                className="bg-white p-6 rounded-lg shadow-xl w-full max-w-md max-h-[90vh] overflow-y-auto relative"
                role="dialog"
                aria-modal="true"
              >
                <button
                  onClick={() => setSelectedEquipo(null)}
                  className="absolute top-2 right-2 text-gray-500 hover:text-black"
                  aria-label="Cerrar"
                >
                  ✕
                </button>

                <h4 className="font-bold text-lg mb-4">Información del Equipo</h4>

                <div className="space-y-3">
                  <div>
                    <span className="text-sm text-gray-600">Tipo de equipo:</span>
                    <p className="font-semibold">{selectedEquipo.equipo.tipo.nombre}</p>
                  </div>

                  {selectedEquipo.equipo.marca && (
                    <div>
                      <span className="text-sm text-gray-600">Marca:</span>
                      <p className="font-semibold">{selectedEquipo.equipo.marca.nombre}</p>
                    </div>
                  )}

                  {selectedEquipo.equipo.modelo && (
                    <div>
                      <span className="text-sm text-gray-600">Modelo:</span>
                      <p className="font-semibold">{selectedEquipo.equipo.modelo.nombre}</p>
                    </div>
                  )}

                  {selectedEquipo.equipo.codigoQR && (
                    <div>
                      <span className="text-sm text-gray-600 mb-2 block">Código QR:</span>
                      <div className="flex flex-col items-center gap-3 p-4 bg-white border border-gray-200 rounded-lg">
                        <QRCode
                          value={selectedEquipo.equipo.codigoQR}
                          size={180}
                          level="M"
                        />
                        <p className="font-semibold font-mono text-sm text-gray-700">
                          {selectedEquipo.equipo.codigoQR}
                        </p>
                      </div>
                    </div>
                  )}

                  <div>
                    <span className="text-sm text-gray-600">Rol:</span>
                    <p className="font-semibold">
                      {selectedEquipo.equipo.rol === "DOCENTE" ? "Docente" : "Estudiante"}
                    </p>
                  </div>

                  <div>
                    <span className="text-sm text-gray-600">Estados:</span>
                    <div className="space-y-2 mt-2">
                      <div className="flex items-center gap-2">
                        <span
                          className={`w-3 h-3 rounded-full ${getEstadoColor(
                            selectedEquipo.equipo.estadoOperativo,
                            selectedEquipo.equipo.estadoTecnico
                          )}`}
                        ></span>
                        <div>
                          <p className="text-xs text-gray-500">Operativo:</p>
                          <span className="font-semibold">
                            {getEstadoLabel("operativo", selectedEquipo.equipo.estadoOperativo)}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <span
                          className={`w-3 h-3 rounded-full ${getEstadoColor(
                            selectedEquipo.equipo.estadoOperativo,
                            selectedEquipo.equipo.estadoTecnico
                          )}`}
                        ></span>
                        <div>
                          <p className="text-xs text-gray-500">Técnico:</p>
                          <span className="font-semibold">
                            {getEstadoLabel("tecnico", selectedEquipo.equipo.estadoTecnico)}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div>
                    <span className="text-sm text-gray-600">Posición:</span>
                    <p className="font-semibold">
                      Fila {selectedEquipo.slot.y + 1}, Columna {selectedEquipo.slot.x + 1}
                    </p>
                  </div>
                </div>

                <div className="mt-6 flex flex-col gap-2">
                  <div className="flex gap-2">
                    <Link
                      href={`/admin/equipos/detalle/${selectedEquipo.equipo.id}`}
                      className="flex-1 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-center rounded-lg transition font-medium"
                    >
                      Ver Historial
                    </Link>
                    <button
                      onClick={() => setSelectedEquipo(null)}
                      className="px-4 py-2 bg-gray-600 hover:bg-gray-700 text-white rounded-lg transition font-medium"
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
                className="bg-white rounded-xl shadow-2xl w-full max-w-3xl max-h-[90vh] overflow-y-auto relative"
                role="dialog"
                aria-modal="true"
              >
                {/* Header */}
                <div className="sticky top-0 bg-white border-b px-6 py-4 rounded-t-xl z-10">
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex-1">
                      <div className="flex items-center gap-3 mb-2">
                        <FileText className="w-6 h-6 text-red-600" />
                        <h2 className="text-xl font-bold text-gray-900">
                          {selectedTicket.titulo}
                        </h2>
                      </div>
                      {selectedTicket.descripcion && (
                        <p className="text-sm text-gray-600">
                          {selectedTicket.descripcion}
                        </p>
                      )}
                    </div>
                    <button
                      onClick={() => setSelectedTicket(null)}
                      className="text-gray-400 hover:text-gray-600 transition p-2 hover:bg-gray-100 rounded-lg"
                      aria-label="Cerrar"
                    >
                      <span className="text-2xl leading-none">×</span>
                    </button>
                  </div>

                  {/* Estado y metadata */}
                  <div className="flex flex-wrap items-center gap-3 mt-4">
                    {(() => {
                      const estadoConfig = {
                        PENDIENTE: { bg: "bg-yellow-100", text: "text-yellow-800", label: "Pendiente" },
                        EN_REVISION: { bg: "bg-blue-100", text: "text-blue-800", label: "En Revisión" },
                        REPARADO: { bg: "bg-green-100", text: "text-green-800", label: "Reparado" },
                        CERRADO: { bg: "bg-gray-100", text: "text-gray-800", label: "Cerrado" },
                        CANCELADO: { bg: "bg-red-100", text: "text-red-800", label: "Cancelado" },
                      };
                      const config = estadoConfig[selectedTicket.estado as keyof typeof estadoConfig] || estadoConfig.PENDIENTE;
                      return (
                        <span className={`px-3 py-1 rounded-full text-sm font-semibold ${config.bg} ${config.text}`}>
                          {config.label}
                        </span>
                      );
                    })()}
                    <span className="text-sm text-gray-500">
                      #{selectedTicket.id}
                    </span>
                    <span className="text-sm text-gray-500">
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
                  <div className="bg-gray-50 rounded-lg p-4">
                    <h3 className="text-sm font-semibold text-gray-700 mb-3">
                      Información del Reporte
                    </h3>
                    <div className="grid grid-cols-2 gap-4 text-sm">
                      <div>
                        <span className="text-gray-600">Reportado por:</span>
                        <p className="font-medium text-gray-900">
                          {selectedTicket.reportadoPorNombre || "Sistema"}
                        </p>
                      </div>
                      {selectedTicket.asignadoANombre && (
                        <div>
                          <span className="text-gray-600">Asignado a:</span>
                          <p className="font-medium text-gray-900">
                            {selectedTicket.asignadoANombre}
                          </p>
                        </div>
                      )}
                      {selectedTicket.fechaCierre && (
                        <div>
                          <span className="text-gray-600">Fecha de cierre:</span>
                          <p className="font-medium text-gray-900">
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

                  {/* Equipos afectados */}
                  <div>
                    <h3 className="text-sm font-semibold text-gray-700 mb-3 flex items-center gap-2">
                      <Monitor className="w-4 h-4" />
                      Equipos Afectados ({selectedTicket.itemsEquipo?.length || 0})
                    </h3>
                    <div className="space-y-3">
                      {selectedTicket.itemsEquipo?.map((item: any, index: number) => {
                        const itemEstadoConfig = {
                          PENDIENTE: { bg: "bg-yellow-50", border: "border-yellow-200", text: "text-yellow-700" },
                          EN_REVISION: { bg: "bg-blue-50", border: "border-blue-200", text: "text-blue-700" },
                          REPARADO: { bg: "bg-green-50", border: "border-green-200", text: "text-green-700" },
                          CERRADO: { bg: "bg-gray-50", border: "border-gray-200", text: "text-gray-700" },
                          CANCELADO: { bg: "bg-red-50", border: "border-red-200", text: "text-red-700" },
                        };
                        const itemConfig = itemEstadoConfig[item.estado as keyof typeof itemEstadoConfig] || itemEstadoConfig.PENDIENTE;

                        return (
                          <div
                            key={item.id}
                            className={`border rounded-lg p-4 ${itemConfig.border} ${itemConfig.bg}`}
                          >
                            <div className="flex items-start justify-between mb-3">
                              <div className="flex items-center gap-3">
                                <Monitor className="w-5 h-5 text-gray-600" />
                                <div>
                                  <p className="font-semibold text-gray-900">
                                    {item.equipo?.tipo?.nombre || "Equipo"}
                                    {item.equipo?.codigoQR && (
                                      <span className="ml-2 text-xs font-mono text-gray-500">
                                        {item.equipo.codigoQR}
                                      </span>
                                    )}
                                  </p>
                                  {(item.equipo?.marca || item.equipo?.modelo) && (
                                    <p className="text-xs text-gray-600">
                                      {item.equipo?.marca?.nombre} {item.equipo?.modelo?.nombre}
                                    </p>
                                  )}
                                </div>
                              </div>
                              <span className={`px-2 py-1 rounded text-xs font-medium ${itemConfig.text} bg-white/50`}>
                                {item.estado.replace(/_/g, " ")}
                              </span>
                            </div>

                            {item.tipoFalla && (
                              <div className="mb-2">
                                <span className="inline-flex items-center gap-1 px-2 py-1 bg-white/70 rounded text-xs font-medium text-gray-700">
                                  <AlertTriangle className="w-3 h-3" />
                                  {item.tipoFalla.nombre}
                                </span>
                              </div>
                            )}

                            <div className="bg-white/70 rounded p-3 text-sm">
                              <p className="text-gray-700">
                                {item.descripcionFalla}
                              </p>
                            </div>

                            {item.notasTecnico && (
                              <div className="mt-3 bg-blue-50/70 border-l-2 border-blue-400 pl-3 py-2">
                                <p className="text-xs font-semibold text-blue-900 mb-1">
                                  Notas del Técnico:
                                </p>
                                <p className="text-sm text-blue-800">
                                  {item.notasTecnico}
                                </p>
                              </div>
                            )}

                            {item.fechaResolucion && (
                              <div className="mt-2 text-xs text-gray-500">
                                Resuelto el {new Date(item.fechaResolucion).toLocaleString("es-ES", {
                                  day: "2-digit",
                                  month: "short",
                                  year: "numeric",
                                  hour: "2-digit",
                                  minute: "2-digit",
                                })}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Comentarios */}
                  {selectedTicket.comentarios && selectedTicket.comentarios.length > 0 && (
                    <div>
                      <h3 className="text-sm font-semibold text-gray-700 mb-3">
                        Comentarios ({selectedTicket.comentarios.length})
                      </h3>
                      <div className="space-y-3">
                        {selectedTicket.comentarios.map((comentario: any) => (
                          <div
                            key={comentario.id}
                            className="bg-gray-50 rounded-lg p-3 border border-gray-200"
                          >
                            <div className="flex items-start justify-between mb-2">
                              <div>
                                <p className="font-semibold text-sm text-gray-900">
                                  {comentario.autorNombre}
                                </p>
                                <p className="text-xs text-gray-500">
                                  {comentario.autorTipo === "DOCENTE" ? "Docente" : "Soporte Técnico"}
                                </p>
                              </div>
                              <span className="text-xs text-gray-400">
                                {new Date(comentario.createdAt).toLocaleString("es-ES", {
                                  day: "2-digit",
                                  month: "short",
                                  hour: "2-digit",
                                  minute: "2-digit",
                                })}
                              </span>
                            </div>
                            <p className="text-sm text-gray-700">
                              {comentario.mensaje}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Footer */}
                <div className="sticky bottom-0 bg-gray-50 border-t px-6 py-4 rounded-b-xl">
                  <button
                    onClick={() => setSelectedTicket(null)}
                    className="w-full px-4 py-2 bg-gray-200 hover:bg-gray-300 text-gray-800 rounded-lg font-medium transition"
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
