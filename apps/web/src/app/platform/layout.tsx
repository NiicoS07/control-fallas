"use client";

import Link from "next/link";
import Image from "next/image";
import { useSession, signOut } from "next-auth/react";
import Breadcrumbs from "@/app/components/Breadcrumbs";
import { BreadcrumbsProvider } from "@/app/components/BreadcrumbsContext";

// Platform (superadmin) chrome: always the fixed Control de Fallas brand via
// the --cf-* tokens (light/dark follow the .dark class), never tenant branding.
export default function PlatformLayout({ children }: { children: React.ReactNode }) {
  const { data: session } = useSession();

  return (
    <BreadcrumbsProvider><div className="min-h-screen bg-[var(--cf-fondo)] text-[var(--cf-tinta)] [&_input]:bg-[var(--cf-superficie)] [&_input]:text-[var(--cf-tinta)] [&_select]:bg-[var(--cf-superficie)] [&_select]:text-[var(--cf-tinta)] [&_textarea]:bg-[var(--cf-superficie)] [&_textarea]:text-[var(--cf-tinta)]">
      <header className="border-b border-[var(--cf-borde)] bg-[var(--cf-superficie)]">
        <div className="mx-auto flex max-w-screen-xl items-center justify-between px-4 py-3 sm:px-6">
          <Link href="/platform" className="flex items-center gap-3" aria-label="Control de Fallas — Plataforma">
            <Image
              src="/brand/imagotipo/imagotipo-original.svg"
              alt="Control de Fallas"
              width={150}
              height={32}
              priority
              unoptimized
              className="block h-8 w-auto dark:hidden"
            />
            <Image
              src="/brand/imagotipo/imagotipo-sobre-oscuro.svg"
              alt="Control de Fallas"
              width={150}
              height={32}
              priority
              unoptimized
              className="hidden h-8 w-auto dark:block"
            />
            <span className="hidden border-l border-[var(--cf-borde)] pl-3 text-sm font-medium text-[var(--cf-gris-texto)] sm:inline">
              Plataforma · Instituciones
            </span>
          </Link>
          <div className="flex items-center gap-4 text-sm text-[var(--cf-gris-texto)]">
            <span className="hidden sm:inline">{session?.user?.email ?? ""}</span>
            <button
              type="button"
              onClick={() => signOut({ callbackUrl: "/auth/login" })}
              className="rounded-md border border-[var(--cf-borde)] px-3 py-1.5 hover:bg-[var(--cf-fondo)]"
            >
              Cerrar sesión
            </button>
          </div>
        </div>
      </header>
      <Breadcrumbs />
      <main className="mx-auto max-w-screen-xl px-4 py-6 sm:px-6">{children}</main>
    </div></BreadcrumbsProvider>
  );
}
