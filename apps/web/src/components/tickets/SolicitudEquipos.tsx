"use client";

import { useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { AlertTriangle, CheckCircle2, ExternalLink, Loader2, MinusCircle, Monitor } from "lucide-react";
import { apiFetch } from "@/lib/api/client";
import { publicarTicketMutado } from "@/lib/realtime/ticket-events";
import { TipoIcon } from "@/components/ui/TipoIcon";
import { hrefDetalleEquipo } from "@/lib/equipo-enlace";
import {
  RESULTADO_LABEL,
  accionesDisponibles,
  exigeDetalle,
  fallaAbiertaDe,
  type AccionItemSolicitud,
  type ResultadoSolicitud,
} from "@/lib/tickets/solicitud-ejecucion";
import type { ItemEquipo } from "./ticket-detalle-types";

/**
 * Lista de equipos de una SOLICITUD, con su resultado y (solo para el
 * soporte asignado) las acciones para ejecutarla. Sustituye, para este tipo
 * de ticket, al bloque "Equipos afectados" que una FALLA muestra en el
 * historial: acá no hay flujo de reparación, cada equipo lleva su propio
 * resultado (ver el ticket de la propuesta).
 *
 * El color se reserva para el resultado (barra lateral y punto, como ya
 * hace `ListaFallas.tsx`): el resto de la tarjeta queda en gris neutro.
 */

const BARRA_RESULTADO: Record<ResultadoSolicitud, string> = {
  PENDIENTE: "border-l-gray-400 dark:border-l-zinc-500",
  APLICADO: "border-l-teal-500",
  CON_FALLA: "border-l-red-500",
  OMITIDO: "border-l-amber-500",
};

const PILDORA_RESULTADO: Record<ResultadoSolicitud, string> = {
  PENDIENTE: "bg-gray-100 text-gray-800 dark:bg-zinc-700 dark:text-gray-200",
  APLICADO: "bg-teal-100 text-teal-800 dark:bg-teal-500/20 dark:text-teal-200",
  CON_FALLA: "bg-red-100 text-red-800 dark:bg-red-500/20 dark:text-red-200",
  OMITIDO: "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-200",
};

function resultadoDeItem(item: ItemEquipo): ResultadoSolicitud | null {
  return (item.resultado as ResultadoSolicitud | null | undefined) ?? null;
}

function nombreEquipo(item: ItemEquipo): string {
  const partes = [item.equipo?.tipo?.nombre, item.equipo?.marca?.nombre, item.equipo?.modelo?.nombre].filter(Boolean);
  return partes.length ? partes.join(" ") : `Equipo #${item.equipoId}`;
}

export default function SolicitudEquipos({
  ticketId,
  esMantencion = false,
  items,
  alcanceEspacioCompleto,
  ubicacion,
  puedeEjecutar,
  onCambiado,
}: {
  ticketId: number;
  esMantencion?: boolean;
  items: ItemEquipo[];
  alcanceEspacioCompleto?: boolean;
  ubicacion: string;
  puedeEjecutar: boolean;
  onCambiado: () => void;
}) {
  const { data: session } = useSession();
  const esAdmin = (session?.user as { rol?: string } | undefined)?.rol === "ADMIN";
  return (
    <div className="bg-white dark:bg-zinc-800 border border-gray-200 dark:border-zinc-700 rounded-xl shadow-sm p-6 mb-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold text-gray-900 dark:text-white flex items-center gap-2">
          <Monitor className="w-5 h-5 text-gray-500" />
          {esMantencion ? 'Equipos de la mantención' : 'Equipos de la solicitud'}
        </h2>
        {alcanceEspacioCompleto && (
          <span className="rounded-full border border-gray-200 dark:border-zinc-700 px-2 py-0.5 text-xs text-gray-500 dark:text-gray-400">
            {ubicacion} completo
          </span>
        )}
      </div>

      <ul className="space-y-3">
        {items.map((item) => (
          <SolicitudEquipoItem
            key={item.id}
            ticketId={ticketId}
            item={item}
            hrefEquipo={hrefDetalleEquipo(item.equipoId, esAdmin)!}
            esMantencion={esMantencion}
            puedeEjecutar={puedeEjecutar}
            onCambiado={onCambiado}
          />
        ))}
      </ul>
    </div>
  );
}

function SolicitudEquipoItem({
  esMantencion = false,
  ticketId,
  item,
  hrefEquipo,
  puedeEjecutar,
  onCambiado,
}: {
  ticketId: number;
  item: ItemEquipo;
  hrefEquipo: string;
  esMantencion?: boolean;
  puedeEjecutar: boolean;
  onCambiado: () => void;
}) {
  const resultado = resultadoDeItem(item);
  const fallaAbierta = fallaAbiertaDe(item.fallasDerivadas);
  const acciones = puedeEjecutar ? accionesDisponibles(resultado, !!fallaAbierta) : [];

  const [accionAbierta, setAccionAbierta] = useState<AccionItemSolicitud | null>(null);
  const [texto, setTexto] = useState(item.detalle ?? "");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function abrir(accion: AccionItemSolicitud) {
    setAccionAbierta(accion);
    setTexto(item.detalle ?? "");
    setError(null);
  }

  function cancelar() {
    setAccionAbierta(null);
    setError(null);
  }

  async function confirmarResultado(resultadoNuevo: ResultadoSolicitud) {
    const detalle = texto.trim();
    if (exigeDetalle(resultadoNuevo) && !detalle) {
      setError(`Un equipo ${RESULTADO_LABEL[resultadoNuevo].toLowerCase()} necesita un detalle que explique por qué`);
      return;
    }
    setGuardando(true);
    setError(null);
    try {
      const response = await apiFetch(`/api/tickets/items/${item.id}/resultado`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resultado: resultadoNuevo, detalle }),
      });
      publicarTicketMutado(response.ok, ticketId, ["result"]);
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(payload?.error || "No se pudo guardar el resultado");
      setAccionAbierta(null);
      onCambiado();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "No se pudo guardar el resultado");
    } finally {
      setGuardando(false);
    }
  }

  async function confirmarFalla() {
    const descripcion = texto.trim();
    if (!descripcion) {
      setError("Describe la falla que encontraste en el equipo");
      return;
    }
    setGuardando(true);
    setError(null);
    try {
      const response = await apiFetch(`/api/tickets/items/${item.id}/falla`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ descripcion }),
      });
      publicarTicketMutado(response.ok, ticketId, ["created"]);
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(payload?.error || "No se pudo abrir la falla");
      setAccionAbierta(null);
      setTexto("");
      onCambiado();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "No se pudo abrir la falla");
    } finally {
      setGuardando(false);
    }
  }

  function confirmar() {
    if (!accionAbierta) return;
    if (accionAbierta.tipo === "abrirFalla") void confirmarFalla();
    else void confirmarResultado(accionAbierta.resultado);
  }

  return (
    <li
      id={`mantencion-equipo-${item.equipoId}`}
      className={`rounded-lg border-l-4 border border-gray-200 dark:border-zinc-700 p-3 ${
        resultado ? BARRA_RESULTADO[resultado] : BARRA_RESULTADO.PENDIENTE
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <TipoIcon
            iconName={item.equipo?.tipo?.icono || "Monitor"}
            className="w-5 h-5 text-gray-500 dark:text-gray-400 flex-shrink-0"
          />
          <Link href={hrefEquipo} className="min-w-0 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)]">
            <p className="text-sm font-medium text-gray-900 dark:text-white truncate">{nombreEquipo(item)}</p>
            {item.equipo?.codigoQR && (
              <p className="text-xs font-mono text-gray-500 dark:text-gray-400">{item.equipo.codigoQR}</p>
            )}
          </Link>
        </div>
        <span
          className={`shrink-0 px-2 py-0.5 rounded-full text-xs font-medium ${
            resultado ? PILDORA_RESULTADO[resultado] : PILDORA_RESULTADO.PENDIENTE
          }`}
        >
          {esMantencion && resultado === 'APLICADO' ? 'Listo' : resultado ? RESULTADO_LABEL[resultado] : RESULTADO_LABEL.PENDIENTE}
        </span>
      </div>

      {item.detalle && !accionAbierta && (
        <p className="mt-2 text-xs text-gray-600 dark:text-gray-300 bg-gray-50 dark:bg-zinc-900/50 rounded p-2">
          {item.detalle}
        </p>
      )}

      {fallaAbierta && (
        <div className="mt-2 space-y-1">
          {puedeEjecutar && (
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Este equipo tiene una falla abierta; ciérrala o resuélvela para continuar.
            </p>
          )}
          <Link
            href={`/tickets/${fallaAbierta.id}`}
            className="inline-flex items-center gap-1 text-xs font-medium text-[var(--brand-accent)] hover:underline"
          >
            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            Ver falla enlazada #{fallaAbierta.id}
          </Link>
        </div>
      )}

      {puedeEjecutar && acciones.length > 0 && !accionAbierta && (
        <div className="mt-3 flex flex-wrap gap-2">
          {acciones.map((accion) => (
            <button
              key={accion.tipo === "resultado" ? accion.resultado : accion.tipo}
              type="button"
              onClick={() => abrir(accion)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 dark:border-zinc-600 px-2.5 py-1 text-xs font-medium text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-zinc-700 transition"
            >
              {accion.tipo === "resultado" && accion.resultado === "APLICADO" && (
                <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              {accion.tipo === "resultado" && accion.resultado === "CON_FALLA" && (
                <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              {accion.tipo === "resultado" && accion.resultado === "OMITIDO" && (
                <MinusCircle className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              {accion.etiqueta}
            </button>
          ))}
        </div>
      )}

      {accionAbierta && (
        <div className="mt-3 space-y-2">
          <label htmlFor={`detalle-item-${item.id}`} className="block text-xs font-medium text-gray-600 dark:text-gray-300">
            {accionAbierta.tipo === "abrirFalla"
              ? "Describe la falla que encontraste"
              : exigeDetalle(accionAbierta.resultado)
                ? `Detalle (obligatorio): ${
                    accionAbierta.resultado === "CON_FALLA" ? "el síntoma" : "por qué se omite"
                  }`
                : "Detalle (opcional): versión o método que usaste"}
          </label>
          <textarea
            id={`detalle-item-${item.id}`}
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            maxLength={1000}
            rows={2}
            disabled={guardando}
            className="w-full rounded-lg border border-gray-300 dark:border-zinc-600 bg-white dark:bg-zinc-900 px-2.5 py-1.5 text-sm text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)] disabled:opacity-50"
          />
          {error && <p className="text-xs text-red-600 dark:text-red-300">{error}</p>}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={confirmar}
              disabled={guardando}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--theme-button-primary-bg)] hover:bg-[var(--theme-button-primary-hover-bg)] text-[var(--theme-button-primary-text)] px-3 py-1.5 text-xs font-medium transition disabled:opacity-50"
            >
              {guardando && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {accionAbierta.tipo === "abrirFalla" ? "Abrir falla" : "Guardar"}
            </button>
            <button
              type="button"
              onClick={cancelar}
              disabled={guardando}
              className="rounded-lg px-3 py-1.5 text-xs font-medium text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-zinc-700 transition disabled:opacity-50"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}
    </li>
  );
}
