import { SkeletonCard, SkeletonTable } from "@/components/ui/Skeleton";

export default function AdminLoading() {
  return (
    <main className="mx-auto max-w-7xl space-y-5 p-4 sm:p-6" aria-busy="true" aria-label="Cargando administración">
      <div className="space-y-2"><div className="h-7 w-60 animate-pulse motion-reduce:animate-none rounded bg-slate-200 dark:bg-zinc-700" /><div className="h-4 w-80 max-w-full animate-pulse motion-reduce:animate-none rounded bg-slate-200 dark:bg-zinc-700" /></div>
      <div className="grid gap-4 md:grid-cols-2"><SkeletonCard /><SkeletonCard /></div>
      <SkeletonTable rows={6} columns={5} />
    </main>
  );
}
