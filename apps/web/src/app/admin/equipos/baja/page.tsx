"use client";
import { apiFetch } from "@/lib/api/client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { esClicNormal } from "@/lib/esClicNormal";
import { ArrowLeft, Trash2, Undo2, Search, RefreshCw, X } from "lucide-react";
import { getRealtimeClient, getRealtimeProviderName } from "@/lib/realtime";
import { queryKeys } from "@/lib/realtime/query-keys";
import { useTenantId } from "@/hooks/useRealtimeLabs";
import { SkeletonCard, SkeletonTable } from "@/components/ui/Skeleton";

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

const btnGhost =
  "inline-flex items-center gap-2 h-9 px-3 sm:px-4 rounded-lg border border-gray-300 hover:bg-gray-50 text-sm whitespace-nowrap transition-colors";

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
  if (!rol) return <span className="text-gray-400">-</span>;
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

export default function DadosDeBajaPage() {
  const [items, setItems] = useState<Equipo[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const [detalleEquipo, setDetalleEquipo] = useState<Equipo | null>(null);

  const [restoringId, setRestoringId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const tenantId = useTenantId();

  useEffect(() => {
    load();

    const client = getRealtimeClient();
    // Esta vista no filtra por lab/aula: cualquier alta/baja/movimiento de
    // equipo puede afectar la lista de "dados de baja", así que con el
    // provider socket se escucha la lista completa de equipos (queryKey
    // real); con broadcast/firebase se mantiene el canal legacy.
    const isSocket = getRealtimeProviderName() === "socket";
    const channels = isSocket && tenantId ? [queryKeys.equipmentList(tenantId)] : ["equipos-updated"];
    if (isSocket && !tenantId) return;
    const unsubs = channels.map((ch) => client.subscribe(ch, () => load()));
    return () => unsubs.forEach((unsub) => unsub());
  }, [tenantId]);

  async function load() {
    setLoading(true);
    try {
      const res = await apiFetch("/api/equipos_api?estadoOperativo=DADO_BAJA&incluirBaja=1", { cache: "no-store" });
      const data = await res.json();
      const soloBaja = Array.isArray(data) ? data.filter((e: any) => e.estadoOperativo === "DADO_BAJA") : [];
      setItems(soloBaja);
    } catch {
      setItems([]);
    } finally {
      setLoading(false);
    }
  }

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const base = items.filter((e) => e.estadoOperativo === "DADO_BAJA");
    if (!needle) return base;
    return base.filter((e) =>
      [e.codigoQR ?? "", typeof e.tipo === "string" ? e.tipo : e.tipo?.nombre ?? "", e.marca?.nombre ?? "", e.modelo?.nombre ?? ""]
        .join(" ")
        .toLowerCase()
        .includes(needle)
    );
  }, [items, q]);

  async function eliminarDef(id: number) {
    setDeletingId(id);
    try {
      const res = await apiFetch(`/api/equipos_api/${id}`, { method: "DELETE" });
      if (!res.ok) {
        throw new Error("No se pudo eliminar");
      }
      await load();
    } catch (e) {
      console.error("Error al eliminar:", e);
    } finally {
      setDeletingId(null);
    }
  }

  async function restaurarInactivo(id: number) {
    setRestoringId(id);
    try {
      const res = await apiFetch(`/api/equipos_api/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ estadoOperativo: "INACTIVO" }),
      });
      if (!res.ok) {
        throw new Error("No se pudo restaurar");
      }
      await load();
    } catch (e) {
      console.error("Error al restaurar:", e);
    } finally {
      setRestoringId(null);
    }
  }

  return (
    <section className="w-full min-h-[65dvh] pb-6 px-4 sm:px-6 lg:px-8 pt-4 md:pt-4 max-w-[1600px] mx-auto">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-4">
        <h1 className="text-xl sm:text-2xl font-semibold">Equipos dados de baja</h1>
        <div className="flex items-center gap-2">
          <button onClick={load} className={`${btnGhost} disabled:opacity-50 disabled:cursor-not-allowed`} aria-label="Actualizar lista" disabled={loading}>
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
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
            className="w-full border rounded-lg pl-10 pr-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]/30 focus:border-[var(--brand-primary)]"
            placeholder="Buscar..."
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <div className="text-sm text-gray-500 text-right">Total: {filtered.length}</div>
      </div>

      {/* Vista móvil - Cards */}
      <div className="md:hidden space-y-3">
        {loading ? (
          <div className="space-y-3" aria-busy="true" aria-label="Cargando equipos dados de baja">
            <SkeletonCard /><SkeletonCard /><SkeletonCard />
          </div>
        ) : filtered.length === 0 ? (
          <div className="bg-white rounded-xl p-6 shadow-md text-center">
            <p className="text-sm text-gray-600">No hay equipos dados de baja que coincidan con la búsqueda.</p>
          </div>
        ) : (
          filtered.map((e) => {
            const tipoTxt = typeof e.tipo === "string" ? e.tipo : e.tipo?.nombre ?? "-";
            return (
              <div key={e.id} className="bg-white rounded-xl p-4 shadow-md border border-gray-200">
                <div className="space-y-3">
                  <div className="flex justify-between items-start gap-2">
                    <div>
                      <p className="text-xs text-gray-500 font-medium">Código QR</p>
                      <p className="text-sm font-semibold break-all">{e.codigoQR ?? "-"}</p>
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
                      <p className="text-sm font-semibold">{e.marca?.nombre ?? "-"}</p>
                    </div>
                    <div>
                      <p className="text-xs text-gray-500 font-medium">Modelo</p>
                      <p className="text-sm font-semibold">{e.modelo?.nombre ?? "-"}</p>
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

      {/* Vista desktop - Tabla simple con modal de detalle */}
      <div className="hidden md:block rounded-xl ring-1 ring-inset ring-gray-200 shadow-md overflow-hidden">
        {loading ? (
          <SkeletonTable rows={7} columns={5} />
        ) : filtered.length === 0 ? (
          <div className="p-8 bg-white text-center">
            <p className="text-sm text-gray-600">No hay equipos dados de baja que coincidan con la búsqueda.</p>
          </div>
        ) : (
          <div className="overflow-x-auto x-scroll bg-white">
            <table className="w-full text-sm text-gray-700">
              <thead className="bg-red-600 text-white">
                <tr>
                  <th className="px-4 py-3 text-left font-semibold">Cod. QR</th>
                  <th className="px-4 py-3 text-left font-semibold">Tipo</th>
                  <th className="px-4 py-3 text-left font-semibold">Rol</th>
                  <th className="px-4 py-3 text-left font-semibold">Estado técnico</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((e, idx) => {
                  const tipoTxt = typeof e.tipo === "string" ? e.tipo : e.tipo?.nombre ?? "-";
                  return (
                    <tr
                      key={e.id}
                      className={`relative border-b border-gray-200 hover:bg-gray-50 transition ${
                        idx % 2 === 0 ? "bg-white" : "bg-gray-50/50"
                      }`}
                    >
                      <td className="px-4 py-3 font-semibold break-all"><Link href={`/equipos/detalle/${e.id}`} aria-label={`Ver detalle de equipo dado de baja ${e.codigoQR ?? e.id}`} onClick={(event) => {
                        if (!esClicNormal(event)) return;
                        event.preventDefault();
                        setDetalleEquipo(e);
                      }} className="before:absolute before:inset-0 hover:underline focus-visible:outline-none focus-visible:before:ring-2 focus-visible:before:ring-inset focus-visible:before:ring-[var(--brand-primary)]">{e.codigoQR ?? "Ver equipo"}</Link></td>
                      <td className="px-4 py-3 font-semibold">{tipoTxt}</td>
                      <td className="px-4 py-3">
                        <RolBadge rol={e.rol} />
                      </td>
                      <td className="px-4 py-3">
                        <EstadoTecnicoBadge estado={e.estadoTecnico} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal detalle */}
      {detalleEquipo && (
        <div
          className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
          onClick={() => setDetalleEquipo(null)}
        >
          <div
            className="bg-white rounded-xl shadow-2xl w-full max-w-md overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b flex items-center justify-between">
              <div>
                <p className="text-xs text-gray-500">Equipo dado de baja</p>
                <h3 className="text-lg font-semibold break-all">{detalleEquipo.codigoQR ?? "Sin código"}</h3>
              </div>
              <button
                onClick={() => setDetalleEquipo(null)}
                className="p-2 rounded-full hover:bg-gray-100 transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="px-5 py-4 space-y-3 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-gray-500">Tipo</span>
                <span className="font-medium">{typeof detalleEquipo.tipo === "string" ? detalleEquipo.tipo : detalleEquipo.tipo?.nombre ?? "-"}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-gray-500">Rol</span>
                <RolBadge rol={detalleEquipo.rol} />
              </div>
              <div className="flex items-center justify-between">
                <span className="text-gray-500">Marca</span>
                <span className="font-medium">{typeof detalleEquipo.marca === "string" ? detalleEquipo.marca : detalleEquipo.marca?.nombre ?? "-"}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-gray-500">Modelo</span>
                <span className="font-medium">{typeof detalleEquipo.modelo === "string" ? detalleEquipo.modelo : detalleEquipo.modelo?.nombre ?? "-"}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-gray-500">Estado técnico</span>
                <EstadoTecnicoBadge estado={detalleEquipo.estadoTecnico} />
              </div>
              <div className="flex items-center justify-between">
                <span className="text-gray-500">Estado operativo</span>
                <EstadoOperativoBadge estado={detalleEquipo.estadoOperativo} />
              </div>
            </div>
            <div className="px-5 py-4 border-t flex flex-col gap-2 sm:flex-row sm:justify-end">
              <button
                className="inline-flex items-center justify-center gap-2 px-4 py-2 text-sm bg-green-600 hover:bg-green-700 text-white rounded-lg disabled:opacity-50 disabled:cursor-not-allowed"
                onClick={() => {
                  restaurarInactivo(detalleEquipo.id);
                  setDetalleEquipo(null);
                }}
                disabled={restoringId === detalleEquipo.id}
              >
                <Undo2 className="w-4 h-4" />
                {restoringId === detalleEquipo.id ? "Restaurando..." : "Restaurar a INACTIVO"}
              </button>
              <button
                className="inline-flex items-center justify-center gap-2 px-4 py-2 text-sm bg-red-600 hover:bg-red-700 text-white rounded-lg disabled:opacity-50 disabled:cursor-not-allowed"
                onClick={() => {
                  eliminarDef(detalleEquipo.id);
                  setDetalleEquipo(null);
                }}
                disabled={deletingId === detalleEquipo.id}
              >
                <Trash2 className="w-4 h-4" />
                {deletingId === detalleEquipo.id ? "Eliminando..." : "Eliminar definitivamente"}
              </button>
            </div>
          </div>
        </div>
      )}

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
