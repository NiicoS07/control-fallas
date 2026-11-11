"use client";

import { usePathname } from "next/navigation";
import Link from "next/link";
import { ChevronRight, Home } from "lucide-react";

// Mapeo de rutas a nombres legibles
const routeNames: Record<string, string> = {
  inicio: "Inicio",
  // Genérico a propósito: el tablero tiene dos vistas (Reportes y
  // Mantenciones programadas, RF041 opción B) elegidas por el parámetro
  // `vista` de la URL, que este mapeo —basado solo en `usePathname()`— no ve.
  tablero: "Tablero",
  historial: "Historial de Tickets",
  estadisticas: "Estadísticas",
  admin: "Administración",
  pisos: "Pisos",
  laboratorios: "Laboratorios",
  equipos: "Equipos",
  usuarios: "Usuarios",
  credenciales: "Credenciales de Laboratorios",
  vista: "Vista",
  gestion: "Gestión",
  layout: "Layout",
  perfil: "Perfil",
  "cambiar-contrasena": "Cambiar Contraseña",
  tickets: "Tickets",
  "historial-equipos": "Historial de Equipos con Falla",
  detalle: "Detalle",
  "buscador-equipos": "Buscador de Equipos",
  auditoria: "Auditoría",
  qr: "QR",
  catalogo: "Catálogo",
  baja: "Baja de Equipos",
};

export default function Breadcrumbs() {
  const pathname = usePathname();

  // No mostrar breadcrumbs en login, auth, etc.
  if (!pathname || pathname === "/" || pathname.startsWith("/auth")) {
    return null;
  }

  // Obtener todos los segmentos originales para construir las rutas correctamente
  const allPaths = pathname.split("/").filter(Boolean);

  // Si solo es /inicio, no mostrar breadcrumbs
  if (allPaths.length === 1 && allPaths[0] === "inicio") {
    return null;
  }

  // Segmentos que no queremos mostrar en el breadcrumb
  const pathsToSkip = ["admin", "perfil", "vista", "gestion"];

  // Rutas que no deben ser clicables porque no existen como páginas independientes
  const nonClickablePaths = ["laboratorios"];

  return (
    <nav
      className="fixed top-16 left-0 right-0 bg-white dark:bg-zinc-800 border-b border-gray-200 dark:border-zinc-700 z-20 shadow-sm"
      aria-label="Breadcrumb"
    >
      <div className="max-w-screen-xl mx-auto px-4 py-3">
        <ol className="flex items-center space-x-2 text-sm">
          {/* Home */}
          <li>
            <Link
              href="/inicio"
              className="flex items-center text-gray-500 dark:text-gray-400 hover:text-[var(--brand-accent)] dark:hover:text-[var(--brand-accent)] transition-colors"
            >
              <Home className="w-4 h-4" />
            </Link>
          </li>

          {/* Resto de rutas */}
          {allPaths.map((path, index) => {
            // Saltar IDs numéricos y segmentos que no queremos mostrar
            if (/^\d+$/.test(path) || pathsToSkip.includes(path)) {
              return null;
            }

            const href = `/${allPaths.slice(0, index + 1).join("/")}`;
            const isLast = index === allPaths.length - 1;
            const name = routeNames[path] || path;
            const isNonClickable = nonClickablePaths.includes(path);

            return (
              <li key={href} className="flex items-center">
                <ChevronRight className="w-4 h-4 text-gray-400 dark:text-gray-500 mx-1" />
                {isLast || isNonClickable ? (
                  <span className="font-medium text-gray-900 dark:text-white">{name}</span>
                ) : (
                  <Link
                    href={href}
                    className="text-gray-500 dark:text-gray-400 hover:text-[var(--brand-accent)] dark:hover:text-[var(--brand-accent)] transition-colors"
                  >
                    {name}
                  </Link>
                )}
              </li>
            );
          })}
        </ol>
      </div>
    </nav>
  );
}
