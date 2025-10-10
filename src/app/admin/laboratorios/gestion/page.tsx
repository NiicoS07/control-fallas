"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";

const CHANNEL = "labs";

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

  // ✅ Canal en un ref (no se recrea en cada render)
  const bcRef = useRef<BroadcastChannel | null>(null);

  useEffect(() => {
    if (typeof window !== "undefined") {
      bcRef.current = new BroadcastChannel("labs");
    }
    // cerrar SOLO al desmontar
    return () => {
      bcRef.current?.close();
      bcRef.current = null;
    };
  }, []);

  // ✅ Helper seguro (recrea si estaba cerrado)
  function notifyLabsUpdated() {
    try {
      bcRef.current?.postMessage({ type: "labs-updated" });
    } catch {
      // Fast Refresh puede haber cerrado el canal
      if (typeof window !== "undefined") {
        bcRef.current = new BroadcastChannel("labs");
        try {
          bcRef.current.postMessage({ type: "labs-updated" });
        } catch {}
      }
    }
  }

  useEffect(() => {
    async function fetchLabs() {
      try {
        const res = await fetch("/api/laboratorios", { cache: "no-store" });
        const data = await res.json();
        setLabs(data);
      } catch (err) {
        console.error("Error al obtener laboratorios", err);
      } finally {
        setLoading(false);
      }
    }
    fetchLabs();
  }, []);

  async function handleCrear(e: React.FormEvent) {
    e.preventDefault();
    if (!nuevoLab.nombre.trim()) return alert("Ingresa un nombre válido");

    const res = await fetch("/api/laboratorios", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(nuevoLab),
    });

    if (res.ok) {
      const data = await res.json();
      setLabs((prev) => [...prev, data]);
      setNuevoLab({ nombre: "", numero: "" });
      notifyLabsUpdated(); // ✅
    }
  }

  async function handleEliminar(id: number) {
    if (!confirm("¿Seguro que quieres eliminar este laboratorio?")) return;
    const res = await fetch(`/api/laboratorios/${id}`, { method: "DELETE" });
    if (res.ok) {
      setLabs((prev) => prev.filter((l) => l.id !== id));
      notifyLabsUpdated(); // ✅
    }
  }

  async function handleActualizar(e: React.FormEvent) {
    e.preventDefault();
    if (!editando) return;

    const payload = {
      nombre: editando.nombre,
      numero: editando.numero ?? null,
    };

    const res = await fetch(`/api/laboratorios/${editando.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    if (res.ok) {
      const updated = await res.json();
      setLabs((prev) => prev.map((l) => (l.id === updated.id ? updated : l)));
      setEditando(null);
      notifyLabsUpdated(); // ✅
    }
  }

  if (loading)
    return <div className="flex items-center justify-center h-64 text-gray-500">Cargando...</div>;

  return (
    <div className="min-h-screen bg-slate-100">
      <header className="max-w-5xl mx-auto px-4 py-6 flex justify-between items-center">
        <h2 className="text-xl font-semibold">Gestión de Laboratorios</h2>
        <Link
          href="/admin/laboratorios"
          className="px-4 py-2 bg-gray-200 rounded hover:bg-gray-300 text-sm font-medium"
        >
          ← Volver al mapa
        </Link>
      </header>

      <main className="max-w-5xl mx-auto px-4 pb-10 space-y-8">
        {/* Crear nuevo laboratorio */}
        <section className="bg-white rounded-xl shadow p-4">
          <h3 className="font-semibold mb-3 text-gray-700">Agregar laboratorio</h3>
          <form onSubmit={handleCrear} className="flex flex-wrap gap-3">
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

        {/* Tabla de laboratorios */}
        <section className="bg-white rounded-xl shadow p-4">
          <h3 className="font-semibold mb-4 text-gray-700">Listado de laboratorios</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left border-collapse">
              <thead>
                <tr className="bg-gray-100 text-gray-700">
                  
                  <th className="p-2">Nombre</th>
                  <th className="p-2">Número</th>
                  <th className="p-2">Acciones</th>
                </tr>
              </thead>
              <tbody>
                {labs.map((lab) => (
                  <tr key={lab.id} className="border-t">
                    
                    <td className="p-2">
                      {editando?.id === lab.id ? (
                        <input
                          value={editando.nombre}
                          onChange={(e) =>
                            setEditando({ ...editando, nombre: e.target.value })
                          }
                          className="border border-gray-300 rounded p-1"
                        />
                      ) : (
                        lab.nombre
                      )}
                    </td>
                    <td className="p-2">
                      {editando?.id === lab.id ? (
                        <input
                          value={editando.numero || ""}
                          onChange={(e) =>
                            setEditando({ ...editando, numero: e.target.value })
                          }
                          className="border border-gray-300 rounded p-1"
                        />
                      ) : (
                        lab.numero || "-"
                      )}
                    </td>
                    <td className="p-2 flex gap-2">
                      {editando?.id === lab.id ? (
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
                        </>
                      )}
                    </td>
                  </tr>
                ))}
                {labs.length === 0 && (
                  <tr>
                    <td colSpan={4} className="text-center py-4 text-gray-500">
                      No hay laboratorios registrados.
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
