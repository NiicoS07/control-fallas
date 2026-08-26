import { apiFetch } from "@/lib/api/client";
/**
 * Hooks especializados para laboratorios y aulas en tiempo real
 */

import { useState, useEffect, useRef } from "react";
import { useSession } from "next-auth/react";
import { getRealtimeClient, isFirebaseProvider, getRealtimeProviderName } from "@/lib/realtime";
import type { Equipo, LabSummary, AulaSummary, EstadoAgregado } from "@/lib/realtime/types";
import { summarizeLab, summarizeAula } from "@/lib/realtime/utils";
import { queryKeys } from "@/lib/realtime/query-keys";

/**
 * Obtiene el tenantId de la sesión NextAuth activa en el cliente. El campo
 * no está tipado en `Session["user"]` (se agrega dinámicamente en los
 * callbacks jwt/session de `lib/auth/config.ts`), de ahí el cast.
 */
export function useTenantId(): string | null {
  const { data: session } = useSession();
  const user = session?.user as unknown as { tenantId?: string | null } | undefined;
  return user?.tenantId ?? null;
}

/** Canal legacy usado por el provider `broadcast` (sin invalidación por queryKey). */
const LEGACY_EQUIPOS_UPDATED = "equipos-updated";

/**
 * Resuelve los canales de suscripción a escuchar cuando el provider activo
 * NO es Firebase. Con `socket`, el outbox del servidor emite `queryKeys`
 * reales (`tenant:{tenantId}:...`), así que hay que suscribirse a esos
 * strings exactos en vez del canal legacy `"equipos-updated"` (que el
 * provider socket nunca publica). Con `broadcast` se mantiene el contrato
 * legacy tal cual.
 */
function resolveChannels(tenantId: string | null, builder: (tenantId: string) => string[]): string[] {
  if (getRealtimeProviderName() === "socket") {
    return tenantId ? builder(tenantId).filter(Boolean) : [];
  }
  return [LEGACY_EQUIPOS_UPDATED];
}

/** Suscribe el mismo callback a varios canales y devuelve un único unsubscribe. */
function subscribeMany(
  client: ReturnType<typeof getRealtimeClient>,
  channels: string[],
  callback: (data: any) => void
): () => void {
  const unsubs = channels.map((channel) => client.subscribe(channel, callback));
  return () => unsubs.forEach((unsub) => unsub());
}

/**
 * Hook para obtener equipos de un laboratorio en tiempo real
 */
export function useEquiposByLab(labId: number | null): {
  equipos: Equipo[];
  loading: boolean;
} {
  const [equipos, setEquipos] = useState<Equipo[]>([]);
  const [loading, setLoading] = useState(true);
  const tenantId = useTenantId();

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

      // Escuchar actualizaciones (queryKeys reales con socket, canal legacy con broadcast)
      const channels = resolveChannels(tenantId, (t) => [
        queryKeys.equipmentList(t),
        queryKeys.labLayout(t, labId),
      ]);
      const unsubscribe = subscribeMany(client, channels, (data) => {
        if (getRealtimeProviderName() === "socket" || data?.laboratorioId === labId) {
          fetchEquipos();
        }
      });

      return () => {
        unsubscribe();
      };
    }
  }, [labId, tenantId]);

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
  const tenantId = useTenantId();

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

      const channels = resolveChannels(tenantId, (t) => [
        queryKeys.equipmentList(t),
        queryKeys.classroomLayout(t, aulaId),
      ]);
      const unsubscribe = subscribeMany(client, channels, (data) => {
        if (getRealtimeProviderName() === "socket" || data?.aulaId === aulaId) {
          fetchEquipos();
        }
      });

      return () => {
        unsubscribe();
      };
    }
  }, [aulaId, tenantId]);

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
  const tenantId = useTenantId();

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

      const channels = resolveChannels(tenantId, (t) => [
        queryKeys.equipmentList(t),
        queryKeys.labLayout(t, labId),
      ]);
      const unsubscribe = subscribeMany(client, channels, (data) => {
        if (getRealtimeProviderName() === "socket" || data?.laboratorioId === labId) {
          fetchAndSummarize();
        }
      });

      return () => {
        unsubscribe();
      };
    }
  }, [labId, tenantId]);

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
  const tenantId = useTenantId();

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

      const channels = resolveChannels(tenantId, (t) => [
        queryKeys.equipmentList(t),
        queryKeys.classroomLayout(t, aulaId),
      ]);
      const unsubscribe = subscribeMany(client, channels, (data) => {
        if (getRealtimeProviderName() === "socket" || data?.aulaId === aulaId) {
          fetchAndSummarize();
        }
      });

      return () => {
        unsubscribe();
      };
    }
  }, [aulaId, tenantId]);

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
  const tenantId = useTenantId();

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

      // Escuchar updates: con socket, un canal `labLayout` dedicado por lab
      // (así el callback ya sabe qué labId refrescar); con broadcast, el
      // canal legacy compartido filtrado por `data.laboratorioId`.
      const refreshLab = async (labId: number) => {
        try {
          const res = await apiFetch(`/api/equipos_api?laboratorioId=${labId}`);
          const equipos: Equipo[] = await res.json();
          const summary = summarizeLab(labId, equipos);
          scheduleUpdate(labId, summary);
        } catch {
          // ignore
        }
      };

      if (getRealtimeProviderName() === "socket" && tenantId) {
        labIds.forEach((labId) => {
          const unsub = subscribeMany(
            client,
            [queryKeys.equipmentList(tenantId), queryKeys.labLayout(tenantId, labId)],
            () => void refreshLab(labId)
          );
          unsubscribers.push(unsub);
        });
      } else {
        const unsub = client.subscribe("equipos-updated", async (data) => {
          if (data.laboratorioId && labIds.includes(data.laboratorioId)) {
            await refreshLab(data.laboratorioId);
          }
        });
        unsubscribers.push(unsub);
      }
    }

    return () => {
      unsubscribers.forEach((unsub) => unsub());
      if (updateTimerRef.current) {
        clearTimeout(updateTimerRef.current);
      }
    };
  }, [labIds.join(","), tenantId]); // Dependencia serializada de los IDs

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
  const tenantId = useTenantId();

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

      const refreshAula = async (aulaId: number) => {
        try {
          const res = await apiFetch(`/api/equipos_api?aulaId=${aulaId}`);
          const equipos: Equipo[] = await res.json();
          const summary = summarizeAula(aulaId, equipos);
          scheduleUpdate(aulaId, summary);
        } catch {
          // ignore
        }
      };

      if (getRealtimeProviderName() === "socket" && tenantId) {
        aulaIds.forEach((aulaId) => {
          const unsub = subscribeMany(
            client,
            [queryKeys.equipmentList(tenantId), queryKeys.classroomLayout(tenantId, aulaId)],
            () => void refreshAula(aulaId)
          );
          unsubscribers.push(unsub);
        });
      } else {
        const unsub = client.subscribe("equipos-updated", async (data) => {
          if (data.aulaId && aulaIds.includes(data.aulaId)) {
            await refreshAula(data.aulaId);
          }
        });
        unsubscribers.push(unsub);
      }
    }

    return () => {
      unsubscribers.forEach((unsub) => unsub());
      if (updateTimerRef.current) {
        clearTimeout(updateTimerRef.current);
      }
    };
  }, [aulaIds.join(","), tenantId]);

  return { statuses, loading };
}
