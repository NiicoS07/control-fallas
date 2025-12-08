import React, { useState, useEffect } from 'react';
import { X, AlertCircle, Save, Plus, Trash2 } from 'lucide-react';
import { getApiUrl } from '../config/api';
import SelectEquipoMapModal from './SelectEquipoMapModal';

interface TipoFalla {
  id: number;
  nombre: string;
  descripcion: string;
}

interface Ticket {
  id: number;
  titulo: string;
  descripcion?: string | null;
  estado: string;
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
  userToken?: string;
}

interface ItemEquipoEdit {
  id: number;
  equipoId: number;
  tipoFallaId: number | null;
  descripcionFalla: string;
  isNew?: boolean; // Para identificar equipos recién agregados
}

function EditTicketModal({ ticket, onClose, onSuccess, userToken }: EditTicketModalProps) {
  const API_URL = getApiUrl();
  const [tiposFalla, setTiposFalla] = useState<TipoFalla[]>([]);
  const [loadingTipos, setLoadingTipos] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

  // Cargar tipos de falla
  useEffect(() => {
    async function fetchTiposFalla() {
      try {
        const response = await fetch(`${API_URL}/api/tipos-falla`);
        if (response.ok) {
          const data = await response.json();
          setTiposFalla(data);
        }
      } catch (err) {
        console.error('Error al cargar tipos de falla:', err);
      } finally {
        setLoadingTipos(false);
      }
    }

    fetchTiposFalla();
  }, [API_URL]);

  const updateItemEquipo = (index: number, field: keyof ItemEquipoEdit, value: any) => {
    setItemsEquipo(prev => {
      const updated = [...prev];
      updated[index] = { ...updated[index], [field]: value };
      return updated;
    });
  };

  // Add equipment to ticket from map selection
  const handleSelectEquipoFromMap = async (equipoId: number) => {
    // Fetch equipment data
    try {
      const headers: HeadersInit = {};
      if (userToken) {
        headers['Authorization'] = `Bearer ${userToken}`;
      }

      const response = await fetch(`${API_URL}/api/equipos/${equipoId}`, { headers });
      if (response.ok) {
        const equipoData = await response.json();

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
      }
    } catch (err) {
      console.error('Error al cargar equipo:', err);
    }
  };

  // Remove equipment from ticket
  const handleRemoveEquipo = (index: number) => {
    const item = itemsEquipo[index];

    if (!item.isNew) {
      // Track removed items to send to backend
      setRemovedItemIds(prev => [...prev, item.id]);
    }

    setItemsEquipo(prev => prev.filter((_, i) => i !== index));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    // Validar que haya al menos un título o descripción
    if (!titulo.trim() && !descripcionGeneral.trim()) {
      setError('Debes ingresar un título o descripción general');
      return;
    }

    setSubmitting(true);

    try {
      const headers: HeadersInit = {
        'Content-Type': 'application/json',
      };

      if (userToken) {
        headers['Authorization'] = `Bearer ${userToken}`;
      }

      // Separate new items and existing items
      const existingItems = itemsEquipo.filter(item => !item.isNew);
      const newItems = itemsEquipo.filter(item => item.isNew);

      // Endpoint para editar ticket
      const response = await fetch(`${API_URL}/api/tickets/${ticket.id}/editar`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({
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
        }),
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || 'Error al actualizar el ticket');
      }

      console.log('✅ Ticket actualizado correctamente');
      onSuccess();
      onClose();
    } catch (err: any) {
      console.error('Error al actualizar ticket:', err);
      setError(err.message || 'Error al actualizar el ticket');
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
                Descripción General (Opcional)
              </label>
              <textarea
                value={descripcionGeneral}
                onChange={(e) => setDescripcionGeneral(e.target.value)}
                disabled={submitting}
                rows={3}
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

              <div className="space-y-3">
                {itemsEquipo.map((item, index) => {
                  // For new items, get data from equiposPendingData
                  // For existing items, use ticket.itemsEquipo
                  let equipoNombre = 'Equipo';
                  let equipoMarca = '';
                  let equipoModelo = '';

                  if (item.isNew) {
                    // This is a newly added equipment
                    const pendingData = equiposPendingData.get(item.equipoId);
                    if (pendingData) {
                      equipoNombre = pendingData.tipo?.nombre || 'Nuevo Equipo';
                      equipoMarca = pendingData.marca?.nombre || '';
                      equipoModelo = pendingData.modelo?.nombre || '';
                    } else {
                      equipoNombre = 'Nuevo Equipo';
                    }
                  } else {
                    const equipoData = ticket.itemsEquipo?.find(e => e.id === item.id);
                    equipoNombre = equipoData?.equipo?.tipo?.nombre || 'Equipo';
                    equipoMarca = equipoData?.equipo?.marca?.nombre || '';
                    equipoModelo = equipoData?.equipo?.modelo?.nombre || '';
                  }

                  return (
                    <div
                      key={item.id}
                      className="rounded-xl border-2 border-gray-200 bg-gray-50 px-4 py-3 relative"
                    >
                      <div className="flex items-center justify-between gap-3 mb-3">
                        <div className="flex items-center gap-3">
                          <div className="h-8 w-8 rounded-lg bg-gradient-to-br from-blue-500 to-blue-600 flex items-center justify-center text-white font-bold text-sm">
                            {index + 1}
                          </div>
                          <div>
                            <p className="text-sm font-bold text-gray-800">
                              {equipoNombre}
                              {item.isNew && (
                                <span className="ml-2 text-[0.65rem] px-2 py-0.5 rounded-full bg-green-100 text-green-700 font-medium">
                                  NUEVO
                                </span>
                              )}
                            </p>
                            {equipoMarca && (
                              <p className="text-xs text-gray-500">
                                {equipoMarca} {equipoModelo || ''}
                              </p>
                            )}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveEquipo(index)}
                          disabled={submitting}
                          className="flex-shrink-0 p-1.5 rounded-lg text-red-600 hover:bg-red-100 transition disabled:opacity-50 disabled:cursor-not-allowed"
                          title="Quitar equipo"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>

                      {/* Tipo de falla */}
                      <div className="mb-3">
                        <label className="block text-xs font-semibold text-gray-700 mb-1.5">
                          Tipo de Falla
                        </label>
                        <select
                          value={item.tipoFallaId || ''}
                          onChange={(e) =>
                            updateItemEquipo(index, 'tipoFallaId', e.target.value ? parseInt(e.target.value) : null)
                          }
                          disabled={submitting || loadingTipos}
                          className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:bg-gray-100 disabled:cursor-not-allowed"
                        >
                          <option value="">Sin categoría específica</option>
                          {tiposFalla.map((tipo) => (
                            <option key={tipo.id} value={tipo.id}>
                              {tipo.nombre}
                            </option>
                          ))}
                        </select>
                      </div>

                      {/* Descripción de la falla */}
                      <div>
                        <label className="block text-xs font-semibold text-gray-700 mb-1.5">
                          Descripción de la Falla *
                        </label>
                        <textarea
                          value={item.descripcionFalla}
                          onChange={(e) => updateItemEquipo(index, 'descripcionFalla', e.target.value)}
                          disabled={submitting}
                          rows={2}
                          required
                          className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:bg-gray-100 disabled:cursor-not-allowed resize-none"
                          placeholder="Describe qué está fallando en este equipo..."
                        />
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
                disabled={submitting}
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
          excludeEquipoIds={itemsEquipo.map(item => item.equipoId)}
          userToken={userToken}
        />
      )}
    </div>
  );
}

export default EditTicketModal;
