"use client";

import { Calendar, Monitor, Users } from "lucide-react";
import Link from "next/link";
import { esClicNormal } from "@/lib/esClicNormal";
import { descripcionAlcance, descripcionProgreso, type TarjetaMantencion } from "@/lib/tablero/columnas-mantenciones";

/**
 * Una tarjeta de mantención programada (RF041 opción B), de solo lectura: el
 * clic (o Enter) abre el detalle si el usuario puede verlo. No hay control de
 * estado ni de prioridad acá: el avance sale del proceso normal (soporte
 * desde la app móvil, o el detalle del ticket).
 */

function formatearFecha(iso: string): string {
  return new Date(iso).toLocaleDateString("es-CL", { day: "2-digit", month: "2-digit", year: "numeric" });
}

export default function TarjetaMantencionCard({
  tarjeta,
  onAbrir,
}: {
  tarjeta: TarjetaMantencion;
  onAbrir: (id: number) => void;
}) {
  const { puedeAbrir } = tarjeta;
  const alcance = descripcionAlcance(tarjeta);
  const progresoTexto = descripcionProgreso(tarjeta.progreso);
  const porcentaje = tarjeta.progreso.total ? (tarjeta.progreso.listos / tarjeta.progreso.total) * 100 : 0;

  // Discreto: no es un botón ni cambia de color la tarjeta entera, solo un
  // texto chico bajo el avance, igual de silencioso para "con falla" que para
  // "omitido" (ninguno de los dos bloquea ni urge desde este tablero).
  const avisos: string[] = [];
  if (tarjeta.conFalla > 0) avisos.push(`${tarjeta.conFalla} con falla`);
  if (tarjeta.omitidos > 0) avisos.push(`${tarjeta.omitidos} ${tarjeta.omitidos === 1 ? "omitido" : "omitidos"}`);

  return (
    <article
      aria-disabled={!puedeAbrir || undefined}
      className={`relative block w-full rounded-xl border border-gray-200/80 bg-white p-3 text-left transition dark:border-zinc-700/60 dark:bg-zinc-800 ${
        puedeAbrir
          ? "cursor-pointer hover:border-[var(--brand-accent)]/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)] dark:hover:border-[var(--brand-accent)]/50"
          : "cursor-default opacity-70"
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          {puedeAbrir ? (
            <Link
              href={`/mantenciones/programadas/${tarjeta.id}`}
              aria-label={`Abrir mantención programada #${tarjeta.id}: ${tarjeta.titulo}`}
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
          {tarjeta.descripcion && (
            <p className="line-clamp-2 text-xs text-gray-500 dark:text-gray-400">{tarjeta.descripcion}</p>
          )}
        </div>
        <span className="shrink-0 text-[0.7rem] font-mono text-gray-400 dark:text-gray-500">#{tarjeta.id}</span>
      </div>

      <dl className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-500 dark:text-gray-400">
        <div className="flex min-w-0 items-center gap-1">
          <dt className="sr-only">Laboratorio</dt>
          <dd className="truncate">{tarjeta.laboratorio}</dd>
        </div>
        {tarjeta.periodo && (
          <div className="flex items-center gap-1">
            <dt className="sr-only">Período</dt>
            <dd>{tarjeta.periodo}</dd>
          </div>
        )}
        {tarjeta.categoria && (
          <div className="flex items-center gap-1">
            <dt className="sr-only">Categoría de mantención</dt>
            <dd>{tarjeta.categoria}</dd>
          </div>
        )}
      </dl>

      <p className="mt-2 flex items-center gap-1.5 text-xs text-gray-500 dark:text-gray-400">
        <Monitor className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        {alcance}
      </p>

      <div className="mt-2">
        <div
          role="progressbar"
          aria-valuenow={tarjeta.progreso.listos}
          aria-valuemin={0}
          aria-valuemax={tarjeta.progreso.total}
          aria-label={`Avance de la mantención #${tarjeta.id}: ${progresoTexto}`}
          className="h-1.5 w-full overflow-hidden rounded-full bg-gray-200 dark:bg-zinc-700"
        >
          <div
            className="h-full rounded-full bg-[var(--brand-primary)]"
            style={{ width: `${porcentaje}%` }}
          />
        </div>
        <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">{progresoTexto}</p>
      </div>

      <p className="mt-2 flex min-w-0 items-center gap-1.5 text-xs text-gray-500 dark:text-gray-400">
        <Users className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span className="truncate">
          {tarjeta.asignados.length ? tarjeta.asignados.map((a) => a.nombre).join(", ") : "Sin asignar"}
        </span>
      </p>

      {avisos.length > 0 && (
        <p className="mt-1 text-[0.7rem] text-amber-600 dark:text-amber-400">{avisos.join(" · ")}</p>
      )}

      {tarjeta.fechaCierre && (
        <p className="mt-1 flex items-center gap-1 text-[0.7rem] text-gray-400 dark:text-gray-500">
          <Calendar className="h-3 w-3 shrink-0" aria-hidden="true" />
          {formatearFecha(tarjeta.fechaCierre)}
        </p>
      )}
    </article>
  );
}
