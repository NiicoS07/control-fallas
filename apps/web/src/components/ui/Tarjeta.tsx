import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/utils";

type TarjetaProps = HTMLAttributes<HTMLDivElement> & { titulo?: string; descripcion?: string; acciones?: ReactNode; contenidoClassName?: string };

export function Tarjeta({ titulo, descripcion, acciones, children, className, contenidoClassName, ...props }: TarjetaProps) {
  return (
    <section className={cn("overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-zinc-700 dark:bg-zinc-900", className)} {...props}>
      {(titulo || descripcion || acciones) ? (
        <header className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-zinc-700">
          <div>
            {titulo ? <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">{titulo}</h2> : null}
            {descripcion ? <p className="mt-1 text-sm text-slate-600 dark:text-zinc-400">{descripcion}</p> : null}
          </div>
          {acciones}
        </header>
      ) : null}
      <div className={cn("p-5", contenidoClassName)}>{children}</div>
    </section>
  );
}

export const Seccion = Tarjeta;
