"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  activateInstitution,
  archiveInstitution,
  getInstitution,
  reactivateInstitution,
  restoreInstitution,
  suspendInstitution,
  RestClientError,
} from "../../../_lib/api";
import { READINESS_LABELS, STATUS_LABELS, type InstitutionDetail } from "../../../_lib/types";
import { formatearFechaHoraOGuion } from "@/lib/fechas";
import { SkeletonForm } from "@/components/ui/Skeleton";

type Action = "activate" | "suspend" | "reactivate" | "archive" | "restore";

const ACTION_LABELS: Record<Action, string> = {
  activate: "Activar institución",
  suspend: "Suspender",
  reactivate: "Reactivar",
  archive: "Archivar",
  restore: "Restaurar",
};

const REASON_REQUIRED: Record<Action, boolean> = {
  activate: false,
  suspend: true,
  reactivate: true,
  archive: true,
  restore: true,
};

export default function InstitucionTransicionesPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [detail, setDetail] = useState<InstitutionDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<Action | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ action: Action; at: string; reason?: string } | null>(null);

  function load() {
    setError(null);
    getInstitution(id)
      .then(setDetail)
      .catch((err) => setError(err instanceof RestClientError ? err.message : "No se pudo cargar la institución"));
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  if (error && !detail) return <p className="rounded-md bg-red-50 p-4 text-sm text-red-700">{error}</p>;
  if (!detail) return <SkeletonForm fields={3} />;

  const availableActions: Action[] = (() => {
    switch (detail.status) {
      case "PREPARATION":
        return ["activate", "archive"];
      case "ACTIVE":
        return ["suspend"];
      case "SUSPENDED":
        return ["reactivate", "archive"];
      case "ARCHIVED":
        return ["restore"];
      default:
        return [];
    }
  })();

  async function confirm() {
    if (!pending || !detail) return;
    if (REASON_REQUIRED[pending] && !reason.trim()) {
      setError("El motivo es obligatorio para esta acción");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      switch (pending) {
        case "activate":
          await activateInstitution(id, detail.version);
          break;
        case "suspend":
          await suspendInstitution(id, detail.version, reason.trim());
          break;
        case "reactivate":
          await reactivateInstitution(id, detail.version, reason.trim());
          break;
        case "archive":
          await archiveInstitution(id, detail.version, reason.trim());
          break;
        case "restore":
          await restoreInstitution(id, detail.version, reason.trim());
          break;
      }
      setResult({ action: pending, at: new Date().toISOString(), reason: reason.trim() || undefined });
      setPending(null);
      setReason("");
      load();
    } catch (err) {
      if (err instanceof RestClientError && (err.code === "TENANT_VERSION_CONFLICT" || err.code === "TENANT_STATE_CONFLICT")) {
        load();
      }
      if (err instanceof RestClientError && err.code === "TENANT_NOT_READY") {
        const missing = (err.details as { missing?: string[] } | undefined)?.missing ?? [];
        setError(`Faltan pasos para activar: ${missing.map((m) => READINESS_LABELS[m as keyof typeof READINESS_LABELS] ?? m).join(", ")}`);
      } else {
        setError(err instanceof RestClientError ? err.message : "No se pudo completar la acción");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="rounded-lg border border-[var(--cf-borde)] bg-[var(--cf-superficie)] p-4">
        <p className="text-xs uppercase text-[var(--cf-gris-texto)]">Estado actual</p>
        <p className="text-lg font-semibold">{STATUS_LABELS[detail.status]}</p>
      </div>

      {error && <p className="rounded-md bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {result && (
        <p className="rounded-md bg-emerald-50 p-3 text-sm text-emerald-800">
          {ACTION_LABELS[result.action]} confirmado el {formatearFechaHoraOGuion(result.at)}
          {result.reason ? ` — motivo: ${result.reason}` : ""}.
        </p>
      )}

      {availableActions.length === 0 && (
        <p className="text-sm text-[var(--cf-gris-texto)]">No hay transiciones disponibles para el estado actual.</p>
      )}

      <div className="flex flex-wrap gap-3">
        {availableActions.map((action) => (
          <button
            key={action}
            type="button"
            onClick={() => {
              setPending(action);
              setReason("");
              setError(null);
            }}
            className={`rounded-md px-4 py-2 text-sm font-medium text-white hover:opacity-90 ${
              action === "suspend" || action === "archive" ? "bg-red-700" : "bg-[var(--cf-boton)]"
            }`}
          >
            {ACTION_LABELS[action]}
          </button>
        ))}
      </div>

      {pending && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-lg bg-[var(--cf-superficie)] p-6">
            <h3 className="text-lg font-semibold">{ACTION_LABELS[pending]}</h3>
            <p className="mt-2 text-sm text-[var(--cf-gris-texto)]">
              {pending === "suspend" && "Se cortarán las sesiones vigentes y se impedirán nuevos accesos en web, escritorio y móvil. Los datos y la configuración se conservan."}
              {pending === "reactivate" && `La institución volverá a estar disponible.${detail.quotas && Object.values(detail.quotas.alerts).includes("OVER_QUOTA") ? " Sigue sobrecuota: se conserva todo lo existente pero las altas de esa dimensión seguirán bloqueadas." : ""}`}
              {pending === "archive" && "Es una baja retentiva, no un borrado: la institución desaparece de la lista operativa por defecto pero conserva ficha, configuración y actividad."}
              {pending === "restore" && "No otorga acceso inmediato: si la institución ya estuvo activa, vuelve a Suspendido para revisión; si nunca se activó, retoma el asistente en preparación."}
              {pending === "activate" && "Se creará el catálogo base y se emitirá la invitación al administrador principal."}
            </p>
            {REASON_REQUIRED[pending] && (
              <div className="mt-4">
                <label className="block text-sm font-medium">Motivo (obligatorio)</label>
                <textarea
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  rows={3}
                  className="mt-1 w-full rounded-md border border-[var(--cf-borde)] px-3 py-2 text-sm"
                />
              </div>
            )}
            <div className="mt-6 flex justify-end gap-2">
              <button type="button" onClick={() => setPending(null)} className="rounded-md border border-[var(--cf-borde)] px-4 py-2 text-sm hover:bg-[var(--cf-fondo)]">
                Cancelar
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={confirm}
                className="rounded-md bg-[var(--cf-boton)] px-4 py-2 text-sm font-medium text-white hover:brightness-110 disabled:opacity-50"
              >
                {busy ? "Procesando…" : "Confirmar"}
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="flex justify-end">
        <Link href="/platform" className="text-sm text-[var(--cf-gris-texto)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)]">
          Volver al dashboard
        </Link>
      </div>
    </div>
  );
}
