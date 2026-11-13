import { Skeleton, SkeletonCard, SkeletonForm, SkeletonTable } from "@/components/ui/Skeleton";

function SkeletonHeading({ width = "w-64" }: { width?: string }) {
  return (
    <div className="space-y-2">
      <Skeleton className={`h-8 ${width}`} />
      <Skeleton className="h-4 w-80 max-w-full" />
    </div>
  );
}

export function AdminTableLoading({
  label = "Cargando lista",
  columns = 5,
}: {
  label?: string;
  columns?: number;
}) {
  return (
    <main className="mx-auto max-w-7xl space-y-5 p-4 sm:p-6" aria-busy="true" aria-label={label}>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <SkeletonHeading />
        <Skeleton className="h-10 w-36 rounded-lg" />
      </div>
      <SkeletonCard className="h-20" />
      <SkeletonTable rows={7} columns={columns} />
    </main>
  );
}

export function AdminCardsLoading({ label = "Cargando contenido" }: { label?: string }) {
  return (
    <main className="mx-auto max-w-7xl space-y-5 p-4 sm:p-6" aria-busy="true" aria-label={label}>
      <SkeletonHeading />
      <div className="grid gap-4 sm:grid-cols-2">
        <SkeletonCard className="h-28 overflow-hidden" />
        <SkeletonCard className="h-28 overflow-hidden" />
      </div>
      <SkeletonTable rows={6} columns={4} />
    </main>
  );
}

export function AdminFormLoading({
  label = "Cargando formulario",
  fields = 4,
}: {
  label?: string;
  fields?: number;
}) {
  return (
    <main className="mx-auto max-w-5xl space-y-5 p-4 sm:p-6" aria-busy="true" aria-label={label}>
      <SkeletonHeading />
      <SkeletonForm fields={fields} />
    </main>
  );
}

export function AdminLayoutLoading({ label = "Cargando distribución" }: { label?: string }) {
  return (
    <main className="mx-auto max-w-7xl space-y-5 p-4 sm:p-6" aria-busy="true" aria-label={label}>
      <SkeletonHeading />
      <SkeletonCard className="h-20" />
      <SkeletonCard className="h-[30rem]" />
    </main>
  );
}
