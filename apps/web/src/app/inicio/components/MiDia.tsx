"use client";

import { useCallback, useRef } from "react";
import { useSession } from "next-auth/react";
import SwitchSegmentado from "@/components/ui/SwitchSegmentado";
import { ZONA_HORARIA_CHILE } from "@/lib/fechas";
import { useMiDia } from "@/hooks/useMiDia";
import type { TicketMiDia } from "@/lib/inicio/mi-dia";
import DialogoTomarTicket from "./DialogoTomarTicket";
import ListaMantencionesPendientes from "./ListaMantencionesPendientes";
import { ListaMisTickets, ListaParaTomar } from "./MiDiaTicketListas";
import MiDiaIndicadores from "./MiDiaIndicadores";
import MiDiaSaludo from "./MiDiaSaludo";

type UsuarioSession = { id?: string; name?: string | null; rol?: string };
type Props = { mapa: React.ReactNode };

export default function MiDia({ mapa }: Props) {
  const { data: session, status } = useSession();
  const usuario = session?.user as UsuarioSession | undefined;
  if (status === "loading") {
    return (
      <div className="space-y-4 p-4" aria-label="Cargando inicio">
        <div className="skeleton-shimmer h-10 w-52 rounded-full" />
        <div className="skeleton-shimmer h-28 rounded-2xl" />
      </div>
    );
  }
  if (usuario?.rol !== "SOPORTE_TECNICO") return <>{mapa}</>;
  return <MiDiaSoporte mapa={mapa} usuario={usuario} />;
}

function MiDiaSoporte({ mapa, usuario }: Props & { usuario: UsuarioSession }) {
  const origenBotonRef = useRef<HTMLButtonElement | null>(null);
  const miDia = useMiDia(usuario);

  const abrirDialogo = (ticket: TicketMiDia, boton: HTMLButtonElement) => {
    origenBotonRef.current = boton;
    miDia.setTicketConfirmacion(ticket);
  };
  const cerrarDialogo = useCallback(
    () => miDia.setTicketConfirmacion(null),
    [miDia.setTicketConfirmacion],
  );
  const fecha = new Intl.DateTimeFormat("es-CL", {
    timeZone: ZONA_HORARIA_CHILE,
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date());

  if (!miDia.preferenciaLista) {
    return (
      <div className="space-y-4 p-4" aria-label="Cargando inicio">
        <div className="skeleton-shimmer h-10 w-52 rounded-full" />
        <div className="skeleton-shimmer h-28 rounded-2xl" />
      </div>
    );
  }
  return (
    <div className="space-y-5 rounded-3xl bg-slate-100 p-4 text-gray-900 dark:bg-zinc-950 dark:text-gray-100 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SwitchSegmentado
          opciones={[
            { valor: "mi-dia", etiqueta: "Mi día" },
            { valor: "mapa", etiqueta: "Mapa y tickets" },
          ]}
          valor={miDia.vista}
          onChange={miDia.cambiarVista}
          etiqueta="Vista de inicio"
          tamano="compacto"
        />
        <span className="text-xs text-gray-500">{fecha}</span>
      </div>
      {miDia.vista === "mapa" ? (
        mapa
      ) : (
        <>
          <MiDiaSaludo nombre={usuario.name?.trim() || ""} />
          {miDia.mensaje && (
            <p
              role="status"
              className="text-sm text-gray-600 dark:text-gray-300"
            >
              {miDia.mensaje}
            </p>
          )}
          <MiDiaIndicadores
            paraTomar={miDia.paraTomar.length}
            tieneAlta={miDia.paraTomar.some(
              (ticket) => ticket.prioridad === "ALTA",
            )}
            propios={miDia.propios.length}
            mantenciones={miDia.mantenciones.length}
            equiposConFalla={miDia.equiposConFalla}
            cargando={miDia.cargando}
          />
          <div className="grid gap-4 lg:grid-cols-3">
            <ListaParaTomar
              tickets={miDia.paraTomar}
              cargando={miDia.cargando}
              onTomar={abrirDialogo}
            />
            <ListaMisTickets
              tickets={miDia.propios}
              cargando={miDia.cargando}
            />
            <ListaMantencionesPendientes
              mantenciones={miDia.mantenciones}
              cargando={miDia.cargando}
            />
          </div>
        </>
      )}
      {miDia.ticketConfirmacion && (
        <DialogoTomarTicket
          ticket={miDia.ticketConfirmacion}
          tomando={miDia.tomando}
          botonOrigen={origenBotonRef.current}
          onCerrar={cerrarDialogo}
          onConfirmar={() => void miDia.confirmarTomar()}
        />
      )}
    </div>
  );
}
