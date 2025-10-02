"use client";

import { useState } from "react";

type Estado = "ok" | "warn" | "down";

interface Casilla {
  id?: number;
  estado?: Estado;
  sala?: string;
  issues?: string[];
  label?: string;
}

type Fila = Casilla[];
type Plano = Fila[];

export default function InicioPage() {
  const [selected, setSelected] = useState<Casilla | null>(null);
  const [showDrawer, setShowDrawer] = useState(false);

  // Piso 5 (10 puestos)
  const piso5: Plano = [
    [
      { id: 1, estado: "ok" },
      { id: 2, estado: "ok" },
      {
        id: 3,
        estado: "warn",
        issues: ["Teclado intermitente"],
        sala: "Lab 501",
      },
      { id: 4, estado: "ok" },
      { id: 5, estado: "ok" },
    ],
    [
      { id: 6, estado: "ok" },
      { id: 7, estado: "ok" },
      { id: 8, estado: "ok" },
      { id: 9, estado: "ok" },
      { id: 10, estado: "ok" },
    ],
  ];

  // Piso 4 (9 puestos + soporte)
  const piso4: Plano = [
    [
      { id: 1, estado: "ok" },
      { id: 2, estado: "ok" },
      { id: 3, estado: "ok" },
      { id: 4, estado: "ok" },
      { label: "Soporte" },
    ],
    [
      { id: 5, estado: "ok" },
      { id: 6, estado: "warn", issues: ["Bloqueo de acceso"], sala: "Lab 407" },
      {
        id: 7,
        estado: "down",
        issues: [
          "PC_01: Falla de teclado",
          "PC_08: Bloqueo de acceso",
          "Proyector: No prende",
        ],
        sala: "Lab 407",
      },
      { id: 8, estado: "ok" },
      { id: 9, estado: "ok" },
    ],
  ];

  // Falla recientes (lista derecha)
  const fallas: Casilla[] = [
    {
      id: 101,
      estado: "warn" as Estado,
      sala: "Lab 501",
      issues: ["Teclado intermitente"],
    },
    {
      id: 102,
      estado: "down" as Estado,
      sala: "Lab 407",
      issues: ["Proyector no prende"],
    },
    {
      id: 103,
      estado: "warn" as Estado,
      sala: "Lab 407",
      issues: ["Bloqueo de acceso"],
    },
  ];

  function abrirReporte(c: Casilla) {
    if (c.id) setSelected(c);
  }

  function renderPlano(plano: Plano) {
    return (
      <div className="mx-auto max-w-lg space-y-3">
        {plano.map((fila, rowIndex) => (
          <div key={rowIndex} className="flex gap-3 justify-center">
            {fila.map((c, colIndex) =>
              c.id ? (
                <button
                  key={colIndex}
                  onClick={() => abrirReporte(c)}
                  className={`w-14 h-14 sm:w-16 sm:h-16 lg:w-20 lg:h-20 
                    rounded-lg font-semibold border flex items-center justify-center
                    text-sm sm:text-base lg:text-lg
                    ${
                      c.estado === "ok"
                        ? "bg-green-50 border-green-300 text-green-700"
                        : ""
                    }
                    ${
                      c.estado === "warn"
                        ? "bg-yellow-50 border-yellow-300 text-yellow-800"
                        : ""
                    }
                    ${
                      c.estado === "down"
                        ? "bg-red-50 border-red-300 text-red-800"
                        : ""
                    }
                    ${selected?.id === c.id ? "ring-2 ring-red-600" : ""}`}>
                  {c.id}
                </button>
              ) : (
                <div
                  key={colIndex}
                  className="w-14 h-14 sm:w-16 sm:h-16 lg:w-20 lg:h-20 
                        rounded-lg font-semibold border flex items-center justify-center
                       bg-gray-50 border-gray-300 text-gray-600
                        text-xs sm:text-sm lg:text-base">
                  {c.label || ""}
                </div>
              )
            )}
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-100">
      {/* HEADER */}
      <header className="container mx-auto px-4 py-6 flex items-center justify-between">
        <div>
          <h2 className="text-xl font-semibold">Mapa de Laboratorios</h2>
          <p className="text-gray-600">
            Selecciona un puesto para ver su reporte.
          </p>
        </div>
        <div className="flex gap-4 text-sm text-gray-600">
          <span className="flex items-center gap-1">
            <span className="w-3 h-3 rounded-full bg-green-600"></span>OK
          </span>
          <span className="flex items-center gap-1">
            <span className="w-3 h-3 rounded-full bg-yellow-500"></span>Atención
          </span>
          <span className="flex items-center gap-1">
            <span className="w-3 h-3 rounded-full bg-red-600"></span>Crítico
          </span>
        </div>
      </header>

      {/* LAYOUT PRINCIPAL */}
      <main className="container mx-auto px-4 pb-10">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {/* Columna izquierda → mapas */}
          <div className="md:col-span-2 space-y-6">
            <section className="bg-white rounded-xl shadow p-4">
              <div className="flex items-center justify-between mb-4">
                <h3 className="font-semibold">Piso 5</h3>
                <span className="text-sm bg-gray-100 px-2 py-1 rounded">
                  10 puestos
                </span>
              </div>
              {renderPlano(piso5)}
            </section>

            <section className="bg-white rounded-xl shadow p-4">
              <div className="flex items-center justify-between mb-4">
                <h3 className="font-semibold">Piso 4</h3>
                <span className="text-sm bg-gray-100 px-2 py-1 rounded">
                  9 puestos + soporte
                </span>
              </div>
              {renderPlano(piso4)}
            </section>
          </div>

          {/* Columna derecha → lista fallas */}
          <div className="hidden md:block bg-white rounded-xl shadow p-4">
            <h3 className="font-semibold mb-4">Fallas recientes</h3>
            <ul className="divide-y text-sm">
              {fallas.map((f, i) => (
                <li
                  key={i}
                  className="py-2 cursor-pointer hover:bg-gray-50"
                  onClick={() => setSelected(f)}>
                  <p className="font-medium">{f.issues?.[0]}</p>
                  <p className="text-xs text-gray-500">{f.sala}</p>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </main>

      {/* Botón flotante en móvil */}
      <button
        onClick={() => setShowDrawer(true)}
        className="md:hidden fixed bottom-4 right-4 bg-red-700 text-white px-4 py-2 rounded-lg shadow-lg">
        Fallas recientes
      </button>

      {/* Drawer móvil */}
      {showDrawer && (
        <div className="fixed inset-0 z-50 flex">
          <div className="bg-white w-80 h-full shadow-lg p-4">
            <div className="flex justify-between items-center mb-4">
              <h5 className="text-lg font-semibold">Fallas recientes</h5>
              <button
                onClick={() => setShowDrawer(false)}
                className="text-gray-500 hover:text-black">
                ✕
              </button>
            </div>
            <ul className="divide-y text-sm">
              {fallas.map((f, i) => (
                <li
                  key={i}
                  className="py-2 cursor-pointer hover:bg-gray-50"
                  onClick={() => setSelected(f)}>
                  <p className="font-medium">{f.issues?.[0]}</p>
                  <p className="text-xs text-gray-500">{f.sala}</p>
                </li>
              ))}
            </ul>
          </div>
          {/* Cerrar al hacer click fuera */}
          <div
            className="flex-1 bg-black/40"
            onClick={() => setShowDrawer(false)}></div>
        </div>
      )}

      {/* Modal detalle */}
      {selected && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50">
          <div className="bg-white p-6 rounded-lg shadow w-96 relative">
            <button
              onClick={() => setSelected(null)}
              className="absolute top-2 right-2 text-gray-500 hover:text-black">
              ✕
            </button>
            <h4 className="font-bold text-lg mb-2">
              {selected.sala || "Puesto"} {selected.id ?? ""}
            </h4>
            <span
              className={`inline-block px-2 py-1 text-xs rounded mb-4 
                ${selected.estado === "ok" ? "bg-green-100 text-green-700" : ""}
                ${
                  selected.estado === "warn"
                    ? "bg-yellow-100 text-yellow-800"
                    : ""
                }
                ${
                  selected.estado === "down" ? "bg-red-100 text-red-800" : ""
                }`}>
              Estado:{" "}
              {selected.estado === "ok"
                ? "OK"
                : selected.estado === "warn"
                ? "Atención"
                : selected.estado === "down"
                ? "Crítico"
                : "Sin estado"}
            </span>

            <p className="font-medium">Fallas reportadas:</p>
            <ul className="list-disc list-inside text-sm text-gray-700 mb-4">
              {selected.issues && selected.issues.length > 0 ? (
                selected.issues.map((issue, i) => <li key={i}>{issue}</li>)
              ) : (
                <li className="text-gray-400">Sin fallas registradas.</li>
              )}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
