"use client";

/**
 * Chat en vivo del detalle del ticket (RF024 y la parte web de RF012).
 *
 * El componente solo se ocupa del chat: recibe los comentarios que ya trae el
 * detalle del ticket y mantiene aparte los mensajes propios sin confirmar.
 * Quien refresca el detalle ante un evento de tiempo real es la página
 * (`useRealtimeTicketDetail`), que vuelve a pasar la lista por props sin
 * desmontar este componente: así no se pierde lo que se está escribiendo ni
 * el scroll de quien está leyendo más arriba.
 *
 * Un mensaje que no se pudo enviar nunca se descarta solo: la burbuja queda a
 * la vista, marcada como fallida, y se reintenta con la **misma**
 * `idempotency-key` para que un reenvío repita la operación guardada en vez de
 * crear un segundo comentario.
 */

import { newUuid } from "@/lib/uuid";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useSession } from "next-auth/react";
import { AlertCircle, ArrowDown, Loader2, MessageSquare, RotateCcw, Send, X } from "lucide-react";
import { apiFetch } from "@/lib/api/client";
import { publicarTicketMutado } from "@/lib/realtime/ticket-events";
import {
  claveComentario,
  esComentarioDeSistema,
  esComentarioPropio,
  fusionarComentarios,
  idMaximo,
  localesPendientes,
  mensajesNuevosDeOtros,
  type ComentarioChat,
} from "@/lib/tickets/chat";
import { formatearFechaHoraOGuion } from "@/lib/fechas";

/** Margen en píxeles para considerar que el chat está "al final". */
const UMBRAL_FINAL = 80;

/**
 * Una burbuja propia todavía no confirmada por el servidor. La
 * `claveIdempotencia` se acuña una sola vez por burbuja y se reusa en cada
 * reintento.
 */
interface BurbujaLocal extends ComentarioChat {
  claveIdempotencia: string;
  error?: string;
  /** Un rechazo definitivo (ticket cerrado) no se reintenta: solo se descarta. */
  sinReintento?: boolean;
}

interface ChatTicketProps {
  ticketId: number;
  /** Comentarios del detalle, en cualquier orden. */
  comentarios: ComentarioChat[];
  /**
   * Refetch silencioso para que el resto de la ficha siga al día. `completo:
   * false` (el caso normal: el comentario se guardó) alcanza con pedir de
   * nuevo los comentarios; `completo: true` (el 409 `TICKET_CLOSED`: el
   * ticket cambió de estado mientras se escribía) pide el detalle entero.
   */
  onComentarioEnviado?: (opts: { completo: boolean }) => void;
  /** Se perdió el acceso al ticket: no se puede escribir ni reintentar. */
  bloqueado?: boolean;
  motivoBloqueo?: string;
}

function etiquetaAutor(autorTipo?: string | null): string | null {
  switch (autorTipo) {
    case "SOPORTE_TECNICO":
      return "Soporte técnico";
    case "ADMIN":
      return "Administración";
    case "DOCENTE":
    case "PROFESOR":
      return "Docente";
    default:
      return autorTipo || null;
  }
}

const formatearFecha = formatearFechaHoraOGuion;

export default function ChatTicket({
  ticketId,
  comentarios,
  onComentarioEnviado,
  bloqueado = false,
  motivoBloqueo,
}: ChatTicketProps) {
  const { data: session } = useSession();
  const usuario = session?.user as unknown as { id?: string; rol?: string } | undefined;
  const miAutorId = usuario?.id ?? null;

  const [locales, setLocales] = useState<BurbujaLocal[]>([]);
  const [mensaje, setMensaje] = useState("");
  const [mensajesSinLeer, setMensajesSinLeer] = useState(0);

  const contenedorRef = useRef<HTMLDivElement | null>(null);
  const alFinalRef = useRef(true);
  const idsPreviosRef = useRef<Set<string>>(new Set());
  const primeraCargaRef = useRef(true);

  const mensajes = fusionarComentarios(comentarios, locales);
  const localesPorClave = new Map(locales.map((local) => [claveComentario(local), local]));

  // Cuando el servidor ya reconoce un comentario propio, se suelta la copia
  // local (por id, o por autor + texto si el POST todavía no respondió).
  useEffect(() => {
    setLocales((previos) => {
      const pendientes = localesPendientes(comentarios, previos);
      return pendientes.length === previos.length ? previos : pendientes;
    });
  }, [comentarios]);

  const irAlFinal = useCallback((suave = false) => {
    const contenedor = contenedorRef.current;
    if (!contenedor) return;
    contenedor.scrollTo({ top: contenedor.scrollHeight, behavior: suave ? "smooth" : "auto" });
    alFinalRef.current = true;
    setMensajesSinLeer(0);
  }, []);

  // Scroll solo si quien mira estaba al final; si estaba leyendo más arriba se
  // deja el scroll quieto y se cuenta el aviso de mensaje nuevo.
  useLayoutEffect(() => {
    const previos = idsPreviosRef.current;
    const nuevos = mensajes.filter((comentario) => !previos.has(claveComentario(comentario)));
    const nuevosDeOtros = mensajesNuevosDeOtros(previos, mensajes, miAutorId);
    idsPreviosRef.current = new Set(mensajes.map(claveComentario));

    if (primeraCargaRef.current) {
      if (mensajes.length === 0) return;
      primeraCargaRef.current = false;
      irAlFinal();
      return;
    }

    if (nuevos.length === 0) return;
    if (alFinalRef.current) {
      irAlFinal(true);
    } else if (nuevosDeOtros > 0) {
      setMensajesSinLeer((actual) => actual + nuevosDeOtros);
    }
  }, [mensajes, miAutorId, irAlFinal]);

  const handleScroll = useCallback(() => {
    const contenedor = contenedorRef.current;
    if (!contenedor) return;
    const alFinal =
      contenedor.scrollHeight - contenedor.scrollTop - contenedor.clientHeight < UMBRAL_FINAL;
    alFinalRef.current = alFinal;
    if (alFinal) setMensajesSinLeer(0);
  }, []);

  const intentarEnvio = useCallback(
    async (burbuja: BurbujaLocal | undefined) => {
      if (!burbuja || bloqueado) return;

      setLocales((previos) =>
        previos.map((local) =>
          local.id === burbuja.id ? { ...local, pendiente: true, fallo: false, error: undefined } : local,
        ),
      );
      alFinalRef.current = true;

      try {
        const response = await apiFetch(`/api/tickets/${ticketId}/comentarios`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            // La misma clave en cada reintento: si el primer intento alcanzó a
            // guardarse, el reenvío replica ese resultado en vez de duplicar
            // el comentario.
            "idempotency-key": burbuja.claveIdempotencia,
          },
          body: JSON.stringify({ mensaje: burbuja.mensaje }),
        });
        // Para que otras pestañas del mismo navegador vean el mensaje en modo
        // `broadcast` (sin worker). No-op si la respuesta no fue 2xx.
        publicarTicketMutado(response.ok, ticketId, ["commented"]);
        const data = await response.json().catch(() => null);
        if (!response.ok) {
          throw Object.assign(new Error(data?.error || "No se pudo enviar el mensaje"), {
            codigo: typeof data?.code === "string" ? data.code : undefined,
          });
        }

        // Se reemplaza la burbuja por el comentario real del servidor: cuando
        // el refetch lo traiga, se suelta por id sin parpadeo.
        const real =
          data && data.id !== undefined
            ? ({ ...data, pendiente: false, fallo: false, desdeId: burbuja.desdeId } as ComentarioChat)
            : null;
        setLocales((previos) =>
          real
            ? previos.map((local) =>
                local.id === burbuja.id
                  ? { ...real, claveIdempotencia: burbuja.claveIdempotencia }
                  : local,
              )
            : previos.filter((local) => local.id !== burbuja.id),
        );

        onComentarioEnviado?.({ completo: false });
      } catch (err: any) {
        console.error("Error al enviar el comentario:", err);
        // El ticket se cerró mientras se escribía: no es un fallo de red, no
        // tiene sentido reintentar. Se refresca el detalle para que el cuadro
        // de texto desaparezca solo.
        const cerrado = err?.codigo === "TICKET_CLOSED";
        // La burbuja se queda: el texto escrito no se pierde nunca.
        setLocales((previos) =>
          previos.map((local) =>
            local.id === burbuja.id
              ? {
                  ...local,
                  pendiente: false,
                  fallo: true,
                  sinReintento: cerrado,
                  error: err?.message || "No se pudo enviar el mensaje",
                }
              : local,
          ),
        );
        if (cerrado) onComentarioEnviado?.({ completo: true });
      }
    },
    [bloqueado, onComentarioEnviado, ticketId],
  );

  function enviarMensaje() {
    const texto = mensaje.trim();
    if (!texto || bloqueado) return;

    const burbuja: BurbujaLocal = {
      id: `temp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      claveIdempotencia: newUuid(),
      mensaje: texto,
      autorId: miAutorId,
      autorNombre: "Tú",
      autorTipo: usuario?.rol ?? null,
      createdAt: new Date().toISOString(),
      pendiente: true,
      // El gemelo del servidor tiene que ser más nuevo que todo lo que ya se ve.
      desdeId: idMaximo(comentarios),
      // Lo que se escribe en esta caja nunca es un aviso de sistema.
      esSistema: false,
    };

    setMensaje("");
    setLocales((previos) => [...previos, burbuja]);
    void intentarEnvio(burbuja);
  }

  function descartar(clave: string) {
    setLocales((previos) => previos.filter((local) => claveComentario(local) !== clave));
  }

  return (
    <div className="bg-white dark:bg-zinc-800 border border-gray-200 dark:border-zinc-700 rounded-lg shadow-sm mb-6 overflow-hidden">
      <div className="flex items-center justify-between gap-2 px-6 py-4 border-b border-gray-200 dark:border-zinc-700">
        <h2 className="text-lg font-semibold text-gray-900 dark:text-white flex items-center gap-2">
          <MessageSquare className="w-5 h-5 text-gray-500" />
          Conversación
        </h2>
        <span className="text-sm text-gray-500 dark:text-gray-400">
          {mensajes.length > 0
            ? `${mensajes.length} mensaje${mensajes.length === 1 ? "" : "s"}`
            : "Sin mensajes"}
        </span>
      </div>

      <div className="relative">
        <div
          ref={contenedorRef}
          onScroll={handleScroll}
          className="max-h-[26rem] overflow-y-auto px-6 py-4 space-y-3 bg-gray-50 dark:bg-zinc-900/40"
        >
          {mensajes.length === 0 ? (
            <div className="py-8 text-center text-gray-400 dark:text-gray-500">
              <MessageSquare className="w-10 h-10 mx-auto mb-2 opacity-50" />
              <p className="text-sm font-medium">Todavía no hay mensajes</p>
              <p className="text-xs mt-1">Escribe el primero para iniciar la conversación</p>
            </div>
          ) : (
            mensajes.map((comentario) => {
              const clave = claveComentario(comentario);

              // Los avisos que generan las rutas (tomar, liberar, cerrar,
              // cancelar, reabrir, editar) no son parte de la conversación: se
              // leen como una línea de historial, no como una burbuja.
              if (esComentarioDeSistema(comentario)) {
                return (
                  <div key={clave} className="flex justify-center">
                    <p className="max-w-[90%] text-center text-xs text-gray-500 dark:text-gray-400 bg-gray-100 dark:bg-zinc-800 border border-gray-200 dark:border-zinc-700 rounded-full px-3 py-1">
                      {comentario.mensaje}
                      <span className="text-gray-400 dark:text-gray-500">
                        {" · "}
                        {formatearFecha(comentario.createdAt)}
                      </span>
                    </p>
                  </div>
                );
              }

              const propio = esComentarioPropio(comentario, miAutorId);
              // El lado lo fija el rol, no quien mira: el soporte siempre a la
              // derecha y el docente (o quien reportó) a la izquierda, igual para
              // un admin que solo lee.
              const derecha = comentario.autorTipo === "SOPORTE_TECNICO";
              const etiqueta = etiquetaAutor(comentario.autorTipo);
              const local = localesPorClave.get(clave);
              const fallo = comentario.fallo === true;

              return (
                <div key={clave} className={`flex ${derecha ? "justify-end" : "justify-start"}`}>
                  <div
                    className={`flex flex-col gap-1 max-w-[80%] ${derecha ? "items-end" : "items-start"}`}
                  >
                    <span className="text-xs font-semibold text-gray-600 dark:text-gray-400">
                      {propio ? "Tú" : comentario.autorNombre || "Usuario"}
                      {etiqueta && !propio && (
                        <span className="ml-1 font-normal text-gray-400 dark:text-gray-500">
                          · {etiqueta}
                        </span>
                      )}
                    </span>

                    <div
                      className={`rounded-2xl px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap break-words ${
                        fallo
                          ? "bg-red-50 dark:bg-red-900/30 text-red-900 dark:text-red-100 border border-red-300 dark:border-red-900/50 rounded-br-sm"
                          : derecha
                            ? "bg-[var(--brand-primary)] text-white rounded-br-sm"
                            : "bg-white dark:bg-zinc-800 text-gray-800 dark:text-gray-200 border border-gray-200 dark:border-zinc-700 rounded-bl-sm"
                      }`}
                    >
                      {comentario.mensaje}
                    </div>

                    {fallo ? (
                      <div className="flex flex-wrap items-center justify-end gap-2 text-xs">
                        <span className="inline-flex items-center gap-1 text-red-700 dark:text-red-300">
                          <AlertCircle className="w-3.5 h-3.5" />
                          {local?.error || "No se pudo enviar el mensaje"}
                        </span>
                        {!local?.sinReintento && (
                          <button
                            type="button"
                            onClick={() => void intentarEnvio(local)}
                            disabled={bloqueado}
                            className="inline-flex items-center gap-1 rounded-lg border border-red-300 dark:border-red-900/50 px-2 py-1 font-medium text-red-700 dark:text-red-200 transition hover:bg-red-100 dark:hover:bg-red-900/40 disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            Reintentar
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => descartar(clave)}
                          title="Quita el mensaje del chat sin enviarlo"
                          className="inline-flex items-center gap-1 rounded-lg border border-gray-300 dark:border-zinc-600 px-2 py-1 font-medium text-gray-600 dark:text-gray-300 transition hover:bg-gray-100 dark:hover:bg-zinc-700"
                        >
                          <X className="w-3.5 h-3.5" />
                          Descartar
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1 text-xs text-gray-500 dark:text-gray-400">
                        <span>{formatearFecha(comentario.createdAt)}</span>
                        {comentario.pendiente && (
                          <>
                            <Loader2 className="w-3 h-3 animate-spin" />
                            <span>Enviando…</span>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {mensajesSinLeer > 0 && (
          <button
            type="button"
            onClick={() => irAlFinal(true)}
            className="absolute bottom-3 left-1/2 -translate-x-1/2 inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[var(--theme-button-primary-bg)] text-[var(--theme-button-primary-text)] text-xs font-medium shadow-lg hover:bg-[var(--theme-button-primary-hover-bg)] transition"
          >
            <ArrowDown className="w-3.5 h-3.5" />
            {mensajesSinLeer === 1 ? "Mensaje nuevo" : `${mensajesSinLeer} mensajes nuevos`}
          </button>
        )}
      </div>

      <div className="border-t border-gray-200 dark:border-zinc-700 px-6 py-4">
        {bloqueado ? (
          <p className="flex items-center gap-2 text-sm text-gray-500 dark:text-gray-400">
            <AlertCircle className="w-4 h-4 flex-shrink-0" />
            {motivoBloqueo || "No puedes escribir en este ticket."}
          </p>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              enviarMensaje();
            }}
            className="flex items-end gap-2"
          >
            <textarea
              value={mensaje}
              onChange={(e) => setMensaje(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  enviarMensaje();
                }
              }}
              rows={2}
              placeholder="Escribe un mensaje… (Enter para enviar, Shift+Enter para otra línea)"
              className="flex-1 resize-none rounded-lg border border-gray-300 dark:border-zinc-600 bg-white dark:bg-zinc-900 px-3 py-2 text-sm text-gray-900 dark:text-white placeholder:text-gray-400 focus:border-[var(--brand-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]/20"
            />
            <button
              type="submit"
              disabled={!mensaje.trim()}
              className="inline-flex items-center gap-2 rounded-lg bg-[var(--theme-button-primary-bg)] px-4 py-2 text-sm font-semibold text-[var(--theme-button-primary-text)] transition hover:bg-[var(--theme-button-primary-hover-bg)] disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Send className="w-4 h-4" />
              Enviar
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
