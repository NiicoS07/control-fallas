"use client";

import { useState } from "react";
import { AlertTriangle, Loader2, Plus, Save, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/api/client";
import { etiquetaEspacio } from "@/lib/requerimientos/labels";
import {
  agregarLinea,
  actualizarLinea,
  lineasDesdeServidor,
  lineasParaGuardar,
  quitarLinea,
  type LineaFormulario,
} from "../../_lib/lineas-form";
import { LIMITES, validarLineas, validarObservaciones } from "../../_lib/validacion";
import type { EspacioRef, RespuestaConsolidada } from "../../_lib/types";

const inputClass =
  "w-full rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-sm text-gray-900 outline-none transition focus:border-[var(--brand-primary)] focus:ring-2 focus:ring-[var(--brand-primary)]/30 dark:border-zinc-600 dark:bg-zinc-800 dark:text-white";

type RespuestaEspacioDialogProps = {
  campanaId: number;
  espacio: EspacioRef;
  respuesta: RespuestaConsolidada;
  soloLectura: boolean;
  onClose: () => void;
  onSaved: () => void;
};

export function RespuestaEspacioDialog({
  campanaId,
  espacio,
  respuesta,
  soloLectura,
  onClose,
  onSaved,
}: RespuestaEspacioDialogProps) {
  const [lineas, setLineas] = useState<LineaFormulario[]>(() => lineasDesdeServidor(respuesta.lineas));
  const [observaciones, setObservaciones] = useState(respuesta.observaciones ?? "");
  const [version, setVersion] = useState<number | null>(respuesta.version);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // `conflicto` guarda la versión vigente que devolvió el 409, sin tocar lo
  // que la persona ya escribió: decide ella si reintenta con esa versión.
  const [conflicto, setConflicto] = useState<number | null>(null);

  async function guardar() {
    const errorLineas = validarLineas(lineas);
    if (errorLineas) return setError(errorLineas);
    const errorObservaciones = validarObservaciones(observaciones);
    if (errorObservaciones) return setError(errorObservaciones);

    setGuardando(true);
    setError(null);
    setConflicto(null);
    try {
      const res = await apiFetch(`/api/requerimientos/campanas/${campanaId}/respuestas`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(espacio.tipo === "LABORATORIO" ? { laboratorioId: espacio.id } : { aulaId: espacio.id }),
          estado: "CARGADA",
          observaciones: observaciones.trim() || null,
          lineas: lineasParaGuardar(lineas),
          version,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        if (data?.code === "REQUIREMENT_RESPONSE_VERSION_CONFLICT") {
          setConflicto(data?.details?.currentVersion ?? null);
          return;
        }
        setError(data?.error ?? "No se pudo guardar la respuesta");
        return;
      }
      toast.success(`${etiquetaEspacio(espacio)}: respuesta guardada`);
      onSaved();
    } catch (problema) {
      console.error("Error al guardar la respuesta de requerimientos:", problema);
      setError("Ocurrió un error al guardar");
    } finally {
      setGuardando(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" role="dialog" aria-modal="true">
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col rounded-xl bg-white shadow-lg dark:bg-zinc-800">
        <div className="flex items-center justify-between border-b border-gray-200 px-5 py-4 dark:border-zinc-700">
          <h3 className="text-lg font-semibold text-gray-900 dark:text-white">
            {etiquetaEspacio(espacio)}
            {soloLectura && <span className="ml-2 text-sm font-normal text-gray-500 dark:text-gray-400">(solo lectura)</span>}
          </h3>
          <button onClick={onClose} className="rounded-lg p-1.5 text-gray-500 hover:bg-gray-100 dark:hover:bg-zinc-700">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {conflicto !== null && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <div className="flex-1">
                <p>Alguien más guardó cambios en este espacio mientras lo editabas. Lo que escribiste no se perdió.</p>
                <button
                  onClick={() => setVersion(conflicto)}
                  className="mt-2 inline-flex items-center rounded-lg bg-amber-100 px-2.5 py-1 text-xs font-medium text-amber-900 hover:bg-amber-200 dark:bg-amber-500/20 dark:text-amber-100 dark:hover:bg-amber-500/30"
                >
                  Usar la versión más reciente y reintentar guardar
                </button>
              </div>
            </div>
          )}

          <div className="overflow-x-auto rounded-xl border border-gray-200 dark:border-zinc-700">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="bg-gray-50 text-left text-xs text-gray-500 dark:bg-zinc-900 dark:text-gray-400">
                <tr>
                  <th className="px-3 py-2">Tipo</th>
                  <th className="px-3 py-2">Descripción</th>
                  <th className="px-3 py-2">Versión</th>
                  <th className="px-3 py-2">Cantidad</th>
                  <th className="px-3 py-2">Prioridad</th>
                  {!soloLectura && <th className="px-3 py-2" />}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200 dark:divide-zinc-700">
                {lineas.length === 0 && (
                  <tr>
                    <td colSpan={soloLectura ? 5 : 6} className="px-3 py-6 text-center text-gray-500 dark:text-gray-400">
                      {soloLectura ? "No se cargó nada para este espacio." : "Agrega una línea para empezar."}
                    </td>
                  </tr>
                )}
                {lineas.map((linea) =>
                  soloLectura ? (
                    <tr key={linea.id}>
                      <td className="px-3 py-2">{linea.tipo}</td>
                      <td className="px-3 py-2">{linea.descripcion}</td>
                      <td className="px-3 py-2">{linea.versionPedida || "—"}</td>
                      <td className="px-3 py-2">{linea.cantidad}</td>
                      <td className="px-3 py-2">{linea.prioridad}</td>
                    </tr>
                  ) : (
                    <tr key={linea.id}>
                      <td className="px-2 py-1.5">
                        <select
                          className={inputClass}
                          value={linea.tipo}
                          onChange={(event) => setLineas((actual) => actualizarLinea(actual, linea.id, { tipo: event.target.value as LineaFormulario["tipo"] }))}
                        >
                          <option value="SOFTWARE">Software</option>
                          <option value="HARDWARE">Hardware</option>
                          <option value="OTRO">Otro</option>
                        </select>
                      </td>
                      <td className="px-2 py-1.5">
                        <input
                          className={inputClass}
                          value={linea.descripcion}
                          maxLength={LIMITES.descripcion}
                          placeholder="Ej: Office, 20 licencias"
                          onChange={(event) => setLineas((actual) => actualizarLinea(actual, linea.id, { descripcion: event.target.value }))}
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <input
                          className={inputClass}
                          value={linea.versionPedida}
                          maxLength={LIMITES.versionPedida}
                          placeholder="Opcional"
                          onChange={(event) => setLineas((actual) => actualizarLinea(actual, linea.id, { versionPedida: event.target.value }))}
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <input
                          type="number"
                          min={1}
                          max={LIMITES.cantidadMax}
                          className={inputClass}
                          value={linea.cantidad}
                          onChange={(event) =>
                            setLineas((actual) =>
                              actualizarLinea(actual, linea.id, { cantidad: Number(event.target.value) || 1 }),
                            )
                          }
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <select
                          className={inputClass}
                          value={linea.prioridad}
                          onChange={(event) => setLineas((actual) => actualizarLinea(actual, linea.id, { prioridad: event.target.value as LineaFormulario["prioridad"] }))}
                        >
                          <option value="BAJA">Baja</option>
                          <option value="MEDIA">Media</option>
                          <option value="ALTA">Alta</option>
                        </select>
                      </td>
                      <td className="px-2 py-1.5 text-right">
                        <button
                          onClick={() => setLineas((actual) => quitarLinea(actual, linea.id))}
                          className="rounded-lg p-1.5 text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-500/10"
                          aria-label="Quitar línea"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </td>
                    </tr>
                  ),
                )}
              </tbody>
            </table>
          </div>

          {!soloLectura && (
            <div className="flex items-center justify-between">
              <button
                onClick={() => setLineas((actual) => agregarLinea(actual))}
                disabled={lineas.length >= LIMITES.lineasMax}
                className="btn-secondary inline-flex h-9 items-center gap-2 rounded-xl px-3 text-sm disabled:opacity-50"
              >
                <Plus className="h-4 w-4" />
                Agregar línea
              </button>
              <span className="text-xs text-gray-500 dark:text-gray-400">
                {lineas.length}/{LIMITES.lineasMax} líneas
              </span>
            </div>
          )}

          <div>
            <label className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300" htmlFor="observaciones">
              Observaciones
            </label>
            <textarea
              id="observaciones"
              className={`${inputClass} resize-none`}
              rows={2}
              maxLength={LIMITES.observaciones}
              value={observaciones}
              disabled={soloLectura}
              placeholder="Opcional"
              onChange={(event) => setObservaciones(event.target.value)}
            />
          </div>

          {error && (
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
              {error}
            </p>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-gray-200 px-5 py-4 dark:border-zinc-700">
          <button onClick={onClose} className="btn-secondary h-9 rounded-xl px-3 text-sm">
            {soloLectura ? "Cerrar" : "Cancelar"}
          </button>
          {!soloLectura && (
            <button
              onClick={() => void guardar()}
              disabled={guardando}
              className="inline-flex h-9 items-center gap-2 rounded-xl bg-[var(--theme-button-primary-bg)] px-3 text-sm text-[var(--theme-button-primary-text)] transition hover:bg-[var(--theme-button-primary-hover-bg)] disabled:opacity-50"
            >
              {guardando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              Guardar
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
