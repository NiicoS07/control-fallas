import { cn } from "@/lib/utils";

type SkeletonProps = {
  className?: string;
  lines?: number;
};

export function Skeleton({ className, lines = 1 }: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        "animate-pulse motion-reduce:animate-none rounded-md bg-slate-200/80 dark:bg-zinc-700/70",
        className,
      )}
      data-skeleton-lines={lines}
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
