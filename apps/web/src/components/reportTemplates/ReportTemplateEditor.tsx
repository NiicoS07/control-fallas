'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { SkeletonCard, SkeletonForm } from '@/components/ui/Skeleton';
import {
  LARGO_MAXIMO_ENCABEZADO,
  LARGO_MAXIMO_PIE,
  LARGO_MAXIMO_TITULO,
  type OrientacionReportePdf,
  type TipoReportePlantilla,
} from '@/lib/reportTemplates/tipos';
import {
  RestClientError,
  type ColumnaDisponible,
  type GuardarPlantillaBody,
  type PlantillaReporteResponse,
  type reportTemplateClient,
} from '@/lib/reportTemplates/client';

type Draft = GuardarPlantillaBody;

function draftPorDefecto(data: PlantillaReporteResponse): Draft {
  if (data.plantilla) {
    return {
      titulo: data.plantilla.titulo,
      encabezadoTexto: data.plantilla.encabezadoTexto,
      pieTexto: data.plantilla.pieTexto,
      mostrarLogo: data.plantilla.mostrarLogo,
      columnas: ordenCompleto(data.plantilla.columnas, data.columnasDisponibles),
      orientacion: data.plantilla.orientacion,
    };
  }
  return {
    titulo: data.tituloPorDefecto,
    encabezadoTexto: null,
    pieTexto: null,
    mostrarLogo: true,
    columnas: data.columnasDisponibles.map((c) => c.key),
    orientacion: 'VERTICAL',
  };
}

/** Las columnas guardadas primero (en su orden), después las que falten, para que la lista muestre todo el catálogo. */
function ordenCompleto(seleccionadas: string[], disponibles: ColumnaDisponible[]): string[] {
  const resto = disponibles.map((c) => c.key).filter((k) => !seleccionadas.includes(k));
  return [...seleccionadas.filter((k) => disponibles.some((c) => c.key === k)), ...resto];
}

export type ReportTemplateEditorProps = {
  tipo: TipoReportePlantilla;
  tipoLabel: string;
  client: ReturnType<typeof reportTemplateClient>;
  /**
   * Clase del botón "Guardar": lo único de marca en este editor compartido.
   * La vista de plataforma (chrome fijo) y la de admin de tenant (colores del
   * propio branding) pasan cada una la suya; el resto del editor es neutro
   * para servir a las dos sin pisar ninguna paleta.
   */
  claseBotonPrimario?: string;
};

const BOTON_PRIMARIO_POR_DEFECTO = 'bg-slate-800 hover:bg-slate-700';

export default function ReportTemplateEditor({
  tipo,
  tipoLabel,
  client,
  claseBotonPrimario = BOTON_PRIMARIO_POR_DEFECTO,
}: ReportTemplateEditorProps) {
  const [data, setData] = useState<PlantillaReporteResponse | null>(null);
  const [seleccionadas, setSeleccionadas] = useState<Set<string>>(new Set());
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [success, setSuccess] = useState(false);

  function cargar() {
    setError(null);
    client.load(tipo).then((res) => {
      setData(res);
      const base = draftPorDefecto(res);
      setDraft(base);
      setSeleccionadas(new Set(res.plantilla ? res.plantilla.columnas : res.columnasDisponibles.map((c) => c.key)));
    }).catch((err) => {
      setError(err instanceof RestClientError ? err.message : 'No se pudo cargar la plantilla');
    });
  }

  useEffect(() => {
    cargar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tipo]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const columnasOrdenadas = useMemo(() => {
    if (!draft || !data) return [];
    const porClave = new Map(data.columnasDisponibles.map((c) => [c.key, c] as const));
    return draft.columnas.map((key) => porClave.get(key)).filter((c): c is ColumnaDisponible => !!c);
  }, [draft, data]);

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id || !draft) return;
    const from = draft.columnas.indexOf(String(active.id));
    const to = draft.columnas.indexOf(String(over.id));
    if (from === -1 || to === -1) return;
    setDraft({ ...draft, columnas: arrayMove(draft.columnas, from, to) });
  }

  function toggleColumna(key: string) {
    setSeleccionadas((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  }

  function columnasParaGuardar(): string[] {
    return (draft?.columnas ?? []).filter((key) => seleccionadas.has(key));
  }

  async function guardar() {
    if (!draft) return;
    setSaving(true);
    setError(null);
    setSuccess(false);
    try {
      const columnas = columnasParaGuardar();
      if (columnas.length === 0) throw new RestClientError('Debes elegir al menos una columna', 400);
      await client.save(tipo, {
        ...draft,
        columnas,
        expectedTemplateVersion: data?.plantilla?.version ?? null,
      });
      setSuccess(true);
      cargar();
    } catch (err) {
      if (err instanceof RestClientError && err.code === 'REPORT_TEMPLATE_VERSION_CONFLICT') {
        setError('La plantilla cambio desde que abriste esta pantalla. Tu edicion local se conserva; revisa antes de reintentar.');
      } else {
        setError(err instanceof RestClientError ? err.message : 'No se pudo guardar la plantilla');
      }
    } finally {
      setSaving(false);
    }
  }

  async function previsualizar() {
    if (!draft) return;
    setPreviewing(true);
    setError(null);
    try {
      const columnas = columnasParaGuardar();
      if (columnas.length === 0) throw new RestClientError('Debes elegir al menos una columna', 400);
      const { blob, aviso } = await client.preview(tipo, { ...draft, columnas });
      const url = URL.createObjectURL(blob);
      const ventana = window.open(url, '_blank');
      if (!ventana) setError(`No se pudo abrir la vista previa en una pestaña nueva. Enlace: ${url}`);
      if (aviso) setError((prev) => (prev ? `${prev} ${aviso}` : aviso));
    } catch (err) {
      setError(err instanceof RestClientError ? err.message : 'No se pudo generar la vista previa');
    } finally {
      setPreviewing(false);
    }
  }

  if (!data || !draft) return <div className="grid gap-5 lg:grid-cols-2" aria-busy="true"><SkeletonForm fields={4} /><SkeletonCard className="min-h-96" /></div>;

  return (
    <div className="space-y-6">
      {error && <p className="rounded-md bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {success && <p className="rounded-md bg-emerald-50 p-3 text-sm text-emerald-800">Plantilla guardada correctamente.</p>}

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-4 rounded-lg border border-gray-200 bg-white p-6">
          <h2 className="text-sm font-semibold">Plantilla de {tipoLabel}</h2>

          <div>
            <label className="block text-sm font-medium">Título del reporte</label>
            <input
              type="text"
              value={draft.titulo}
              maxLength={LARGO_MAXIMO_TITULO}
              onChange={(e) => setDraft({ ...draft, titulo: e.target.value })}
              className="mt-1 w-full rounded-md border border-gray-200 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="block text-sm font-medium">Encabezado (opcional)</label>
            <textarea
              value={draft.encabezadoTexto ?? ''}
              maxLength={LARGO_MAXIMO_ENCABEZADO}
              onChange={(e) => setDraft({ ...draft, encabezadoTexto: e.target.value || null })}
              placeholder="Ej: Departamento de Informática – Sede Santiago Sur"
              rows={2}
              className="mt-1 w-full rounded-md border border-gray-200 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="block text-sm font-medium">Pie de página (opcional)</label>
            <textarea
              value={draft.pieTexto ?? ''}
              maxLength={LARGO_MAXIMO_PIE}
              onChange={(e) => setDraft({ ...draft, pieTexto: e.target.value || null })}
              rows={2}
              className="mt-1 w-full rounded-md border border-gray-200 px-3 py-2 text-sm"
            />
          </div>

          <div className="flex items-center gap-2">
            <input
              id="mostrarLogo"
              type="checkbox"
              checked={draft.mostrarLogo}
              onChange={(e) => setDraft({ ...draft, mostrarLogo: e.target.checked })}
              className="h-4 w-4 rounded border-gray-200"
            />
            <label htmlFor="mostrarLogo" className="text-sm">Mostrar el logo de la institución en el PDF</label>
          </div>

          <div>
            <label className="block text-sm font-medium">Orientación del PDF</label>
            <select
              value={draft.orientacion}
              onChange={(e) => setDraft({ ...draft, orientacion: e.target.value as OrientacionReportePdf })}
              className="mt-1 rounded-md border border-gray-200 px-2 py-1 text-sm"
            >
              <option value="VERTICAL">Vertical</option>
              <option value="HORIZONTAL">Horizontal</option>
            </select>
          </div>

          <div className="flex gap-2 pt-2">
            <button
              type="button"
              onClick={previsualizar}
              disabled={previewing}
              className="rounded-md border border-gray-200 px-4 py-2 text-sm hover:bg-gray-50 disabled:opacity-50"
            >
              {previewing ? 'Generando…' : 'Vista previa PDF'}
            </button>
            <button
              type="button"
              onClick={guardar}
              disabled={saving}
              className={`rounded-md px-4 py-2 text-sm font-medium text-white disabled:opacity-50 ${claseBotonPrimario}`}
            >
              {saving ? 'Guardando…' : 'Guardar'}
            </button>
          </div>
        </div>

        <div className="space-y-3 rounded-lg border border-gray-200 bg-white p-6">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">Columnas</h2>
            <span className="text-xs text-gray-500">{seleccionadas.size} de {columnasOrdenadas.length} visibles</span>
          </div>
          <p className="text-xs text-gray-500">Arrastra para ordenar; el casillero decide si la columna sale en el reporte.</p>

          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
            <SortableContext items={draft.columnas} strategy={verticalListSortingStrategy}>
              <ul className="space-y-1">
                {columnasOrdenadas.map((columna) => (
                  <ColumnaFila
                    key={columna.key}
                    columna={columna}
                    marcada={seleccionadas.has(columna.key)}
                    onToggle={() => toggleColumna(columna.key)}
                  />
                ))}
              </ul>
            </SortableContext>
          </DndContext>
        </div>
      </div>
    </div>
  );
}

function ColumnaFila({
  columna,
  marcada,
  onToggle,
}: {
  columna: ColumnaDisponible;
  marcada: boolean;
  onToggle: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: columna.key });
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.6 : 1,
  };

  return (
    <li
      ref={setNodeRef}
      style={style}
      className="flex items-center gap-2 rounded-md border border-gray-200 bg-gray-50 px-3 py-2 text-sm"
    >
      <button
        type="button"
        {...attributes}
        {...listeners}
        aria-label={`Reordenar ${columna.header}`}
        className="cursor-grab select-none text-gray-500"
      >
        ⠿
      </button>
      <input
        type="checkbox"
        checked={marcada}
        onChange={onToggle}
        aria-label={`Mostrar ${columna.header} en el reporte`}
        className="h-4 w-4 rounded border-gray-200"
      />
      <span className={marcada ? '' : 'text-gray-500 line-through'}>{columna.header}</span>
    </li>
  );
}
