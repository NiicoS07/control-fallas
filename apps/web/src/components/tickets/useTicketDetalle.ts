"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch } from "@/lib/api/client";
import { useRealtimeTicketDetail } from "@/hooks/useRealtimeTicket";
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
 */
export function useTicketDetalle(ticketId: number | null) {
  const [ticket, setTicket] = useState<TicketDetalle | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Un refetch silencioso que falla no puede romper la vista, pero tampoco
  // puede quedar mudo: estos dos avisos la hacen diagnosticable.
  const [refrescoFallido, setRefrescoFallido] = useState(false);
  const [accesoPerdido, setAccesoPerdido] = useState(false);

  // Un solo refetch en vuelo a la vez: los eventos pueden llegar en ráfaga
  // (un comentario y un cambio de estado seguidos) y dos respuestas fuera de
  // orden dejarían la ficha con datos viejos. Si llega algo mientras hay uno
  // en curso, se anota el tipo pendiente (el `completo` siempre gana sobre
  // `comentarios`) y se ejecuta recién al terminar el actual.
  const refetchEnVueloRef = useRef(false);
  const refetchPendienteRef = useRef<TipoRefetchTicket | null>(null);

  /**
   * `silencioso` es la recarga que dispara un evento de tiempo real: no toca
   * `loading`, así que el chat no se desmonta y no se pierde ni el texto a
   * medio escribir ni la posición del scroll.
   */
  const cargarTicket = useCallback(
    async (silencioso = false) => {
      if (!ticketId) return;
      try {
        if (!silencioso) {
          setLoading(true);
          // Solo la carga explícita limpia el error: si lo limpiara el
          // refetch silencioso, la pantalla de error quedaría con un texto
          // que no corresponde.
          setError(null);
        }
        const response = await apiFetch(`/api/tickets/${ticketId}`);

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
        setTicket(data);
        setAccesoPerdido(false);
        setRefrescoFallido(false);
      } catch (err: unknown) {
        console.error("Error al cargar ticket:", err);
        if (silencioso) {
          setRefrescoFallido(true);
        } else {
          setError(err instanceof Error ? err.message : "Error al cargar el ticket");
        }
      } finally {
        if (!silencioso) setLoading(false);
      }
    },
    [ticketId],
  );

  /**
   * Refetch liviano de RF024 (deuda del hallazgo 7): cuando el único cambio
   * de un evento es `commented`, alcanza con pedir de nuevo los comentarios
   * en vez del detalle completo (ítems, equipo, reaperturas). Siempre
   * silencioso: nunca lo dispara la carga inicial.
   */
  const cargarComentarios = useCallback(async () => {
    if (!ticketId) return;
    try {
      const response = await apiFetch(`/api/tickets/${ticketId}/comentarios`);
      if (!response.ok) {
        if (response.status === 401 || response.status === 403) {
          setAccesoPerdido(true);
          setRefrescoFallido(false);
          return;
        }
        throw new Error("No se pudieron actualizar los comentarios");
      }
      const comentarios = await response.json();
      setTicket((prev) => (prev ? { ...prev, comentarios } : prev));
      setAccesoPerdido(false);
      setRefrescoFallido(false);
    } catch (err) {
      console.error("Error al refrescar los comentarios:", err);
      setRefrescoFallido(true);
    }
  }, [ticketId]);

  const ejecutarRefetch = useCallback(
    async (tipo: TipoRefetchTicket, opts: { silencioso?: boolean } = {}) => {
      if (refetchEnVueloRef.current) {
        // El completo siempre gana: si ya hay uno pendiente y llega un
        // "comentarios", o viceversa, el más completo es el que se respeta.
        refetchPendienteRef.current =
          refetchPendienteRef.current === "completo" || tipo === "completo" ? "completo" : "comentarios";
        return;
      }
      refetchEnVueloRef.current = true;
      try {
        if (tipo === "completo") await cargarTicket(opts.silencioso ?? true);
        else await cargarComentarios();
      } finally {
        refetchEnVueloRef.current = false;
        const pendiente = refetchPendienteRef.current;
        if (pendiente) {
          refetchPendienteRef.current = null;
          void ejecutarRefetch(pendiente);
        }
      }
    },
    [cargarTicket, cargarComentarios],
  );

  useEffect(() => {
    if (!ticketId) return;
    // El cambio de ticketId es una carga nueva, no un refetch: se limpia lo
    // que haya del ticket anterior (relevante para el modal, que reutiliza
    // el mismo hook al abrir uno tras otro sin desmontarse entre medio; la
    // página siempre lo monta con `ticket` ya en `null`).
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

  const bloqueoChat = motivoBloqueoChat(ticket?.estado, accesoPerdido);

  /**
   * El badge de prioridad se pinta al instante con lo que ya trae la
   * respuesta del `PATCH` (optimista); el refetch completo que sigue trae
   * después el estado autoritativo con el aviso de sistema que el cambio
   * deja en el historial. Mismo patrón que usa el chat con sus burbujas.
   */
  const aplicarPrioridadOptimista = useCallback((prioridad: string) => {
    setTicket((prev) => (prev ? { ...prev, prioridad } : prev));
    void ejecutarRefetch("completo");
  }, [ejecutarRefetch]);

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
