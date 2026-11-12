"use client";
import { apiFetch } from "@/lib/api/client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowUpDown } from "lucide-react";
import { getRealtimeClient, getRealtimeProviderName } from "@/lib/realtime";
import { queryKeys } from "@/lib/realtime/query-keys";
import { useTenantId } from "@/hooks/useRealtimeLabs";
import { Pagination, usePagination } from "@/app/components/Pagination";
import { SkeletonCard, SkeletonTable } from "@/components/ui/Skeleton";

interface Laboratorio {
  id: number;
  nombre: string;
  numero?: string;
  pisoId?: number | null;
}

export default function GestionLaboratoriosPage() {
  const [labs, setLabs] = useState<Laboratorio[]>([]);
  const [loading, setLoading] = useState(true);
  const [nuevoLab, setNuevoLab] = useState({ codigo: "", nombre: "Laboratorio" });
  const [sortDesc, setSortDesc] = useState(false);

  // Estados de loading para acciones específicas
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [editing, setEditing] = useState(false);

  const [editando, setEditando] = useState<Laboratorio | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<{ show: boolean; lab: Laboratorio | null }>({ show: false, lab: null });
  const [mensaje, setMensaje] = useState<{ show: boolean; tipo: "error" | "success" | "warning"; titulo: string; texto: string }>({ show: false, tipo: "error", titulo: "", texto: "" });
  const tenantId = useTenantId();

  useEffect(() => {
    async function fetchLabs() {
      try {
        const res = await apiFetch("/api/laboratorios", { cache: "no-store" });
        const data = await res.json();
        setLabs(data.sort((a: any, b: any) => a.id - b.id));
      } catch (e) {
        console.error("Error al obtener laboratorios", e);
      } finally {
        setLoading(false);
      }
    }
    fetchLabs();

    // Sincronización en tiempo real con Firebase o BroadcastChannel
    const client = getRealtimeClient();
    const isSocket = getRealtimeProviderName() === "socket";
    const labsChannels = isSocket ? (tenantId ? [queryKeys.mapGlobal(tenantId)] : []) : ["labs"];
    const unsubs = labsChannels.map((channel) => client.subscribe(channel, (data) => {
      console.log('🔔 Evento recibido en /admin/laboratorios/gestion:', data);
      if (data?.type === "labs-updated" || data?.type === "lab-created" || data?.type === "lab-deleted" || data?.type === "lab-updated") {
        console.log('♻️ Recargando laboratorios en gestión...');
        fetchLabs();
      }
    }));

    return () => {
      unsubs.forEach((unsub) => unsub());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenantId]);

  // Crear laboratorio
  async function handleCrear(e: React.FormEvent) {
    e.preventDefault();

    const codigo = nuevoLab.codigo.trim();
    const nombreBase = nuevoLab.nombre.trim();

    if (!codigo) {
      setMensaje({
        show: true,
        tipo: "error",
        titulo: "Código requerido",
        texto: "Debes ingresar un código para el laboratorio."
      });
      return;
    }

    if (!nombreBase) {
      setMensaje({
        show: true,
        tipo: "error",
        titulo: "Nombre requerido",
        texto: "Debes ingresar un nombre para el laboratorio."
      });
      return;
    }

    // Validar duplicados por código
    const existeDuplicado = labs.some((l) => l.numero === codigo);
    if (existeDuplicado) {
      setMensaje({
        show: true,
        tipo: "warning",
        titulo: "Laboratorio duplicado",
        texto: `Ya existe un laboratorio con el código "${codigo}". No se pueden duplicar códigos.`
      });
      return;
    }

    // Concatenar nombre base + código
    const nombreCompleto = `${nombreBase} ${codigo}`;

    setCreating(true);
    try {
      const res = await apiFetch("/api/laboratorios", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nombre: nombreCompleto, numero: codigo }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setMensaje({
          show: true,
          tipo: "error",
          titulo: "Error al crear laboratorio",
          texto: err?.error ?? res.statusText
        });
        return;
      }

      const data = await res.json();
      setLabs((prev) => [...prev, data].sort((a, b) => a.id - b.id));
      setNuevoLab({ codigo: "", nombre: "Laboratorio" });
      // El servidor publica el evento automáticamente
    } finally {
      setCreating(false);
    }
  }

  // Eliminar
  function handleMostrarConfirmDelete(lab: Laboratorio) {
    setConfirmDelete({ show: true, lab });
  }

  async function handleConfirmarEliminar() {
    if (!confirmDelete.lab) return;

    setDeleting(true);
    try {
      const res = await apiFetch(`/api/laboratorios/${confirmDelete.lab.id}`, { method: "DELETE" });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setConfirmDelete({ show: false, lab: null });
        setMensaje({
          show: true,
          tipo: "error",
          titulo: "Error al eliminar laboratorio",
          texto: err?.error ?? res.statusText
        });
        return;
      }

      setLabs((prev) => prev.filter((l) => l.id !== confirmDelete.lab!.id));
      setConfirmDelete({ show: false, lab: null });
      // El servidor publica el evento automáticamente
    } finally {
      setDeleting(false);
    }
  }

  // Guardar cambios
  async function handleGuardarCambios() {
    if (!editando) return;

    const codigo = editando.numero?.trim() || "";
    if (!codigo) {
      setMensaje({
        show: true,
        tipo: "error",
        titulo: "Código requerido",
        texto: "El código no puede estar vacío."
      });
      return;
    }

    // Validar duplicados (excluyendo el laboratorio actual)
    const existeDuplicado = labs.some((l) => l.id !== editando.id && l.numero === codigo);
    if (existeDuplicado) {
      setMensaje({
        show: true,
        tipo: "warning",
        titulo: "Laboratorio duplicado",
        texto: `Ya existe un laboratorio con el código "${codigo}". No se pueden duplicar códigos.`
      });
      return;
    }

    const nombre = `Laboratorio ${codigo}`;
    setEditing(true);
    try {
      const res = await apiFetch(`/api/laboratorios/${editando.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nombre,
          numero: codigo,
        }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setMensaje({
          show: true,
          tipo: "error",
          titulo: "Error al actualizar laboratorio",
          texto: err?.error ?? res.statusText
        });
        return;
      }

      const data = await res.json();
      setLabs((prev) =>
        prev.map((l) => (l.id === data.id ? data : l)).sort((a, b) => a.id - b.id)
      );
      setEditando(null);
      // El servidor publica el evento automáticamente
    } finally {
      setEditing(false);
    }
  }

  // Ordenar laboratorios
  const labsOrdenados = [...labs].sort((a, b) => {
    const numA = parseInt(a.numero || "0");
    const numB = parseInt(b.numero || "0");
    return sortDesc ? numB - numA : numA - numB;
  });

  // Paginación - DEBE estar antes del loading return
  const {
    currentPage,
    setCurrentPage,
    totalPages,
    paginatedItems: labsPaginados,
    itemsPerPage,
    totalItems,
  } = usePagination(labsOrdenados, 10); // 10 items por página

  if (loading) {
    return (
      <main
        className="mx-auto max-w-5xl space-y-5 p-4 sm:p-6"
        aria-busy="true"
        aria-label="Cargando laboratorios"
      >
        <div className="h-8 w-64 animate-pulse rounded bg-slate-200 motion-reduce:animate-none dark:bg-zinc-700" />
        <div className="grid gap-4 sm:grid-cols-2">
          <SkeletonCard className="h-24" />
          <SkeletonCard className="h-24" />
        </div>
        <SkeletonTable rows={6} columns={4} />
      </main>
    );
  }

  return (
    <div className="min-h-screen bg-slate-100">
      <header className="max-w-5xl mx-auto px-4 py-6 flex justify-between items-center">
        <h2 className="text-xl font-semibold">Laboratorios</h2>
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
            <div>
              <label className="block text-xs text-gray-600 mb-1">Código</label>
              <input
                type="text"
                value={nuevoLab.codigo}
                onChange={(e) => setNuevoLab({ ...nuevoLab, codigo: e.target.value })}
                placeholder="Código"
                className="border border-gray-300 rounded-lg p-2 w-28"
              />
            </div>
            <div className="flex-1 min-w-[200px]">
              <label className="block text-xs text-gray-600 mb-1">Nombre</label>
              <input
                type="text"
                value={nuevoLab.nombre}
                onChange={(e) => setNuevoLab({ ...nuevoLab, nombre: e.target.value })}
                placeholder="Nombre del laboratorio"
                className="border border-gray-300 rounded-lg p-2 w-full"
              />
            </div>
            <button
              type="submit"
              className="px-4 py-2 bg-[var(--theme-button-primary-bg)] hover:bg-[var(--theme-button-primary-hover-bg)] text-[var(--theme-button-primary-text)] rounded-lg shadow-sm disabled:opacity-50 disabled:cursor-not-allowed self-end"
              disabled={creating}
            >
              {creating ? "Creando..." : "Crear"}
            </button>
          </form>
        </section>

        {/* Tabla */}
        <section className="bg-white rounded-xl shadow p-4">
          <div className="flex justify-between items-center mb-4">
            <h3 className="font-semibold text-gray-700">Listado de laboratorios</h3>
            <button
              onClick={() => setSortDesc(!sortDesc)}
              className="w-8 h-8 flex items-center justify-center rounded-full bg-[var(--theme-button-primary-bg)] hover:bg-[var(--theme-button-primary-hover-bg)] text-[var(--theme-button-primary-text)] transition shadow-md"
              title={sortDesc ? "Ordenar ascendente" : "Ordenar descendente"}
            >
              <ArrowUpDown className="w-4 h-4" />
            </button>
          </div>

          {/* Vista móvil - Cards */}
          <div className="md:hidden space-y-3">
            {labs.length === 0 ? (
              <div className="text-center py-8 text-gray-500 text-sm">
                No hay laboratorios registrados.
              </div>
            ) : (
              labsPaginados.map((lab) => (
                <div key={lab.id} className="bg-gray-50 rounded-lg p-4 border border-gray-200">
                  <div className="space-y-3">
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <p className="text-xs text-gray-500 font-medium">Nombre</p>
                        <p className="text-sm font-semibold">{lab.nombre}</p>
                      </div>
                      <div>
                        <p className="text-xs text-gray-500 font-medium">Número</p>
                        <p className="text-sm font-semibold">{lab.numero || "-"}</p>
                      </div>
                    </div>

                    <div className="pt-3 border-t flex flex-col gap-2">
                      <Link
                        href={`/laboratorios/${lab.id}`}
                        className="w-full rounded-lg border border-[var(--brand-primary)] px-3 py-2 text-center text-sm font-medium text-[var(--brand-primary)] hover:bg-[var(--brand-primary)]/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--brand-primary)]"
                      >
                        Ver laboratorio
                      </Link>
                      <button
                        onClick={() => setEditando(lab)}
                        className="w-full px-3 py-2 text-sm bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-medium"
                      >
                        Editar
                      </button>
                      <Link
                        href={`/admin/laboratorios/${lab.id}/layout`}
                        className="w-full px-3 py-2 text-sm bg-purple-600 hover:bg-purple-700 text-white rounded-lg font-medium text-center"
                      >
                        Configurar Layout
                      </Link>
                      <Link
                        href={`/admin/laboratorios/${lab.id}/equipos`}
                        className="w-full px-3 py-2 text-sm bg-green-600 hover:bg-green-700 text-white rounded-lg font-medium text-center"
                      >
                        Asignar Equipos
                      </Link>
                      <button
                        onClick={() => handleMostrarConfirmDelete(lab)}
                        className="w-full px-3 py-2 text-sm bg-red-600 hover:bg-red-700 text-white rounded-lg font-medium"
                      >
                        Eliminar
                      </button>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Vista desktop/tablet - Tabla */}
          <div className="hidden md:block rounded-xl ring-1 ring-inset ring-gray-200 shadow-md overflow-hidden">
            {labs.length === 0 ? (
              <div className="p-8 bg-white text-center">
                <p className="text-sm text-gray-600">No hay laboratorios registrados.</p>
              </div>
            ) : (
              <>
                {/* Encabezado con fondo rojo */}
                <div className="overflow-x-auto x-scroll rounded-t-xl bg-[var(--brand-primary)]">
                  <table className="w-full text-sm" style={{ tableLayout: 'fixed' }}>
                    <colgroup>
                      <col style={{ width: '40%' }} />
                      <col style={{ width: '20%' }} />
                      <col style={{ width: '40%' }} />
                    </colgroup>
                    <thead className="text-white">
                      <tr>
                        <th className="px-4 py-3 font-semibold text-left whitespace-nowrap">Nombre</th>
                        <th className="px-4 py-3 font-semibold text-left whitespace-nowrap">Número</th>
                        <th className="px-4 py-3 font-semibold text-center whitespace-nowrap">Acciones</th>
                      </tr>
                    </thead>
                  </table>
                </div>

                {/* Cuerpo blanco */}
                <div className="overflow-x-auto x-scroll bg-white rounded-b-xl">
                  <table className="w-full text-sm" style={{ tableLayout: 'fixed' }}>
                    <colgroup>
                      <col style={{ width: '40%' }} />
                      <col style={{ width: '20%' }} />
                      <col style={{ width: '40%' }} />
                    </colgroup>
                    <tbody>
                      {labsPaginados.map((lab, idx) => (
                        <tr
                          key={lab.id}
                          className={`border-b border-gray-200 hover:bg-gray-50 transition ${
                            idx % 2 === 0 ? "bg-white" : "bg-gray-50/50"
                          }`}
                        >
                          <td className="px-4 py-3 font-medium"><Link href={`/laboratorios/${lab.id}`} className="hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)]">{lab.nombre}</Link></td>
                          <td className="px-4 py-3">{lab.numero || "-"}</td>
                          <td className="px-4 py-3 text-center">
                            <div className="flex gap-2 justify-center items-center flex-wrap">
                              <button
                                onClick={() => setEditando(lab)}
                                className="text-blue-600 hover:text-blue-800 text-sm font-medium"
                              >
                                Editar
                              </button>
                              <Link
                                href={`/laboratorios/${lab.id}`}
                                className="text-[var(--brand-primary)] hover:underline text-sm font-medium"
                              >
                                Ver laboratorio
                              </Link>
                              <Link
                                href={`/admin/laboratorios/${lab.id}/layout`}
                                className="text-purple-600 hover:text-purple-800 text-sm font-medium"
                              >
                                Layout
                              </Link>
                              <Link
                                href={`/admin/laboratorios/${lab.id}/equipos`}
                                className="text-green-600 hover:text-green-800 text-sm font-medium"
                              >
                                Equipos
                              </Link>
                              <button
                                onClick={() => handleMostrarConfirmDelete(lab)}
                                className="text-red-600 hover:text-red-800 text-sm font-medium"
                              >
                                Eliminar
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>

          {/* Paginación */}
          {labs.length > 0 && (
            <Pagination
              currentPage={currentPage}
              totalPages={totalPages}
              onPageChange={setCurrentPage}
              totalItems={totalItems}
              itemsPerPage={itemsPerPage}
              className="mt-4 pt-4 border-t border-gray-200"
            />
          )}
        </section>

        {/* Scrollbar styling */}
        <style jsx>{`
          .x-scroll {
            -webkit-overflow-scrolling: touch;
            overscroll-behavior-x: contain;
            scrollbar-gutter: stable;
          }
          .x-scroll::-webkit-scrollbar {
            height: 8px;
          }
          .x-scroll::-webkit-scrollbar-thumb {
            background-color: #d1d5db;
            border-radius: 9999px;
          }
          .x-scroll::-webkit-scrollbar-thumb:hover {
            background-color: #9ca3af;
          }
        `}</style>
      </main>

      {/* Modal de edición */}
      {editando && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50">
          <div className="bg-white rounded-xl shadow-lg p-6 w-96 relative">
            <div className="flex items-center gap-3 mb-3">
              <div className="w-3 h-3 rounded-full bg-blue-500" />
              <h3 className="text-lg font-semibold text-gray-800">Editar laboratorio</h3>
            </div>
            <p className="text-sm text-gray-500 mb-4">
              Modifica el código del laboratorio.
            </p>

            <div className="space-y-3">
              <div>
                <label className="block text-sm text-gray-600 mb-1">Código</label>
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
                className="btn-secondary px-4 py-2 text-sm rounded"
              >
                Cancelar
              </button>
              <button
                onClick={handleGuardarCambios}
                className="px-4 py-2 text-sm bg-[var(--theme-button-primary-bg)] hover:bg-[var(--theme-button-primary-hover-bg)] text-[var(--theme-button-primary-text)] rounded disabled:opacity-50 disabled:cursor-not-allowed"
                disabled={editing}
              >
                {editing ? "Guardando..." : "Guardar cambios"}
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

      {/* 🔹 Modal de confirmación de eliminación */}
      {confirmDelete.show && confirmDelete.lab && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50">
          <div className="bg-white rounded-xl shadow-lg p-6 w-96 relative">
            <div className="flex items-center gap-3 mb-3">
              <div className="w-3 h-3 rounded-full bg-red-500" />
              <h3 className="text-lg font-semibold text-gray-800">Confirmar eliminación</h3>
            </div>

            <div className="space-y-4">
              <p className="text-sm text-gray-600">
                ¿Estás seguro de que deseas eliminar el laboratorio{" "}
                <span className="font-semibold">{confirmDelete.lab.nombre}</span>?
              </p>
              <p className="text-xs text-gray-500">
                Esta acción no se puede deshacer.
              </p>
              <div className="flex justify-end gap-2">
                <button
                  onClick={() => setConfirmDelete({ show: false, lab: null })}
                  className="btn-secondary px-4 py-2 text-sm rounded"
                >
                  Cancelar
                </button>
                <button
                  onClick={handleConfirmarEliminar}
                  className="px-4 py-2 text-sm bg-red-600 hover:bg-red-700 text-white rounded disabled:opacity-50 disabled:cursor-not-allowed"
                  disabled={deleting}
                >
                  {deleting ? "Eliminando..." : "Eliminar"}
                </button>
              </div>
            </div>

            <button
              onClick={() => setConfirmDelete({ show: false, lab: null })}
              className="absolute top-2 right-3 text-gray-400 hover:text-gray-600 text-lg"
            >
              ×
            </button>
          </div>
        </div>
      )}

      {/* 🔹 Modal de mensajes (error/warning/success) */}
      {mensaje.show && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50">
          <div className="bg-white rounded-xl shadow-lg p-6 w-96 relative">
            <div className="flex items-center gap-3 mb-3">
              <div className={`w-3 h-3 rounded-full ${
                mensaje.tipo === "error"
                  ? "bg-red-500"
                  : mensaje.tipo === "warning"
                  ? "bg-yellow-500"
                  : "bg-green-500"
              }`} />
              <h3 className="text-lg font-semibold text-gray-800">
                {mensaje.titulo}
              </h3>
            </div>

            <p className="text-sm text-gray-600 mb-4">
              {mensaje.texto}
            </p>

            <div className="flex justify-end">
              <button
                onClick={() => setMensaje({ show: false, tipo: "error", titulo: "", texto: "" })}
                className="btn-secondary px-4 py-2 text-sm rounded"
              >
                Cerrar
              </button>
            </div>

            <button
              onClick={() => setMensaje({ show: false, tipo: "error", titulo: "", texto: "" })}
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
