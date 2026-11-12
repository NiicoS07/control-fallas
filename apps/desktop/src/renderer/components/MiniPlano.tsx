import React, { useMemo } from "react";
import { Monitor, Projector, User } from "lucide-react";
import { parsearLayoutMiniPlano, calcularTamanoCeldaMiniPlano } from "../lib/miniplano";

export default function MiniPlano({ layoutJson, equiposResaltados = [], tono = "info", tamano = "medio" }: { layoutJson?: unknown; equiposResaltados?: number[]; tono?: "info" | "falla"; tamano?: "mini" | "medio" | "grande" }) {
  const grid = useMemo(() => parsearLayoutMiniPlano(layoutJson), [layoutJson]);
  const columns = Math.max(0, ...grid.map(row => row.length));
  const size = calcularTamanoCeldaMiniPlano(tamano, columns);
  if (!columns) return <p className="text-sm text-gray-500">No hay un plano configurado para este laboratorio.</p>;
  return <div className="max-w-full overflow-x-auto"><div className="grid w-fit gap-1" style={{ gridTemplateColumns: `repeat(${columns}, ${size}px)` }}>{grid.flatMap((row, y) => row.map((slot, x) => {
    const marked = Boolean(slot.equipoId && equiposResaltados.includes(slot.equipoId));
    const label = slot.equipo ? `${slot.equipo.nombre || slot.equipo.tipo?.nombre || "Equipo"} ${slot.equipo.codigoQR || ""}`.trim() : slot.label || slot.type;
    const special = slot.type === "PASILLO" ? "border-transparent bg-gray-100/60" : "border-gray-200 bg-white text-gray-400";
    const markedStyle = tono === "falla" ? "border-red-300 bg-red-50 text-red-700" : "border-blue-300 bg-blue-50 text-blue-700";
    return <div key={`${y}-${x}`} title={`${label} · Fila ${y + 1}, posición ${x + 1}`} aria-label={`${label}, fila ${y + 1}, posición ${x + 1}`} className={`flex items-center justify-center rounded-md border ${marked ? markedStyle : special}`} style={{ width: size, height: size }}>
      {slot.equipoId ? <Monitor size={Math.min(18, size * .52)} /> : slot.type === "PROYECTOR" ? <Projector size={Math.min(18, size * .52)} /> : slot.type === "DOCENTE" ? <User size={Math.min(18, size * .52)} /> : null}
    </div>;
  }))}</div></div>;
}
