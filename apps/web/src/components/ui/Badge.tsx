import { cn } from "@/lib/utils";
import { colorEstado, etiquetaEstado } from "@/lib/estados/presentacion";

type BadgeProps = {
  children?: React.ReactNode;
  estado?: string | null;
  tono?: "neutral" | "info" | "success" | "warning" | "danger" | "brand";
  className?: string;
};

const TONOS: Record<NonNullable<BadgeProps["tono"]>, string> = {
  neutral: "border-slate-200 bg-slate-100 text-slate-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200",
  info: "border-blue-200 bg-blue-50 text-blue-800 dark:border-blue-900 dark:bg-blue-950/50 dark:text-blue-200",
  success: "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200",
  warning: "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-200",
  danger: "border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950/50 dark:text-red-200",
  brand: "border-[var(--brand-primary)]/25 bg-[var(--brand-primary)]/10 text-[var(--brand-primary)]",
};

export function Badge({ children, estado, tono, className }: BadgeProps) {
  const presentation = estado ? colorEstado(estado) : TONOS[tono ?? "neutral"];
  const label = children ?? (estado ? etiquetaEstado(estado) : null);
  return (
    <span className={cn("inline-flex min-h-6 items-center rounded-full border px-2.5 py-0.5 text-xs font-medium leading-4", presentation, className)}>
      {label}
    </span>
  );
}

export const Chip = Badge;
