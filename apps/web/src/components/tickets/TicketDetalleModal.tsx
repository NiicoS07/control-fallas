"use client";

import * as DialogPrimitive from "@radix-ui/react-dialog";
import Link from "next/link";
import { AlertCircle, ExternalLink, FileText, Loader2, X } from "lucide-react";
import TicketDetalleContenido from "./TicketDetalleContenido";
import { useTicketDetalle } from "./useTicketDetalle";

/**
 * El detalle de un ticket en un modal (tablero-modal-ticket): se abre desde
 * el tablero (clic o Enter en una tarjeta abrible), con el mismo contenido
 * que `/tickets/[id]` — `TicketDetalleContenido` — y un enlace a esa página
 * completa dentro del modal, como pide el ticket.
 *
 * El patrón visual (fondo oscuro, tarjeta blanca/zinc centrada, esquinas
 * redondeadas, encabezado con una X) es el mismo que ya usan los modales de
 * equipo de `/laboratorios/[id]`. La mecánica de foco/`Esc`/accesibilidad no
 * se copia de ahí: ese modal la hace a mano y no cierra con `Esc` ni atrapa
 * el foco. Se usa `@radix-ui/react-dialog` (ya es dependencia del proyecto,
 * y no se usaba en ningún lado) en su lugar, que da las tres gratis y
 * correctas: `Esc` cierra, el foco queda atrapado dentro mientras está
 * abierto y vuelve a la tarjeta que lo abrió al cerrar.
 */
export default function TicketDetalleModal({
  ticketId,
  onClose,
}: {
  /** `null` cierra el modal (y desactiva el hook: no sigue cargando ni suscrito). */
  ticketId: number | null;
  onClose: () => void;
}) {
  const {
    ticket,
    loading,
    error,
    refrescoFallido,
    accesoPerdido,
    bloqueoChat,
    ejecutarRefetch,
    aplicarPrioridadOptimista,
    reintentar,
  } = useTicketDetalle(ticketId);

  return (
    <DialogPrimitive.Root open={ticketId !== null} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-[9999] bg-black/60 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          className="fixed left-1/2 top-1/2 z-[9999] w-full max-w-3xl -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-xl bg-white shadow-xl dark:bg-zinc-900 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95"
          aria-describedby={undefined}
          onOpenAutoFocus={(e) => {
            // El foco inicial cae en el título, no en el botón de cerrar: lo
            // primero que anuncia el lector de pantalla es qué ticket se
            // abrió, no "botón cerrar".
            e.preventDefault();
            document.getElementById("ticket-modal-titulo")?.focus();
          }}
        >
          <div className="flex max-h-[85vh] flex-col">
            <div className="sticky top-0 z-10 flex items-center justify-between gap-4 border-b border-gray-200 bg-white px-6 py-4 dark:border-zinc-700 dark:bg-zinc-900">
              <DialogPrimitive.Title
                id="ticket-modal-titulo"
                tabIndex={-1}
                className="flex items-center gap-2 text-lg font-bold text-gray-900 outline-none dark:text-white"
              >
                <FileText className="h-5 w-5 text-[var(--brand-primary)]" aria-hidden="true" />
                {ticket ? ticket.titulo || `Ticket #${ticket.id}` : ticketId ? `Ticket #${ticketId}` : "Ticket"}
              </DialogPrimitive.Title>
              <DialogPrimitive.Close
                aria-label="Cerrar"
                className="rounded-lg p-2 text-gray-400 transition hover:bg-gray-100 hover:text-gray-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)] dark:hover:bg-zinc-800 dark:hover:text-gray-300"
              >
                <X className="h-5 w-5" />
              </DialogPrimitive.Close>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-6">
              {loading && (
                <div className="flex items-center justify-center py-16">
                  <Loader2 className="h-8 w-8 animate-spin text-[var(--brand-primary)]" />
                </div>
              )}

              {!loading && (error || !ticket) && (
                <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-center dark:border-red-900/40 dark:bg-red-900/30">
                  <AlertCircle className="mx-auto mb-3 h-10 w-10 text-red-600 dark:text-red-300" />
                  <p className="text-red-700 dark:text-red-300">{error || "No se encontró el ticket"}</p>
                </div>
              )}

              {!loading && ticket && (
                <TicketDetalleContenido
                  ticket={ticket}
                  accesoPerdido={accesoPerdido}
                  refrescoFallido={refrescoFallido}
                  onReintentar={reintentar}
                  bloqueoChat={bloqueoChat}
                  onPrioridadChange={aplicarPrioridadOptimista}
                  onComentarioEnviado={(opts) => void ejecutarRefetch(opts.completo ? "completo" : "comentarios")}
                  onSolicitudCambiada={() => void ejecutarRefetch("completo")}
                />
              )}
            </div>

            {ticket && (
              <div className="shrink-0 border-t border-gray-200 bg-gray-50 px-6 py-3 dark:border-zinc-700 dark:bg-zinc-800">
                <Link
                  href={`/tickets/${ticket.id}`}
                  className="inline-flex items-center gap-2 text-sm font-medium text-[var(--brand-accent)] hover:underline"
                >
                  <ExternalLink className="h-4 w-4" aria-hidden="true" />
                  Abrir página completa
                </Link>
              </div>
            )}
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
