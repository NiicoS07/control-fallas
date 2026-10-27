"use client";
import { apiFetch } from "@/lib/api/client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { createPortal } from "react-dom";
import Link from "next/link";
import {
  Projector,
  User,
  AlertTriangle,
  Settings,
  ArrowLeft,
  Clock,
  QrCode,
  X,
} from "lucide-react";
import { TipoIcon } from "@/components/ui/TipoIcon";
import QRCode from "react-qr-code";
import LoadingSpinner from "@/app/components/LoadingSpinner";
import { getRealtimeClient, getRealtimeProviderName } from "@/lib/realtime";
import { queryKeys } from "@/lib/realtime/query-keys";
import { useTenantId } from "@/hooks/useRealtimeLabs";

type SlotType = "PROYECTOR" | "VACIO";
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

interface Aula {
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

export default function AulaViewPage() {
  const params = useParams();
  const router = useRouter();
  const aulaId = Number(params.id);

  const [aula, setAula] = useState<Aula | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedEquipo, setSelectedEquipo] = useState<{
    equipo: Equipo;
    slot: Slot;
  } | null>(null);
  const tenantId = useTenantId();

  useEffect(() => {
    let isMounted = true;

    async function fetchData() {
      try {
        const res = await apiFetch(`/api/aulas/${aulaId}`, { cache: "no-store" });
        const data = await res.json();
        if (isMounted) {
          setAula(data);
        }
      } catch (e) {
        console.error("Error al obtener aula:", e);
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    }

    fetchData();

    // Obtener cliente de tiempo real (Firebase o BroadcastChannel según config)
    const client = getRealtimeClient();
    console.log(`📡 Listeners activos en /aulas/${aulaId}`);

    const handleUpdate = () => {
      console.log(`🔔 Evento recibido en /aulas/${aulaId}`);
      if (isMounted) {
        fetchData();
      }
    };

    const isSocket = getRealtimeProviderName() === "socket";
    if (isSocket && !tenantId) {
      // Sesión aún cargando: sin tenantId no hay queryKey válido.
      return () => {
        isMounted = false;
      };
    }

    // Página de un aula específica: con el provider socket se escuchan las
    // queryKeys reales que afectan esta aula (lista global de equipos +
    // layout del aula puntual); con broadcast/firebase se mantiene el
    // contrato legacy de canales.
    const unsubEquipos = isSocket
      ? client.subscribe(queryKeys.equipmentList(tenantId!), handleUpdate)
      : client.subscribe("equipos-updated", handleUpdate);
    const unsubAulaLayout = isSocket
      ? client.subscribe(queryKeys.classroomLayout(tenantId!, aulaId), handleUpdate)
      : client.subscribe("aulas", handleUpdate);

    return () => {
      isMounted = false;
      unsubEquipos();
      unsubAulaLayout();
      console.log(`📡 Listeners cerrados en /aulas/${aulaId}`);
    };
  }, [aulaId, tenantId]);

  // Bloquear scroll cuando el modal está abierto
  useEffect(() => {
    if (!selectedEquipo) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [selectedEquipo]);

  if (loading) {
    return <LoadingSpinner message="Cargando aula..." />;
  }

  if (!aula) {
    return (
      <div className="min-h-screen bg-slate-100 flex items-center justify-center">
        <div className="text-center">
          <p className="text-gray-500 mb-4">Aula no encontrada</p>
          <Link
            href="/inicio"
            className="px-4 py-2 bg-[var(--theme-button-primary-bg)] hover:bg-[var(--theme-button-primary-hover-bg)] text-[var(--theme-button-primary-text)] rounded-lg"
          >
            Volver al inicio
          </Link>
        </div>
      </div>
    );
  }

  function getEstiloEquipo(estadoOperativo: EstadoOperativo, estadoTecnico: EstadoTecnico): { slot: string; dot: string } {
    if (estadoOperativo === "DADO_BAJA") {
      return {
        slot: "bg-gray-600 border-gray-700 text-white dark:bg-zinc-700 dark:border-zinc-500 dark:text-gray-100",
        dot: "bg-gray-600",
      };
    }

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
          {equipo.rol === "DOCENTE" && (
            <User className="absolute -bottom-0.5 -right-0.5 w-4 h-4 sm:w-5 sm:h-5 bg-blue-500 text-white rounded-full p-0.5" />
          )}
          {(equipo.estadoTecnico !== "OK" || equipo.estadoOperativo === "DADO_BAJA" || equipo.estadoOperativo === "INACTIVO") && (
            <AlertTriangle className="absolute -top-1 -right-1 w-3 h-3 sm:w-4 sm:h-4 text-red-600 bg-white rounded-full p-0.5" />
          )}
        </button>
      );
    }

    // Slot vacío
    return (
      <div className={`${baseClasses} bg-gray-50 border border-gray-200 shadow-inner opacity-70`}>
      </div>
    );
  }

  const equiposAsignados = aula.layoutJson?.flat().filter((s) => s.equipo && s.type === "PROYECTOR").length || 0;
  const totalSlots = aula.layoutJson?.flat().filter((s) => s.type === "PROYECTOR").length || 0;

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
                {aula.nombre}
                {aula.numero && (
                  <span className="ml-2 text-sm bg-gray-100 px-2 py-1 rounded">
                    N° {aula.numero}
                  </span>
                )}
              </h1>
              {aula.piso && (
                <p className="text-sm text-gray-600">{aula.piso.nombre}</p>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Contenido principal */}
      <main className="container mx-auto px-4 py-6">
        <div className="grid grid-cols-1 md:grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Layout del aula (100% en móvil y tablet, 2/3 en desktop) */}
          <div className="lg:col-span-2">
            <div className="bg-white rounded-xl shadow p-4 md:p-6">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-lg font-semibold">Layout del Aula</h2>
                <Link
                  href={`/admin/aulas/${aulaId}/equipos`}
                  className="flex items-center gap-1 text-sky-600 hover:text-sky-700 font-medium text-sm"
                >
                  <Settings className="w-4 h-4" />
                  Asignar equipos
                </Link>
              </div>

              {!aula.layoutJson || aula.layoutJson.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-64">
                  <p className="text-gray-500 mb-3 text-sm text-center">
                    Esta aula no tiene un layout definido.
                  </p>
                  <Link
                    href={`/admin/aulas/${aulaId}/layout`}
                    className="px-4 py-2 bg-[var(--theme-button-primary-bg)] hover:bg-[var(--theme-button-primary-hover-bg)] text-[var(--theme-button-primary-text)] text-sm rounded-lg shadow-sm transition"
                  >
                    Definir layout
                  </Link>
                </div>
              ) : (
                <>
                  {/* Grid del layout - scroll solo en móvil */}
                  <div className="w-full relative overflow-x-auto md:overflow-x-visible overflow-y-hidden mb-4">
                    <div className="flex flex-col gap-1.5 md:gap-2 min-w-max md:min-w-0 px-1 pt-2 pb-2">
                      {aula.layoutJson.map((row, y) => (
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
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Historial de fallas (100% en móvil/tablet, 1/3 en desktop) */}
          <div className="lg:col-span-1">
            <div className="bg-white rounded-xl shadow p-4 md:p-6">
              <div className="flex items-center gap-2 mb-4">
                <Clock className="w-5 h-5 text-gray-600" />
                <h2 className="text-lg font-semibold">Historial de Fallas</h2>
              </div>

              {/* Placeholder para implementación futura */}
              <div className="text-center py-8">
                <div className="mb-3">
                  <Clock className="w-12 h-12 mx-auto text-gray-300" />
                </div>
                <p className="text-gray-500 text-sm mb-2">
                  El historial de fallas será implementado próximamente
                </p>
                <p className="text-gray-400 text-xs">
                  Aquí podrás ver un registro de todas las fallas reportadas en esta aula
                </p>
              </div>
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

                    <div>
                      <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">Posición</p>
                      <p className="font-medium dark:text-white">
                        Fila {selectedEquipo.slot.y + 1}, Columna {selectedEquipo.slot.x + 1}
                      </p>
                    </div>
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
    </div>
  );
}
