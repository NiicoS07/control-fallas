"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import {
  AlertCircle,
  BarChart3,
  ClipboardList,
  Lock,
  Plus,
  Pencil,
  PlayCircle,
  RefreshCcw,
} from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/api/client";
import { useTenantId } from "@/hooks/useRealtimeLabs";
import { getRealtimeClient, getRealtimeProviderName } from "@/lib/realtime";
import { queryKeys } from "@/lib/realtime/query-keys";
import { formatearFechaOGuion } from "@/lib/fechas";
import { CampanaDialog } from "./_components/CampanaDialog";
import { ConfirmDialog } from "./_components/ConfirmDialog";
import { accionesCampana } from "./_lib/permisos";
import { BADGE_CAMPANA } from "./_lib/estilos";
import type { CampanaConAvance } from "./_lib/types";

const cardClass =
  "rounded-xl border border-gray-200 bg-white p-5 shadow-sm dark:border-zinc-700 dark:bg-zinc-800";

const ESTADO_LABEL: Record<CampanaConAvance["estado"], string> = {
  BORRADOR: "Borrador",
  ABIERTA: "Abierta",
  CERRADA: "Cerrada",
};

export default function RequerimientosPage() {
  const { data: session } = useSession();
  const rol = (session?.user as any)?.rol as string | undefined;
  const tenantId = useTenantId();

  const [campanas, setCampanas] = useState<CampanaConAvance[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [creando, setCreando] = useState(false);
  const [editando, setEditando] = useState<CampanaConAvance | null>(null);
  const [abriendo, setAbriendo] = useState<CampanaConAvance | null>(null);
  const [cerrando, setCerrando] = useState<CampanaConAvance | null>(null);
  const [procesando, setProcesando] = useState(false);

  const cargar = useCallback(async () => {
    setCargando(true);
    setError(null);
    try {
      const res = await apiFetch("/api/requerimientos/campanas", { cache: "no-store" });
      if (res.status === 403) {
        setError("No tienes permiso para ver los requerimientos semestrales.");
        return;
      }
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        setError(data?.error ?? "No se pudieron cargar las campañas.");
        return;
      }
      setCampanas(await res.json());
    } catch (problema) {
      console.error("Error al cargar las campañas de requerimientos:", problema);
      setError("Ocurrió un error al cargar las campañas.");
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  // El outbox emite RequirementChanged a las salas de rol de soporte y admin
  // (`requirementScopes`), así que la lista abierta en otro equipo se
  // refresca sola cuando alguien crea, abre o cierra una campaña.
  useEffect(() => {
    if (!tenantId || getRealtimeProviderName() !== "socket") return;
    const cliente = getRealtimeClient();
    const baja = cliente.subscribe(queryKeys.requirementCampaigns(tenantId), () => void cargar());
    return () => baja();
  }, [cargar, tenantId]);

  async function abrir(campana: CampanaConAvance) {
    setProcesando(true);
    try {
      const res = await apiFetch(`/api/requerimientos/campanas/${campana.id}/abrir`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ version: campana.version }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        toast.error(data?.error ?? "No se pudo abrir la campaña");
        return;
      }
      toast.success(`Campaña ${campana.periodo} abierta`);
      setAbriendo(null);
      await cargar();
    } catch (problema) {
      console.error("Error al abrir la campaña de requerimientos:", problema);
      toast.error("Ocurrió un error al abrir la campaña");
    } finally {
      setProcesando(false);
    }
  }

  async function cerrar(campana: CampanaConAvance) {
    setProcesando(true);
    try {
      const res = await apiFetch(`/api/requerimientos/campanas/${campana.id}/cerrar`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ version: campana.version }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        toast.error(data?.error ?? "No se pudo cerrar la campaña");
        return;
      }
      toast.success(`Campaña ${campana.periodo} cerrada`);
      setCerrando(null);
      await cargar();
    } catch (problema) {
      console.error("Error al cerrar la campaña de requerimientos:", problema);
      toast.error("Ocurrió un error al cerrar la campaña");
    } finally {
      setProcesando(false);
    }
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <div className="rounded-xl bg-[var(--brand-primary)]/10 p-2.5">
            <ClipboardList className="h-6 w-6 text-[var(--brand-primary)]" />
          </div>
          <div>
            <h1 className="text-2xl font-semibold text-gray-900 dark:text-white">Requerimientos semestrales</h1>
            <p className="text-sm text-gray-600 dark:text-gray-400">
              Campañas de software, hardware y otros, por laboratorio y aula.
            </p>
          </div>
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => void cargar()}
            disabled={cargando}
            className="btn-secondary inline-flex h-10 items-center justify-center gap-2 rounded-xl px-3 text-sm font-medium disabled:opacity-50"
          >
            <RefreshCcw className={`h-4 w-4 ${cargando ? "animate-spin" : ""}`} />
            <span className="hidden sm:inline">Actualizar</span>
          </button>
          {accionesCampana(rol, "BORRADOR").puedeEditar && (
            <button
              onClick={() => setCreando(true)}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-[var(--theme-button-primary-bg)] px-4 text-sm font-medium text-[var(--theme-button-primary-text)] transition hover:bg-[var(--theme-button-primary-hover-bg)]"
            >
              <Plus className="h-4 w-4" />
              Nueva campaña
            </button>
          )}
        </div>
      </div>

      {error ? (
        <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          {error}
        </div>
      ) : cargando ? (
        <div className="flex items-center justify-center gap-2 py-16 text-gray-500 dark:text-gray-400">
          <RefreshCcw className="h-5 w-5 animate-spin" />
          Cargando...
        </div>
      ) : campanas.length === 0 ? (
        <div className={`${cardClass} text-center text-sm text-gray-500 dark:text-gray-400`}>
          Todavía no hay campañas de requerimientos.
        </div>
      ) : (
        <ul className="space-y-3">
          {campanas.map((campana) => {
            const acciones = accionesCampana(rol, campana.estado);
            return (
              <li key={campana.id} className={cardClass}>
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 flex-1">
                    <div className="mb-1.5 flex flex-wrap items-center gap-2">
                      <span className="text-base font-semibold text-gray-900 dark:text-white">{campana.periodo}</span>
                      <span
                        className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${BADGE_CAMPANA[campana.estado]}`}
                      >
                        {ESTADO_LABEL[campana.estado]}
                      </span>
                      {campana.estado === "CERRADA" && (
                        <span className="inline-flex items-center gap-1 text-xs text-gray-500 dark:text-gray-400">
                          <Lock className="h-3 w-3" />
                          Solo lectura
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-gray-500 dark:text-gray-400">
                      Apertura {formatearFechaOGuion(campana.fechaApertura)} · Límite{" "}
                      {formatearFechaOGuion(campana.fechaLimite)}
                      {campana.fechaCierre ? ` · Cerrada el ${formatearFechaOGuion(campana.fechaCierre)}` : ""}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-3 text-xs text-gray-600 dark:text-gray-300">
                      <span>
                        <strong className="text-emerald-700 dark:text-emerald-300">{campana.cargadas}</strong> cargadas
                      </span>
                      <span>
                        <strong className="text-amber-700 dark:text-amber-300">{campana.pendientes}</strong> pendientes
                      </span>
                      {campana.sinAbrir > 0 && (
                        <span>
                          <strong className="text-gray-700 dark:text-gray-300">{campana.sinAbrir}</strong> sin abrir
                        </span>
                      )}
                      {campana.noIncluidos > 0 && (
                        <span>
                          <strong className="text-gray-500 dark:text-gray-400">{campana.noIncluidos}</strong> no incluidos
                        </span>
                      )}
                      <span className="text-gray-400 dark:text-gray-500">de {campana.espacios} espacios</span>
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-wrap gap-1">
                    <Link
                      href={`/requerimientos/${campana.id}`}
                      className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-gray-600 transition hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-zinc-700"
                    >
                      Ver espacios
                    </Link>
                    <Link
                      href={`/requerimientos/${campana.id}/consolidado`}
                      className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-gray-600 transition hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-zinc-700"
                    >
                      <BarChart3 className="h-3.5 w-3.5" />
                      Consolidado
                    </Link>
                    {acciones.puedeEditar && (
                      <button
                        onClick={() => setEditando(campana)}
                        className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-gray-600 transition hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-zinc-700"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Editar
                      </button>
                    )}
                    {acciones.puedeAbrir && (
                      <button
                        onClick={() => setAbriendo(campana)}
                        className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-sky-700 transition hover:bg-sky-50 dark:text-sky-300 dark:hover:bg-sky-500/10"
                      >
                        <PlayCircle className="h-3.5 w-3.5" />
                        Abrir
                      </button>
                    )}
                    {acciones.puedeCerrar && (
                      <button
                        onClick={() => setCerrando(campana)}
                        className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-red-600 transition hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-500/10"
                      >
                        <Lock className="h-3.5 w-3.5" />
                        Cerrar
                      </button>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {(creando || editando) && (
        <CampanaDialog
          campana={editando}
          onClose={() => {
            setCreando(false);
            setEditando(null);
          }}
          onSaved={() => {
            setCreando(false);
            setEditando(null);
            void cargar();
          }}
        />
      )}

      {abriendo && (
        <ConfirmDialog
          open
          title="Abrir campaña"
          description={
            <>
              <p>
                Se abrirá la campaña <strong>{abriendo.periodo}</strong> y se creará una respuesta pendiente para
                cada laboratorio y aula de la institución.
              </p>
              <p className="mt-2 text-gray-500 dark:text-gray-400">
                Admin y soporte podrán cargar sus líneas hasta la fecha límite.
              </p>
            </>
          }
          confirmText="Abrir"
          loading={procesando}
          onClose={() => setAbriendo(null)}
          onConfirm={() => void abrir(abriendo)}
        />
      )}

      {cerrando && (
        <ConfirmDialog
          open
          title="Cerrar campaña"
          variant="danger"
          description={
            <>
              <p>
                Se cerrará la campaña <strong>{cerrando.periodo}</strong>. <strong>Es definitivo:</strong> no hay
                forma de volver a abrirla.
              </p>
              <p className="mt-2 text-gray-500 dark:text-gray-400">
                Las respuestas pendientes quedarán así en el consolidado, como la carga que faltó ese semestre.
              </p>
            </>
          }
          confirmText="Sí, cerrar definitivamente"
          loading={procesando}
          onClose={() => setCerrando(null)}
          onConfirm={() => void cerrar(cerrando)}
        />
      )}
    </div>
  );
}
