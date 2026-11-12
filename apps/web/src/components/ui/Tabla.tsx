import type { HTMLAttributes, TableHTMLAttributes, ThHTMLAttributes, TdHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

export function Tabla({ className, ...props }: TableHTMLAttributes<HTMLTableElement>) {
  return <div className="max-h-[70vh] overflow-auto rounded-xl border border-slate-200 dark:border-zinc-700"><table className={cn("w-full border-collapse text-left text-sm", className)} {...props} /></div>;
}

export function TablaCabecera({ className, ...props }: HTMLAttributes<HTMLTableSectionElement>) {
  return <thead className={cn("sticky top-0 z-10 bg-slate-50 text-xs font-semibold text-slate-600 dark:bg-zinc-800 dark:text-zinc-300", className)} {...props} />;
}

export function TablaFila({ className, ...props }: HTMLAttributes<HTMLTableRowElement>) {
  return <tr className={cn("border-b border-slate-100 transition-colors duration-150 hover:bg-slate-50/80 last:border-0 dark:border-zinc-800 dark:hover:bg-zinc-800/70", className)} {...props} />;
}

export function TablaEncabezado({ className, ...props }: ThHTMLAttributes<HTMLTableCellElement>) {
  return <th className={cn("whitespace-nowrap px-4 py-3", className)} {...props} />;
}

export function TablaCelda({ className, ...props }: TdHTMLAttributes<HTMLTableCellElement>) {
  return <td className={cn("px-4 py-3 align-middle", className)} {...props} />;
}
