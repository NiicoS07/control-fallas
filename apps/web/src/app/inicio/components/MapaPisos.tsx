"use client";
import { apiFetch } from "@/lib/api/client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import LoadingSpinner from "@/app/components/LoadingSpinner";
import { getRealtimeClient, getRealtimeProviderName } from "@/lib/realtime";
import { queryKeys } from "@/lib/realtime/query-keys";
import { useTenantId } from "@/hooks/useRealtimeLabs";

// Estados separados: técnico (condición) vs operativo (disponibilidad física)
type EstadoTecnico = "OK" | "FALLA_REPORTADA" | "EN_REPARACION" | "REPARADO";
type EstadoOperativo = "ACTIVO" | "INACTIVO" | "DADO_BAJA";
type EstadoDisplay = EstadoTecnico | EstadoOperativo;

interface Equipo {
  id: number;
  estadoTecnico: EstadoTecnico;
  estadoOperativo: EstadoOperativo;
}
interface Laboratorio { id: number; nombre: string; numero?: string; equipos?: Equipo[]; }
interface Aula { id: number; nombre: string; numero?: string; equipos?: Equipo[]; }

interface Piso {
  id: number;
  nombre: string;
  tipo: "LABORATORIO" | "AULA";
  layoutJson: Casilla[][];
  laboratorios?: Laboratorio[];
  aulas?: Aula[];
  // Agregamos el tipo de piso para identificarlo
}

interface Casilla {
  bloqueado?: boolean;
  id?: string | number;
  label?: string;
  // genéricos / compat
  salaId?: number | null;
  labId?: number | null;
  // opcionales de layout
  salaNombre?: string | null;
  x?: number;
  y?: number;
  estado?: EstadoDisplay;
  issues?: string[];
}

export default function MapaPisos() {
  const [pisos, setPisos] = useState<Piso[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<{ id: number; label?: string; estado: EstadoDisplay; issues: string[]; pisoId: number; tipoPiso: "LABORATORIO" | "AULA" } | null>(null);
  const [selectedInfo, setSelectedInfo] = useState<any>(null);
  const [loadingInfo, setLoadingInfo] = useState(false);

  const bcRef = useRef<BroadcastChannel | null>(null);
  const tenantId = useTenantId();

  // Helpers
  const assignedId = (piso: Piso, c: Casilla) =>
    piso.tipo === "AULA" ? (c.salaId ?? c.labId ?? null) : (c.labId ?? c.salaId ?? null);

  const getSalaById = (piso: Piso, id?: number | null) => {
    if (!id) return null;
    return piso.tipo === "LABORATORIO"
      ? piso.laboratorios?.find(l => l.id === id) ?? null
      : piso.aulas?.find(a => a.id === id) ?? null;
  };

  const displayName = (piso: Piso, c: Casilla): string | undefined => {
    // Primero intentamos obtener el nombre actualizado desde la colección (piso.aulas o piso.laboratorios)
    const idAsignado = assignedId(piso, c);
    const nombreActualizado = getSalaById(piso, idAsignado)?.nombre;

    // Si existe en la colección, usamos ese nombre (siempre actualizado)
    if (nombreActualizado) return nombreActualizado;

    // Fallback: nombre estático del layout o label genérico
    return (piso.tipo === "AULA" ? c.salaNombre : c.label) ?? c.label ?? undefined;
  };

  const splitName = (n?: string) => {
    if (!n) return ["", ""];
    const parts = n.trim().split(/\s+/);
    return [parts[0] ?? "", parts[1] ?? ""];
  };

  // Calcular estado basado en equipos asignados
  // Prioridad: Estados técnicos (FALLA_REPORTADA, EN_REPARACION, REPARADO) > Estados operativos (DADO_BAJA, INACTIVO)
  const calcularEstado = (piso: Piso, idSala: number): EstadoDisplay => {
    const sala = getSalaById(piso, idSala);
    if (!sala || !sala.equipos || sala.equipos.length === 0) {
      return "OK"; // Sin equipos = estado OK por defecto
    }

    const estadosTecnicos = sala.equipos.map(e => e.estadoTecnico);
    const estadosOperativos = sala.equipos.map(e => e.estadoOperativo);

    // Prioridad 1: Estados técnicos (problemas que afectan uso)
    if (estadosTecnicos.includes("FALLA_REPORTADA")) return "FALLA_REPORTADA";
    if (estadosTecnicos.includes("EN_REPARACION")) return "EN_REPARACION";
    if (estadosTecnicos.includes("REPARADO")) return "REPARADO";

    // Prioridad 2: Estados operativos (disponibilidad física)
    if (estadosOperativos.includes("DADO_BAJA")) return "DADO_BAJA";
    if (estadosOperativos.includes("INACTIVO")) return "INACTIVO";

    // Todo OK y activo
    return "OK";
  };

  // Generar issues basados en el estado
  const generarIssues = (estado: EstadoDisplay): string[] => {
    switch (estado) {
      case "FALLA_REPORTADA":
        return ["Equipos con fallas reportadas"];
      case "EN_REPARACION":
        return ["Equipos en reparación"];
      case "REPARADO":
        // Ya no es un paso del flujo normal (el ticket deja el equipo
        // directo en OK al resolverlo): si aparece es porque se asignó a
        // mano o es un dato anterior a ese cambio.
        return ["Equipos marcados como reparados a mano"];
      case "DADO_BAJA":
        return ["Equipos dados de baja"];
      case "INACTIVO":
        return ["Equipos inactivos"];
      case "OK":
      default:
        return [];
    }
  };

  useEffect(() => {
    let mounted = true;
    let fetchTimeout: NodeJS.Timeout | null = null;

    async function fetchPisos() {
      console.log("🔍 MapaPisos: Iniciando fetch de pisos...");
      try {
        const url = `/api/pisos?t=${Date.now()}`;
        console.log("🌐 MapaPisos: Fetching desde:", url);
        const res = await apiFetch(url, { cache: "no-store" });
        const data = await res.json();
        console.log("✅ MapaPisos: Pisos recibidos:", data.length);
        if (!mounted) return;

        // Limpieza de legacy
        for (const p of data as Piso[]) {
          if (!p.layoutJson) continue;
          for (const fila of p.layoutJson) {
            for (const celda of fila) {
              delete (celda as any).labNombre; // usamos salaNombre como fallback visual
            }
          }
        }

        setPisos(data);
      } catch (e) {
        console.error("Error al obtener pisos:", e);
      } finally {
        if (mounted) setLoading(false);
      }
    }

    // Debounce para evitar múltiples fetches simultáneos
    function debouncedFetch() {
      if (fetchTimeout) {
        clearTimeout(fetchTimeout);
        console.log("⏱️ MapaPisos: Debounce cancelado, reiniciando timer");
      }
      fetchTimeout = setTimeout(() => {
        console.log("⚡ MapaPisos: Debounce completado, ejecutando fetchPisos");
        fetchPisos();
      }, 500); // 500ms de debounce (reducido para evitar demasiados triggers)
      console.log("⏳ MapaPisos: Debounce iniciado (500ms)");
    }

    fetchPisos();

    // Refetch al volver el foco (con debounce)
    const onVis = () => {
      if (document.visibilityState === "visible") debouncedFetch();
    };
    document.addEventListener("visibilitychange", onVis);

    // Obtener cliente de tiempo real (Firebase o BroadcastChannel según config)
    const client = getRealtimeClient();
    console.log("📡 Listeners activos en MapaPisos");

    // Este es el mapa global de todos los pisos/labs/aulas: con el provider
    // socket se escucha la queryKey real del mapa global (cubre labs, aulas
    // y pisos); con broadcast/firebase se mantiene el contrato legacy de
    // canales separados.
    const isSocket = getRealtimeProviderName() === "socket";
    const labsChannels = isSocket ? (tenantId ? [queryKeys.mapGlobal(tenantId)] : []) : ["labs"];
    const aulasChannels = isSocket ? (tenantId ? [queryKeys.mapGlobal(tenantId)] : []) : ["aulas"];
    const pisosChannels = isSocket ? (tenantId ? [queryKeys.mapGlobal(tenantId)] : []) : ["pisos-updated"];

    // Escuchar cambios en labs (con debounce)
    const unsubsLabs = labsChannels.map((channel) => client.subscribe(channel, (data: any) => {
      if (
        data?.type === "rooms-updated" ||
        data?.type === "labs-updated" ||
        data?.type === "lab-created" ||
        data?.type === "lab-updated" ||
        data?.type === "lab-deleted"
      ) {
        console.log("🔔 Evento labs recibido en MapaPisos:", data);
        debouncedFetch();
      }
    }));

    // Escuchar cambios en aulas (con debounce)
    const unsubsAulas = aulasChannels.map((channel) => client.subscribe(channel, (data: any) => {
      if (
        data?.type === "rooms-updated" ||
        data?.type === "aulas-updated" ||
        data?.type === "aula-created" ||
        data?.type === "aula-updated" ||
        data?.type === "aula-deleted"
      ) {
        console.log("🔔 Evento aulas recibido en MapaPisos:", data);
        debouncedFetch();
      }
    }));

    // Escuchar cambios en pisos (con debounce)
    const unsubsPisos = pisosChannels.map((channel) => client.subscribe(channel, (data: any) => {
      console.log("🔔 Evento pisos-updated recibido en MapaPisos:", data);
      debouncedFetch();
    }));

    // Escuchar cambios en equipos (con debounce). El mapa global agrega
    // labs y aulas de todos los pisos, así que con el provider socket se
    // escucha la lista completa de equipos + el mapa global (queryKeys
    // reales); con broadcast/firebase se mantiene el canal legacy.
    const unsubsEquipos: (() => void)[] = [];
    if (isSocket && tenantId) {
      unsubsEquipos.push(
        client.subscribe(queryKeys.equipmentList(tenantId), () => {
          console.log("🔔 Evento equipos (socket) recibido en MapaPisos");
          debouncedFetch();
        }),
        client.subscribe(queryKeys.mapGlobal(tenantId), () => {
          console.log("🔔 Evento mapa global (socket) recibido en MapaPisos");
          debouncedFetch();
        })
      );
    } else if (!isSocket) {
      unsubsEquipos.push(
        client.subscribe("equipos-updated", () => {
          console.log("🔔 Evento equipos-updated recibido en MapaPisos");
          debouncedFetch();
        })
      );
    }

    return () => {
      mounted = false;
      if (fetchTimeout) clearTimeout(fetchTimeout);
      document.removeEventListener("visibilitychange", onVis);
      unsubsLabs.forEach((unsub) => unsub());
      unsubsAulas.forEach((unsub) => unsub());
      unsubsPisos.forEach((unsub) => unsub());
      unsubsEquipos.forEach((unsub) => unsub());
      bcRef.current = null;
      console.log("📡 Listeners cerrados en MapaPisos");
    };
  }, [tenantId]);

  // Cargar información detallada cuando se selecciona un laboratorio/aula
  useEffect(() => {
    if (!selected) {
      setSelectedInfo(null);
      return;
    }

    async function fetchSelectedInfo() {
      if (!selected) return;

      setLoadingInfo(true);
      try {
        const endpoint = selected.tipoPiso === "LABORATORIO"
          ? `/api/laboratorios/${selected.id}`
          : `/api/aulas/${selected.id}`;
        const res = await apiFetch(endpoint, { cache: "no-store" });
        const data = await res.json();
        setSelectedInfo(data);
      } catch (e) {
        console.error("Error al cargar información:", e);
      } finally {
        setLoadingInfo(false);
      }
    }

    fetchSelectedInfo();
  }, [selected]);

  // Bloquear scroll cuando el modal está abierto
  useEffect(() => {
    if (!selected) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, [selected]);

  function renderPlano(piso: Piso) {
    const layout = piso.layoutJson;
    const esLab = piso.tipo === "LABORATORIO";
    const tipoNombre = esLab ? "laboratorio" : "aula";

    // Calcular contador solo si hay layout
    const countSalas = layout ? layout.flat().filter((c) => assignedId(piso, c)).length : 0;

    // Pluralización condicional
    const labelContador = esLab
      ? countSalas === 1 ? "laboratorio" : "laboratorios"
      : countSalas === 1 ? "aula" : "aulas";

    return (
      <section key={piso.id} className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 rounded-xl shadow p-4 flex flex-col gap-3">
        <div className="flex items-center justify-between mb-2">
          <h3 className="font-semibold text-gray-900 dark:text-gray-100">{piso.nombre}</h3>
          <span className="text-sm bg-gray-100 dark:bg-zinc-700 dark:text-gray-200 px-2 py-1 rounded">
            {countSalas} {labelContador}
          </span>
        </div>

        <div className="w-full relative overflow-x-auto overflow-y-hidden">
          <div className="flex flex-col gap-2 min-w-max px-1 pt-2 pb-2">
            {!layout || layout.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-48">
                <p className="text-gray-500 dark:text-gray-300 mb-3 text-sm text-center">
                  Este piso no tiene un layout definido.
                </p>
                <button
                  onClick={() => (window.location.href = `/admin/pisos/${piso.id}/layout`)}
                  className="px-4 py-2 bg-[var(--theme-button-primary-bg)] hover:bg-[var(--theme-button-primary-hover-bg)] text-[var(--theme-button-primary-text)] text-sm rounded-lg shadow-sm transition"
                >
                  Definir layout del piso
                </button>
              </div>
            ) : countSalas === 0 ? (
              <div className="flex flex-col items-center justify-center h-48">
                <p className="text-gray-500 dark:text-gray-300 mb-3 text-sm text-center">
                  No hay {tipoNombre}s asignados a este piso.
                </p>
                <button
                  onClick={() => (window.location.href = esLab ? "/admin/laboratorios" : "/admin/aulas")}
                  className="px-4 py-2 bg-[var(--theme-button-primary-bg)] hover:bg-[var(--theme-button-primary-hover-bg)] text-[var(--theme-button-primary-text)] text-sm rounded-lg shadow-sm transition"
                >
                  Asignar {tipoNombre}
                </button>
              </div>
            ) : (
              layout.map((fila, y) => (
                <div key={y} className="flex justify-center gap-2 sm:gap-3">
                  {fila.map((c, x) => {
                    const idAsig = assignedId(piso, c);
                    const estado: EstadoDisplay = idAsig ? calcularEstado(piso, idAsig) : "OK";

                    if (c.bloqueado) {
                      return (
                        <div
                          key={`${x}-${y}`}
                          className="w-[2.8rem] h-[2.8rem] sm:w-14 sm:h-14 md:w-[4.5rem] md:h-[4.5rem]
                                   bg-gray-300 dark:bg-zinc-700 border border-gray-400 dark:border-zinc-600 rounded-md grid place-items-center
                                   text-[0.55rem] sm:text-xs font-medium text-gray-700 dark:text-gray-200 text-center px-1"
                        >
                          {c.label || "Bloqueado"}
                        </div>
                      );
                    }

                    // celda vacía
                    if (!idAsig) {
                      return (
                        <div
                          key={`${x}-${y}`}
                          className="w-[2.8rem] h-[2.8rem] sm:w-14 sm:h-14 md:w-[4.5rem] md:h-[4.5rem]
                                   bg-gray-50 dark:bg-zinc-800/60 border border-gray-200 dark:border-zinc-700 rounded-md shadow-inner opacity-70"
                        />
                      );
                    }

                    // nombre visible (layout -> colección -> label)
                    const nombre = displayName(piso, c);
                    const [n1, n2] = splitName(nombre);
                    const isSelected = selected?.id === idAsig;

                    return (
                      <button
                        key={c.id || `${x}-${y}`}
                        onClick={() =>
                          setSelected({
                            id: idAsig!,
                            estado,
                            issues: generarIssues(estado),
                            label: nombre,
                            pisoId: piso.id,
                            tipoPiso: piso.tipo,
                          })
                        }
                        className={`w-[2.8rem] h-[2.8rem] sm:w-14 sm:h-14 md:w-[4.5rem] md:h-[4.5rem]
                                    rounded-lg font-semibold border flex flex-col items-center justify-center text-[0.48rem] sm:text-[0.6rem] md:text-xs leading-tight text-center ${
 estado === "OK"
 ? "bg-green-50 border-green-300 text-green-700 dark:bg-green-500/20 dark:border-green-400/60 dark:text-green-200"
 : estado === "INACTIVO"
 ? "bg-blue-50 border-blue-300 text-blue-700 dark:bg-blue-500/20 dark:border-blue-400/60 dark:text-blue-200"
 : estado === "FALLA_REPORTADA"
 ? "bg-red-50 border-red-300 text-red-800 dark:bg-red-500/20 dark:border-red-400/60 dark:text-red-200"
 : estado === "EN_REPARACION"
 ? "bg-yellow-50 border-yellow-300 text-yellow-800 dark:bg-yellow-500/20 dark:border-yellow-400/60 dark:text-yellow-200"
 : estado === "REPARADO"
 ? "bg-teal-50 border-teal-300 text-teal-800 dark:bg-teal-500/20 dark:border-teal-400/60 dark:text-teal-200"
 : "bg-gray-600 border-gray-700 text-white dark:bg-zinc-700 dark:border-zinc-500 dark:text-gray-100"
 } ${isSelected && selected.pisoId === piso.id && selected.tipoPiso === piso.tipo ? "ring-2 ring-red-600 dark:ring-red-500" : ""}
                                    hover:scale-[1.04] hover:z-10 relative transition-transform duration-150 ease-out`}
                      >
                        <div className="flex flex-col items-center justify-center">
                          <span className="font-medium">{n1}</span>
                          <span className="text-[0.55rem] sm:text-[0.625rem] md:text-xs">{n2}</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              ))
            )}
          </div>
        </div>
      </section>
    );
  }

  if (loading) {
    return <LoadingSpinner message="Cargando pisos..." fullScreen={false} />;
  }

  if (pisos.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-64 border border-slate-200 dark:border-zinc-700 rounded-lg bg-gray-50 dark:bg-zinc-900">
        <p className="text-gray-600 dark:text-gray-300 mb-4">No existen pisos registrados.</p>
        <button
          onClick={() => (window.location.href = "/admin/pisos")}
          className="px-4 py-2 bg-[var(--theme-button-primary-bg)] text-[var(--theme-button-primary-text)] rounded-lg hover:bg-[var(--theme-button-primary-hover-bg)]"
        >
          Crear nuevo piso
        </button>
      </div>
    );
  }

  return (
    <>
      {pisos.map((piso) => (
        <div key={piso.id}>{renderPlano(piso)}</div>
      ))}

      {selected &&
        createPortal(
          <div className="fixed inset-0 z-[9999]">
            {/* Backdrop para cerrar */}
            <div
              className="absolute inset-0 bg-black/60"
              onClick={() => setSelected(null)}
              aria-hidden="true"
            />
            {/* Contenido centrado */}
            <div className="relative z-[1] flex min-h-full items-center justify-center p-4">
              <div
                className="bg-white dark:bg-zinc-900 dark:text-gray-100 border border-slate-200 dark:border-zinc-700 p-6 rounded-lg shadow-xl w-96 relative"
                role="dialog"
                aria-modal="true"
              >
                <button
                  onClick={() => setSelected(null)}
                  className="absolute top-2 right-2 text-gray-500 hover:text-black dark:text-gray-300 dark:hover:text-white"
                  aria-label="Cerrar"
                >
                  ✕
                </button>

                <h4 className="font-bold text-lg text-gray-900 dark:text-gray-100 mb-2">{selected.label}</h4>
                <span
                  className={`inline-block px-2 py-1 text-xs rounded mb-4 ${
                    selected.estado === "OK"
                      ? "bg-green-100 text-green-700 dark:bg-green-500/20 dark:text-green-200"
                      : selected.estado === "INACTIVO"
                      ? "bg-blue-100 text-blue-700 dark:bg-blue-500/20 dark:text-blue-200"
                      : selected.estado === "FALLA_REPORTADA"
                      ? "bg-red-100 text-red-800 dark:bg-red-500/20 dark:text-red-200"
                      : selected.estado === "EN_REPARACION"
                      ? "bg-yellow-100 text-yellow-800 dark:bg-yellow-500/20 dark:text-yellow-200"
                      : selected.estado === "REPARADO"
                      ? "bg-teal-100 text-teal-800 dark:bg-teal-500/20 dark:text-teal-200"
                      : "bg-gray-600 text-white dark:bg-zinc-700 dark:text-gray-100"
                  }`}
                >
                  Estado: {
                    selected.estado === "OK" ? "OK" :
                    selected.estado === "INACTIVO" ? "Inactivo" :
                    selected.estado === "FALLA_REPORTADA" ? "Falla Reportada" :
                    selected.estado === "EN_REPARACION" ? "En Reparación" :
                    selected.estado === "REPARADO" ? "Reparado" :
                    "Dado de Baja"
                  }
                </span>

                {loadingInfo ? (
                  <div className="flex items-center justify-center py-4">
                    <div className="text-gray-500 dark:text-gray-300 text-sm">Cargando información...</div>
                  </div>
                ) : selectedInfo ? (
                  <div className="space-y-3 mb-4">
                    {selectedInfo.numero && (
                      <div>
                        <span className="text-sm text-gray-600 dark:text-gray-300">Número:</span>
                        <p className="font-semibold">{selectedInfo.numero}</p>
                      </div>
                    )}
                    {selectedInfo.piso && (
                      <div>
                        <span className="text-sm text-gray-600 dark:text-gray-300">Piso:</span>
                        <p className="font-semibold">{selectedInfo.piso.nombre}</p>
                      </div>
                    )}
                    {selectedInfo.layoutJson && (
                      <div>
                        <span className="text-sm text-gray-600 dark:text-gray-300">Equipos asignados:</span>
                        <p className="font-semibold">
                          {selectedInfo.layoutJson.flat().filter((s: any) => s.equipo).length} equipos
                        </p>
                      </div>
                    )}
                  </div>
                ) : null}

                <p className="font-medium mb-2">Fallas reportadas:</p>
                <ul className="list-disc list-inside text-sm text-gray-700 mb-4">
                  {selected.issues.length > 0 ? (
                    selected.issues.map((issue, i) => <li key={i}>{issue}</li>)
                  ) : (
                    <li className="text-gray-400">Sin fallas registradas.</li>
                  )}
                </ul>

                <button
                  onClick={() => {
                    const path = selected.tipoPiso === "LABORATORIO"
                      ? `/laboratorios/${selected.id}`
                      : `/aulas/${selected.id}`;
                    window.location.href = path;
                  }}
                  className="w-full px-4 py-2 bg-[var(--theme-button-primary-bg)] hover:bg-[var(--theme-button-primary-hover-bg)] text-[var(--theme-button-primary-text)] rounded-lg transition font-medium"
                >
                  Ver detalles completos
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
