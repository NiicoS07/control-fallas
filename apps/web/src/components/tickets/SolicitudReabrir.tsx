"use client";

import { useState } from "react";
import { useSession } from "next-auth/react";
import { Loader2, RotateCcw } from "lucide-react";
import { apiFetch } from "@/lib/api/client";
import { publicarTicketMutado } from "@/lib/realtime/ticket-events";
import { muestraBotonReabrir } from "@/lib/tickets/solicitud-ejecucion";
import type { TicketDetalle } from "./ticket-detalle-types";

/**
 * Botón "Reabrir solicitud" para una SOLICITUD ya CERRADA: solo lo ve el
 * admin o el soporte asignado (`SOLICITUD_REOPEN`), nunca la credencial que
 * la pidió ni nadie más -- ver `muestraBotonReabrir`.
 *
 * Reabrir repone a PENDIENTE el resultado de **todos** los equipos de la
 * solicitud (`POST .../reabrir` con `equiposSeleccionados` = todos los
 * items): no hay un selector de equipos a reabrir en ningún lado de la web
 * todavía, y una solicitud cerrada no tiene equipos pendientes ni con falla
 * (eso bloquea el cierre), así que "reabrir" y "reabrir todo" son lo mismo
 * acá. El diálogo lo deja claro antes de confirmar.
 */
export default function SolicitudReabrir({
  ticket,
  onCambiado,
}: {
  ticket: TicketDetalle;
  onCambiado: () => void;
}) {
  const { data: session } = useSession();
  const usuario = session?.user as { id?: string; rol?: string } | undefined;

  const [abierto, setAbierto] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!muestraBotonReabrir(ticket, usuario)) return null;

  async function confirmar() {
    setGuardando(true);
    setError(null);
    try {
      const equiposSeleccionados = (ticket.itemsEquipo ?? []).map((item) => item.id);
      const response = await apiFetch(`/api/tickets/${ticket.id}/reabrir`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ equiposSeleccionados, motivo: motivo.trim() || undefined }),
      });
      publicarTicketMutado(response.ok, ticket.id, ["reopened"]);
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(payload?.error || "No se pudo reabrir la solicitud");
      setAbierto(false);
      setMotivo("");
      onCambiado();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "No se pudo reabrir la solicitud");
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
          className="inline-flex items-center gap-2 rounded-lg border border-gray-300 dark:border-zinc-600 px-4 py-2 text-sm font-medium text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-zinc-700 transition"
        >
          <RotateCcw className="w-4 h-4" />
          Reabrir solicitud
        </button>
      </div>
    );
  }

  return (
    <div className="bg-white dark:bg-zinc-800 border border-gray-200 dark:border-zinc-700 rounded-xl shadow-sm p-6 mb-6">
      <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-2">Reabrir solicitud</h2>
      <p className="mb-3 text-sm text-gray-600 dark:text-gray-300">
        Esto repone a Pendiente el resultado de todos los equipos de esta solicitud, para volver a ejecutarla.
      </p>

      <div className="mb-3">
        <label htmlFor="motivo-reapertura" className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">
          Motivo (opcional)
        </label>
        <textarea
          id="motivo-reapertura"
          value={motivo}
          onChange={(e) => setMotivo(e.target.value)}
          rows={2}
          disabled={guardando}
          placeholder="El problema persiste"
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
          Confirmar reapertura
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
