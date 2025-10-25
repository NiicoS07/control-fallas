import React from 'react';
import { Monitor, User, AlertTriangle, Projector } from 'lucide-react';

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
  currentEquipoId?: number; // ID del equipo actual (PC donde está instalada la app)
  selectedEquipos?: number[]; // IDs de equipos seleccionados para reporte
  selectionMode?: boolean; // Modo de selección múltiple activo
}

function LabMapView({ layout, onSlotClick, currentEquipoId, selectedEquipos = [], selectionMode = false }: LabMapViewProps) {
  if (!layout || layout.length === 0) {
    return (
      <div className="flex items-center justify-center h-64 bg-gray-50 rounded-lg border-2 border-dashed border-gray-300">
        <p className="text-gray-500 text-sm">No hay layout configurado para este laboratorio</p>
      </div>
    );
  }

  function getEstadoColor(estado: EstadoEquipo): string {
    switch (estado) {
      case 'ACTIVO':
        return 'bg-green-500';
      case 'INACTIVO':
        return 'bg-blue-500';
      case 'FALLA_REPORTADA':
        return 'bg-red-500';
      case 'EN_REPARACION':
        return 'bg-yellow-500';
      case 'DADO_BAJA':
        return 'bg-gray-600';
      default:
        return 'bg-gray-300';
    }
  }

  function getEstadoLabel(estado: EstadoEquipo): string {
    switch (estado) {
      case 'ACTIVO':
        return 'Activo';
      case 'INACTIVO':
        return 'Inactivo';
      case 'FALLA_REPORTADA':
        return 'Falla Reportada';
      case 'EN_REPARACION':
        return 'En Reparación';
      case 'DADO_BAJA':
        return 'Dado de Baja';
      default:
        return 'Desconocido';
    }
  }

  function renderSlot(slot: Slot) {
    // Tamaños responsivos: más pequeños en pantallas pequeñas, más grandes en pantallas grandes
    const baseClasses = 'w-12 h-12 sm:w-14 sm:h-14 md:w-16 md:h-16 lg:w-20 lg:h-20 rounded-lg sm:rounded-xl flex items-center justify-center text-xs transition-all';
    const isCurrentEquipo = currentEquipoId && slot.equipoId === currentEquipoId;
    const isSelected = slot.equipoId && selectedEquipos.includes(slot.equipoId);

    // Slot bloqueado
    if (slot.type === 'BLOQUEADO') {
      return (
        <div
          key={slot.id}
          className={`${baseClasses} bg-gray-300 border border-gray-400 grid place-items-center text-xs font-medium text-gray-700 text-center px-1`}
        >
          {slot.label || 'Bloqueado'}
        </div>
      );
    }

    // Pasillo
    if (slot.type === 'PASILLO') {
      return (
        <div
          key={slot.id}
          className={`${baseClasses} bg-gray-50 border border-gray-200 shadow-inner opacity-70`}
        />
      );
    }

    // Proyector sin equipo
    if (slot.type === 'PROYECTOR' && !slot.equipo) {
      return (
        <div
          key={slot.id}
          className={`${baseClasses} bg-purple-50 border-2 border-purple-300`}
        >
          <Projector className="w-4 h-4 sm:w-5 sm:h-5 md:w-6 md:h-6 lg:w-7 lg:h-7 text-purple-600" />
        </div>
      );
    }

    // Proyector con equipo
    if (slot.type === 'PROYECTOR' && slot.equipo) {
      const equipo = slot.equipo;

      // Colores según el estado
      let bgColor = 'bg-green-50';
      let borderColor = 'border-green-300';
      let textColor = 'text-green-700';

      if (equipo.estado === 'FALLA_REPORTADA') {
        bgColor = 'bg-red-50';
        borderColor = 'border-red-300';
        textColor = 'text-red-800';
      } else if (equipo.estado === 'EN_REPARACION') {
        bgColor = 'bg-amber-50';
        borderColor = 'border-amber-400';
        textColor = 'text-amber-800';
      } else if (equipo.estado === 'INACTIVO') {
        bgColor = 'bg-blue-50';
        borderColor = 'border-blue-300';
        textColor = 'text-blue-700';
      } else if (equipo.estado === 'DADO_BAJA') {
        bgColor = 'bg-gray-600';
        borderColor = 'border-gray-700';
        textColor = 'text-white';
      }

      return (
        <button
          key={slot.id}
          onClick={() => onSlotClick && onSlotClick(slot)}
          className={`${baseClasses} ${bgColor} ${borderColor} ${textColor} border rounded-xl font-semibold hover:scale-[1.04] hover:z-10 relative transition-transform duration-150 ease-out cursor-pointer`}
        >
          <Projector className="w-4 h-4 sm:w-5 sm:h-5 md:w-6 md:h-6 lg:w-7 lg:h-7" />
          {equipo.estado !== 'ACTIVO' && (
            <AlertTriangle className="absolute -top-1 -right-1 w-3 h-3 sm:w-4 sm:h-4 text-red-600 bg-white rounded-full p-0.5" />
          )}
        </button>
      );
    }

    // Slot vacío (sin equipo asignado)
    if (!slot.equipo) {
      const isEmpty = slot.type === 'VACIO';
      return (
        <div
          key={slot.id}
          className={`${baseClasses} ${
            isEmpty
              ? 'bg-gray-50 border border-gray-200 shadow-inner opacity-70'
              : 'bg-white border border-gray-300 rounded-xl shadow-sm'
          } flex items-center justify-center`}
        >
          {(slot.type === 'DOCENTE' || slot.type === 'ESTUDIANTE') && (
            <Monitor className="w-4 h-4 sm:w-5 sm:h-5 md:w-6 md:h-6 lg:w-7 lg:h-7 text-gray-400" />
          )}
        </div>
      );
    }

    // Slot con equipo
    const equipo = slot.equipo;

    // Colores según el estado (aplica tanto a estudiantes como docentes)
    let bgColor = 'bg-green-50';
    let borderColor = 'border-green-300';
    let textColor = 'text-green-700';

    if (equipo.estado === 'FALLA_REPORTADA') {
      // Rojo para fallas reportadas
      bgColor = 'bg-red-50';
      borderColor = 'border-red-300';
      textColor = 'text-red-800';
    } else if (equipo.estado === 'EN_REPARACION') {
      // Amarillo para equipos en reparación
      bgColor = 'bg-amber-50';
      borderColor = 'border-amber-400';
      textColor = 'text-amber-800';
    } else if (equipo.estado === 'INACTIVO') {
      // Azul para inactivos
      bgColor = 'bg-blue-50';
      borderColor = 'border-blue-300';
      textColor = 'text-blue-700';
    } else if (equipo.estado === 'DADO_BAJA') {
      bgColor = 'bg-gray-600';
      borderColor = 'border-gray-700';
      textColor = 'text-white';
    } else if (equipo.estado === 'ACTIVO' && equipo.rol === 'DOCENTE') {
      // Azul solo para PC docente cuando está ACTIVO
      bgColor = 'bg-blue-50';
      borderColor = 'border-blue-300';
      textColor = 'text-blue-700';
    }

    // Ícono diferente para PC del docente
    const Icon = equipo.rol === 'DOCENTE' ? User : Monitor;

    // Marcar el equipo actual con un borde especial
    if (isCurrentEquipo) {
      bgColor = 'bg-gradient-to-br from-blue-500 to-blue-600';
      borderColor = 'border-blue-400';
      textColor = 'text-white';
    }

    // Si está en modo selección y está seleccionado, resaltar con amarillo/naranja
    if (selectionMode && isSelected) {
      bgColor = 'bg-gradient-to-br from-orange-400 to-orange-500';
      borderColor = 'border-orange-300';
      textColor = 'text-white';
    }

    return (
      <button
        key={slot.id}
        onClick={() => onSlotClick && onSlotClick(slot)}
        className={`${baseClasses} ${bgColor} ${borderColor} ${textColor} border rounded-xl font-semibold hover:scale-[1.04] hover:z-10 relative transition-transform duration-150 ease-out cursor-pointer ${
          isCurrentEquipo ? 'ring-2 sm:ring-4 ring-blue-300 shadow-lg' : ''
        } ${isSelected && selectionMode ? 'ring-2 sm:ring-4 ring-orange-300 shadow-lg' : ''}`}
      >
        <Icon className="w-4 h-4 sm:w-5 sm:h-5 md:w-6 md:h-6 lg:w-7 lg:h-7" />
        {equipo.estado !== 'ACTIVO' && !isCurrentEquipo && !isSelected && (
          <AlertTriangle className="absolute -top-1 -right-1 w-3 h-3 sm:w-4 sm:h-4 text-red-600 bg-white rounded-full p-0.5" />
        )}
        {isCurrentEquipo && !selectionMode && (
          <div className="absolute -bottom-5 sm:-bottom-6 left-1/2 -translate-x-1/2 bg-blue-600 text-white text-[0.55rem] sm:text-[0.65rem] px-1.5 sm:px-2 py-0.5 rounded whitespace-nowrap font-semibold shadow">
            Este PC
          </div>
        )}
        {isSelected && selectionMode && (
          <div className="absolute -top-2 -right-2 w-5 h-5 sm:w-6 sm:h-6 bg-orange-600 text-white rounded-full flex items-center justify-center text-[0.6rem] sm:text-xs font-bold shadow-lg">
            ✓
          </div>
        )}
      </button>
    );
  }

  return (
    <div className="w-full overflow-x-auto bg-white rounded-xl shadow p-3 sm:p-4 md:p-6">
      <div className="inline-block min-w-full">
        <div className="flex flex-col gap-1 sm:gap-1.5 md:gap-2 px-1 pt-2 pb-2" style={{ width: 'fit-content' }}>
          {layout.map((row, y) => (
            <div key={y} className="flex justify-center gap-1 sm:gap-1.5 md:gap-2">
              {row.map((slot) => renderSlot(slot))}
            </div>
          ))}
        </div>
      </div>

      {/* Leyenda */}
      <div className="flex items-center justify-center sm:justify-end text-sm pt-3 sm:pt-4 border-t mt-3 sm:mt-4">
        <div className="flex flex-wrap gap-2 sm:gap-3 text-[0.65rem] sm:text-xs">
          <span className="flex items-center gap-1">
            <span className="w-2.5 h-2.5 sm:w-3 sm:h-3 rounded bg-green-500"></span>
            <span className="hidden sm:inline">Activo</span>
            <span className="sm:hidden">Act.</span>
          </span>
          <span className="flex items-center gap-1">
            <span className="w-2.5 h-2.5 sm:w-3 sm:h-3 rounded bg-red-500"></span>
            Falla
          </span>
          <span className="flex items-center gap-1">
            <span className="w-2.5 h-2.5 sm:w-3 sm:h-3 rounded bg-yellow-500"></span>
            <span className="hidden sm:inline">Reparación</span>
            <span className="sm:hidden">Rep.</span>
          </span>
        </div>
      </div>
    </div>
  );
}

export default LabMapView;
