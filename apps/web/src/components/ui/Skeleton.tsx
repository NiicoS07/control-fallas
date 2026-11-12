import { cn } from "@/lib/utils";
import type { CSSProperties } from "react";

type SkeletonProps = {
  className?: string;
  lines?: number;
  style?: CSSProperties;
};

export function Skeleton({ className, lines = 1, style }: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        "animate-pulse motion-reduce:animate-none rounded-md bg-slate-200/80 dark:bg-zinc-700/70",
        className,
      )}
      data-skeleton-lines={lines}
      style={style}
    />
  );
}

export function SkeletonLine({ className }: { className?: string }) {
  return <Skeleton className={cn("h-4 w-full", className)} />;
}

export function SkeletonLines({ lines = 3 }: { lines?: number }) {
  return (
    <div className="space-y-3" aria-hidden="true">
      {Array.from({ length: lines }, (_, index) => (
        <SkeletonLine
          className={index === lines - 1 ? "w-2/3" : undefined}
          key={index}
        />
      ))}
    </div>
  );
}

export function SkeletonTable({ rows = 5, columns = 4 }: { rows?: number; columns?: number }) {
  return (
    <div aria-label="Cargando tabla" aria-busy="true" className="overflow-hidden rounded-xl border border-slate-200 dark:border-zinc-700">
      <div className="flex gap-4 border-b border-slate-200 bg-slate-50 px-4 py-3 dark:border-zinc-700 dark:bg-zinc-800">
        {Array.from({ length: columns }, (_, index) => (
          <Skeleton key={index} className="h-4 flex-1" />
        ))}
      </div>
      {Array.from({ length: rows }, (_, row) => (
        <div className="flex min-h-12 gap-4 border-b border-slate-100 px-4 py-3 last:border-0 dark:border-zinc-800" key={row}>
          {Array.from({ length: columns }, (_, column) => (
            <Skeleton className="my-auto h-3.5 flex-1" key={column} />
          ))}
        </div>
      ))}
      <span className="sr-only">Cargando datos</span>
    </div>
  );
}

export function SkeletonCard({ className }: { className?: string }) {
  return (
    <div aria-label="Cargando contenido" aria-busy="true" className={cn("space-y-4 rounded-xl border border-slate-200 bg-white p-5 dark:border-zinc-700 dark:bg-zinc-900", className)}>
      <Skeleton className="h-5 w-1/3" />
      <SkeletonLines lines={3} />
    </div>
  );
}

export function SkeletonForm({ fields = 3, className }: { fields?: number; className?: string }) {
  return (
    <div className={cn("space-y-5 rounded-xl border border-slate-200 bg-white p-5 dark:border-zinc-700 dark:bg-zinc-900", className)} aria-label="Cargando formulario" aria-busy="true">
      {Array.from({ length: fields }, (_, index) => (
        <div className="space-y-2" key={index}>
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-11 w-full rounded-lg" />
        </div>
      ))}
      <Skeleton className="h-10 w-32 rounded-lg" />
    </div>
  );
}

export function SkeletonChart({ className }: { className?: string }) {
  return (
    <div className={cn("space-y-5 rounded-xl border border-slate-200 bg-white p-5 dark:border-zinc-700 dark:bg-zinc-900", className)} aria-label="Cargando gráfica" aria-busy="true">
      <Skeleton className="h-5 w-2/5" />
      <div className="flex h-52 items-end gap-3 border-b border-l border-slate-200 px-3 pb-2 dark:border-zinc-700">
        {[42, 66, 52, 82, 58, 74, 48, 90].map((height, index) => (
          <Skeleton className="flex-1 rounded-t" style={{ height: `${height}%` }} key={index} />
        ))}
      </div>
    </div>
  );
}
