"use client";

import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, AlertCircle, Loader2 } from "lucide-react";
import TicketDetalleContenido from "@/components/tickets/TicketDetalleContenido";
import { useTicketDetalle } from "@/components/tickets/useTicketDetalle";

export default function DetalleTicketPage() {
  const params = useParams();
  const router = useRouter();

  const ticketIdNumerico = Number(Array.isArray(params.id) ? params.id[0] : params.id);
  const esIdValido = Number.isInteger(ticketIdNumerico) && ticketIdNumerico > 0;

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
  } = useTicketDetalle(esIdValido ? ticketIdNumerico : null);

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <Loader2 className="w-8 h-8 animate-spin text-[var(--brand-primary)] " />
      </div>
    );
  }

  if (error || !ticket) {
    return (
      <div className="max-w-4xl mx-auto">
        <div className="bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-900/40 rounded-lg p-6 text-center">
          <AlertCircle className="w-12 h-12 text-red-600 dark:text-red-300 mx-auto mb-4" />
          <h2 className="text-xl font-semibold text-red-800 dark:text-red-200 mb-2">Error al cargar el ticket</h2>
          <p className="text-red-700 dark:text-red-300 mb-4">{error || "No se encontró el ticket"}</p>
          <button
            onClick={() => router.back()}
            className="inline-flex items-center gap-2 px-4 py-2 bg-[var(--theme-button-primary-bg)] hover:bg-[var(--theme-button-primary-hover-bg)] text-[var(--theme-button-primary-text)] rounded-lg transition"
          >
            <ArrowLeft className="w-4 h-4" />
            Volver
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto">
      <button
        onClick={() => router.back()}
        className="inline-flex items-center gap-2 text-gray-600 dark:text-gray-400 hover:text-[var(--brand-accent)] dark:hover:text-[var(--brand-accent)] transition mb-4"
      >
        <ArrowLeft className="w-4 h-4" />
        Volver
      </button>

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
    </div>
  );
}
