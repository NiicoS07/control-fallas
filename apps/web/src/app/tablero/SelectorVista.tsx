"use client";

import SwitchSegmentado from "@/components/ui/SwitchSegmentado";
import { indiceSiguienteTab } from "@/lib/tablero/selector-vista-teclado";

export type Vista = "reportes" | "mantenciones";

const TABS: { valor: Vista; etiqueta: string }[] = [
  { valor: "reportes", etiqueta: "Reportes" },
  { valor: "mantenciones", etiqueta: "Mantenciones programadas" },
];

/** Selector de las dos vistas independientes del tablero. */
export default function SelectorVista({
  vista,
  onCambiar,
}: {
  vista: Vista;
  onCambiar: (vista: Vista) => void;
}) {
  return (
    <SwitchSegmentado
      etiqueta="Vista del tablero"
      opciones={TABS}
      valor={vista}
      onChange={onCambiar}
      siguientePorTeclado={indiceSiguienteTab}
      className="w-full sm:w-auto"
    />
  );
}
