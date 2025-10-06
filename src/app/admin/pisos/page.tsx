"use client";

import { useEffect, useState } from "react";

interface Piso {
  id: number;
  nombre: string;
  descripcion?: string;
}

export default function GestionPisosPage() {
  const [pisos, setPisos] = useState<Piso[]>([]);
  const [nuevoPiso, setNuevoPiso] = useState({ nombre: "", descripcion: "" });
  const [loading, setLoading] = useState(true);

  // Obtener pisos
  useEffect(() => {
    async function fetchPisos() {
      const res = await fetch("/api/pisos");
      const data = await res.json();
      setPisos(data);
      setLoading(false);
    }
    fetchPisos();
  }, []);

  // Crear piso
  async function handleCrearPiso(e: React.FormEvent) {
    e.preventDefault();
    if (!nuevoPiso.nombre.trim()) return alert("El nombre es obligatorio.");

    const res = await fetch("/api/pisos", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(nuevoPiso),
    });

    if (res.ok) {
      const data = await res.json();
      setPisos((prev) => [...prev, data]);
      setNuevoPiso({ nombre: "", descripcion: "" });
    }
  }

  // Eliminar piso
  async function handleEliminar(id: number) {
    if (!confirm("¿Seguro que quieres eliminar este piso?")) return;
    const res = await fetch(`/api/pisos/${id}`, { method: "DELETE" });
    if (res.ok) setPisos((prev) => prev.filter((p) => p.id !== id));
  }

  // Actualizar piso
  async function handleEditar(piso: Piso) {
    const nombre = prompt("Nuevo nombre del piso:", piso.nombre);
    if (!nombre) return;
    const descripcion = prompt("Nueva descripción:", piso.descripcion || "");

    const res = await fetch(`/api/pisos/${piso.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nombre, descripcion }),
    });

    if (res.ok) {
      const data = await res.json();
      setPisos((prev) =>
        prev.map((p) => (p.id === data.id ? data : p))
      );
    }
  }

  if (loading)
    return <div className="p-10 text-center text-gray-500">Cargando pisos...</div>;

  return (
    <div className="container mx-auto p-6 space-y-6">
      <h1 className="text-2xl font-semibold">Gestión de Pisos</h1>

      {/* Crear nuevo piso */}
      <form
        onSubmit={handleCrearPiso}
        className="bg-white p-4 rounded-lg shadow flex flex-col sm:flex-row gap-4"
      >
        <input
          type="text"
          placeholder="Nombre del piso"
          value={nuevoPiso.nombre}
          onChange={(e) =>
            setNuevoPiso({ ...nuevoPiso, nombre: e.target.value })
          }
          className="border rounded p-2 flex-1"
        />
        <input
          type="text"
          placeholder="Descripción (opcional)"
          value={nuevoPiso.descripcion}
          onChange={(e) =>
            setNuevoPiso({ ...nuevoPiso, descripcion: e.target.value })
          }
          className="border rounded p-2 flex-1"
        />
        <button
          type="submit"
          className="bg-red-600 hover:bg-red-700 text-white px-4 py-2 rounded"
        >
          Crear piso
        </button>
      </form>

      {/* Lista de pisos */}
      <div className="bg-white rounded-lg shadow p-4">
        {pisos.length === 0 ? (
          <p className="text-gray-500">No hay pisos registrados.</p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-gray-700">
                <th className="p-2">ID</th>
                <th className="p-2">Nombre</th>
                <th className="p-2">Descripción</th>
                <th className="p-2 text-center">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {pisos.map((p) => (
                <tr key={p.id} className="border-b hover:bg-gray-50">
                  <td className="p-2">{p.id}</td>
                  <td className="p-2">{p.nombre}</td>
                  <td className="p-2">{p.descripcion || "-"}</td>
                  <td className="p-2 text-center">
                    <div className="flex flex-col sm:flex-row gap-2 justify-center items-center">
                      <button
                        onClick={() => handleEditar(p)}
                        className="text-blue-600 hover:underline"
                      >
                        Editar
                      </button>
                      <button
                        onClick={() => (window.location.href = `/admin/pisos/${p.id}/layout`)}
                        className="text-green-600 hover:underline"
                      >
                        Ver layout
                      </button>
                      <button
                        onClick={() => handleEliminar(p.id)}
                        className="text-red-600 hover:underline"
                      >
                        Eliminar
                      </button>
                    </div>
                  </td>

                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
