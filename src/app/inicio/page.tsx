"use client";

import { useState } from "react";
import MapaPisos from "./components/MapaPisos";
import ListaFallas from "./components/ListaFallas";

export default function InicioPage() {
  const [showDrawer, setShowDrawer] = useState(false);

  return (
    <div className="min-h-screen bg-slate-100">
      {/* HEADER */}
      <header className="container mx-auto px-4 py-6 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold">Mapa de Laboratorios</h2>
          <p className="text-gray-600">
            Selecciona un laboratorio o casilla para ver su información.
          </p>
        </div>

        {/* Leyenda de estados */}
        <div className="flex gap-4 text-sm text-gray-600">
          <span className="flex items-center gap-1">
            <span className="w-3 h-3 rounded-full bg-green-600"></span>
            OK
          </span>
          <span className="flex items-center gap-1">
            <span className="w-3 h-3 rounded-full bg-yellow-500"></span>
            Atención
          </span>
          <span className="flex items-center gap-1">
            <span className="w-3 h-3 rounded-full bg-red-600"></span>
            Crítico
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

          {/* Columna derecha → lista de fallas */}
          <div className="hidden md:block bg-white rounded-xl shadow p-4">
            <h3 className="font-semibold mb-4">Fallas recientes</h3>
            <ListaFallas />
          </div>
        </div>
      </main>

      {/* Botón flotante para abrir Drawer en móvil */}
      <button
        onClick={() => setShowDrawer(true)}
        className="md:hidden fixed bottom-4 right-4 bg-red-700 text-white px-4 py-2 rounded-lg shadow-lg"
      >
        Fallas recientes
      </button>

      {/* Drawer lateral (móvil) */}
      {showDrawer && (
        <div className="fixed inset-0 z-50 flex">
          <div className="bg-white w-80 h-full shadow-lg p-4">
            <div className="flex justify-between items-center mb-4">
              <h5 className="text-lg font-semibold">Fallas recientes</h5>
              <button
                onClick={() => setShowDrawer(false)}
                className="text-gray-500 hover:text-black"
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
    </div>
  );
}
