import React, { useState, useEffect } from 'react';
import { X, AlertCircle, Send } from 'lucide-react';
import { getApiUrl } from '../config/api';
import { getRealtimeClient } from '../lib/realtime';

interface TipoFalla {
  id: number;
  nombre: string;
  descripcion: string;
}

interface Equipo {
  id: number;
  codigoQR?: string;
  tipo: { nombre: string };
  marca?: { nombre: string };
  modelo?: { nombre: string };
  rol?: 'ESTUDIANTE' | 'DOCENTE';
  estado: string;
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
  userToken?: string;
}

interface EquipoFalla {
  equipoId: number;
  tipoFallaId: number | null;
  descripcion: string;
}

function ReporteFallaModal({ slot, slots, onClose, onSuccess, userToken }: ReporteFallaModalProps) {
  const API_URL = getApiUrl();
  const [tiposFalla, setTiposFalla] = useState<TipoFalla[]>([]);
  const [loadingTipos, setLoadingTipos] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

  const equipo = slot?.equipo;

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
  }, []);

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

    if (isMultiple) {
      // Validar que al menos un equipo tenga descripción
      const hasDescripcion = equiposFallas.some(ef => ef.descripcion.trim());
      if (!hasDescripcion) {
        setError('Debes ingresar al menos una descripción de falla');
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

        const response = await fetch(`${API_URL}/api/tickets`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            equipos: equiposFallas.filter(ef => ef.descripcion.trim()),
            titulo: tituloTicket.trim() || undefined,
            descripcionGeneral: descripcionGeneral.trim() || undefined,
          }),
        });

        if (!response.ok) {
          const errorData = await response.json();
          const errorMsg = errorData.details
            ? `${errorData.error}: ${errorData.details}`
            : (errorData.error || 'Error al crear el reporte');
          throw new Error(errorMsg);
        }

        // Éxito! Emitir evento de actualización
        try {
          const realtimeClient = getRealtimeClient();
          realtimeClient.publish('equipos-updated', {
            type: 'ticket-created',
            timestamp: Date.now()
          });
          console.log('📢 Desktop: Evento publicado - ticket creado');
        } catch (e) {
          console.warn('No se pudo publicar evento:', e);
        }

        onSuccess();
        onClose();
      } catch (err: any) {
        console.error('Error al enviar reporte:', err);
        setError(err.message || 'Error al enviar el reporte');
      } finally {
        setSubmitting(false);
      }
    } else {
      // Modo individual (compatibilidad)
      if (!descripcion.trim()) {
        setError('Debes ingresar una descripción de la falla');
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

        const response = await fetch(`${API_URL}/api/tickets`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            equipos: [{
              equipoId: equipo!.id,
              tipoFallaId,
              descripcion: descripcion.trim(),
            }],
          }),
        });

        if (!response.ok) {
          const errorData = await response.json();
          const errorMsg = errorData.details
            ? `${errorData.error}: ${errorData.details}`
            : (errorData.error || 'Error al crear el reporte');
          throw new Error(errorMsg);
        }

        // Éxito! Emitir evento de actualización
        try {
          const realtimeClient = getRealtimeClient();
          realtimeClient.publish('equipos-updated', {
            type: 'ticket-created',
            timestamp: Date.now()
          });
          console.log('📢 Desktop: Evento publicado - ticket creado (individual)');
        } catch (e) {
          console.warn('No se pudo publicar evento:', e);
        }

        onSuccess();
        onClose();
      } catch (err: any) {
        console.error('Error al enviar reporte:', err);
        setError(err.message || 'Error al enviar el reporte');
      } finally {
        setSubmitting(false);
      }
    }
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
                {isMultiple ? `Reportar Fallas (${equiposData.length} equipos)` : 'Reportar Falla'}
              </h2>
              {!isMultiple && slot && (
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
          {isMultiple ? (
            <>
              {/* Información general del ticket */}
              <div className="bg-blue-50 rounded-lg p-3 sm:p-4 space-y-3 border border-blue-200">
                <h3 className="text-sm font-semibold text-blue-900">
                  Información General del Ticket
                </h3>
                <div>
                  <label className="block text-xs font-medium text-blue-800 mb-1">
                    Título (opcional)
                  </label>
                  <input
                    type="text"
                    value={tituloTicket}
                    onChange={(e) => setTituloTicket(e.target.value)}
                    placeholder="Ej: Fallas múltiples en Laboratorio 503"
                    className="w-full px-3 py-2 border border-blue-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-blue-800 mb-1">
                    Descripción General (opcional)
                  </label>
                  <textarea
                    value={descripcionGeneral}
                    onChange={(e) => setDescripcionGeneral(e.target.value)}
                    placeholder="Descripción general de las fallas reportadas..."
                    rows={2}
                    className="w-full px-3 py-2 border border-blue-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent text-sm resize-none"
                  />
                </div>
              </div>

              {/* Lista de equipos */}
              <div className="space-y-3">
                <h3 className="text-sm font-semibold text-gray-700">
                  Fallas por Equipo ({equiposData.length})
                </h3>
                <div className="space-y-3 max-h-96 overflow-y-auto pr-2">
                  {equiposData.map((s, index) => (
                    <div key={s.equipo!.id} className="bg-gray-50 rounded-lg p-3 border border-gray-200">
                      <div className="flex items-start justify-between mb-2">
                        <div className="text-xs">
                          <p className="font-semibold text-gray-900">{s.equipo!.tipo.nombre}</p>
                          <p className="text-gray-600">
                            {s.equipo!.marca?.nombre} {s.equipo!.modelo?.nombre}
                          </p>
                          <p className="text-gray-500">Posición ({s.x + 1}, {s.y + 1})</p>
                        </div>
                      </div>

                      {/* Tipo de falla */}
                      {loadingTipos ? (
                        <div className="text-center py-2">
                          <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-red-600 mx-auto" />
                        </div>
                      ) : (
                        <select
                          value={equiposFallas[index]?.tipoFallaId || ''}
                          onChange={(e) => updateEquipoFalla(index, 'tipoFallaId', e.target.value ? parseInt(e.target.value) : null)}
                          className="w-full px-2 py-1.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-red-500 focus:border-transparent text-xs mb-2"
                        >
                          <option value="">-- Tipo de falla (opcional) --</option>
                          {tiposFalla.map((tipo) => (
                            <option key={tipo.id} value={tipo.id}>
                              {tipo.nombre}
                            </option>
                          ))}
                        </select>
                      )}

                      {/* Descripción */}
                      <textarea
                        value={equiposFallas[index]?.descripcion || ''}
                        onChange={(e) => updateEquipoFalla(index, 'descripcion', e.target.value)}
                        placeholder="Describe la falla de este equipo..."
                        rows={2}
                        className="w-full px-2 py-1.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-red-500 focus:border-transparent text-xs resize-none"
                      />
                    </div>
                  ))}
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
                  Tipo de Falla (opcional)
                </label>
                {loadingTipos ? (
                  <div className="text-center py-3">
                    <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-red-600 mx-auto" />
                  </div>
                ) : (
                  <select
                    value={tipoFallaId || ''}
                    onChange={(e) => setTipoFallaId(e.target.value ? parseInt(e.target.value) : null)}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-red-500 focus:border-transparent text-sm"
                  >
                    <option value="">-- Selecciona un tipo --</option>
                    {tiposFalla.map((tipo) => (
                      <option key={tipo.id} value={tipo.id}>
                        {tipo.nombre}
                      </option>
                    ))}
                  </select>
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
              <p className="text-sm text-red-700">{error}</p>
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
                (isMultiple
                  ? !equiposFallas.some(ef => ef.descripcion.trim())
                  : !descripcion.trim())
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
                  {isMultiple ? 'Crear Ticket' : 'Reportar Falla'}
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default ReporteFallaModal;
