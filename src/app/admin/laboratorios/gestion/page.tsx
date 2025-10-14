"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";

interface Laboratorio {
  id: number;
  nombre: string;
  numero?: string;
  pisoId?: number | null;
}

export default function GestionLaboratoriosPage() {
  const [labs, setLabs] = useState<Laboratorio[]>([]);
  const [loading, setLoading] = useState(true);
  const [nuevoLab, setNuevoLab] = useState({ nombre: "", numero: "" });
  const [editando, setEditando] = useState<Laboratorio | null>(null);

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

  useEffect(() => {
    async function fetchLabs() {
      try {
        const res = await fetch("/api/laboratorios", { cache: "no-store" });
        const data = await res.json();
        setLabs(data.sort((a: any, b: any) => a.id - b.id));
      } catch (e) {
        console.error("Error al obtener laboratorios", e);
      } finally {
        setLoading(false);
      }
    }
    fetchLabs();
  }, []);

  // Crear laboratorio
  async function handleCrear(e: React.FormEvent) {
    e.preventDefault();
    if (!nuevoLab.nombre.trim()) return alert("Ingresa un nombre válido.");

    const res = await fetch("/api/laboratorios", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(nuevoLab),
    });

    if (!res.ok) {
      alert("Error al crear laboratorio");
      return;
    }

    const data = await res.json();
    setLabs((prev) => [...prev, data].sort((a, b) => a.id - b.id));
    setNuevoLab({ nombre: "", numero: "" });
    notify();
  }

  // Eliminar
  async function handleEliminar(id: number) {
    if (!confirm("¿Seguro que deseas eliminar este laboratorio?")) return;

    const res = await fetch(`/api/laboratorios/${id}`, { method: "DELETE" });
    if (res.ok) {
      setLabs((prev) => prev.filter((l) => l.id !== id));
      notify();
    }
  }

  // Guardar cambios
  async function handleGuardarCambios() {
    if (!editando) return;
    const res = await fetch(`/api/laboratorios/${editando.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        nombre: editando.nombre,
        numero: editando.numero ?? null,
      }),
    });

    if (!res.ok) {
      alert("Error al actualizar laboratorio");
      return;
    }

    const data = await res.json();
    setLabs((prev) =>
      prev.map((l) => (l.id === data.id ? data : l)).sort((a, b) => a.id - b.id)
    );
    setEditando(null);
    notify();
  }

  if (loading)
    return <div className="flex items-center justify-center h-64 text-gray-500">Cargando...</div>;

  return (
    <div className="min-h-screen bg-slate-100">
      <header className="max-w-5xl mx-auto px-4 py-6 flex justify-between items-center">
        <h2 className="text-xl font-semibold">Gestión de Laboratorios</h2>
        <Link
          href="/admin/laboratorios"
          className="px-4 py-2 bg-gray-200 hover:bg-gray-300 rounded-lg text-sm"
        >
          ← Volver al mapa
        </Link>
      </header>

      <main className="max-w-5xl mx-auto px-4 pb-10 space-y-8">
        {/* Crear nuevo laboratorio */}
        <section className="bg-white rounded-xl shadow p-4">
          <h3 className="font-semibold mb-3 text-gray-700">Agregar laboratorio</h3>
          <form onSubmit={handleCrear} className="flex flex-wrap gap-3 items-center">
            <input
              type="text"
              value={nuevoLab.nombre}
              onChange={(e) => setNuevoLab({ ...nuevoLab, nombre: e.target.value })}
              placeholder="Nombre del laboratorio"
              className="border border-gray-300 rounded-lg p-2 w-full sm:w-60"
            />
            <input
              type="text"
              value={nuevoLab.numero}
              onChange={(e) => setNuevoLab({ ...nuevoLab, numero: e.target.value })}
              placeholder="Número o código"
              className="border border-gray-300 rounded-lg p-2 w-full sm:w-40"
            />
            <button
              type="submit"
              className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-lg shadow-sm"
            >
              Crear
            </button>
          </form>
        </section>

        {/* Tabla */}
        <section className="bg-white rounded-xl shadow p-4">
          <h3 className="font-semibold mb-4 text-gray-700">Listado de laboratorios</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left border-collapse">
              <thead>
                <tr className="bg-gray-100 text-gray-700">
                  <th className="p-2">Nombre</th>
                  <th className="p-2">Número</th>
                  <th className="p-2 text-center">Acciones</th>
                </tr>
              </thead>
              <tbody>
                {labs.map((lab) => (
                  <tr key={lab.id} className="border-t">
                    <td className="p-2">{lab.nombre}</td>
                    <td className="p-2">{lab.numero || "-"}</td>
                    <td className="p-2 flex gap-2 justify-center">
                      <button
                        onClick={() => setEditando(lab)}
                        className="text-blue-600 hover:text-blue-800 text-sm font-medium"
                      >
                        Editar
                      </button>
                      <button
                        onClick={() => handleEliminar(lab.id)}
                        className="text-red-600 hover:text-red-800 text-sm font-medium"
                      >
                        Eliminar
                      </button>
                    </td>
                  </tr>
                ))}
                {labs.length === 0 && (
                  <tr>
                    <td colSpan={3} className="text-center py-4 text-gray-500">
                      No hay laboratorios registrados.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      </main>

      {/* Modal de edición */}
      {editando && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50">
          <div className="bg-white rounded-xl shadow-lg p-6 w-96 relative">
            <h3 className="text-lg font-semibold mb-2 text-gray-800">
              Editar laboratorio
            </h3>

            <div className="space-y-3">
              <div>
                <label className="block text-sm text-gray-600 mb-1">Nombre</label>
                <input
                  type="text"
                  value={editando.nombre}
                  onChange={(e) =>
                    setEditando({ ...editando, nombre: e.target.value })
                  }
                  className="border rounded-lg w-full px-3 py-2"
                />
              </div>

              <div>
                <label className="block text-sm text-gray-600 mb-1">Número</label>
                <input
                  type="text"
                  value={editando.numero || ""}
                  onChange={(e) =>
                    setEditando({ ...editando, numero: e.target.value })
                  }
                  className="border rounded-lg w-full px-3 py-2"
                />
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
