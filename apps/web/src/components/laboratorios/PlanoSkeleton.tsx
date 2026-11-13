import { Projector } from "lucide-react";
import React from "react";

type PlanoSkeletonProps = {
  columnas?: number;
  filas?: number;
  tamano?: "mini" | "medio" | "grande";
  huecos?: number[];
  className?: string;
};

/** Previsualización neutra de la geometría de un plano mientras llegan sus datos. */
export default function PlanoSkeleton({
  columnas = 6,
  filas = 4,
  tamano = "medio",
  huecos = [],
  className = "",
}: PlanoSkeletonProps) {
  const count = Math.max(1, columnas) * Math.max(1, filas);
  const cellSize = tamano === "grande" ? "minmax(3.5rem, 4.5rem)" : tamano === "mini" ? "minmax(2.2rem, 2.8rem)" : "minmax(2.8rem, 3.5rem)";
  const cells = Array.from({ length: count });

  return (
    <div aria-busy="true" aria-label="Cargando plano" className={`w-full overflow-x-auto ${className}`}>
      <div className="grid w-max gap-2 p-1 sm:gap-3" style={{ gridTemplateColumns: `repeat(${Math.max(1, columnas)}, ${cellSize})` }}>
        {cells.map((_, index) => {
          const hole = huecos.includes(index);
          const projector = index === Math.min(count - 1, Math.floor(columnas / 2));
          return (
            <div key={index} aria-hidden="true" className={`relative aspect-square rounded-lg border p-1 ${hole ? "border-dashed border-zinc-200/70 bg-transparent dark:border-zinc-700/70" : "border-zinc-200 bg-white dark:border-zinc-700 dark:bg-zinc-950"}`}>
              {!hole && <div className="h-full w-full rounded-[5px] bg-zinc-100/80 dark:bg-zinc-800/70 motion-safe:animate-pulse motion-reduce:animate-none" />}
              {projector && !hole && <Projector aria-hidden="true" className="absolute left-1 top-1 h-3 w-3 text-violet-300 dark:text-violet-400/60" />}
            </div>
          );
        })}
      </div>
      <span className="sr-only">Cargando plano</span>
    </div>
  );
}
