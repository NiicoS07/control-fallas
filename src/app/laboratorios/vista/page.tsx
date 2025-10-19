"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import {
  Monitor,
  User,
  Users,
  Projector,
  AlertTriangle,
  Settings,
} from "lucide-react";
import LoadingSpinner from "@/app/components/LoadingSpinner";

type SlotType = "ESTUDIANTE" | "DOCENTE" | "PROYECTOR" | "PASILLO" | "BLOQUEADO" | "VACIO";
type EstadoEquipo = "ACTIVO" | "INACTIVO" | "FALLA_REPORTADA" | "EN_REPARACION" | "DADO_BAJA";

interface Equipo {
  id: number;
  codigoQR?: string;
  tipo: { nombre: string };
  marca?: { nombre: string };
  modelo?: { nombre: string };
  rol?: "ESTUDIANTE" | "DOCENTE";
  estado: EstadoEquipo;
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

interface Piso {
  id: number;
  nombre: string;
  tipo: "LABORATORIO" | "AULA";
}

export default function VistaLaboratoriosPage() {
  const [laboratorios, setLaboratorios] = useState<Laboratorio[]>([]);
  const [pisos, setPisos] = useState<Piso[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedEquipo, setSelectedEquipo] = useState<{
    equipo: Equipo;
    slot: Slot;
    labNombre: string;
  } | null>(null);

  useEffect(() => {
    let isMounted = true;

    async function fetchData() {
      try {
        const [resLabs, resPisos] = await Promise.all([
          fetch("/api/laboratorios", { cache: "no-store" }),
          fetch("/api/pisos", { cache: "no-store" }),
        ]);
        const labsData = await resLabs.json();
        const allPisos = await resPisos.json();
        const pisosData: Piso[] = Array.isArray(allPisos)
          ? allPisos.filter((p: Piso) => p.tipo === "LABORATORIO")
          : [];

        if (isMounted) {
          setLaboratorios(labsData);
          setPisos(pisosData);
        }
      } catch (e) {
        console.error("Error al obtener laboratorios:", e);
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    }

    fetchData();

    // Escuchar actualizaciones en tiempo real via BroadcastChannel
    let bcEquipos: BroadcastChannel | null = null;
    let bcLabs: BroadcastChannel | null = null;

    try {
      bcEquipos = new BroadcastChannel("equipos-updated");
      bcLabs = new BroadcastChannel("labs");

      const handleEquipoUpdate = () => {
        console.log("🔔 Evento recibido: equipos-updated");
        if (isMounted) {
          fetchData();
        }
      };

      const handleLabUpdate = (e: MessageEvent) => {
        console.log("🔔 Evento recibido: labs", e.data);
        if (isMounted && e?.data?.type === "labs-updated") {
          fetchData();
        }
      };

      bcEquipos.onmessage = handleEquipoUpdate;
      bcLabs.onmessage = handleLabUpdate;

      console.log("📡 Listeners activos en /laboratorios/vista");
    } catch (e) {
      console.warn("BroadcastChannel no disponible:", e);
    }

    return () => {
      isMounted = false;
      if (bcEquipos) {
        bcEquipos.close();
      }
      if (bcLabs) {
        bcLabs.close();
      }
      console.log("📡 Listeners cerrados en /laboratorios/vista");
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
    return <LoadingSpinner message="Cargando laboratorios..." />;
  }

  // Agrupar laboratorios por piso
  const labsPorPiso = pisos.map((piso) => ({
    piso,
    labs: laboratorios.filter((lab) => lab.pisoId === piso.id),
  }));

  const labsSinPiso = laboratorios.filter((lab) => !lab.pisoId);

  function getEstadoColor(estado: EstadoEquipo): string {
    switch (estado) {
      case "ACTIVO":
        return "bg-green-500";
      case "INACTIVO":
        return "bg-blue-500";
      case "FALLA_REPORTADA":
        return "bg-red-500";
      case "EN_REPARACION":
        return "bg-yellow-500";
      case "DADO_BAJA":
        return "bg-gray-600";
      default:
        return "bg-gray-300";
    }
  }

  function getEstadoLabel(estado: EstadoEquipo): string {
    switch (estado) {
      case "ACTIVO":
        return "Activo";
      case "INACTIVO":
        return "Inactivo";
      case "FALLA_REPORTADA":
        return "Falla Reportada";
      case "EN_REPARACION":
        return "En Reparación";
      case "DADO_BAJA":
        return "Dado de Baja";
      default:
        return "Desconocido";
    }
  }

  function renderSlot(slot: Slot, lab: Laboratorio) {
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
        <div className={`${baseClasses} bg-purple-50 border-2 border-purple-300`}>
          <Projector className="w-4 h-4 sm:w-5 sm:h-5 md:w-6 md:h-6 text-purple-600" />
        </div>
      );
    }

    // Proyector con equipo
    if (slot.type === "PROYECTOR" && slot.equipo) {
      const equipo = slot.equipo;

      // Colores según el estado
      let bgColor = "bg-green-50";
      let borderColor = "border-green-300";
      let textColor = "text-green-700";

      if (equipo.estado === "FALLA_REPORTADA") {
        bgColor = "bg-red-50";
        borderColor = "border-red-300";
        textColor = "text-red-800";
      } else if (equipo.estado === "EN_REPARACION") {
        bgColor = "bg-amber-50";
        borderColor = "border-amber-400";
        textColor = "text-amber-800";
      } else if (equipo.estado === "INACTIVO") {
        bgColor = "bg-blue-50";
        borderColor = "border-blue-300";
        textColor = "text-blue-700";
      } else if (equipo.estado === "DADO_BAJA") {
        bgColor = "bg-gray-600";
        borderColor = "border-gray-700";
        textColor = "text-white";
      }

      return (
        <button
          onClick={() => setSelectedEquipo({ equipo, slot, labNombre: lab.nombre })}
          className={`${baseClasses} ${bgColor} ${borderColor} ${textColor} border rounded-xl font-semibold hover:scale-[1.04] hover:z-10 relative transition-transform duration-150 ease-out cursor-pointer`}
        >
          <Projector className="w-4 h-4 sm:w-5 sm:h-5 md:w-6 md:h-6" />
          {equipo.estado !== "ACTIVO" && (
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

    // Colores según el estado (aplica tanto a estudiantes como docentes)
    let bgColor = "bg-green-50";
    let borderColor = "border-green-300";
    let textColor = "text-green-700";

    if (equipo.estado === "FALLA_REPORTADA") {
      // Rojo para fallas reportadas
      bgColor = "bg-red-50";
      borderColor = "border-red-300";
      textColor = "text-red-800";
    } else if (equipo.estado === "EN_REPARACION") {
      // Amarillo para equipos en reparación
      bgColor = "bg-amber-50";
      borderColor = "border-amber-400";
      textColor = "text-amber-800";
    } else if (equipo.estado === "INACTIVO") {
      // Azul para inactivos
      bgColor = "bg-blue-50";
      borderColor = "border-blue-300";
      textColor = "text-blue-700";
    } else if (equipo.estado === "DADO_BAJA") {
      bgColor = "bg-gray-600";
      borderColor = "border-gray-700";
      textColor = "text-white";
    } else if (equipo.estado === "ACTIVO" && equipo.rol === "DOCENTE") {
      // Azul solo para PC docente cuando está ACTIVO
      bgColor = "bg-blue-50";
      borderColor = "border-blue-300";
      textColor = "text-blue-700";
    }

    // Ícono diferente para PC del docente
    const Icon = equipo.rol === "DOCENTE" ? User : Monitor;

    return (
      <button
        onClick={() => setSelectedEquipo({ equipo, slot, labNombre: lab.nombre })}
        className={`${baseClasses} ${bgColor} ${borderColor} ${textColor} border rounded-xl font-semibold hover:scale-[1.04] hover:z-10 relative transition-transform duration-150 ease-out cursor-pointer`}
      >
        <Icon className="w-4 h-4 sm:w-5 sm:h-5 md:w-6 md:h-6" />
        {equipo.estado !== "ACTIVO" && (
          <AlertTriangle className="absolute -top-1 -right-1 w-3 h-3 sm:w-4 sm:h-4 text-red-600 bg-white rounded-full p-0.5" />
        )}
      </button>
    );
  }

  function renderLabLayout(lab: Laboratorio) {
    if (!lab.layoutJson || lab.layoutJson.length === 0) {
      return (
        <div className="flex flex-col items-center justify-center h-48">
          <p className="text-gray-500 mb-3 text-sm text-center">
            Este laboratorio no tiene un layout definido.
          </p>
          <Link
            href={`/admin/laboratorios/${lab.id}/layout`}
            className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-sm rounded-lg shadow-sm transition"
          >
            Definir layout del laboratorio
          </Link>
        </div>
      );
    }

    const equiposAsignados = lab.layoutJson.flat().filter((s) => s.equipo).length;
    const totalSlots = lab.layoutJson
      .flat()
      .filter((s) => s.type === "ESTUDIANTE" || s.type === "DOCENTE").length;

    if (totalSlots === 0) {
      return (
        <div className="flex flex-col items-center justify-center h-48">
          <p className="text-gray-500 mb-3 text-sm text-center">
            Este laboratorio no tiene slots de equipos configurados.
          </p>
          <Link
            href={`/admin/laboratorios/${lab.id}/layout`}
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
            {lab.layoutJson.map((row, y) => (
              <div key={y} className="flex justify-center gap-2 sm:gap-3">
                {row.map((slot, x) => (
                  <div key={`${x}-${y}`}>{renderSlot(slot, lab)}</div>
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
            href={`/admin/laboratorios/${lab.id}/equipos`}
            className="flex items-center gap-1 text-blue-600 hover:text-blue-700 font-medium"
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
            <h1 className="text-2xl font-bold text-gray-800">Laboratorios - Vista de Equipos</h1>
            <p className="text-gray-600">
              Visualiza el estado de los equipos en cada laboratorio
            </p>
          </div>
          <Link
            href="/admin/laboratorios"
            className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-sm rounded-lg shadow transition"
          >
            Gestionar Laboratorios
          </Link>
        </div>
      </header>

      <main className="container mx-auto px-4 pb-10">
        <div className="space-y-6">
          {labsPorPiso.length === 0 && labsSinPiso.length === 0 ? (
            <div className="bg-white rounded-xl shadow p-8 text-center">
              <p className="text-gray-500 mb-4">No hay laboratorios registrados.</p>
              <Link
                href="/admin/laboratorios"
                className="inline-block px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-lg"
              >
                Crear primer laboratorio
              </Link>
            </div>
          ) : (
            <>
              {labsPorPiso.map(({ piso, labs }) => {
                if (labs.length === 0) return null;
                return (
                  <section key={piso.id} className="space-y-4">
                    <div className="flex items-center justify-between">
                      <h2 className="text-lg font-semibold text-gray-800">{piso.nombre}</h2>
                      <span className="text-sm bg-gray-100 px-2 py-1 rounded">
                        {labs.length} {labs.length === 1 ? "laboratorio" : "laboratorios"}
                      </span>
                    </div>
                    {labs.map((lab) => (
                      <div key={lab.id} className="bg-white rounded-xl shadow p-4 flex flex-col gap-3">
                        <div className="flex items-center justify-between">
                          <h3 className="font-semibold">{lab.nombre}</h3>
                          {lab.numero && (
                            <span className="text-sm bg-gray-100 px-2 py-1 rounded">
                              N° {lab.numero}
                            </span>
                          )}
                        </div>
                        {renderLabLayout(lab)}
                      </div>
                    ))}
                  </section>
                );
              })}

              {labsSinPiso.length > 0 && (
                <section className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="text-lg font-semibold text-gray-800">Sin piso asignado</h2>
                    <span className="text-sm bg-gray-100 px-2 py-1 rounded">
                      {labsSinPiso.length}{" "}
                      {labsSinPiso.length === 1 ? "laboratorio" : "laboratorios"}
                    </span>
                  </div>
                  {labsSinPiso.map((lab) => (
                    <div key={lab.id} className="bg-white rounded-xl shadow p-4 flex flex-col gap-3">
                      <div className="flex items-center justify-between">
                        <h3 className="font-semibold">{lab.nombre}</h3>
                        {lab.numero && (
                          <span className="text-sm bg-gray-100 px-2 py-1 rounded">
                            N° {lab.numero}
                          </span>
                        )}
                      </div>
                      {renderLabLayout(lab)}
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
                className="bg-white p-6 rounded-lg shadow-xl w-full max-w-md relative"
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
                    <span className="text-sm text-gray-600">Laboratorio:</span>
                    <p className="font-semibold">{selectedEquipo.labNombre}</p>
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
                      <span className="text-sm text-gray-600">Código QR:</span>
                      <p className="font-semibold font-mono text-sm">
                        {selectedEquipo.equipo.codigoQR}
                      </p>
                    </div>
                  )}

                  <div>
                    <span className="text-sm text-gray-600">Rol:</span>
                    <p className="font-semibold">
                      {selectedEquipo.equipo.rol === "DOCENTE" ? "Docente" : "Estudiante"}
                    </p>
                  </div>

                  <div>
                    <span className="text-sm text-gray-600">Estado:</span>
                    <div className="flex items-center gap-2 mt-1">
                      <span
                        className={`w-3 h-3 rounded-full ${getEstadoColor(
                          selectedEquipo.equipo.estado
                        )}`}
                      ></span>
                      <span className="font-semibold">
                        {getEstadoLabel(selectedEquipo.equipo.estado)}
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
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
