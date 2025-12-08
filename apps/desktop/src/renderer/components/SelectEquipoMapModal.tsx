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
  excludeEquipoIds: number[]; // IDs de equipos que ya están en el ticket
  userToken?: string;
}

function SelectEquipoMapModal({
  onClose,
  onSelectEquipo,
  excludeEquipoIds,
  userToken,
}: SelectEquipoMapModalProps) {
  const API_URL = getApiUrl();
  const [laboratorios, setLaboratorios] = useState<Laboratorio[]>([]);
  const [selectedLabId, setSelectedLabId] = useState<number | null>(null);
  const [layout, setLayout] = useState<Slot[][] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Cargar laboratorios al montar
  useEffect(() => {
    async function fetchLaboratorios() {
      try {
        const headers: HeadersInit = {};
        if (userToken) {
          headers['Authorization'] = `Bearer ${userToken}`;
        }

        const response = await fetch(`${API_URL}/api/laboratorios`, { headers });
        if (response.ok) {
          const data = await response.json();
          setLaboratorios(data);

          // Seleccionar el primer laboratorio por defecto
          if (data.length > 0) {
            setSelectedLabId(data[0].id);
          }
        } else {
          setError('No se pudieron cargar los laboratorios');
        }
      } catch (err) {
        console.error('Error al cargar laboratorios:', err);
        setError('Error al cargar laboratorios');
      } finally {
        setLoading(false);
      }
    }

    fetchLaboratorios();
  }, [API_URL, userToken]);

  // Cargar layout cuando cambia el laboratorio seleccionado
  useEffect(() => {
    if (!selectedLabId) {
      setLayout(null);
      return;
    }

    const lab = laboratorios.find((l) => l.id === selectedLabId);
    if (!lab) return;

    async function fetchLayout() {
      try {
        const headers: HeadersInit = {};
        if (userToken) {
          headers['Authorization'] = `Bearer ${userToken}`;
        }

        const response = await fetch(
          `${API_URL}/api/laboratorios/${selectedLabId}`,
          { headers }
        );

        if (response.ok) {
          const data = await response.json();
          if (data.layoutJson) {
            setLayout(data.layoutJson);
          } else {
            setLayout(null);
          }
        }
      } catch (err) {
        console.error('Error al cargar layout:', err);
      }
    }

    fetchLayout();
  }, [selectedLabId, laboratorios, API_URL, userToken]);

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
      onSelectEquipo(slot.equipoId!);
      onClose();
    }
  };

  const selectedLab = laboratorios.find((l) => l.id === selectedLabId);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm">
      <div className="relative mx-4 w-full max-w-6xl max-h-[90vh] overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="sticky top-0 z-10 border-b border-gray-200 bg-gradient-to-r from-blue-600 to-blue-500 px-6 py-4">
          <div className="flex items-start justify-between gap-4">
            <div className="flex-1">
              <h2 className="text-xl font-bold text-white flex items-center gap-2">
                <MapPin className="h-5 w-5" />
                Seleccionar Equipo desde el Mapa
              </h2>
              <p className="mt-1 text-sm text-blue-100">
                Haz clic en un equipo para agregarlo al ticket (solo equipos en estado OK)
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
              <p className="text-gray-600">Cargando laboratorios...</p>
            </div>
          ) : error ? (
            <div className="flex-1 flex items-center justify-center py-12">
              <p className="text-red-600">{error}</p>
            </div>
          ) : (
            <>
              {/* Lab selector */}
              <div className="px-6 py-4 border-b border-gray-200 bg-gray-50">
                <label className="block text-sm font-semibold text-gray-700 mb-2">
                  Selecciona un Laboratorio
                </label>
                <div className="flex flex-wrap gap-2">
                  {laboratorios.map((lab) => (
                    <button
                      key={lab.id}
                      onClick={() => setSelectedLabId(lab.id)}
                      className={`px-4 py-2 rounded-lg text-sm font-semibold transition ${
                        selectedLabId === lab.id
                          ? 'bg-blue-600 text-white shadow-md'
                          : 'bg-white text-gray-700 border border-gray-300 hover:bg-gray-100'
                      }`}
                    >
                      {lab.nombre}
                      {lab.numero && ` - ${lab.numero}`}
                    </button>
                  ))}
                </div>
              </div>

              {/* Map view */}
              <div className="flex-1 overflow-y-auto px-6 py-4">
                {layout ? (
                  <div className="flex flex-col items-center">
                    <div className="mb-4 text-center">
                      <h3 className="text-lg font-bold text-gray-800">
                        {selectedLab?.nombre}
                        {selectedLab?.numero && ` - ${selectedLab.numero}`}
                      </h3>
                      <p className="text-sm text-gray-600 mt-1">
                        Selecciona un equipo en estado OK para agregarlo
                      </p>
                    </div>
                    <LabMapView
                      layout={layout}
                      onSlotClick={handleSlotClick}
                      selectionMode={true}
                    />
                  </div>
                ) : (
                  <div className="flex items-center justify-center py-12">
                    <p className="text-gray-500">
                      {selectedLabId
                        ? 'No hay mapa configurado para este laboratorio'
                        : 'Selecciona un laboratorio'}
                    </p>
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="sticky bottom-0 border-t border-gray-200 bg-white px-6 py-4">
          <div className="flex items-center justify-between">
            <p className="text-xs text-gray-600">
              💡 Solo puedes seleccionar equipos en estado OK que no estén ya en el ticket
            </p>
            <button
              onClick={onClose}
              className="inline-flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-4 py-2 text-sm font-semibold text-gray-700 transition hover:bg-gray-50"
            >
              Cancelar
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default SelectEquipoMapModal;
