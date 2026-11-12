import { SkeletonTable } from "@/components/ui/Skeleton";

export default function HistorialEquiposLoading() {
  return (
    <main
      aria-busy="true"
      aria-label="Cargando historial"
      className="mx-auto max-w-7xl space-y-5 p-4 sm:p-6"
    >
      <div className="space-y-2">
        <div className="h-7 w-64 animate-pulse motion-reduce:animate-none rounded bg-slate-200 dark:bg-zinc-700" />
        <div className="h-4 w-80 max-w-full animate-pulse motion-reduce:animate-none rounded bg-slate-200 dark:bg-zinc-700" />
      </div>
      <SkeletonTable rows={7} columns={5} />
    </main>
  );
}
