import React, { useEffect, useState, useCallback, useRef, useMemo } from 'react';
import type { LucideIcon } from 'lucide-react';
import LabMapView from '../components/LabMapView';
import ReporteFallaModal from '../components/ReporteFallaModal';
import {
  MapPin,
  AlertCircle,
  CheckSquare,
  Square,
  FileText,
  X,
  Cpu,
  AlertTriangle,
  Wrench,
  Users,
} from 'lucide-react';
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

interface SummaryCard {
  label: string;
  value: number;
  subtitle?: string;
  icon: LucideIcon;
  iconBg: string;
  iconClass: string;
  chip?: string | null;
  chipClass?: string;
}

function MainScreen({ user, onLogout }: MainScreenProps) {
  console.log('[MainScreen] render - user:', user?.id);

  const API_URL = getApiUrl();
  const [laboratorio, setLaboratorio] = useState<Laboratorio | null>(null);
  const [loadingLab, setLoadingLab] = useState(true);
  const [errorLab, setErrorLab] = useState<string | null>(null);
  const [currentEquipoId, setCurrentEquipoId] = useState<number | null>(null);
  const [selectedSlot, setSelectedSlot] = useState<any | null>(null);
  const [selectedSlots, setSelectedSlots] = useState<any[]>([]);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedEquipos, setSelectedEquipos] = useState<number[]>([]);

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

      if (!currentUser.equiposAsignados || currentUser.equiposAsignados.length === 0) {
        setErrorLab('No tienes equipos asignados. Contacta al administrador.');
        setLoadingLab(false);
        return;
      }

      const primerEquipo = currentUser.equiposAsignados[0];
      setCurrentEquipoId(primerEquipo.id);

      if (!primerEquipo.laboratorio || !primerEquipo.laboratorio.id) {
        setErrorLab('El equipo no tiene laboratorio asignado.');
        setLoadingLab(false);
        return;
      }

      const labId = primerEquipo.laboratorio.id;

      const headers: HeadersInit = {
        'Content-Type': 'application/json',
      };

      if (currentUser.token) {
        headers.Authorization = `Bearer ${currentUser.token}`;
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
      setErrorLab(null);
    } catch (error: any) {
      console.error('[MainScreen] error al cargar laboratorio:', error);
      setErrorLab(error.message || 'No se pudo cargar el laboratorio.');
    } finally {
      setLoadingLab(false);
    }
  }, []);

  useEffect(() => {
    fetchLaboratorio();
  }, [fetchLaboratorio]);

  useEffect(() => {
    const realtimeClient = getRealtimeClient();
    console.log('[MainScreen] registrando listeners de tiempo real');

    const unsubscribe = realtimeClient.subscribe('equipos-updated', (data) => {
      console.log('[MainScreen] evento de actualizacion recibido:', data);
      fetchLaboratorio();
    });

    return () => {
      unsubscribe();
    };
  }, [fetchLaboratorio]);

  function handleSlotClick(slot: any) {
    if (!slot.equipo) {
      return;
    }

    if (selectionMode) {
      const equipoId = slot.equipo.id;
      setSelectedEquipos((prev) =>
        prev.includes(equipoId) ? prev.filter((id) => id !== equipoId) : [...prev, equipoId],
      );
    } else {
      console.log('[MainScreen] equipo seleccionado:', slot.equipo);
      setSelectedSlot(slot);
    }
  }

  function toggleSelectionMode() {
    setSelectionMode(!selectionMode);
    if (!selectionMode) {
      setSelectedEquipos([]);
    }
  }

  function clearSelection() {
    setSelectedEquipos([]);
    setSelectedSlots([]);
  }

  function openMultiReportModal() {
    if (!laboratorio || selectedEquipos.length === 0) {
      return;
    }

    const equiposSeleccionados: any[] = [];

    laboratorio.layoutJson?.forEach((fila) => {
      fila.forEach((slot: any) => {
        if (slot.equipo && selectedEquipos.includes(slot.equipo.id)) {
          equiposSeleccionados.push(slot);
        }
      });
    });

    setSelectedSlots(equiposSeleccionados);
  }

  function handleCloseModal() {
    setSelectedSlot(null);
    setSelectedSlots([]);
  }

  const labSummary = useMemo(() => {
    if (!laboratorio?.layoutJson) {
      return null;
    }

    const counters = {
      total: 0,
      activos: 0,
      inactivos: 0,
      reporte: 0,
      reparacion: 0,
      baja: 0,
      docentes: 0,
      estudiantes: 0,
    };

    laboratorio.layoutJson.forEach((row: any[]) => {
      row.forEach((slot: any) => {
        if (slot?.equipo) {
          counters.total += 1;
          switch (slot.equipo.estado) {
            case 'ACTIVO':
              counters.activos += 1;
              break;
            case 'FALLA_REPORTADA':
              counters.reporte += 1;
              break;
            case 'EN_REPARACION':
              counters.reparacion += 1;
              break;
            case 'INACTIVO':
              counters.inactivos += 1;
              break;
            case 'DADO_BAJA':
              counters.baja += 1;
              break;
            default:
              break;
          }

          if (slot.equipo.rol === 'DOCENTE') {
            counters.docentes += 1;
          } else {
            counters.estudiantes += 1;
          }
        }
      });
    });

    return counters;
  }, [laboratorio]);

  const summaryCards = useMemo<SummaryCard[]>(() => {
    if (!labSummary) {
      return [];
    }

    const total = labSummary.total || 0;
    const percent = (value: number) => (total ? Math.round((value / total) * 100) : 0);

    return [
      {
        label: 'Equipos activos',
        value: labSummary.activos,
        subtitle: `${percent(labSummary.activos)}% del laboratorio`,
        icon: Cpu,
        iconBg: 'bg-green-100',
        iconClass: 'text-green-600',
        chip: total ? `${labSummary.total} en total` : null,
        chipClass: 'bg-green-600/10 text-green-700',
      },
      {
        label: 'Fallas reportadas',
        value: labSummary.reporte,
        subtitle: labSummary.reporte === 0 ? 'Sin incidencias' : 'Pendientes por revisar',
        icon: AlertTriangle,
        iconBg: 'bg-red-100',
        iconClass: 'text-red-600',
        chip: labSummary.reporte > 0 ? 'Prioridad' : null,
        chipClass: 'bg-red-600/10 text-red-700',
      },
      {
        label: 'En reparacion',
        value: labSummary.reparacion,
        subtitle: 'Seguimiento tecnico',
        icon: Wrench,
        iconBg: 'bg-amber-100',
        iconClass: 'text-amber-600',
        chip: labSummary.inactivos > 0 ? `${labSummary.inactivos} inactivos` : null,
        chipClass: 'bg-amber-500/10 text-amber-700',
      },
      {
        label: 'Asignaciones docentes',
        value: labSummary.docentes,
        subtitle: `${labSummary.estudiantes} estudiantes`,
        icon: Users,
        iconBg: 'bg-slate-100',
        iconClass: 'text-slate-600',
        chip: null,
        chipClass: '',
      },
    ];
  }, [labSummary]);

  function handleReporteSuccess() {
    setLoadingLab(true);
    setSelectedSlot(null);
    setSelectedSlots([]);
    setSelectedEquipos([]);
    setSelectionMode(false);
    fetchLaboratorio();
  }

  return (
    <div className="relative flex h-screen flex-col bg-gradient-to-br from-slate-100 via-white to-slate-100 text-slate-900">
      <div className="absolute inset-0 -z-10">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_top,_rgba(248,250,252,1)_0%,_rgba(226,232,240,0.65)_40%,_rgba(226,232,240,0.35)_70%,_rgba(226,232,240,0.2)_100%)]" />
        <div className="pointer-events-none absolute left-[-12%] top-10 h-72 w-72 rounded-full bg-red-400/10 blur-3xl" />
        <div className="pointer-events-none absolute bottom-[-20%] right-[-8%] h-96 w-96 rounded-full bg-slate-400/15 blur-3xl" />
      </div>

      <header className="sticky top-0 z-20 border-b border-slate-200/70 bg-white/85 backdrop-blur">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-4">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-red-600 to-red-500 text-base font-semibold text-white shadow-md">
              CF
            </div>
            <div>
              <p className="text-[0.7rem] font-semibold uppercase tracking-[0.35em] text-slate-400">
                Aplicacion desktop
              </p>
              <h1 className="text-lg font-semibold text-slate-900">Control de Fallas</h1>
            </div>
          </div>

          <div className="flex items-center gap-4">
            <div className="text-right">
              <p className="text-sm font-semibold text-slate-900">
                {user.name || user.username || 'Usuario'}
              </p>
              <p className="text-xs text-slate-500">
                {user.email || user.descripcion || user.username || ''}
              </p>
            </div>
            <button
              onClick={onLogout}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-red-600 to-red-500 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:from-red-500 hover:to-red-500 focus:outline-none focus:ring-2 focus:ring-red-500/40 focus:ring-offset-2 focus:ring-offset-white"
            >
              Cerrar sesion
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-6xl px-6 py-6">
          {loadingLab ? (
            <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white/90 p-12 text-center shadow-lg">
              <div className="mx-auto flex max-w-sm flex-col items-center gap-4 text-slate-500">
                <div className="h-12 w-12 animate-spin rounded-full border-4 border-slate-200 border-t-red-500" />
                <p className="text-sm font-medium">Preparando tu laboratorio...</p>
                <p className="text-xs text-slate-400">Sincronizando con el servidor institucional.</p>
              </div>
            </div>
          ) : errorLab ? (
            <div className="overflow-hidden rounded-3xl border border-red-200 bg-red-50/90 p-6 shadow-lg">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-red-100">
                  <AlertCircle className="h-5 w-5 text-red-600" />
                </div>
                <div>
                  <p className="text-base font-semibold text-red-700">
                    No pudimos cargar el laboratorio
                  </p>
                  <p className="mt-1 text-sm text-red-600">{errorLab}</p>
                  <p className="mt-3 text-xs text-red-500">
                    Verifica tu conexion o solicita asistencia al administrador.
                  </p>
                </div>
              </div>
            </div>
          ) : laboratorio ? (
            <div className="space-y-6">
              <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white/90 shadow-lg">
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 bg-gradient-to-r from-white via-white to-slate-50 px-6 py-5">
                  <div>
                    <div className="flex items-center gap-2 text-sm font-medium text-slate-500">
                      <MapPin className="h-4 w-4 text-red-500" />
                      Laboratorio asignado
                    </div>
                    <h2 className="mt-2 text-2xl font-semibold text-slate-900">
                      {laboratorio.nombre}
                    </h2>
                    {laboratorio.piso && (
                      <p className="text-sm text-slate-500">{laboratorio.piso.nombre}</p>
                    )}
                  </div>
                  <div className="flex flex-col items-end gap-2">
                    {laboratorio.numero && (
                      <span className="rounded-full bg-slate-900 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-white">
                        No. {laboratorio.numero}
                      </span>
                    )}
                    {currentEquipoId && (
                      <span className="rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-600 shadow-sm">
                        Equipo actual ID: {currentEquipoId}
                      </span>
                    )}
                  </div>
                </div>

                {summaryCards.length > 0 && (
                  <div className="grid gap-3 px-6 pb-6 pt-4 sm:grid-cols-2 lg:grid-cols-4">
                    {summaryCards.map((card) => (
                      <div
                        key={card.label}
                        className="rounded-2xl border border-slate-200 bg-white/80 p-4 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md"
                      >
                        <div className="flex items-center justify-between">
                          <div
                            className={`flex h-10 w-10 items-center justify-center rounded-xl ${card.iconBg}`}
                          >
                            <card.icon className={`h-5 w-5 ${card.iconClass}`} />
                          </div>
                          {card.chip ? (
                            <span
                              className={`rounded-full px-2.5 py-1 text-[0.65rem] font-semibold ${card.chipClass}`}
                            >
                              {card.chip}
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-4 text-2xl font-semibold text-slate-900">{card.value}</p>
                        <p className="text-xs uppercase tracking-wide text-slate-500">{card.label}</p>
                        {card.subtitle ? (
                          <p className="mt-1 text-xs text-slate-400">{card.subtitle}</p>
                        ) : null}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-3xl border border-slate-200 bg-white/90 p-4 shadow-md">
                <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      onClick={toggleSelectionMode}
                      className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${
                        selectionMode
                          ? 'bg-orange-500 text-white shadow hover:bg-orange-500/90'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      {selectionMode ? <CheckSquare className="h-4 w-4" /> : <Square className="h-4 w-4" />}
                      {selectionMode ? 'Modo seleccion' : 'Seleccion multiple'}
                    </button>

                    {selectionMode && selectedEquipos.length > 0 && (
                      <>
                        <div className="inline-flex items-center gap-2 rounded-xl border border-orange-200 bg-orange-50 px-4 py-2 text-sm font-semibold text-orange-700 shadow-sm">
                          {selectedEquipos.length} equipo
                          {selectedEquipos.length !== 1 ? 's' : ''} seleccionado
                          {selectedEquipos.length !== 1 ? 's' : ''}
                        </div>
                        <button
                          onClick={clearSelection}
                          className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 text-slate-500 transition hover:bg-slate-100"
                          title="Limpiar seleccion"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </>
                    )}
                  </div>

                  {selectionMode && selectedEquipos.length > 0 ? (
                    <button
                      onClick={openMultiReportModal}
                      className="inline-flex items-center gap-2 rounded-xl bg-red-600 px-5 py-2 text-sm font-semibold text-white shadow hover:bg-red-500 focus:outline-none focus:ring-2 focus:ring-red-500/40 focus:ring-offset-2 focus:ring-offset-white"
                    >
                      <FileText className="h-4 w-4" />
                      Crear reporte
                    </button>
                  ) : (
                    <p className="text-xs text-slate-500 md:text-sm">
                      Activa el modo seleccion para reportar varias estaciones dentro de un ticket.
                    </p>
                  )}
                </div>
              </div>

              <div className="rounded-3xl border border-slate-200 bg-white/95 p-4 shadow-xl">
                <LabMapView
                  layout={laboratorio.layoutJson || []}
                  onSlotClick={handleSlotClick}
                  currentEquipoId={currentEquipoId || undefined}
                  selectedEquipos={selectedEquipos}
                  selectionMode={selectionMode}
                />
              </div>
            </div>
          ) : null}
        </div>
      </main>

      {selectedSlot && selectedSlot.equipo && (
        <ReporteFallaModal
          slot={selectedSlot}
          onClose={handleCloseModal}
          onSuccess={handleReporteSuccess}
          userToken={user.token}
        />
      )}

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
