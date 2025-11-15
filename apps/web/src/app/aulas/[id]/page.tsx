"use client";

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
} from "lucide-react";
import { TipoIcon } from "@/components/ui/TipoIcon";
import QRCode from "react-qr-code";
import LoadingSpinner from "@/app/components/LoadingSpinner";
import { getRealtimeClient } from "@/lib/realtime";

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

  useEffect(() => {
    let isMounted = true;

    async function fetchData() {
      try {
        const res = await fetch(`/api/aulas/${aulaId}`, { cache: "no-store" });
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

    const unsubEquipos = client.subscribe("equipos-updated", handleUpdate);
    const unsubAulas = client.subscribe("aulas", handleUpdate);

    return () => {
      isMounted = false;
      unsubEquipos();
      unsubAulas();
      console.log(`📡 Listeners cerrados en /aulas/${aulaId}`);
    };
  }, [aulaId]);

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
            className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-lg"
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
            <User className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 sm:w-3 sm:h-3 bg-blue-500 text-white rounded-full p-0.5" />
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
    </div>
  );
}
