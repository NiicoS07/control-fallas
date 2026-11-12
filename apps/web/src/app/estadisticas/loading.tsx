import { SkeletonCard, SkeletonChart } from "@/components/ui/Skeleton";

export default function EstadisticasLoading() {
  return (
    <main
      aria-busy="true"
      aria-label="Cargando estadísticas"
      className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6"
    >
      <div className="space-y-2">
        <div className="h-8 w-72 animate-pulse motion-reduce:animate-none rounded bg-slate-200 dark:bg-zinc-700" />
        <div className="h-4 w-96 max-w-full animate-pulse motion-reduce:animate-none rounded bg-slate-200 dark:bg-zinc-700" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => (
          <SkeletonCard className="h-28" key={index} />
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <SkeletonChart className="h-80" />
        <SkeletonChart className="h-80" />
      </div>
    </main>
  );
}
