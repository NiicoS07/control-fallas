"use client";

import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { CheckCircle, Loader2 } from "lucide-react";
import { apiFetch } from "@/lib/api/client";
import { publicarTicketMutado } from "@/lib/realtime/ticket-events";
import {
  evaluarCierreSolicitud,
  necesitaCategoriaAlCerrar,
  puedeCerrarSolicitud,
  requiereComentarioAlCerrar,
} from "@/lib/tickets/solicitud-ejecucion";
import type { TicketDetalle } from "./ticket-detalle-types";

type Categoria = { id: number; nombre: string };

const ESTADOS_SIN_CIERRE = ["CERRADO", "CANCELADO"];

/**
 * Botón de cierre de una SOLICITUD, con las reglas del servidor
 * (`assertSolicitudCerrable` / `close/route.ts`): bloqueado mientras queden
 * equipos pendientes o con falla; con omitidos pide un comentario; y si es
 * de laboratorio y no trae categoría todavía, la pide para anotar el
 * registro de mantención al cerrar (una solicitud de aula no la pide: esa
 * es la excepción conocida y documentada en el ticket del servidor).
 */
export default function SolicitudCerrar({
  ticket,
  onCambiado,
}: {
  ticket: TicketDetalle;
  onCambiado: () => void;
}) {
  const { data: session } = useSession();
  const usuario = session?.user as { id?: string; rol?: string } | undefined;

  const [abierto, setAbierto] = useState(false);
  const [comentario, setComentario] = useState("");
  const [categoriaId, setCategoriaId] = useState("");
  const [categorias, setCategorias] = useState<Categoria[]>([]);
  const [cargandoCategorias, setCargandoCategorias] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const items = (ticket.itemsEquipo ?? []).map((item) => ({
    id: item.id,
    equipoId: item.equipoId,
    resultado: item.resultado ?? null,
  }));
  const { bloqueados, omitidos } = evaluarCierreSolicitud(items);
  const necesitaComentario = requiereComentarioAlCerrar(items);
  const necesitaCategoria = necesitaCategoriaAlCerrar(ticket);

  useEffect(() => {
    if (!abierto || !necesitaCategoria || categorias.length > 0) return;
    let vigente = true;
    setCargandoCategorias(true);
    apiFetch("/api/mantenciones/categorias", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : []))
      .then((data) => {
        if (vigente) setCategorias(Array.isArray(data) ? data : []);
      })
      .catch(() => {})
      .finally(() => {
        if (vigente) setCargandoCategorias(false);
      });
    return () => {
      vigente = false;
    };
  }, [abierto, necesitaCategoria, categorias.length]);

  if (!puedeCerrarSolicitud(usuario, ticket)) return null;
  if (ESTADOS_SIN_CIERRE.includes(ticket.estado)) return null;

  async function confirmar() {
    if (bloqueados.length) return;
    if (necesitaComentario && !comentario.trim()) {
      setError("Para cerrar con equipos omitidos hay que dejar un comentario de cierre");
      return;
    }
    if (necesitaCategoria && !categoriaId) {
      setError("Indica la categoría de mantención con la que se anota el cierre");
      return;
    }
    setGuardando(true);
    setError(null);
    try {
      const response = await apiFetch(`/api/tickets/${ticket.id}/close`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          comentario: comentario.trim() || undefined,
          categoriaId: categoriaId ? Number(categoriaId) : undefined,
        }),
      });
      publicarTicketMutado(response.ok, ticket.id, ["closed"]);
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(payload?.error || "No se pudo cerrar la solicitud");
      setAbierto(false);
      setComentario("");
      setCategoriaId("");
      onCambiado();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "No se pudo cerrar la solicitud");
    } finally {
      setGuardando(false);
    }
  }

  if (!abierto) {
    return (
      <div className="bg-white dark:bg-zinc-800 border border-gray-200 dark:border-zinc-700 rounded-xl shadow-sm p-6 mb-6">
        <button
          type="button"
          onClick={() => setAbierto(true)}
          disabled={bloqueados.length > 0}
          className="inline-flex items-center gap-2 rounded-lg bg-[var(--theme-button-primary-bg)] hover:bg-[var(--theme-button-primary-hover-bg)] text-[var(--theme-button-primary-text)] px-4 py-2 text-sm font-medium transition disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <CheckCircle className="w-4 h-4" />
          Cerrar solicitud
        </button>
        {bloqueados.length > 0 && (
          <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
            Quedan {bloqueados.length} equipo{bloqueados.length !== 1 ? "s" : ""} pendiente
            {bloqueados.length !== 1 ? "s" : ""} o con falla: marca el resultado de todos antes de cerrar.
          </p>
        )}
        {bloqueados.length === 0 && omitidos.length > 0 && (
          <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
            {omitidos.length} equipo{omitidos.length !== 1 ? "s" : ""} omitido{omitidos.length !== 1 ? "s" : ""}: el
            cierre va a quedar marcado "con excepciones".
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="bg-white dark:bg-zinc-800 border border-gray-200 dark:border-zinc-700 rounded-xl shadow-sm p-6 mb-6">
      <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-3">Cerrar solicitud</h2>

      {necesitaCategoria && (
        <div className="mb-3">
          <label htmlFor="categoria-cierre" className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">
            Categoría de mantención
          </label>
          <select
            id="categoria-cierre"
            value={categoriaId}
            onChange={(e) => setCategoriaId(e.target.value)}
            disabled={guardando || cargandoCategorias}
            className="w-full rounded-lg border border-gray-300 dark:border-zinc-600 bg-white dark:bg-zinc-900 px-3 py-2 text-sm text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)] disabled:opacity-50"
          >
            <option value="">{cargandoCategorias ? "Cargando…" : "Selecciona una categoría"}</option>
            {categorias.map((categoria) => (
              <option key={categoria.id} value={categoria.id}>
                {categoria.nombre}
              </option>
            ))}
          </select>
        </div>
      )}

      <div className="mb-3">
        <label htmlFor="comentario-cierre" className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">
          Comentario de cierre {necesitaComentario ? "(obligatorio)" : "(opcional)"}
        </label>
        <textarea
          id="comentario-cierre"
          value={comentario}
          onChange={(e) => setComentario(e.target.value)}
          rows={3}
          disabled={guardando}
          placeholder={necesitaComentario ? "Explica por qué quedaron equipos omitidos" : undefined}
          className="w-full rounded-lg border border-gray-300 dark:border-zinc-600 bg-white dark:bg-zinc-900 px-3 py-2 text-sm text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)] disabled:opacity-50"
        />
      </div>

      {error && <p className="mb-3 text-sm text-red-600 dark:text-red-300">{error}</p>}

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={confirmar}
          disabled={guardando}
          className="inline-flex items-center gap-2 rounded-lg bg-[var(--theme-button-primary-bg)] hover:bg-[var(--theme-button-primary-hover-bg)] text-[var(--theme-button-primary-text)] px-4 py-2 text-sm font-medium transition disabled:opacity-50"
        >
          {guardando && <Loader2 className="w-4 h-4 animate-spin" />}
          Confirmar cierre
        </button>
        <button
          type="button"
          onClick={() => {
            setAbierto(false);
            setError(null);
          }}
          disabled={guardando}
          className="rounded-lg px-4 py-2 text-sm font-medium text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-zinc-700 transition disabled:opacity-50"
        >
          Cancelar
        </button>
      </div>
    </div>
  );
}
