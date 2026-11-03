"use client";

import { useEffect, useState } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Loader2, Save } from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/api/client";
import { diaLocal } from "@/lib/fechas";
import { validarPeriodo, validarVentana } from "../_lib/validacion";
import type { Campana } from "../_lib/types";

const inputClass =
  "w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 outline-none transition focus:border-[var(--brand-primary)] focus:ring-2 focus:ring-[var(--brand-primary)]/30 dark:border-zinc-600 dark:bg-zinc-800 dark:text-white";
const labelClass = "mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300";

type CampanaDialogProps = {
  /** `null` crea una campaña nueva; con una campaña, la edita (solo BORRADOR). */
  campana: Campana | null;
  onClose: () => void;
  onSaved: () => void;
};

export function CampanaDialog({ campana, onClose, onSaved }: CampanaDialogProps) {
  const [periodo, setPeriodo] = useState(campana?.periodo ?? "");
  const [fechaApertura, setFechaApertura] = useState(campana ? diaLocal(campana.fechaApertura) : "");
  const [fechaLimite, setFechaLimite] = useState(campana ? diaLocal(campana.fechaLimite) : "");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setError(null);
  }, [periodo, fechaApertura, fechaLimite]);

  async function guardar(event: React.FormEvent) {
    event.preventDefault();
    const errorPeriodo = validarPeriodo(periodo);
    if (errorPeriodo) return setError(errorPeriodo);
    const errorVentana = validarVentana(fechaApertura, fechaLimite);
    if (errorVentana) return setError(errorVentana);

    setGuardando(true);
    setError(null);
    try {
      const body = { periodo: periodo.trim(), fechaApertura, fechaLimite, ...(campana ? { version: campana.version } : {}) };
      const res = await apiFetch(
        campana ? `/api/requerimientos/campanas/${campana.id}` : "/api/requerimientos/campanas",
        {
          method: campana ? "PUT" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
      );
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error ?? "No se pudo guardar la campaña");
        return;
      }
      toast.success(campana ? "Campaña actualizada" : "Campaña creada");
      onSaved();
    } catch (problema) {
      console.error("Error al guardar la campaña de requerimientos:", problema);
      setError("Ocurrió un error al guardar");
    } finally {
      setGuardando(false);
    }
  }

  return (
    <DialogPrimitive.Root open onOpenChange={(nextOpen) => { if (!nextOpen && !guardando) onClose(); }}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/40 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          className="fixed left-1/2 top-1/2 z-50 w-full max-w-md -translate-x-1/2 -translate-y-1/2 rounded-xl bg-white shadow-lg data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 dark:bg-zinc-800"
          onEscapeKeyDown={(event) => { if (guardando) event.preventDefault(); }}
          onPointerDownOutside={(event) => { if (guardando) event.preventDefault(); }}
        >
      <form
        onSubmit={guardar}
        className="contents"
      >
        <div className="border-b border-gray-200 px-5 py-4 dark:border-zinc-700">
          <DialogPrimitive.Title className="text-lg font-semibold text-gray-900 dark:text-white">
            {campana ? "Editar campaña" : "Nueva campaña de requerimientos"}
          </DialogPrimitive.Title>
          <DialogPrimitive.Description asChild>
            <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
              {campana ? "Solo se puede editar mientras está en borrador." : "Queda en borrador hasta que la abras."}
            </p>
          </DialogPrimitive.Description>
        </div>
        <div className="space-y-4 px-5 py-4">
          <div>
            <label className={labelClass} htmlFor="periodo">
              Periodo
            </label>
            <input
              id="periodo"
              className={inputClass}
              value={periodo}
              onChange={(event) => setPeriodo(event.target.value)}
              placeholder="Ej: 2027-1"
              maxLength={20}
              autoFocus
              required
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelClass} htmlFor="fechaApertura">
                Apertura
              </label>
              <input
                id="fechaApertura"
                type="date"
                className={inputClass}
                value={fechaApertura}
                max={fechaLimite || undefined}
                onChange={(event) => setFechaApertura(event.target.value)}
                required
              />
            </div>
            <div>
              <label className={labelClass} htmlFor="fechaLimite">
                Fecha límite
              </label>
              <input
                id="fechaLimite"
                type="date"
                className={inputClass}
                value={fechaLimite}
                min={fechaApertura || undefined}
                onChange={(event) => setFechaLimite(event.target.value)}
                required
              />
            </div>
          </div>
          {error && (
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
              {error}
            </p>
          )}
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-gray-200 px-5 py-4 dark:border-zinc-700">
          <button type="button" onClick={onClose} disabled={guardando} className="btn-secondary h-9 rounded-xl px-3 text-sm disabled:opacity-50">
            Cancelar
          </button>
          <button
            type="submit"
            disabled={guardando}
            className="inline-flex h-9 items-center gap-2 rounded-xl bg-[var(--theme-button-primary-bg)] px-3 text-sm text-[var(--theme-button-primary-text)] transition hover:bg-[var(--theme-button-primary-hover-bg)] disabled:opacity-50"
          >
            {guardando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            Guardar
          </button>
        </div>
      </form>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
