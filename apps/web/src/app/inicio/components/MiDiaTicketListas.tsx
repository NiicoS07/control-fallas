"use client";

import { usaPrioridad } from "@/lib/tickets/clasificacion-labels";
import Link from "next/link";
import { etiquetaEstado } from "@/lib/estados/presentacion";
import type { TicketMiDia } from "@/lib/inicio/mi-dia";

function haceCuanto(fecha: string) {
  const minutos = Math.max(
    0,
    Math.floor((Date.now() - new Date(fecha).getTime()) / 60_000),
  );
  if (minutos < 1) return "recién";
  if (minutos < 60) return `hace ${minutos} min`;
  if (minutos < 1440) return `hace ${Math.floor(minutos / 60)} h`;
  const dias = Math.floor(minutos / 1440);
  return `hace ${dias} ${dias === 1 ? "día" : "días"}`;
}

function TicketRow({
  ticket,
  propio,
  onTomar,
}: {
  ticket: TicketMiDia;
  propio: boolean;
  onTomar?: (ticket: TicketMiDia, boton: HTMLButtonElement) => void;
}) {
  return (
    <li className="flex items-center justify-between gap-2 py-3">
      <Link className="min-w-0 flex-1" href={`/tickets/${ticket.id}`}>
        <span className="block truncate text-sm font-medium">
          {ticket.titulo || `Ticket #${ticket.id}`}
        </span>
        <span className="block text-xs text-gray-500">
          {ticket.ubicacion} · {haceCuanto(ticket.fechaReporte)}
          {propio
            ? ` · ${etiquetaEstado(ticket.estado, ticket.tipo)}`
            : ` · ${usaPrioridad(ticket.tipo) ? ticket.prioridad?.toLowerCase() : "solicitud"}`}
        </span>
      </Link>
      {!propio && onTomar && (
        <button
          type="button"
          onClick={(event) => onTomar(ticket, event.currentTarget)}
          className="rounded-lg bg-[var(--brand-primary)] px-3 py-1.5 text-xs font-medium text-white"
        >
          Tomar
        </button>
      )}
    </li>
  );
}

function ListaTickets({
  titulo,
  tickets,
  propio,
  cargando,
  onTomar,
}: {
  titulo: string;
  tickets: TicketMiDia[];
  propio: boolean;
  cargando: boolean;
  onTomar?: (ticket: TicketMiDia, boton: HTMLButtonElement) => void;
}) {
  return (
    <section className="rounded-xl border border-gray-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
      <h2 className="mb-3 font-semibold">{titulo}</h2>
      {cargando ? (
        <div
          className="skeleton-shimmer h-16 rounded-lg"
          aria-label={`Cargando ${titulo.toLowerCase()}`}
        />
      ) : tickets.length ? (
        <ul className="divide-y divide-gray-100 dark:divide-zinc-800">
          {tickets.slice(0, 8).map((ticket) => (
            <TicketRow
              key={ticket.id}
              ticket={ticket}
              propio={propio}
              onTomar={onTomar}
            />
          ))}
        </ul>
      ) : (
        <p className="text-sm text-gray-500">Sin tickets pendientes</p>
      )}
    </section>
  );
}

export function ListaParaTomar({
  tickets,
  cargando,
  onTomar,
}: {
  tickets: TicketMiDia[];
  cargando: boolean;
  onTomar: (ticket: TicketMiDia, boton: HTMLButtonElement) => void;
}) {
  return (
    <ListaTickets
      titulo="Para tomar"
      tickets={tickets}
      propio={false}
      cargando={cargando}
      onTomar={onTomar}
    />
  );
}

export function ListaMisTickets({
  tickets,
  cargando,
}: {
  tickets: TicketMiDia[];
  cargando: boolean;
}) {
  return (
    <ListaTickets
      titulo="Mis tickets"
      tickets={tickets}
      propio
      cargando={cargando}
    />
  );
}
