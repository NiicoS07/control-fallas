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

/** Bloque único con la proporción aproximada del plano que está cargando. */
export default function PlanoSkeleton({
  columnas = 5,
  filas = 2,
  tamano = "grande",
  huecos: _huecos = [],
  className = "",
  geometria = "mini-plano",
}: PlanoSkeletonProps) {
  const cols = Math.max(1, columnas);
  const rows = Math.max(1, filas);
  const miniCell = calcularTamanoCeldaMiniPlano(tamano, cols);

  let cellBase = miniCell;
  let cellSmall = miniCell;
  let cellMedium = miniCell;
  let columnGapBase = 4;
  let columnGapSmall = 4;
  let columnGapMedium = 4;
  let rowGapBase = 4;
  let rowGapSmall = 4;
  let rowGapMedium = 4;
  let variant = "mini";

  if (geometria === "mapa-pisos" || geometria === "laboratorio") {
    variant = geometria;
    cellBase = 44.8;
    cellSmall = 56;
    cellMedium = 72;
    columnGapBase = geometria === "laboratorio" ? 6 : 8;
    columnGapSmall = 12;
    columnGapMedium = geometria === "laboratorio" ? 8 : 12;
    rowGapBase = geometria === "laboratorio" ? 6 : 8;
    rowGapSmall = 8;
    rowGapMedium = geometria === "laboratorio" ? 8 : 8;
  } else if (geometria === "editor-laboratorio") {
    variant = geometria;
    cellBase = 56;
    cellSmall = 64;
    cellMedium = 64;
    columnGapBase = columnGapSmall = columnGapMedium = 4;
    rowGapBase = rowGapSmall = rowGapMedium = 4;
  } else if (geometria === "editor-piso") {
    variant = geometria;
    cellBase = 56;
    cellSmall = 80;
    cellMedium = 80;
    columnGapBase = 8;
    columnGapSmall = columnGapMedium = 12;
    rowGapBase = rowGapSmall = rowGapMedium = 12;
  }

  const horizontalPadding = variant === "mini" ? 16 : ["mapa-pisos", "laboratorio"].includes(variant) ? 8 : 0;
  const verticalPadding = variant === "mini" ? 16 : ["mapa-pisos", "laboratorio"].includes(variant) ? 16 : 0;
  const dimensions = (cell: number, columnGap: number, rowGap: number) => {
    const width = cols * cell + (cols - 1) * columnGap + horizontalPadding;
    const height = rows * cell + (rows - 1) * rowGap + verticalPadding;
    return { width: `${width}px`, height: `${height}px`, ratio: `${width} / ${height}` };
  };
  const base = dimensions(cellBase, columnGapBase, rowGapBase);
  const small = dimensions(cellSmall, columnGapSmall, rowGapSmall);
  const medium = dimensions(cellMedium, columnGapMedium, rowGapMedium);
  const style = {
    "--plan-width": base.width,
    "--plan-height": base.height,
    "--plan-ratio": base.ratio,
    "--plan-width-sm": small.width,
    "--plan-height-sm": small.height,
    "--plan-ratio-sm": small.ratio,
    "--plan-width-md": medium.width,
    "--plan-height-md": medium.height,
    "--plan-ratio-md": medium.ratio,
  } as React.CSSProperties;

  return (
    <div aria-busy="true" aria-label="Cargando plano" className={`w-full ${className}`}>
      <div aria-hidden="true" className={`skeleton-shimmer plano-skeleton plano-skeleton--${variant} mx-auto rounded-lg`} style={{ ...style, width: base.width, height: base.height }} />
      <span className="sr-only">Cargando plano</span>
    </div>
  );
}
