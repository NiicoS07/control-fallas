"use client";

import MapaPisos from "./components/MapaPisos";
import ListaFallas from "./components/ListaFallas";

export default function InicioPage() {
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
          <div className="md:col-span-2 space-y-4">
            <MapaPisos />
          </div>

          {/* Columna derecha → lista de fallas */}
          <div className="space-y-4">
            <h2 className="text-lg font-semibold">Fallas recientes</h2>
            <p className="text-gray-600 text-sm">
              Selecciona una falla existente para ver su detalle.
            </p>
            <ListaFallas />
          </div>
        </div>
      </main>
    </div>
  );
}
