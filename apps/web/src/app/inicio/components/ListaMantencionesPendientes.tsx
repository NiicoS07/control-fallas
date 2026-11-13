import Link from "next/link";
import type { MantencionMiDia } from "@/lib/inicio/mi-dia";

export default function ListaMantencionesPendientes({
  mantenciones,
  cargando,
}: {
  mantenciones: MantencionMiDia[];
  cargando: boolean;
}) {
  return (
    <section className="rounded-xl border border-gray-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
      <h2 className="mb-3 font-semibold">Mantenciones</h2>
      {cargando ? (
        <div
          className="skeleton-shimmer h-16 rounded-lg"
          aria-label="Cargando mantenciones"
        />
      ) : mantenciones.length ? (
        <ul className="divide-y divide-gray-100 dark:divide-zinc-800">
          {mantenciones.slice(0, 8).map((mantencion) => {
            const porcentaje = mantencion.progreso.total
              ? Math.round(
                  (mantencion.progreso.resueltos / mantencion.progreso.total) *
                    100,
                )
              : 0;
            return (
              <li key={mantencion.id} className="py-3">
                <div className="flex justify-between gap-2">
                  <span className="truncate text-sm font-medium">
                    {mantencion.titulo}
                  </span>
                  <Link
                    className="text-xs text-[var(--brand-primary)]"
                    href={`/mantenciones/programadas/${mantencion.id}`}
                  >
                    Abrir
                  </Link>
                </div>
                <p className="mt-1 text-xs text-gray-500">
                  {mantencion.laboratorio} ·{" "}
                  {mantencion.periodo || "Sin período"}
                </p>
                <div className="mt-2 h-1.5 overflow-hidden rounded bg-gray-200 dark:bg-zinc-700">
                  <div
                    className="h-full bg-[var(--brand-primary)]"
                    style={{ width: `${porcentaje}%` }}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-sm text-gray-500">Sin más pendientes</p>
      )}
    </section>
  );
}
