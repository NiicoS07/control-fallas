import type { ReactNode } from "react";

type EstadoVacioProps = {
  titulo: string;
  descripcion?: string;
  icono?: ReactNode;
  accion?: ReactNode;
  className?: string;
};

export function EstadoVacio({ titulo, descripcion, icono, accion, className = "" }: EstadoVacioProps) {
  return (
    <section className={`flex flex-col items-center rounded-xl border border-dashed border-slate-300 px-6 py-10 text-center dark:border-zinc-700 ${className}`}>
      {icono ? <div aria-hidden="true" className="mb-3 text-slate-500 dark:text-zinc-400">{icono}</div> : null}
      <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">{titulo}</h2>
      {descripcion ? <p className="mt-1 max-w-lg text-sm text-slate-600 dark:text-zinc-400">{descripcion}</p> : null}
      {accion ? <div className="mt-4">{accion}</div> : null}
    </section>
  );
}
