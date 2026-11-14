"use client";

import { esTicketCerrado } from "@/lib/tickets/estados";

import { Monitor } from "lucide-react";
import Link from "next/link";
import { esClicNormal } from "@/lib/esClicNormal";
import {
  PRIORIDAD_LABEL,
  PrioridadBadge,
  TipoReporteBadge,
  type PrioridadTicket,
} from "@/components/ui/ClasificacionTicket";
import { type TarjetaTablero } from "@/lib/tablero/columnas";
import TomadoPor from "@/components/tickets/TomadoPor";
import { usaPrioridad } from "@/lib/tickets/clasificacion-labels";

/**
 * Una tarjeta del tablero (RF041), de solo lectura: el clic (o Enter) abre el
 * detalle si el usuario puede verlo; el estado no se cambia desde acá. El
 * único control propio es el de prioridad, que no es un cambio de estado.
 */

/** "hace 3 días" en una tarjeta es más legible que una fecha. */
export function antiguedad(desdeIso: string, ahora = Date.now()): string {
  const minutos = Math.floor((ahora - Date.parse(desdeIso)) / 60000);
  if (!Number.isFinite(minutos) || minutos < 1) return "recién";
  if (minutos < 60) return `hace ${minutos} min`;
  const horas = Math.floor(minutos / 60);
  if (horas < 24) return `hace ${horas} h`;
  const dias = Math.floor(horas / 24);
  if (dias < 30) return `hace ${dias} ${dias === 1 ? "día" : "días"}`;
  const meses = Math.floor(dias / 30);
  return `hace ${meses} ${meses === 1 ? "mes" : "meses"}`;
}

export default function TarjetaTicket({
  tarjeta,
  onAbrir,
  onPrioridad,
  prioridadEnCurso,
}: {
  tarjeta: TarjetaTablero;
  onAbrir: (id: number) => void;
  onPrioridad: (tarjeta: TarjetaTablero, prioridad: PrioridadTicket) => void;
  prioridadEnCurso: boolean;
}) {
  // La API responde 409 a un cambio de prioridad en un ticket cerrado o
  // cancelado, así que ahí el control no se ofrece.
  const puedeRepriorizar = !esTicketCerrado(tarjeta.estado) && usaPrioridad(tarjeta.tipo);
  // Sin enlace si el usuario no puede abrir el detalle (lo calcula el
  // servidor con la misma regla de `authorize()`): el tablero no promete una
  // tarjeta que después responde 403.
  const { puedeAbrir } = tarjeta;

  return (
    <article
      aria-disabled={!puedeAbrir || undefined}
      className={`relative block w-full rounded-xl border border-gray-200/80 bg-white p-3 text-left transition-[border-color,background-color,box-shadow] duration-150 dark:border-zinc-700/60 dark:bg-zinc-800 ${
        puedeAbrir
          ? "cursor-pointer hover:border-[var(--brand-accent)]/40 hover:bg-gray-50/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)] dark:hover:border-[var(--brand-accent)]/50 dark:hover:bg-zinc-800/80"
          : "cursor-default opacity-70"
      }`}
    >
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          {puedeAbrir ? (
            <Link
              href={`/tickets/${tarjeta.id}`}
              aria-label={`Abrir ticket #${tarjeta.id}: ${tarjeta.titulo}`}
              onClick={(event) => {
                if (!esClicNormal(event)) return;
                event.preventDefault();
                onAbrir(tarjeta.id);
              }}
              className="block break-words text-sm font-medium text-gray-900 [overflow-wrap:anywhere] line-clamp-2 hover:underline before:absolute before:inset-0 focus-visible:outline-none focus-visible:before:ring-2 focus-visible:before:ring-[var(--brand-primary)] dark:text-gray-100"
            >
              {tarjeta.titulo}
            </Link>
          ) : (
            <p className="break-words text-sm font-medium text-gray-900 [overflow-wrap:anywhere] line-clamp-2 dark:text-gray-100">{tarjeta.titulo}</p>
          )}
          <p className="truncate text-xs text-gray-500 dark:text-gray-400">{tarjeta.ubicacion}</p>
        </div>
        <span className="shrink-0 text-[0.7rem] font-mono text-gray-400 dark:text-gray-500">
          #{tarjeta.id}
        </span>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <TipoReporteBadge tipo={tarjeta.tipo} />
        {usaPrioridad(tarjeta.tipo) && <PrioridadBadge prioridad={tarjeta.prioridad} />}
      </div>

      <dl className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-500 dark:text-gray-400">
        <div className="flex items-center gap-1">
          <dt className="sr-only">Equipos</dt>
          <Monitor className="h-3.5 w-3.5" aria-hidden="true" />
          <dd>
            {tarjeta.cantidadEquipos} {tarjeta.cantidadEquipos === 1 ? "equipo" : "equipos"}
          </dd>
        </div>
        {tarjeta.tipo !== "MANTENCION" && <div className="flex min-w-0 items-center gap-1"><dt className="sr-only">Tomado por</dt><dd className="truncate"><TomadoPor nombre={tarjeta.asignadoANombre} compacto ocultarSinTomar={esTicketCerrado(tarjeta.estado)} /></dd></div>}
        <div className="flex items-center gap-1">
          <dt className="sr-only">Antigüedad</dt>
          <dd>{antiguedad(tarjeta.fechaReporte)}</dd>
        </div>
      </dl>

      {puedeRepriorizar && (
        <div
          className="relative z-10 mt-2 flex items-center justify-between gap-2"
          // El control vive dentro de la tarjeta clicable: sin esto, el clic
          // en el desplegable también abriría el detalle.
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
        >
          <label htmlFor={`prioridad-${tarjeta.id}`} className="sr-only">
            Cambiar la prioridad del ticket #{tarjeta.id}
          </label>
          <select
            id={`prioridad-${tarjeta.id}`}
            value={tarjeta.prioridad}
            disabled={prioridadEnCurso}
            onChange={(e) => onPrioridad(tarjeta, e.target.value as PrioridadTicket)}
            className="w-full rounded-lg border border-gray-200 bg-gray-50 px-2 py-1 text-xs text-gray-600 focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)] disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-gray-300"
          >
            {(["ALTA", "MEDIA", "BAJA"] as PrioridadTicket[]).map((valor) => (
              <option key={valor} value={valor}>
                Prioridad {PRIORIDAD_LABEL[valor].toLowerCase()}
              </option>
            ))}
          </select>
        </div>
      )}
    </article>
  );
}
