"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle, Edit2, Loader2, Plus, RefreshCcw, Trash2, XCircle } from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/api/client";

type Categoria = {
  id: number;
  nombre: string;
  descripcion?: string | null;
  activo: boolean;
  _count?: { registros: number };
};

const inputClass =
  "w-full rounded-xl border border-gray-300 bg-white px-3 py-2.5 text-sm text-gray-900 outline-none transition focus:border-[var(--brand-primary)] focus:ring-2 focus:ring-[var(--brand-primary)]/30 dark:border-zinc-600 dark:bg-zinc-800 dark:text-white";

export default function CategoriasMantencionPage() {
  const [categorias, setCategorias] = useState<Categoria[]>([]);
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [modalAbierto, setModalAbierto] = useState(false);
  const [editando, setEditando] = useState<Categoria | null>(null);
  const [nombre, setNombre] = useState("");
  const [descripcion, setDescripcion] = useState("");
  const [borrando, setBorrando] = useState<Categoria | null>(null);

  const cargar = useCallback(async () => {
    setCargando(true);
    setError(null);
    try {
      const res = await apiFetch("/api/admin/categorias-mantencion", { cache: "no-store" });
      if (res.status === 403) {
        setError("Solo un administrador puede gestionar el catálogo de mantenciones.");
        return;
      }
      if (!res.ok) {
        setError("No se pudo cargar el catálogo.");
        return;
      }
      setCategorias(await res.json());
    } catch (problema) {
      console.error("Error al cargar las categorías de mantención:", problema);
      setError("Ocurrió un error al cargar el catálogo.");
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  function abrirCrear() {
    setEditando(null);
    setNombre("");
    setDescripcion("");
    setModalAbierto(true);
  }

  function abrirEditar(categoria: Categoria) {
    setEditando(categoria);
    setNombre(categoria.nombre);
    setDescripcion(categoria.descripcion ?? "");
    setModalAbierto(true);
  }

  async function guardar(event: React.FormEvent) {
    event.preventDefault();
    if (!nombre.trim()) return;
    setGuardando(true);
    try {
      const res = await apiFetch(
        editando ? `/api/admin/categorias-mantencion/${editando.id}` : "/api/admin/categorias-mantencion",
        {
          method: editando ? "PUT" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ nombre: nombre.trim(), descripcion: descripcion.trim() || null }),
        },
      );
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        toast.error(data?.error ?? "No se pudo guardar la categoría");
        return;
      }
      toast.success(editando ? "Categoría actualizada" : "Categoría creada");
      setModalAbierto(false);
      await cargar();
    } catch (problema) {
      console.error("Error al guardar la categoría de mantención:", problema);
      toast.error("Ocurrió un error al guardar");
    } finally {
      setGuardando(false);
    }
  }

  async function alternarActivo(categoria: Categoria) {
    try {
      const res = await apiFetch(`/api/admin/categorias-mantencion/${categoria.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ activo: !categoria.activo }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        toast.error(data?.error ?? "No se pudo cambiar el estado");
        return;
      }
      await cargar();
    } catch (problema) {
      console.error("Error al cambiar el estado de la categoría:", problema);
      toast.error("Ocurrió un error");
    }
  }

  async function eliminar(categoria: Categoria) {
    try {
      const res = await apiFetch(`/api/admin/categorias-mantencion/${categoria.id}`, { method: "DELETE" });
      if (!res.ok && res.status !== 204) {
        const data = await res.json().catch(() => null);
        toast.error(data?.error ?? "No se pudo eliminar la categoría");
        return;
      }
      toast.success("Categoría eliminada");
      setBorrando(null);
      await cargar();
    } catch (problema) {
      console.error("Error al eliminar la categoría de mantención:", problema);
      toast.error("Ocurrió un error al eliminar");
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900 dark:text-white">Categorías de mantención</h1>
          <p className="text-sm text-gray-600 dark:text-gray-400">
            Con esto soporte clasifica el trabajo que registra.
          </p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => void cargar()}
            disabled={cargando}
            className="btn-secondary inline-flex h-10 items-center justify-center gap-2 rounded-xl px-3 text-sm font-medium disabled:opacity-50"
          >
            <RefreshCcw className={`h-4 w-4 ${cargando ? "animate-spin" : ""}`} />
            <span className="hidden sm:inline">Actualizar</span>
          </button>
          <button
            onClick={abrirCrear}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-[var(--theme-button-primary-bg)] px-4 text-sm font-medium text-[var(--theme-button-primary-text)] transition hover:bg-[var(--theme-button-primary-hover-bg)]"
          >
            <Plus className="h-4 w-4" />
            Nueva categoría
          </button>
        </div>
      </div>

      {error ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200">
          {error}
        </div>
      ) : (
        <section className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm dark:border-zinc-700 dark:bg-zinc-800">
          {cargando ? (
            <div className="flex items-center justify-center gap-2 py-10 text-gray-500 dark:text-gray-400">
              <RefreshCcw className="h-5 w-5 animate-spin" />
              Cargando...
            </div>
          ) : categorias.length === 0 ? (
            <p className="py-10 text-center text-sm text-gray-500 dark:text-gray-400">
              No hay categorías registradas.
            </p>
          ) : (
            <ul className="space-y-3">
              {categorias.map((categoria) => (
                <li
                  key={categoria.id}
                  className={`rounded-xl border p-4 transition ${
                    categoria.activo
                      ? "border-gray-200 dark:border-zinc-700"
                      : "border-gray-300 bg-gray-50 opacity-70 dark:border-zinc-600 dark:bg-zinc-900"
                  }`}
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0 flex-1">
                      <div className="mb-1 flex items-center gap-2">
                        <h3 className="text-base font-semibold text-gray-900 dark:text-white">
                          {categoria.nombre}
                        </h3>
                        <span title={categoria.activo ? "Activa" : "Inactiva"}>
                          {categoria.activo ? (
                            <CheckCircle className="h-4 w-4 text-green-600 dark:text-green-400" />
                          ) : (
                            <XCircle className="h-4 w-4 text-gray-400" />
                          )}
                        </span>
                      </div>
                      {categoria.descripcion && (
                        <p className="text-sm text-gray-600 dark:text-gray-400">{categoria.descripcion}</p>
                      )}
                      {Boolean(categoria._count?.registros) && (
                        <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                          {categoria._count!.registros} mantención(es) registradas
                        </p>
                      )}
                    </div>

                    <div className="flex shrink-0 flex-wrap gap-2">
                      <button
                        onClick={() => void alternarActivo(categoria)}
                        className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                          categoria.activo
                            ? "bg-gray-100 text-gray-700 hover:bg-gray-200 dark:bg-zinc-700 dark:text-gray-200 dark:hover:bg-zinc-600"
                            : "bg-green-100 text-green-700 hover:bg-green-200 dark:bg-green-500/20 dark:text-green-200"
                        }`}
                      >
                        {categoria.activo ? "Desactivar" : "Activar"}
                      </button>
                      <button
                        onClick={() => abrirEditar(categoria)}
                        className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-gray-600 transition hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-zinc-700"
                      >
                        <Edit2 className="h-3.5 w-3.5" />
                        Editar
                      </button>
                      <button
                        onClick={() =>
                          categoria._count?.registros
                            ? toast.error(
                                `Tiene ${categoria._count.registros} mantención(es). Desactívala en lugar de borrarla.`,
                              )
                            : setBorrando(categoria)
                        }
                        className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-red-600 transition hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-500/10"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Eliminar
                      </button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {modalAbierto && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" role="dialog" aria-modal="true">
          <form onSubmit={guardar} className="w-full max-w-lg rounded-xl bg-white shadow-lg dark:bg-zinc-800">
            <div className="border-b border-gray-200 px-5 py-4 dark:border-zinc-700">
              <h3 className="text-lg font-semibold text-gray-900 dark:text-white">
                {editando ? "Editar categoría" : "Nueva categoría"}
              </h3>
            </div>
            <div className="space-y-4 px-5 py-4">
              <div>
                <label className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300" htmlFor="nombre">
                  Nombre <span className="text-red-600 dark:text-red-400">*</span>
                </label>
                <input
                  id="nombre"
                  type="text"
                  className={inputClass}
                  value={nombre}
                  onChange={(event) => setNombre(event.target.value)}
                  placeholder="Ej: Software faltante"
                  maxLength={60}
                  autoFocus
                  required
                />
              </div>
              <div>
                <label
                  className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300"
                  htmlFor="descripcion"
                >
                  Descripción (opcional)
                </label>
                <textarea
                  id="descripcion"
                  className={`${inputClass} resize-none`}
                  rows={3}
                  maxLength={200}
                  value={descripcion}
                  onChange={(event) => setDescripcion(event.target.value)}
                  placeholder="Para qué sirve esta categoría..."
                />
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 border-t border-gray-200 px-5 py-4 dark:border-zinc-700">
              <button
                type="button"
                onClick={() => setModalAbierto(false)}
                disabled={guardando}
                className="btn-secondary h-9 rounded-xl px-4 text-sm"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={guardando || !nombre.trim()}
                className="inline-flex h-9 items-center gap-2 rounded-xl bg-[var(--theme-button-primary-bg)] px-4 text-sm font-medium text-[var(--theme-button-primary-text)] transition hover:bg-[var(--theme-button-primary-hover-bg)] disabled:opacity-50"
              >
                {guardando && <Loader2 className="h-4 w-4 animate-spin" />}
                {guardando ? "Guardando..." : editando ? "Guardar cambios" : "Crear"}
              </button>
            </div>
          </form>
        </div>
      )}

      {borrando && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-xl bg-white shadow-lg dark:bg-zinc-800">
            <div className="border-b border-gray-200 px-5 py-4 dark:border-zinc-700">
              <h3 className="text-lg font-semibold text-gray-900 dark:text-white">Eliminar categoría</h3>
            </div>
            <div className="px-5 py-4 text-sm text-gray-700 dark:text-gray-300">
              ¿Seguro que quieres eliminar <b>{borrando.nombre}</b>? No se puede deshacer.
            </div>
            <div className="flex items-center justify-end gap-2 border-t border-gray-200 px-5 py-4 dark:border-zinc-700">
              <button onClick={() => setBorrando(null)} className="btn-secondary h-9 rounded-xl px-3 text-sm">
                Cancelar
              </button>
              <button
                onClick={() => void eliminar(borrando)}
                className="h-9 rounded-xl bg-red-600 px-3 text-sm text-white transition hover:bg-red-700"
              >
                Sí, eliminar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
