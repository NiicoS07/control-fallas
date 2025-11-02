"use client";

import type { CSSProperties } from "react";

function Seat() {
  return (
    <div className="relative w-full" style={{ paddingBottom: "100%" }}>
      {/* Parte superior del asiento */}
      <div className="absolute inset-[9%] rounded-[18%] border border-gray-700/80 bg-white/85 dark:border-slate-600/70 dark:bg-zinc-900/70" />
      {/* Base del asiento */}
      <div className="absolute bottom-[7%] left-1/2 h-[20%] w-[70%] -translate-x-1/2 rounded-[45%] border border-gray-700/80 bg-white/85 dark:border-slate-600/70 dark:bg-zinc-900/70" />
    </div>
  );
}

const wrapperStyle: CSSProperties = {
  inset: "6% 6% 4% 6%",
};

const seatingZoneStyle: CSSProperties = {
  left: "10%",
  right: "10%",
  top: "28%",
  bottom: "14%",
  display: "flex",
  justifyContent: "center",
  alignItems: "center",
  gap: "10%",
};

const gridStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(2, 1fr)",
  gridTemplateRows: "repeat(4, 1fr)",
  gap: "16% 14%",
  flex: "1",
  maxWidth: "35%",
};

const teacherDeskStyle: CSSProperties = {
  top: "10%",
  left: "11%",
  width: "15%",
  height: "13%",
  position: "absolute" as const,
};

export function AulaBlueprintOverlay() {
  return (
    <div className="pointer-events-none absolute inset-0">
      {/* Marco general */}
      <div
        className="absolute rounded-[28px] border border-gray-700/70 bg-gray-200/50 dark:border-slate-700/60 dark:bg-zinc-900/35"
        style={wrapperStyle}
      />

      {/* Mesa del docente */}
      <div
        className="rounded-[14px] border border-gray-800/80 bg-gray-100/90 dark:border-slate-600/70 dark:bg-zinc-900/70 shadow-sm"
        style={teacherDeskStyle}
      />

      {/* Zona de asientos */}
      <div className="absolute" style={seatingZoneStyle}>
        {/* Bloque izquierdo */}
        <div style={gridStyle}>
          {Array.from({ length: 8 }).map((_, idx) => (
            <Seat key={`left-${idx}`} />
          ))}
        </div>

        {/* Espacio central (proyector) */}
        <div style={{ flexBasis: "10%" }} />

        {/* Bloque derecho */}
        <div style={gridStyle}>
          {Array.from({ length: 8 }).map((_, idx) => (
            <Seat key={`right-${idx}`} />
          ))}
        </div>
      </div>
    </div>
  );
}
