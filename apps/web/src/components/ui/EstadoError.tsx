import { AlertCircle } from "lucide-react";
import type { ReactNode } from "react";

type EstadoErrorProps = {
  mensaje: string;
  onReintentar?: () => void;
  accion?: ReactNode;
  className?: string;
};

export function EstadoError({ mensaje, onReintentar, accion, className = "" }: EstadoErrorProps) {
  return (
    <section aria-live="polite" className={`flex flex-wrap items-center gap-3 rounded-xl border border-red-200 bg-red-50/70 p-4 text-sm text-red-900 dark:border-red-900/70 dark:bg-red-950/30 dark:text-red-100 ${className}`}>
      <AlertCircle aria-hidden="true" className="h-5 w-5 shrink-0" />
      <p className="min-w-0 flex-1">{mensaje}</p>
      {accion}
      {onReintentar ? (
        <button className="min-h-10 rounded-lg border border-red-300 px-3 font-medium transition-colors hover:bg-red-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600 dark:border-red-800 dark:hover:bg-red-950" onClick={onReintentar} type="button">
          Reintentar
        </button>
      ) : null}
    </section>
  );
}
