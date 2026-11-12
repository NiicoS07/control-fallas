import { SkeletonForm } from "@/components/ui/Skeleton";

export default function CambiarContrasenaLoading() {
  return (
    <main className="mx-auto max-w-2xl space-y-5 p-4 sm:p-6" aria-busy="true" aria-label="Cargando formulario de contraseña">
      <div className="space-y-2">
        <div className="h-8 w-64 animate-pulse rounded bg-slate-200 motion-reduce:animate-none dark:bg-zinc-700" />
        <div className="h-4 w-80 max-w-full animate-pulse rounded bg-slate-200 motion-reduce:animate-none dark:bg-zinc-700" />
      </div>
      <SkeletonForm fields={3} />
    </main>
  );
}
