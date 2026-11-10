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

  return (
    <div className="space-y-4">
      <SelectorVista vista={vista} onCambiar={cambiarVista} />
      {vista === "mantenciones" ? <TableroMantenciones /> : <TableroReportes />}
    </div>
  );
}
