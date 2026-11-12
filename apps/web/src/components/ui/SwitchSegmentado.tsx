"use client";

import { useEffect, useState } from "react";
import { readableTextOn } from "@control-fallas/shared";
import {
  COLOR_PRIMARIO_SWITCH_FALLBACK,
  resolverColoresSwitchDeshabilitado,
} from "@/lib/switch-segmentado";

export interface OpcionSwitch<T extends string> {
  valor: T;
  etiqueta: string;
  contador?: number;
}

type TamanoSwitch = "completo" | "compacto";

export default function SwitchSegmentado<T extends string>({
  opciones,
  valor,
  onChange,
  etiqueta,
  disabled = false,
  className = "",
  tamano = "completo",
  siguientePorTeclado,
}: {
  opciones: OpcionSwitch<T>[];
  valor: T;
  onChange: (valor: T) => void;
  etiqueta: string;
  disabled?: boolean;
  className?: string;
  tamano?: TamanoSwitch;
  siguientePorTeclado?: (indice: number, tecla: string, total: number) => number | null;
}) {
  const indexActivo = Math.max(0, opciones.findIndex((opcion) => opcion.valor === valor));
  const [textoActivo, setTextoActivo] = useState("var(--theme-button-primary-text)");
  const [estiloDeshabilitado, setEstiloDeshabilitado] = useState<{ fondo: string; texto: string } | null>(null);
  const compacto = tamano === "compacto";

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

  const moverSeleccion = (indice: number, currentTarget: HTMLButtonElement) => {
    onChange(opciones[indice].valor);
    const botones = currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>("[role=radio]");
    botones?.[indice]?.focus();
  };

  return (
    <div
      role="radiogroup"
      aria-label={etiqueta}
      aria-disabled={disabled}
      className={`relative isolate inline-grid rounded-xl border border-zinc-300 bg-zinc-100 p-1 dark:border-zinc-700 dark:bg-zinc-900 ${
        compacto ? "h-9 w-auto" : "w-full"
      } ${className}`}
      style={{ gridTemplateColumns: `repeat(${opciones.length}, minmax(0, 1fr))` }}
    >
      <span
        aria-hidden="true"
        className={`absolute inset-y-1 left-1 rounded-lg border shadow-sm ${
          disabled
            ? "border-zinc-300 bg-[color-mix(in_srgb,#1D3A6B_50%,#f4f4f5)] dark:border-zinc-600 dark:bg-[color-mix(in_srgb,#1D3A6B_50%,#18181b)]"
            : "border-[var(--brand-primary)] transition-[transform,background-color] duration-200 motion-reduce:transition-none"
        }`}
        style={{
          width: `calc((100% - 8px) / ${opciones.length})`,
          ...(disabled
            ? estiloDeshabilitado
              ? { backgroundColor: estiloDeshabilitado.fondo }
              : {}
            : { backgroundColor: "var(--brand-primary)" }),
          transform: `translateX(${indexActivo * 100}%)`,
        }}
      />
      {opciones.map((opcion, indice) => {
        const activo = opcion.valor === valor;

        return (
          <button
            key={opcion.valor}
            type="button"
            role="radio"
            aria-checked={activo}
            aria-disabled={disabled}
            tabIndex={activo ? 0 : -1}
            disabled={disabled}
            onClick={() => onChange(opcion.valor)}
            onKeyDown={(event) => {
              const { key } = event;
              if (siguientePorTeclado) {
                const siguiente = siguientePorTeclado(indice, key, opciones.length);
                if (siguiente === null) return;
                event.preventDefault();
                moverSeleccion(siguiente, event.currentTarget);
                return;
              }

              const esFlecha = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(key);
              if (!esFlecha && key !== "Home" && key !== "End") return;

              event.preventDefault();
              if (key === "Home" || key === "End") {
                moverSeleccion(key === "Home" ? 0 : opciones.length - 1, event.currentTarget);
                return;
              }

              const retrocede = key === "ArrowLeft" || key === "ArrowUp";
              const siguiente = (indexActivo + (retrocede ? opciones.length - 1 : 1)) % opciones.length;
              moverSeleccion(siguiente, event.currentTarget);
            }}
            style={
              activo
                ? {
                    color: disabled
                      ? estiloDeshabilitado?.texto ?? "#18181b"
                      : textoActivo,
                  }
                : undefined
            }
            className={`relative z-10 inline-flex min-w-0 items-center justify-center gap-1.5 rounded-lg bg-transparent font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)] disabled:cursor-not-allowed ${
              compacto ? "px-2 py-1 text-xs" : "px-3 py-2 text-sm"
            } ${
              activo
                ? disabled
                  ? "text-zinc-900 dark:text-white"
                  : ""
                : disabled
                  ? "text-zinc-400 dark:text-zinc-500"
                  : "text-zinc-600 dark:text-zinc-300"
            }`}
          >
            <span className="truncate">{opcion.etiqueta}</span>
            {opcion.contador !== undefined && (
              <span className="rounded-full bg-black/10 px-1.5 text-[0.7rem] dark:bg-white/10">
                {opcion.contador}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
