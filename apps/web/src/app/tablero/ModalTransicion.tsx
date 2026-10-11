"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import type { DatoPedido, TarjetaTablero } from "@/lib/tablero/transiciones";

/**
 * El modal chico que pide lo que a una transición le falta antes de llamar al
 * comando: el motivo de una cancelación o de una reapertura, o el comentario
 * (opcional) con que se cierra un ticket.
 *
 * Las transiciones que piden más que un texto no pasan por acá: se derivan al
 * detalle del ticket, que es donde están los equipos uno por uno.
 */

type Copy = {
  titulo: string;
  descripcion: (tarjeta: TarjetaTablero) => string;
  etiqueta: string;
  marcador: string;
  obligatorio: boolean;
  confirmar: string;
};

const COPY: Record<DatoPedido, Copy> = {
  motivoCancelacion: {
    titulo: "Cancelar el reporte",
    descripcion: (t) =>
      `El ticket #${t.id} queda cancelado y sus ${t.cantidadEquipos === 1 ? "equipo vuelve" : "equipos vuelven"} a estado operativo. Un ticket cancelado no se reactiva.`,
    etiqueta: "Motivo de la cancelación",
    marcador: "Por qué se descarta este reporte",
    obligatorio: true,
    confirmar: "Cancelar el ticket",
  },
  motivoReapertura: {
    titulo: "Reabrir el ticket",
    descripcion: (t) =>
      `Se reabren los ${t.cantidadEquipos} ${t.cantidadEquipos === 1 ? "equipo" : "equipos"} del ticket #${t.id} y vuelve a Pendiente. Si solo falló uno, conviene reabrirlo desde el detalle y elegirlo ahí.`,
    etiqueta: "Motivo de la reapertura",
    marcador: "Qué volvió a fallar",
    obligatorio: true,
    confirmar: "Reabrir el ticket",
  },
  comentarioCierre: {
    titulo: "Cerrar el ticket",
    descripcion: (t) =>
      `El ticket #${t.id} queda cerrado y sus ${t.cantidadEquipos === 1 ? "equipo vuelve" : "equipos vuelven"} a estado operativo.`,
    etiqueta: "Comentario de cierre (opcional)",
    marcador: "Qué se hizo, si vale la pena dejarlo anotado",
    obligatorio: false,
    confirmar: "Cerrar el ticket",
  },
};

export default function ModalTransicion({
  dato,
  tarjeta,
  enCurso,
  onConfirmar,
  onCancelar,
}: {
  dato: DatoPedido;
  tarjeta: TarjetaTablero;
  enCurso: boolean;
  onConfirmar: (texto: string) => void;
  onCancelar: () => void;
}) {
  const copy = COPY[dato];
  const [texto, setTexto] = useState("");
  const campo = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    campo.current?.focus();
  }, []);

  const falta = copy.obligatorio && !texto.trim();

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-transicion-titulo"
      onKeyDown={(e) => {
        if (e.key === "Escape" && !enCurso) onCancelar();
      }}
    >
      <div className="w-full max-w-md rounded-xl border border-gray-200/80 bg-white dark:border-zinc-700/60 dark:bg-zinc-800">
        <div className="border-b border-gray-200/80 px-5 py-4 dark:border-zinc-700/60">
          <h3
            id="modal-transicion-titulo"
            className="text-base font-semibold text-gray-900 dark:text-gray-100"
          >
            {copy.titulo}
          </h3>
        </div>

        <div className="space-y-3 px-5 py-4">
          <p className="text-sm text-gray-600 dark:text-gray-300">{copy.descripcion(tarjeta)}</p>
          <div>
            <label
              htmlFor="modal-transicion-texto"
              className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-200"
            >
              {copy.etiqueta}
            </label>
            <textarea
              id="modal-transicion-texto"
              ref={campo}
              rows={3}
              value={texto}
              disabled={enCurso}
              onChange={(e) => setTexto(e.target.value)}
              placeholder={copy.marcador}
              className="w-full rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)] disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-gray-100"
            />
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-gray-200/80 px-5 py-4 dark:border-zinc-700/60">
          <button
            type="button"
            onClick={onCancelar}
            disabled={enCurso}
            className="btn-secondary h-9 rounded-lg px-3 text-sm disabled:opacity-50"
          >
            Volver
          </button>
          <button
            type="button"
            onClick={() => onConfirmar(texto.trim())}
            disabled={falta || enCurso}
            className="inline-flex h-9 items-center gap-2 rounded-lg bg-[var(--brand-primary)] px-3 text-sm font-medium text-white transition hover:bg-[var(--brand-accent)] disabled:opacity-50"
          >
            {enCurso && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {copy.confirmar}
          </button>
        </div>
      </div>
    </div>
  );
}
