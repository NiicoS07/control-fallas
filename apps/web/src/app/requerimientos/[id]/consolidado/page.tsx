"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { AlertCircle, ArrowLeft, Download, FileDown, RefreshCcw } from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/api/client";
import { useTenantId } from "@/hooks/useRealtimeLabs";
import { getRealtimeClient, getRealtimeProviderName } from "@/lib/realtime";
import { queryKeys } from "@/lib/realtime/query-keys";
import { formatearFechaHoraOGuion, formatearFechaOGuion } from "@/lib/fechas";
import { etiquetaEspacio } from "@/lib/requerimientos/labels";
import { badgeEspacio } from "../../_lib/estilos";
import { nombreArchivoDeDisposicion } from "../../_lib/exportar-csv";
import type { Consolidado } from "../../_lib/types";

const cardClass =
  "rounded-xl border border-gray-200 bg-white p-5 shadow-sm dark:border-zinc-700 dark:bg-zinc-800";

const ESTADO_ESPACIO_LABEL: Record<string, string> = {
  PENDIENTE: "Pendiente",
  CARGADA: "Cargada",
  SIN_ABRIR: "Campaña sin abrir",
  NO_INCLUIDO: "No incluido",
};

const PRIORIDAD_LABEL: Record<string, string> = { BAJA: "Baja", MEDIA: "Media", ALTA: "Alta" };
const TIPO_LABEL: Record<string, string> = { SOFTWARE: "Software", HARDWARE: "Hardware", OTRO: "Otro" };

type Vista = "espacios" | "agrupado";

export default function ConsolidadoCampanaPage() {
  const params = useParams<{ id: string }>();
  const campanaId = Number(params.id);
  const tenantId = useTenantId();

  const [vista, setVista] = useState<Vista>("agrupado");
  const [consolidado, setConsolidado] = useState<Consolidado | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [descargando, setDescargando] = useState<Vista | null>(null);

  const cargar = useCallback(async () => {
    setCargando(true);
    setError(null);
    try {
      const res = await apiFetch(`/api/requerimientos/campanas/${campanaId}/consolidado`, { cache: "no-store" });
      if (res.status === 403) {
        setError("No tienes permiso para ver el consolidado de requerimientos.");
        return;
      }
      if (res.status === 404) {
        setError("Esa campaña de requerimientos no existe.");
        return;
      }
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        setError(data?.error ?? "No se pudo cargar el consolidado.");
        return;
      }
      setConsolidado(await res.json());
    } catch (problema) {
      console.error("Error al cargar el consolidado de requerimientos:", problema);
      setError("Ocurrió un error al cargar el consolidado.");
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
    const baja = cliente.subscribe(queryKeys.requirementConsolidated(tenantId, campanaId), () => void cargar());
    return () => baja();
  }, [cargar, campanaId, tenantId]);

  async function exportarCsv(vistaExport: Vista) {
    setDescargando(vistaExport);
    try {
      const res = await apiFetch(
        `/api/requerimientos/campanas/${campanaId}/consolidado?format=csv&vista=${vistaExport}`,
      );
      if (!res.ok) {
        toast.error("No se pudo generar el CSV");
        return;
      }
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = nombreArchivoDeDisposicion(
        res.headers.get("content-disposition"),
        `requerimientos-${vistaExport}-${consolidado?.campana.periodo ?? campanaId}.csv`,
      );
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
    } catch (problema) {
      console.error("Error al exportar el consolidado de requerimientos:", problema);
      toast.error("Ocurrió un error al exportar el CSV");
    } finally {
      setDescargando(null);
    }
  }

  if (error) {
    return (
      <div className="mx-auto max-w-6xl">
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

  if (cargando || !consolidado) {
    return (
      <div className="flex items-center justify-center gap-2 py-16 text-gray-500 dark:text-gray-400">
        <RefreshCcw className="h-5 w-5 animate-spin" />
        Cargando...
      </div>
    );
  }

  const { campana, resumen, porEspacio, agrupado } = consolidado;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <Link
        href={`/requerimientos/${campanaId}`}
        className="inline-flex items-center gap-1.5 text-sm text-gray-600 hover:text-[var(--brand-primary)] dark:text-gray-400"
      >
        <ArrowLeft className="h-4 w-4" />
        Volver a {campana.periodo}
      </Link>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900 dark:text-white">Consolidado · {campana.periodo}</h1>
          <p className="text-sm text-gray-600 dark:text-gray-400">
            {resumen.lineas} líneas en {resumen.cargadas} de {resumen.espacios} espacios.
          </p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => void exportarCsv(vista)}
            disabled={descargando !== null}
            className="btn-secondary inline-flex h-10 items-center justify-center gap-2 rounded-xl px-3 text-sm font-medium disabled:opacity-50"
          >
            <Download className={`h-4 w-4 ${descargando === vista ? "animate-pulse" : ""}`} />
            Exportar CSV
          </button>
          <button
            type="button"
            disabled
            title="El PDF llega en otro ticket: necesita un tipo nuevo en las plantillas de reportes."
            className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-gray-200 px-3 text-sm font-medium text-gray-400 opacity-60 dark:border-zinc-700 dark:text-gray-500"
          >
            <FileDown className="h-4 w-4" />
            PDF (próximamente)
          </button>
        </div>
      </div>

      <div className="inline-flex rounded-xl border border-gray-200 bg-gray-50 p-1 dark:border-zinc-700 dark:bg-zinc-900">
        <button
          onClick={() => setVista("agrupado")}
          className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${
            vista === "agrupado" ? "bg-white text-gray-900 shadow-sm dark:bg-zinc-700 dark:text-white" : "text-gray-500 dark:text-gray-400"
          }`}
        >
          Por software / hardware
        </button>
        <button
          onClick={() => setVista("espacios")}
          className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${
            vista === "espacios" ? "bg-white text-gray-900 shadow-sm dark:bg-zinc-700 dark:text-white" : "text-gray-500 dark:text-gray-400"
          }`}
        >
          Por espacio
        </button>
      </div>

      {vista === "agrupado" ? (
        <section className={cardClass}>
          {agrupado.length === 0 ? (
            <p className="py-10 text-center text-sm text-gray-500 dark:text-gray-400">
              Todavía no hay líneas cargadas en esta campaña.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-sm">
                <thead className="bg-gray-50 text-left text-xs text-gray-500 dark:bg-zinc-900 dark:text-gray-400">
                  <tr>
                    <th className="px-3 py-2">Tipo</th>
                    <th className="px-3 py-2">Requerimiento</th>
                    <th className="px-3 py-2">Versión</th>
                    <th className="px-3 py-2">Cantidad</th>
                    <th className="px-3 py-2">Espacios que lo piden</th>
                    <th className="px-3 py-2">Prioridad máxima</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200 dark:divide-zinc-700">
                  {agrupado.map((grupo, indice) => (
                    <tr key={`${grupo.tipo}-${grupo.descripcion}-${indice}`}>
                      <td className="px-3 py-2">{TIPO_LABEL[grupo.tipo] ?? grupo.tipo}</td>
                      <td className="px-3 py-2">
                        <span className="font-medium text-gray-900 dark:text-white">{grupo.descripcion}</span>
                        <p className="text-xs text-gray-500 dark:text-gray-400">
                          {grupo.detalle.map((d) => `${etiquetaEspacio(d.espacio)} x${d.cantidad}`).join(" · ")}
                        </p>
                      </td>
                      <td className="px-3 py-2">{grupo.versionPedida ?? "—"}</td>
                      <td className="px-3 py-2">{grupo.cantidadTotal}</td>
                      <td className="px-3 py-2">{grupo.espacios}</td>
                      <td className="px-3 py-2">{PRIORIDAD_LABEL[grupo.prioridadMaxima] ?? grupo.prioridadMaxima}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : (
        <section className={cardClass}>
          {porEspacio.length === 0 ? (
            <p className="py-10 text-center text-sm text-gray-500 dark:text-gray-400">No hay espacios.</p>
          ) : (
            <ul className="space-y-3">
              {porEspacio.map((respuesta) => (
                <li
                  key={`${respuesta.espacio.tipo}:${respuesta.espacio.id}`}
                  className="rounded-xl border border-gray-200 p-4 dark:border-zinc-700"
                >
                  <div className="mb-2 flex flex-wrap items-center gap-2">
                    <span className="font-medium text-gray-900 dark:text-white">{etiquetaEspacio(respuesta.espacio)}</span>
                    <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium ${badgeEspacio(respuesta.estado)}`}>
                      {ESTADO_ESPACIO_LABEL[respuesta.estado] ?? respuesta.estado}
                    </span>
                    {respuesta.cargadaPorNombre && (
                      <span className="text-xs text-gray-500 dark:text-gray-400">
                        {respuesta.cargadaPorNombre}
                        {respuesta.cargadaEn ? ` · ${formatearFechaHoraOGuion(respuesta.cargadaEn)}` : ""}
                      </span>
                    )}
                  </div>
                  {respuesta.lineas.length === 0 ? (
                    <p className="text-sm text-gray-500 dark:text-gray-400">Sin líneas cargadas.</p>
                  ) : (
                    <ul className="space-y-1 text-sm text-gray-700 dark:text-gray-300">
                      {respuesta.lineas.map((linea) => (
                        <li key={linea.id} className="flex flex-wrap items-center gap-2">
                          <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs dark:bg-zinc-700">
                            {TIPO_LABEL[linea.tipo] ?? linea.tipo}
                          </span>
                          <span>{linea.descripcion}</span>
                          {linea.versionPedida && <span className="text-xs text-gray-500">({linea.versionPedida})</span>}
                          <span className="text-xs text-gray-500">x{linea.cantidad}</span>
                          <span className="text-xs text-gray-500">{PRIORIDAD_LABEL[linea.prioridad]}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <p className="text-xs text-gray-400 dark:text-gray-500">
        Campaña {campana.periodo} · Apertura {formatearFechaOGuion(campana.fechaApertura)} · Límite{" "}
        {formatearFechaOGuion(campana.fechaLimite)}
      </p>
    </div>
  );
}
