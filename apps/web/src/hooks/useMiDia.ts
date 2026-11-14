"use client";

import { esTicketAbierto } from "@/lib/tickets/estados";

import { useCallback, useEffect, useMemo, useState } from "react";
import { apiFetch } from "@/lib/api/client";
import { useRealtimeSync } from "@/hooks/useRealtimeSync";
import {
  ejecutarTomarTicket,
  mantencionesPendientes,
  preferenciaMiDia,
  ticketsParaTomar,
  type MantencionMiDia,
  type TicketMiDia,
} from "@/lib/inicio/mi-dia";

type ColumnaApi<T> = { columna: string; tarjetas: T[] };
type RespuestaTablero<T> = { columnas: ColumnaApi<T>[] };
type EquipoApi = { id: number };
type UsuarioMiDia = { id?: string; name?: string | null };

const estaAbierto = (ticket: TicketMiDia) =>
  esTicketAbierto(ticket.estado);

export function useMiDia(usuario?: UsuarioMiDia) {
  const [vista, setVista] = useState<"mi-dia" | "mapa">("mi-dia");
  const [preferenciaLista, setPreferenciaLista] = useState(false);
  const [tickets, setTickets] = useState<TicketMiDia[]>([]);
  const [mantenciones, setMantenciones] = useState<MantencionMiDia[]>([]);
  const [equiposConFalla, setEquiposConFalla] = useState(0);
  const [cargando, setCargando] = useState(true);
  const [mensaje, setMensaje] = useState("");
  const [ticketConfirmacion, setTicketConfirmacion] =
    useState<TicketMiDia | null>(null);
  const [tomando, setTomando] = useState(false);

  useEffect(() => {
    if (!usuario?.id) return;
    setVista(preferenciaMiDia(usuario.id));
    setPreferenciaLista(true);
  }, [usuario?.id]);

  const refrescar = useCallback(async (): Promise<TicketMiDia[]> => {
    if (!usuario?.id) return [];
    setCargando(true);
    try {
      const [respuestaTickets, respuestaMantenciones, respuestaEquipos] =
        await Promise.all([
          apiFetch("/api/tickets/tablero?vista=reportes", {
            cache: "no-store",
          }),
          apiFetch("/api/tickets/tablero?vista=mantenciones", {
            cache: "no-store",
          }),
          apiFetch("/api/equipos_api?estadoTecnico=FALLA_REPORTADA", {
            cache: "no-store",
          }),
        ]);
      if (
        !respuestaTickets.ok ||
        !respuestaMantenciones.ok ||
        !respuestaEquipos.ok
      )
        throw new Error();
      const [datosTickets, datosMantenciones, datosEquipos] = await Promise.all(
        [
          respuestaTickets.json() as Promise<RespuestaTablero<TicketMiDia>>,
          respuestaMantenciones.json() as Promise<
            RespuestaTablero<Omit<MantencionMiDia, "columna">>
          >,
          respuestaEquipos.json() as Promise<EquipoApi[]>,
        ],
      );
      const tarjetas = datosTickets.columnas.flatMap(
        (columna) => columna.tarjetas,
      );
      const abiertos = tarjetas.filter(
        (ticket) => ticket.tipo !== "MANTENCION" && estaAbierto(ticket),
      );
      const tarjetasMantencion = datosMantenciones.columnas.flatMap((columna) =>
        columna.tarjetas.map((tarjeta) => ({
          ...tarjeta,
          columna: columna.columna,
        })),
      );
      setTickets(abiertos);
      setMantenciones(mantencionesPendientes(tarjetasMantencion, usuario.id));
      setEquiposConFalla(datosEquipos.length);
      return abiertos;
    } catch {
      setMensaje("No se pudieron actualizar los indicadores.");
      return [];
    } finally {
      setCargando(false);
    }
  }, [usuario?.id]);

  useEffect(() => {
    void refrescar();
  }, [refrescar]);
  useRealtimeSync("tickets-updated", () => void refrescar());
  useRealtimeSync("equipos-updated", () => void refrescar());

  const elegibles = tickets.filter(
    (ticket) =>
      !ticket.asignadoA && ["PENDIENTE", "EN_REVISION"].includes(ticket.estado),
  );
  const paraTomar = useMemo(() => ticketsParaTomar(elegibles), [tickets]);
  const propios = useMemo(
    () => tickets.filter((ticket) => ticket.asignadoA === usuario?.id),
    [tickets, usuario?.id],
  );

  const cambiarVista = (nuevaVista: "mi-dia" | "mapa") => {
    setVista(nuevaVista);
    if (!usuario?.id) return;
    try {
      localStorage.setItem(`inicio:vista:${usuario.id}`, nuevaVista);
    } catch {
      /* storage opcional */
    }
  };

  const confirmarTomar = async () => {
    if (!ticketConfirmacion) return;
    setTomando(true);
    try {
      const resultado = await ejecutarTomarTicket(
        ticketConfirmacion.id,
        async (id) => {
          const respuesta = await apiFetch(`/api/tickets/${id}/asignar`, {
            method: "PATCH",
          });
          if (respuesta.ok) return { ok: true, status: respuesta.status };
          return { ok: false, status: respuesta.status };
        },
        refrescar,
      );
      setMensaje(resultado.ok ? "Ticket asignado a ti." : resultado.mensaje);
      setTicketConfirmacion(null);
    } catch {
      setMensaje("No se pudo tomar el ticket. Intenta nuevamente.");
    } finally {
      setTomando(false);
    }
  };

  return {
    vista,
    preferenciaLista,
    tickets,
    paraTomar,
    propios,
    mantenciones,
    equiposConFalla,
    cargando,
    mensaje,
    ticketConfirmacion,
    tomando,
    cambiarVista,
    setTicketConfirmacion,
    confirmarTomar,
  };
}
