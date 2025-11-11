"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Trash2, Undo2, Search, RefreshCcw } from "lucide-react";
import { getRealtimeClient } from "@/lib/realtime";

/* ========== Tipos ========== */
type Equipo = {
  id: number;
  codigoQR?: string | null;
  tipo?: { nombre: string } | string;
  marca?: { nombre: string } | null;
  modelo?: { nombre: string } | null;
  estadoOperativo: string;
  estadoTecnico: string;
  rol?: string | null;
};

const ESTADOS_OPERATIVOS = ["ACTIVO", "INACTIVO", "DADO_BAJA"] as const;
const ESTADOS_TECNICOS = ["OK", "FALLA_REPORTADA", "EN_REPARACION", "REPARADO"] as const;

/* ---------- helpers de estilo ---------- */
const btnGhost =
  "inline-flex items-center gap-2 h-9 px-3 sm:px-4 rounded-lg border border-gray-300 hover:bg-gray-50 text-sm whitespace-nowrap transition-colors";

/* ========== Modal simple reutilizable ========== */
function Modal({
  open,
  title,
  description,
  confirmText = "Aceptar",
  cancelText,
  variant = "default",
  onClose,
  onConfirm,
}: {
  open: boolean;
  title: string;
  description?: string | React.ReactNode;
  confirmText?: string;
  cancelText?: string;
  variant?: "default" | "danger" | "success";
  onClose: () => void;
  onConfirm?: () => void;
}) {
  if (!open) return null;
  const color =
    variant === "danger"
      ? "bg-red-600 hover:bg-red-700"
      : variant === "success"
      ? "bg-green-600 hover:bg-green-700"
      : "bg-gray-800 hover:bg-gray-900";

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4">
      <div className="w-full max-w-md rounded-xl bg-white shadow-lg">
        <div className="border-b px-5 py-4">
          <h3 className="text-lg font-semibold">{title}</h3>
        </div>
        <div className="px-5 py-4 text-sm text-gray-700">{description}</div>
        <div className="flex items-center justify-end gap-2 px-5 py-4 border-t">
          {cancelText && (
            <button onClick={onClose} className="h-9 rounded-lg border px-3 text-sm hover:bg-gray-50">
              {cancelText}
            </button>
          )}
          <button
            onClick={() => {
              if (onConfirm) onConfirm();
              else onClose();
            }}
            className={`h-9 rounded-lg px-3 text-sm text-white ${color}`}
          >
            {confirmText}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ========== Badges ========== */
function EstadoOperativoBadge({ estado }: { estado: string }) {
  const styles: Record<string, string> = {
    ACTIVO: "bg-green-100 text-green-700",
    INACTIVO: "bg-blue-100 text-blue-700",
    DADO_BAJA: "bg-red-100 text-red-700",
  };
  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${
        styles[estado] ?? "bg-gray-100 text-gray-700"
      }`}
    >
      {estado}
    </span>
  );
}

function EstadoTecnicoBadge({ estado }: { estado: string }) {
  const styles: Record<string, string> = {
    OK: "bg-green-100 text-green-700",
    FALLA_REPORTADA: "bg-red-100 text-red-700",
    EN_REPARACION: "bg-yellow-100 text-yellow-800",
    REPARADO: "bg-teal-100 text-teal-700",
  };
  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${
        styles[estado] ?? "bg-gray-100 text-gray-700"
      }`}
    >
      {estado}
    </span>
  );
}

function RolBadge({ rol }: { rol?: string | null }) {
  if (!rol) return <span className="text-gray-400">—</span>;
  const styles: Record<string, string> = {
    DOCENTE: "bg-indigo-100 text-indigo-700",
    ESTUDIANTE: "bg-blue-100 text-blue-700",
  };
  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${
        styles[rol] ?? "bg-slate-100 text-slate-700"
      }`}
    >
      {rol}
    </span>
  );
}

/* ================================================================== */

export default function DadosDeBajaPage() {
  const [items, setItems] = useState<Equipo[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");

  // Estados de loading para acciones específicas
  const [restoringId, setRestoringId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  // modal
  const [modal, setModal] = useState<{
    open: boolean;
    title: string;
    descr?: React.ReactNode;
    onYes?: () => void;
    variant?: "danger" | "success" | "default";
  }>({ open: false, title: "" });

  function openModal(
    title: string,
    descr?: React.ReactNode,
    onYes?: () => void,
    variant: "danger" | "success" | "default" = "default"
  ) {
    setModal({ open: true, title, descr, onYes, variant });
  }

  async function load() {
    setLoading(true);
    try {
      const res = await fetch("/api/equipos_api?estado=DADO_BAJA", { cache: "no-store" });
      const data = await res.json();
      setItems(Array.isArray(data) ? data : []);
    } catch {
      setItems([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();

    // Sincronización en tiempo real con Firebase o BroadcastChannel
    const client = getRealtimeClient();

    const unsub = client.subscribe("equipos-updated", (data) => {
      console.log('🔔 Evento equipos-updated recibido en /admin/equipos/baja:', data);
      console.log('♻️ Recargando equipos dados de baja...');
      load();
    });

    return () => {
      unsub();
    };
  }, []);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return items;
    return items.filter((e) =>
      [e.codigoQR ?? "", typeof e.tipo === "string" ? e.tipo : e.tipo?.nombre ?? "", e.marca?.nombre ?? "", e.modelo?.nombre ?? ""]
        .join(" ")
        .toLowerCase()
        .includes(needle)
    );
  }, [items, q]);

  async function eliminarDef(id: number) {
    openModal(
      "Eliminar definitivamente",
      <p className="text-sm">
        Esta acción <b>no se puede deshacer</b>. Se eliminará el equipo del sistema.
      </p>,
      async () => {
        setModal((m) => ({ ...m, open: false }));
        setDeletingId(id);
        try {
          const res = await fetch(`/api/equipos_api/${id}`, { method: "DELETE" });
          if (res.ok) {
            openModal("Eliminado", "El equipo fue eliminado.", undefined, "success");
            load();
          } else {
            const e = await res.json().catch(() => ({}));
            openModal("No se pudo eliminar", e?.error || "Intenta nuevamente.", undefined, "danger");
          }
        } finally {
          setDeletingId(null);
        }
      },
      "danger"
    );
  }

  async function restaurarInactivo(id: number) {
    setRestoringId(id);
    try {
      const res = await fetch(`/api/equipos_api/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ estadoOperativo: "INACTIVO" }),
      });
      if (res.ok) {
        openModal("Restaurado", "El equipo fue restaurado a INACTIVO (estado técnico se mantiene).", undefined, "success");
        load();
      } else {
        const e = await res.json().catch(() => ({}));
        openModal("Error al restaurar", e?.error || "Intenta nuevamente.", undefined, "danger");
      }
    } finally {
      setRestoringId(null);
    }
  }

  return (
    <section className="w-full min-h-[65dvh] pb-6 px-4 sm:px-6 lg:px-8 pt-4 md:pt-4 max-w-[1600px] mx-auto">

      <Modal
        open={modal.open}
        title={modal.title}
        description={modal.descr}
        confirmText={modal.onYes ? "Sí, continuar" : "Ok"}
        cancelText={modal.onYes ? "Cancelar" : undefined}
        variant={modal.variant ?? "default"}
        onClose={() => setModal((m) => ({ ...m, open: false }))}
        onConfirm={modal.onYes}
      />

      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-4">
        <h1 className="text-xl sm:text-2xl font-semibold">Equipos dados de baja</h1>
        <div className="flex items-center gap-2">
          <button onClick={load} className={`${btnGhost} disabled:opacity-50 disabled:cursor-not-allowed`} aria-label="Actualizar lista" disabled={loading}>
            <RefreshCcw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
            <span className="hidden sm:inline">{loading ? "Actualizando..." : "Actualizar"}</span>
          </button>
          <Link href="/admin/equipos" className={btnGhost}>
            <ArrowLeft className="w-4 h-4" />
            <span className="hidden sm:inline">Volver</span>
          </Link>
        </div>
      </div>

      {/* Toolbar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-4">
        <div className="relative w-full sm:w-96">
          <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <label htmlFor="buscador" className="sr-only">
            Buscar
          </label>
          <input
            id="buscador"
            className="w-full border rounded-lg pl-10 pr-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-red-500/30 focus:border-red-500"
            placeholder="Buscar…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <div className="text-sm text-gray-500 text-right text">Total: {filtered.length}</div>
      </div>

      {/* Vista móvil - Cards */}
      <div className="md:hidden space-y-3">
        {loading ? (
          <div className="bg-white rounded-xl p-4 shadow-md">
            <p className="text-sm text-gray-600">Cargando...</p>
          </div>
        ) : filtered.length === 0 ? (
          <div className="bg-white rounded-xl p-6 shadow-md text-center">
            <p className="text-sm text-gray-600">No hay equipos dados de baja que coincidan con la búsqueda.</p>
          </div>
        ) : (
          filtered.map((e) => {
            const tipoTxt = typeof e.tipo === "string" ? e.tipo : e.tipo?.nombre ?? "—";
            return (
              <div key={e.id} className="bg-white rounded-xl p-4 shadow-md border border-gray-200">
                <div className="space-y-3">
                  <div className="flex justify-between items-start gap-2">
                    <div>
                      <p className="text-xs text-gray-500 font-medium">Código QR</p>
                      <p className="text-sm font-semibold break-all">{e.codigoQR ?? "—"}</p>
                    </div>
                    <div className="flex flex-col gap-1">
                      <EstadoOperativoBadge estado={e.estadoOperativo} />
                      <EstadoTecnicoBadge estado={e.estadoTecnico} />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <p className="text-xs text-gray-500 font-medium">Tipo</p>
                      <p className="text-sm font-semibold">{tipoTxt}</p>
                    </div>
                    <div>
                      <p className="text-xs text-gray-500 font-medium">Rol</p>
                      <RolBadge rol={e.rol} />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <p className="text-xs text-gray-500 font-medium">Marca</p>
                      <p className="text-sm font-semibold">{e.marca?.nombre ?? "—"}</p>
                    </div>
                    <div>
                      <p className="text-xs text-gray-500 font-medium">Modelo</p>
                      <p className="text-sm font-semibold">{e.modelo?.nombre ?? "—"}</p>
                    </div>
                  </div>

                  <div className="pt-3 border-t space-y-2">
                    <button
                      className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-sm bg-green-600 hover:bg-green-700 text-white rounded-lg font-semibold disabled:opacity-50 disabled:cursor-not-allowed"
                      onClick={() => restaurarInactivo(e.id)}
                      disabled={restoringId === e.id}
                    >
                      <Undo2 className="w-4 h-4" />
                      {restoringId === e.id ? "Restaurando..." : "Restaurar a Inactivo"}
                    </button>

                    <button
                      className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-sm bg-red-600 hover:bg-red-700 text-white rounded-lg font-semibold disabled:opacity-50 disabled:cursor-not-allowed"
                      onClick={() => eliminarDef(e.id)}
                      disabled={deletingId === e.id}
                    >
                      <Trash2 className="w-4 h-4" />
                      {deletingId === e.id ? "Eliminando..." : "Eliminar definitivamente"}
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

{/* Vista desktop - Tabla */}
<div className="hidden md:block rounded-xl ring-1 ring-inset ring-gray-200 shadow-md overflow-hidden">
  {loading ? (
    <p className="p-4 bg-white">Cargando...</p>
  ) : filtered.length === 0 ? (
    <div className="p-8 bg-white text-center">
      <p className="text-sm text-gray-600">
        No hay equipos dados de baja que coincidan con la búsqueda.
      </p>
    </div>
  ) : (
    <>
      {/* Encabezado rojo con bordes superiores redondeados */}
      <div className="overflow-x-auto x-scroll rounded-t-xl bg-red-600">
        <table className="w-full text-sm text-gray-700" style={{ tableLayout: 'fixed' }}>
          <colgroup>
            <col style={{ width: '18%' }} />
            <col style={{ width: '15%' }} />
            <col style={{ width: '15%' }} />
            <col style={{ width: '15%' }} />
            <col style={{ width: '12%' }} />
            <col style={{ width: '12%' }} />
            <col style={{ width: '13%' }} />
          </colgroup>
          <thead className="text-white">
            <tr>
              <th className="px-4 py-3 font-semibold text-left whitespace-nowrap">CÓDIGO QR</th>
              <th className="px-4 py-3 font-semibold text-left whitespace-nowrap">TIPO</th>
              <th className="px-4 py-3 font-semibold text-left whitespace-nowrap">MARCA</th>
              <th className="px-4 py-3 font-semibold text-left whitespace-nowrap">MODELO</th>
              <th className="px-4 py-3 font-semibold text-left whitespace-nowrap">ROL</th>
              <th className="px-4 py-3 font-semibold text-left whitespace-nowrap">ESTADO OP.</th>
              <th className="px-4 py-3 font-semibold text-left whitespace-nowrap">ESTADO TÉC.</th>
              <th className="px-4 py-3 font-semibold text-left whitespace-nowrap">ACCIONES</th>
            </tr>
          </thead>
        </table>
      </div>

      {/* Cuerpo blanco con bordes inferiores redondeados */}
      <div className="overflow-x-auto x-scroll bg-white rounded-b-xl">
        <table className="w-full text-sm text-gray-700" style={{ tableLayout: 'fixed' }}>
          <colgroup>
            <col style={{ width: '18%' }} />
            <col style={{ width: '15%' }} />
            <col style={{ width: '15%' }} />
            <col style={{ width: '15%' }} />
            <col style={{ width: '12%' }} />
            <col style={{ width: '12%' }} />
            <col style={{ width: '13%' }} />
          </colgroup>
          <tbody>
            {filtered.map((e, idx) => {
              const tipoTxt =
                typeof e.tipo === "string" ? e.tipo : e.tipo?.nombre ?? "—";
              return (
                <tr
                  key={e.id}
                  className={`border-b border-gray-200 hover:bg-gray-50 transition ${
                    idx % 2 === 0 ? "bg-white" : "bg-gray-50/50"
                  }`}
                >
                  <td className="px-4 py-3 font-medium break-all">
                    {e.codigoQR ?? "—"}
                  </td>
                  <td className="px-4 py-3 font-semibold">{tipoTxt}</td>
                  <td className="px-4 py-3 font-semibold">
                    {e.marca?.nombre ?? "—"}
                  </td>
                  <td className="px-4 py-3 font-semibold">
                    {e.modelo?.nombre ?? "—"}
                  </td>
                  <td className="px-4 py-3">
                    <RolBadge rol={e.rol} />
                  </td>
                  <td className="px-4 py-3">
                    <EstadoOperativoBadge estado={e.estadoOperativo} />
                  </td>
                  <td className="px-4 py-3">
                    <EstadoTecnicoBadge estado={e.estadoTecnico} />
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:gap-2">
                      <button
                        className="inline-flex items-center justify-center gap-1 px-3 py-1.5 text-sm text-green-600 hover:text-green-800 font-semibold whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed"
                        onClick={() => restaurarInactivo(e.id)}
                        disabled={restoringId === e.id}
                      >
                        <Undo2 className="w-4 h-4" />
                        {restoringId === e.id ? "Restaurando..." : "Restaurar"}
                      </button>

                      <button
                        className="inline-flex items-center justify-center gap-1 px-3 py-1.5 text-sm text-red-600 hover:text-red-800 font-semibold whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed"
                        onClick={() => eliminarDef(e.id)}
                        disabled={deletingId === e.id}
                      >
                        <Trash2 className="w-4 h-4" />
                        {deletingId === e.id ? "Eliminando..." : "Eliminar"}
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  )}
</div>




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
    </section>
  );
}
