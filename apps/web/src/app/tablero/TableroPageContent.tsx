"use client";

import { useCallback } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import SelectorVista, { type Vista } from "./SelectorVista";
import TableroReportes from "./TableroReportes";
import TableroMantenciones from "./TableroMantenciones";

/**
 * El tablero (RF041), con dos vistas (opción B): "Reportes" (el tablero de
 * siempre) y "Mantenciones programadas" (su propio tablero, agrupado por
 * avance). Cada vista trae sus propios filtros en la URL; cambiar de pestaña
 * navega a la vista elegida con sus filtros en blanco, porque los filtros de
 * una vista no significan nada en la otra.
 */
export default function TableroPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const vista: Vista = searchParams.get("vista") === "mantenciones" ? "mantenciones" : "reportes";

  const cambiarVista = useCallback(
    (siguiente: Vista) => {
      router.push(siguiente === "mantenciones" ? "/tablero?vista=mantenciones" : "/tablero", {
        scroll: false,
      });
    },
    [router],
  );

  // El contenido general mide a lo más max-w-screen-xl; las cinco columnas del
  // tablero aprovechan mejor una pantalla ancha, así que acá se sale de ese
  // contenedor (centrado) y las columnas crecen en vez de cortarse.
  return (
    <div className="space-y-4 xl:relative xl:left-1/2 xl:w-[min(96vw,1760px)] xl:-translate-x-1/2">
      <SelectorVista vista={vista} onCambiar={cambiarVista} />
      {vista === "mantenciones" ? <TableroMantenciones /> : <TableroReportes />}
    </div>
  );
}
