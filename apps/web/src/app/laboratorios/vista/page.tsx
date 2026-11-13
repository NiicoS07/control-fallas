"use client";
import { etiquetaEstado } from "@/lib/estados/presentacion";
import { apiFetch } from "@/lib/api/client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useSession } from "next-auth/react";
import {
  Monitor,
  User,
  Users,
  Projector,
  AlertTriangle,
  Settings,
  QrCode,
  X,
  Info,
  ArrowRight,
} from "lucide-react";
import { TipoIcon } from "@/components/ui/TipoIcon";
import QRCode from "react-qr-code";
import PlanoSkeleton from "@/components/laboratorios/PlanoSkeleton";
import { useRealtimeSync } from "@/hooks/useRealtimeSync";
import { esClicNormal } from "@/lib/esClicNormal";
import { hrefDetalleEquipo } from "@/lib/equipo-enlace";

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

interface Piso {
  id: number;
  nombre: string;
  tipo: "LABORATORIO" | "AULA";
}

export default function VistaLaboratoriosPage() {
  const router = useRouter();
  const { data: session } = useSession();
  const esAdmin = (session?.user as { rol?: string } | undefined)?.rol === "ADMIN";
  const [laboratorios, setLaboratorios] = useState<Laboratorio[]>([]);
  const [pisos, setPisos] = useState<Piso[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedEquipo, setSelectedEquipo] = useState<{
    equipo: Equipo;
    slot: Slot;
    labNombre: string;
  } | null>(null);

  // Función de carga de datos
  async function fetchData() {
    try {
      const [resLabs, resPisos] = await Promise.all([
        apiFetch("/api/laboratorios", { cache: "no-store" }),
        apiFetch("/api/pisos", { cache: "no-store" }),
      ]);
      const labsData = await resLabs.json();
      const allPisos = await resPisos.json();
      const pisosData: Piso[] = Array.isArray(allPisos)
        ? allPisos.filter((p: Piso) => p.tipo === "LABORATORIO")
        : [];

      setLaboratorios(labsData);
      setPisos(pisosData);
    } catch (e) {
      console.error("Error al obtener laboratorios:", e);
    } finally {
      setLoading(false);
    }
  }

  // Cargar datos inicialmente
  useEffect(() => {
    fetchData();
  }, []);

  // Tiempo real sync
  useRealtimeSync('equipos-updated', () => {
    console.log('🔔 Evento recibido en /laboratorios/vista, recargando...');
    fetchData();
  });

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
    return <div className="min-h-screen bg-slate-100" aria-busy="true" aria-label="Cargando laboratorios">
      <header className="container mx-auto px-4 py-6">
        <div className="mb-4 flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="space-y-2"><div className="skeleton-shimmer h-7 w-72 max-w-full rounded" /><div className="skeleton-shimmer h-4 w-80 max-w-full rounded" /></div>
          <div className="skeleton-shimmer h-10 w-44 rounded-lg" />
        </div>
      </header>
      <main className="container mx-auto px-4 pb-10"><div className="space-y-6">
        {[0, 1].map((floor) => <section key={floor} className="space-y-4">
          <div className="flex items-center justify-between"><div className="skeleton-shimmer h-6 w-32 rounded" /><div className="skeleton-shimmer h-7 w-24 rounded-full" /></div>
          <div className="rounded-xl bg-white p-4 dark:bg-zinc-900">
            <div className="mb-3 flex items-center justify-between"><div className="skeleton-shimmer h-5 w-36 rounded" /><div className="skeleton-shimmer h-7 w-16 rounded-full" /></div>
            <div className="w-full overflow-x-auto overflow-y-hidden"><PlanoSkeleton columnas={5} filas={2} geometria="mapa-pisos" huecos={floor === 0 ? [2, 8] : [0, 6]} /></div>
            <div className="mt-3 flex items-center justify-between pt-3"><div className="skeleton-shimmer h-4 w-36 rounded" /><div className="skeleton-shimmer h-4 w-32 rounded" /></div>
          </div>
        </section>)}
      </div></main>
    </div>;
  }

  // Agrupar laboratorios por piso
  const labsPorPiso = pisos.map((piso) => ({
    piso,
    labs: laboratorios.filter((lab) => lab.pisoId === piso.id),
  }));

  const labsSinPiso = laboratorios.filter((lab) => !lab.pisoId);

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
        <div className="relative group">
          <Link
            href={hrefDetalleEquipo(equipo.id, esAdmin)!}
            aria-label={`Equipo ${equipo.codigoQR || equipo.id}, fila ${slot.y + 1}, posición ${slot.x + 1}`}
            onClick={(event) => { if (!esClicNormal(event) || event.detail === 0) return; event.preventDefault(); router.push(`/laboratorios/${lab.id}?equipo=${equipo.id}&marca=info`); }}
            className={`${baseClasses} border rounded-xl font-semibold hover:scale-[1.04] hover:z-10 relative transition-transform duration-150 ease-out cursor-pointer ${estadoStyle.slot}`}
          >
            <TipoIcon iconName={equipo.tipo.icono} className="w-4 h-4 sm:w-5 sm:h-5 md:w-6 md:h-6" />
            {equipo.rol === "DOCENTE" && (
              <User className="absolute -bottom-0.5 -right-0.5 w-4 h-4 sm:w-5 sm:h-5 bg-blue-500 text-white rounded-full p-0.5" />
            )}
            {(equipo.estadoTecnico === "FALLA_REPORTADA" || equipo.estadoTecnico === "EN_REPARACION" || equipo.estadoOperativo === "INACTIVO" || equipo.estadoOperativo === "DADO_BAJA") && (
              <AlertTriangle className="absolute -top-1 -right-1 w-3 h-3 sm:w-4 sm:h-4 text-red-600 bg-white rounded-full p-0.5" />
            )}
          </Link>
          <button
            type="button"
            onClick={() => setSelectedEquipo({ equipo, slot, labNombre: lab.nombre })}
            aria-label={`Ver información de equipo ${equipo.codigoQR || equipo.id}`}
            title="Ver información del equipo"
            className="absolute -right-1 -top-1 z-20 grid h-5 w-5 place-items-center rounded-full border border-white bg-white text-[var(--brand-primary)] shadow-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--brand-primary)]"
          >
            <Info className="h-3 w-3" />
          </button>
        </div>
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
    const estadoStyle = equipo.estadoOperativo === "DADO_BAJA"
      ? ESTADO_OPERATIVO_STYLES.DADO_BAJA
      : (ESTADO_STYLES[equipo.estadoTecnico] ?? ESTADO_STYLES.OK);

    return (
      <div className="relative group">
      <Link
        href={hrefDetalleEquipo(equipo.id, esAdmin)!}
        aria-label={`Equipo ${equipo.codigoQR || equipo.id}, fila ${slot.y + 1}, posición ${slot.x + 1}`}
        onClick={(event) => { if (!esClicNormal(event) || event.detail === 0) return; event.preventDefault(); router.push(`/laboratorios/${lab.id}?equipo=${equipo.id}&marca=info`); }}
        className={`${baseClasses} border rounded-xl font-semibold hover:scale-[1.04] hover:z-10 relative transition-transform duration-150 ease-out cursor-pointer ${estadoStyle.slot}`}
      >
        <TipoIcon iconName={equipo.tipo.icono} className="w-4 h-4 sm:w-5 sm:h-5 md:w-6 md:h-6" />
        {equipo.rol === "DOCENTE" && (
          <User className="absolute -bottom-0.5 -right-0.5 w-4 h-4 sm:w-5 sm:h-5 bg-blue-500 text-white rounded-full p-0.5" />
        )}
        {(equipo.estadoTecnico === "FALLA_REPORTADA" || equipo.estadoTecnico === "EN_REPARACION" || equipo.estadoOperativo === "INACTIVO" || equipo.estadoOperativo === "DADO_BAJA") && (
          <AlertTriangle className="absolute -top-1 -right-1 w-3 h-3 sm:w-4 sm:h-4 text-red-600 bg-white rounded-full p-0.5" />
        )}
      </Link>
      <button
        type="button"
        onClick={() => setSelectedEquipo({ equipo, slot, labNombre: lab.nombre })}
        aria-label={`Ver información de equipo ${equipo.codigoQR || equipo.id}`}
        title="Ver información del equipo"
        className="absolute -right-1 -top-1 z-20 grid h-5 w-5 place-items-center rounded-full border border-white bg-white text-[var(--brand-primary)] shadow-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--brand-primary)]"
      ><Info className="h-3 w-3" /></button>
      </div>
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
            className="px-4 py-2 bg-[var(--theme-button-primary-bg)] hover:bg-[var(--theme-button-primary-hover-bg)] text-[var(--theme-button-primary-text)] text-sm rounded-lg shadow-sm transition"
          >
            Definir layout del laboratorio
          </Link>
        </div>
      );
    }

    const equiposAsignados = lab.layoutJson.flat().filter((s) => s.equipo && (s.type === "ESTUDIANTE" || s.type === "DOCENTE")).length;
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
            className="px-4 py-2 bg-[var(--theme-button-primary-bg)] hover:bg-[var(--theme-button-primary-hover-bg)] text-[var(--theme-button-primary-text)] text-sm rounded-lg shadow-sm transition"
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
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm pt-2 border-t">
          <span className="text-gray-600">
            {equiposAsignados} / {totalSlots} equipos asignados
          </span>
          <div className="flex items-center gap-3">
            <Link href={`/laboratorios/${lab.id}`} className="inline-flex items-center gap-1 rounded-md text-[var(--brand-primary)] hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--brand-primary)]">
              Abrir laboratorio <ArrowRight className="h-4 w-4" />
            </Link>
            <Link href={`/admin/laboratorios/${lab.id}/equipos`} className="flex items-center gap-1 text-blue-600 hover:text-blue-700 font-medium">
              <Settings className="w-4 h-4" />
              <span className="hidden sm:inline">Asignar equipos</span>
              <span className="sm:hidden">Asignar</span>
            </Link>
          </div>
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
            className="px-4 py-2 bg-[var(--theme-button-primary-bg)] hover:bg-[var(--theme-button-primary-hover-bg)] text-[var(--theme-button-primary-text)] text-sm rounded-lg shadow transition"
          >
            Gestionar Laboratorios
          </Link>
        </div>
      </header>

      <main className="container mx-auto px-4 pb-10">
        <div className="space-y-6">
          {labsPorPiso.length === 0 && labsSinPiso.length === 0 ? (
            <div className="bg-white dark:bg-zinc-900 rounded-xl shadow p-8 text-center">
              <p className="text-gray-500 mb-4">No hay laboratorios registrados.</p>
              <Link
                href="/admin/laboratorios"
                className="inline-block px-4 py-2 bg-[var(--theme-button-primary-bg)] hover:bg-[var(--theme-button-primary-hover-bg)] text-[var(--theme-button-primary-text)] rounded-lg"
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
                      <div key={lab.id} className="bg-white dark:bg-zinc-900 rounded-xl shadow p-4 flex flex-col gap-3">
                        <div className="flex items-center justify-between">
                          <h3 className="font-semibold"><Link href={`/laboratorios/${lab.id}`} className="rounded-sm hover:text-[var(--brand-primary)] hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--brand-primary)]">{lab.nombre}</Link></h3>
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
                    <div key={lab.id} className="bg-white dark:bg-zinc-900 rounded-xl shadow p-4 flex flex-col gap-3">
                      <div className="flex items-center justify-between">
                        <h3 className="font-semibold"><Link href={`/laboratorios/${lab.id}`} className="rounded-sm hover:text-[var(--brand-primary)] hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--brand-primary)]">{lab.nombre}</Link></h3>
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
                className="bg-white dark:bg-zinc-900 rounded-xl shadow-2xl w-full max-w-md overflow-hidden"
                role="dialog"
                aria-modal="true"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="bg-[var(--brand-primary)] p-6 text-white">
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
                      <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">Laboratorio</p>
                      <p className="font-medium dark:text-white">{selectedEquipo.labNombre}</p>
                    </div>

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
                          {etiquetaEstado(selectedEquipo.equipo.estadoOperativo)}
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
                          {etiquetaEstado(selectedEquipo.equipo.estadoTecnico)}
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
                      href={hrefDetalleEquipo(selectedEquipo.equipo.id, esAdmin)!}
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
