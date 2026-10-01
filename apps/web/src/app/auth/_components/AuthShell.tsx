import type { ReactNode } from 'react';
import Image from 'next/image';

// Shared chrome for every pre-login screen (login, forgot/reset password,
// activation). Always shows the fixed Control de Fallas brand, never tenant
// branding; colors come from the --cf-* tokens in globals.css so light/dark
// follow the .dark class.

export const authInputClass =
  'w-full rounded-2xl border border-[var(--cf-borde)] bg-[var(--cf-fondo)] px-4 py-3 text-sm font-medium text-[var(--cf-tinta)] placeholder:text-[var(--cf-gris-texto)] shadow-sm transition focus:border-[var(--cf-boton)] focus:outline-none focus:ring-2 focus:ring-[var(--cf-boton)]/25 disabled:opacity-60';

export const authPrimaryButtonClass =
  'inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-[var(--cf-boton)] px-4 py-3 text-base font-semibold text-[var(--cf-boton-texto)] shadow-lg transition hover:brightness-110 focus:outline-none focus:ring-2 focus:ring-[var(--cf-boton)]/40 focus:ring-offset-2 focus:ring-offset-[var(--cf-superficie)] disabled:cursor-not-allowed disabled:opacity-60';

export const authLinkClass = 'font-semibold text-[var(--cf-boton)] transition hover:underline';

export const authIconButtonClass =
  'absolute inset-y-0 right-3 inline-flex items-center justify-center px-2 text-[var(--cf-gris-texto)] transition hover:text-[var(--cf-tinta)]';

export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <section className="min-h-screen bg-[var(--cf-fondo)] text-[var(--cf-tinta)]">
      <div className="grid min-h-screen lg:grid-cols-[1.15fr_0.85fr]">
        <div className="relative hidden items-center justify-center bg-[var(--cf-azul-profundo)] lg:flex dark:bg-[var(--cf-superficie)]">
          <Image
            src="/brand/simbolo/simbolo-sobre-azul.svg"
            alt=""
            width={192}
            height={192}
            priority
            unoptimized
            className="block dark:hidden"
          />
          <Image
            src="/brand/simbolo/simbolo-sobre-oscuro.svg"
            alt=""
            width={192}
            height={192}
            priority
            unoptimized
            className="hidden dark:block"
          />
        </div>

        <div className="flex flex-col items-center justify-center px-4 py-12 sm:px-6 lg:px-12">
          <div className="w-full max-w-md space-y-8">
            {children}
            <p className="text-center text-sm text-[var(--cf-gris-texto)]">
              &copy; {new Date().getFullYear()} Control de Fallas. Todos los derechos reservados
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

export function AuthCard({ children, className = '' }: { children: ReactNode; className?: string }) {
  const base = 'rounded-3xl border border-[var(--cf-borde)] bg-[var(--cf-superficie)] p-8 shadow-xl';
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
