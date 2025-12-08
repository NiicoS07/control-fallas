import React, { useState, useEffect } from 'react';
import { X, MapPin, Check } from 'lucide-react';
import { getApiUrl } from '../config/api';
import LabMapView from './LabMapView';

type SlotType = 'ESTUDIANTE' | 'DOCENTE' | 'PROYECTOR' | 'PASILLO' | 'BLOQUEADO' | 'VACIO';
type EstadoOperativo = 'ACTIVO' | 'INACTIVO' | 'DADO_BAJA';
type EstadoTecnico = 'OK' | 'FALLA_REPORTADA' | 'EN_REPARACION' | 'REPARADO';

interface Equipo {
  id: number;
  codigoQR?: string;
  tipo: { nombre: string; icono: string };
  marca?: { nombre: string };
  modelo?: { nombre: string };
  rol?: 'ESTUDIANTE' | 'DOCENTE';
  estadoOperativo: EstadoOperativo;
  estadoTecnico: EstadoTecnico;
  credencialDocente?: {
    id: string;
    username: string;
  };
}

interface Slot {
  id: string;
  x: number;
  y: number;
  type: SlotType;
  label?: string;
  equipoId?: number;
  equipo?: Equipo;
}

interface Laboratorio {
  id: number;
  nombre: string;
  numero?: string;
  layoutJson?: any[][];
  piso?: {
    id: number;
    nombre: string;
  };
}

interface SelectEquipoMapModalProps {
  onClose: () => void;
  onSelectEquipo: (equipoId: number) => void;
  onSelectMultipleEquipos?: (equipoIds: number[]) => void; // Para selección múltiple
  excludeEquipoIds: number[]; // IDs de equipos que ya están en el ticket
  userToken?: string;
  laboratorioId?: number; // ID del laboratorio del usuario
  multipleSelection?: boolean; // Habilitar selección múltiple
}

function SelectEquipoMapModal({
  onClose,
  onSelectEquipo,
  onSelectMultipleEquipos,
  excludeEquipoIds,
  userToken,
  laboratorioId,
  multipleSelection = false,
}: SelectEquipoMapModalProps) {
  const API_URL = getApiUrl();
  const [laboratorio, setLaboratorio] = useState<Laboratorio | null>(null);
  const [layout, setLayout] = useState<Slot[][] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedEquipoIds, setSelectedEquipoIds] = useState<number[]>([]);

  // Cargar el laboratorio del usuario al montar
  useEffect(() => {
    async function fetchLaboratorio() {
      if (!laboratorioId) {
        setError('No se especificó un laboratorio');
        setLoading(false);
        return;
      }

      try {
        const headers: HeadersInit = {};
        if (userToken) {
          headers['Authorization'] = `Bearer ${userToken}`;
        }

        const response = await fetch(
          `${API_URL}/api/laboratorios/${laboratorioId}`,
          { headers }
        );

        if (response.ok) {
          const data = await response.json();
          setLaboratorio(data);

          if (data.layoutJson) {
            setLayout(data.layoutJson);
          } else {
            setLayout(null);
          }
        } else {
          setError('No se pudo cargar el laboratorio');
        }
      } catch (err) {
        console.error('Error al cargar laboratorio:', err);
        setError('Error al cargar el laboratorio');
      } finally {
        setLoading(false);
      }
    }

    fetchLaboratorio();
  }, [API_URL, userToken, laboratorioId]);

  const handleSlotClick = (slot: Slot) => {
    // Solo permitir seleccionar equipos que:
    // 1. Existan
    // 2. Estén en estado OK
    // 3. No estén ya en el ticket
    if (
      slot.equipo &&
      slot.equipo.estadoTecnico === 'OK' &&
      slot.equipo.estadoOperativo === 'ACTIVO' &&
      !excludeEquipoIds.includes(slot.equipoId!)
    ) {
      if (multipleSelection) {
        // Modo selección múltiple: toggle selección
        setSelectedEquipoIds(prev => {
          if (prev.includes(slot.equipoId!)) {
            return prev.filter(id => id !== slot.equipoId!);
          } else {
            return [...prev, slot.equipoId!];
          }
        });
      } else {
        // Modo selección simple: cerrar inmediatamente
        onSelectEquipo(slot.equipoId!);
        onClose();
      }
    }
  };

  const handleAddSelectedEquipos = () => {
    if (onSelectMultipleEquipos && selectedEquipoIds.length > 0) {
      onSelectMultipleEquipos(selectedEquipoIds);
      onClose();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm">
      <div className="relative mx-4 w-full max-w-6xl max-h-[90vh] overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="sticky top-0 z-10 border-b border-gray-200 bg-gradient-to-r from-blue-600 to-blue-500 px-6 py-4">
          <div className="flex items-start justify-between gap-4">
            <div className="flex-1">
              <h2 className="text-xl font-bold text-white flex items-center gap-2">
                <MapPin className="h-5 w-5" />
                {laboratorio ? laboratorio.nombre : 'Seleccionar Equipo'}
                {laboratorio?.numero && ` - ${laboratorio.numero}`}
                {multipleSelection && selectedEquipoIds.length > 0 && (
                  <span className="text-sm font-semibold px-2.5 py-0.5 rounded-full bg-white/20">
                    {selectedEquipoIds.length} seleccionado{selectedEquipoIds.length !== 1 ? 's' : ''}
                  </span>
                )}
              </h2>
              <p className="mt-1 text-sm text-blue-100">
                {multipleSelection
                  ? 'Haz clic en los equipos para seleccionarlos (solo equipos en estado OK)'
                  : 'Haz clic en un equipo para agregarlo al ticket (solo equipos en estado OK)'
                }
              </p>
            </div>
            <button
              onClick={onClose}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-white/80 transition hover:bg-white/20 hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="flex flex-col max-h-[calc(90vh-180px)]">
          {loading ? (
            <div className="flex-1 flex items-center justify-center py-12">
              <p className="text-gray-600">Cargando mapa del laboratorio...</p>
            </div>
          ) : error ? (
            <div className="flex-1 flex items-center justify-center py-12">
              <p className="text-red-600">{error}</p>
            </div>
          ) : layout ? (
            <div className="flex-1 overflow-y-auto px-6 py-4">
              <div className="flex flex-col items-center">
                <div className="mb-4 text-center">
                  <p className="text-sm text-gray-600">
                    Selecciona un equipo en estado OK para agregarlo al ticket
                  </p>
                </div>
                <LabMapView
                  layout={layout}
                  onSlotClick={handleSlotClick}
                  selectionMode={true}
                  selectedEquipoIds={multipleSelection ? selectedEquipoIds : undefined}
                />
              </div>
            </div>
          ) : (
            <div className="flex-1 flex items-center justify-center py-12">
              <p className="text-gray-500">No hay mapa configurado para este laboratorio</p>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="sticky bottom-0 border-t border-gray-200 bg-white px-6 py-4">
          <div className="flex items-center justify-between">
            <p className="text-xs text-gray-600">
              💡 Solo puedes seleccionar equipos en estado OK que no estén ya en el ticket
            </p>
            <div className="flex items-center gap-3">
              <button
                onClick={onClose}
                className="inline-flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-4 py-2 text-sm font-semibold text-gray-700 transition hover:bg-gray-50"
              >
                Cancelar
              </button>
              {multipleSelection && (
                <button
                  onClick={handleAddSelectedEquipos}
                  disabled={selectedEquipoIds.length === 0}
                  className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-blue-500 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Check className="h-4 w-4" />
                  Agregar {selectedEquipoIds.length > 0 ? `(${selectedEquipoIds.length})` : ''}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default SelectEquipoMapModal;
