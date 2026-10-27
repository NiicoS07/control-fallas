import React, { useState, useEffect } from 'react';
import { X, AlertCircle, Send, Cpu, Edit3 } from 'lucide-react';
import { invoke } from '../lib/ipc';
import { describirErrorCrearTicket, estadoTicketLabel, type ErrorCrearTicket } from '../lib/ticketCreateErrors';

type TipoReporte = 'FALLA' | 'MANTENCION';
type Prioridad = 'BAJA' | 'MEDIA' | 'ALTA';

interface TipoFalla {
  id: number;
  nombre: string;
  descripcion: string;
  // Las versiones de la API anteriores a RF039 no lo envían; se asume FALLA.
  tipoReporte?: TipoReporte;
}

// RF039: el tipo de reporte se elige primero porque decide qué tipos de falla
// se ofrecen más abajo.
const TIPOS_REPORTE: Array<{ value: TipoReporte; label: string; descripcion: string }> = [
  { value: 'FALLA', label: 'Falla', descripcion: 'Algo dejó de funcionar y hay que repararlo' },
  { value: 'MANTENCION', label: 'Mantención', descripcion: 'Trabajo planificado o mejora del equipo' },
];

// RF043: Media viene preseleccionada.
const PRIORIDADES: Array<{ value: Prioridad; label: string }> = [
  { value: 'BAJA', label: 'Baja' },
  { value: 'MEDIA', label: 'Media' },
  { value: 'ALTA', label: 'Alta' },
];

interface Equipo {
  id: number;
  codigoQR?: string;
  tipo: { nombre: string; icono?: string };
  marca?: { nombre: string };
  modelo?: { nombre: string };
  rol?: 'ESTUDIANTE' | 'DOCENTE';
  estadoOperativo: 'ACTIVO' | 'INACTIVO' | 'DADO_BAJA';
  estadoTecnico: 'OK' | 'FALLA_REPORTADA' | 'EN_REPARACION' | 'REPARADO';
}

interface Slot {
  id: string;
  x: number;
  y: number;
  type: string;
  equipoId?: number;
  equipo?: Equipo;
}

interface ReporteFallaModalProps {
  slot?: Slot; // Opcional para modo individual
  slots?: Slot[]; // Para modo múltiple
  onClose: () => void;
  onSuccess: () => void;
  tiposFallaCache?: TipoFalla[];
  // Un equipo con ticket activo (409 EQUIPO_CON_TICKET_ACTIVO) ofrece editar
  // ese ticket en vez de reportar de nuevo. MainScreen decide que hacer con
  // el id (cerrar este modal y abrir EditTicketModal).
  onEditTicket?: (ticketId: number) => void;
}

interface EquipoFalla {
  equipoId: number;
  tipoFallaId: number | null;
  descripcion: string;
}

function ReporteFallaModal({ slot, slots, onClose, onSuccess, tiposFallaCache = [], onEditTicket }: ReporteFallaModalProps) {
  const [tiposFalla, setTiposFalla] = useState<TipoFalla[]>(tiposFallaCache);
  const [loadingTipos, setLoadingTipos] = useState(tiposFallaCache.length === 0);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<ErrorCrearTicket | null>(null);

  // Estado para modal de edición de equipo individual (modo múltiple)
  const [editingEquipoIndex, setEditingEquipoIndex] = useState<number | null>(null);

  // Determinar si es modo múltiple
  const isMultiple = !!slots && slots.length > 0;
  const equiposData = isMultiple ? slots : (slot ? [slot] : []);

  // Form state para modo múltiple
  const [tituloTicket, setTituloTicket] = useState('');
  const [descripcionGeneral, setDescripcionGeneral] = useState('');
  const [equiposFallas, setEquiposFallas] = useState<EquipoFalla[]>(() => {
    return equiposData.map(s => ({
      equipoId: s.equipo!.id,
      tipoFallaId: null,
      descripcion: '',
    }));
  });

  // Form state para modo individual (compatibilidad)
  const [tipoFallaId, setTipoFallaId] = useState<number | null>(null);
  const [descripcion, setDescripcion] = useState('');

  // Clasificación del reporte (RF039 / RF043), común a los dos modos.
  const [tipoReporte, setTipoReporte] = useState<TipoReporte | null>(null);
  const [prioridad, setPrioridad] = useState<Prioridad>('MEDIA');

  // Solo los tipos de falla que aplican al tipo de reporte elegido (RF018).
  const tiposFallaDisponibles = tipoReporte
    ? tiposFalla.filter((tipo) => (tipo.tipoReporte ?? 'FALLA') === tipoReporte)
    : [];

  const elegirTipoReporte = (value: TipoReporte) => {
    if (value === tipoReporte) return;
    setTipoReporte(value);
    // Lo elegido antes pertenece al otro catálogo: la API lo rechazaría con 400.
    setTipoFallaId(null);
    setEquiposFallas((prev) => prev.map((item) => ({ ...item, tipoFallaId: null })));
  };

  const equipo = slot?.equipo;

  // El rótulo sigue al tipo elegido; mientras no hay elección es genérico.
  const accionLabel = !tipoReporte
    ? isMultiple ? 'Nuevos reportes' : 'Nuevo reporte'
    : tipoReporte === 'MANTENCION'
      ? isMultiple ? 'Reportar Mantenciones' : 'Reportar Mantención'
      : isMultiple ? 'Reportar Fallas' : 'Reportar Falla';

  // Cargar tipos de falla solo si no hay caché
  useEffect(() => {
    async function fetchTiposFalla() {
      // Si ya tenemos datos en caché, no cargar de nuevo
      if (tiposFallaCache.length > 0) {
        setLoadingTipos(false);
        return;
      }

      try {
        setTiposFalla(await invoke<TipoFalla[]>('catalog.failureTypes.list'));
      } catch (err) {
        console.error('Error al cargar tipos de falla:', err);
      } finally {
        setLoadingTipos(false);
      }
    }

    fetchTiposFalla();
  }, [tiposFallaCache]);

  const updateEquipoFalla = (index: number, field: keyof EquipoFalla, value: any) => {
    setEquiposFallas(prev => {
      const updated = [...prev];
      updated[index] = { ...updated[index], [field]: value };
      return updated;
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!tipoReporte) {
      setError({ mensaje: 'Elige si es una falla o una mantención' });
      return;
    }

    if (isMultiple) {
      setSubmitting(true);

      try {
        await invoke('ticket.create', { body: {
            equipos: equiposFallas,
            titulo: tituloTicket.trim(),
            descripcionGeneral: descripcionGeneral.trim(),
            tipo: tipoReporte,
            prioridad,
          } });

        onSuccess();
        onClose();
      } catch (err: any) {
        console.error('Error al enviar reporte:', err);
        setError(describirErrorCrearTicket({ code: err?.code, details: err?.details }));
      } finally {
        setSubmitting(false);
      }
    } else {
      // Modo individual
      setSubmitting(true);

      try {
        await invoke('ticket.create', { body: {
            equipos: [{
              equipoId: equipo!.id,
              tipoFallaId,
              descripcion: descripcion.trim(),
            }],
            tipo: tipoReporte,
            prioridad,
          } });

        onSuccess();
        onClose();
      } catch (err: any) {
        console.error('Error al enviar reporte:', err);
        setError(describirErrorCrearTicket({ code: err?.code, details: err?.details }));
      } finally {
        setSubmitting(false);
      }
    }
  };

  // Posicion en el mapa del laboratorio (lo que el docente reconoce, "PC
  // (3,2)") para el equipo de un conflicto, si ese equipo esta en este
  // mismo modal; si no, se cae al nombre que mando la API.
  const posicionConflicto = (equipoId: number): string | null => {
    const s = equiposData.find((item) => item.equipo?.id === equipoId);
    return s ? `${s.equipo!.tipo.nombre} (${s.x + 1}, ${s.y + 1})` : null;
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      {/* Overlay */}
      <div
        className="absolute inset-0 bg-black/60"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Modal */}
      <div className="relative z-10 bg-white rounded-xl shadow-2xl w-full max-w-2xl mx-4 max-h-[90vh] overflow-y-auto">
        {/* Header */}
        <div className="flex items-center justify-between p-4 sm:p-6 border-b border-gray-200">
          <div className="flex items-center gap-3">
            <div className="flex items-center justify-center w-10 h-10 bg-red-100 rounded-lg">
              <AlertCircle className="w-6 h-6 text-red-600" />
            </div>
            <div>
              <h2 className="text-lg sm:text-xl font-bold text-gray-900">
                {accionLabel}
              </h2>
              {isMultiple ? (
                <p className="text-xs sm:text-sm text-gray-600">
                  {equiposData.length} {equiposData.length === 1 ? 'equipo' : 'equipos'} con seguimiento individual
                </p>
              ) : slot && (
                <p className="text-xs sm:text-sm text-gray-600">
                  {equipo?.tipo.nombre} - Posición ({slot.x + 1}, {slot.y + 1})
                </p>
              )}
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 hover:bg-gray-100 rounded-lg transition-colors"
            aria-label="Cerrar"
          >
            <X className="w-5 h-5 text-gray-500" />
          </button>
        </div>

        {/* Content */}
        <form onSubmit={handleSubmit} className="p-4 sm:p-6 space-y-4">
          {/* Clasificación del reporte (RF039 tipo, RF043 prioridad) */}
          <div className="space-y-4 rounded-lg border border-gray-200 bg-gray-50 p-3 sm:p-4">
            <div>
              <label className="block text-sm font-semibold text-gray-700 mb-2">
                ¿Qué tipo de reporte es? <span className="text-red-600">*</span>
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {TIPOS_REPORTE.map((opcion) => (
                  <button
                    key={opcion.value}
                    type="button"
                    onClick={() => elegirTipoReporte(opcion.value)}
                    aria-pressed={tipoReporte === opcion.value}
                    className={`rounded-xl border-2 px-3 py-2 text-left transition ${
                      tipoReporte === opcion.value
                        ? 'border-blue-500 bg-blue-50 shadow-sm'
                        : 'border-gray-200 bg-white hover:border-blue-300'
                    }`}
                  >
                    <p className="text-sm font-semibold text-gray-900">{opcion.label}</p>
                    <p className="text-xs text-gray-500 mt-0.5">{opcion.descripcion}</p>
                  </button>
                ))}
              </div>
              {!tipoReporte && (
                <p className="mt-1.5 text-xs text-gray-500">
                  Elige el tipo para ver las opciones que corresponden.
                </p>
              )}
            </div>

            <div>
              <label className="block text-sm font-semibold text-gray-700 mb-2">
                Prioridad
              </label>
              <div className="inline-flex rounded-xl border border-gray-200 bg-white p-1">
                {PRIORIDADES.map((opcion) => (
                  <button
                    key={opcion.value}
                    type="button"
                    onClick={() => setPrioridad(opcion.value)}
                    aria-pressed={prioridad === opcion.value}
                    className={`rounded-lg px-4 py-1.5 text-sm font-medium transition ${
                      prioridad === opcion.value
                        ? 'bg-blue-600 text-white shadow-sm'
                        : 'text-gray-600 hover:bg-gray-100'
                    }`}
                  >
                    {opcion.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {isMultiple ? (
            <>
              {/* Banner informativo sobre el seguimiento individual */}
              <div className="bg-gradient-to-r from-blue-50 to-indigo-50 rounded-lg p-3 sm:p-4 border border-blue-200 shadow-sm">
                <div className="flex items-start gap-3">
                  <div className="flex-shrink-0 mt-0.5">
                    <div className="h-8 w-8 rounded-lg bg-blue-500 flex items-center justify-center">
                      <AlertCircle className="h-5 w-5 text-white" />
                    </div>
                  </div>
                  <div className="flex-1">
                    <h3 className="text-sm font-bold text-blue-900 mb-1">
                      Seguimiento Individual por Equipo
                    </h3>
                    <p className="text-xs text-blue-700 leading-relaxed">
                      Cada equipo seleccionado tendrá su propio seguimiento independiente.
                      El personal de soporte podrá gestionar, resolver y cerrar cada falla de forma individual.
                    </p>
                  </div>
                </div>
              </div>

              {/* Información general del ticket (obligatoria) */}
              <div className="bg-gray-50 rounded-lg p-3 sm:p-4 space-y-3 border border-gray-200">
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-semibold text-gray-700">
                    Información General *
                  </h3>
                  <span className="text-[0.65rem] px-2 py-0.5 rounded-full bg-gray-200 text-gray-600 font-medium">
                    Grupal
                  </span>
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">
                    Título del grupo *
                  </label>
                  <input
                    type="text"
                    value={tituloTicket}
                    onChange={(e) => setTituloTicket(e.target.value)}
                    placeholder="Ej: Sesión de la fecha de hoy - Laboratorio 503"
                    required
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">
                    Notas generales *
                  </label>
                  <textarea
                    value={descripcionGeneral}
                    onChange={(e) => setDescripcionGeneral(e.target.value)}
                    placeholder="Contexto adicional sobre esta sesión o grupo de fallas..."
                    rows={2}
                    required
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent text-sm resize-none"
                  />
                </div>
              </div>

              {/* Lista de equipos con cards */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-gray-900">
                    Fallas Individuales por Equipo
                  </h3>
                  <span className="text-xs px-2.5 py-1 rounded-full bg-red-100 text-red-700 font-semibold border border-red-200">
                    {equiposData.length} {equiposData.length === 1 ? 'equipo' : 'equipos'}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-[500px] overflow-y-auto pr-2 pt-4 pb-2 pl-4">
                  {equiposData.map((s, index) => {
                    const tipoFalla = tiposFalla.find(t => t.id === equiposFallas[index]?.tipoFallaId);
                    const isComplete = equiposFallas[index]?.tipoFallaId && equiposFallas[index]?.descripcion?.trim();

                    return (
                      <div
                        key={s.equipo!.id}
                        onClick={() => setEditingEquipoIndex(index)}
                        className={`relative bg-gradient-to-br from-white to-gray-50 border-2 rounded-xl p-4 transition-all cursor-pointer group ${
                          isComplete
                            ? 'border-green-300 hover:border-green-400 hover:shadow-md'
                            : 'border-gray-200 hover:border-red-400 hover:shadow-md'
                        }`}
                      >
                        {/* Badge de número */}
                        <div className="absolute -top-4 -left-4 flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-br from-red-500 to-red-600 text-xs font-bold text-white shadow-lg border-2 border-white">
                          {index + 1}
                        </div>

                        {/* Contenido del card */}
                        <div className="mt-3">
                          {/* Icono y nombre del equipo */}
                          <div className="flex items-start gap-3 mb-3">
                            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-gradient-to-br from-red-100 to-red-50 text-red-600 group-hover:from-red-200 group-hover:to-red-100 transition-colors">
                              <Cpu className="h-5 w-5" />
                            </div>
                            <div className="flex-1 min-w-0">
                              <p className="text-sm font-bold text-gray-900 truncate">
                                {s.equipo!.tipo.nombre}
                              </p>
                              <p className="text-xs text-gray-500 mt-0.5">
                                📍 Pos ({s.x + 1}, {s.y + 1})
                              </p>
                            </div>
                          </div>

                          {/* Información adicional */}
                          <div className="space-y-2">
                            {s.equipo!.marca && (
                              <div className="flex items-center gap-2 text-xs text-gray-600">
                                <span className="font-medium">Marca:</span>
                                <span>{s.equipo!.marca.nombre} {s.equipo!.modelo?.nombre || ''}</span>
                              </div>
                            )}
                            {tipoFalla && (
                              <div className="flex items-center gap-2">
                                <span className="text-xs font-medium text-gray-600">Tipo:</span>
                                <span className="inline-flex items-center gap-1 rounded-md bg-blue-50 px-2 py-0.5 text-xs font-medium text-blue-700 border border-blue-200">
                                  {tipoFalla.nombre}
                                </span>
                              </div>
                            )}
                          </div>

                          {/* Descripción de la falla */}
                          <div className="mt-3 pt-3 border-t border-gray-200">
                            <div className="flex items-center justify-between mb-1">
                              <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">
                                Descripción:
                              </p>
                              <Edit3 className="h-3 w-3 text-gray-400 group-hover:text-red-500 transition-colors" />
                            </div>
                            {equiposFallas[index]?.descripcion ? (
                              <p className="text-sm text-gray-700 leading-relaxed line-clamp-2">
                                {equiposFallas[index].descripcion}
                              </p>
                            ) : (
                              <p className="text-sm text-gray-400 italic">
                                Haz clic para agregar descripción
                              </p>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Footer informativo */}
                <div className="bg-amber-50 border border-amber-200 rounded-lg p-2 text-xs text-amber-800">
                  💡 <strong>Tip:</strong> Cada equipo será gestionado de forma independiente por el equipo de soporte técnico.
                </div>
              </div>
            </>
          ) : (
            <>
              {/* Información del equipo */}
              <div className="bg-gray-50 rounded-lg p-3 sm:p-4 space-y-2">
                <h3 className="text-sm font-semibold text-gray-700">
                  Información del Equipo
                </h3>
                <div className="grid grid-cols-2 gap-2 text-xs sm:text-sm">
                  <div>
                    <span className="text-gray-600">Tipo:</span>
                    <p className="font-medium text-gray-900">{equipo?.tipo.nombre}</p>
                  </div>
                  {equipo?.marca && (
                    <div>
                      <span className="text-gray-600">Marca:</span>
                      <p className="font-medium text-gray-900">{equipo.marca.nombre}</p>
                    </div>
                  )}
                  {equipo?.modelo && (
                    <div className="col-span-2">
                      <span className="text-gray-600">Modelo:</span>
                      <p className="font-medium text-gray-900">{equipo.modelo.nombre}</p>
                    </div>
                  )}
                </div>
              </div>

              {/* Tipo de falla */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Tipo de Falla <span className="text-red-600">*</span>
                </label>
                {loadingTipos ? (
                  <div className="text-center py-3">
                    <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-red-600 mx-auto" />
                  </div>
                ) : (
                  <select
                    value={tipoFallaId || ''}
                    onChange={(e) => setTipoFallaId(e.target.value ? parseInt(e.target.value) : null)}
                    required
                    disabled={!tipoReporte}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-red-500 focus:border-transparent text-sm disabled:bg-gray-100 disabled:text-gray-400"
                  >
                    <option value="">
                      {tipoReporte ? '-- Selecciona un tipo --' : '-- Elige primero Falla o Mantención --'}
                    </option>
                    {tiposFallaDisponibles.map((tipo) => (
                      <option key={tipo.id} value={tipo.id}>
                        {tipo.nombre}
                      </option>
                    ))}
                  </select>
                )}
                {tipoReporte && tiposFallaDisponibles.length === 0 && (
                  <p className="mt-1.5 text-xs text-amber-700">
                    No hay tipos configurados para este tipo de reporte. Pídele a un administrador que los agregue.
                  </p>
                )}
              </div>

              {/* Descripción */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Descripción de la Falla <span className="text-red-600">*</span>
                </label>
                <textarea
                  value={descripcion}
                  onChange={(e) => setDescripcion(e.target.value)}
                  placeholder="Describe detalladamente el problema..."
                  rows={4}
                  required
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-red-500 focus:border-transparent text-sm resize-none"
                />
                <p className="mt-1 text-xs text-gray-500">
                  {descripcion.length}/500 caracteres
                </p>
              </div>
            </>
          )}

          {/* Error message */}
          {error && (
            <div className="bg-red-50 border border-red-200 rounded-lg p-3 flex items-start gap-2">
              <AlertCircle className="w-5 h-5 text-red-600 flex-shrink-0 mt-0.5" />
              <div className="flex-1 min-w-0">
                <p className="text-sm text-red-700">{error.mensaje}</p>
                {error.conflictos && error.conflictos.length > 0 && (
                  <ul className="mt-2 space-y-1.5">
                    {error.conflictos.map((conflicto) => (
                      <li
                        key={conflicto.equipoId}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-white/60 border border-red-100 px-2 py-1.5"
                      >
                        <span className="text-xs text-red-800">
                          {posicionConflicto(conflicto.equipoId) || conflicto.equipoNombre}
                          {' — '}ticket #{conflicto.ticketId} ({estadoTicketLabel(conflicto.estado)})
                        </span>
                        {conflicto.editable ? (
                          <button
                            type="button"
                            onClick={() => onEditTicket?.(conflicto.ticketId)}
                            className="inline-flex items-center gap-1 rounded-md border border-red-300 bg-white px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-50 transition-colors"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            Editar ese ticket
                          </button>
                        ) : (
                          <span className="text-xs text-gray-500 italic">
                            Soporte ya lo está atendiendo, no se puede editar aquí
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}

          {/* Actions */}
          <div className="flex gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="flex-1 px-4 py-2.5 border border-gray-300 rounded-lg text-gray-700 font-medium hover:bg-gray-50 transition-colors disabled:opacity-50 disabled:cursor-not-allowed text-sm sm:text-base"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={
                submitting ||
                !tipoReporte ||
                (isMultiple
                  ? // Modo grupal: validar título, descripción general y todos los equipos
                    !tituloTicket.trim() ||
                    !descripcionGeneral.trim() ||
                    equiposFallas.some(ef => !ef.tipoFallaId || !ef.descripcion.trim())
                  : // Modo individual: validar tipo de falla y descripción
                    !tipoFallaId ||
                    !descripcion.trim())
              }
              className="flex-1 px-4 py-2.5 bg-red-600 text-white rounded-lg font-medium hover:bg-red-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 text-sm sm:text-base"
            >
              {submitting ? (
                <>
                  <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white" />
                  Enviando...
                </>
              ) : (
                <>
                  <Send className="w-4 h-4" />
                  {accionLabel}
                </>
              )}
            </button>
          </div>
        </form>
      </div>

      {/* Modal de edición de equipo individual (modo múltiple) */}
      {editingEquipoIndex !== null && isMultiple && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 backdrop-blur-sm">
          <div className="relative mx-4 w-full max-w-lg rounded-2xl border border-gray-200 bg-white shadow-2xl">
            {/* Header */}
            <div className="border-b border-gray-200 bg-gradient-to-r from-red-600 to-red-500 px-6 py-4 rounded-t-2xl">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-lg font-bold text-white">Editar Equipo #{editingEquipoIndex + 1}</h3>
                  <p className="text-sm text-red-100 mt-1">
                    {equiposData[editingEquipoIndex]?.equipo?.tipo.nombre || 'Equipo'}
                  </p>
                </div>
                <button
                  onClick={() => setEditingEquipoIndex(null)}
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-white/80 transition hover:bg-white/20 hover:text-white"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            {/* Content */}
            <div className="px-6 py-5 space-y-4">
              {/* Tipo de falla */}
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-2">
                  Tipo de Falla *
                </label>
                {loadingTipos ? (
                  <div className="text-center py-3">
                    <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-red-600 mx-auto" />
                  </div>
                ) : (
                  <select
                    value={equiposFallas[editingEquipoIndex]?.tipoFallaId || ''}
                    onChange={(e) => updateEquipoFalla(editingEquipoIndex, 'tipoFallaId', e.target.value ? parseInt(e.target.value) : null)}
                    required
                    disabled={!tipoReporte}
                    className="w-full rounded-xl border border-gray-300 px-4 py-2.5 text-sm focus:border-red-500 focus:outline-none focus:ring-2 focus:ring-red-500/20 disabled:bg-gray-100 disabled:text-gray-400"
                  >
                    <option value="">
                      {tipoReporte ? '-- Selecciona un tipo --' : '-- Elige primero Falla o Mantención --'}
                    </option>
                    {tiposFallaDisponibles.map((tipo) => (
                      <option key={tipo.id} value={tipo.id}>
                        {tipo.nombre}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {/* Descripción de la falla */}
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-2">
                  Descripción de la Falla *
                </label>
                <textarea
                  value={equiposFallas[editingEquipoIndex]?.descripcion || ''}
                  onChange={(e) => updateEquipoFalla(editingEquipoIndex, 'descripcion', e.target.value)}
                  placeholder="Describe detalladamente la falla de este equipo..."
                  rows={4}
                  required
                  className="w-full rounded-xl border border-gray-300 px-4 py-2.5 text-sm focus:border-red-500 focus:outline-none focus:ring-2 focus:ring-red-500/20 resize-none"
                />
              </div>
            </div>

            {/* Footer */}
            <div className="border-t border-gray-200 bg-gray-50 px-6 py-4 rounded-b-2xl">
              <div className="flex items-center justify-end gap-3">
                <button
                  onClick={() => setEditingEquipoIndex(null)}
                  className="inline-flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-4 py-2 text-sm font-semibold text-gray-700 transition hover:bg-gray-50"
                >
                  Cerrar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default ReporteFallaModal;
