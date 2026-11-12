"use client";

import { useEffect, useState } from "react";
import { readableTextOn } from "@control-fallas/shared";
import {
  COLOR_PRIMARIO_SWITCH_FALLBACK,
  resolverColoresSwitchDeshabilitado,
} from "@/lib/switch-segmentado";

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
  const [estiloDeshabilitado, setEstiloDeshabilitado] = useState<{ fondo: string; texto: string } | null>(null);
  useEffect(() => {
    const root = document.documentElement;
    const actualizar = () => {
      // Branding lives on <body>; the theme class and color-scheme live on <html>.
      const primary = getComputedStyle(document.body).getPropertyValue("--brand-primary").trim();
      const primaryValido = /^#[\da-f]{6}$/i.test(primary) ? primary : COLOR_PRIMARIO_SWITCH_FALLBACK;
      const oscuro = root.classList.contains("dark");
      setTextoActivo(readableTextOn(primaryValido));
      setEstiloDeshabilitado(resolverColoresSwitchDeshabilitado(primary, oscuro));
    };
    actualizar();
    const observer = new MutationObserver(actualizar);
    observer.observe(root, { attributes: true, attributeFilter: ["class", "style"] });
    observer.observe(document.body, { attributes: true, attributeFilter: ["class", "style"] });
    return () => observer.disconnect();
  }, []);
  return (
    <div role="radiogroup" aria-label={etiqueta} aria-disabled={disabled} className="relative isolate grid w-full grid-cols-2 rounded-xl border border-zinc-300 bg-zinc-100 p-1 dark:border-zinc-700 dark:bg-zinc-900">
      <span aria-hidden="true" className={`absolute inset-y-1 left-1 w-[calc(50%-4px)] rounded-lg border shadow-sm ${disabled ? "border-zinc-300 bg-[color-mix(in_srgb,#1D3A6B_50%,#f4f4f5)] dark:border-zinc-600 dark:bg-[color-mix(in_srgb,#1D3A6B_50%,#18181b)]" : "border-[var(--brand-primary)] transition-[transform,background-color] duration-200 motion-reduce:transition-none"}`} style={{ ...(disabled ? (estiloDeshabilitado ? { backgroundColor: estiloDeshabilitado.fondo } : {}) : { backgroundColor: "var(--brand-primary)" }), transform: `translateX(${index * 100}%)` }} />
      {opciones.map((opcion) => (
        <button key={opcion.valor} type="button" role="radio" aria-checked={valor === opcion.valor} tabIndex={valor === opcion.valor ? 0 : -1} disabled={disabled} onClick={() => onChange(opcion.valor)} onKeyDown={(event) => {
          if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
          event.preventDefault();
          const next = (index + (event.key === "ArrowLeft" || event.key === "ArrowUp" ? opciones.length - 1 : 1)) % opciones.length;
          onChange(opciones[next].valor);
          event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>("[role=radio]")[next]?.focus();
        }} aria-disabled={disabled} style={valor === opcion.valor ? (disabled ? (estiloDeshabilitado ? { color: estiloDeshabilitado.texto } : undefined) : { color: textoActivo }) : undefined} className={`relative z-10 rounded-lg bg-transparent px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)] disabled:cursor-not-allowed ${valor === opcion.valor ? disabled ? "text-zinc-900 dark:text-white" : "" : disabled ? "text-zinc-400 dark:text-zinc-500" : "text-zinc-600 dark:text-zinc-300"}`}>
          {opcion.etiqueta}
        </button>
      ))}
    </div>
  );
}
