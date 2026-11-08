"use client";

import { useReducer, useState } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { AlertTriangle, Loader2, Plus, Save, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/api/client";
import { etiquetaEspacio } from "@/lib/requerimientos/labels";
import {
  aplicarEleccionConflicto,
  reducirEstadoDialogo,
  resumenConflicto,
  type RespuestaServidor,
} from "../../_lib/conflicto-respuesta";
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
  "w-full rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-sm text-gray-900 outline-none transition focus:border-[var(--brand-primary)] focus:ring-2 focus:ring-[var(--brand-primary)]/30 dark:border-zinc-600 dark:bg-zinc-800 dark:text-white disabled:opacity-60";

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
  // La máquina de estados de `_lib/conflicto-respuesta.ts`: en `conflicto` la
  // edición queda bloqueada hasta que se elige explícitamente cómo seguir
  // (nunca se reintenta solo, porque el PUT reemplaza la lista completa de
  // líneas y pisaría sin aviso lo que la otra persona acaba de cargar).
  const [estado, dispatch] = useReducer(reducirEstadoDialogo, { fase: "edicion" as const });

  // Mientras se guarda, el PUT ya salió con la captura de `lineas`/`observaciones`
  // de ese momento: seguir editando o cerrar dejaría una edición posterior
  // descartada en silencio en cuanto `onSaved()` cierre el diálogo.
  const lecturaRestringida = soloLectura || espacio.tipo === "AULA";
  const bloqueado = estado.fase === "conflicto" || lecturaRestringida || guardando;

  /**
   * `lineasFuente`/`versionFuente` dejan elegir explícitamente con qué
   * guardar: el botón "Guardar" usa el estado actual del formulario, pero
   * "Reemplazar" (tras un conflicto) tiene que mandar la versión que acaba de
   * resolver `elegirConflicto` sin esperar a que el cierre vea el próximo
   * render — `setVersion` todavía no se habría aplicado si se leyera del
   * estado acá.
   */
  async function guardar(lineasFuente: LineaFormulario[] = lineas, versionFuente: number | null = version) {
    const lineasAGuardar = lineasParaGuardar(lineasFuente);
    // Se valida la lista YA FILTRADA: una fila que alguien agregó y no llegó
    // a llenar se descarta antes del PUT (ver `lineasParaGuardar`) y no debe
    // bloquear el guardado del resto.
    const errorLineas = validarLineas(lineasAGuardar);
    if (errorLineas) return setError(errorLineas);
    const errorObservaciones = validarObservaciones(observaciones);
    if (errorObservaciones) return setError(errorObservaciones);

    setGuardando(true);
    setError(null);
    try {
      const res = await apiFetch(`/api/requerimientos/campanas/${campanaId}/respuestas`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(espacio.tipo === "LABORATORIO" ? { laboratorioId: espacio.id } : { aulaId: espacio.id }),
          estado: "CARGADA",
          observaciones: observaciones.trim() || null,
          lineas: lineasAGuardar,
          version: versionFuente,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        if (data?.code === "REQUIREMENT_RESPONSE_VERSION_CONFLICT") {
          await cargarConflicto();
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

  /**
   * Trae lo que el servidor tiene AHORA para este espacio, para que la
   * elección del conflicto se haga mirando datos reales y no solo el número
   * de versión del error. Si esta lectura falla, no se inventa un estado de
   * conflicto a medias: se informa el error y la persona decide si recarga.
   */
  async function cargarConflicto() {
    try {
      const res = await apiFetch(`/api/requerimientos/campanas/${campanaId}/respuestas`, { cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      const respuestas: RespuestaConsolidada[] = await res.json();
      const actual = respuestas.find(
        (r) => r.espacio.tipo === espacio.tipo && r.espacio.id === espacio.id,
      );
      const servidor: RespuestaServidor = {
        version: actual?.version ?? null,
        lineas: actual?.lineas ?? [],
        observaciones: actual?.observaciones ?? null,
      };
      dispatch({ tipo: "RECIBIR_CONFLICTO", servidor });
    } catch (problema) {
      console.error("Error al leer el conflicto de version de requerimientos:", problema);
      setError(
        "La respuesta cambió desde que abriste este formulario y no se pudo leer la versión actual. Cierra y vuelve a abrirlo.",
      );
    }
  }

  function elegirConflicto(eleccion: "reemplazar" | "descartar") {
    if (estado.fase !== "conflicto") return;
    const resultado = aplicarEleccionConflicto(eleccion, { lineas, observaciones }, estado.servidor);
    setLineas(resultado.lineas);
    setObservaciones(resultado.observaciones);
    setVersion(resultado.version);
    dispatch({ tipo: "RESOLVER_CONFLICTO" });
    if (eleccion === "reemplazar") {
      // La elección de reemplazar YA es la confirmación: no hace falta un
      // segundo clic para disparar el guardado. Se le pasa el resultado
      // directo (no el estado de React, que todavía no habría aplicado los
      // `set` de arriba en este mismo turno) para no reenviar la version
      // vieja que fue justamente la que chocó.
      void guardar(resultado.lineas, resultado.version);
    }
  }

  return (
    <DialogPrimitive.Root open onOpenChange={(open) => { if (!open && !guardando) onClose(); }}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/40 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          className="fixed left-1/2 top-1/2 z-50 flex max-h-[90vh] w-full max-w-3xl -translate-x-1/2 -translate-y-1/2 flex-col rounded-xl bg-white shadow-lg data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 dark:bg-zinc-800"
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            document.getElementById("respuesta-espacio-titulo")?.focus();
          }}
          onEscapeKeyDown={(event) => { if (guardando) event.preventDefault(); }}
          onPointerDownOutside={(event) => { if (guardando) event.preventDefault(); }}
        >
          <div className="flex items-center justify-between border-b border-gray-200 px-5 py-4 dark:border-zinc-700">
            <DialogPrimitive.Title
              id="respuesta-espacio-titulo"
              tabIndex={-1}
              className="text-lg font-semibold text-gray-900 outline-none dark:text-white"
            >
              {etiquetaEspacio(espacio)}
              {lecturaRestringida && <span className="ml-2 text-sm font-normal text-gray-500 dark:text-gray-400">(solo lectura)</span>}
            </DialogPrimitive.Title>
            <DialogPrimitive.Close
              aria-label="Cerrar"
              disabled={guardando}
              className="rounded-lg p-1.5 text-gray-500 transition hover:bg-gray-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)] disabled:opacity-50 dark:hover:bg-zinc-700"
            >
              <X className="h-4 w-4" />
            </DialogPrimitive.Close>
          </div>

          <DialogPrimitive.Description asChild>
            <p className="px-5 pt-3 text-xs text-gray-500 dark:text-gray-400">
              {lecturaRestringida
                ? "Líneas de software, hardware u otro que se cargaron para este espacio."
                : "Carga las líneas de software, hardware u otro que necesita este espacio para el semestre."}
            </p>
          </DialogPrimitive.Description>

          <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
            {estado.fase === "conflicto" && (() => {
              const resumen = resumenConflicto({ lineas, observaciones }, estado.servidor);
              return (
                <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <div className="flex-1 space-y-2">
                    <p>
                      Alguien más guardó cambios en este espacio mientras lo editabas: ahora hay{" "}
                      <strong>{resumen.lineasServidor}</strong>{" "}
                      {resumen.lineasServidor === 1 ? "línea guardada" : "líneas guardadas"} en el servidor
                      {resumen.observacionesCambiaron ? " y las observaciones también cambiaron" : ""}. Lo que tú
                      escribiste ({resumen.lineasLocal} {resumen.lineasLocal === 1 ? "línea" : "líneas"}) sigue aquí,
                      sin perderse. ¿Cómo sigues?
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        onClick={() => elegirConflicto("reemplazar")}
                        className="inline-flex items-center rounded-lg bg-amber-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-amber-700"
                      >
                        Reemplazar con mis {resumen.lineasLocal} {resumen.lineasLocal === 1 ? "línea" : "líneas"} (se
                        pierde lo del servidor)
                      </button>
                      <button
                        onClick={() => elegirConflicto("descartar")}
                        className="inline-flex items-center rounded-lg bg-amber-100 px-2.5 py-1 text-xs font-medium text-amber-900 hover:bg-amber-200 dark:bg-amber-500/20 dark:text-amber-100 dark:hover:bg-amber-500/30"
                      >
                        Descartar mis cambios y ver lo guardado
                      </button>
                    </div>
                  </div>
                </div>
              );
            })()}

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
                            disabled={bloqueado}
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
                            disabled={bloqueado}
                            onChange={(event) => setLineas((actual) => actualizarLinea(actual, linea.id, { descripcion: event.target.value }))}
                          />
                        </td>
                        <td className="px-2 py-1.5">
                          <input
                            className={inputClass}
                            value={linea.versionPedida}
                            maxLength={LIMITES.versionPedida}
                            placeholder="Opcional"
                            disabled={bloqueado}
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
                            disabled={bloqueado}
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
                            disabled={bloqueado}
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
                            disabled={bloqueado}
                            className="rounded-lg p-1.5 text-red-600 hover:bg-red-50 disabled:opacity-60 dark:text-red-400 dark:hover:bg-red-500/10"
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
                  disabled={bloqueado || lineas.length >= LIMITES.lineasMax}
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
                disabled={bloqueado}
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
            <DialogPrimitive.Close disabled={guardando} className="btn-secondary h-9 rounded-xl px-3 text-sm disabled:opacity-50">
              {lecturaRestringida ? "Cerrar" : "Cancelar"}
            </DialogPrimitive.Close>
            {!lecturaRestringida && (
              <button
                onClick={() => void guardar()}
                disabled={guardando || estado.fase === "conflicto"}
                className="inline-flex h-9 items-center gap-2 rounded-xl bg-[var(--theme-button-primary-bg)] px-3 text-sm text-[var(--theme-button-primary-text)] transition hover:bg-[var(--theme-button-primary-hover-bg)] disabled:opacity-50"
              >
                {guardando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                Guardar
              </button>
            )}
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
