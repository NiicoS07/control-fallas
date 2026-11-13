import React from "react";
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
        "skeleton-shimmer rounded-md",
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

export function SkeletonList({ rows = 5, className }: { rows?: number; className?: string }) {
  return <div aria-label="Cargando…" aria-busy="true" className={cn("space-y-3", className)}>
    {Array.from({ length: rows }, (_, i) => <div key={i} aria-hidden="true" className="flex min-h-[4.5rem] items-center gap-4 overflow-hidden py-3">
      <Skeleton className="h-10 w-10 shrink-0 rounded-full" />
      <div className="min-w-0 flex-1 space-y-2"><Skeleton className="h-4 w-2/5" /><Skeleton className="h-3 w-4/5" /></div>
      <Skeleton className="hidden h-4 w-24 shrink-0 sm:block" />
    </div>)}
  </div>;
}

export function SkeletonBoard({ columns = 4, cards = 3 }: { columns?: number; cards?: number }) {
  return <div aria-label="Cargando tablero…" aria-busy="true" className="flex gap-3 overflow-hidden pb-2">
    {Array.from({ length: columns }, (_, i) => <div key={i} className="min-w-[15rem] flex-1 space-y-3 overflow-hidden">
      <div className="flex h-8 items-center justify-between"><Skeleton className="h-5 w-2/3"/><Skeleton className="h-5 w-8"/></div>
      {Array.from({ length: cards }, (_, j) => <div key={j} className="space-y-3 overflow-hidden py-3"><Skeleton className="h-4 w-4/5"/><Skeleton className="h-3 w-full"/><Skeleton className="h-3 w-2/3"/><div className="flex gap-2"><Skeleton className="h-5 w-14"/><Skeleton className="h-5 w-16"/></div></div>)}
    </div>)}
  </div>;
}

export function SkeletonTable({ rows = 5, columns = 4 }: { rows?: number; columns?: number }) {
  return (
    <div aria-label="Cargando…" aria-busy="true" className="overflow-hidden">
      <div className="flex h-11 gap-4 px-4 py-3">
        {Array.from({ length: columns }, (_, index) => (
          <Skeleton key={index} className="h-4 flex-1" />
        ))}
      </div>
      {Array.from({ length: rows }, (_, row) => (
        <div className="flex h-12 gap-4 overflow-hidden px-4 py-3" key={row}>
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
    <div aria-label="Cargando…" aria-busy="true" className={cn("min-w-0 space-y-4 overflow-hidden py-3", className)}>
      <Skeleton className="h-5 w-1/3" />
      <SkeletonLines lines={3} />
    </div>
  );
}

export function SkeletonForm({ fields = 3, className }: { fields?: number; className?: string }) {
  return (
    <div className={cn("min-w-0 space-y-5 overflow-hidden py-2", className)} aria-label="Cargando…" aria-busy="true">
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
    <div className={cn("min-w-0 space-y-5 overflow-hidden py-2", className)} aria-label="Cargando…" aria-busy="true">
      <Skeleton className="h-5 w-2/5" />
      <div className="flex h-52 items-end gap-3 border-b border-l border-slate-200 px-3 pb-2 dark:border-zinc-700">
        {[42, 66, 52, 82, 58, 74, 48, 90].map((height, index) => (
          <Skeleton className="flex-1 rounded-t" style={{ height: `${height}%` }} key={index} />
        ))}
      </div>
    </div>
  );
}
