"use client";

import { useState } from "react";
import MiDia from "./components/MiDia";
import MapaPisos from "./components/MapaPisos";
import ListaFallas from "./components/ListaFallas";

export default function InicioPage() {
  const [showDrawer, setShowDrawer] = useState(false);

  return (
    <MiDia mapa={<div className="rounded-3xl min-h-screen bg-slate-100 dark:bg-zinc-950 text-gray-900 dark:text-gray-100">
      {/* HEADER */}
      <header className="container mx-auto px-4 py-6 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-gray-900 dark:text-gray-100">Mapa de Laboratorios</h2>
          <p className="text-gray-600 dark:text-gray-300">
            Selecciona un laboratorio o casilla para ver su información.
          </p>
        </div>

        {/* Leyenda de estados */}
        <div className="flex gap-4 text-sm text-gray-600 dark:text-gray-300">
          <span className="flex items-center gap-1">
            <span className="w-3 h-3 rounded-full bg-green-600"></span>
            OK
          </span>
          <span className="flex items-center gap-1">
            <span className="w-3 h-3 rounded-full bg-yellow-500"></span>
            Reparación
          </span>
          <span className="flex items-center gap-1">
            <span className="w-3 h-3 rounded-full bg-teal-500"></span>
            Reparado
          </span>
          <span className="flex items-center gap-1">
            <span className="w-3 h-3 rounded-full bg-red-600"></span>
            Falla Reportada
          </span>
        </div>
      </header>

      {/* CONTENIDO PRINCIPAL */}
      <main className="container mx-auto px-4 pb-10">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {/* Columna izquierda → mapa */}
          <div className="md:col-span-2 space-y-6">
            <MapaPisos />
          </div>

          {/* Columna derecha → fallas y trabajo planificado */}
          <div className="hidden space-y-4 md:block">
            <ListaFallas />
          </div>
        </div>
      </main>

      {/* Botón flotante para abrir Drawer en móvil */}
      <button
        onClick={() => setShowDrawer(true)}
        className="md:hidden fixed bottom-4 right-4 bg-[var(--theme-button-primary-bg)] text-[var(--theme-button-primary-text)] px-4 py-2 rounded-lg shadow-lg"
      >
        Ver tickets
      </button>

      {/* Drawer lateral (móvil) */}
      {showDrawer && (
        <div className="fixed inset-0 z-50 flex">
          <div className="h-full w-80 overflow-y-auto border-r border-red-100 bg-white p-4 shadow-lg dark:border-zinc-800 dark:bg-zinc-900 dark:text-gray-100">
            <div className="flex justify-between items-center mb-4">
              <h5 className="text-lg font-semibold text-gray-900 dark:text-gray-100">Tickets recientes</h5>
              <button
                onClick={() => setShowDrawer(false)}
                className="text-gray-500 hover:text-black dark:text-gray-300 dark:hover:text-white"
              >
                ✕
              </button>
            </div>
            <ListaFallas />
          </div>
          <div
            className="flex-1 bg-black/40"
            onClick={() => setShowDrawer(false)}
          ></div>
        </div>
      )}
    </div>} />
  );
}
