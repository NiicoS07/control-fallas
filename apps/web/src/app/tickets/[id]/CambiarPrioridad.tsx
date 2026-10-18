"use client";

import { useState } from "react";
import { useSession } from "next-auth/react";
import { Loader2 } from "lucide-react";
import { apiFetch } from "@/lib/api/client";
import { publicarTicketMutado } from "@/lib/realtime/ticket-events";
import { PRIORIDAD_LABEL, esPrioridad, type PrioridadTicket } from "@/components/ui/ClasificacionTicket";

/**
 * Control de repriorización de un ticket (RF043), para soporte y admin.
 *
 * Vive en su propio archivo y se monta solo en la cabecera del detalle. Todo su
 * estado de carga y error es local; lo único que sale hacia afuera es
 * `onPrioridadChange`. Al integrar RF024, la página engancha ese aviso a su
 * refetch silencioso, así que además del badge inmediato se recarga el detalle
 * y aparece el aviso de sistema que el cambio deja en el historial.
 *
 * Llama a `PATCH /api/tickets/[id]/prioridad`. La autorización real la hace la
 * API (`SUPPORT_OR_ADMIN` y 409 en ticket cerrado o cancelado); esconder el
 * control es solo para no ofrecer algo que va a fallar.
 */

const ESTADOS_SIN_REPRIORIZAR = ["CERRADO", "CANCELADO"];

export default function CambiarPrioridad({
  ticketId,
  prioridad,
  estado,
  onPrioridadChange,
}: {
  ticketId: number;
  prioridad?: string | null;
  estado: string;
  onPrioridadChange: (prioridad: PrioridadTicket) => void;
}) {
  const { data: session } = useSession();
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const rol = (session?.user as { rol?: string } | undefined)?.rol;
  if (rol !== "ADMIN" && rol !== "SOPORTE_TECNICO") return null;
  if (ESTADOS_SIN_REPRIORIZAR.includes(estado)) return null;

  const actual = esPrioridad(prioridad) ? prioridad : "MEDIA";

  async function cambiar(nueva: PrioridadTicket) {
    if (nueva === actual) return;
    setGuardando(true);
    setError(null);
    try {
      const response = await apiFetch(`/api/tickets/${ticketId}/prioridad`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prioridad: nueva }),
      });
      // Para que otras pestañas del mismo navegador vean el cambio en modo
      // `broadcast` (sin worker). No-op si la respuesta no fue 2xx.
      publicarTicketMutado(response.ok, ticketId, ["updated"]);
      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(payload?.error || "No se pudo cambiar la prioridad");
      }
      // La respuesta trae el ticket con la prioridad ya aplicada, en la misma
      // forma tanto si cambió como si no.
      const aplicada = payload?.ticket?.prioridad;
      onPrioridadChange(esPrioridad(aplicada) ? aplicada : nueva);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "No se pudo cambiar la prioridad");
    } finally {
      setGuardando(false);
    }
  }

  return (
    <span className="inline-flex items-center gap-1.5">
      <label htmlFor="cambiar-prioridad" className="sr-only">
        Cambiar prioridad
      </label>
      <select
        id="cambiar-prioridad"
        value={actual}
        disabled={guardando}
        onChange={(e) => cambiar(e.target.value as PrioridadTicket)}
        className="rounded-lg border border-gray-300 dark:border-zinc-600 bg-white dark:bg-zinc-900 px-2 py-1 text-xs text-gray-700 dark:text-gray-200 focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)] disabled:opacity-50"
      >
        {(["ALTA", "MEDIA", "BAJA"] as PrioridadTicket[]).map((value) => (
          <option key={value} value={value}>
            Prioridad {PRIORIDAD_LABEL[value].toLowerCase()}
          </option>
        ))}
      </select>
      {guardando && <Loader2 className="w-3.5 h-3.5 animate-spin text-gray-400" />}
      {error && <span className="text-xs text-red-600 dark:text-red-300">{error}</span>}
    </span>
  );
}
