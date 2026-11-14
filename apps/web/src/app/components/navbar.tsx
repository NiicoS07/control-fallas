"use client";

import { useEffect, useState } from "react";
import { useSession, signOut } from "next-auth/react";
import { usePathname } from "next/navigation";
import { BrandedLogo } from "@/components/branding/BrandedLogo";
import {
  History,
  BarChart3,
  Building2,
  Layers,
  Computer,
  Settings,
  Moon,
  Sun,
  UserRound,
  Users,
  IdCard,
  LayoutGrid,
  Home,
  ScrollText,
  Search,
  Wrench,
  Tags,
  Columns3,
  Mail,
  FileText,
  CalendarClock,
  CalendarPlus,
  ListChecks,
  Boxes,
  type LucideIcon,
} from "lucide-react";
import { useTheme } from "@/contexts/ThemeContext";
import { useBranding } from "@/contexts/BrandingContext";
import {
  enlacesVisiblesPorRol,
  puedeVerAccesoNav,
  requiereDesplegable,
  rutaMasEspecifica,
  type AccesoNav,
} from "./nav-match";

/**
 * Estructura del menú, compartida por la barra de escritorio y el panel móvil.
 * Seis entradas para el administrador (cinco para soporte, que no ve
 * Administración). El logo y «Inicio» llevan al dashboard /inicio.
 */
type NavEnlace = { href: string; label: string; icon: LucideIcon; soloAdmin?: boolean; acceso?: AccesoNav };
type NavSeccion = { titulo?: string; enlaces: NavEnlace[] };
type NavEntrada =
  | { tipo: "enlace"; id: string; label: string; href: string; icon: LucideIcon; activo: string[] }
  | {
      tipo: "menu";
      id: string;
      label: string;
      icon: LucideIcon;
      activo: string[];
      /** Una columna por elemento; más de una se dibuja como panel ancho. */
      columnas: NavSeccion[][];
      acceso: AccesoNav;
    };

const NAV_ENTRADAS: NavEntrada[] = [
  { tipo: "enlace", id: "inicio", label: "Inicio", href: "/inicio", icon: Home, activo: ["/inicio"] },
  {
    tipo: "menu",
    id: "tickets",
    label: "Tickets",
    icon: Columns3,
    activo: ["/tablero", "/historial"],
    acceso: "todos",
    columnas: [[{ enlaces: [
      { href: "/tablero", label: "Tablero", icon: Columns3 },
      { href: "/historial", label: "Historial de tickets", icon: History },
    ] }]],
  },
  {
    tipo: "menu",
    id: "laboratorios",
    label: "Laboratorios y equipos",
    icon: Building2,
    activo: ["/laboratorios", "/buscador-equipos", "/historial-equipos", "/equipos"],
    acceso: "todos",
    columnas: [[{ enlaces: [
      { href: "/laboratorios/vista", label: "Vista de laboratorios", icon: LayoutGrid },
      { href: "/buscador-equipos", label: "Buscador de equipos", icon: Search },
      { href: "/historial-equipos", label: "Historial de equipos con fallas", icon: History },
    ] }]],
  },
  {
    tipo: "menu",
    id: "mantenciones",
    label: "Mantenciones",
    icon: Wrench,
    activo: [],
    acceso: "mantenciones",
    columnas: [[
      { titulo: "Trabajo programado", enlaces: [
        { href: "/mantenciones/programadas", label: "Mantenciones programadas", icon: CalendarClock },
        { href: "/mantenciones/programadas/nueva", label: "Nueva mantención programada", icon: CalendarPlus, soloAdmin: true },
      ] },
      { titulo: "Registro", enlaces: [
        { href: "/mantenciones/nueva", label: "Registrar trabajo realizado", icon: Wrench },
      ] },
    ]],
  },
  {
    tipo: "menu",
    id: "estadisticas",
    label: "Estadísticas",
    icon: BarChart3,
    activo: [],
    acceso: "todos",
    columnas: [[{ enlaces: [
      { href: "/estadisticas", label: "Resumen general", icon: BarChart3 },
      { href: "/mantenciones", label: "Mantenciones", icon: Wrench, acceso: "mantenciones" },
    ] }]],
  },
  {
    tipo: "menu",
    id: "administracion",
    label: "Administración",
    icon: Settings,
    activo: ["/admin"],
    acceso: "admin",
    columnas: [
      [
        { titulo: "Personas y accesos", enlaces: [
          { href: "/admin/usuarios", label: "Usuarios", icon: Users },
          { href: "/admin/credenciales", label: "Credenciales de laboratorios", icon: IdCard },
        ] },
        { titulo: "Comunicación", enlaces: [
          { href: "/admin/plantillas", label: "Plantillas de reportes", icon: FileText },
          { href: "/admin/plantillas-correo", label: "Plantillas de correo", icon: Mail },
        ] },
      ],
      [
        { titulo: "Espacios y equipos", enlaces: [
          { href: "/admin/pisos", label: "Pisos", icon: Layers },
          { href: "/admin/laboratorios/gestion", label: "Laboratorios", icon: Building2 },
          { href: "/admin/laboratorios", label: "Laboratorios por piso", icon: LayoutGrid },
          { href: "/admin/equipos", label: "Gestión de equipos", icon: Computer },
        ] },
        { titulo: "Catálogos", enlaces: [
          { href: "/admin/equipos/catalogo", label: "Catálogo de equipos", icon: Boxes },
          { href: "/admin/tipos-falla", label: "Tipos de falla", icon: ListChecks },
          { href: "/admin/categorias-mantencion", label: "Categorías de mantención", icon: Tags },
        ] },
        { titulo: "Sistema", enlaces: [
          { href: "/admin/auditoria", label: "Auditoría", icon: ScrollText },
        ] },
      ],
    ],
  },
];

export default function Navbar() {
  const { data: session, status } = useSession();
  const pathname = usePathname();
  const { theme, toggleTheme } = useTheme();
  const branding = useBranding();
  const sessionName = session?.user?.name || "Usuario";
  const [displayName, setDisplayName] = useState(sessionName);

  useEffect(() => setDisplayName(sessionName), [sessionName]);
  useEffect(() => {
    const actualizarNombre = (event: Event) => {
      const nombre = (event as CustomEvent<string>).detail;
      if (nombre) setDisplayName(nombre);
    };
    window.addEventListener("perfil:nombre-actualizado", actualizarNombre);
    return () => window.removeEventListener("perfil:nombre-actualizado", actualizarNombre);
  }, []);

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

  // Hasta que next-auth responde no se sabe el rol: sin esto, «Mantenciones» y
  // «Administración» aparecían de golpe y desplazaban la barra. Mientras carga
  // el menú conserva su lugar pero no se ve.
  const cargandoSesion = status === "loading";
  const rol = (session?.user as { rol?: string } | undefined)?.rol;
  const entradasVisibles = NAV_ENTRADAS.filter((e) => e.tipo === "enlace" || puedeVerAccesoNav(e.acceso, rol));
  const rutasDeEntrada = (e: NavEntrada) => e.tipo === "menu"
    ? [...e.activo, ...e.columnas.flat(2).flatMap((seccion) => enlacesVisiblesPorRol(seccion.enlaces, rol).map((l) => l.href))]
    : [...e.activo, e.href];
  const todasLasRutas = entradasVisibles.flatMap(rutasDeEntrada);
  const rutaActiva = rutaMasEspecifica(pathname, todasLasRutas);
  const entradaActiva = (e: NavEntrada) => rutasDeEntrada(e).includes(rutaActiva ?? "");
  const enlaceActivo = (enlaces: NavEnlace[], href: string) =>
    rutaMasEspecifica(pathname, enlaces.map((l) => l.href)) === href;
  const enlacesVisibles = (seccion: NavSeccion) => enlacesVisiblesPorRol(seccion.enlaces, rol);
  const enlacesDeMenu = (entrada: Extract<NavEntrada, { tipo: "menu" }>) =>
    entrada.columnas.flat(2).flatMap((seccion) =>
      cargandoSesion && entrada.id === "estadisticas"
        ? enlacesVisiblesPorRol(seccion.enlaces, "ADMIN")
        : enlacesVisiblesPorRol(seccion.enlaces, rol)
    );

  return (
    <>
      {/* NAVBAR SUPERIOR */}
      <nav className="bg-[var(--theme-navbar-bg)] fixed inset-x-0 top-0 z-30 h-16 border-b border-gray-200 shadow-none dark:border-zinc-700">
        <div className="max-w-screen-xl h-full flex flex-wrap items-center justify-between mx-auto px-4">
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
                  {displayName}
                </span>
                <span className="block text-sm text-gray-500 dark:text-gray-400 truncate">
                  {session?.user?.email || "Sin email"}
                </span>
              </div>
              <ul className="py-2" aria-labelledby="dropdownUserButton">
                <li>
                  <a href="/perfil" className="block px-4 py-2 text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-zinc-600">Mi perfil</a>
                </li>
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
            <ul className={`flex flex-col p-4 md:p-0 mt-4 font-medium border border-[var(--brand-accent)] rounded-lg bg-[var(--brand-accent)] md:space-x-3 lg:space-x-5 rtl:space-x-reverse md:flex-row md:mt-0 md:border-0 md:bg-transparent ${cargandoSesion ? "invisible" : ""}`}>
              {entradasVisibles.map((entrada) => {
                const Icono = entrada.icon;
                const activa = entradaActiva(entrada);
                const claseBase =
                  "flex items-center gap-1.5 py-2 px-3 text-[var(--theme-navbar-text)] rounded md:p-0 hover:text-gray-200 transition-colors";
                if (entrada.tipo === "enlace") {
                  return (
                    <li key={entrada.id}>
                      <a href={entrada.href} className={`${claseBase} ${activa ? "font-semibold" : ""}`}>
                        <Icono className="w-4 h-4" />
                        {entrada.label}
                      </a>
                    </li>
                  );
                }
                const enlacesMenu = enlacesDeMenu(entrada);
                if (!requiereDesplegable(enlacesMenu.length)) {
                  const destino = enlacesMenu[0];
                  return destino ? (
                    <li key={entrada.id}>
                      <a href={destino.href} className={`${claseBase} ${entrada.id === "estadisticas" ? "min-w-[9rem]" : ""} ${activa ? "font-semibold" : ""}`}>
                        <Icono className="w-4 h-4" />
                        {entrada.label}
                      </a>
                    </li>
                  ) : null;
                }
                const ancho = entrada.columnas.length > 1;
                return (
                  <li key={entrada.id} className="relative">
                    <button
                      id={`dropdown-${entrada.id}`}
                      data-dropdown-toggle={`dropdownMenu-${entrada.id}`}
                      data-dropdown-placement={entrada.acceso === "admin" ? "bottom-end" : "bottom-start"}
                      className={`${claseBase} justify-between w-full ${entrada.id === "estadisticas" ? "min-w-[9rem]" : ""} ${activa ? "font-semibold" : ""}`}
                      type="button"
                    >
                      <Icono className="w-4 h-4" />
                      {entrada.label}
                      <svg className="w-3.5 h-3.5 ml-1" aria-hidden="true" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 10 6">
                        <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="m1 1 4 4 4-4" />
                      </svg>
                    </button>
                    <div
                      id={`dropdownMenu-${entrada.id}`}
                      className={`z-50 hidden bg-white dark:bg-zinc-700 rounded-lg shadow-lg ${ancho ? "w-[34rem]" : "w-64"}`}
                    >
                      <div className={ancho ? "grid grid-cols-2 gap-x-2 p-2" : ""}>
                        {entrada.columnas.map((columna, c) => (
                          <div key={c} className="py-1 text-sm text-gray-700 dark:text-gray-200">
                            {columna.map((seccion, sIdx) => {
                              const enlaces = enlacesVisibles(seccion);
                              if (enlaces.length === 0) return null;
                              return (
                                <div key={sIdx} className={sIdx > 0 ? "mt-1 border-t border-gray-100 pt-1 dark:border-zinc-600" : ""}>
                                  {seccion.titulo && (
                                    <p className="px-4 pt-2 pb-1 text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
                                      {seccion.titulo}
                                    </p>
                                  )}
                                  <ul>
                                    {enlaces.map((enlace) => {
                                      const IconoEnlace = enlace.icon;
                                      return (
                                        <li key={enlace.href}>
                                          <a
                                            href={enlace.href}
                                            className={`flex items-center gap-2 rounded-lg px-4 py-2.5 hover:bg-gray-100 dark:hover:bg-zinc-600 transition-colors ${
                                              enlaceActivo(entrada.columnas.flat(2).flatMap((s) => enlacesVisibles(s)), enlace.href) ? "font-semibold" : ""
                                            }`}
                                          >
                                            <IconoEnlace className="w-4 h-4" />
                                            {enlace.label}
                                          </a>
                                        </li>
                                      );
                                    })}
                                  </ul>
                                </div>
                              );
                            })}
                          </div>
                        ))}
                      </div>
                    </div>
                  </li>
                );
              })}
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
          <ul className={`space-y-1 text-[var(--theme-navbar-text)] font-medium ${cargandoSesion ? "invisible" : ""}`}>
            {entradasVisibles.map((entrada) => {
              const Icono = entrada.icon;
              const activa = entradaActiva(entrada);
              if (entrada.tipo === "enlace") {
                return (
                  <li key={entrada.id}>
                    <a
                      href={entrada.href}
                      className={`flex items-center gap-2 py-2.5 px-3 rounded-lg transition-colors ${
                        activa ? "bg-[var(--theme-navbar-active)]/90" : "hover:bg-[var(--brand-accent)]/80"
                      }`}
                    >
                      <Icono className="w-4 h-4" />
                      {entrada.label}
                    </a>
                  </li>
                );
              }
              const enlacesMenu = enlacesDeMenu(entrada);
              if (!requiereDesplegable(enlacesMenu.length)) {
                const destino = enlacesMenu[0];
                return destino ? (
                  <li key={entrada.id}>
                    <a
                      href={destino.href}
                      className={`flex items-center gap-2 py-2.5 px-3 rounded-lg transition-colors ${
                        activa ? "bg-[var(--theme-navbar-active)]/90" : "hover:bg-[var(--brand-accent)]/80"
                      }`}
                    >
                      <Icono className="w-4 h-4" />
                      {entrada.label}
                    </a>
                  </li>
                ) : null;
              }
              return (
                <li key={entrada.id}>
                  <button
                    id={`dropdown-${entrada.id}-mobile`}
                    data-dropdown-toggle={`dropdownMenu-${entrada.id}-mobile`}
                    className={`flex items-center gap-2 justify-between w-full py-2.5 px-3 rounded-lg transition-colors ${
                      activa ? "bg-[var(--theme-navbar-active)]/90" : "hover:bg-[var(--brand-accent)]/80"
                    }`}
                    type="button"
                  >
                    <div className="flex items-center gap-2">
                      <Icono className="w-4 h-4" />
                      <span>{entrada.label}</span>
                    </div>
                    <svg className="w-4 h-4" aria-hidden="true" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 10 6">
                      <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="m1 1 4 4 4-4" />
                    </svg>
                  </button>
                  <div
                    id={`dropdownMenu-${entrada.id}-mobile`}
                    className="hidden mt-2 rounded-lg border border-[var(--brand-accent)]/30 bg-white/95 p-2 shadow-lg text-gray-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-gray-100"
                  >
                    {entrada.columnas.flat().map((seccion, sIdx) => {
                      const enlaces = enlacesVisibles(seccion);
                      if (enlaces.length === 0) return null;
                      return (
                        <div key={sIdx} className={sIdx > 0 ? "mt-1 border-t border-gray-100 pt-1 dark:border-zinc-700" : ""}>
                          {seccion.titulo && (
                            <p className="px-3 pt-2 pb-1 text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
                              {seccion.titulo}
                            </p>
                          )}
                          <ul className="space-y-1">
                            {enlaces.map((enlace) => {
                              const IconoEnlace = enlace.icon;
                              return (
                                <li key={enlace.href}>
                                  <a
                                    href={enlace.href}
                                    className={`flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-gray-100 dark:hover:bg-zinc-700 transition-colors ${
                                      enlaceActivo(entrada.columnas.flat(2).flatMap((s) => enlacesVisibles(s)), enlace.href) ? "font-semibold" : ""
                                    }`}
                                  >
                                    <IconoEnlace className="w-4 h-4" />
                                    {enlace.label}
                                  </a>
                                </li>
                              );
                            })}
                          </ul>
                        </div>
                      );
                    })}
                  </div>
                </li>
              );
            })}
          </ul>
        </nav>
      </div>
    </>
  );
}
