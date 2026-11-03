"use client";

import { useEffect } from "react";
import { useSession, signOut } from "next-auth/react";
import { usePathname } from "next/navigation";
import { BrandedLogo } from "@/components/branding/BrandedLogo";
import {
  Home,
  Activity,
  History,
  BarChart3,
  Building2,
  Layers,
  Computer,
  School,
  Monitor,
  Settings,
  Moon,
  Sun,
  UserRound,
  Users,
  IdCard,
  LayoutGrid,
  ScrollText,
  Search,
  Wrench,
  Tags,
  Columns3,
  Mail,
  FileText,
  ClipboardList
} from "lucide-react";
import { useTheme } from "@/contexts/ThemeContext";
import { useBranding } from "@/contexts/BrandingContext";

export default function Navbar() {
  const { data: session, status } = useSession();
  const pathname = usePathname();
  const { theme, toggleTheme } = useTheme();
  const branding = useBranding();

  useEffect(() => {
    // Inicializar Flowbite dinámicamente
    if (typeof window !== 'undefined') {
      import('flowbite').then((flowbite) => {
        flowbite.initFlowbite();
      });
    }
  }, [session]);

  const handleSignOut = async () => {
    await signOut({ callbackUrl: "/auth/login" });
  };

  const isActive = (path: string) => {
    if (path === "/inicio") return pathname === path;
    return pathname?.startsWith(path);
  };

  const isMonitoreoActive = () => {
    return pathname?.startsWith("/historial") || pathname?.startsWith("/estadisticas") || pathname?.startsWith("/buscador-equipos");
  };

  // Mantenciones (RF040/RF042) es para soporte y administración; una credencial
  // docente no llega a esta navbar, así que basta con excluir otros roles.
  const puedeVerMantenciones =
    Boolean(session?.user) && ["ADMIN", "SOPORTE_TECNICO"].includes((session?.user as any)?.rol);
  const isMantencionesActive = () => pathname?.startsWith("/mantenciones");

  // Requerimientos semestrales: mismos roles que mantenciones, nombrado aparte
  // porque es una regla del dominio (el docente no tiene acceso al módulo) y
  // no una coincidencia con mantenciones.
  const puedeVerRequerimientos =
    Boolean(session?.user) && ["ADMIN", "SOPORTE_TECNICO"].includes((session?.user as any)?.rol);
  const isRequerimientosActive = () => pathname?.startsWith("/requerimientos");

  return (
    <>
      {/* NAVBAR SUPERIOR */}
      <nav className="bg-[var(--theme-navbar-bg)] fixed w-full z-30 top-0 start-0 border-b border-[var(--brand-accent)] shadow">
        <div className="max-w-screen-xl flex flex-wrap items-center justify-between mx-auto p-4">
          {/* BOTÓN MENU (solo móvil) */}
          <button
            data-drawer-target="mobile-menu"
            data-drawer-show="mobile-menu"
            aria-controls="mobile-menu"
            type="button"
            className="inline-flex items-center p-2 w-10 h-10 justify-center text-[var(--theme-navbar-text)] rounded-lg md:hidden hover:bg-[var(--brand-accent)] focus:outline-none focus:ring-2 focus:ring-gray-200"
          >
            <svg
              className="w-5 h-5"
              aria-hidden="true"
              xmlns="http://www.w3.org/2000/svg"
              fill="none"
              viewBox="0 0 17 14"
            >
              <path
                stroke="currentColor"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
                d="M1 1h15M1 7h15M1 13h15"
              />
            </svg>
          </button>

          {/* LOGO */}
          <a
            href="/inicio"
            className="flex items-center space-x-3 rtl:space-x-reverse"
          >
            <BrandedLogo
              logoUrl={branding.logoUrl}
              displayName={branding.displayName}
              fondoActivo={branding.logoFondoActivo}
              fondoColor={branding.logoFondoColor}
              fondoPadding={branding.logoPadding}
              fondoRadiusPercent={branding.logoRadiusPercent}
              sizePx={branding.logoSizeWeb}
              imageClassName="w-auto"
              fallbackClassName="flex items-center justify-center rounded-full bg-white text-sm font-bold text-[var(--brand-primary)]"
            />
          </a>

          {/* CONTROLES DERECHA */}
          <div className="flex items-center md:order-2 gap-3 rtl:space-x-reverse">
            <button
              onClick={toggleTheme}
              aria-label={`Cambiar a modo ${theme === "dark" ? "claro" : "oscuro"}`}
              className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-gray-200 bg-white text-[var(--brand-primary)] shadow-sm transition hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-gray-200 dark:border-zinc-700 dark:bg-zinc-800 dark:text-amber-300 dark:hover:bg-zinc-700 dark:focus:ring-zinc-600"
              type="button"
            >
              {theme === "dark" ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
            </button>
            <button
              id="dropdownUserButton"
              data-dropdown-toggle="dropdownUser"
              aria-label="Menú de perfil"
              className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-white text-[var(--brand-primary)] shadow-sm transition hover:bg-gray-100 focus:outline-none focus:ring-2 focus:ring-gray-200 dark:bg-zinc-700 dark:text-white dark:hover:bg-zinc-600 dark:focus:ring-zinc-600 px-3"
              type="button"
            >
              <UserRound className="w-5 h-5" />
              <svg
                className="w-4 h-4 ml-2"
                aria-hidden="true"
                xmlns="http://www.w3.org/2000/svg"
                fill="none"
                viewBox="0 0 10 6"
              >
                <path
                  stroke="currentColor"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2"
                  d="m1 1 4 4 4-4"
                />
              </svg>
            </button>

            {/* DROPDOWN MENU */}
            <div
              id="dropdownUser"
              className="z-50 hidden my-4 text-base list-none bg-white dark:bg-zinc-700 divide-y divide-gray-100 dark:divide-zinc-600 rounded-lg shadow w-44"
            >
              <div className="px-4 py-3">
                <span className="block text-sm text-gray-900 dark:text-white font-medium">
                  {session?.user?.name || "Usuario"}
                </span>
                <span className="block text-sm text-gray-500 dark:text-gray-400 truncate">
                  {session?.user?.email || "Sin email"}
                </span>
              </div>
              <ul className="py-2" aria-labelledby="dropdownUserButton">
                <li>
                  <a
                    href="/perfil/cambiar-contrasena"
                    className="block px-4 py-2 text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-zinc-600"
                  >
                    Cambiar contraseña
                  </a>
                </li>
                <li>
                  <hr className="border-gray-200 dark:border-zinc-600 my-1" />
                </li>
                <li>
                  <button
                    onClick={handleSignOut}
                    className="block w-full text-left px-4 py-2 text-sm text-red-600 dark:text-red-400 hover:bg-gray-100 dark:hover:bg-zinc-600 font-medium"
                  >
                    Cerrar sesión
                  </button>
                </li>
              </ul>
            </div>
          </div>

          {/* LINKS (solo escritorio) */}
          <div
            className="items-center justify-between hidden w-full md:flex md:w-auto md:order-1"
            id="navbar-sticky"
          >
            <ul className="flex flex-col p-4 md:p-0 mt-4 font-medium border border-[var(--brand-accent)] rounded-lg bg-[var(--brand-accent)] md:space-x-6 rtl:space-x-reverse md:flex-row md:mt-0 md:border-0 md:bg-transparent">
              {/* Inicio */}
              <li>
                <a
                  href="/inicio"
                  className={`flex items-center gap-1.5 py-2 px-3 text-[var(--theme-navbar-text)] rounded md:p-0 hover:text-gray-200 transition-colors ${
                    isActive("/inicio") ? "font-semibold" : ""
                  }`}
                >
                  <Home className="w-4 h-4" />
                  Inicio
                </a>
              </li>

              {/* Tablero de reportes (RF041): vista de trabajo diaria de
                  admin y soporte, así que va al primer nivel y no dentro de
                  un desplegable. */}
              <li>
                <a
                  href="/tablero"
                  className={`flex items-center gap-1.5 py-2 px-3 text-[var(--theme-navbar-text)] rounded md:p-0 hover:text-gray-200 transition-colors ${
                    isActive("/tablero") ? "font-semibold" : ""
                  }`}
                >
                  <Columns3 className="w-4 h-4" />
                  Tablero
                </a>
              </li>

              {/* Monitoreo */}
              <li className="relative">
                <button
                  id="dropdownMonitoreo"
                  data-dropdown-toggle="dropdownMenuMonitoreo"
                  className={`flex items-center gap-1.5 justify-between w-full py-2 px-3 text-[var(--theme-navbar-text)] rounded md:p-0 hover:text-gray-200 transition-colors ${
                    isMonitoreoActive() ? "font-semibold" : ""
                  }`}
                >
                  <Activity className="w-4 h-4" />
                  Monitoreo
                  <svg className="w-3.5 h-3.5 ml-1" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 10 6">
                    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="m1 1 4 4 4-4" />
                  </svg>
                </button>
                <div
                  id="dropdownMenuMonitoreo"
                  className="z-50 hidden bg-white dark:bg-zinc-700 divide-y divide-gray-100 dark:divide-zinc-600 rounded-lg shadow-lg w-52"
                >
                  <ul className="py-2 text-sm text-gray-700 dark:text-gray-200">
                    <li>
                      <a
                        href="/historial"
                        className="flex items-center gap-2 px-4 py-2.5 hover:bg-gray-100 dark:hover:bg-zinc-600 transition-colors"
                      >
                        <History className="w-4 h-4" />
                        Historial de Tickets
                      </a>
                    </li>
                    <li>
                      <a
                        href="/estadisticas"
                        className="flex items-center gap-2 px-4 py-2.5 hover:bg-gray-100 dark:hover:bg-zinc-600 transition-colors"
                      >
                        <BarChart3 className="w-4 h-4" />
                        Estadísticas
                      </a>
                    </li>
                    <li>
                      <a
                        href="/buscador-equipos"
                        className="flex items-center gap-2 px-4 py-2.5 hover:bg-gray-100 dark:hover:bg-zinc-600 transition-colors"
                      >
                        <Search className="w-4 h-4" />
                        Buscador de Equipos
                      </a>
                    </li>
                    <li>
                      <a
                        href="/historial-equipos"
                        className="flex items-center gap-2 px-4 py-2.5 hover:bg-gray-100 dark:hover:bg-zinc-600 transition-colors"
                      >
                        <Monitor className="w-4 h-4" />
                        Historial de Equipos con Fallas
                      </a>
                    </li>
                  </ul>
                </div>
              </li>

              {/* Espacios */}
              <li className="relative">
                <button
                  id="dropdownEspacios"
                  data-dropdown-toggle="dropdownMenuEspacios"
                  className={`flex items-center gap-1.5 justify-between w-full py-2 px-3 text-[var(--theme-navbar-text)] rounded md:p-0 hover:text-gray-200 transition-colors ${
                    isActive("/admin/pisos") || isActive("/admin/laboratorios") || isActive("/laboratorios/vista") || isActive("/admin/aulas") || isActive("/aulas/vista") ? "font-semibold" : ""
                  }`}
                >
                  <Building2 className="w-4 h-4" />
                  Espacios
                  <svg className="w-3.5 h-3.5 ml-1" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 10 6">
                    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="m1 1 4 4 4-4" />
                  </svg>
                </button>
                <div
                  id="dropdownMenuEspacios"
                  className="z-50 hidden bg-white dark:bg-zinc-700 divide-y divide-gray-100 dark:divide-zinc-600 rounded-lg shadow-lg w-52"
                >
                  <ul className="py-2 text-sm text-gray-700 dark:text-gray-200">
                    <li>
                      <a
                        href="/admin/pisos"
                        className="flex items-center gap-2 px-4 py-2.5 hover:bg-gray-100 dark:hover:bg-zinc-600 transition-colors"
                      >
                        <Layers className="w-4 h-4" />
                        Pisos
                      </a>
                    </li>
                    <li>
                      <hr className="my-1 border-gray-200 dark:border-zinc-600" />
                      <div className="px-4 py-1.5 text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase">Laboratorios</div>
                    </li>
                    <li>
                      <a
                        href="/laboratorios/vista"
                        className="flex items-center gap-2 px-4 py-2.5 hover:bg-gray-100 dark:hover:bg-zinc-600 transition-colors"
                      >
                        <Computer className="w-4 h-4" />
                        Ver Laboratorios
                      </a>
                    </li>
                    <li>
                      <a
                        href="/admin/laboratorios"
                        className="flex items-center gap-2 px-4 py-2.5 hover:bg-gray-100 dark:hover:bg-zinc-600 transition-colors"
                      >
                        <LayoutGrid className="w-4 h-4" />
                        Asignar Laboratorios
                      </a>
                    </li>
                    <li>
                      <a
                        href="/admin/laboratorios/gestion"
                        className="flex items-center gap-2 px-4 py-2.5 hover:bg-gray-100 dark:hover:bg-zinc-600 transition-colors"
                      >
                        <Settings className="w-4 h-4" />
                        Gestión de Laboratorios
                      </a>
                    </li>
                    <li>
                      <hr className="my-1 border-gray-200 dark:border-zinc-600" />
                      <div className="px-4 py-1.5 text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase">Aulas</div>
                    </li>
                    <li>
                      <a
                        href="/aulas/vista"
                        className="flex items-center gap-2 px-4 py-2.5 hover:bg-gray-100 dark:hover:bg-zinc-600 transition-colors"
                      >
                        <School className="w-4 h-4" />
                        Ver Aulas
                      </a>
                    </li>
                    <li>
                      <a
                        href="/admin/aulas"
                        className="flex items-center gap-2 px-4 py-2.5 hover:bg-gray-100 dark:hover:bg-zinc-600 transition-colors"
                      >
                        <LayoutGrid className="w-4 h-4" />
                        Asignar Aulas
                      </a>
                    </li>
                    <li>
                      <a
                        href="/admin/aulas/gestion"
                        className="flex items-center gap-2 px-4 py-2.5 hover:bg-gray-100 dark:hover:bg-zinc-600 transition-colors"
                      >
                        <Settings className="w-4 h-4" />
                        Gestión de Aulas
                      </a>
                    </li>
                  </ul>
                </div>
              </li>

              {/* Equipos */}
              <li>
                <a
                  href="/admin/equipos"
                  className={`flex items-center gap-1.5 py-2 px-3 text-[var(--theme-navbar-text)] rounded md:p-0 hover:text-gray-200 transition-colors ${
                    isActive("/admin/equipos") ? "font-semibold" : ""
                  }`}
                >
                  <Monitor className="w-4 h-4" />
                  Equipos
                </a>
              </li>

              {/* Mantenciones (soporte y admin) */}
              {puedeVerMantenciones && (
                <li className="relative">
                  <button
                    id="dropdownMantenciones"
                    data-dropdown-toggle="dropdownMenuMantenciones"
                    className={`flex items-center gap-1.5 justify-between w-full py-2 px-3 text-[var(--theme-navbar-text)] rounded md:p-0 hover:text-gray-200 transition-colors ${
                      isMantencionesActive() ? "font-semibold" : ""
                    }`}
                  >
                    <Wrench className="w-4 h-4" />
                    Mantenciones
                    <svg className="w-3.5 h-3.5 ml-1" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 10 6">
                      <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="m1 1 4 4 4-4" />
                    </svg>
                  </button>
                  <div
                    id="dropdownMenuMantenciones"
                    className="z-50 hidden bg-white dark:bg-zinc-700 divide-y divide-gray-100 dark:divide-zinc-600 rounded-lg shadow-lg w-56"
                  >
                    <ul className="py-2 text-sm text-gray-700 dark:text-gray-200">
                      <li>
                        <a
                          href="/mantenciones/nueva"
                          className="flex items-center gap-2 px-4 py-2.5 hover:bg-gray-100 dark:hover:bg-zinc-600 transition-colors"
                        >
                          <Wrench className="w-4 h-4" />
                          Registrar mantención
                        </a>
                      </li>
                      <li>
                        <a
                          href="/mantenciones"
                          className="flex items-center gap-2 px-4 py-2.5 hover:bg-gray-100 dark:hover:bg-zinc-600 transition-colors"
                        >
                          <BarChart3 className="w-4 h-4" />
                          Panel de mantenciones
                        </a>
                      </li>
                    </ul>
                  </div>
                </li>
              )}

              {/* Requerimientos semestrales (soporte y admin) */}
              {puedeVerRequerimientos && (
                <li>
                  <a
                    href="/requerimientos"
                    className={`flex items-center gap-1.5 py-2 px-3 text-[var(--theme-navbar-text)] rounded md:p-0 hover:text-gray-200 transition-colors ${
                      isRequerimientosActive() ? "font-semibold" : ""
                    }`}
                  >
                    <ClipboardList className="w-4 h-4" />
                    Requerimientos
                  </a>
                </li>
              )}

              {/* Administración (solo ADMIN) */}
              {session?.user && (session.user as any).rol === "ADMIN" && (
                <li className="relative">
                  <button
                    id="dropdownAdmin"
                    data-dropdown-toggle="dropdownMenuAdmin"
                    className={`flex items-center gap-1.5 justify-between w-full py-2 px-3 text-[var(--theme-navbar-text)] rounded md:p-0 hover:text-gray-200 transition-colors ${
                      isActive("/admin/usuarios") || isActive("/admin/credenciales") || isActive("/admin/auditoria") || isActive("/admin/categorias-mantencion") || isActive("/admin/plantillas") || isActive("/admin/plantillas-correo") ? "font-semibold" : ""
                    }`}
                  >
                    <Settings className="w-4 h-4" />
                    Administración
                    <svg className="w-3.5 h-3.5 ml-1" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 10 6">
                      <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="m1 1 4 4 4-4" />
                    </svg>
                  </button>
                  <div
                    id="dropdownMenuAdmin"
                    className="z-50 hidden bg-white dark:bg-zinc-700 divide-y divide-gray-100 dark:divide-zinc-600 rounded-lg shadow-lg w-56"
                  >
                    <ul className="py-2 text-sm text-gray-700 dark:text-gray-200">
                      <li>
                        <a
                          href="/admin/usuarios"
                          className="flex items-center gap-2 px-4 py-2.5 hover:bg-gray-100 dark:hover:bg-zinc-600 transition-colors"
                        >
                          <Users className="w-4 h-4" />
                          Usuarios (Admin/Soporte)
                        </a>
                      </li>
                      <li>
                        <a
                          href="/admin/credenciales"
                          className="flex items-center gap-2 px-4 py-2.5 hover:bg-gray-100 dark:hover:bg-zinc-600 transition-colors"
                        >
                          <IdCard className="w-4 h-4" />
                          Credenciales Docente
                        </a>
                      </li>
                      <li>
                        <a
                          href="/admin/auditoria"
                          className="flex items-center gap-2 px-4 py-2.5 hover:bg-gray-100 dark:hover:bg-zinc-600 transition-colors"
                        >
                          <ScrollText className="w-4 h-4" />
                          Auditoría del Sistema
                        </a>
                      </li>
                      <li>
                        <a
                          href="/admin/categorias-mantencion"
                          className="flex items-center gap-2 px-4 py-2.5 hover:bg-gray-100 dark:hover:bg-zinc-600 transition-colors"
                        >
                          <Tags className="w-4 h-4" />
                          Categorías de Mantención
                        </a>
                      </li>
                      <li>
                        <a
                          href="/admin/plantillas"
                          className="flex items-center gap-2 px-4 py-2.5 hover:bg-gray-100 dark:hover:bg-zinc-600 transition-colors"
                        >
                          <FileText className="w-4 h-4" />
                          Plantillas de Reportes
                        </a>
                      </li>
                      <li>
                        <a
                          href="/admin/plantillas-correo"
                          className="flex items-center gap-2 px-4 py-2.5 hover:bg-gray-100 dark:hover:bg-zinc-600 transition-colors"
                        >
                          <Mail className="w-4 h-4" />
                          Plantillas de Correo
                        </a>
                      </li>
                    </ul>
                  </div>
                </li>
              )}
            </ul>
          </div>
        </div>
      </nav>

      {/* SIDEBAR (solo móvil) */}
      <div
        id="mobile-menu"
        className="fixed top-0 left-0 z-40 w-72 h-screen transition-transform -translate-x-full bg-[var(--theme-navbar-bg)] dark:bg-[var(--brand-accent)] shadow-xl overflow-y-auto"
        tabIndex={-1}
        aria-labelledby="drawer-label"
      >
        <div className="flex items-center justify-between p-4 border-b border-[var(--brand-accent)]/70">
          <div className="text-[var(--theme-navbar-text)] font-semibold text-lg">Menú</div>
          <button
            data-drawer-hide="mobile-menu"
            aria-controls="mobile-menu"
            className="text-[var(--theme-navbar-text)] hover:bg-[var(--brand-accent)]/80 rounded-lg p-2 transition-colors"
          >
            <svg
              className="w-5 h-5"
              xmlns="http://www.w3.org/2000/svg"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <nav className="p-4">
          <ul className="space-y-1 text-[var(--theme-navbar-text)] font-medium">
            <li>
              <a
                href="/inicio"
                className={`flex items-center gap-2 py-2.5 px-3 rounded-lg transition-colors ${
                  isActive('/inicio') ? 'bg-[var(--theme-navbar-active)]/90' : 'hover:bg-[var(--brand-accent)]/80'
                }`}
              >
                <Home className="w-4 h-4" />
                Inicio
              </a>
            </li>

            <li>
              <a
                href="/tablero"
                className={`flex items-center gap-2 py-2.5 px-3 rounded-lg transition-colors ${
                  isActive('/tablero') ? 'bg-[var(--theme-navbar-active)]/90' : 'hover:bg-[var(--brand-accent)]/80'
                }`}
              >
                <Columns3 className="w-4 h-4" />
                Tablero
              </a>
            </li>

            <li className="pt-2">
              <button
                id="dropdownMonitoreoMobile"
                data-dropdown-toggle="dropdownMenuMonitoreoMobile"
                className="flex items-center gap-2 justify-between w-full py-2.5 px-3 rounded-lg hover:bg-[var(--brand-accent)]/80 transition-colors"
              >
                <div className="flex items-center gap-2">
                  <Activity className="w-4 h-4" />
                  <span>Monitoreo</span>
                </div>
                <svg className="w-4 h-4" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 10 6">
                  <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="m1 1 4 4 4-4" />
                </svg>
              </button>
              <div
                id="dropdownMenuMonitoreoMobile"
                className="hidden mt-2 rounded-lg border border-[var(--brand-accent)]/30 bg-white/95 p-2 shadow-lg text-gray-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-gray-100"
              >
                <ul className="space-y-1">
                  <li>
                    <a
                      href="/historial"
                      className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-gray-100 dark:hover:bg-zinc-700 transition-colors"
                    >
                      <History className="w-4 h-4" />
                      Historial de Tickets
                    </a>
                  </li>
                  <li>
                    <a
                      href="/estadisticas"
                      className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-gray-100 dark:hover:bg-zinc-700 transition-colors"
                    >
                      <BarChart3 className="w-4 h-4" />
                      Estadísticas
                    </a>
                  </li>
                  <li>
                    <a
                      href="/buscador-equipos"
                      className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-gray-100 dark:hover:bg-zinc-700 transition-colors"
                    >
                      <Search className="w-4 h-4" />
                      Buscador de Equipos
                    </a>
                  </li>
                  <li>
                    <a
                      href="/historial-equipos"
                      className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-gray-100 dark:hover:bg-zinc-700 transition-colors"
                    >
                      <Monitor className="w-4 h-4" />
                      Historial de Equipos con Fallas
                    </a>
                  </li>
                </ul>
              </div>
            </li>

            <li>
              <button
                id="dropdownEspaciosMobile"
                data-dropdown-toggle="dropdownMenuEspaciosMobile"
                className="flex items-center gap-2 justify-between w-full py-2.5 px-3 rounded-lg hover:bg-[var(--brand-accent)]/80 transition-colors"
              >
                <div className="flex items-center gap-2">
                  <Building2 className="w-4 h-4" />
                  <span>Espacios</span>
                </div>
                <svg className="w-4 h-4" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 10 6">
                  <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="m1 1 4 4 4-4" />
                </svg>
              </button>
              <div
                id="dropdownMenuEspaciosMobile"
                className="hidden mt-2 rounded-lg border border-[var(--brand-accent)]/30 bg-white/95 p-2 shadow-lg text-gray-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-gray-100"
              >
                <ul className="space-y-1">
                  <li>
                    <a
                      href="/admin/pisos"
                      className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-gray-100 dark:hover:bg-zinc-700 transition-colors"
                    >
                      <Layers className="w-4 h-4" />
                      Pisos
                    </a>
                  </li>
                  <li className="pt-2">
                    <div className="px-3 py-1 text-xs font-semibold text-[var(--brand-primary)] dark:text-red-200 uppercase">Laboratorios</div>
                  </li>
                  <li>
                    <a
                      href="/laboratorios/vista"
                      className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-gray-100 dark:hover:bg-zinc-700 transition-colors"
                    >
                      <Computer className="w-4 h-4" />
                      Ver Laboratorios
                    </a>
                  </li>
                  <li>
                    <a
                      href="/admin/laboratorios"
                      className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-gray-100 dark:hover:bg-zinc-700 transition-colors"
                    >
                      <LayoutGrid className="w-4 h-4" />
                      Asignar Laboratorios
                    </a>
                  </li>
                  <li>
                    <a
                      href="/admin/laboratorios/gestion"
                      className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-gray-100 dark:hover:bg-zinc-700 transition-colors"
                    >
                      <Settings className="w-4 h-4" />
                      Gestión de Laboratorios
                    </a>
                  </li>
                  <li className="pt-2">
                    <div className="px-3 py-1 text-xs font-semibold text-[var(--brand-primary)] dark:text-red-200 uppercase">Aulas</div>
                  </li>
                  <li>
                    <a
                      href="/aulas/vista"
                      className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-gray-100 dark:hover:bg-zinc-700 transition-colors"
                    >
                      <School className="w-4 h-4" />
                      Ver Aulas
                    </a>
                  </li>
                  <li>
                    <a
                      href="/admin/aulas"
                      className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-gray-100 dark:hover:bg-zinc-700 transition-colors"
                    >
                      <LayoutGrid className="w-4 h-4" />
                      Asignar Aulas
                    </a>
                  </li>
                  <li>
                    <a
                      href="/admin/aulas/gestion"
                      className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-gray-100 dark:hover:bg-zinc-700 transition-colors"
                    >
                      <Settings className="w-4 h-4" />
                      Gestión de Aulas
                    </a>
                  </li>
                </ul>
              </div>
            </li>

            <li>
              <a
                href="/admin/equipos"
                className={`flex items-center gap-2 py-2.5 px-3 rounded-lg transition-colors ${
                  isActive('/admin/equipos') ? 'bg-[var(--theme-navbar-active)]/90' : 'hover:bg-[var(--brand-accent)]/80'
                }`}
              >
                <Monitor className="w-4 h-4" />
                Equipos
              </a>
            </li>

            {puedeVerMantenciones && (
              <li>
                <button
                  id="dropdownMantencionesMobile"
                  data-dropdown-toggle="dropdownMenuMantencionesMobile"
                  className="flex items-center gap-2 justify-between w-full py-2.5 px-3 rounded-lg hover:bg-[var(--brand-accent)]/80 transition-colors"
                >
                  <div className="flex items-center gap-2">
                    <Wrench className="w-4 h-4" />
                    <span>Mantenciones</span>
                  </div>
                  <svg className="w-4 h-4" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 10 6">
                    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="m1 1 4 4 4-4" />
                  </svg>
                </button>
                <div
                  id="dropdownMenuMantencionesMobile"
                  className="hidden mt-2 rounded-lg border border-[var(--brand-accent)]/30 bg-white/95 p-2 shadow-lg text-gray-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-gray-100"
                >
                  <ul className="space-y-1">
                    <li>
                      <a
                        href="/mantenciones/nueva"
                        className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-gray-100 dark:hover:bg-zinc-700 transition-colors"
                      >
                        <Wrench className="w-4 h-4" />
                        Registrar mantención
                      </a>
                    </li>
                    <li>
                      <a
                        href="/mantenciones"
                        className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-gray-100 dark:hover:bg-zinc-700 transition-colors"
                      >
                        <BarChart3 className="w-4 h-4" />
                        Panel de mantenciones
                      </a>
                    </li>
                  </ul>
                </div>
              </li>
            )}

            {puedeVerRequerimientos && (
              <li>
                <a
                  href="/requerimientos"
                  className={`flex items-center gap-2 py-2.5 px-3 rounded-lg transition-colors ${
                    isActive('/requerimientos') ? 'bg-[var(--theme-navbar-active)]/90' : 'hover:bg-[var(--brand-accent)]/80'
                  }`}
                >
                  <ClipboardList className="w-4 h-4" />
                  Requerimientos
                </a>
              </li>
            )}

            {session?.user && (session.user as any).rol === 'ADMIN' && (
              <li className="pt-2">
                <button
                  id="dropdownAdminMobile"
                  data-dropdown-toggle="dropdownMenuAdminMobile"
                  className="flex items-center gap-2 justify-between w-full py-2.5 px-3 rounded-lg hover:bg-[var(--brand-accent)]/80 transition-colors"
                >
                  <div className="flex items-center gap-2">
                    <Settings className="w-4 h-4" />
                    <span>Administración</span>
                  </div>
                  <svg className="w-4 h-4" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 10 6">
                    <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="m1 1 4 4 4-4" />
                  </svg>
                </button>
                <div
                  id="dropdownMenuAdminMobile"
                  className="hidden mt-2 rounded-lg border border-[var(--brand-accent)]/30 bg-white/95 p-2 shadow-lg text-gray-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-gray-100"
                >
                  <ul className="space-y-1">
                    <li>
                      <a
                        href="/admin/usuarios"
                        className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-gray-100 dark:hover:bg-zinc-700 transition-colors"
                      >
                        <Users className="w-4 h-4" />
                        Usuarios (Admin/Soporte)
                      </a>
                    </li>
                    <li>
                      <a
                        href="/admin/credenciales"
                        className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-gray-100 dark:hover:bg-zinc-700 transition-colors"
                      >
                        <IdCard className="w-4 h-4" />
                        Credenciales Docente
                      </a>
                    </li>
                    <li>
                      <a
                        href="/admin/auditoria"
                        className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-gray-100 dark:hover:bg-zinc-700 transition-colors"
                      >
                        <ScrollText className="w-4 h-4" />
                        Auditoría del Sistema
                      </a>
                    </li>
                    <li>
                      <a
                        href="/admin/categorias-mantencion"
                        className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-gray-100 dark:hover:bg-zinc-700 transition-colors"
                      >
                        <Tags className="w-4 h-4" />
                        Categorías de Mantención
                      </a>
                    </li>
                    <li>
                      <a
                        href="/admin/plantillas"
                        className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-gray-100 dark:hover:bg-zinc-700 transition-colors"
                      >
                        <FileText className="w-4 h-4" />
                        Plantillas de Reportes
                      </a>
                    </li>
                    <li>
                      <a
                        href="/admin/plantillas-correo"
                        className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-gray-100 dark:hover:bg-zinc-700 transition-colors"
                      >
                        <Mail className="w-4 h-4" />
                        Plantillas de Correo
                      </a>
                    </li>
                  </ul>
                </div>
              </li>
            )}
          </ul>
        </nav>
      </div>
    </>
  );
}
