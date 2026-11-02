"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch } from "@/lib/api/client";
import { useRealtimeTicketDetail } from "@/hooks/useRealtimeTicket";
import { crearCoordinadorDeTicket, type CoordinadorDeTicket } from "@/lib/tickets/refetch-coordinador";
import { tipoRefetchParaEvento, type TipoRefetchTicket } from "@/lib/tickets/realtime-refetch";
import { motivoBloqueoChat, type TicketDetalle } from "./ticket-detalle-types";

/**
 * Carga y mantiene al día el detalle de un ticket (RF024), compartido entre
 * `/tickets/[id]` y el modal del tablero (tablero-modal-ticket): un solo
 * lugar para el refetch silencioso, la suscripción en tiempo real y el texto
 * de bloqueo del chat, así las dos vistas no pueden divergir sobre cuándo
 * recargar o cuándo se puede comentar.
 *
 * `ticketId` en `null` deja el hook inactivo (sin pedir nada ni suscribirse):
 * así el modal no dispara una carga mientras está cerrado.
 *
 * El modal reabre un ticket distinto sin desmontarse, así que una respuesta
 * que llega tarde para el ticket anterior no puede pisar el estado del que
 * se está mostrando ahora (revisión fría de `bdb67d0`, hallazgo [ALTO]).
 * `crearCoordinadorDeTicket()` es la pieza -- separada de React, probada
 * aparte en `tests/refetch-coordinador.test.ts` -- que fija cuál es el
 * ticket "vigente" y confina a él tanto el refetch en vuelo/pendiente como
 * la aplicación de cualquier respuesta: `cargarTicket`, `cargarComentarios`
 * y `aplicarPrioridadOptimista` descartan lo que llegue para un ticket que
 * ya dejó de ser el vigente en vez de aplicarlo.
 */
export function useTicketDetalle(ticketId: number | null) {
  const [ticket, setTicket] = useState<TicketDetalle | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Un refetch silencioso que falla no puede romper la vista, pero tampoco
  // puede quedar mudo: estos dos avisos la hacen diagnosticable.
  const [refrescoFallido, setRefrescoFallido] = useState(false);
  const [accesoPerdido, setAccesoPerdido] = useState(false);

  // Una sola instancia para toda la vida del hook (no se recrea al cambiar
  // de ticket: si se recreara, perdería el rastro de qué estaba en vuelo
  // para el ticket anterior). `activar()` se llama en cada render -- no
  // dentro de un efecto -- para que ya esté al día con el `ticketId` más
  // nuevo antes de que corra cualquier callback construido en ese mismo
  // render (el mismo motivo por el que una "ref de último valor" se
  // actualiza en el cuerpo del componente y no en un `useEffect`).
  const coordinadorRef = useRef<CoordinadorDeTicket | undefined>(undefined);
  if (!coordinadorRef.current) coordinadorRef.current = crearCoordinadorDeTicket();
  const coordinador = coordinadorRef.current;
  coordinador.activar(ticketId);

  /**
   * `silencioso` es la recarga que dispara un evento de tiempo real: no toca
   * `loading`, así que el chat no se desmonta y no se pierde ni el texto a
   * medio escribir ni la posición del scroll.
   */
  const cargarTicket = useCallback(
    async (id: number, silencioso: boolean) => {
      try {
        if (!silencioso) {
          setLoading(true);
          // Solo la carga explícita limpia el error: si lo limpiara el
          // refetch silencioso, la pantalla de error quedaría con un texto
          // que no corresponde.
          setError(null);
        }
        const response = await apiFetch(`/api/tickets/${id}`);
        // El ticket vigente pudo cambiar mientras esto viajaba (el modal
        // reabrió otro antes de que esto respondiera): una respuesta vieja
        // no puede pisar el estado del ticket que se está mostrando ahora.
        if (!coordinador.esVigente(id)) return;

        if (!response.ok) {
          // 401/403 en un refetch no es un problema de red: el ticket se
          // cerró, se liberó o cambió la sesión, y ya no se puede leer.
          if (response.status === 401 || response.status === 403) {
            setAccesoPerdido(true);
            setRefrescoFallido(false);
            if (silencioso) return;
            throw new Error("Ya no tienes acceso a este ticket");
          }
          throw new Error("No se pudo cargar el ticket");
        }

        const data = await response.json();
        // `response.json()` es otro punto async: se revisa de nuevo antes
        // de aplicar.
        if (!coordinador.esVigente(id)) return;
        setTicket(data);
        setAccesoPerdido(false);
        setRefrescoFallido(false);
      } catch (err: unknown) {
        if (!coordinador.esVigente(id)) return;
        console.error("Error al cargar ticket:", err);
        if (silencioso) {
          setRefrescoFallido(true);
        } else {
          setError(err instanceof Error ? err.message : "Error al cargar el ticket");
        }
      } finally {
        if (!silencioso && coordinador.esVigente(id)) setLoading(false);
      }
    },
    [coordinador],
  );

  /**
   * Refetch liviano de RF024 (deuda del hallazgo 7): cuando el único cambio
   * de un evento es `commented`, alcanza con pedir de nuevo los comentarios
   * en vez del detalle completo (ítems, equipo, reaperturas). Siempre
   * silencioso: nunca lo dispara la carga inicial.
   */
  const cargarComentarios = useCallback(
    async (id: number) => {
      try {
        const response = await apiFetch(`/api/tickets/${id}/comentarios`);
        if (!coordinador.esVigente(id)) return;
        if (!response.ok) {
          if (response.status === 401 || response.status === 403) {
            setAccesoPerdido(true);
            setRefrescoFallido(false);
            return;
          }
          throw new Error("No se pudieron actualizar los comentarios");
        }
        const comentarios = await response.json();
        if (!coordinador.esVigente(id)) return;
        // Además de `esVigente`, se pisa contra el id del propio ticket en
        // estado: si por cualquier motivo `prev` ya no es este ticket, no
        // se le injertan comentarios ajenos.
        setTicket((prev) => (prev && prev.id === id ? { ...prev, comentarios } : prev));
        setAccesoPerdido(false);
        setRefrescoFallido(false);
      } catch (err) {
        if (!coordinador.esVigente(id)) return;
        console.error("Error al refrescar los comentarios:", err);
        setRefrescoFallido(true);
      }
    },
    [coordinador],
  );

  const ejecutarRefetch = useCallback(
    (tipo: TipoRefetchTicket, opts: { silencioso?: boolean } = {}): Promise<void> => {
      if (!ticketId) return Promise.resolve();
      return coordinador.ejecutarRefetch(ticketId, tipo, async (tipoEjecutado) => {
        if (tipoEjecutado === "completo") await cargarTicket(ticketId, opts.silencioso ?? true);
        else await cargarComentarios(ticketId);
      });
    },
    [ticketId, coordinador, cargarTicket, cargarComentarios],
  );

  useEffect(() => {
    if (!ticketId) return;
    // El cambio de ticketId es una carga nueva, no un refetch: se limpia lo
    // que haya del ticket anterior (relevante para el modal, que reutiliza
    // el mismo hook al abrir uno tras otro sin desmontarse entre medio; la
    // página siempre lo monta con `ticket` ya en `null`). El coordinador ya
    // quedó "activado" para este `ticketId` en el render que disparó este
    // efecto (ver arriba), así que cualquier refetch en vuelo/pendiente del
    // ticket anterior ya quedó abandonado antes de pedir este.
    setTicket(null);
    setError(null);
    setAccesoPerdido(false);
    setRefrescoFallido(false);
    setLoading(true);
    void ejecutarRefetch("completo", { silencioso: false });
    // `ejecutarRefetch` ya depende de `ticketId` (vía `cargarTicket`), así
    // que incluirlo no dispara una segunda vuelta por su cuenta.
  }, [ticketId, ejecutarRefetch]);

  const alLlegarEvento = useCallback(
    (data: any) => {
      const tipo = tipoRefetchParaEvento(data);
      void ejecutarRefetch(tipo);
    },
    [ejecutarRefetch],
  );

  useRealtimeTicketDetail(ticketId, alLlegarEvento);

  const bloqueoChat = motivoBloqueoChat(ticket?.estado, accesoPerdido, ticket?.puedeComentar);

  /**
   * El badge de prioridad se pinta al instante con lo que ya trae la
   * respuesta del `PATCH` (optimista); el refetch completo que sigue trae
   * después el estado autoritativo con el aviso de sistema que el cambio
   * deja en el historial. Mismo patrón que usa el chat con sus burbujas.
   *
   * Si el `PATCH` de un ticket viejo resuelve después de que el modal ya
   * reabrió otro (el usuario cambió de tarjeta mientras el cambio de
   * prioridad seguía en vuelo), `prev` ya es el ticket nuevo y `prev.id`
   * no coincide con lo que este cierre cree estar actualizando: se
   * descarta en vez de injertarle la prioridad del ticket equivocado.
   */
  const aplicarPrioridadOptimista = useCallback(
    (prioridad: string) => {
      setTicket((prev) => (prev && coordinador.esVigente(prev.id) ? { ...prev, prioridad } : prev));
      void ejecutarRefetch("completo");
    },
    [ejecutarRefetch, coordinador],
  );

  const reintentar = useCallback(() => void ejecutarRefetch("completo"), [ejecutarRefetch]);

  return {
    ticket,
    loading,
    error,
    refrescoFallido,
    accesoPerdido,
    bloqueoChat,
    ejecutarRefetch,
    aplicarPrioridadOptimista,
    reintentar,
  };
}
