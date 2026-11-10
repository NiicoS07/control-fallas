import React, { useState, useEffect } from 'react';
import { X, AlertCircle, Save, Plus, Trash2, AlertTriangle, Cpu, Edit3 } from 'lucide-react';
import { invoke } from '../lib/ipc';
import SelectEquipoMapModal from './SelectEquipoMapModal';
import { describirErrorAccionTicket } from '../lib/ticketActionErrors';

interface TipoFalla {
  id: number;
  nombre: string;
  descripcion: string;
  // Las versiones de la API anteriores a RF039 no lo envían; se asume FALLA.
  tipoReporte?: 'FALLA' | 'MANTENCION';
}

interface Ticket {
  id: number;
  titulo: string;
  descripcion?: string | null;
  estado: string;
  // RF039. Un ticket servido por una API anterior no lo trae: se asume FALLA.
  // Incluye 'SOLICITUD' solo por compatibilidad de tipos con el Ticket de
  // MainScreen: este formulario nunca se abre para una solicitud (ver
  // esSolicitud en TicketDetailModal, que oculta el botón Editar).
  tipo?: 'FALLA' | 'MANTENCION' | 'SOLICITUD' | null;
  itemsEquipo?: Array<{
    id: number;
    equipoId: number;
    descripcionFalla?: string | null;
    tipoFallaId?: number | null;
    estado?: string;
    equipo?: {
      id: number;
      tipo?: { nombre: string; icono?: string };
      marca?: { nombre: string };
      modelo?: { nombre: string };
    };
    tipoFalla?: {
      id: number;
      nombre: string;
    };
  }>;
}

interface EditTicketModalProps {
  ticket: Ticket;
  onClose: () => void;
  onSuccess: () => void;
  onCancel?: (ticketId: number) => Promise<void>;
  laboratorioId?: number;
  tiposFallaCache?: TipoFalla[];
}

interface ItemEquipoEdit {
  id: number;
  equipoId: number;
  tipoFallaId: number | null;
  descripcionFalla: string;
  isNew?: boolean; // Para identificar equipos recién agregados
}

function EditTicketModal({ ticket, onClose, onSuccess, onCancel, laboratorioId, tiposFallaCache = [] }: EditTicketModalProps) {
  const [tiposFalla, setTiposFalla] = useState<TipoFalla[]>(tiposFallaCache);
  const [loadingTipos, setLoadingTipos] = useState(tiposFallaCache.length === 0);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  // Estado para modal de edición de equipo individual
  const [editingEquipoIndex, setEditingEquipoIndex] = useState<number | null>(null);

  // El tipo del reporte no se edita aquí, así que solo se ofrecen los tipos de
  // falla que le corresponden (RF018); asignar otro da 400 en la API.
  const tipoReporteTicket = ticket.tipo ?? 'FALLA';
  const tiposFallaDisponibles = tiposFalla.filter(
    (tipo) => (tipo.tipoReporte ?? 'FALLA') === tipoReporteTicket,
  );

  // El tipo que el item ya tiene guardado puede no estar en esa lista (un
  // ticket FALLA con un item de Mouse, que ahora es MANTENCION). Se muestra
  // igual, marcado como actual, para que el select no aparezca en blanco
  // ocultando un valor que sí existe. Reenviarlo no falla: la API solo valida
  // los tipos que cambian.
  const opcionesParaItem = (tipoFallaId: number | null) => {
    const actual = tipoFallaId
      ? tiposFalla.find((tipo) => tipo.id === tipoFallaId) ?? null
      : null;
    const yaEsta = actual && tiposFallaDisponibles.some((tipo) => tipo.id === actual.id);
    return [
      ...(actual && !yaEsta ? [{ ...actual, nombre: `${actual.nombre} (actual)` }] : []),
      ...tiposFallaDisponibles,
    ];
  };

  // Form state
  const [titulo, setTitulo] = useState(ticket.titulo || '');
  const [descripcionGeneral, setDescripcionGeneral] = useState(ticket.descripcion || '');
  const [itemsEquipo, setItemsEquipo] = useState<ItemEquipoEdit[]>(() => {
    return (ticket.itemsEquipo || []).map(item => ({
      id: item.id,
      equipoId: item.equipoId,
      tipoFallaId: item.tipoFallaId || null,
      descripcionFalla: item.descripcionFalla || '',
    }));
  });

  // State for map modal
  const [showMapModal, setShowMapModal] = useState(false);
  const [removedItemIds, setRemovedItemIds] = useState<number[]>([]);
  const [equiposPendingData, setEquiposPendingData] = useState<Map<number, any>>(new Map());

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

  const updateItemEquipo = (index: number, field: keyof ItemEquipoEdit, value: any) => {
    setItemsEquipo(prev => {
      const updated = [...prev];
      updated[index] = { ...updated[index], [field]: value };
      return updated;
    });
  };

  // Add equipment to ticket from map selection (single)
  const handleSelectEquipoFromMap = async (equipoId: number) => {
    // Fetch equipment data
    try {
      const equipoData = await invoke<any>('equipment.detail', { id: equipoId });

        const newItem: ItemEquipoEdit = {
          id: Date.now(), // Temporary ID for new items
          equipoId: equipoId,
          tipoFallaId: null,
          descripcionFalla: '',
          isNew: true,
        };

        setItemsEquipo(prev => [...prev, newItem]);

        // Store equipment data for display
        setEquiposPendingData(prev => new Map(prev).set(equipoId, equipoData));
    } catch (err) {
      console.error('Error al cargar equipo:', err);
    }
  };

  // Add multiple equipments to ticket from map selection
  const handleSelectMultipleEquipos = async (equipoIds: number[]) => {
    // Primero agregar los items inmediatamente sin datos (para que aparezcan al instante)
    const newItems: ItemEquipoEdit[] = equipoIds.map((equipoId) => ({
      id: Date.now() + equipoId, // Temporary ID for new items
      equipoId: equipoId,
      tipoFallaId: null,
      descripcionFalla: '',
      isNew: true,
    }));

    setItemsEquipo(prev => [...prev, ...newItems]);

    // Luego cargar los datos de los equipos en segundo plano
    try {
      // Cargar datos de todos los equipos seleccionados en paralelo
      const equiposDataPromises = equipoIds.map(async (equipoId) => {
        try {
          const equipoData = await invoke<any>('equipment.detail', { id: equipoId });
          return { equipoId, equipoData };
        } catch (err) {
          console.error(`Error al cargar equipo ${equipoId}:`, err);
        }
        return null;
      });

      const results = await Promise.all(equiposDataPromises);
      const validResults = results.filter(r => r !== null);

      // Store equipment data for display
      setEquiposPendingData(prev => {
        const newMap = new Map(prev);
        validResults.forEach(result => {
          if (result) {
            newMap.set(result.equipoId, result.equipoData);
          }
        });
        return newMap;
      });
    } catch (err) {
      console.error('Error al cargar equipos:', err);
    }
  };

  // Remove equipment from ticket
  const handleRemoveEquipo = (index: number) => {
    const item = itemsEquipo[index];

    // Si es el último equipo, mostrar modal de confirmación para cancelar ticket
    if (itemsEquipo.length === 1) {
      setShowCancelConfirm(true);
      return;
    }

    if (!item.isNew) {
      // Track removed items to send to backend
      setRemovedItemIds(prev => [...prev, item.id]);
    }

    setItemsEquipo(prev => prev.filter((_, i) => i !== index));
  };

  // Cancelar el ticket cuando se intenta eliminar el último equipo
  const handleCancelTicket = async () => {
    if (!onCancel) return;

    setCancelling(true);
    try {
      await onCancel(ticket.id);
      onClose();
    } catch (err: any) {
      console.error('Error al cancelar ticket:', err);
      setError(describirErrorAccionTicket(err));
    } finally {
      setCancelling(false);
      setShowCancelConfirm(false);
    }
  };

  // Validar si el formulario está completo
  const isFormValid = () => {
    // Descripción general es obligatoria
    const tieneDescripcionGeneral = descripcionGeneral.trim();

    // Todos los equipos deben tener tipo de falla y descripción
    const todosEquiposCompletos = itemsEquipo.every(item =>
      item.tipoFallaId && item.descripcionFalla.trim()
    );

    return tieneDescripcionGeneral && todosEquiposCompletos;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      // Separate new items and existing items
      const existingItems = itemsEquipo.filter(item => !item.isNew);
      const newItems = itemsEquipo.filter(item => item.isNew);

      // Endpoint para editar ticket
      await invoke('ticket.edit', { id: ticket.id, body: {
          titulo: titulo.trim() || undefined,
          descripcion: descripcionGeneral.trim() || undefined,
          itemsEquipo: existingItems.map(item => ({
            id: item.id,
            tipoFallaId: item.tipoFallaId,
            descripcionFalla: item.descripcionFalla.trim(),
          })),
          // Send new equipment to be added
          equiposAAgregar: newItems.map(item => ({
            equipoId: item.equipoId,
            tipoFallaId: item.tipoFallaId,
            descripcionFalla: item.descripcionFalla.trim(),
          })),
          // Send IDs of removed equipment
          itemsARemover: removedItemIds,
        } });

      console.log('✅ Ticket actualizado correctamente');
      onSuccess();
      onClose();
    } catch (err: any) {
      console.error('Error al actualizar ticket:', err);
      setError(describirErrorAccionTicket(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm">
      <div className="relative mx-4 w-full max-w-3xl max-h-[90vh] overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="sticky top-0 z-10 border-b border-gray-200 bg-gradient-to-r from-blue-600 to-blue-500 px-6 py-4">
          <div className="flex items-start justify-between gap-4">
            <div className="flex-1">
              <h2 className="text-xl font-bold text-white">Editar Ticket #{ticket.id}</h2>
              <p className="mt-1 text-sm text-blue-100">
                Modifica el título, descripción o detalles de las fallas reportadas
              </p>
            </div>
            <button
              onClick={onClose}
              disabled={submitting}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-white/80 transition hover:bg-white/20 hover:text-white disabled:opacity-50"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Content */}
        <form onSubmit={handleSubmit} className="flex flex-col max-h-[calc(90vh-180px)]">
          <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
            {/* Error message */}
            {error && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 flex items-start gap-2">
                <AlertCircle className="h-5 w-5 text-red-600 flex-shrink-0 mt-0.5" />
                <p className="text-sm font-medium text-red-700">{error}</p>
              </div>
            )}

            {/* Título del ticket */}
            <div>
              <label className="block text-sm font-semibold text-gray-700 mb-2">
                Título del Ticket
              </label>
              <input
                type="text"
                value={titulo}
                onChange={(e) => setTitulo(e.target.value)}
                disabled={submitting}
                className="w-full rounded-xl border border-gray-300 px-4 py-2.5 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:bg-gray-100 disabled:cursor-not-allowed"
                placeholder="Ej: Problemas con múltiples equipos"
              />
            </div>

            {/* Descripción general */}
            <div>
              <label className="block text-sm font-semibold text-gray-700 mb-2">
                Descripción General *
              </label>
              <textarea
                value={descripcionGeneral}
                onChange={(e) => setDescripcionGeneral(e.target.value)}
                disabled={submitting}
                rows={3}
                required
                className="w-full rounded-xl border border-gray-300 px-4 py-2.5 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:bg-gray-100 disabled:cursor-not-allowed resize-none"
                placeholder="Notas adicionales sobre el ticket..."
              />
            </div>

            {/* Equipos individuales */}
            <div>
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-semibold text-gray-700">
                  Equipos Reportados ({itemsEquipo.length})
                </h3>
                <button
                  type="button"
                  onClick={() => setShowMapModal(true)}
                  disabled={submitting}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-blue-500 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Agregar Equipo desde Mapa
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-4 pb-2 pl-4 pr-2">
                {itemsEquipo.map((item, index) => {
                  // For new items, get data from equiposPendingData
                  // For existing items, use ticket.itemsEquipo
                  let equipoNombre = 'Equipo';
                  let equipoMarca = '';
                  let equipoModelo = '';
                  let equipoIdentificador = '';

                  if (item.isNew) {
                    // This is a newly added equipment
                    const pendingData = equiposPendingData.get(item.equipoId);
                    if (pendingData) {
                      equipoNombre = pendingData.tipo?.nombre || 'Cargando...';
                      equipoMarca = pendingData.marca?.nombre || '';
                      equipoModelo = pendingData.modelo?.nombre || '';
                      equipoIdentificador = pendingData.identificador || '';
                    } else {
                      equipoNombre = 'Cargando...';
                    }
                  } else {
                    const equipoData = ticket.itemsEquipo?.find(e => e.id === item.id);
                    equipoNombre = equipoData?.equipo?.tipo?.nombre || 'Equipo';
                    equipoMarca = equipoData?.equipo?.marca?.nombre || '';
                    equipoModelo = equipoData?.equipo?.modelo?.nombre || '';
                    equipoIdentificador = (equipoData?.equipo as any)?.identificador || '';
                  }

                  const tipoFalla = tiposFalla.find(t => t.id === item.tipoFallaId);
                  const isComplete = item.tipoFallaId && item.descripcionFalla.trim();

                  return (
                    <div
                      key={item.id}
                      onClick={() => setEditingEquipoIndex(index)}
                      className={`relative bg-gradient-to-br from-white to-gray-50 border-2 rounded-xl p-4 transition-all cursor-pointer group ${
                        isComplete
                          ? 'border-green-300 hover:border-green-400 hover:shadow-md'
                          : 'border-gray-200 hover:border-blue-400 hover:shadow-md'
                      }`}
                    >
                      {/* Badge de número */}
                      <div className="absolute -top-4 -left-4 flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-br from-blue-500 to-blue-600 text-xs font-bold text-white shadow-lg border-2 border-white">
                        {index + 1}
                      </div>

                      {/* Badge NUEVO */}
                      {item.isNew && (
                        <div className="absolute -top-3 -right-3">
                          <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold shadow-md bg-green-100 text-green-700 border border-green-200">
                            NUEVO
                          </span>
                        </div>
                      )}

                      {/* Botón eliminar */}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleRemoveEquipo(index);
                        }}
                        disabled={submitting}
                        className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity p-1.5 rounded-lg text-red-600 hover:bg-red-100 disabled:opacity-50 disabled:cursor-not-allowed"
                        title="Quitar equipo"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>

                      {/* Contenido del card */}
                      <div className="mt-3">
                        {/* Icono y nombre del equipo */}
                        <div className="flex items-start gap-3 mb-3">
                          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-gradient-to-br from-blue-100 to-blue-50 text-blue-600 group-hover:from-blue-200 group-hover:to-blue-100 transition-colors">
                            <Cpu className="h-5 w-5" />
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-bold text-gray-900 truncate">
                              {equipoNombre}
                            </p>
                            {equipoIdentificador && (
                              <p className="text-xs text-gray-500 font-mono mt-0.5">
                                ID: {equipoIdentificador}
                              </p>
                            )}
                          </div>
                        </div>

                        {/* Información adicional */}
                        <div className="space-y-2">
                          {equipoMarca && (
                            <div className="flex items-center gap-2 text-xs text-gray-600">
                              <span className="font-medium">Marca:</span>
                              <span>{equipoMarca} {equipoModelo || ''}</span>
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
                            <Edit3 className="h-3 w-3 text-gray-400 group-hover:text-blue-500 transition-colors" />
                          </div>
                          {item.descripcionFalla ? (
                            <p className="text-sm text-gray-700 leading-relaxed line-clamp-2">
                              {item.descripcionFalla}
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
            </div>
          </div>

          {/* Footer */}
          <div className="sticky bottom-0 border-t border-gray-200 bg-white px-6 py-4">
            <div className="flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={onClose}
                disabled={submitting}
                className="inline-flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-4 py-2 text-sm font-semibold text-gray-700 transition hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={submitting || !isFormValid()}
                className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-blue-500 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Save className="h-4 w-4" />
                {submitting ? 'Guardando...' : 'Guardar Cambios'}
              </button>
            </div>
          </div>
        </form>
      </div>

      {/* Map Modal for selecting equipment */}
      {showMapModal && (
        <SelectEquipoMapModal
          onClose={() => setShowMapModal(false)}
          onSelectEquipo={handleSelectEquipoFromMap}
          onSelectMultipleEquipos={handleSelectMultipleEquipos}
          excludeEquipoIds={itemsEquipo.map(item => item.equipoId)}
          laboratorioId={laboratorioId}
          multipleSelection={true}
        />
      )}

      {/* Modal de edición de equipo individual */}
      {editingEquipoIndex !== null && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 backdrop-blur-sm">
          <div className="relative mx-4 w-full max-w-lg rounded-2xl border border-gray-200 bg-white shadow-2xl">
            {/* Header */}
            <div className="border-b border-gray-200 bg-gradient-to-r from-blue-600 to-blue-500 px-6 py-4 rounded-t-2xl">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-lg font-bold text-white">Editar Equipo #{editingEquipoIndex + 1}</h3>
                  <p className="text-sm text-blue-100 mt-1">
                    {(() => {
                      const item = itemsEquipo[editingEquipoIndex];
                      if (item.isNew) {
                        const pendingData = equiposPendingData.get(item.equipoId);
                        return pendingData?.tipo?.nombre || 'Cargando...';
                      } else {
                        const equipoData = ticket.itemsEquipo?.find(e => e.id === item.id);
                        return equipoData?.equipo?.tipo?.nombre || 'Equipo';
                      }
                    })()}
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
                <select
                  value={itemsEquipo[editingEquipoIndex].tipoFallaId || ''}
                  onChange={(e) =>
                    updateItemEquipo(editingEquipoIndex, 'tipoFallaId', e.target.value ? parseInt(e.target.value) : null)
                  }
                  disabled={loadingTipos}
                  className="w-full rounded-xl border border-gray-300 px-4 py-2.5 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:bg-gray-100 disabled:cursor-not-allowed"
                >
                  <option value="">-- Selecciona un tipo --</option>
                  {opcionesParaItem(itemsEquipo[editingEquipoIndex].tipoFallaId).map((tipo) => (
                    <option key={tipo.id} value={tipo.id}>
                      {tipo.nombre}
                    </option>
                  ))}
                </select>
              </div>

              {/* Descripción de la falla */}
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-2">
                  Descripción de la Falla *
                </label>
                <textarea
                  value={itemsEquipo[editingEquipoIndex].descripcionFalla}
                  onChange={(e) => updateItemEquipo(editingEquipoIndex, 'descripcionFalla', e.target.value)}
                  rows={4}
                  required
                  className="w-full rounded-xl border border-gray-300 px-4 py-2.5 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 resize-none"
                  placeholder="Describe qué está fallando en este equipo..."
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

      {/* Modal de confirmación para cancelar ticket */}
      {showCancelConfirm && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 backdrop-blur-sm">
          <div className="relative mx-4 w-full max-w-md rounded-2xl border border-gray-200 bg-white shadow-2xl">
            {/* Header */}
            <div className="border-b border-gray-200 bg-gradient-to-r from-orange-600 to-orange-500 px-6 py-4 rounded-t-2xl">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-white/20">
                  <AlertTriangle className="h-6 w-6 text-white" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-white">Último Equipo del Ticket</h3>
                  <p className="text-sm text-orange-100">Se requiere confirmación</p>
                </div>
              </div>
            </div>

            {/* Content */}
            <div className="px-6 py-5">
              <p className="text-sm text-gray-700 leading-relaxed">
                Este es el <span className="font-bold">último equipo</span> del ticket.
              </p>
              <p className="text-sm text-gray-700 leading-relaxed mt-2">
                Si lo eliminas, el ticket quedará sin equipos.
              </p>
              <p className="text-sm font-semibold text-gray-900 mt-4">
                ¿Deseas cancelar el ticket completo?
              </p>
            </div>

            {/* Footer */}
            <div className="border-t border-gray-200 bg-gray-50 px-6 py-4 rounded-b-2xl">
              <div className="flex items-center justify-end gap-3">
                <button
                  onClick={() => setShowCancelConfirm(false)}
                  disabled={cancelling}
                  className="inline-flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-4 py-2 text-sm font-semibold text-gray-700 transition hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  No, mantener ticket
                </button>
                <button
                  onClick={handleCancelTicket}
                  disabled={cancelling}
                  className="inline-flex items-center gap-2 rounded-xl bg-red-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-red-500 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <AlertTriangle className="h-4 w-4" />
                  {cancelling ? 'Cancelando...' : 'Sí, cancelar ticket'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default EditTicketModal;
