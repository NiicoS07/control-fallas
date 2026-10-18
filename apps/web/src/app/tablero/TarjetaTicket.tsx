"use client";

import { useDraggable } from "@dnd-kit/core";
import { GripVertical, Lock, Monitor, User } from "lucide-react";
import {
  PRIORIDAD_LABEL,
  PrioridadBadge,
  TipoReporteBadge,
  type PrioridadTicket,
} from "@/components/ui/ClasificacionTicket";
import { ESTADOS_TERMINALES, type TarjetaTablero } from "@/lib/tablero/transiciones";

/**
 * Una tarjeta del tablero (RF041). Es arrastrable completa, pero el clic abre
 * el detalle: `@dnd-kit` distingue los dos con la distancia mínima de
 * activación que configura el tablero, y el control de prioridad se queda los
 * eventos de puntero para que tocarlo no empiece un arrastre.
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
  arrastrable,
  onAbrir,
  onPrioridad,
  prioridadEnCurso,
}: {
  tarjeta: TarjetaTablero;
  arrastrable: boolean;
  onAbrir: (id: number) => void;
  onPrioridad: (tarjeta: TarjetaTablero, prioridad: PrioridadTicket) => void;
  prioridadEnCurso: boolean;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: tarjeta.id,
    disabled: !arrastrable,
    data: { tarjeta },
  });

  // La API responde 409 a un cambio de prioridad en un ticket cerrado o
  // cancelado, así que ahí el control no se ofrece.
  const puedeRepriorizar = !ESTADOS_TERMINALES.includes(tarjeta.estado);
  // Sin enlace ni arrastre si el usuario no puede abrir el detalle (lo
  // calcula el servidor con la misma regla de `authorize()`): el tablero no
  // promete una tarjeta que después responde 403.
  const { puedeAbrir } = tarjeta;

  return (
    <article
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      aria-disabled={!puedeAbrir || undefined}
      aria-label={
        puedeAbrir
          ? `Ticket #${tarjeta.id}: ${tarjeta.titulo}`
          : `Ticket #${tarjeta.id}: ${tarjeta.titulo}. Sin acceso: lo tiene ${tarjeta.asignadoANombre || "otra persona"}.`
      }
      onClick={puedeAbrir ? () => onAbrir(tarjeta.id) : undefined}
      onKeyDown={(e) => {
        // El arrastre con teclado lo da el `KeyboardSensor` que registra el
        // tablero (espacio levanta y suelta, las flechas cambian de columna);
        // lo que `useDraggable` aporta son los atributos ARIA que lo anuncian.
        // Enter queda libre para abrir el detalle.
        if (e.key === "Enter" && puedeAbrir) {
          e.preventDefault();
          onAbrir(tarjeta.id);
        }
      }}
      className={`group block w-full rounded-xl border border-gray-200/80 bg-white p-3 text-left transition dark:border-zinc-700/60 dark:bg-zinc-800 ${
        puedeAbrir
          ? "cursor-pointer hover:border-[var(--brand-accent)]/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)] dark:hover:border-[var(--brand-accent)]/50"
          : "cursor-default opacity-70"
      } ${isDragging ? "opacity-40" : ""}`}
    >
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-gray-900 dark:text-gray-100">
            {tarjeta.titulo}
          </p>
          <p className="truncate text-xs text-gray-500 dark:text-gray-400">{tarjeta.ubicacion}</p>
        </div>
        <span className="shrink-0 text-[0.7rem] font-mono text-gray-400 dark:text-gray-500">
          #{tarjeta.id}
        </span>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <TipoReporteBadge tipo={tarjeta.tipo} />
        <PrioridadBadge prioridad={tarjeta.prioridad} />
      </div>

      <dl className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-500 dark:text-gray-400">
        <div className="flex items-center gap-1">
          <dt className="sr-only">Equipos</dt>
          <Monitor className="h-3.5 w-3.5" aria-hidden="true" />
          <dd>
            {tarjeta.cantidadEquipos} {tarjeta.cantidadEquipos === 1 ? "equipo" : "equipos"}
          </dd>
        </div>
        <div className="flex min-w-0 items-center gap-1">
          <dt className="sr-only">Asignado a</dt>
          {puedeAbrir ? (
            <User className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          ) : (
            <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          )}
          <dd className="truncate">{tarjeta.asignadoANombre || "Sin asignar"}</dd>
        </div>
        <div className="flex items-center gap-1">
          <dt className="sr-only">Antigüedad</dt>
          <dd>{antiguedad(tarjeta.fechaReporte)}</dd>
        </div>
      </dl>

      {puedeRepriorizar && (
        <div
          className="mt-2 flex items-center justify-between gap-2"
          // El control vive dentro de la tarjeta arrastrable: sin esto, abrir
          // el desplegable empezaría un arrastre y el clic abriría el detalle.
          onClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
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
          {arrastrable && (
            <GripVertical
              className="h-4 w-4 shrink-0 text-gray-300 transition group-hover:text-gray-400 dark:text-zinc-600 dark:group-hover:text-zinc-500"
              aria-hidden="true"
            />
          )}
        </div>
      )}
    </article>
  );
}
