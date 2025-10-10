"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";

interface Piso {
  id: number;
  nombre: string;
  descripcion?: string | null;
}

export default function GestionPisosPage() {
  const [pisos, setPisos] = useState<Piso[]>([]);
  const [loading, setLoading] = useState(true);
  const [nuevoPiso, setNuevoPiso] = useState({ nombre: "", descripcion: "" });
  const [editando, setEditando] = useState<Piso | null>(null);

  // Canal para notificar a Home / MapaPisos (mismo patrón)
  const bcRef = useRef<BroadcastChannel | null>(null);
  useEffect(() => {
    if (typeof window !== "undefined") {
      bcRef.current = new BroadcastChannel("labs");
    }
    return () => {
      bcRef.current?.close();
      bcRef.current = null;
    };
  }, []);
  function notify() {
    try {
      bcRef.current?.postMessage({ type: "labs-updated" });
    } catch {
      if (typeof window !== "undefined") {
        bcRef.current = new BroadcastChannel("labs");
        try {
          bcRef.current.postMessage({ type: "labs-updated" });
        } catch {}
      }
    }
  }

  // Cargar pisos (sin caché)
  useEffect(() => {
    async function fetchPisos() {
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
    fetchPisos();
  }, []);

  // Crear nuevo piso
  async function handleCrear(e: React.FormEvent) {
    e.preventDefault();
    if (!nuevoPiso.nombre.trim()) return alert("El nombre es obligatorio.");

    const res = await fetch("/api/pisos", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        nombre: nuevoPiso.nombre.trim(),
        descripcion: nuevoPiso.descripcion.trim() || null,
      }),
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      alert(`Error al crear piso: ${err?.error ?? res.statusText}`);
      return;
    }

    const data = await res.json();
    setPisos((prev) => [...prev, data]);
    setNuevoPiso({ nombre: "", descripcion: "" });
    notify();
  }

  // Eliminar piso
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

  // Guardar edición
  async function handleActualizar(e: React.FormEvent) {
    e.preventDefault();
    if (!editando) return;

    const payload = {
      nombre: editando.nombre.trim(),
      descripcion: (editando.descripcion ?? "").toString().trim() || null,
    };

    const res = await fetch(`/api/pisos/${editando.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      alert(`Error al actualizar piso: ${err?.error ?? res.statusText}`);
      return;
    }

    const data = await res.json();
    setPisos((prev) => prev.map((p) => (p.id === data.id ? data : p)));
    setEditando(null);
    notify();
  }

  if (loading)
    return <div className="flex items-center justify-center h-64 text-gray-500">Cargando...</div>;

  return (
    <div className="min-h-screen bg-slate-100">
      <header className="max-w-5xl mx-auto px-4 py-6 flex justify-between items-center">
        <h2 className="text-xl font-semibold">Gestión de Pisos</h2>
        <Link
          href="/admin/laboratorios"
          className="px-4 py-2 bg-gray-200 rounded hover:bg-gray-300 text-sm font-medium"
        >
          ← Volver al mapa
        </Link>
      </header>

      <main className="max-w-5xl mx-auto px-4 pb-10 space-y-8">
        {/* Crear nuevo piso */}
        <section className="bg-white rounded-xl shadow p-4">
          <h3 className="font-semibold mb-3 text-gray-700">Agregar piso</h3>
          <form onSubmit={handleCrear} className="flex flex-wrap gap-3">
            <input
              type="text"
              value={nuevoPiso.nombre}
              onChange={(e) => setNuevoPiso({ ...nuevoPiso, nombre: e.target.value })}
              placeholder="Nombre del piso"
              className="border border-gray-300 rounded-lg p-2 w-full sm:w-60"
            />
            <input
              type="text"
              value={nuevoPiso.descripcion}
              onChange={(e) => setNuevoPiso({ ...nuevoPiso, descripcion: e.target.value })}
              placeholder="Descripción (opcional)"
              className="border border-gray-300 rounded-lg p-2 w-full sm:w-72"
            />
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
                  <th className="p-2">Nombre</th>
                  <th className="p-2">Descripción</th>
                  <th className="p-2 text-center">Acciones</th>
                </tr>
              </thead>
              <tbody>
                {pisos.map((piso) => (
                  <tr key={piso.id} className="border-t">
                    <td className="p-2">
                      {editando?.id === piso.id ? (
                        <input
                          value={editando.nombre}
                          onChange={(e) => setEditando({ ...editando, nombre: e.target.value })}
                          className="border border-gray-300 rounded p-1"
                        />
                      ) : (
                        piso.nombre
                      )}
                    </td>
                    <td className="p-2">
                      {editando?.id === piso.id ? (
                        <input
                          value={editando.descripcion ?? ""}
                          onChange={(e) =>
                            setEditando({ ...editando, descripcion: e.target.value })
                          }
                          className="border border-gray-300 rounded p-1 w-full"
                        />
                      ) : (
                        piso.descripcion ?? "-"
                      )}
                    </td>
                    <td className="p-2 flex gap-2 justify-center">
                      {editando?.id === piso.id ? (
                        <>
                          <button
                            onClick={handleActualizar}
                            className="text-green-600 hover:text-green-800 text-sm font-medium"
                          >
                            Guardar
                          </button>
                          <button
                            onClick={() => setEditando(null)}
                            className="text-gray-500 hover:text-gray-700 text-sm font-medium"
                          >
                            Cancelar
                          </button>
                        </>
                      ) : (
                        <>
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
                        </>
                      )}
                    </td>
                  </tr>
                ))}
                {pisos.length === 0 && (
                  <tr>
                    <td colSpan={3} className="text-center py-4 text-gray-500">
                      No hay pisos registrados.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      </main>
    </div>
  );
}
