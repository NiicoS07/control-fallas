"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle, Edit2, Loader2, Plus, RefreshCcw, Trash2, XCircle } from "lucide-react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { toast } from "sonner";
import { apiFetch } from "@/lib/api/client";
import { SkeletonCard } from "@/components/ui/Skeleton";

type Categoria = {
  id: number;
  nombre: string;
  descripcion?: string | null;
  activo: boolean;
  _count?: { registros: number };
};

const inputClass =
  "w-full rounded-xl border border-gray-300 bg-white px-3 py-2.5 text-sm text-gray-900 outline-none transition focus:border-[var(--brand-primary)] focus:ring-2 focus:ring-[var(--brand-primary)]/30 dark:border-zinc-600 dark:bg-zinc-800 dark:text-white";

/**
 * Modal sobre toda la ventana. Va por un portal (Radix Dialog, como
 * `TicketDetalleModal`): el `<div fixed>` anterior vivía dentro del contenedor
 * de la página y su capa oscura no cubría la franja superior. Además cierra
 * con Esc, atrapa el foco y lo devuelve al botón que lo abrió.
 */
function ModalShell({
  open,
  onClose,
  title,
  description,
  bloqueado = false,
  maxWidth = "max-w-lg",
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description: string;
  bloqueado?: boolean;
  maxWidth?: string;
  children: React.ReactNode;
}) {
  return (
    <DialogPrimitive.Root
      open={open}
      onOpenChange={(siguiente) => {
        // Mientras se guarda no se cierra: dejaría la mutación sin quien la reporte.
        if (!siguiente && !bloqueado) onClose();
      }}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/40" />
        <DialogPrimitive.Content
          className={`fixed left-1/2 top-1/2 z-50 max-h-[90vh] w-[calc(100%-2rem)] ${maxWidth} -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl bg-white shadow-lg dark:bg-zinc-800`}
          onEscapeKeyDown={(evento) => {
            if (bloqueado) evento.preventDefault();
          }}
          onPointerDownOutside={(evento) => {
            if (bloqueado) evento.preventDefault();
          }}
        >
          <div className="border-b border-gray-200 px-5 py-4 dark:border-zinc-700">
            <DialogPrimitive.Title className="text-lg font-semibold text-gray-900 dark:text-white">
              {title}
            </DialogPrimitive.Title>
            <DialogPrimitive.Description className="sr-only">{description}</DialogPrimitive.Description>
          </div>
          {children}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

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
  const [viendo, setViendo] = useState<Categoria | null>(null);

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
            <div className="space-y-3" aria-busy="true" aria-label="Cargando categorías">
              <SkeletonCard className="h-24" />
              <SkeletonCard className="h-24" />
              <SkeletonCard className="h-24" />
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
                    <button
                      type="button"
                      onClick={() => setViendo(categoria)}
                      className="min-w-0 flex-1 rounded-lg text-left outline-none transition focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)]/40"
                      aria-label={`Ver detalle de ${categoria.nombre}`}
                    >
                      <span className="mb-1 flex items-center gap-2">
                        <span className="text-base font-semibold text-gray-900 dark:text-white">
                          {categoria.nombre}
                        </span>
                        <span title={categoria.activo ? "Activa" : "Inactiva"}>
                          {categoria.activo ? (
                            <CheckCircle className="h-4 w-4 text-green-600 dark:text-green-400" />
                          ) : (
                            <XCircle className="h-4 w-4 text-gray-400" />
                          )}
                        </span>
                      </span>
                      {categoria.descripcion && (
                        <span className="line-clamp-2 block text-sm text-gray-600 dark:text-gray-400">{categoria.descripcion}</span>
                      )}
                      {Boolean(categoria._count?.registros) && (
                        <span className="mt-1 block text-xs text-gray-500 dark:text-gray-400">
                          {categoria._count!.registros} mantención(es) registradas
                        </span>
                      )}
                    </button>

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

      <ModalShell
        open={modalAbierto}
        onClose={() => setModalAbierto(false)}
        title={editando ? "Editar categoría" : "Nueva categoría"}
        description="Nombre y descripción de la categoría de mantención."
        bloqueado={guardando}
      >
        <form onSubmit={guardar}>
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
      </ModalShell>

      <ModalShell
        open={viendo !== null}
        onClose={() => setViendo(null)}
        title={viendo?.nombre ?? "Categoría"}
        description="Detalle de la categoría de mantención."
      >
        {viendo && (
          <>
            <div className="space-y-4 px-5 py-4">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${
                    viendo.activo
                      ? "bg-green-100 text-green-800 dark:bg-green-500/20 dark:text-green-200"
                      : "bg-gray-100 text-gray-700 dark:bg-zinc-700 dark:text-gray-200"
                  }`}
                >
                  {viendo.activo ? <CheckCircle className="h-3.5 w-3.5" /> : <XCircle className="h-3.5 w-3.5" />}
                  {viendo.activo ? "Activa" : "Inactiva"}
                </span>
                <span className="text-xs text-gray-500 dark:text-gray-400">
                  {viendo._count?.registros
                    ? `${viendo._count.registros} mantención(es) registradas`
                    : "Sin mantenciones registradas"}
                </span>
              </div>
              <div>
                <h4 className="mb-1 text-sm font-medium text-gray-700 dark:text-gray-300">Descripción</h4>
                <p className="whitespace-pre-wrap break-words text-sm text-gray-700 dark:text-gray-300">
                  {viendo.descripcion?.trim() || (
                    <span className="text-gray-500 dark:text-gray-400">Esta categoría no tiene descripción.</span>
                  )}
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 border-t border-gray-200 px-5 py-4 dark:border-zinc-700">
              <button type="button" onClick={() => setViendo(null)} className="btn-secondary h-9 rounded-xl px-4 text-sm">
                Cerrar
              </button>
              <button
                type="button"
                onClick={() => {
                  const categoria = viendo;
                  setViendo(null);
                  abrirEditar(categoria);
                }}
                className="inline-flex h-9 items-center gap-2 rounded-xl bg-[var(--theme-button-primary-bg)] px-4 text-sm font-medium text-[var(--theme-button-primary-text)] transition hover:bg-[var(--theme-button-primary-hover-bg)]"
              >
                <Edit2 className="h-4 w-4" />
                Editar
              </button>
            </div>
          </>
        )}
      </ModalShell>

      <ModalShell
        open={borrando !== null}
        onClose={() => setBorrando(null)}
        title="Eliminar categoría"
        description="Confirmación para eliminar la categoría de mantención."
        maxWidth="max-w-md"
      >
        {borrando && (
          <>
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
          </>
        )}
      </ModalShell>
    </div>
  );
}
