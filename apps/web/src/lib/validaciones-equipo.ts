import { esTicketAbierto } from "./tickets/estados";

/**
 * Validaciones de negocio para equipos
 * Centraliza todas las reglas de negocio relacionadas con estados de equipos
 */

import { EstadoOperativo, EstadoTecnico, Equipo, TicketEquipoItem } from '@prisma/client';

export class ErrorValidacionEquipo extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ErrorValidacionEquipo';
  }
}

/**
 * Valida si un equipo puede ser asignado a una ubicación (laboratorio o aula)
 */
export function validarPuedeAsignarUbicacion(
  equipo: { estadoOperativo: EstadoOperativo; estadoTecnico: EstadoTecnico },
  tipoUbicacion: 'laboratorio' | 'aula'
): void {
  // No se pueden asignar equipos dados de baja
  if (equipo.estadoOperativo === 'DADO_BAJA') {
    throw new ErrorValidacionEquipo(
      'No se puede asignar un equipo dado de baja a una ubicación'
    );
  }

  // No se pueden asignar equipos con falla reportada activa
  if (equipo.estadoTecnico === 'FALLA_REPORTADA' || equipo.estadoTecnico === 'EN_REPARACION') {
    throw new ErrorValidacionEquipo(
      `No se puede asignar un equipo con estado técnico "${equipo.estadoTecnico}" a una ubicación. Debe estar en estado OK o REPARADO.`
    );
  }
}

/**
 * Valida si se puede reportar una falla en un equipo
 */
export function validarPuedeReportarFalla(
  equipo: { estadoOperativo: EstadoOperativo; estadoTecnico: EstadoTecnico }
): void {
  // No se pueden reportar fallas en equipos dados de baja
  if (equipo.estadoOperativo === 'DADO_BAJA') {
    throw new ErrorValidacionEquipo(
      'No se puede reportar una falla en un equipo dado de baja'
    );
  }

  // No se pueden reportar fallas si ya hay una reportada o en reparación
  if (equipo.estadoTecnico === 'FALLA_REPORTADA') {
    throw new ErrorValidacionEquipo(
      'Este equipo ya tiene una falla reportada activa'
    );
  }

  if (equipo.estadoTecnico === 'EN_REPARACION') {
    throw new ErrorValidacionEquipo(
      'Este equipo ya está siendo reparado'
    );
  }
}

/**
 * Valida si un equipo puede ser dado de baja
 */
export function validarPuedeDarDeBaja(
  equipo: {
    estadoOperativo: EstadoOperativo;
    ticketItems?: Array<{
      estado: string;
      ticket?: { estado: string };
    }>;
  }
): void {
  // Ya está dado de baja
  if (equipo.estadoOperativo === 'DADO_BAJA') {
    throw new ErrorValidacionEquipo('El equipo ya está dado de baja');
  }

  // Verificar si tiene tickets activos
  if (equipo.ticketItems) {
    const ticketsActivos = equipo.ticketItems.filter(
      item => esTicketAbierto(item.ticket?.estado ?? item.estado)
    );

    if (ticketsActivos.length > 0) {
      throw new ErrorValidacionEquipo(
        `No se puede dar de baja un equipo con ${ticketsActivos.length} ticket(s) activo(s). Primero debe cerrar o cancelar los tickets.`
      );
    }
  }
}

/**
 * Valida si un equipo puede cambiar de estado operativo
 */
export function validarCambioEstadoOperativo(
  estadoActual: EstadoOperativo,
  estadoNuevo: EstadoOperativo,
  estadoTecnico: EstadoTecnico
): void {
  // Si se quiere activar, debe estar en estado técnico OK o REPARADO
  if (estadoNuevo === 'ACTIVO' && (estadoTecnico === 'FALLA_REPORTADA' || estadoTecnico === 'EN_REPARACION')) {
    throw new ErrorValidacionEquipo(
      `No se puede activar un equipo con estado técnico "${estadoTecnico}". Primero debe resolver la falla.`
    );
  }
}

/**
 * Valida si una ubicación es válida (solo puede tener laboratorio O aula, no ambos)
 */
export function validarUbicacionUnica(
  laboratorioId?: number | null,
  aulaId?: number | null
): void {
  if (laboratorioId && aulaId) {
    throw new ErrorValidacionEquipo(
      'Un equipo no puede estar asignado a un laboratorio y un aula simultáneamente'
    );
  }
}

/**
 * Determina el estado técnico que debería tener un equipo basado en sus tickets activos
 */
export function determinarEstadoTecnicoPorTickets(
  ticketItems: Array<{ estado: string }>
): EstadoTecnico {
  // Si no hay tickets activos, está OK
  if (ticketItems.length === 0) {
    return 'OK';
  }

  // Buscar el ticket más reciente
  const itemMasReciente = ticketItems[0]; // Asumiendo que vienen ordenados

  switch (itemMasReciente.estado) {
    case 'PENDIENTE':
      return 'FALLA_REPORTADA';
    case 'EN_REVISION':
      return 'EN_REPARACION';
    case 'REPARADO':
      return 'REPARADO';
    case 'RESUELTO':
      return 'OK';
    default:
      return 'OK';
  }
}

/**
 * Valida si un equipo puede ser quitado de su ubicación actual
 */
export function validarPuedeQuitarDeUbicacion(
  equipo: { estadoOperativo: EstadoOperativo; estadoTecnico: EstadoTecnico }
): void {
  // Permitir quitar de ubicación en cualquier caso
  // Esto permite mover equipos a bodega para reparación
  // Solo validamos que si tiene falla, el técnico debe saber lo que está haciendo

  if (equipo.estadoTecnico === 'EN_REPARACION') {
    console.warn(`Quitando equipo EN_REPARACION de ubicación - probablemente para llevarlo a taller`);
  }
}

/**
 * Obtiene el color visual para el mapa según los estados del equipo
 */
export function obtenerColorEstado(
  estadoOperativo: EstadoOperativo,
  estadoTecnico: EstadoTecnico
): string {
  // Prioridad: estado operativo determina si se muestra, estado técnico determina el color

  if (estadoOperativo === 'DADO_BAJA') {
    return 'gray'; // No debería mostrarse en mapas
  }

  if (estadoOperativo === 'INACTIVO') {
    return 'slate'; // Gris claro
  }

  // ACTIVO - el color depende del estado técnico
  switch (estadoTecnico) {
    case 'OK':
      return 'green';
    case 'FALLA_REPORTADA':
      return 'red';
    case 'EN_REPARACION':
      return 'amber';
    case 'REPARADO':
      return 'teal';
    default:
      return 'gray';
  }
}

/**
 * Obtiene un mensaje descriptivo del estado del equipo
 */
export function obtenerDescripcionEstado(
  estadoOperativo: EstadoOperativo,
  estadoTecnico: EstadoTecnico
): string {
  if (estadoOperativo === 'DADO_BAJA') {
    return 'Dado de baja';
  }

  if (estadoOperativo === 'INACTIVO') {
    if (estadoTecnico === 'EN_REPARACION') {
      return 'En taller (reparación)';
    }
    return 'Inactivo (bodega)';
  }

  // ACTIVO
  switch (estadoTecnico) {
    case 'OK':
      return 'Operativo';
    case 'FALLA_REPORTADA':
      return 'Falla reportada';
    case 'EN_REPARACION':
      return 'En reparación';
    case 'REPARADO':
      return 'Reparado (pendiente cierre)';
    default:
      return 'Desconocido';
  }
}
