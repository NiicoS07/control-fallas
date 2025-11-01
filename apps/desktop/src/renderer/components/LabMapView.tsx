import React from 'react';
import { Monitor, User, AlertTriangle, Projector, Check } from 'lucide-react';

type SlotType = 'ESTUDIANTE' | 'DOCENTE' | 'PROYECTOR' | 'PASILLO' | 'BLOQUEADO' | 'VACIO';
type EstadoEquipo = 'ACTIVO' | 'INACTIVO' | 'FALLA_REPORTADA' | 'EN_REPARACION' | 'DADO_BAJA';

interface Equipo {
  id: number;
  codigoQR?: string;
  tipo: { nombre: string };
  marca?: { nombre: string };
  modelo?: { nombre: string };
  rol?: 'ESTUDIANTE' | 'DOCENTE';
  estado: EstadoEquipo;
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

interface LabMapViewProps {
  layout: Slot[][];
  onSlotClick?: (slot: Slot) => void;
  currentEquipoId?: number;
  selectedEquipos?: number[];
  selectionMode?: boolean;
}

function LabMapView({
  layout,
  onSlotClick,
  currentEquipoId,
  selectedEquipos = [],
  selectionMode = false,
}: LabMapViewProps) {
  if (!layout || layout.length === 0) {
    return (
      <div className="flex h-64 flex-col items-center justify-center rounded-3xl border border-dashed border-slate-300 bg-slate-50">
        <p className="text-sm font-medium text-slate-500">No hay un plano configurado para este laboratorio.</p>
        <p className="mt-1 text-xs text-slate-400">Solicita al administrador que cargue la distribucion de equipos.</p>
      </div>
    );
  }

  const sizeClasses = 'w-12 h-12 sm:w-14 sm:h-14 md:w-16 md:h-16 lg:w-20 lg:h-20';
  const baseClasses =
    'relative flex items-center justify-center rounded-xl text-[0.65rem] sm:text-xs font-semibold transition-all duration-150 ease-out';
  const buttonClasses =
    'border-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500/60 focus-visible:ring-offset-2 focus-visible:ring-offset-white';

  function renderSlot(slot: Slot) {
    const isCurrentEquipo = currentEquipoId && slot.equipoId === currentEquipoId;
    const isSelected = slot.equipoId && selectedEquipos.includes(slot.equipoId);

    if (slot.type === 'BLOQUEADO') {
      return (
        <div
          key={slot.id}
          className={`${sizeClasses} ${baseClasses} border border-slate-200 bg-slate-200/70 text-[0.55rem] font-medium text-slate-600`}
        >
          {slot.label || 'Bloqueado'}
        </div>
      );
    }

    if (slot.type === 'PASILLO') {
      return (
        <div
          key={slot.id}
          className={`${sizeClasses} ${baseClasses} border border-transparent bg-gradient-to-br from-white to-slate-100 opacity-60`}
          aria-hidden="true"
        />
      );
    }

    if (slot.type === 'PROYECTOR' && !slot.equipo) {
      return (
        <div
          key={slot.id}
          className={`${sizeClasses} ${baseClasses} border-2 border-dashed border-purple-300 bg-purple-50`}
          title="Proyector"
        >
          <Projector className="h-5 w-5 text-purple-600" />
        </div>
      );
    }

    const tooltipParts: string[] = [];
    if (slot.label) {
      tooltipParts.push(slot.label);
    }

    if (!slot.equipo) {
      if (slot.type === 'DOCENTE' || slot.type === 'ESTUDIANTE') {
        tooltipParts.push('Puesto sin equipo');
      }
      return (
        <div
          key={slot.id}
          className={`${sizeClasses} ${baseClasses} border border-slate-200 bg-white text-slate-400 shadow-sm`}
          title={tooltipParts.join(' | ') || 'Sin equipo asignado'}
        >
          {(slot.type === 'DOCENTE' || slot.type === 'ESTUDIANTE') && <Monitor className="h-5 w-5" />}
        </div>
      );
    }

    const equipo = slot.equipo;
    const estado = equipo.estado;

    const tooltip = [
      equipo.tipo?.nombre,
      equipo.rol ? (equipo.rol === 'DOCENTE' ? 'Docente' : 'Estudiante') : null,
      `Estado: ${estado.replace('_', ' ').toLowerCase()}`,
    ]
      .filter(Boolean)
      .join(' | ');

    let bgColor = 'bg-green-50';
    let borderColor = 'border-green-300';
    let textColor = 'text-green-700';

    if (estado === 'FALLA_REPORTADA') {
      bgColor = 'bg-red-50';
      borderColor = 'border-red-300';
      textColor = 'text-red-800';
    } else if (estado === 'EN_REPARACION') {
      bgColor = 'bg-amber-50';
      borderColor = 'border-amber-300';
      textColor = 'text-amber-800';
    } else if (estado === 'INACTIVO') {
      bgColor = 'bg-blue-50';
      borderColor = 'border-blue-300';
      textColor = 'text-blue-700';
    } else if (estado === 'DADO_BAJA') {
      bgColor = 'bg-slate-600';
      borderColor = 'border-slate-700';
      textColor = 'text-white';
    }

    if (selectionMode && isSelected) {
      bgColor = 'bg-gradient-to-br from-orange-500 to-orange-400';
      borderColor = 'border-orange-400';
      textColor = 'text-white';
    }

    const Icon = equipo.rol === 'DOCENTE' ? User : Monitor;

    return (
      <button
        key={slot.id}
        type="button"
        onClick={() => onSlotClick && onSlotClick(slot)}
        title={tooltip}
        className={`${sizeClasses} ${baseClasses} ${buttonClasses} ${bgColor} ${borderColor} ${textColor} ${
          isCurrentEquipo ? 'ring-2 ring-blue-400 ring-offset-1 shadow-lg' : 'shadow-sm'
        } ${isSelected && selectionMode ? 'ring-2 ring-orange-300 shadow-lg' : ''}`}
      >
        <Icon className="h-5 w-5" />
        {estado !== 'ACTIVO' && !isCurrentEquipo && !isSelected && (
          <AlertTriangle className="absolute -top-1 -right-1 h-4 w-4 rounded-full bg-white p-0.5 text-red-600 shadow" />
        )}
        {isCurrentEquipo && !selectionMode && (
          <span className="absolute -top-5 left-1/2 -translate-x-1/2 rounded-full bg-blue-600 px-2 py-0.5 text-[0.55rem] font-semibold uppercase tracking-wide text-white shadow">
            Este PC
          </span>
        )}
        {isSelected && selectionMode && (
          <div className="absolute -top-2 -right-2 flex h-6 w-6 items-center justify-center rounded-full bg-orange-500 text-white shadow-lg">
            <Check className="h-3.5 w-3.5" />
          </div>
        )}
      </button>
    );
  }

  return (
    <div className="w-full overflow-x-auto">
      <div className="inline-block min-w-full">
        <div className="flex flex-col gap-1.5 px-1 pt-2 pb-4" style={{ width: 'fit-content' }}>
          {layout.map((row, y) => (
            <div key={y} className="flex justify-center gap-1.5 md:gap-2">
              {row.map((slot) => renderSlot(slot))}
            </div>
          ))}
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-3 text-[0.65rem] text-slate-500 sm:text-xs">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-2 rounded-full bg-green-100 px-2.5 py-1 text-green-700">
            <span className="h-3 w-3 rounded-full bg-green-500" />
            Activo
          </span>
          <span className="inline-flex items-center gap-2 rounded-full bg-red-100 px-2.5 py-1 text-red-700">
            <span className="h-3 w-3 rounded-full bg-red-500" />
            Falla
          </span>
          <span className="inline-flex items-center gap-2 rounded-full bg-amber-100 px-2.5 py-1 text-amber-700">
            <span className="h-3 w-3 rounded-full bg-amber-500" />
            Reparacion
          </span>
        </div>
        <span className="hidden rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[0.6rem] font-medium text-slate-500 sm:inline">
          Selecciona un equipo para ver sus detalles o crear un reporte.
        </span>
      </div>
    </div>
  );
}

export default LabMapView;
