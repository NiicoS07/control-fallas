"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import {
  Monitor,
  User,
  Projector,
  AlertTriangle,
  Settings,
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

interface Piso {
  id: number;
  nombre: string;
  tipo: "LABORATORIO" | "AULA";
}

export default function VistaAulasPage() {
  const [aulas, setAulas] = useState<Aula[]>([]);
  const [pisos, setPisos] = useState<Piso[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedEquipo, setSelectedEquipo] = useState<{
    equipo: Equipo;
    slot: Slot;
    aulaNombre: string;
  } | null>(null);

  useEffect(() => {
    let isMounted = true;

    async function fetchData() {
      try {
        const [resAulas, resPisos] = await Promise.all([
          fetch("/api/aulas", { cache: "no-store" }),
          fetch("/api/pisos", { cache: "no-store" }),
        ]);
        const aulasData = await resAulas.json();
        const allPisos = await resPisos.json();
        const pisosData: Piso[] = Array.isArray(allPisos)
          ? allPisos.filter((p: Piso) => p.tipo === "AULA")
          : [];

        if (isMounted) {
          setAulas(aulasData);
          setPisos(pisosData);
        }
      } catch (e) {
        console.error("Error al obtener aulas:", e);
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    }

    fetchData();

    // Obtener cliente de tiempo real (Firebase o BroadcastChannel según config)
    const client = getRealtimeClient();
    console.log("📡 Listeners activos en /aulas/vista");

    // Escuchar cambios en equipos
    const unsubEquipos = client.subscribe("equipos-updated", () => {
      console.log("🔔 Evento recibido: equipos-updated");
      if (isMounted) {
        fetchData();
      }
    });

    // Escuchar cambios en aulas
    const unsubAulas = client.subscribe("aulas", (data: any) => {
      console.log("🔔 Evento recibido: aulas", data);
      if (isMounted && data?.type === "aulas-updated") {
        fetchData();
      }
    });

    return () => {
      isMounted = false;
      unsubEquipos();
      unsubAulas();
      console.log("📡 Listeners cerrados en /aulas/vista");
    };
  }, []);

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
    return <LoadingSpinner message="Cargando aulas..." />;
  }

  // Agrupar aulas por piso
  const aulasPorPiso = pisos.map((piso) => ({
    piso,
    aulas: aulas.filter((aula) => aula.pisoId === piso.id),
  }));

  const aulasSinPiso = aulas.filter((aula) => !aula.pisoId);

  const ESTADO_STYLES: Record<EstadoTecnico, { slot: string; dot: string }> = {
    OK: {
      slot: "bg-green-50 border-green-300 text-green-700 dark:bg-green-500/20 dark:border-green-400/60 dark:text-green-200",
      dot: "bg-green-500",
    },
    FALLA_REPORTADA: {
      slot: "bg-red-50 border-red-300 text-red-800 dark:bg-red-500/20 dark:border-red-400/60 dark:text-red-200",
      dot: "bg-red-500",
    },
    EN_REPARACION: {
      slot: "bg-yellow-50 border-yellow-300 text-yellow-800 dark:bg-yellow-500/20 dark:border-yellow-400/60 dark:text-yellow-200",
      dot: "bg-yellow-500",
    },
    REPARADO: {
      slot: "bg-teal-50 border-teal-300 text-teal-800 dark:bg-teal-500/20 dark:border-teal-400/60 dark:text-teal-200",
      dot: "bg-teal-500",
    },
  };

  const ESTADO_OPERATIVO_STYLES: Record<EstadoOperativo, { slot: string; dot: string }> = {
    ACTIVO: {
      slot: "bg-green-50 border-green-300 text-green-700 dark:bg-green-500/20 dark:border-green-400/60 dark:text-green-200",
      dot: "bg-green-500",
    },
    INACTIVO: {
      slot: "bg-blue-50 border-blue-300 text-blue-700 dark:bg-blue-500/20 dark:border-blue-400/60 dark:text-blue-200",
      dot: "bg-blue-500",
    },
    DADO_BAJA: {
      slot: "bg-gray-600 border-gray-700 text-white dark:bg-zinc-700 dark:border-zinc-500 dark:text-gray-100",
      dot: "bg-gray-600",
    },
  };

  function getEstadoColor(estadoTecnico: EstadoTecnico): string {
    return ESTADO_STYLES[estadoTecnico]?.dot ?? "bg-gray-400";
  }

  function getEstadoLabel(estadoOperativo: EstadoOperativo, estadoTecnico: EstadoTecnico): string {
    // Priority: DADO_BAJA > technical problems > operational state
    if (estadoOperativo === "DADO_BAJA") return "Dado de Baja";

    switch (estadoTecnico) {
      case "FALLA_REPORTADA":
        return "Falla Reportada";
      case "EN_REPARACION":
        return "En Reparación";
      case "REPARADO":
        return "Reparado";
      case "OK":
        return estadoOperativo === "ACTIVO" ? "Activo" : "Inactivo";
      default:
        return "Desconocido";
    }
  }

  function renderSlot(slot: Slot, aula: Aula) {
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
      const estadoStyle = equipo.estadoOperativo === "DADO_BAJA"
        ? ESTADO_OPERATIVO_STYLES.DADO_BAJA
        : (ESTADO_STYLES[equipo.estadoTecnico] ?? ESTADO_STYLES.OK);

      return (
        <button
          onClick={() => setSelectedEquipo({ equipo, slot, aulaNombre: aula.nombre })}
          className={`${baseClasses} border rounded-xl font-semibold hover:scale-[1.04] hover:z-10 relative transition-transform duration-150 ease-out cursor-pointer ${estadoStyle.slot}`}
        >
          <TipoIcon iconName={equipo.tipo.icono} className="w-4 h-4 sm:w-5 sm:h-5 md:w-6 md:h-6" />
          {equipo.rol === "DOCENTE" && (
            <User className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 sm:w-3 sm:h-3 bg-blue-500 text-white rounded-full p-0.5" />
          )}
          {(equipo.estadoTecnico === "FALLA_REPORTADA" || equipo.estadoTecnico === "EN_REPARACION" || equipo.estadoOperativo === "INACTIVO" || equipo.estadoOperativo === "DADO_BAJA") && (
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

  function renderAulaLayout(aula: Aula) {
    if (!aula.layoutJson || aula.layoutJson.length === 0) {
      return (
        <div className="flex flex-col items-center justify-center h-48">
          <p className="text-gray-500 mb-3 text-sm text-center">
            Esta aula no tiene un layout definido.
          </p>
          <Link
            href={`/admin/aulas/${aula.id}/layout`}
            className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-sm rounded-lg shadow-sm transition"
          >
            Definir layout del aula
          </Link>
        </div>
      );
    }

    const equiposAsignados = aula.layoutJson.flat().filter((s) => s.equipo && s.type === "PROYECTOR").length;
    const totalSlots = aula.layoutJson.flat().filter((s) => s.type === "PROYECTOR").length;

    if (totalSlots === 0) {
      return (
        <div className="flex flex-col items-center justify-center h-48">
          <p className="text-gray-500 mb-3 text-sm text-center">
            Esta aula no tiene slots de proyectores configurados.
          </p>
          <Link
            href={`/admin/aulas/${aula.id}/layout`}
            className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-sm rounded-lg shadow-sm transition"
          >
            Configurar layout
          </Link>
        </div>
      );
    }

    return (
      <div className="space-y-3">
        {/* Grid del layout con overflow en móvil */}
        <div className="w-full relative overflow-x-auto overflow-y-hidden">
          <div className="flex flex-col gap-2 min-w-max px-1 pt-2 pb-2">
            {aula.layoutJson.map((row, y) => (
              <div key={y} className="flex justify-center gap-2 sm:gap-3">
                {row.map((slot, x) => (
                  <div key={`${x}-${y}`}>{renderSlot(slot, aula)}</div>
                ))}
              </div>
            ))}
          </div>
        </div>

        {/* Estadísticas y botón */}
        <div className="flex items-center justify-between text-sm pt-2 border-t">
          <span className="text-gray-600">
            {equiposAsignados} / {totalSlots} equipos asignados
          </span>
          <Link
            href={`/admin/aulas/${aula.id}/equipos`}
            className="flex items-center gap-1 text-sky-600 hover:text-sky-700 font-medium"
          >
            <Settings className="w-4 h-4" />
            <span className="hidden sm:inline">Asignar equipos</span>
            <span className="sm:hidden">Asignar</span>
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-100">
      <header className="container mx-auto px-4 py-6">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 mb-4">
          <div>
            <h1 className="text-2xl font-bold text-gray-800">Aulas - Vista de Equipos</h1>
            <p className="text-gray-600">
              Visualiza el estado de los equipos en cada aula
            </p>
          </div>
          <Link
            href="/admin/aulas"
            className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-sm rounded-lg shadow transition"
          >
            Gestionar Aulas
          </Link>
        </div>
      </header>

      <main className="container mx-auto px-4 pb-10">
        <div className="space-y-6">
          {aulasPorPiso.length === 0 && aulasSinPiso.length === 0 ? (
            <div className="bg-white dark:bg-zinc-900 rounded-xl shadow p-8 text-center">
              <p className="text-gray-500 mb-4">No hay aulas registradas.</p>
              <Link
                href="/admin/aulas"
                className="inline-block px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-lg"
              >
                Crear primera aula
              </Link>
            </div>
          ) : (
            <>
              {aulasPorPiso.map(({ piso, aulas: aulasDelPiso }) => {
                if (aulasDelPiso.length === 0) return null;
                return (
                  <section key={piso.id} className="space-y-4">
                    <div className="flex items-center justify-between">
                      <h2 className="text-lg font-semibold text-gray-800">{piso.nombre}</h2>
                      <span className="text-sm bg-gray-100 px-2 py-1 rounded">
                        {aulasDelPiso.length} {aulasDelPiso.length === 1 ? "aula" : "aulas"}
                      </span>
                    </div>
                    {aulasDelPiso.map((aula) => (
                      <div key={aula.id} className="bg-white dark:bg-zinc-900 rounded-xl shadow p-4 flex flex-col gap-3">
                        <div className="flex items-center justify-between">
                          <h3 className="font-semibold">{aula.nombre}</h3>
                          {aula.numero && (
                            <span className="text-sm bg-gray-100 px-2 py-1 rounded">
                              N° {aula.numero}
                            </span>
                          )}
                        </div>
                        {renderAulaLayout(aula)}
                      </div>
                    ))}
                  </section>
                );
              })}

              {aulasSinPiso.length > 0 && (
                <section className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="text-lg font-semibold text-gray-800">Sin piso asignado</h2>
                    <span className="text-sm bg-gray-100 px-2 py-1 rounded">
                      {aulasSinPiso.length} {aulasSinPiso.length === 1 ? "aula" : "aulas"}
                    </span>
                  </div>
                  {aulasSinPiso.map((aula) => (
                    <div key={aula.id} className="bg-white dark:bg-zinc-900 rounded-xl shadow p-4 flex flex-col gap-3">
                      <div className="flex items-center justify-between">
                        <h3 className="font-semibold">{aula.nombre}</h3>
                        {aula.numero && (
                          <span className="text-sm bg-gray-100 px-2 py-1 rounded">
                            N° {aula.numero}
                          </span>
                        )}
                      </div>
                      {renderAulaLayout(aula)}
                    </div>
                  ))}
                </section>
              )}
            </>
          )}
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
                    <span className="text-sm text-gray-600">Aula:</span>
                    <p className="font-semibold">{selectedEquipo.aulaNombre}</p>
                  </div>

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
                    <span className="text-sm text-gray-600">Estado:</span>
                    <div className="flex items-center gap-2 mt-1">
                      <span
                        className={`w-3 h-3 rounded-full ${getEstadoColor(
                          selectedEquipo.equipo.estadoTecnico
                        )}`}
                      ></span>
                      <span className="font-semibold">
                        {getEstadoLabel(selectedEquipo.equipo.estadoOperativo, selectedEquipo.equipo.estadoTecnico)}
                      </span>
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
