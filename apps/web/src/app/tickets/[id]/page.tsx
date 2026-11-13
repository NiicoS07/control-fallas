"use client";

import { useParams, useRouter, usePathname } from "next/navigation";
import { ArrowLeft, AlertCircle } from "lucide-react";
import { Skeleton, SkeletonList } from "@/components/ui/Skeleton";
import { useEtiquetaBreadcrumb } from "@/app/components/BreadcrumbsContext";
import TicketDetalleContenido from "@/components/tickets/TicketDetalleContenido";
import { useTicketDetalle } from "@/components/tickets/useTicketDetalle";

export default function DetalleTicketPage() {
  const params = useParams();
  const pathname = usePathname();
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

  // Los hooks van antes de cualquier return anticipado: si no, al pasar de cargando
  // a cargado cambia la cantidad de hooks y React falla.
  useEtiquetaBreadcrumb(ticket ? `${pathname?.startsWith("/mantenciones/programadas/") ? "Mantención" : "Ticket"} #${ticket.id}` : null);

  if (loading) {
    return (
      <main className="mx-auto max-w-4xl space-y-6 p-4 sm:p-6" aria-busy="true" aria-label="Cargando detalle…">
        <div className="space-y-2"><Skeleton className="h-8 w-2/3"/><Skeleton className="h-4 w-1/3"/></div>
        <div className="grid gap-5 md:grid-cols-[1fr_20rem]"><div className="space-y-4"><Skeleton className="h-64 w-full"/><Skeleton className="h-40 w-full"/></div><div className="space-y-3"><Skeleton className="h-6 w-2/3"/><SkeletonList rows={4}/></div></div>
        <Skeleton className="h-56 w-full"/>
      </main>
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
