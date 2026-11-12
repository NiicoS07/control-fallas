import type { ReactNode } from 'react';
import Image from 'next/image';

// Shared chrome for every pre-login screen (login, forgot/reset password,
// activation). Always shows the fixed Control de Fallas brand, never tenant
// branding; colors come from the --cf-* tokens in globals.css so light/dark
// follow the .dark class.

export const authInputClass =
  'w-full rounded-xl border border-[var(--cf-borde)] bg-[var(--cf-fondo)] px-4 py-3 text-sm font-medium text-[var(--cf-tinta)] placeholder:text-[var(--cf-gris-texto)] transition-colors focus:border-[var(--cf-boton)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cf-boton)]/35 disabled:opacity-60';

export const authPrimaryButtonClass =
  'inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--cf-boton)] px-4 py-3 text-base font-semibold text-[var(--cf-boton-texto)] transition-colors hover:brightness-105 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cf-boton)]/45 focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--cf-superficie)] disabled:cursor-not-allowed disabled:opacity-60';

export const authLinkClass = 'font-semibold text-[var(--cf-boton)] transition hover:underline';

export const authIconButtonClass =
  'absolute inset-y-0 right-1 inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-[var(--cf-gris-texto)] transition-colors hover:text-[var(--cf-tinta)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cf-boton)]';

export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <section className="min-h-screen bg-[var(--cf-fondo)] px-4 py-8 text-[var(--cf-tinta)] sm:px-6 sm:py-12">
      <div className="mx-auto flex min-h-[calc(100svh-4rem)] w-full max-w-md flex-col justify-center gap-6 sm:min-h-[calc(100svh-6rem)]">
        {children}
        <p className="text-center text-xs leading-5 text-[var(--cf-gris-texto)]">
          &copy; {new Date().getFullYear()} Control de Fallas. Todos los derechos reservados
        </p>
      </div>
    </section>
  );
}

export function AuthCard({ children, className = '' }: { children: ReactNode; className?: string }) {
  const base = 'rounded-2xl border border-[var(--cf-borde)] bg-[var(--cf-superficie)] p-5 sm:p-8';
  return <div className={className ? `${base} ${className}` : base}>{children}</div>;
}

// Imagotype with descriptor (allowed on the login/auth screens by the brand
// guide); original on light surfaces, "sobre oscuro" on dark ones.
export function AuthBrand() {
  const alt = 'Control de Fallas — Gestión de incidencias en laboratorios';
  return (
    <div className="mb-6 flex justify-center">
      <Image
        src="/brand/imagotipo/imagotipo-original-con-descriptor.svg"
        alt={alt}
        width={280}
        height={60}
        priority
        unoptimized
        className="block h-auto w-[280px] max-w-full dark:hidden"
      />
      <Image
        src="/brand/imagotipo/imagotipo-sobre-oscuro-con-descriptor.svg"
        alt={alt}
        width={280}
        height={60}
        priority
        unoptimized
        className="hidden h-auto w-[280px] max-w-full dark:block"
      />
    </div>
  );
}

export function AuthFormSkeleton({ fields = 2 }: { fields?: number }) {
  return (
    <AuthLayout>
      <AuthCard>
        <div className="mb-7 space-y-4" aria-busy="true" aria-label="Cargando formulario">
          <div className="mx-auto h-10 w-56 animate-pulse rounded bg-slate-200 motion-reduce:animate-none dark:bg-zinc-700" />
          <div className="h-8 w-2/3 animate-pulse rounded bg-slate-200 motion-reduce:animate-none dark:bg-zinc-700" />
          <div className="h-4 w-full animate-pulse rounded bg-slate-200 motion-reduce:animate-none dark:bg-zinc-700" />
        </div>
        <div className="space-y-5">
          {Array.from({ length: fields }, (_, index) => (
            <div className="space-y-2" key={index}>
              <div className="h-4 w-32 animate-pulse rounded bg-slate-200 motion-reduce:animate-none dark:bg-zinc-700" />
              <div className="h-11 w-full animate-pulse rounded-xl bg-slate-200 motion-reduce:animate-none dark:bg-zinc-700" />
            </div>
          ))}
          <div className="h-12 w-full animate-pulse rounded-xl bg-slate-200 motion-reduce:animate-none dark:bg-zinc-700" />
        </div>
      </AuthCard>
    </AuthLayout>
  );
}
