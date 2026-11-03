"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useSession } from "next-auth/react";
import { AlertCircle, ArrowLeft, BarChart3, ClipboardList, Eye, Lock, Pencil, PlayCircle, RefreshCcw } from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/api/client";
import { useTenantId } from "@/hooks/useRealtimeLabs";
import { getRealtimeClient, getRealtimeProviderName } from "@/lib/realtime";
import { queryKeys } from "@/lib/realtime/query-keys";
import { formatearFechaHoraOGuion, formatearFechaOGuion } from "@/lib/fechas";
import { etiquetaEspacio } from "@/lib/requerimientos/labels";
import { Pagination, usePagination } from "@/app/components/Pagination";
import { CampanaDialog } from "../_components/CampanaDialog";
import { ConfirmDialog } from "../_components/ConfirmDialog";
import { RespuestaEspacioDialog } from "./_components/RespuestaEspacioDialog";
import { accionesCampana, puedeEditarRespuesta } from "../_lib/permisos";
import { BADGE_CAMPANA, badgeEspacio } from "../_lib/estilos";
import type { DetalleCampana, RespuestaConsolidada } from "../_lib/types";

const cardClass =
  "rounded-xl border border-gray-200 bg-white p-5 shadow-sm dark:border-zinc-700 dark:bg-zinc-800";

const ESTADO_CAMPANA_LABEL: Record<DetalleCampana["campana"]["estado"], string> = {
  BORRADOR: "Borrador",
  ABIERTA: "Abierta",
  CERRADA: "Cerrada",
};

const ESTADO_ESPACIO_LABEL: Record<string, string> = {
  PENDIENTE: "Pendiente",
  CARGADA: "Cargada",
  SIN_ABRIR: "Campaña sin abrir",
  NO_INCLUIDO: "No incluido",
};

type Filtro = "TODOS" | "PENDIENTE" | "CARGADA" | "SIN_ABRIR" | "NO_INCLUIDO";

export default function DetalleCampanaPage() {
  const params = useParams<{ id: string }>();
  const campanaId = Number(params.id);
  const { data: session } = useSession();
  const rol = (session?.user as any)?.rol as string | undefined;
  const tenantId = useTenantId();

  const [detalle, setDetalle] = useState<DetalleCampana | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filtro, setFiltro] = useState<Filtro>("TODOS");

  const [editando, setEditando] = useState(false);
  const [abriendo, setAbriendo] = useState(false);
  const [cerrando, setCerrando] = useState(false);
  const [procesando, setProcesando] = useState(false);
  const [espacioAbierto, setEspacioAbierto] = useState<RespuestaConsolidada | null>(null);

  const cargar = useCallback(async () => {
    setCargando(true);
    setError(null);
    try {
      const res = await apiFetch(`/api/requerimientos/campanas/${campanaId}`, { cache: "no-store" });
      if (res.status === 403) {
        setError("No tienes permiso para ver los requerimientos semestrales.");
        return;
      }
      if (res.status === 404) {
        setError("Esa campaña de requerimientos no existe.");
        return;
      }
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        setError(data?.error ?? "No se pudo cargar la campaña.");
        return;
      }
      setDetalle(await res.json());
    } catch (problema) {
      console.error("Error al cargar la campaña de requerimientos:", problema);
      setError("Ocurrió un error al cargar la campaña.");
    } finally {
      setCargando(false);
    }
  }, [campanaId]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  useEffect(() => {
    if (!tenantId || getRealtimeProviderName() !== "socket") return;
    const cliente = getRealtimeClient();
    const baja = cliente.subscribe(queryKeys.requirementCampaign(tenantId, campanaId), () => void cargar());
    return () => baja();
  }, [cargar, campanaId, tenantId]);

  const respuestasFiltradas = useMemo(() => {
    const respuestas = detalle?.respuestas ?? [];
    return filtro === "TODOS" ? respuestas : respuestas.filter((r) => r.estado === filtro);
  }, [detalle, filtro]);

  const {
    currentPage,
    setCurrentPage,
    totalPages,
    paginatedItems: respuestasPaginadas,
    itemsPerPage,
    totalItems,
  } = usePagination(respuestasFiltradas, 15);

  async function abrir() {
    if (!detalle) return;
    setProcesando(true);
    try {
      const res = await apiFetch(`/api/requerimientos/campanas/${campanaId}/abrir`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ version: detalle.campana.version }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        toast.error(data?.error ?? "No se pudo abrir la campaña");
        return;
      }
      toast.success("Campaña abierta");
      setAbriendo(false);
      await cargar();
    } catch (problema) {
      console.error("Error al abrir la campaña:", problema);
      toast.error("Ocurrió un error al abrir la campaña");
    } finally {
      setProcesando(false);
    }
  }

  async function cerrar() {
    if (!detalle) return;
    setProcesando(true);
    try {
      const res = await apiFetch(`/api/requerimientos/campanas/${campanaId}/cerrar`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ version: detalle.campana.version }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        toast.error(data?.error ?? "No se pudo cerrar la campaña");
        return;
      }
      toast.success("Campaña cerrada");
      setCerrando(false);
      await cargar();
    } catch (problema) {
      console.error("Error al cerrar la campaña:", problema);
      toast.error("Ocurrió un error al cerrar la campaña");
    } finally {
      setProcesando(false);
    }
  }

  if (error) {
    return (
      <div className="mx-auto max-w-5xl">
        <Link href="/requerimientos" className="mb-4 inline-flex items-center gap-1.5 text-sm text-gray-600 hover:text-[var(--brand-primary)] dark:text-gray-400">
          <ArrowLeft className="h-4 w-4" />
          Volver a campañas
        </Link>
        <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          {error}
        </div>
      </div>
    );
  }

  if (cargando || !detalle) {
    return (
      <div className="flex items-center justify-center gap-2 py-16 text-gray-500 dark:text-gray-400">
        <RefreshCcw className="h-5 w-5 animate-spin" />
        Cargando...
      </div>
    );
  }

  const { campana, resumen } = detalle;
  const acciones = accionesCampana(rol, campana.estado);
  const puedeEditarEspacios = puedeEditarRespuesta(rol, campana.estado);

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <Link href="/requerimientos" className="inline-flex items-center gap-1.5 text-sm text-gray-600 hover:text-[var(--brand-primary)] dark:text-gray-400">
        <ArrowLeft className="h-4 w-4" />
        Volver a campañas
      </Link>

      <div className={cardClass}>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-center gap-3">
            <div className="rounded-xl bg-[var(--brand-primary)]/10 p-2.5">
              <ClipboardList className="h-6 w-6 text-[var(--brand-primary)]" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-semibold text-gray-900 dark:text-white">{campana.periodo}</h1>
                <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${BADGE_CAMPANA[campana.estado]}`}>
                  {ESTADO_CAMPANA_LABEL[campana.estado]}
                </span>
              </div>
              <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                Apertura {formatearFechaOGuion(campana.fechaApertura)} · Límite {formatearFechaOGuion(campana.fechaLimite)}
                {campana.fechaCierre ? ` · Cerrada el ${formatearFechaOGuion(campana.fechaCierre)}` : ""}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap gap-1">
            <Link
              href={`/requerimientos/${campanaId}/consolidado`}
              className="btn-secondary inline-flex h-9 items-center gap-2 rounded-xl px-3 text-sm"
            >
              <BarChart3 className="h-4 w-4" />
              Consolidado
            </Link>
            {acciones.puedeEditar && (
              <button onClick={() => setEditando(true)} className="btn-secondary inline-flex h-9 items-center gap-2 rounded-xl px-3 text-sm">
                <Pencil className="h-4 w-4" />
                Editar
              </button>
            )}
            {acciones.puedeAbrir && (
              <button
                onClick={() => setAbriendo(true)}
                className="inline-flex h-9 items-center gap-2 rounded-xl px-3 text-sm font-medium text-sky-700 transition hover:bg-sky-50 dark:text-sky-300 dark:hover:bg-sky-500/10"
              >
                <PlayCircle className="h-4 w-4" />
                Abrir
              </button>
            )}
            {acciones.puedeCerrar && (
              <button
                onClick={() => setCerrando(true)}
                className="inline-flex h-9 items-center gap-2 rounded-xl px-3 text-sm font-medium text-red-600 transition hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-500/10"
              >
                <Lock className="h-4 w-4" />
                Cerrar
              </button>
            )}
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
          {([
            ["Espacios", resumen.espacios, "text-gray-900 dark:text-white"],
            ["Cargadas", resumen.cargadas, "text-emerald-700 dark:text-emerald-300"],
            ["Pendientes", resumen.pendientes, "text-amber-700 dark:text-amber-300"],
            ["Sin abrir", resumen.sinAbrir, "text-gray-500 dark:text-gray-400"],
            ["No incluidos", resumen.noIncluidos, "text-gray-500 dark:text-gray-400"],
          ] as const).map(([label, valor, color]) => (
            <div key={label} className="rounded-lg bg-gray-50 p-3 text-center dark:bg-zinc-900">
              <p className={`text-xl font-bold ${color}`}>{valor}</p>
              <p className="text-xs text-gray-500 dark:text-gray-400">{label}</p>
            </div>
          ))}
        </div>
      </div>

      <section className={cardClass}>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold text-gray-900 dark:text-white">
            Espacios <span className="text-sm font-normal text-gray-500">({totalItems})</span>
          </h2>
          <div className="flex flex-wrap gap-1">
            {([
              ["TODOS", "Todos"],
              ["PENDIENTE", "Pendientes"],
              ["CARGADA", "Cargadas"],
              ["SIN_ABRIR", "Sin abrir"],
              ["NO_INCLUIDO", "No incluidos"],
            ] as const).map(([valor, etiqueta]) => (
              <button
                key={valor}
                onClick={() => {
                  setFiltro(valor);
                  setCurrentPage(0);
                }}
                className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                  filtro === valor
                    ? "bg-[var(--brand-primary)] text-white"
                    : "bg-gray-100 text-gray-600 hover:bg-gray-200 dark:bg-zinc-700 dark:text-gray-300 dark:hover:bg-zinc-600"
                }`}
              >
                {etiqueta}
              </button>
            ))}
          </div>
        </div>

        {respuestasPaginadas.length === 0 ? (
          <p className="py-10 text-center text-sm text-gray-500 dark:text-gray-400">
            No hay espacios con ese filtro.
          </p>
        ) : (
          <>
            <ul className="space-y-2">
              {respuestasPaginadas.map((respuesta) => (
                <li
                  key={`${respuesta.espacio.tipo}:${respuesta.espacio.id}`}
                  className="flex flex-col gap-2 rounded-xl border border-gray-200 p-3 sm:flex-row sm:items-center sm:justify-between dark:border-zinc-700"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium text-gray-900 dark:text-white">
                        {etiquetaEspacio(respuesta.espacio)}
                      </span>
                      <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium ${badgeEspacio(respuesta.estado)}`}>
                        {ESTADO_ESPACIO_LABEL[respuesta.estado] ?? respuesta.estado}
                      </span>
                      {respuesta.lineas.length > 0 && (
                        <span className="text-xs text-gray-500 dark:text-gray-400">{respuesta.lineas.length} líneas</span>
                      )}
                    </div>
                    {respuesta.cargadaPorNombre && (
                      <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                        Cargada por {respuesta.cargadaPorNombre}
                        {respuesta.cargadaEn ? ` el ${formatearFechaHoraOGuion(respuesta.cargadaEn)}` : ""}
                      </p>
                    )}
                  </div>
                  <button
                    onClick={() => setEspacioAbierto(respuesta)}
                    className="btn-secondary inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-3 text-xs"
                  >
                    {puedeEditarEspacios ? (
                      <>
                        <Pencil className="h-3.5 w-3.5" />
                        {respuesta.estado === "CARGADA" ? "Editar" : "Cargar"}
                      </>
                    ) : (
                      <>
                        <Eye className="h-3.5 w-3.5" />
                        Ver
                      </>
                    )}
                  </button>
                </li>
              ))}
            </ul>
            {totalPages > 1 && (
              <Pagination
                currentPage={currentPage}
                totalPages={totalPages}
                onPageChange={setCurrentPage}
                totalItems={totalItems}
                itemsPerPage={itemsPerPage}
                className="mt-5 border-t border-gray-200 pt-5 dark:border-zinc-700"
              />
            )}
          </>
        )}
      </section>

      {editando && (
        <CampanaDialog
          campana={campana}
          onClose={() => setEditando(false)}
          onSaved={() => {
            setEditando(false);
            void cargar();
          }}
        />
      )}

      {abriendo && (
        <ConfirmDialog
          open
          title="Abrir campaña"
          description={
            <p>
              Se abrirá la campaña <strong>{campana.periodo}</strong> y se creará una respuesta pendiente para cada
              laboratorio y aula de la institución.
            </p>
          }
          confirmText="Abrir"
          loading={procesando}
          onClose={() => setAbriendo(false)}
          onConfirm={() => void abrir()}
        />
      )}

      {cerrando && (
        <ConfirmDialog
          open
          title="Cerrar campaña"
          variant="danger"
          description={
            <p>
              Se cerrará la campaña <strong>{campana.periodo}</strong>. <strong>Es definitivo:</strong> no hay forma
              de volver a abrirla.
            </p>
          }
          confirmText="Sí, cerrar definitivamente"
          loading={procesando}
          onClose={() => setCerrando(false)}
          onConfirm={() => void cerrar()}
        />
      )}

      {espacioAbierto && (
        <RespuestaEspacioDialog
          campanaId={campanaId}
          espacio={espacioAbierto.espacio}
          respuesta={espacioAbierto}
          soloLectura={!puedeEditarEspacios}
          onClose={() => setEspacioAbierto(null)}
          onSaved={() => {
            setEspacioAbierto(null);
            void cargar();
          }}
        />
      )}
    </div>
  );
}
