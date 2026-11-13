"use client";

import { useEffect, useRef } from "react";
import type { TicketMiDia } from "@/lib/inicio/mi-dia";

type Props = {
  ticket: TicketMiDia;
  tomando: boolean;
  botonOrigen: HTMLButtonElement | null;
  onCerrar: () => void;
  onConfirmar: () => void;
};

export default function DialogoTomarTicket({
  ticket,
  tomando,
  botonOrigen,
  onCerrar,
  onConfirmar,
}: Props) {
  const dialogoRef = useRef<HTMLElement>(null);
  const cancelarRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    cancelarRef.current?.focus();
    const dialogo = dialogoRef.current;
    const alPresionarTecla = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onCerrar();
        return;
      }
      if (event.key !== "Tab" || !dialogo) return;
      const controles = [
        ...dialogo.querySelectorAll<HTMLElement>(
          "button:not(:disabled), a[href], input:not(:disabled), [tabindex]:not([tabindex='-1'])",
        ),
      ];
      if (controles.length === 0) return;
      const primero = controles[0];
      const ultimo = controles[controles.length - 1];
      if (event.shiftKey && document.activeElement === primero) {
        event.preventDefault();
        ultimo.focus();
      } else if (!event.shiftKey && document.activeElement === ultimo) {
        event.preventDefault();
        primero.focus();
      }
    };
    document.addEventListener("keydown", alPresionarTecla);
    return () => {
      document.removeEventListener("keydown", alPresionarTecla);
      botonOrigen?.focus();
    };
  }, [botonOrigen, onCerrar]);

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onCerrar();
      }}
    >
      <section
        ref={dialogoRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirmar-tomar"
        className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl dark:bg-zinc-900"
      >
        <h2 id="confirmar-tomar" className="font-semibold">
          ¿Tomar «{ticket.titulo || `Ticket #${ticket.id}`}»?
        </h2>
        <p className="mt-2 text-sm text-gray-600 dark:text-gray-300">
          Quedará asignado a ti.
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <button
            ref={cancelarRef}
            type="button"
            onClick={onCerrar}
            className="rounded-lg px-3 py-2 text-sm"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={tomando}
            onClick={onConfirmar}
            className="rounded-lg bg-[var(--brand-primary)] px-3 py-2 text-sm text-white disabled:opacity-50"
          >
            {tomando ? "Tomando…" : "Tomar"}
          </button>
        </div>
      </section>
    </div>
  );
}
