"use client";

import { LoaderCircle } from "lucide-react";
import { Button, type ButtonProps } from "@/components/ui/button";

type BotonProps = ButtonProps & {
  cargando?: boolean;
  textoCargando?: string;
};

const VARIANTES: Record<NonNullable<ButtonProps["variant"]>, string> = {
  default: "bg-[var(--brand-primary)] text-[var(--theme-button-primary-text)] hover:bg-[var(--brand-primary)]/90 shadow-none",
  destructive: "bg-red-700 text-white hover:bg-red-800 shadow-none dark:bg-red-800 dark:hover:bg-red-700",
  outline: "border-slate-300 bg-white text-slate-800 hover:bg-slate-50 shadow-none dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800",
  secondary: "btn-secondary shadow-none",
  ghost: "text-slate-700 hover:bg-slate-100 shadow-none dark:text-zinc-200 dark:hover:bg-zinc-800",
  link: "text-[var(--brand-primary)] underline-offset-4 hover:underline shadow-none",
};

export function Boton({ cargando = false, textoCargando, children, disabled, variant = "default", ...props }: BotonProps) {
  const resolvedVariant = variant ?? "default";
  return (
    <Button aria-busy={cargando || undefined} disabled={disabled || cargando} variant={resolvedVariant} {...props} className={`${VARIANTES[resolvedVariant]} min-h-10 transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)] focus-visible:ring-offset-2 ${props.className ?? ""}`}>
      {cargando ? <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin motion-reduce:animate-none" /> : null}
      {cargando && textoCargando ? textoCargando : children}
    </Button>
  );
}
