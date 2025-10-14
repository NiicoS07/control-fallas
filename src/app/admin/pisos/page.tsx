"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";

interface Piso {
  id: number;
  numero: number;
  nombre: string;
  tipo: "LABORATORIO" | "AULA";
}

export default function GestionPisosPage() {
  const [pisos, setPisos] = useState<Piso[]>([]);
  const [loading, setLoading] = useState(true);
  const [nuevoPiso, setNuevoPiso] = useState({ numero: "", tipo: "" });

  const [editando, setEditando] = useState<Piso | null>(null); // 🔹 Modal de edición

  const bcRef = useRef<BroadcastChannel | null>(null);
  useEffect(() => {
    if (typeof window !== "undefined") bcRef.current = new BroadcastChannel("labs");
    return () => {
      bcRef.current?.close();
      bcRef.current = null;
    };
  }, []);

  function notify() {
    bcRef.current?.postMessage({ type: "labs-updated" });
  }

  // 🔹 Cargar pisos
  useEffect(() => {
    async function fetchData() {
      try {
        const res = await fetch("/api/pisos", { cache: "no-store" });
        const data = await res.json();
        setPisos(data);
      } catch (e) {
        console.error("Error al obtener pisos", e);
      } finally {
        setLoading(false);
      }
    }
    fetchData();
  }, []);

  // 🔹 Crear nuevo piso
  async function handleCrear(e: React.FormEvent) {
    e.preventDefault();
    const numero = Number(nuevoPiso.numero);
    if (isNaN(numero) || numero < 1)
      return alert("El número de piso debe ser un entero mayor o igual a 1.");
    if (!nuevoPiso.tipo) return alert("Debes seleccionar un tipo de piso.");

    const nombre = `Piso ${numero} - ${
      nuevoPiso.tipo === "LABORATORIO" ? "Laboratorio" : "Aula"
    }`;

    const res = await fetch("/api/pisos", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nombre, numero, tipo: nuevoPiso.tipo }),
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      alert(`Error al crear piso: ${err?.error ?? res.statusText}`);
      return;
    }

const data = await res.json();
setPisos((prev) =>
  [...prev, data].sort((a, b) => a.numero - b.numero)
);

    setNuevoPiso({ numero: "", tipo: "" });
    notify();
  }

  // 🔹 Eliminar piso
  async function handleEliminar(id: number) {
    if (!confirm("¿Seguro que quieres eliminar este piso?")) return;
    const res = await fetch(`/api/pisos/${id}`, { method: "DELETE" });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      alert(`Error al eliminar piso: ${err?.error ?? res.statusText}`);
      return;
    }
    setPisos((prev) => prev.filter((p) => p.id !== id));
    notify();
  }

  // 🔹 Guardar cambios del modal
  async function handleGuardarCambios() {
    if (!editando) return;

    const numero = Number(editando.numero);
    if (isNaN(numero) || numero < 1)
      return alert("El número de piso debe ser un entero mayor o igual a 1.");

    const nombre = `Piso ${numero} - ${
      editando.tipo === "LABORATORIO" ? "Laboratorio" : "Aula"
    }`;

    const res = await fetch(`/api/pisos/${editando.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ numero, tipo: editando.tipo, nombre }),
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      alert(`Error al actualizar piso: ${err?.error ?? res.statusText}`);
      return;
    }

const data = await res.json();
setPisos((prev) =>
  prev
    .map((p) => (p.id === data.id ? data : p))
    .sort((a, b) => a.numero - b.numero)
);

    setEditando(null);
    notify();
  }

  if (loading)
    return (
      <div className="flex items-center justify-center h-64 text-gray-500">
        Cargando...
      </div>
    );

  return (
    <div className="min-h-screen bg-slate-100">
      <header className="max-w-5xl mx-auto px-4 py-6 flex justify-between items-center">
        <h2 className="text-xl font-semibold">Gestión de Pisos</h2>
        <Link
          href="/admin/laboratorios"
          className="px-4 py-2 bg-gray-200 hover:bg-gray-300 rounded-lg text-sm"
        >
          ← Volver al mapa
        </Link>
      </header>

      <main className="max-w-5xl mx-auto px-4 pb-10 space-y-8">
        {/* Crear nuevo piso */}
        <section className="bg-white rounded-xl shadow p-4">
          <h3 className="font-semibold mb-3 text-gray-700">Agregar piso</h3>
          <form onSubmit={handleCrear} className="flex flex-wrap gap-3 items-center">
            <input
              type="number"
              min={1}
              value={nuevoPiso.numero}
              onChange={(e) => setNuevoPiso({ ...nuevoPiso, numero: e.target.value })}
              placeholder="Número"
              className="border border-gray-300 rounded-lg p-2 w-28"
            />

            <select
              value={nuevoPiso.tipo}
              onChange={(e) => setNuevoPiso({ ...nuevoPiso, tipo: e.target.value })}
              className="border border-gray-300 rounded-lg p-2 w-48"
            >
              <option value="">Seleccionar tipo...</option>
              <option value="LABORATORIO">Laboratorio</option>
              <option value="AULA">Aula</option>
            </select>

            <button
              type="submit"
              className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-lg shadow-sm"
            >
              Crear
            </button>
          </form>
        </section>

        {/* Tabla de pisos */}
        <section className="bg-white rounded-xl shadow p-4">
          <h3 className="font-semibold mb-4 text-gray-700">Listado de pisos</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left border-collapse">
              <thead>
                <tr className="bg-gray-100 text-gray-700">
                  <th className="p-2">Número</th>
                  <th className="p-2">Tipo</th>
                  <th className="p-2">Nombre</th>
                  <th className="p-2 text-center">Acciones</th>
                </tr>
              </thead>
              <tbody>
                {pisos.map((piso) => (
                  <tr key={piso.id} className="border-t">
                    <td className="p-2">{piso.numero}</td>
                    <td className="p-2">
                      {piso.tipo === "LABORATORIO" ? "Laboratorio" : "Aula"}
                    </td>
                    <td className="p-2">{piso.nombre}</td>
                    <td className="p-2 flex gap-2 justify-center">
                      <button
                        onClick={() => setEditando(piso)}
                        className="text-blue-600 hover:text-blue-800 text-sm font-medium"
                      >
                        Editar
                      </button>
                      <Link
                        href={`/admin/pisos/${piso.id}/layout`}
                        className="text-green-600 hover:text-green-800 text-sm font-medium"
                      >
                        Ver layout
                      </Link>
                      <button
                        onClick={() => handleEliminar(piso.id)}
                        className="text-red-600 hover:text-red-800 text-sm font-medium"
                      >
                        Eliminar
                      </button>
                    </td>
                  </tr>
                ))}
                {pisos.length === 0 && (
                  <tr>
                    <td colSpan={4} className="text-center py-4 text-gray-500">
                      No hay pisos registrados.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      </main>

      {/* 🔹 Modal de edición */}
      {editando && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50">
          <div className="bg-white rounded-xl shadow-lg p-6 w-96 relative">
            <h3 className="text-lg font-semibold mb-2 text-gray-800">
              Editar piso #{editando.numero}
            </h3>
            <p className="text-sm text-gray-500 mb-4">
              Modifica el número o tipo de piso.
            </p>

            <div className="space-y-3">
              <div>
                <label className="block text-sm text-gray-600 mb-1">Número</label>
                <input
                  type="number"
                  min={1}
                  value={editando.numero}
                  onChange={(e) =>
                    setEditando({ ...editando, numero: Number(e.target.value) })
                  }
                  className="border rounded-lg w-full px-3 py-2"
                />
              </div>

              <div>
                <label className="block text-sm text-gray-600 mb-1">Tipo</label>
                <select
                  value={editando.tipo}
                  onChange={(e) =>
                    setEditando({
                      ...editando,
                      tipo: e.target.value as "LABORATORIO" | "AULA",
                    })
                  }
                  className="border rounded-lg w-full px-3 py-2"
                >
                  <option value="LABORATORIO">Laboratorio</option>
                  <option value="AULA">Aula</option>
                </select>
              </div>
            </div>

            <div className="flex justify-end gap-2 mt-5">
              <button
                onClick={() => setEditando(null)}
                className="px-4 py-2 text-sm bg-gray-100 hover:bg-gray-200 rounded"
              >
                Cancelar
              </button>
              <button
                onClick={handleGuardarCambios}
                className="px-4 py-2 text-sm bg-sky-600 hover:bg-sky-700 text-white rounded"
              >
                Guardar cambios
              </button>
            </div>

            <button
              onClick={() => setEditando(null)}
              className="absolute top-2 right-3 text-gray-400 hover:text-gray-600 text-lg"
            >
              ×
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
