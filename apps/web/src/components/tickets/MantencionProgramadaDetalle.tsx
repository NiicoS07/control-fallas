"use client";

import { esTicketCerrado } from "@/lib/tickets/estados";
import { etiquetaEstado } from "@/lib/estados/presentacion";
import { useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { apiJson } from "@/lib/api/client";
import { publicarTicketMutado } from "@/lib/realtime/ticket-events";
import SolicitudEquipos from "./SolicitudEquipos";
import MantencionProgramadaPlano from "./MantencionProgramadaPlano";
import ChatTicket from "./ChatTicket";
import type { TicketDetalle } from "./ticket-detalle-types";

export default function MantencionProgramadaDetalle({
  ticket,
  onCambiado,
  bloqueado = false,
}: {
  ticket: TicketDetalle;
  onCambiado: () => void;
  bloqueado?: boolean;
}) {
  const { data: session } = useSession();
  const admin =
    (session?.user as { rol?: string } | undefined)?.rol === "ADMIN";
  const [dialogo, setDialogo] = useState<{
    accion: "editar" | "cerrar" | "cancelar";
    version: number;
    descripcion: string;
    periodo: string;
    categoria: string;
    comentario: string;
  } | null>(null);
  const [categorias, setCategorias] = useState<
    { id: number; nombre: string }[]
  >([]);
  const [error, setError] = useState("");
  const [guardando, setGuardando] = useState(false);
  const items = ticket.itemsEquipo ?? [];
  const resueltos = items.filter(
    (i) => i.resultado === "APLICADO" || i.resultado === "OMITIDO",
  ).length;
  const abierta = !esTicketCerrado(ticket.estado);
  const conExcepciones = items.some((i) => i.resultado !== "APLICADO");
  async function abrir(accion: "editar" | "cerrar" | "cancelar") {
    setError("");
    setDialogo({
      accion,
      version: ticket.version!,
      descripcion: ticket.descripcion ?? "",
      periodo: ticket.periodo ?? "",
      categoria: String(ticket.categoriaMantencionId ?? ""),
      comentario: "",
    });
    if (accion === "editar") {
      try {
        setCategorias(await apiJson("/api/mantenciones/categorias"));
      } catch (e) {
        setError(
          e instanceof Error ? e.message : "No se pudo cargar el catálogo",
        );
      }
    }
  }
  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    if (!dialogo) return;
    setGuardando(true);
    setError("");
    try {
      const accion = dialogo.accion;
      await apiJson(
        `/api/mantenciones-programadas/${ticket.id}${accion === "editar" ? "" : `/${accion}`}`,
        {
          method: accion === "editar" ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            version: dialogo.version,
            descripcion: dialogo.descripcion,
            periodo: dialogo.periodo,
            categoriaMantencionId: Number(dialogo.categoria),
            comentario: dialogo.comentario,
            motivo: dialogo.comentario,
          }),
        },
      );
      publicarTicketMutado(true, ticket.id, [
        accion === "cerrar"
          ? "closed"
          : accion === "cancelar"
            ? "cancelled"
            : "updated",
      ]);
      setDialogo(null);
      onCambiado();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar");
      onCambiado();
    } finally {
      setGuardando(false);
    }
  }
  const titulo =
    dialogo?.accion === "editar"
      ? "Editar mantención programada"
      : dialogo?.accion === "cerrar"
        ? "Cerrar mantención"
        : "Cancelar mantención";
  const input =
    "mt-1 w-full rounded-lg border border-gray-300 bg-transparent p-2.5";
  return (
    <div className="space-y-5">
      <Link href="/mantenciones/programadas" className="text-sm underline">
        Todas las mantenciones programadas
      </Link>
      <header className="space-y-3 rounded-xl border border-gray-200 bg-white p-5 dark:border-zinc-700 dark:bg-zinc-800">
        <p className="text-sm text-gray-500">
          Mantención #{ticket.id} · {ticket.periodo} ·{" "}
          {etiquetaEstado(ticket.estado, ticket.tipo)}
        </p>
        <h1 className="text-2xl font-semibold">{ticket.titulo}</h1>
        <p className="whitespace-pre-wrap">{ticket.descripcion}</p>
        <p className="text-sm">
          Categoría: {ticket.categoriaMantencion?.nombre ?? "—"}
        </p>
        {ticket.solicitudOrigen && (
          <p className="text-sm">
            Desde{" "}
            <Link
              className="underline"
              href={`/tickets/${ticket.solicitudOrigen.id}`}
            >
              solicitud #{ticket.solicitudOrigen.id}
            </Link>
          </p>
        )}
        <p className="text-sm">
          {ticket.asignaciones?.length
            ? `La tomaron: ${ticket.asignaciones.map((a) => a.nombre).join(", ")}`
            : "Sin soportes asignados"}
        </p>
        <progress
          className="h-2 w-full accent-[var(--brand-primary)]"
          max={items.length || 1}
          value={resueltos}
          aria-label="Avance de mantención"
        />
        <p className="text-sm">
          {resueltos}/{items.length} resueltos ·{" "}
          {items.filter((i) => i.resultado === "APLICADO").length} listos
        </p>
        {ticket.cerradoConExcepciones && (
          <p className="text-sm text-gray-500">
            Cerrada con excepciones; consulta los comentarios y resultados.
          </p>
        )}
        {abierta && (
          <p className="text-sm text-gray-500">
            Soporte toma y ejecuta esta mantención desde la app móvil. Se
            cerrará al resolver todos los equipos.
          </p>
        )}
        {admin && abierta && !bloqueado && (
          <div className="flex flex-wrap gap-2">
            <button
              className="rounded-lg border px-3 py-2 text-sm"
              onClick={() => void abrir("editar")}
            >
              Editar
            </button>
            <button
              className="rounded-lg bg-[var(--brand-primary)] px-3 py-2 text-sm text-white"
              onClick={() => void abrir("cerrar")}
            >
              Cerrar mantención
            </button>
            <button
              className="rounded-lg border px-3 py-2 text-sm text-red-700"
              onClick={() => void abrir("cancelar")}
            >
              Cancelar mantención
            </button>
          </div>
        )}
      </header>
      <MantencionProgramadaPlano ticket={ticket} />
      <SolicitudEquipos
        ticketId={ticket.id}
        items={items}
        alcanceEspacioCompleto={ticket.alcanceEspacioCompleto}
        ubicacion="Laboratorio"
        puedeEjecutar={false}
        esMantencion
        onCambiado={onCambiado}
      />
      <ChatTicket
        ticketId={ticket.id}
        comentarios={ticket.comentarios ?? []}
        onComentarioEnviado={onCambiado}
        bloqueado={bloqueado || !abierta || !ticket.puedeComentar}
        motivoBloqueo={
          !abierta
            ? "Esta mantención ya terminó."
            : "Solo el administrador y los soportes que la tomaron pueden comentar."
        }
      />
      {dialogo && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="programada-dialog-title"
        >
          <div className="w-full max-w-lg overflow-hidden rounded-xl border bg-white dark:bg-zinc-800">
            <header className="flex items-center justify-between bg-[var(--brand-primary)] px-5 py-4 text-white">
              <h2 id="programada-dialog-title" className="font-semibold">
                {titulo}
              </h2>
              <button
                disabled={guardando}
                onClick={() => setDialogo(null)}
                aria-label="Cerrar diálogo"
              >
                ✕
              </button>
            </header>
            <form onSubmit={guardar} className="space-y-4 p-5">
              {dialogo.accion === "editar" ? (
                <>
                  <label className="block text-sm">
                    Período
                    <input
                      required
                      maxLength={80}
                      className={input}
                      value={dialogo.periodo}
                      onChange={(e) =>
                        setDialogo({ ...dialogo, periodo: e.target.value })
                      }
                    />
                  </label>
                  <label className="block text-sm">
                    Categoría
                    <select
                      required
                      className={input}
                      value={dialogo.categoria}
                      onChange={(e) =>
                        setDialogo({ ...dialogo, categoria: e.target.value })
                      }
                    >
                      {!categorias.some(
                        (c) => String(c.id) === dialogo.categoria,
                      ) && (
                        <option value={dialogo.categoria}>
                          {ticket.categoriaMantencion?.nombre}
                        </option>
                      )}
                      {categorias.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.nombre}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block text-sm">
                    Descripción
                    <textarea
                      required
                      maxLength={1000}
                      className={input}
                      rows={4}
                      value={dialogo.descripcion}
                      onChange={(e) =>
                        setDialogo({ ...dialogo, descripcion: e.target.value })
                      }
                    />
                  </label>
                </>
              ) : (
                <>
                  <p className="text-sm">
                    {dialogo.accion === "cerrar"
                      ? conExcepciones
                        ? "Quedan equipos pendientes, con falla u omitidos. Explica el cierre anticipado."
                        : "El cierre generará un registro en la bitácora."
                      : "Se conservarán los resultados y comentarios. No se anotará trabajo como terminado."}
                  </p>
                  <label className="block text-sm">
                    {dialogo.accion === "cancelar"
                      ? "Motivo"
                      : "Comentario de cierre"}
                    <textarea
                      required={dialogo.accion === "cancelar" || conExcepciones}
                      maxLength={1000}
                      className={input}
                      rows={3}
                      value={dialogo.comentario}
                      onChange={(e) =>
                        setDialogo({ ...dialogo, comentario: e.target.value })
                      }
                    />
                  </label>
                </>
              )}
              {error && (
                <p role="alert" className="text-sm text-red-600">
                  {error}
                </p>
              )}
              <div className="flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  disabled={guardando}
                  onClick={() => setDialogo(null)}
                  className="rounded-lg border px-3 py-2"
                >
                  Volver
                </button>
                <button
                  disabled={guardando}
                  className="rounded-lg bg-[var(--brand-primary)] px-4 py-2 text-white disabled:opacity-50"
                >
                  {guardando
                    ? "Guardando…"
                    : dialogo.accion === "editar"
                      ? "Guardar cambios"
                      : titulo}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
