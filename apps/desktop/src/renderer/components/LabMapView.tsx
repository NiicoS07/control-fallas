import React from 'react';
import { Monitor, User, AlertTriangle, Check } from 'lucide-react';
import { TipoIcon } from './TipoIcon';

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

interface LabMapViewProps {
  layout: Slot[][];
  onSlotClick?: (slot: Slot) => void;
  currentEquipoId?: number;
  selectedEquipos?: number[];
  selectionMode?: boolean;
  selectedEquipoIds?: number[]; // Para mostrar equipos seleccionados en modo selección múltiple
}

function LabMapView({
  layout,
  onSlotClick,
  currentEquipoId,
  selectedEquipos = [],
  selectionMode = false,
  selectedEquipoIds = [],
}: LabMapViewProps) {
  if (!layout || layout.length === 0) {
    return (
      <div className="flex h-64 flex-col items-center justify-center rounded-3xl border border-dashed border-gray-300 bg-gray-50">
        <p className="text-sm font-medium text-gray-500">No hay un plano configurado para este laboratorio.</p>
        <p className="mt-1 text-xs text-gray-400">Solicita al administrador que cargue la distribución de equipos.</p>
      </div>
    );
  }

  // Calcular dimensiones del layout
  const numRows = layout.length;
  const numCols = layout[0]?.length || 0;
  const totalSlots = numRows * numCols;

  // Determinar tamaño dinámicamente basado en filas y columnas
  let sizeClasses = '';
  let iconSize = '';
  let gapSize = '';

  if (numRows <= 4 && numCols <= 6) {
    // Layout pequeño - slots grandes
    sizeClasses = 'w-16 h-16 sm:w-18 sm:h-18 md:w-20 md:h-20 lg:w-24 lg:h-24';
    iconSize = 'h-6 w-6 sm:h-7 sm:w-7';
    gapSize = 'gap-2 sm:gap-2.5';
  } else if (numRows <= 6 && numCols <= 10) {
    // Layout mediano - slots medianos
    sizeClasses = 'w-14 h-14 sm:w-16 sm:h-16 md:w-18 md:h-18 lg:w-20 lg:h-20';
    iconSize = 'h-5 w-5 sm:h-6 sm:w-6';
    gapSize = 'gap-1.5 sm:gap-2';
  } else {
    // Layout grande - slots pequeños
    sizeClasses = 'w-11 h-11 sm:w-12 sm:h-12 md:w-14 md:h-14 lg:w-16 lg:h-16';
    iconSize = 'h-4 w-4 sm:h-5 sm:w-5';
    gapSize = 'gap-1 sm:gap-1.5';
  }
  const baseClasses =
    'relative flex items-center justify-center rounded-lg text-[0.6rem] sm:text-xs font-semibold transition-all duration-150 ease-out';
  const buttonClasses =
    'border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500/60 focus-visible:ring-offset-1 focus-visible:ring-offset-white';

  function renderSlot(slot: Slot) {
    const isCurrentEquipo = currentEquipoId && slot.equipoId === currentEquipoId;
    const isSelected = slot.equipoId && selectedEquipos.includes(slot.equipoId);
    const isSelectedForAdd = slot.equipoId && selectedEquipoIds.includes(slot.equipoId);

    if (slot.type === 'BLOQUEADO') {
      return (
        <div
          key={slot.id}
          className={`${sizeClasses} ${baseClasses} border border-gray-200 bg-gray-200/70 text-[0.55rem] font-medium text-gray-600`}
        >
          {slot.label || 'Bloqueado'}
        </div>
      );
    }

    if (slot.type === 'PASILLO') {
      return (
        <div
          key={slot.id}
          className={`${sizeClasses} ${baseClasses} border border-transparent bg-gradient-to-br from-white to-gray-100 opacity-60`}
          aria-hidden="true"
        />
      );
    }

    if (slot.type === 'PROYECTOR' && !slot.equipo) {
      return (
        <div
          key={slot.id}
          className={`${sizeClasses} ${baseClasses} border border-dashed border-purple-300 bg-purple-50`}
          title="Proyector"
        >
          <TipoIcon iconName="projector" className={`${iconSize} text-purple-600`} />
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
          className={`${sizeClasses} ${baseClasses} border border-gray-200 bg-white text-gray-400 shadow-sm`}
          title={tooltipParts.join(' | ') || 'Sin equipo asignado'}
        >
          {(slot.type === 'DOCENTE' || slot.type === 'ESTUDIANTE') && <Monitor className={iconSize} />}
        </div>
      );
    }

    const equipo = slot.equipo;
    const estadoTecnico = equipo.estadoTecnico;
    const estadoOperativo = equipo.estadoOperativo;

    const tooltip = [
      equipo.tipo?.nombre,
      equipo.rol ? (equipo.rol === 'DOCENTE' ? 'Docente' : 'Estudiante') : null,
      `Técnico: ${estadoTecnico.replace('_', ' ').toLowerCase()}`,
      `Operativo: ${estadoOperativo.replace('_', ' ').toLowerCase()}`,
    ]
      .filter(Boolean)
      .join(' | ');

    let bgColor = 'bg-green-50';
    let borderColor = 'border-green-300';
    let textColor = 'text-green-700';

    // Display is based on estadoTecnico (technical status)
    if (estadoTecnico === 'FALLA_REPORTADA') {
      bgColor = 'bg-red-50';
      borderColor = 'border-red-300';
      textColor = 'text-red-800';
    } else if (estadoTecnico === 'EN_REPARACION') {
      bgColor = 'bg-amber-50';
      borderColor = 'border-amber-300';
      textColor = 'text-amber-800';
    } else if (estadoTecnico === 'REPARADO') {
      bgColor = 'bg-teal-50';
      borderColor = 'border-teal-300';
      textColor = 'text-teal-800';
    }

    // Gray out if equipment is decommissioned (estadoOperativo = DADO_BAJA)
    if (estadoOperativo === 'DADO_BAJA') {
      bgColor = 'bg-gray-600';
      borderColor = 'border-gray-700';
      textColor = 'text-white';
    }

    if (selectionMode && isSelected) {
      bgColor = 'bg-gradient-to-br from-orange-500 to-orange-400';
      borderColor = 'border-orange-400';
      textColor = 'text-white';
    }

    // Resaltar equipos seleccionados para agregar
    if (isSelectedForAdd) {
      bgColor = 'bg-gradient-to-br from-blue-500 to-blue-400';
      borderColor = 'border-blue-400';
      textColor = 'text-white';
    }

    return (
      <button
        key={slot.id}
        type="button"
        onClick={() => onSlotClick && onSlotClick(slot)}
        title={tooltip}
        className={`${sizeClasses} ${baseClasses} ${buttonClasses} ${bgColor} ${borderColor} ${textColor} shadow-sm ${(isSelected && selectionMode) || isSelectedForAdd ? 'ring-2 ring-blue-300 shadow-lg' : ''} relative`}
      >
        <TipoIcon iconName={equipo.tipo.icono || 'monitor'} className={iconSize} />
        {equipo.rol === 'DOCENTE' && (
          <User className="absolute -bottom-0.5 -right-0.5 h-4 w-4 sm:h-5 sm:w-5 rounded-full bg-blue-500 p-0.5 text-white shadow" />
        )}
        {(estadoTecnico === 'FALLA_REPORTADA' || estadoTecnico === 'EN_REPARACION' || estadoOperativo === 'DADO_BAJA') && !isCurrentEquipo && !isSelected && !isSelectedForAdd && (
          <AlertTriangle className="absolute top-0.5 right-0.5 h-3 w-3 sm:h-4 sm:w-4 rounded-full bg-white p-0.5 text-red-600 shadow" />
        )}
        {((isSelected && selectionMode) || isSelectedForAdd) && (
          <div className="absolute -top-1.5 -right-1.5 flex h-5 w-5 sm:h-6 sm:w-6 items-center justify-center rounded-full bg-blue-500 text-white shadow-lg">
            <Check className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
          </div>
        )}
      </button>
    );
  }

  return (
    <div className="w-full h-full flex flex-col min-h-0">
      <div className="flex-1 overflow-auto min-h-0 p-2">
        <div className="min-h-full flex items-center">
          <div className={`mx-auto inline-flex min-w-max flex-col px-4 sm:px-6 ${gapSize}`}>
            {layout.map((row, y) => (
              <div key={y} className={`flex justify-center ${gapSize}`}>
                {row.map((slot) => renderSlot(slot))}
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-gray-200 pt-2 px-2 text-[0.6rem] text-gray-500 sm:text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-green-100 px-2 py-0.5 text-green-700">
            <span className="h-3 w-3 rounded-full bg-green-500" />
            Activo
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-red-100 px-2 py-0.5 text-red-700">
            <span className="h-2.5 w-2.5 rounded-full bg-red-500" />
            Falla
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-2 py-0.5 text-amber-700">
            <span className="h-2.5 w-2.5 rounded-full bg-amber-500" />
            Reparación
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-teal-100 px-2 py-0.5 text-teal-700">
            <span className="h-2.5 w-2.5 rounded-full bg-teal-500" />
            Reparado
          </span>
        </div>
        <span className="hidden rounded-full border border-gray-200 bg-gray-50 px-2 py-0.5 text-[0.55rem] font-medium text-gray-500 lg:inline">
          Selecciona un equipo para ver detalles
        </span>
      </div>
    </div>
  );
}

export default LabMapView;

