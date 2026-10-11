"use client";

/**
 * Chat en vivo del detalle del ticket (RF024 y la parte web de RF012).
 *
 * El componente solo se ocupa del chat: recibe los comentarios que ya trae el
 * detalle del ticket y mantiene aparte los mensajes propios en vuelo. Quien
 * refresca el detalle ante un evento de tiempo real es la página
 * (`useRealtimeTicketDetail`), que vuelve a pasar la lista por props sin
 * desmontar este componente: así no se pierde lo que se está escribiendo ni
 * el scroll de quien está leyendo más arriba.
 */

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useSession } from "next-auth/react";
import { AlertCircle, ArrowDown, Loader2, MessageSquare, Send } from "lucide-react";
import { apiFetch } from "@/lib/api/client";
import {
  claveComentario,
  esComentarioPropio,
  fusionarComentarios,
  localesPendientes,
  mensajesNuevosDeOtros,
  type ComentarioChat,
} from "@/lib/tickets/chat";

/** Margen en píxeles para considerar que el chat está "al final". */
const UMBRAL_FINAL = 80;

interface ChatTicketProps {
  ticketId: number;
  /** Comentarios del detalle, en cualquier orden. */
  comentarios: ComentarioChat[];
  /** Refetch silencioso del detalle, para que el resto de la ficha siga al día. */
  onComentarioEnviado?: () => void;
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

function formatearFecha(valor: string): string {
  const fecha = new Date(valor);
  if (Number.isNaN(fecha.getTime())) return "";
  return fecha.toLocaleString("es-CL", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function ChatTicket({ ticketId, comentarios, onComentarioEnviado }: ChatTicketProps) {
  const { data: session } = useSession();
  const usuario = session?.user as unknown as { id?: string; rol?: string } | undefined;
  const miAutorId = usuario?.id ?? null;

  const [locales, setLocales] = useState<ComentarioChat[]>([]);
  const [mensaje, setMensaje] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mensajesSinLeer, setMensajesSinLeer] = useState(0);

  const contenedorRef = useRef<HTMLDivElement | null>(null);
  const alFinalRef = useRef(true);
  const idsPreviosRef = useRef<Set<string>>(new Set());
  const primeraCargaRef = useRef(true);

  const mensajes = fusionarComentarios(comentarios, locales);

  // Cuando el servidor ya devuelve un comentario propio, se suelta la copia
  // local: el merge por id evita que se vea duplicado en el intermedio.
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

  async function enviarMensaje() {
    const texto = mensaje.trim();
    if (!texto || enviando) return;

    const tempId = `temp-${Date.now()}`;
    const optimista: ComentarioChat = {
      id: tempId,
      mensaje: texto,
      autorId: miAutorId,
      autorNombre: "Tú",
      autorTipo: usuario?.rol ?? null,
      createdAt: new Date().toISOString(),
      pendiente: true,
    };

    setMensaje("");
    setError(null);
    setEnviando(true);
    setLocales((previos) => [...previos, optimista]);
    alFinalRef.current = true;

    try {
      const response = await apiFetch(`/api/tickets/${ticketId}/comentarios`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mensaje: texto }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(data?.error || "No se pudo enviar el mensaje");
      }

      // Se reemplaza el optimista por el comentario real del servidor: cuando
      // el evento de realtime provoque el refetch, el merge lo deduplica por
      // id en vez de mostrarlo dos veces.
      const real = data && data.id !== undefined ? ({ ...data, pendiente: false } as ComentarioChat) : null;
      setLocales((previos) =>
        real
          ? previos.map((comentario) => (comentario.id === tempId ? real : comentario))
          : previos.filter((comentario) => comentario.id !== tempId),
      );

      onComentarioEnviado?.();
    } catch (err: any) {
      console.error("Error al enviar el comentario:", err);
      setLocales((previos) => previos.filter((comentario) => comentario.id !== tempId));
      // Se devuelve el texto al cuadro, salvo que ya se haya escrito otra cosa.
      setMensaje((actual) => (actual.trim() ? actual : texto));
      setError(err?.message || "No se pudo enviar el mensaje");
    } finally {
      setEnviando(false);
    }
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
              const propio = esComentarioPropio(comentario, miAutorId);
              const etiqueta = etiquetaAutor(comentario.autorTipo);

              return (
                <div
                  key={claveComentario(comentario)}
                  className={`flex ${propio ? "justify-end" : "justify-start"}`}
                >
                  <div
                    className={`flex flex-col gap-1 max-w-[80%] ${propio ? "items-end" : "items-start"}`}
                  >
                    <span className="text-xs font-semibold text-gray-600 dark:text-gray-400">
                      {comentario.autorNombre || "Usuario"}
                      {etiqueta && !propio && (
                        <span className="ml-1 font-normal text-gray-400 dark:text-gray-500">
                          · {etiqueta}
                        </span>
                      )}
                    </span>

                    <div
                      className={`rounded-2xl px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap break-words ${
                        propio
                          ? "bg-[var(--brand-primary)] text-white rounded-br-sm"
                          : "bg-white dark:bg-zinc-800 text-gray-800 dark:text-gray-200 border border-gray-200 dark:border-zinc-700 rounded-bl-sm"
                      }`}
                    >
                      {comentario.mensaje}
                    </div>

                    <div className="flex items-center gap-1 text-xs text-gray-500 dark:text-gray-400">
                      <span>{formatearFecha(comentario.createdAt)}</span>
                      {comentario.pendiente && (
                        <>
                          <Loader2 className="w-3 h-3 animate-spin" />
                          <span>Enviando…</span>
                        </>
                      )}
                    </div>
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
            className="absolute bottom-3 left-1/2 -translate-x-1/2 inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[var(--brand-primary)] text-white text-xs font-medium shadow-lg hover:bg-[var(--brand-accent)] transition"
          >
            <ArrowDown className="w-3.5 h-3.5" />
            {mensajesSinLeer === 1 ? "Mensaje nuevo" : `${mensajesSinLeer} mensajes nuevos`}
          </button>
        )}
      </div>

      <div className="border-t border-gray-200 dark:border-zinc-700 px-6 py-4">
        {error && (
          <div className="mb-3 flex items-center gap-2 rounded-lg border border-red-200 dark:border-red-900/40 bg-red-50 dark:bg-red-900/30 px-3 py-2">
            <AlertCircle className="w-4 h-4 text-red-600 dark:text-red-300 flex-shrink-0" />
            <p className="text-xs font-medium text-red-700 dark:text-red-200">{error}</p>
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void enviarMensaje();
          }}
          className="flex items-end gap-2"
        >
          <textarea
            value={mensaje}
            onChange={(e) => setMensaje(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void enviarMensaje();
              }
            }}
            rows={2}
            placeholder="Escribe un mensaje… (Enter para enviar, Shift+Enter para otra línea)"
            className="flex-1 resize-none rounded-lg border border-gray-300 dark:border-zinc-600 bg-white dark:bg-zinc-900 px-3 py-2 text-sm text-gray-900 dark:text-white placeholder:text-gray-400 focus:border-[var(--brand-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]/20"
          />
          <button
            type="submit"
            disabled={!mensaje.trim() || enviando}
            className="inline-flex items-center gap-2 rounded-lg bg-[var(--brand-primary)] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[var(--brand-accent)] disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {enviando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            Enviar
          </button>
        </form>
      </div>
    </div>
  );
}
