"use client";

import { useEffect } from "react";
import "flowbite";
import Image from "next/image";

export default function Navbar() {
  useEffect(() => {
    // Flowbite inicializa automáticamente dropdowns, modales, tooltips, etc.
  }, []);

  return (
    <nav className="bg-red-700 fixed w-full z-20 top-0 start-0 border-b border-red-800 shadow">
      <div className="max-w-screen-xl flex flex-wrap items-center justify-between mx-auto p-4">
        {/* LOGO */}
        <a href="/inicio" className="flex items-center space-x-3 rtl:space-x-reverse">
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
            Perfil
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
              <span className="block text-sm text-gray-900">Usuario Demo</span>
              <span className="block text-sm text-gray-500 truncate">usuario@inacap.cl</span>
            </div>
            <ul className="py-2" aria-labelledby="dropdownUserButton">
              <li>
                <a href="#" className="block px-4 py-2 text-sm text-gray-700 hover:bg-gray-100">
                  Cambiar contraseña
                </a>
              </li>
              <li>
                <hr className="border-gray-200 my-1" />
              </li>
              <li>
                <a href="#" className="block px-4 py-2 text-sm text-gray-700 hover:bg-gray-100">
                  Cerrar sesión
                </a>
              </li>
            </ul>
          </div>
        </div>

        {/* LINKS */}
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
            <li>
              <a
                href="/admin/laboratorios"
                className="block py-2 px-3 text-white rounded md:p-0 hover:text-gray-200"
              >
                Laboratorios
              </a>
            </li>
          </ul>
        </div>
      </div>
    </nav>
  );
}
