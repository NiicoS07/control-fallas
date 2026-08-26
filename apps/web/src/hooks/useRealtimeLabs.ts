import { apiFetch } from "@/lib/api/client";
/**
 * Hooks especializados para laboratorios y aulas en tiempo real
 */

import { useState, useEffect, useMemo, useRef } from "react";
import { getRealtimeClient, isFirebaseProvider } from "@/lib/realtime";
import type { Equipo, LabSummary, AulaSummary, EstadoAgregado } from "@/lib/realtime/types";
import { summarizeLab, summarizeAula } from "@/lib/realtime/utils";

/**
 * Hook para obtener equipos de un laboratorio en tiempo real
 */
export function useEquiposByLab(labId: number | null): {
  equipos: Equipo[];
  loading: boolean;
} {
  const [equipos, setEquipos] = useState<Equipo[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!labId) {
      setEquipos([]);
      setLoading(false);
      return;
    }

    setLoading(true);

    const client = getRealtimeClient();

    // Si es Firebase, usar listener en tiempo real
    if (isFirebaseProvider(client)) {
      const unsubscribe = client.onEquiposByLab(labId, (newEquipos) => {
        setEquipos(newEquipos);
        setLoading(false);
      });

      return () => {
        unsubscribe();
      };
    } else {
      // Fallback: fetch inicial + escuchar eventos de actualización
      async function fetchEquipos() {
        try {
          const res = await apiFetch(`/api/equipos_api?laboratorioId=${labId}`);
          const data = await res.json();
          setEquipos(data);
        } catch (e) {
          console.error("Error al obtener equipos:", e);
        } finally {
          setLoading(false);
        }
      }

      fetchEquipos();

      // Escuchar actualizaciones via BroadcastChannel
      const unsubscribe = client.subscribe("equipos-updated", (data) => {
        if (data.laboratorioId === labId) {
          fetchEquipos();
        }
      });

      return () => {
        unsubscribe();
      };
    }
  }, [labId]);

  return { equipos, loading };
}

/**
 * Hook para obtener equipos de un aula en tiempo real
 */
export function useEquiposByAula(aulaId: number | null): {
  equipos: Equipo[];
  loading: boolean;
} {
  const [equipos, setEquipos] = useState<Equipo[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!aulaId) {
      setEquipos([]);
      setLoading(false);
      return;
    }

    setLoading(true);

    const client = getRealtimeClient();

    // Si es Firebase, usar listener en tiempo real
    if (isFirebaseProvider(client)) {
      const unsubscribe = client.onEquiposByAula(aulaId, (newEquipos) => {
        setEquipos(newEquipos);
        setLoading(false);
      });

      return () => {
        unsubscribe();
      };
    } else {
      // Fallback: fetch inicial + escuchar eventos
      async function fetchEquipos() {
        try {
          const res = await apiFetch(`/api/equipos_api?aulaId=${aulaId}`);
          const data = await res.json();
          setEquipos(data);
        } catch (e) {
          console.error("Error al obtener equipos:", e);
        } finally {
          setLoading(false);
        }
      }

      fetchEquipos();

      const unsubscribe = client.subscribe("equipos-updated", (data) => {
        if (data.aulaId === aulaId) {
          fetchEquipos();
        }
      });

      return () => {
        unsubscribe();
      };
    }
  }, [aulaId]);

  return { equipos, loading };
}

/**
 * Hook para obtener el estado/resumen de un laboratorio
 */
export function useLabStatus(labId: number | null): {
  summary: LabSummary | null;
  loading: boolean;
} {
  const [summary, setSummary] = useState<LabSummary | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!labId) {
      setSummary(null);
      setLoading(false);
      return;
    }

    setLoading(true);

    const client = getRealtimeClient();

    // Si es Firebase, usar listener directo
    if (isFirebaseProvider(client)) {
      const unsubscribe = client.onLabSummary(labId, (newSummary) => {
        setSummary(newSummary);
        setLoading(false);
      });

      return () => {
        unsubscribe();
      };
    } else {
      // Fallback: calcular desde equipos
      async function fetchAndSummarize() {
        if (!labId) return;
        try {
          const res = await apiFetch(`/api/equipos_api?laboratorioId=${labId}`);
          const equipos: Equipo[] = await res.json();
          const computed = summarizeLab(labId, equipos);
          setSummary(computed);
        } catch (e) {
          console.error("Error al calcular resumen:", e);
        } finally {
          setLoading(false);
        }
      }

      fetchAndSummarize();

      const unsubscribe = client.subscribe("equipos-updated", (data) => {
        if (data.laboratorioId === labId) {
          fetchAndSummarize();
        }
      });

      return () => {
        unsubscribe();
      };
    }
  }, [labId]);

  return { summary, loading };
}

/**
 * Hook para obtener el estado/resumen de un aula
 */
export function useAulaStatus(aulaId: number | null): {
  summary: AulaSummary | null;
  loading: boolean;
} {
  const [summary, setSummary] = useState<AulaSummary | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!aulaId) {
      setSummary(null);
      setLoading(false);
      return;
    }

    setLoading(true);

    const client = getRealtimeClient();

    if (isFirebaseProvider(client)) {
      const unsubscribe = client.onAulaSummary(aulaId, (newSummary) => {
        setSummary(newSummary);
        setLoading(false);
      });

      return () => {
        unsubscribe();
      };
    } else {
      async function fetchAndSummarize() {
        if (!aulaId) return;
        try {
          const res = await apiFetch(`/api/equipos_api?aulaId=${aulaId}`);
          const equipos: Equipo[] = await res.json();
          const computed = summarizeAula(aulaId, equipos);
          setSummary(computed);
        } catch (e) {
          console.error("Error al calcular resumen:", e);
        } finally {
          setLoading(false);
        }
      }

      fetchAndSummarize();

      const unsubscribe = client.subscribe("equipos-updated", (data) => {
        if (data.aulaId === aulaId) {
          fetchAndSummarize();
        }
      });

      return () => {
        unsubscribe();
      };
    }
  }, [aulaId]);

  return { summary, loading };
}

/**
 * Hook para obtener estados de múltiples labs de un piso
 * Optimizado con throttling para evitar renders excesivos
 */
export function usePisoLabsStatuses(labIds: number[]): {
  statuses: Record<number, LabSummary>;
  loading: boolean;
} {
  const [statuses, setStatuses] = useState<Record<number, LabSummary>>({});
  const [loading, setLoading] = useState(true);
  const updateTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingUpdatesRef = useRef<Record<number, LabSummary>>({});

  // Throttling: agrupa updates en 16ms (60fps)
  const scheduleUpdate = (labId: number, summary: LabSummary) => {
    pendingUpdatesRef.current[labId] = summary;

    if (updateTimerRef.current) return;

    updateTimerRef.current = setTimeout(() => {
      setStatuses((prev) => ({
        ...prev,
        ...pendingUpdatesRef.current,
      }));
      pendingUpdatesRef.current = {};
      updateTimerRef.current = null;
    }, 16);
  };

  useEffect(() => {
    if (labIds.length === 0) {
      setStatuses({});
      setLoading(false);
      return;
    }

    setLoading(true);
    const client = getRealtimeClient();
    const unsubscribers: (() => void)[] = [];

    if (isFirebaseProvider(client)) {
      // Suscribirse a cada lab
      labIds.forEach((labId) => {
        const unsub = client.onLabSummary(labId, (summary) => {
          if (summary) {
            scheduleUpdate(labId, summary);
          }
        });
        unsubscribers.push(unsub);
      });

      setLoading(false);
    } else {
      // Fallback: fetch y escuchar eventos
      Promise.all(
        labIds.map(async (labId) => {
          try {
            const res = await apiFetch(`/api/equipos_api?laboratorioId=${labId}`);
            const equipos: Equipo[] = await res.json();
            return summarizeLab(labId, equipos);
          } catch {
            return null;
          }
        })
      ).then((results) => {
        const initial: Record<number, LabSummary> = {};
        results.forEach((summary) => {
          if (summary) {
            initial[summary.labId] = summary;
          }
        });
        setStatuses(initial);
        setLoading(false);
      });

      // Escuchar updates
      const unsub = client.subscribe("equipos-updated", async (data) => {
        if (data.laboratorioId && labIds.includes(data.laboratorioId)) {
          try {
            const res = await apiFetch(
              `/api/equipos_api?laboratorioId=${data.laboratorioId}`
            );
            const equipos: Equipo[] = await res.json();
            const summary = summarizeLab(data.laboratorioId, equipos);
            scheduleUpdate(data.laboratorioId, summary);
          } catch {
            // ignore
          }
        }
      });

      unsubscribers.push(unsub);
    }

    return () => {
      unsubscribers.forEach((unsub) => unsub());
      if (updateTimerRef.current) {
        clearTimeout(updateTimerRef.current);
      }
    };
  }, [labIds.join(",")]); // Dependencia serializada de los IDs

  return { statuses, loading };
}

/**
 * Hook para obtener estados de múltiples aulas de un piso
 */
export function usePisoAulasStatuses(aulaIds: number[]): {
  statuses: Record<number, AulaSummary>;
  loading: boolean;
} {
  const [statuses, setStatuses] = useState<Record<number, AulaSummary>>({});
  const [loading, setLoading] = useState(true);
  const updateTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingUpdatesRef = useRef<Record<number, AulaSummary>>({});

  const scheduleUpdate = (aulaId: number, summary: AulaSummary) => {
    pendingUpdatesRef.current[aulaId] = summary;

    if (updateTimerRef.current) return;

    updateTimerRef.current = setTimeout(() => {
      setStatuses((prev) => ({
        ...prev,
        ...pendingUpdatesRef.current,
      }));
      pendingUpdatesRef.current = {};
      updateTimerRef.current = null;
    }, 16);
  };

  useEffect(() => {
    if (aulaIds.length === 0) {
      setStatuses({});
      setLoading(false);
      return;
    }

    setLoading(true);
    const client = getRealtimeClient();
    const unsubscribers: (() => void)[] = [];

    if (isFirebaseProvider(client)) {
      aulaIds.forEach((aulaId) => {
        const unsub = client.onAulaSummary(aulaId, (summary) => {
          if (summary) {
            scheduleUpdate(aulaId, summary);
          }
        });
        unsubscribers.push(unsub);
      });

      setLoading(false);
    } else {
      Promise.all(
        aulaIds.map(async (aulaId) => {
          try {
            const res = await apiFetch(`/api/equipos_api?aulaId=${aulaId}`);
            const equipos: Equipo[] = await res.json();
            return summarizeAula(aulaId, equipos);
          } catch {
            return null;
          }
        })
      ).then((results) => {
        const initial: Record<number, AulaSummary> = {};
        results.forEach((summary) => {
          if (summary) {
            initial[summary.aulaId] = summary;
          }
        });
        setStatuses(initial);
        setLoading(false);
      });

      const unsub = client.subscribe("equipos-updated", async (data) => {
        if (data.aulaId && aulaIds.includes(data.aulaId)) {
          try {
            const res = await apiFetch(`/api/equipos_api?aulaId=${data.aulaId}`);
            const equipos: Equipo[] = await res.json();
            const summary = summarizeAula(data.aulaId, equipos);
            scheduleUpdate(data.aulaId, summary);
          } catch {
            // ignore
          }
        }
      });

      unsubscribers.push(unsub);
    }

    return () => {
      unsubscribers.forEach((unsub) => unsub());
      if (updateTimerRef.current) {
        clearTimeout(updateTimerRef.current);
      }
    };
  }, [aulaIds.join(",")]);

  return { statuses, loading };
}
