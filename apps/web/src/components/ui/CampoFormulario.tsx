import { cloneElement, isValidElement, useId, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

type CampoFormularioProps = {
  etiqueta: ReactNode;
  ayuda?: ReactNode;
  error?: ReactNode;
  id?: string;
  className?: string;
  children: ReactNode;
};

export function CampoFormulario({ etiqueta, ayuda, error, id, className, children }: CampoFormularioProps) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  const describedBy = error ? `${fieldId}-error` : ayuda ? `${fieldId}-ayuda` : undefined;
  const control = isValidElement(children)
    ? cloneElement(children, {
        id: fieldId,
        "aria-describedby": describedBy,
        "aria-invalid": error ? true : undefined,
      } as Record<string, unknown>)
    : children;
  return (
    <div className={cn("space-y-1.5", className)}>
      <label className="block text-sm font-medium text-slate-800 dark:text-zinc-200" htmlFor={fieldId}>{etiqueta}</label>
      {control}
      {ayuda && !error ? <p className="text-xs text-slate-600 dark:text-zinc-400" id={`${fieldId}-ayuda`}>{ayuda}</p> : null}
      {error ? <p className="text-xs text-red-700 dark:text-red-300" id={`${fieldId}-error`} role="alert">{error}</p> : null}
    </div>
  );
}

export function campoFormularioProps<T extends InputHTMLAttributes<HTMLInputElement> | TextareaHTMLAttributes<HTMLTextAreaElement>>(
  props: T,
  error?: boolean,
): T & { className: string; "aria-invalid": boolean | undefined } {
  return {
    ...props,
    className: cn("min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition-colors placeholder:text-slate-400 focus:border-[var(--brand-primary)] focus:ring-2 focus:ring-[var(--brand-primary)]/20 dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100", error && "border-red-500 focus:border-red-600 focus:ring-red-500/20", props.className),
    "aria-invalid": error || props["aria-invalid"],
  } as T & { className: string; "aria-invalid": boolean | undefined };
}
