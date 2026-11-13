"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, Check, Loader2, RefreshCcw, Wrench } from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/api/client";
import { CLASES, CLASES_ORDEN, type Clase } from "@/lib/mantenciones";
import MiniPlano from "@/components/laboratorios/MiniPlano";
import SwitchSegmentado from "@/components/ui/SwitchSegmentado";
import { alternarSeleccion, debeSerAlcanceCompleto, derivarUbicacionEquipo, etiquetaCortaEquipo, parsearLayoutMiniPlano } from "@/lib/miniplano";

type Categoria = { id: number; nombre: string; descripcion?: string | null };
type Laboratorio = { id: number; nombre: string; numero?: string | null; layoutJson?: unknown };
type Equipo = {
  id: number;
  codigoQR?: string | null;
  descripcion?: string | null;
  tipo?: { nombre: string } | null;
  marca?: { nombre: string } | null;
  modelo?: { nombre: string } | null;
};

const inputClass =
  "w-full rounded-xl border border-gray-300 bg-white px-3 py-2.5 text-gray-900 outline-none transition focus:border-[var(--brand-primary)] focus:ring-2 focus:ring-[var(--brand-primary)]/30 dark:border-zinc-600 dark:bg-zinc-800 dark:text-white";
const labelClass = "mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300";

function nombreEquipo(equipo: Equipo): string {
  const partes = [equipo.tipo?.nombre, equipo.marca?.nombre, equipo.modelo?.nombre].filter(Boolean);
  const base = partes.length ? partes.join(" ") : `Equipo ${equipo.id}`;
  return equipo.codigoQR ? `${base} · ${equipo.codigoQR}` : base;
}

export default function NuevaMantencionPage() {
  const searchParams = useSearchParams();
  const laboratorioInicial = searchParams.get("laboratorioId") ?? "";

  const [categorias, setCategorias] = useState<Categoria[]>([]);
  const [laboratorios, setLaboratorios] = useState<Laboratorio[]>([]);
  const [equipos, setEquipos] = useState<Equipo[]>([]);
  const [layoutJson, setLayoutJson] = useState<unknown>(null);
  const [errorPlano, setErrorPlano] = useState(false);
  const [cargando, setCargando] = useState(true);
  const [cargandoEquipos, setCargandoEquipos] = useState(false);
  const [guardando, setGuardando] = useState(false);

  const [laboratorioId, setLaboratorioId] = useState(laboratorioInicial);
  const [equipoIds, setEquipoIds] = useState<number[]>([]);
  const [alcance, setAlcance] = useState<"sala" | "equipos">("sala");
  const [categoriaId, setCategoriaId] = useState("");
  const [clase, setClase] = useState<Clase>("MANTENCION");
  const [descripcion, setDescripcion] = useState("");
  const [otraEnMismoLaboratorio, setOtraEnMismoLaboratorio] = useState(true);
  const [ultimaGuardada, setUltimaGuardada] = useState<string | null>(null);

  const descripcionRef = useRef<HTMLTextAreaElement>(null);

  const cargarCatalogos = useCallback(async () => {
    setCargando(true);
    try {
      const [resCategorias, resLaboratorios] = await Promise.all([
        apiFetch("/api/mantenciones/categorias", { cache: "no-store" }),
        apiFetch("/api/laboratorios", { cache: "no-store" }),
      ]);
      if (resCategorias.status === 403 || resLaboratorios.status === 403) {
        toast.error("No tienes permiso para registrar mantenciones");
        return;
      }
      const listaCategorias: Categoria[] = resCategorias.ok ? await resCategorias.json() : [];
      const listaLaboratorios: Laboratorio[] = resLaboratorios.ok ? await resLaboratorios.json() : [];
      setCategorias(listaCategorias);
      setLaboratorios(listaLaboratorios);
      // Preseleccionar deja la carga en tres toques: laboratorio, descripción, guardar.
      setCategoriaId((actual) => actual || (listaCategorias[0] ? String(listaCategorias[0].id) : ""));
    } catch (error) {
      console.error("Error al cargar los catálogos de mantención:", error);
      toast.error("No se pudieron cargar los catálogos");
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    void cargarCatalogos();
  }, [cargarCatalogos]);

  // Los equipos se piden recién al elegir el laboratorio: la mantención puede
  // ser de toda la sala, así que el equipo es lo último y es opcional.
  useEffect(() => {
    if (!laboratorioId) {
      setEquipos([]);
      setLayoutJson(null);
      setErrorPlano(false);
      setEquipoIds([]);
      return;
    }
    let vigente = true;
    setEquipos([]);
    setLayoutJson(null);
    setErrorPlano(false);
    setEquipoIds([]);
    setCargandoEquipos(true);
    apiFetch(`/api/laboratorios/${laboratorioId}`, { cache: "no-store" })
      .then(async (res) => (res.ok ? await res.json() : null))
      .then((data) => {
        if (!vigente) return;
        setEquipos(Array.isArray(data?.equipos) ? data.equipos : []);
        setLayoutJson(data?.layoutJson ?? null);
      })
      .catch((error) => {
        console.error("Error al cargar los equipos del laboratorio:", error);
        if (vigente) setErrorPlano(true);
      })
      .finally(() => {
        if (vigente) setCargandoEquipos(false);
      });
    return () => {
      vigente = false;
    };
  }, [laboratorioId]);

  const laboratorioElegido = useMemo(
    () => laboratorios.find((lab) => String(lab.id) === laboratorioId) ?? null,
    [laboratorios, laboratorioId],
  );
  const planoTieneRanuras = parsearLayoutMiniPlano(layoutJson).some((fila) => fila.length > 0);
  const idsEnPlano = new Set(parsearLayoutMiniPlano(layoutJson).flatMap((fila) => fila.flatMap((slot) => slot.equipoId ? [slot.equipoId] : [])));
  const equiposFueraDelPlano = equipos.filter((equipo) => !idsEnPlano.has(equipo.id));
  const equiposElegidos = equipos.filter((equipo) => equipoIds.includes(equipo.id));
  const actualizarSeleccion = (seleccion: number[]) => {
    setEquipoIds(seleccion);
    if (debeSerAlcanceCompleto(seleccion, equipos.map((equipo) => equipo.id))) setAlcance("sala");
  };

  const puedeGuardar = Boolean(laboratorioId && categoriaId && descripcion.trim() && !guardando && (alcance === "sala" || equipoIds.length > 0));

  async function guardar(event: React.FormEvent) {
    event.preventDefault();
    if (!puedeGuardar) return;
    setGuardando(true);
    try {
      const res = await apiFetch("/api/mantenciones", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          laboratorioId: Number(laboratorioId),
          ...(alcance === "equipos" ? { equipoIds } : {}),
          categoriaId: Number(categoriaId),
          clase,
          descripcion: descripcion.trim(),
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        toast.error(data?.error ?? "No se pudo registrar la mantención");
        return;
      }

      const creados = Number(data?.cantidad ?? (alcance === "equipos" ? equipoIds.length : 1));
      toast.success(`Mantención registrada${creados > 1 ? ` para ${creados} equipos` : ""}`);
      setUltimaGuardada(
        `${CLASES[clase].label} en ${laboratorioElegido?.nombre ?? "el laboratorio"}${
          alcance === "equipos" ? ` (${creados} equipos)` : " (toda la sala)"
        }`,
      );
      // Lo único que se conserva es el contexto de la sala: la descripción y el
      // equipo son de ese trabajo y no del siguiente.
      setDescripcion("");
      setEquipoIds([]);
      setAlcance("sala");
      if (!otraEnMismoLaboratorio) {
        setLaboratorioId("");
      } else {
        descripcionRef.current?.focus();
      }
    } catch (error) {
      console.error("Error al registrar la mantención:", error);
      toast.error("Ocurrió un error al registrar. Intenta nuevamente.");
    } finally {
      setGuardando(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl">
      <Link
        href="/mantenciones"
        className="mb-4 inline-flex items-center gap-1.5 text-sm text-gray-600 transition hover:text-[var(--brand-primary)] dark:text-gray-400"
      >
        <ArrowLeft className="h-4 w-4" />
        Volver al panel de mantenciones
      </Link>

      <div className="mb-6 flex items-center gap-3">
        <div className="rounded-xl bg-[var(--brand-primary)]/10 p-2.5">
          <Wrench className="h-6 w-6 text-[var(--brand-primary)]" />
        </div>
        <div>
          <h1 className="text-2xl font-semibold text-gray-900 dark:text-white">Registrar trabajo realizado</h1>
          <p className="text-sm text-gray-600 dark:text-gray-400">
            Para el trabajo que hiciste sin que haya un ticket de por medio.
          </p>
        </div>
      </div>

      {cargando ? (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-gray-200 bg-white py-12 text-gray-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-gray-400">
          <RefreshCcw className="h-5 w-5 animate-spin" />
          Cargando catálogos...
        </div>
      ) : categorias.length === 0 || laboratorios.length === 0 ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200">
          {categorias.length === 0
            ? "No hay categorías de mantención activas. Pídele a un administrador que cargue el catálogo."
            : "No hay laboratorios registrados todavía."}
        </div>
      ) : (
        <form
          onSubmit={guardar}
          className="space-y-5 rounded-xl border border-gray-200 bg-white p-5 shadow-sm dark:border-zinc-700 dark:bg-zinc-800"
        >
          <div>
            <label className={labelClass} htmlFor="laboratorio">
              Laboratorio <span className="text-red-600 dark:text-red-400">*</span>
            </label>
            <select
              id="laboratorio"
              className={inputClass}
              value={laboratorioId}
              onChange={(event) => {
                setLaboratorioId(event.target.value);
                setEquipoIds([]);
                setAlcance("sala");
              }}
              autoFocus
              required
            >
              <option value="">Elige un laboratorio</option>
              {laboratorios.map((lab) => (
                <option key={lab.id} value={lab.id}>
                  {lab.nombre}
                  {lab.numero ? ` (${lab.numero})` : ""}
                </option>
              ))}
            </select>
          </div>

          <div>
            <span className={labelClass}>Alcance del trabajo</span>
            <SwitchSegmentado etiqueta="Alcance del trabajo" valor={alcance} onChange={(value) => {
              if (value === "equipos" && alcance === "sala") setEquipoIds([]);
              setAlcance(value);
            }} opciones={[{ valor: "sala", etiqueta: "Toda la sala" }, { valor: "equipos", etiqueta: "Equipos específicos" }]} disabled={!laboratorioId || cargandoEquipos} />
            {laboratorioId && planoTieneRanuras && !errorPlano ? (
              <div className="mt-3 space-y-2">
                <MiniPlano
                  laboratorio={{ id: Number(laboratorioId), nombre: laboratorioElegido?.nombre, layoutJson, equipos }}
                  modo={alcance === "sala" ? "ver" : "varios"}
                  incluirTodos={alcance === "sala"}
                  tonoResaltado="primario"
                  seleccion={equipoIds}
                  onSeleccionar={actualizarSeleccion}
                  tamano="medio"
                  etiquetaAccesible={`Seleccionar equipos para la mantención en ${laboratorioElegido?.nombre ?? "el laboratorio"}`}
                />
                {alcance === "equipos" && equiposFueraDelPlano.length > 0 && (
                  <details className="rounded-lg border p-2 text-sm dark:border-zinc-700">
                    <summary className="cursor-pointer">Elegir entre {equiposFueraDelPlano.length} equipos sin ubicar</summary>
                    <fieldset className="mt-2 grid gap-2 sm:grid-cols-2" aria-label="Seleccionar equipos sin ubicar">
                      {equiposFueraDelPlano.map((equipo) => <label key={equipo.id} className="flex items-center gap-2 rounded-lg border p-2 dark:border-zinc-700"><input type="checkbox" checked={equipoIds.includes(equipo.id)} onChange={() => actualizarSeleccion(alternarSeleccion(equipoIds, equipo.id))} /><span>{equipo.tipo?.nombre ?? "Equipo"} · {etiquetaCortaEquipo(equipo.codigoQR)}</span></label>)}
                    </fieldset>
                  </details>
                )}
              </div>
            ) : (
              <div className="mt-2">
                {laboratorioId && <p className="mb-2 text-xs text-gray-500 dark:text-gray-400">{errorPlano ? "El plano no está disponible; elige de la lista." : cargandoEquipos ? "Cargando plano…" : "Este laboratorio no tiene plano; elige de la lista."}</p>}
                {alcance === "equipos" && <select id="equipo" multiple className={inputClass} value={equipoIds.map(String)} onChange={(event) => actualizarSeleccion(Array.from(event.target.selectedOptions, (option) => Number(option.value)))} disabled={!laboratorioId || cargandoEquipos} aria-label="Equipos del laboratorio">{equipos.map((equipo) => <option key={equipo.id} value={equipo.id}>{nombreEquipo(equipo)}</option>)}</select>}
              </div>
            )}
            {alcance === "equipos" && <div aria-live="polite" className="mt-3 flex flex-wrap items-center gap-3 text-sm text-gray-700 dark:text-gray-300">
              <span>{equipoIds.length} {equipoIds.length === 1 ? "equipo seleccionado" : "equipos seleccionados"}</span>
              {equipoIds.length > 0 && <button type="button" className="rounded-md border px-2 py-1 text-xs dark:border-zinc-600" onClick={() => setEquipoIds([])}>Limpiar</button>}
              {equiposElegidos.length > 0 && <details className="text-xs"><summary className="cursor-pointer">Ver cuáles</summary><ul className="mt-1 space-y-1">{equiposElegidos.map((equipo) => {
                const ubicacion = derivarUbicacionEquipo(layoutJson, equipo.id);
                const nombre = equipo.tipo?.nombre ?? "Equipo";
                return <li key={equipo.id}>{nombre} · {etiquetaCortaEquipo(equipo.codigoQR)}{ubicacion ? ` · Fila ${ubicacion.fila}, pos. ${ubicacion.posicion}` : " · Sin ubicar"}</li>;
              })}</ul></details>}
            </div>}
          </div>

          <div>
            <label className={labelClass} htmlFor="categoria">
              Categoría <span className="text-red-600 dark:text-red-400">*</span>
            </label>
            <select
              id="categoria"
              className={inputClass}
              value={categoriaId}
              onChange={(event) => setCategoriaId(event.target.value)}
              required
            >
              {categorias.map((categoria) => (
                <option key={categoria.id} value={categoria.id}>
                  {categoria.nombre}
                </option>
              ))}
            </select>
          </div>

          <div>
            <span className={labelClass}>Tipo de trabajo</span>
            <div className="grid grid-cols-3 gap-2">
              {CLASES_ORDEN.map((valor) => {
                const activo = clase === valor;
                return (
                  <button
                    key={valor}
                    type="button"
                    onClick={() => setClase(valor)}
                    aria-pressed={activo}
                    className={`rounded-xl border px-3 py-2.5 text-sm font-medium transition ${
                      activo
                        ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white"
                        : "border-gray-300 bg-white text-gray-700 hover:border-[var(--brand-primary)] dark:border-zinc-600 dark:bg-zinc-800 dark:text-gray-200"
                    }`}
                  >
                    {CLASES[valor].label}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className={labelClass} htmlFor="descripcion">
              Qué hiciste <span className="text-red-600 dark:text-red-400">*</span>
            </label>
            <textarea
              id="descripcion"
              ref={descripcionRef}
              className={`${inputClass} resize-none`}
              rows={3}
              maxLength={1000}
              value={descripcion}
              onChange={(event) => setDescripcion(event.target.value)}
              placeholder="Ej: instalé AutoCAD en los 20 PCs y actualicé el driver de video"
              required
            />
            <p className="mt-1.5 text-xs text-gray-500 dark:text-gray-400">{descripcion.length}/1000</p>
          </div>

          <label className="flex items-center gap-2.5 text-sm text-gray-700 dark:text-gray-300">
            <input
              type="checkbox"
              className="h-4 w-4 rounded border-gray-300 text-[var(--brand-primary)] focus:ring-[var(--brand-primary)]/30 dark:border-zinc-600"
              checked={otraEnMismoLaboratorio}
              onChange={(event) => setOtraEnMismoLaboratorio(event.target.checked)}
            />
            Registrar otra en el mismo laboratorio
          </label>

          {ultimaGuardada && (
            <div className="flex items-start gap-2 rounded-xl border border-green-200 bg-green-50 p-3 text-sm text-green-900 dark:border-green-500/40 dark:bg-green-500/10 dark:text-green-200">
              <Check className="mt-0.5 h-4 w-4 shrink-0" />
              <span>Guardado: {ultimaGuardada}</span>
            </div>
          )}

          <div className="flex flex-col gap-2 border-t border-gray-200 pt-4 sm:flex-row sm:justify-end dark:border-zinc-700">
            <Link
              href="/mantenciones"
              className="btn-secondary inline-flex h-10 items-center justify-center rounded-xl px-4 text-sm font-medium"
            >
              Ver el panel
            </Link>
            <button
              type="submit"
              disabled={!puedeGuardar}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-[var(--theme-button-primary-bg)] px-5 text-sm font-medium text-[var(--theme-button-primary-text)] transition hover:bg-[var(--theme-button-primary-hover-bg)] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {guardando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
              {guardando ? "Guardando..." : "Registrar"}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
