"use client";
import { apiFetch } from "@/lib/api/client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowUpDown } from "lucide-react";
import LoadingSpinner from "@/app/components/LoadingSpinner";
import { getRealtimeClient, getRealtimeProviderName } from "@/lib/realtime";
import { queryKeys } from "@/lib/realtime/query-keys";
import { useTenantId } from "@/hooks/useRealtimeLabs";

interface Piso {
  id: number;
  numero: number;
  nombre: string;
  tipo: "LABORATORIO" | "AULA";
  laboratorios?: any[];
  aulas?: any[];
}

export default function GestionPisosPage() {
  const [pisos, setPisos] = useState<Piso[]>([]);
  const [loading, setLoading] = useState(true);
  const [nuevoPiso, setNuevoPiso] = useState({ numero: "", tipo: "" });
  const [sortDesc, setSortDesc] = useState(false);

  // Estados de loading para acciones específicas
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [editing, setEditing] = useState(false);

  const [editando, setEditando] = useState<Piso | null>(null); // 🔹 Modal de edición
  const [confirmDelete, setConfirmDelete] = useState<{ show: boolean; piso: Piso | null; error?: string }>({ show: false, piso: null }); // 🔹 Modal de confirmación
  const [mensaje, setMensaje] = useState<{ show: boolean; tipo: "error" | "success" | "warning"; titulo: string; texto: string }>({ show: false, tipo: "error", titulo: "", texto: "" }); // 🔹 Modal de mensajes
  const tenantId = useTenantId();

  // 🔹 Cargar pisos
  useEffect(() => {
    async function fetchData() {
      try {
        const res = await apiFetch("/api/pisos", { cache: "no-store" });
        const data = await res.json();
        setPisos(data);
      } catch (e) {
        console.error("Error al obtener pisos", e);
      } finally {
        setLoading(false);
      }
    }
    fetchData();

    // Sincronización en tiempo real con Firebase o BroadcastChannel
    const client = getRealtimeClient();

    const isSocket = getRealtimeProviderName() === "socket";
    const pisosChannels = isSocket ? (tenantId ? [queryKeys.mapGlobal(tenantId)] : []) : ["pisos-updated"];
    const labsChannels = isSocket ? (tenantId ? [queryKeys.mapGlobal(tenantId)] : []) : ["labs"];
    const aulasChannels = isSocket ? (tenantId ? [queryKeys.mapGlobal(tenantId)] : []) : ["aulas"];

    // Suscribirse a eventos de pisos
    const unsubsPisos = pisosChannels.map((channel) => client.subscribe(channel, (data) => {
      console.log('🔔 Evento pisos-updated recibido en /admin/pisos:', data);
      if (data?.type === "piso-created" || data?.type === "piso-updated" || data?.type === "piso-deleted") {
        console.log('♻️ Recargando pisos...');
        fetchData();
      }
    }));

    // Suscribirse a eventos de labs (afectan contadores)
    const unsubsLabs = labsChannels.map((channel) => client.subscribe(channel, (data) => {
      console.log('🔔 Evento labs recibido en /admin/pisos:', data);
      if (data?.type === "labs-updated" || data?.type === "lab-created" || data?.type === "lab-deleted") {
        console.log('♻️ Recargando pisos por cambio en labs...');
        fetchData();
      }
    }));

    // Suscribirse a eventos de aulas (afectan contadores)
    const unsubsAulas = aulasChannels.map((channel) => client.subscribe(channel, (data) => {
      console.log('🔔 Evento aulas recibido en /admin/pisos:', data);
      if (data?.type === "aulas-updated" || data?.type === "aula-created" || data?.type === "aula-deleted") {
        console.log('♻️ Recargando pisos por cambio en aulas...');
        fetchData();
      }
    }));

    return () => {
      unsubsPisos.forEach((unsub) => unsub());
      unsubsLabs.forEach((unsub) => unsub());
      unsubsAulas.forEach((unsub) => unsub());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenantId]);

  // 🔹 Crear nuevo piso
  async function handleCrear(e: React.FormEvent) {
    e.preventDefault();
    const numero = Number(nuevoPiso.numero);
    if (isNaN(numero) || numero < 1) {
      setMensaje({
        show: true,
        tipo: "error",
        titulo: "Número inválido",
        texto: "El número de piso debe ser un entero mayor o igual a 1."
      });
      return;
    }

    if (!nuevoPiso.tipo) {
      setMensaje({
        show: true,
        tipo: "error",
        titulo: "Tipo requerido",
        texto: "Debes seleccionar un tipo de piso."
      });
      return;
    }

    // Validar duplicados: mismo número Y mismo tipo
    const existeDuplicado = pisos.some(
      (p) => p.numero === numero && p.tipo === nuevoPiso.tipo
    );
    if (existeDuplicado) {
      const tipoNombre = nuevoPiso.tipo === "LABORATORIO" ? "Laboratorio" : "Aula";
      setMensaje({
        show: true,
        tipo: "warning",
        titulo: "Piso duplicado",
        texto: `Ya existe un Piso ${numero} - ${tipoNombre}. No se pueden duplicar pisos con el mismo número y tipo.`
      });
      return;
    }

    const nombre = `Piso ${numero} - ${
      nuevoPiso.tipo === "LABORATORIO" ? "Laboratorio" : "Aula"
    }`;

    setCreating(true);
    try {
      const res = await apiFetch("/api/pisos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nombre, numero, tipo: nuevoPiso.tipo }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setMensaje({
          show: true,
          tipo: "error",
          titulo: "Error al crear piso",
          texto: err?.error ?? res.statusText
        });
        return;
      }

      const data = await res.json();
      setPisos((prev) =>
        [...prev, data].sort((a, b) => a.numero - b.numero)
      );

      setNuevoPiso({ numero: "", tipo: "" });
      // El servidor publica el evento automáticamente
    } finally {
      setCreating(false);
    }
  }

  // 🔹 Mostrar modal de confirmación para eliminar
  function handleMostrarConfirmDelete(piso: Piso) {
    // Verificar si tiene laboratorios o aulas asignadas
    const tieneLabsOAulas = (piso.laboratorios && piso.laboratorios.length > 0) ||
                            (piso.aulas && piso.aulas.length > 0);

    if (tieneLabsOAulas) {
      const tipoAsignado = piso.tipo === "LABORATORIO" ? "laboratorios" : "aulas";
      const count = piso.tipo === "LABORATORIO"
        ? piso.laboratorios?.length || 0
        : piso.aulas?.length || 0;

      setConfirmDelete({
        show: true,
        piso,
        error: `Este piso tiene ${tipoAsignado} asignados. Debes eliminar o reasignar ${count > 1 ? 'los' : 'el'} ${tipoAsignado} antes de eliminar el piso.`
      });
    } else {
      setConfirmDelete({ show: true, piso, error: undefined });
    }
  }

  // 🔹 Confirmar eliminación
  async function handleConfirmarEliminar() {
    if (!confirmDelete.piso) return;

    setDeleting(true);
    try {
      const res = await apiFetch(`/api/pisos/${confirmDelete.piso.id}`, { method: "DELETE" });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setConfirmDelete({ show: false, piso: null });
        setMensaje({
          show: true,
          tipo: "error",
          titulo: "Error al eliminar piso",
          texto: err?.error ?? res.statusText
        });
        return;
      }
      setPisos((prev) => prev.filter((p) => p.id !== confirmDelete.piso!.id));
      setConfirmDelete({ show: false, piso: null });
      // El servidor publica el evento automáticamente
    } finally {
      setDeleting(false);
    }
  }

  // 🔹 Guardar cambios del modal
  async function handleGuardarCambios() {
    if (!editando) return;

    const numero = Number(editando.numero);
    if (isNaN(numero) || numero < 1) {
      setMensaje({
        show: true,
        tipo: "error",
        titulo: "Número inválido",
        texto: "El número de piso debe ser un entero mayor o igual a 1."
      });
      return;
    }

    // Validar duplicados: mismo número Y mismo tipo (excluyendo el piso actual)
    const existeDuplicado = pisos.some(
      (p) => p.id !== editando.id && p.numero === numero && p.tipo === editando.tipo
    );
    if (existeDuplicado) {
      const tipoNombre = editando.tipo === "LABORATORIO" ? "Laboratorio" : "Aula";
      setMensaje({
        show: true,
        tipo: "warning",
        titulo: "Piso duplicado",
        texto: `Ya existe un Piso ${numero} - ${tipoNombre}. No se pueden duplicar pisos con el mismo número y tipo.`
      });
      return;
    }

    const nombre = `Piso ${numero} - ${
      editando.tipo === "LABORATORIO" ? "Laboratorio" : "Aula"
    }`;

    setEditing(true);
    try {
      const res = await apiFetch(`/api/pisos/${editando.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ numero, tipo: editando.tipo, nombre }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setMensaje({
          show: true,
          tipo: "error",
          titulo: "Error al actualizar piso",
          texto: err?.error ?? res.statusText
        });
        return;
      }

      const data = await res.json();
      setPisos((prev) =>
        prev
          .map((p) => (p.id === data.id ? data : p))
          .sort((a, b) => a.numero - b.numero)
      );

      setEditando(null);
      // El servidor publica el evento automáticamente
    } finally {
      setEditing(false);
    }
  }

  if (loading) return <LoadingSpinner message="Cargando pisos..." />;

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
              className="px-4 py-2 bg-[var(--theme-button-primary-bg)] hover:bg-[var(--theme-button-primary-hover-bg)] text-[var(--theme-button-primary-text)] rounded-lg shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
              disabled={creating}
            >
              {creating ? "Creando..." : "Crear"}
            </button>
          </form>
        </section>

        {/* Tabla de pisos */}
        <section className="bg-white rounded-xl shadow p-4">
          <div className="flex justify-between items-center mb-4">
            <h3 className="font-semibold text-gray-700">Listado de pisos</h3>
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
            {pisos.length === 0 ? (
              <div className="text-center py-8 text-gray-500 text-sm">
                No hay pisos registrados.
              </div>
            ) : (
              [...pisos].sort((a, b) => sortDesc ? b.numero - a.numero : a.numero - b.numero).map((piso) => (
                <div key={piso.id} className="bg-gray-50 rounded-lg p-4 border border-gray-200">
                  <div className="space-y-3">
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <p className="text-xs text-gray-500 font-medium">Número</p>
                        <p className="text-sm font-semibold">{piso.numero}</p>
                      </div>
                      <div>
                        <p className="text-xs text-gray-500 font-medium">Tipo</p>
                        <p className="text-sm font-semibold">
                          {piso.tipo === "LABORATORIO" ? "Laboratorio" : "Aula"}
                        </p>
                      </div>
                    </div>

                    <div>
                      <p className="text-xs text-gray-500 font-medium">Nombre</p>
                      <p className="text-sm font-semibold">{piso.nombre}</p>
                    </div>

                    <div className="pt-3 border-t flex flex-col gap-2">
                      <button
                        onClick={() => setEditando(piso)}
                        className="w-full px-3 py-2 text-sm bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-medium"
                      >
                        Editar
                      </button>
                      <Link
                        href={`/admin/pisos/${piso.id}/layout`}
                        className="w-full px-3 py-2 text-sm bg-green-600 hover:bg-green-700 text-white rounded-lg font-medium text-center"
                      >
                        Ver layout
                      </Link>
                      <button
                        onClick={() => handleMostrarConfirmDelete(piso)}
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
            {pisos.length === 0 ? (
              <div className="p-8 bg-white text-center">
                <p className="text-sm text-gray-600">No hay pisos registrados.</p>
              </div>
            ) : (
              <>
                {/* Encabezado con fondo rojo */}
                <div className="overflow-x-auto x-scroll rounded-t-xl bg-[var(--brand-primary)]">
                  <table className="w-full text-sm" style={{ tableLayout: 'fixed' }}>
                    <colgroup>
                      <col style={{ width: '15%' }} />
                      <col style={{ width: '20%' }} />
                      <col style={{ width: '30%' }} />
                      <col style={{ width: '35%' }} />
                    </colgroup>
                    <thead className="text-white">
                      <tr>
                        <th className="px-4 py-3 font-semibold text-left whitespace-nowrap">Número</th>
                        <th className="px-4 py-3 font-semibold text-left whitespace-nowrap">Tipo</th>
                        <th className="px-4 py-3 font-semibold text-left whitespace-nowrap">Nombre</th>
                        <th className="px-4 py-3 font-semibold text-center whitespace-nowrap">Acciones</th>
                      </tr>
                    </thead>
                  </table>
                </div>

                {/* Cuerpo blanco */}
                <div className="overflow-x-auto x-scroll bg-white rounded-b-xl">
                  <table className="w-full text-sm" style={{ tableLayout: 'fixed' }}>
                    <colgroup>
                      <col style={{ width: '15%' }} />
                      <col style={{ width: '20%' }} />
                      <col style={{ width: '30%' }} />
                      <col style={{ width: '35%' }} />
                    </colgroup>
                    <tbody>
                      {[...pisos].sort((a, b) => sortDesc ? b.numero - a.numero : a.numero - b.numero).map((piso, idx) => (
                        <tr
                          key={piso.id}
                          className={`border-b border-gray-200 hover:bg-gray-50 transition ${
                            idx % 2 === 0 ? "bg-white" : "bg-gray-50/50"
                          }`}
                        >
                          <td className="px-4 py-3 font-medium">{piso.numero}</td>
                          <td className="px-4 py-3">
                            {piso.tipo === "LABORATORIO" ? "Laboratorio" : "Aula"}
                          </td>
                          <td className="px-4 py-3">{piso.nombre}</td>
                          <td className="px-4 py-3 text-center">
                            <div className="flex gap-2 justify-center items-center flex-wrap">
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
                                onClick={() => handleMostrarConfirmDelete(piso)}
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
      {confirmDelete.show && confirmDelete.piso && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50">
          <div className="bg-white rounded-xl shadow-lg p-6 w-96 relative">
            <div className="flex items-center gap-3 mb-3">
              <div className="w-3 h-3 rounded-full bg-red-500" />
              <h3 className="text-lg font-semibold text-gray-800">
                {confirmDelete.error ? "No se puede eliminar" : "Confirmar eliminación"}
              </h3>
            </div>

            {confirmDelete.error ? (
              <div className="space-y-4">
                <p className="text-sm text-gray-600">
                  {confirmDelete.error}
                </p>
                <div className="flex justify-end">
                  <button
                    onClick={() => setConfirmDelete({ show: false, piso: null })}
                    className="btn-secondary px-4 py-2 text-sm rounded"
                  >
                    Cerrar
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <p className="text-sm text-gray-600">
                  ¿Estás seguro de que deseas eliminar el piso{" "}
                  <span className="font-semibold">{confirmDelete.piso.nombre}</span>?
                </p>
                <p className="text-xs text-gray-500">
                  Esta acción no se puede deshacer.
                </p>
                <div className="flex justify-end gap-2">
                  <button
                    onClick={() => setConfirmDelete({ show: false, piso: null })}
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
            )}

            <button
              onClick={() => setConfirmDelete({ show: false, piso: null })}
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
