import { SkeletonCard, SkeletonTable } from "@/components/ui/Skeleton";

export default function PlatformLoading() {
  return (
    <main className="mx-auto max-w-7xl space-y-5 p-4 sm:p-6" aria-busy="true" aria-label="Cargando plataforma">
      <div className="h-8 w-56 animate-pulse rounded bg-slate-200 motion-reduce:animate-none dark:bg-zinc-700" />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => <SkeletonCard className="h-24" key={index} />)}
      </div>
      <SkeletonCard className="h-20" />
      <SkeletonTable rows={7} columns={5} />
    </main>
  );
}
