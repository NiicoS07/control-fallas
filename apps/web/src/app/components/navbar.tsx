"use client";

import { useEffect } from "react";
import { useSession, signOut } from "next-auth/react";
import Image from "next/image";

export default function Navbar() {
  const { data: session, status } = useSession();

  useEffect(() => {
    // Inicializar Flowbite dinámicamente
    if (typeof window !== 'undefined') {
      import('flowbite').then((flowbite) => {
        flowbite.initFlowbite();
      });
    }
  }, [session]); // Reinicializar cuando cambia la sesión

  const handleSignOut = async () => {
    await signOut({ callbackUrl: "/auth/login" });
  };

  return (
    <>
      {/* NAVBAR SUPERIOR */}
      <nav className="bg-red-700 fixed w-full z-30 top-0 start-0 border-b border-red-800 shadow">
        <div className="max-w-screen-xl flex flex-wrap items-center justify-between mx-auto p-4">
          {/* BOTÓN MENU (solo móvil) */}
          <button
            data-drawer-target="mobile-menu"
            data-drawer-show="mobile-menu"
            aria-controls="mobile-menu"
            type="button"
            className="inline-flex items-center p-2 w-10 h-10 justify-center text-white rounded-lg md:hidden hover:bg-red-800 focus:outline-none focus:ring-2 focus:ring-gray-200"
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
            <Image
              src="/logos/logo_inacap_v2.png"
              alt="Logo Inacap"
              width={512}
              height={512}
              className="h-8 w-auto"
            />
          </a>

          {/* PERFIL CON DROPDOWN */}
          <div className="flex md:order-2 space-x-3 md:space-x-0 rtl:space-x-reverse">
            <button
              id="dropdownUserButton"
              data-dropdown-toggle="dropdownUser"
              className="flex items-center text-sm bg-white text-red-700 font-semibold rounded-lg px-4 py-2 hover:bg-gray-100 focus:ring-4 focus:ring-gray-300"
              type="button"
            >
              {status === "loading" ? "..." : session?.user?.name || "Perfil"}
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
              className="z-50 hidden my-4 text-base list-none bg-white divide-y divide-gray-100 rounded-lg shadow w-44"
            >
              <div className="px-4 py-3">
                <span className="block text-sm text-gray-900 font-medium">
                  {session?.user?.name || "Usuario"}
                </span>
                <span className="block text-sm text-gray-500 truncate">
                  {session?.user?.email || "Sin email"}
                </span>
              </div>
              <ul className="py-2" aria-labelledby="dropdownUserButton">
                <li>
                  <a
                    href="/perfil/cambiar-contrasena"
                    className="block px-4 py-2 text-sm text-gray-700 hover:bg-gray-100"
                  >
                    Cambiar contraseña
                  </a>
                </li>
                <li>
                  <hr className="border-gray-200 my-1" />
                </li>
                <li>
                  <button
                    onClick={handleSignOut}
                    className="block w-full text-left px-4 py-2 text-sm text-red-600 hover:bg-gray-100 font-medium"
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
            <ul className="flex flex-col p-4 md:p-0 mt-4 font-semibold border border-red-600 rounded-lg bg-red-600 md:space-x-8 rtl:space-x-reverse md:flex-row md:mt-0 md:border-0 md:bg-transparent">
              <li>
                <a
                  href="/inicio"
                  className="block py-2 px-3 text-white rounded md:p-0 hover:text-gray-200"
                >
                  Inicio
                </a>
              </li>
              <li>
                <a
                  href="/historial"
                  className="block py-2 px-3 text-white rounded md:p-0 hover:text-gray-200"
                >
                  Historial
                </a>
              </li>
              <li>
                <a
                  href="/alertas"
                  className="block py-2 px-3 text-white rounded md:p-0 hover:text-gray-200"
                >
                  Alertas
                </a>
              </li>
              <li>
                <a
                  href="/admin/pisos"
                  className="block py-2 px-3 text-white rounded md:p-0 hover:text-gray-200"
                >
                  Pisos
                </a>
              </li>
              <li className="relative">
                <button
                  id="dropdownLaboratorios"
                  data-dropdown-toggle="dropdownMenuLaboratorios"
                  className="flex items-center justify-between w-full py-2 px-3 text-white rounded md:p-0 hover:text-gray-200"
                >
                  Laboratorios
                  <svg
                    className="w-4 h-4 ml-1"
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
                <div
                  id="dropdownMenuLaboratorios"
                  className="z-50 hidden bg-white divide-y divide-gray-100 rounded-lg shadow w-44"
                >
                  <ul className="py-2 text-sm text-gray-700">
                    <li>
                      <a
                        href="/admin/laboratorios"
                        className="block px-4 py-2 hover:bg-gray-100"
                      >
                        Gestionar
                      </a>
                    </li>
                    <li>
                      <a
                        href="/laboratorios/vista"
                        className="block px-4 py-2 hover:bg-gray-100"
                      >
                        Ver Layouts
                      </a>
                    </li>
                  </ul>
                </div>
              </li>
              <li className="relative">
                <button
                  id="dropdownAulas"
                  data-dropdown-toggle="dropdownMenuAulas"
                  className="flex items-center justify-between w-full py-2 px-3 text-white rounded md:p-0 hover:text-gray-200"
                >
                  Aulas
                  <svg
                    className="w-4 h-4 ml-1"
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
                <div
                  id="dropdownMenuAulas"
                  className="z-50 hidden bg-white divide-y divide-gray-100 rounded-lg shadow w-44"
                >
                  <ul className="py-2 text-sm text-gray-700">
                    <li>
                      <a
                        href="/admin/aulas"
                        className="block px-4 py-2 hover:bg-gray-100"
                      >
                        Gestionar
                      </a>
                    </li>
                    <li>
                      <a
                        href="/aulas/vista"
                        className="block px-4 py-2 hover:bg-gray-100"
                      >
                        Ver Layouts
                      </a>
                    </li>
                  </ul>
                </div>
              </li>
              <li>
                <a
                  href="/admin/equipos"
                  className="block py-2 px-3 text-white rounded md:p-0 hover:text-gray-200"
                >
                  Gestión de Equipos
                </a>
              </li>
              {session?.user && (session.user as any).rol === "ADMIN" && (
                <li className="relative">
                  <button
                    id="dropdownGestion"
                    data-dropdown-toggle="dropdownMenuGestion"
                    className="flex items-center justify-between w-full py-2 px-3 text-white rounded md:p-0 hover:text-gray-200"
                  >
                    Gestión
                    <svg
                      className="w-4 h-4 ml-1"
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
                  <div
                    id="dropdownMenuGestion"
                    className="z-50 hidden bg-white divide-y divide-gray-100 rounded-lg shadow w-56"
                  >
                    <ul className="py-2 text-sm text-gray-700">
                      <li>
                        <a
                          href="/admin/usuarios"
                          className="block px-4 py-2 hover:bg-gray-100"
                        >
                          Usuarios (Admin/Soporte)
                        </a>
                      </li>
                      <li>
                        <a
                          href="/admin/credenciales"
                          className="block px-4 py-2 hover:bg-gray-100"
                        >
                          Credenciales Docente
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
        className="fixed top-0 left-0 z-40 w-72 h-screen transition-transform -translate-x-full bg-red-700 shadow-xl overflow-y-auto"
        tabIndex={-1}
        aria-labelledby="drawer-label"
      >
        <div className="flex items-center justify-between p-4 border-b border-red-800">
          <div className="text-white font-semibold text-lg">
            Menú
          </div>
          <button
            data-drawer-hide="mobile-menu"
            aria-controls="mobile-menu"
            className="text-white hover:bg-red-800 rounded-lg p-2 transition-colors"
          >
            <svg
              className="w-5 h-5"
              xmlns="http://www.w3.org/2000/svg"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M6 18L18 6M6 6l12 12"
              />
            </svg>
          </button>
        </div>

        <nav className="p-4">
          <ul className="space-y-1 text-white font-medium">
            <li>
              <a
                href="/inicio"
                className="flex items-center py-2.5 px-3 rounded-lg hover:bg-red-800 transition-colors"
              >
                Inicio
              </a>
            </li>
            <li>
              <a
                href="/historial"
                className="flex items-center py-2.5 px-3 rounded-lg hover:bg-red-800 transition-colors"
              >
                Historial
              </a>
            </li>
            <li>
              <a
                href="/alertas"
                className="flex items-center py-2.5 px-3 rounded-lg hover:bg-red-800 transition-colors"
              >
                Alertas
              </a>
            </li>
            <li>
              <a
                href="/admin/pisos"
                className="flex items-center py-2.5 px-3 rounded-lg hover:bg-red-800 transition-colors"
              >
                Pisos
              </a>
            </li>

            <li className="pt-2">
              <button
                id="dropdownLaboratoriosMobile"
                data-dropdown-toggle="dropdownMenuLaboratoriosMobile"
                className="flex items-center justify-between w-full py-2.5 px-3 rounded-lg hover:bg-red-800 transition-colors"
              >
                <span>Laboratorios</span>
                <svg
                  className="w-4 h-4"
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
              <div
                id="dropdownMenuLaboratoriosMobile"
                className="hidden mt-1"
              >
                <ul className="pl-4 space-y-1">
                  <li>
                    <a
                      href="/admin/laboratorios"
                      className="flex items-center py-2 px-3 rounded-lg hover:bg-red-800 transition-colors text-sm"
                    >
                      Gestionar
                    </a>
                  </li>
                  <li>
                    <a
                      href="/laboratorios/vista"
                      className="flex items-center py-2 px-3 rounded-lg hover:bg-red-800 transition-colors text-sm"
                    >
                      Ver Layouts
                    </a>
                  </li>
                </ul>
              </div>
            </li>

            <li>
              <button
                id="dropdownAulasMobile"
                data-dropdown-toggle="dropdownMenuAulasMobile"
                className="flex items-center justify-between w-full py-2.5 px-3 rounded-lg hover:bg-red-800 transition-colors"
              >
                <span>Aulas</span>
                <svg
                  className="w-4 h-4"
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
              <div
                id="dropdownMenuAulasMobile"
                className="hidden mt-1"
              >
                <ul className="pl-4 space-y-1">
                  <li>
                    <a
                      href="/admin/aulas"
                      className="flex items-center py-2 px-3 rounded-lg hover:bg-red-800 transition-colors text-sm"
                    >
                      Gestionar
                    </a>
                  </li>
                  <li>
                    <a
                      href="/aulas/vista"
                      className="flex items-center py-2 px-3 rounded-lg hover:bg-red-800 transition-colors text-sm"
                    >
                      Ver Layouts
                    </a>
                  </li>
                </ul>
              </div>
            </li>

            <li className="pt-2">
              <a
                href="/admin/equipos"
                className="flex items-center py-2.5 px-3 rounded-lg hover:bg-red-800 transition-colors"
              >
                Gestión de Equipos
              </a>
            </li>

            {session?.user && (session.user as any).rol === "ADMIN" && (
              <li>
                <button
                  id="dropdownGestionMobile"
                  data-dropdown-toggle="dropdownMenuGestionMobile"
                  className="flex items-center justify-between w-full py-2.5 px-3 rounded-lg hover:bg-red-800 transition-colors"
                >
                  Gestión
                  <svg
                    className="w-4 h-4 ml-1"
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
                <div
                  id="dropdownMenuGestionMobile"
                  className="hidden mt-1"
                >
                  <ul className="pl-4 space-y-1">
                    <li>
                      <a
                        href="/admin/usuarios"
                        className="flex items-center py-2 px-3 rounded-lg hover:bg-red-800 transition-colors text-sm"
                      >
                        Usuarios (Admin/Soporte)
                      </a>
                    </li>
                    <li>
                      <a
                        href="/admin/credenciales"
                        className="flex items-center py-2 px-3 rounded-lg hover:bg-red-800 transition-colors text-sm"
                      >
                        Credenciales Docente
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
