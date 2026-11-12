import { SkeletonCard, SkeletonTable } from "@/components/ui/Skeleton";

export default function InstitucionLoading() {
  return (
    <main className="space-y-5" aria-busy="true" aria-label="Cargando institución">
      <div className="h-8 w-64 animate-pulse rounded bg-slate-200 motion-reduce:animate-none dark:bg-zinc-700" />
      <SkeletonCard className="h-40" />
      <SkeletonTable rows={6} columns={4} />
    </main>
  );
}
