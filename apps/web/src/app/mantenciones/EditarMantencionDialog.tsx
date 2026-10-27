"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/api/client";
import { CLASES, CLASES_ORDEN, type Clase, fechaInput } from "@/lib/mantenciones";
import { mediodiaDeDia } from "@/lib/fechas";

export type Registro = {
  id: number;
  clase: Clase;
  descripcion: string;
  fechaRealizacion: string;
  autorId: string;
  autorNombre: string;
  ticketId: number | null;
  version: number;
  categoria: { id: number; nombre: string };
  laboratorio: { id: number; nombre: string; numero?: string | null };
  equipo: {
    id: number;
    codigoQR?: string | null;
    descripcion?: string | null;
    tipo?: { id: number; nombre: string } | null;
    marca?: { nombre: string } | null;
    modelo?: { nombre: string } | null;
  } | null;
};

type Categoria = { id: number; nombre: string };
type Laboratorio = { id: number; nombre: string; numero?: string | null };
type Equipo = {
  id: number;
  codigoQR?: string | null;
  tipo?: { nombre: string } | null;
  marca?: { nombre: string } | null;
  modelo?: { nombre: string } | null;
};

const inputClass =
  "w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 outline-none transition focus:border-[var(--brand-primary)] focus:ring-2 focus:ring-[var(--brand-primary)]/30 dark:border-zinc-600 dark:bg-zinc-800 dark:text-white";
const labelClass = "mb-1 block text-xs font-medium text-gray-600 dark:text-gray-400";

function nombreEquipo(equipo: Equipo): string {
  const partes = [equipo.tipo?.nombre, equipo.marca?.nombre, equipo.modelo?.nombre].filter(Boolean);
  const base = partes.length ? partes.join(" ") : `Equipo ${equipo.id}`;
  return equipo.codigoQR ? `${base} · ${equipo.codigoQR}` : base;
}

/**
 * La API deja editar solo al autor o a un admin; si el principal no califica
 * responde 403 y acá se muestra tal cual, sin adivinar el rol en el cliente.
 */
export function EditarMantencionDialog({
  registro,
  categorias,
  laboratorios,
  onClose,
  onSaved,
}: {
  registro: Registro;
  categorias: Categoria[];
  laboratorios: Laboratorio[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [laboratorioId, setLaboratorioId] = useState(String(registro.laboratorio.id));
  const [equipoId, setEquipoId] = useState(registro.equipo ? String(registro.equipo.id) : "");
  const [categoriaId, setCategoriaId] = useState(String(registro.categoria.id));
  const [clase, setClase] = useState<Clase>(registro.clase);
  const [descripcion, setDescripcion] = useState(registro.descripcion);
  // El día que trae el registro, para saber si el usuario de verdad lo cambió.
  const fechaOriginal = fechaInput(new Date(registro.fechaRealizacion));
  const [fecha, setFecha] = useState(fechaOriginal);
  const [equipos, setEquipos] = useState<Equipo[]>([]);
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    if (!laboratorioId) {
      setEquipos([]);
      return;
    }
    let vigente = true;
    apiFetch(`/api/laboratorios/${laboratorioId}`, { cache: "no-store" })
      .then(async (res) => (res.ok ? await res.json() : null))
      .then((data) => {
        if (!vigente) return;
        const lista: Equipo[] = Array.isArray(data?.equipos) ? data.equipos : [];
        setEquipos(lista);
        // Si el registro se mueve a otra sala, el equipo anterior ya no vale:
        // la API lo rechaza, así que se limpia en cuanto deja de estar en la lista.
        setEquipoId((actual) => (actual && lista.some((e) => String(e.id) === actual) ? actual : ""));
      })
      .catch((error) => console.error("Error al cargar los equipos del laboratorio:", error));
    return () => {
      vigente = false;
    };
  }, [laboratorioId]);

  /**
   * Qué `fechaRealizacion` mandar, si hay que mandar alguna.
   *
   * El campo dice *cuándo se hizo el trabajo*, así que corregir un typo en la
   * descripción no puede moverlo: si el día no cambió no se envía nada y el
   * `PUT` —que la trata como opcional— conserva el instante original.
   *
   * Si el día cambió, el input no trae hora y hay que inventar una. Para hoy se
   * usa la hora actual, que además nunca cae en el futuro: con mediodía fijo,
   * editar un registro de hoy antes de las 12:00 lo mandaba al futuro y el
   * servidor respondía 400. Para otro día se usa el mediodía **chileno** de ese
   * día (`mediodiaDeDia`, de `lib/fechas`), no el del dispositivo: `fecha` ya es
   * el día chileno (viene de `fechaInput`, que ahora delega en `diaLocal`), y
   * construir el instante en la zona del dispositivo podía correr el día
   * elegido al anterior con un desfase de más de 12 horas respecto de Chile
   * (hallazgo de la revisión fría).
   */
  function fechaRealizacionAEnviar(): { fechaRealizacion?: string } {
    if (fecha === fechaOriginal) return {};
    const ahora = new Date();
    const esHoy = fecha === fechaInput(ahora);
    return {
      fechaRealizacion: (esHoy ? ahora : mediodiaDeDia(fecha) ?? ahora).toISOString(),
    };
  }

  async function guardar(event: React.FormEvent) {
    event.preventDefault();
    if (!descripcion.trim()) return;
    setGuardando(true);
    try {
      const res = await apiFetch(`/api/mantenciones/${registro.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          laboratorioId: Number(laboratorioId),
          equipoId: equipoId ? Number(equipoId) : null,
          categoriaId: Number(categoriaId),
          clase,
          descripcion: descripcion.trim(),
          ...fechaRealizacionAEnviar(),
          ticketId: registro.ticketId,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        toast.error(data?.error ?? "No se pudo guardar el cambio");
        return;
      }
      toast.success("Mantención actualizada");
      onSaved();
    } catch (error) {
      console.error("Error al editar la mantención:", error);
      toast.error("Ocurrió un error al guardar");
    } finally {
      setGuardando(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" role="dialog" aria-modal="true">
      <form
        onSubmit={guardar}
        className="w-full max-w-lg overflow-hidden rounded-xl bg-white shadow-lg dark:bg-zinc-800"
      >
        <div className="border-b border-gray-200 px-5 py-4 dark:border-zinc-700">
          <h3 className="text-lg font-semibold text-gray-900 dark:text-white">Editar mantención</h3>
          <p className="text-xs text-gray-500 dark:text-gray-400">Registrada por {registro.autorNombre}</p>
        </div>

        <div className="max-h-[70vh] space-y-4 overflow-y-auto px-5 py-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className={labelClass} htmlFor="editar-laboratorio">
                Laboratorio
              </label>
              <select
                id="editar-laboratorio"
                className={inputClass}
                value={laboratorioId}
                onChange={(event) => setLaboratorioId(event.target.value)}
              >
                {laboratorios.map((lab) => (
                  <option key={lab.id} value={lab.id}>
                    {lab.nombre}
                    {lab.numero ? ` (${lab.numero})` : ""}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelClass} htmlFor="editar-equipo">
                Equipo
              </label>
              <select
                id="editar-equipo"
                className={inputClass}
                value={equipoId}
                onChange={(event) => setEquipoId(event.target.value)}
              >
                <option value="">Toda la sala</option>
                {equipos.map((equipo) => (
                  <option key={equipo.id} value={equipo.id}>
                    {nombreEquipo(equipo)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelClass} htmlFor="editar-categoria">
                Categoría
              </label>
              <select
                id="editar-categoria"
                className={inputClass}
                value={categoriaId}
                onChange={(event) => setCategoriaId(event.target.value)}
              >
                {/* La categoría propia se mantiene en la lista aunque esté
                    desactivada: editar la descripción no debe forzar a
                    reclasificar un registro viejo. */}
                {!categorias.some((categoria) => categoria.id === registro.categoria.id) && (
                  <option value={registro.categoria.id}>{registro.categoria.nombre} (desactivada)</option>
                )}
                {categorias.map((categoria) => (
                  <option key={categoria.id} value={categoria.id}>
                    {categoria.nombre}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelClass} htmlFor="editar-fecha">
                Fecha de realización
              </label>
              <input
                id="editar-fecha"
                type="date"
                className={inputClass}
                value={fecha}
                max={fechaInput(new Date())}
                onChange={(event) => setFecha(event.target.value)}
              />
            </div>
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
                    className={`rounded-xl border px-3 py-2 text-sm font-medium transition ${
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
            <label className={labelClass} htmlFor="editar-descripcion">
              Qué se hizo
            </label>
            <textarea
              id="editar-descripcion"
              className={`${inputClass} resize-none`}
              rows={3}
              maxLength={1000}
              value={descripcion}
              onChange={(event) => setDescripcion(event.target.value)}
              required
            />
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-gray-200 px-5 py-4 dark:border-zinc-700">
          <button type="button" onClick={onClose} className="btn-secondary h-9 rounded-xl px-3 text-sm">
            Cancelar
          </button>
          <button
            type="submit"
            disabled={guardando || !descripcion.trim()}
            className="inline-flex h-9 items-center gap-2 rounded-xl bg-[var(--theme-button-primary-bg)] px-4 text-sm font-medium text-[var(--theme-button-primary-text)] transition hover:bg-[var(--theme-button-primary-hover-bg)] disabled:opacity-50"
          >
            {guardando && <Loader2 className="h-4 w-4 animate-spin" />}
            {guardando ? "Guardando..." : "Guardar cambios"}
          </button>
        </div>
      </form>
    </div>
  );
}
