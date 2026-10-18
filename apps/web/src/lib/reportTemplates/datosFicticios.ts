/**
 * Datos ficticios para la vista previa del PDF (RF045): el endpoint de
 * preview no toca la base de datos del tenant, así que nunca filtra un dato
 * real a quien solo está probando el diseño de la plantilla.
 */

import type { HistorialEquipoExport, TicketExport } from '@/lib/export/columns';

const BASE = Date.UTC(2026, 9, 10, 15, 30); // 2026-10-10 12:30 hora de Chile

export function filasFicticiasTickets(cantidad = 3): TicketExport[] {
  return Array.from({ length: cantidad }, (_, i) => ({
    id: 1000 + i,
    titulo: `Proyector no enciende (ejemplo ${i + 1})`,
    estado: ['PENDIENTE', 'EN_REVISION', 'REPARADO'][i % 3],
    tipo: i % 2 === 0 ? 'FALLA' : 'MANTENCION',
    prioridad: ['BAJA', 'MEDIA', 'ALTA'][i % 3],
    descripcion: 'Descripcion de ejemplo para la vista previa de la plantilla.',
    asignadoANombre: 'Soporte de ejemplo',
    createdAt: new Date(BASE + i * 86_400_000),
    updatedAt: new Date(BASE + i * 86_400_000 + 3_600_000),
    fechaCierre: i % 3 === 2 ? new Date(BASE + i * 86_400_000 + 7_200_000) : null,
    comentarios: [],
    itemsEquipo: [{
      equipo: {
        codigoQR: `QR-EJEMPLO-${i + 1}`,
        tipo: { nombre: 'Proyector' },
        marca: { nombre: 'Marca Ejemplo' },
        modelo: { nombre: `Modelo ${i + 1}` },
        laboratorio: { nombre: 'Laboratorio de ejemplo' },
        aula: null,
      },
    }],
  }));
}

export function filasFicticiasHistorialEquipos(cantidad = 3): HistorialEquipoExport[] {
  return Array.from({ length: cantidad }, (_, i) => ({
    id: 2000 + i,
    fecha: new Date(BASE + i * 86_400_000),
    accion: ['MANTENCION', 'CAMBIO_ESTADO', 'REPARACION'][i % 3],
    detalle: 'Detalle de ejemplo para la vista previa de la plantilla.',
    responsable: 'Tecnico de ejemplo',
    estadoOperativoAnterior: 'OPERATIVO',
    estadoOperativoNuevo: i % 2 === 0 ? 'OPERATIVO' : 'FUERA_DE_SERVICIO',
    estadoTecnicoAnterior: 'BUENO',
    estadoTecnicoNuevo: 'BUENO',
    equipo: {
      codigoQR: `QR-EJEMPLO-${i + 1}`,
      tipo: { nombre: 'Computador' },
      marca: { nombre: 'Marca Ejemplo' },
      modelo: { nombre: `Modelo ${i + 1}` },
      laboratorio: { nombre: 'Laboratorio de ejemplo' },
      aula: null,
    },
  }));
}
