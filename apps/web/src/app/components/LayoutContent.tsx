"use client";

import { usePathname } from "next/navigation";
import Navbar from "./navbar";
import Breadcrumbs from "./Breadcrumbs";
import { BreadcrumbsProvider } from "./BreadcrumbsContext";
import { BrandedLogo } from "@/components/branding/BrandedLogo";
import { ThemeProvider } from "@/contexts/ThemeContext";
import { useBranding } from "@/contexts/BrandingContext";

export default function LayoutContent({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isAuthPage = pathname?.startsWith("/auth");
  const isPlatformPage = pathname?.startsWith("/platform");
  const branding = useBranding();

  // Auth y plataforma tienen su propio chrome (o ninguno): sin navbar/footer tenant-scoped.
  if (isAuthPage || isPlatformPage) {
    return <>{children}</>;
  }

  // Para las demás páginas, mostrar layout completo
  return (
    <BreadcrumbsProvider><ThemeProvider>
      {/* NAVBAR */}
      <Navbar />
      {/* Reserva constante para la navbar fija; las migas ocupan su altura en flujo. */}
      <div aria-hidden="true" className="h-16 shrink-0" />

      {/* BREADCRUMBS */}
      <Breadcrumbs tenant />

      {/* CONTENIDO: flex-grow empuja el footer hacia abajo */}
      <main className="flex-1 w-full max-w-screen-xl mx-auto px-4 sm:px-6 py-6 pt-4 text-gray-900 dark:text-gray-100">
        {children}
      </main>

      {/* FOOTER */}
      <footer className="w-full bg-[var(--theme-footer-bg)] mt-auto shadow px-4 sm:px-6 lg:px-8 py-6">
        <div className="sm:flex sm:items-center sm:justify-between">
          <p className="mb-4 text-sm text-center text-[var(--theme-footer-text)] sm:mb-0">
            © {new Date().getFullYear()} {branding.displayName} · Control de Fallas. Todos los derechos reservados.
          </p>
          <div className="flex justify-center items-center space-x-3">
            <a
              href="/inicio"
              className="text-[var(--theme-footer-link)] hover:text-white transition p-2 rounded-lg hover:bg-[var(--brand-primary)] dark:hover:bg-zinc-700"
            >
              <span className="sr-only">{branding.displayName}</span>
              <BrandedLogo
                logoUrl={branding.logoUrl}
                displayName={branding.displayName}
                fondoActivo={branding.logoFondoActivo}
                fondoColor={branding.logoFondoColor}
                fondoPadding={branding.logoPadding}
                fondoRadiusPercent={branding.logoRadiusPercent}
                // El logo del footer es decorativo y siempre chico (fuera del
                // alcance de este ticket, que solo hace ajustable la navbar y
                // el encabezado de escritorio): tamaño fijo, igual que hoy (h-6).
                sizePx={24}
                imageClassName="w-auto"
                fallbackClassName="flex items-center justify-center rounded-full bg-[var(--brand-primary)] text-[10px] font-bold text-white"
              />
            </a>
            <a
              href="https://github.com/NiicoS07/control-fallas"
              target="_blank"
              className="text-[var(--theme-footer-link)] hover:text-white transition p-2 rounded-lg hover:bg-slate-700 dark:hover:bg-zinc-700"
            >
              <span className="sr-only">GitHub</span>
              <svg
                className="w-5 h-5"
                fill="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  fillRule="evenodd"
                  d="M12 2C6.48 2 2 6.58 2 12.25c0 4.5 2.87 8.32 6.84 9.67.5.1.68-.22.68-.48 0-.24-.01-.87-.01-1.7-2.78.62-3.37-1.38-3.37-1.38-.45-1.17-1.1-1.48-1.1-1.48-.9-.63.07-.62.07-.62 1 .07 1.53 1.06 1.53 1.06.89 1.56 2.34 1.11 2.91.85.09-.66.35-1.11.63-1.37-2.22-.26-4.56-1.14-4.56-5.08 0-1.12.39-2.04 1.04-2.76-.1-.26-.45-1.3.1-2.7 0 0 .84-.27 2.75 1.05a9.38 9.38 0 0 1 5 0c1.91-1.32 2.75-1.05 2.75-1.05.55 1.4.2 2.44.1 2.7.65.72 1.04 1.64 1.04 2.76 0 3.95-2.34 4.81-4.57 5.07.36.31.68.92.68 1.85 0 1.34-.01 2.42-.01 2.75 0 .26.18.58.69.48A10.22 10.22 0 0 0 22 12.25C22 6.58 17.52 2 12 2Z"
                  clipRule="evenodd"
                />
              </svg>
            </a>
          </div>
        </div>
      </footer>
    </ThemeProvider></BreadcrumbsProvider>
  );
}
