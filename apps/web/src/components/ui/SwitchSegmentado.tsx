"use client";

import { useEffect, useState } from "react";
import { readableTextOn } from "@control-fallas/shared";

export interface OpcionSwitch<T extends string> { valor: T; etiqueta: string; }

export default function SwitchSegmentado<T extends string>({
  opciones,
  valor,
  onChange,
  etiqueta,
  disabled = false,
}: {
  opciones: OpcionSwitch<T>[];
  valor: T;
  onChange: (valor: T) => void;
  etiqueta: string;
  disabled?: boolean;
}) {
  const index = Math.max(0, opciones.findIndex((opcion) => opcion.valor === valor));
  const [textoActivo, setTextoActivo] = useState("var(--theme-button-primary-text)");
  useEffect(() => {
    const primary = getComputedStyle(document.documentElement).getPropertyValue("--brand-primary").trim();
    if (/^#[\da-f]{6}$/i.test(primary)) setTextoActivo(readableTextOn(primary));
  }, []);
  return (
    <div role="radiogroup" aria-label={etiqueta} className="relative isolate grid w-full grid-cols-2 rounded-xl border border-zinc-300 bg-zinc-100 p-1 dark:border-zinc-700 dark:bg-zinc-900">
      <span aria-hidden="true" className="absolute inset-y-1 left-1 w-[calc(50%-4px)] rounded-lg border border-[var(--brand-primary)] shadow-sm transition-transform duration-200 motion-reduce:transition-none" style={{ backgroundColor: "var(--brand-primary)", transform: `translateX(${index * 100}%)` }} />
      {opciones.map((opcion) => (
        <button key={opcion.valor} type="button" role="radio" aria-checked={valor === opcion.valor} tabIndex={valor === opcion.valor ? 0 : -1} disabled={disabled} onClick={() => onChange(opcion.valor)} onKeyDown={(event) => {
          if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
          event.preventDefault();
          const next = (index + (event.key === "ArrowLeft" || event.key === "ArrowUp" ? opciones.length - 1 : 1)) % opciones.length;
          onChange(opciones[next].valor);
          event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>("[role=radio]")[next]?.focus();
        }} style={valor === opcion.valor ? { color: textoActivo } : undefined} className={`relative z-10 rounded-lg bg-transparent px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)] disabled:opacity-50 ${valor === opcion.valor ? "" : "text-zinc-600 dark:text-zinc-300"}`}>
          {opcion.etiqueta}
        </button>
      ))}
    </div>
  );
}
