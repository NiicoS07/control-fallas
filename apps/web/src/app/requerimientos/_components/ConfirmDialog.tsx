"use client";

import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Loader2 } from "lucide-react";

type ConfirmDialogProps = {
  open: boolean;
  title: string;
  description: React.ReactNode;
  confirmText?: string;
  cancelText?: string;
  variant?: "default" | "danger";
  loading?: boolean;
  onClose: () => void;
  onConfirm: () => void;
};

/**
 * Confirmación genérica del módulo: esquinas redondeadas, sin sombras duras
 * de color. Usa `@radix-ui/react-dialog` (como `TicketDetalleModal`) en vez
 * de un `<div>` a mano: `Esc` cierra salvo mientras `loading` es true, el
 * foco queda atrapado dentro y vuelve al botón que lo abrió al cerrar.
 */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmText = "Confirmar",
  cancelText = "Cancelar",
  variant = "default",
  loading = false,
  onClose,
  onConfirm,
}: ConfirmDialogProps) {
  const confirmClass =
    variant === "danger"
      ? "bg-red-600 hover:bg-red-700 text-white"
      : "bg-[var(--theme-button-primary-bg)] hover:bg-[var(--theme-button-primary-hover-bg)] text-[var(--theme-button-primary-text)]";
  return (
    <DialogPrimitive.Root
      open={open}
      onOpenChange={(nextOpen) => {
        // Mientras se está confirmando (`loading`) no se cierra con `Esc` ni
        // clic afuera: dejaría una mutación en curso sin diálogo que la
        // reporte.
        if (!nextOpen && !loading) onClose();
      }}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/40 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          className="fixed left-1/2 top-1/2 z-50 w-full max-w-md -translate-x-1/2 -translate-y-1/2 rounded-xl bg-white shadow-lg data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 dark:bg-zinc-800"
          onEscapeKeyDown={(event) => {
            if (loading) event.preventDefault();
          }}
          onPointerDownOutside={(event) => {
            if (loading) event.preventDefault();
          }}
        >
          <div className="border-b border-gray-200 px-5 py-4 dark:border-zinc-700">
            <DialogPrimitive.Title className="text-lg font-semibold text-gray-900 dark:text-white">
              {title}
            </DialogPrimitive.Title>
          </div>
          <DialogPrimitive.Description asChild>
            <div className="px-5 py-4 text-sm text-gray-700 dark:text-gray-300">{description}</div>
          </DialogPrimitive.Description>
          <div className="flex items-center justify-end gap-2 border-t border-gray-200 px-5 py-4 dark:border-zinc-700">
            <button onClick={onClose} disabled={loading} className="btn-secondary h-9 rounded-xl px-3 text-sm disabled:opacity-50">
              {cancelText}
            </button>
            <button
              onClick={onConfirm}
              disabled={loading}
              className={`inline-flex h-9 items-center gap-2 rounded-xl px-3 text-sm transition disabled:opacity-50 ${confirmClass}`}
            >
              {loading && <Loader2 className="h-4 w-4 animate-spin" />}
              {confirmText}
            </button>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
