import React, { useEffect, useState, useCallback, useRef } from 'react';
import LabMapView from '../components/LabMapView';
import ReporteFallaModal from '../components/ReporteFallaModal';
import { MapPin, AlertCircle, CheckSquare, Square, FileText, X } from 'lucide-react';
import { getApiUrl } from '../config/api';
import { getRealtimeClient } from '../lib/realtime';

interface MainScreenProps {
  user: {
    id: string;
    username?: string;
    email?: string;
    name?: string;
    descripcion?: string;
    rol?: string;
    type?: string;
    token?: string;
    equiposAsignados?: any[];
  };
  onLogout: () => void;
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

function MainScreen({ user, onLogout }: MainScreenProps) {
  console.log('🏠 MainScreen render - user:', user?.id);

  const API_URL = getApiUrl();
  const [laboratorio, setLaboratorio] = useState<Laboratorio | null>(null);
  const [loadingLab, setLoadingLab] = useState(true);
  const [errorLab, setErrorLab] = useState<string | null>(null);
  const [currentEquipoId, setCurrentEquipoId] = useState<number | null>(null);
  const [selectedSlot, setSelectedSlot] = useState<any | null>(null); // Para el modal de reporte individual
  const [selectedSlots, setSelectedSlots] = useState<any[]>([]); // Para el modal de reporte múltiple

  // Estados para selección múltiple
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedEquipos, setSelectedEquipos] = useState<number[]>([]);

  // Crear refs para user y API_URL para evitar recrear fetchLaboratorio
  const userRef = useRef(user);
  const apiUrlRef = useRef(API_URL);

  useEffect(() => {
    userRef.current = user;
    apiUrlRef.current = API_URL;
  }, [user, API_URL]);

  const fetchLaboratorio = useCallback(async () => {
    try {
      const currentUser = userRef.current;
      const currentApiUrl = apiUrlRef.current;

      // Verificar si el usuario tiene equipos asignados
      if (!currentUser.equiposAsignados || currentUser.equiposAsignados.length === 0) {
        setErrorLab('No tienes equipos asignados. Contacta al administrador.');
        setLoadingLab(false);
        return;
      }

      // Obtener el primer equipo asignado
      const primerEquipo = currentUser.equiposAsignados[0];
      setCurrentEquipoId(primerEquipo.id);

      // Verificar que tenga laboratorio asignado
      if (!primerEquipo.laboratorio || !primerEquipo.laboratorio.id) {
        setErrorLab('El equipo no tiene un laboratorio asignado.');
        setLoadingLab(false);
        return;
      }

      const labId = primerEquipo.laboratorio.id;

      // Obtener el laboratorio con el layout completo
      const headers: HeadersInit = {
        'Content-Type': 'application/json',
      };

      // Agregar token si está disponible
      if (currentUser.token) {
        headers['Authorization'] = `Bearer ${currentUser.token}`;
      }

      const response = await fetch(`${currentApiUrl}/api/laboratorios/desktop/${labId}`, {
        cache: 'no-store',
        headers,
      });

      if (!response.ok) {
        throw new Error('Error al obtener el laboratorio');
      }

      const data = await response.json();
      setLaboratorio(data);
    } catch (error: any) {
      console.error('Error al cargar laboratorio:', error);
      setErrorLab(error.message || 'Error al cargar el laboratorio');
    } finally {
      setLoadingLab(false);
    }
  }, []); // Sin dependencias - usa refs en su lugar

  // Cargar laboratorio inicialmente - SOLO UNA VEZ
  useEffect(() => {
    fetchLaboratorio();
  }, []); // Solo al montar

  // Configurar cliente de tiempo real (Firebase o BroadcastChannel) - SOLO UNA VEZ
  useEffect(() => {
    console.log('🔥 useEffect de Firebase ejecutándose...');
    const realtimeClient = getRealtimeClient();
    console.log('📡 Desktop: Configurando listeners de tiempo real...');

    // Suscribirse a eventos de actualización
    const unsubscribe = realtimeClient.subscribe('equipos-updated', (data) => {
      console.log('🔔 Desktop: Evento recibido:', data);
      // Recargar el laboratorio cuando hay cambios
      fetchLaboratorio();
    });

    // Limpieza al desmontar el componente
    return () => {
      console.log('📡 Desktop: Limpiando listeners... (componente desmontándose)');
      unsubscribe();
    };
  }, [fetchLaboratorio]); // fetchLaboratorio nunca cambia porque no tiene dependencias

  function handleSlotClick(slot: any) {
    if (slot.equipo) {
      if (selectionMode) {
        // Modo selección múltiple: agregar/quitar de la lista
        const equipoId = slot.equipo.id;
        setSelectedEquipos(prev =>
          prev.includes(equipoId)
            ? prev.filter(id => id !== equipoId)
            : [...prev, equipoId]
        );
      } else {
        // Modo normal: abrir modal de reporte de falla individual
        console.log('Equipo seleccionado:', slot.equipo);
        setSelectedSlot(slot);
      }
    }
  }

  function toggleSelectionMode() {
    setSelectionMode(!selectionMode);
    // Limpiar selección al cambiar de modo
    if (!selectionMode) {
      setSelectedEquipos([]);
    }
  }

  function clearSelection() {
    setSelectedEquipos([]);
  }

  function openMultiReportModal() {
    if (selectedEquipos.length > 0) {
      // Buscar los slots correspondientes a los equipos seleccionados
      const equiposSeleccionados = selectedEquipos.map(equipoId => {
        for (const row of laboratorio?.layoutJson || []) {
          for (const slot of row) {
            if (slot.equipo?.id === equipoId) {
              return slot;
            }
          }
        }
        return null;
      }).filter(Boolean);

      // Abrir modal con los equipos seleccionados
      setSelectedSlots(equiposSeleccionados);
    }
  }

  function handleCloseModal() {
    setSelectedSlot(null);
    setSelectedSlots([]);
  }

  function handleReporteSuccess() {
    // Recargar el laboratorio para actualizar el estado
    setLoadingLab(true);
    setSelectedSlot(null);
    setSelectedSlots([]);
    setSelectedEquipos([]);
    setSelectionMode(false);
    fetchLaboratorio();
  }

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <header
        className="flex items-center justify-between px-6 py-4 bg-white shadow"
        style={{ borderBottom: '1px solid #e5e7eb' }}
      >
        <div className="flex items-center gap-4">
          <div
            className="flex items-center justify-center"
            style={{
              width: '32px',
              height: '32px',
              backgroundColor: '#dc2626',
              borderRadius: '6px',
            }}
          >
            <span className="text-white font-bold">I</span>
          </div>
          <div>
            <h1 className="text-xl font-semibold text-gray-900">
              Control de Fallas
            </h1>
            <p className="text-sm text-gray-600">Aplicación de Escritorio</p>
          </div>
        </div>

        <div className="flex items-center gap-4">
          <div className="text-right">
            <p className="text-sm font-medium text-gray-900">
              {user.name || user.username || 'Usuario'}
            </p>
            <p className="text-xs text-gray-600">
              {user.email || user.descripcion || user.username || ''}
            </p>
          </div>
          <button
            onClick={onLogout}
            className="btn btn-primary"
            style={{ fontSize: '0.875rem', padding: '0.5rem 1rem' }}
          >
            Cerrar Sesión
          </button>
        </div>
      </header>

      {/* Main content */}
      <main className="flex-1 p-3 sm:p-4 md:p-6 bg-slate-100" style={{ overflowY: 'auto' }}>

        {/* Información del laboratorio */}
        {loadingLab ? (
          <div className="bg-white rounded-lg shadow p-6 mb-6">
            <div className="flex items-center justify-center h-32">
              <div className="flex flex-col items-center gap-3">
                <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-red-600" />
                <p className="text-sm text-gray-600">Cargando laboratorio...</p>
              </div>
            </div>
          </div>
        ) : errorLab ? (
          <div className="bg-white rounded-lg shadow p-6 mb-6">
            <div className="flex items-start gap-3 p-4 bg-red-50 border border-red-200 rounded-lg">
              <AlertCircle className="w-5 h-5 text-red-600 flex-shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-semibold text-red-800 mb-1">Error al cargar laboratorio</p>
                <p className="text-sm text-red-700">{errorLab}</p>
              </div>
            </div>
          </div>
        ) : laboratorio ? (
          <div>
            {/* Header del laboratorio */}
            <div className="bg-white shadow-sm border-b mb-4 sm:mb-6 -mx-3 sm:-mx-4 md:-mx-6 -mt-3 sm:-mt-4 md:-mt-6 px-3 sm:px-4 md:px-6 py-3 sm:py-4">
              <div className="flex items-center gap-3">
                <div>
                  <h1 className="text-xl sm:text-2xl font-bold text-gray-800">
                    {laboratorio.nombre}
                    {laboratorio.numero && (
                      <span className="ml-2 text-xs sm:text-sm bg-gray-100 px-1.5 sm:px-2 py-0.5 sm:py-1 rounded">
                        N° {laboratorio.numero}
                      </span>
                    )}
                  </h1>
                  {laboratorio.piso && (
                    <p className="text-xs sm:text-sm text-gray-600">{laboratorio.piso.nombre}</p>
                  )}
                </div>
              </div>
            </div>

            {/* Toolbar de selección */}
            <div className="bg-white shadow-sm border rounded-lg p-3 sm:p-4 mb-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <button
                  onClick={toggleSelectionMode}
                  className={`flex items-center gap-2 px-3 sm:px-4 py-2 rounded-lg font-medium transition-colors text-sm sm:text-base ${
                    selectionMode
                      ? 'bg-orange-600 text-white hover:bg-orange-700'
                      : 'bg-gray-200 text-gray-700 hover:bg-gray-300'
                  }`}
                >
                  {selectionMode ? (
                    <CheckSquare className="w-4 h-4 sm:w-5 sm:h-5" />
                  ) : (
                    <Square className="w-4 h-4 sm:w-5 sm:h-5" />
                  )}
                  {selectionMode ? 'Modo Selección' : 'Selección Múltiple'}
                </button>

                {selectionMode && selectedEquipos.length > 0 && (
                  <>
                    <div className="flex items-center gap-2 px-3 py-2 bg-orange-50 border border-orange-200 rounded-lg">
                      <span className="text-sm font-semibold text-orange-800">
                        {selectedEquipos.length} equipo{selectedEquipos.length !== 1 ? 's' : ''} seleccionado{selectedEquipos.length !== 1 ? 's' : ''}
                      </span>
                    </div>

                    <button
                      onClick={clearSelection}
                      className="p-2 text-gray-600 hover:bg-gray-100 rounded-lg transition-colors"
                      title="Limpiar selección"
                    >
                      <X className="w-4 h-4 sm:w-5 sm:h-5" />
                    </button>
                  </>
                )}
              </div>

              {selectionMode && selectedEquipos.length > 0 && (
                <button
                  onClick={openMultiReportModal}
                  className="flex items-center gap-2 px-4 py-2 bg-red-600 text-white rounded-lg font-medium hover:bg-red-700 transition-colors text-sm sm:text-base"
                >
                  <FileText className="w-4 h-4 sm:w-5 sm:h-5" />
                  Crear Reporte
                </button>
              )}
            </div>

            {/* Mapa del laboratorio */}
            <LabMapView
              layout={laboratorio.layoutJson || []}
              onSlotClick={handleSlotClick}
              currentEquipoId={currentEquipoId || undefined}
              selectedEquipos={selectedEquipos}
              selectionMode={selectionMode}
            />
          </div>
        ) : null}
      </main>

      {/* Modal de reporte de falla individual */}
      {selectedSlot && selectedSlot.equipo && (
        <ReporteFallaModal
          slot={selectedSlot}
          onClose={handleCloseModal}
          onSuccess={handleReporteSuccess}
          userToken={user.token}
        />
      )}

      {/* Modal de reporte de fallas múltiples */}
      {selectedSlots.length > 0 && (
        <ReporteFallaModal
          slots={selectedSlots}
          onClose={handleCloseModal}
          onSuccess={handleReporteSuccess}
          userToken={user.token}
        />
      )}
    </div>
  );
}

export default MainScreen;
