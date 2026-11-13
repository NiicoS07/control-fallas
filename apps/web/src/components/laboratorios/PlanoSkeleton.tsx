import React from "react";
import { calcularTamanoCeldaMiniPlano } from "@/lib/miniplano";

type PlanoSkeletonProps = {
  columnas?: number;
  filas?: number;
  tamano?: "mini" | "medio" | "grande";
  huecos?: number[];
  className?: string;
  geometria?: "mini-plano" | "mapa-pisos" | "laboratorio" | "editor-laboratorio" | "editor-piso";
};

/** Placeholder con la misma geometría que los planos y mapas de laboratorios. */
export default function PlanoSkeleton({
  columnas = 5,
  filas = 2,
  tamano = "grande",
  huecos = [],
  className = "",
  geometria = "mini-plano",
}: PlanoSkeletonProps) {
  const safeColumns = Math.max(1, columnas);
  const safeRows = Math.max(1, filas);
  const size = calcularTamanoCeldaMiniPlano(tamano, safeColumns);
  const isFloorMap = geometria === "mapa-pisos";
  const isLabLayout = geometria === "laboratorio";
  const isLabEditor = geometria === "editor-laboratorio";
  const isFloorEditor = geometria === "editor-piso";

  if (isFloorMap || isLabLayout || isLabEditor || isFloorEditor) {
    const rowGap = isLabEditor ? "gap-1" : isFloorEditor ? "gap-3" : isLabLayout ? "gap-1.5 md:gap-2" : "gap-2";
    const cellGap = isLabEditor ? "gap-1 justify-center" : isFloorEditor ? "gap-2 sm:gap-3" : isLabLayout ? "gap-1.5 md:gap-2" : "justify-center gap-2 sm:gap-3";
    const cellSize = isLabEditor ? "h-14 w-14 sm:h-16 sm:w-16" : isFloorEditor ? "h-14 w-14 sm:h-20 sm:w-20 rounded-xl border-2" : "h-11 w-11 sm:h-14 sm:w-14 md:h-[4.5rem] md:w-[4.5rem]";
    return (
      <div aria-busy="true" aria-label="Cargando plano" className={`flex flex-col ${isFloorEditor ? "mx-auto min-w-max items-center" : isLabEditor ? "min-w-full" : "min-w-max px-1 py-2"} ${rowGap} ${className}`}>
        {Array.from({ length: safeRows }, (_, row) => (
          <div key={row} className={`flex ${cellGap}`}>
            {Array.from({ length: safeColumns }, (_, column) => {
              const index = row * safeColumns + column;
              const hole = huecos.includes(index);
              return <div key={column} aria-hidden="true" className={`${cellSize} ${hole ? "rounded-md border border-gray-200 bg-gray-50 shadow-inner opacity-70 dark:border-zinc-700 dark:bg-zinc-800/60" : "rounded-lg border border-zinc-300 bg-gradient-to-r from-zinc-100 via-zinc-200/70 to-zinc-100 motion-safe:animate-pulse motion-reduce:animate-none dark:border-zinc-700 dark:from-zinc-800 dark:via-zinc-700/70 dark:to-zinc-800"} ${isFloorEditor ? "rounded-xl border-2" : ""}`} />;
            })}
          </div>
        ))}
        <span className="sr-only">Cargando plano</span>
      </div>
    );
  }

  const count = safeColumns * safeRows;
  const width = size * safeColumns + (safeColumns - 1) * 4 + 16;
  return (
    <div aria-busy="true" aria-label="Cargando plano" className={`mx-auto max-w-full ${className}`}>
      <div
        aria-hidden="true"
        className="mx-auto grid max-w-full gap-1 rounded-xl border border-zinc-200 bg-zinc-50 p-2 dark:border-zinc-800 dark:bg-zinc-900"
        style={{ width: `min(100%, ${width}px)`, gridTemplateColumns: `repeat(${safeColumns}, minmax(0, 1fr))` }}
      >
        {Array.from({ length: count }, (_, index) => {
          const hole = huecos.includes(index);
          return <div key={index} className={`aspect-square min-w-0 rounded-lg border ${hole ? "border-zinc-200 bg-white dark:border-zinc-700 dark:bg-zinc-950" : "border-zinc-300 bg-gradient-to-r from-zinc-100 via-zinc-200/70 to-zinc-100 motion-safe:animate-pulse motion-reduce:animate-none dark:border-zinc-700 dark:from-zinc-800 dark:via-zinc-700/70 dark:to-zinc-800"}`} />;
        })}
      </div>
      <span className="sr-only">Cargando plano</span>
    </div>
  );
}
