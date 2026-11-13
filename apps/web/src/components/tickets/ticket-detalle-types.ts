/**
 * Forma del ticket que consumen la página `/tickets/[id]` y el modal del
 * tablero (tablero-modal-ticket): un solo tipo para que las dos vistas no
 * puedan divergir sobre qué campos esperan de `GET /api/tickets/[id]`.
 */

import type { ResultadoSolicitud } from "@/lib/tickets/solicitud-ejecucion";

export interface Equipo {
  id: number;
  codigoQR?: string;
  estadoOperativo: "ACTIVO" | "INACTIVO" | "DADO_BAJA";
  estadoTecnico: "OK" | "FALLA_REPORTADA" | "EN_REPARACION" | "REPARADO";
  tipo: { nombre: string; icono: string };
  marca?: { nombre: string };
  modelo?: { nombre: string };
  rol?: "ESTUDIANTE" | "DOCENTE";
}

export interface ItemEquipo {
  id: number;
  equipoId: number;
  equipo?: Equipo;
  descripcionFalla: string;
  descripcionFallaOriginal?: string;
  notasTecnico?: string;
  tipoFalla?: { nombre: string };
  estado: string;
  /** Solo en una SOLICITUD: cómo quedó este equipo. `null` en los items de una falla. */
  resultado?: ResultadoSolicitud | null;
  /** Texto libre de soporte sobre este equipo en una solicitud: versión, método o síntoma. */
  detalle?: string | null;
  /** Fallas que soporte abrió desde este item cuando quedó CON_FALLA. */
  fallasDerivadas?: Array<{ id: number; titulo: string; estado: string; fechaReporte: string }>;
}

export interface Comentario {
  id: number;
  mensaje: string;
  autorId: string;
  autorNombre: string;
  autorTipo: string;
  esSistema: boolean;
  createdAt: string;
}

export interface Reapertura {
  id: number;
  reabiertoPor?: string;
  reabiertoPorNombre?: string;
  reabiertoPorTipo?: string;
  motivo: string;
  equiposReabiertos: number[];
  descripcionesFallas?: Record<string, string>;
  notasTecnicasAnteriores?: Record<string, string>;
  fechaReapertura: string;
  createdAt: string;
}

export interface TicketDetalle {
  id: number;
  titulo: string | null;
  descripcion: string | null;
  estado: string;
  tipo?: string | null;
  prioridad?: string | null;
  version?: number;
  mantencionProgramada?: boolean;
  periodo?: string | null;
  asignaciones?: { usuarioId: string; nombre: string; fecha: string }[];
  solicitudOrigen?: { id: number; titulo: string } | null;
  mantencionesDerivadas?: { id: number; estado: string; periodo: string | null }[];
  ubicacion: string;
  laboratorioId: number | null;
  aulaId: number | null;
  tipoEquipo: string;
  tipoFalla: string;
  cantidadEquipos: number;
  createdAt: string;
  updatedAt: string;
  fechaCierre?: string | null;
  reportadoPor: string;
  /** Lo calcula el servidor: soporte asignado o quien reportó, con el ticket abierto. */
  puedeComentar?: boolean;
  /** ID de Usuario del soporte asignado (`SOPORTE_TECNICO`); `null` sin asignar. */
  asignadoA?: string | null;
  asignadoANombre?: string | null;
  itemsEquipo?: ItemEquipo[];
  comentarios?: Comentario[];
  reaperturas?: Reapertura[];
  /** Solo en SOLICITUD: se pidió para el laboratorio o aula completo, no equipos sueltos. */
  alcanceEspacioCompleto?: boolean;
  /** Solo en SOLICITUD: categoría con la que se anota el registro de mantención al cerrarla. */
  categoriaMantencionId?: number | null;
  categoriaMantencion?: { id: number; nombre: string } | null;
  /** Solo en SOLICITUD: se cerró con equipos omitidos. */
  cerradoConExcepciones?: boolean;
  /** Solo en una FALLA nacida de una solicitud: de qué equipo/solicitud salió. */
  solicitudItemOrigen?: { id: number; ticketId: number; equipoId: number } | null;
}

/**
 * Un ticket cerrado o cancelado ya no admite conversación (la API lo rechaza
 * con 409 `TICKET_CLOSED`); esto decide el texto que reemplaza el cuadro del
 * chat, igual en la página y en el modal.
 */
export function motivoBloqueoChat(
  estado: string | undefined,
  accesoPerdido: boolean,
  puedeComentar?: boolean,
): string | undefined {
  if (accesoPerdido) return "Ya no tienes acceso a este ticket; recarga o vuelve a abrirlo.";
  if (estado === "CERRADO") return "El ticket está cerrado; reábrelo para seguir conversando.";
  if (estado === "CANCELADO") return "El ticket está cancelado; no se puede seguir conversando.";
  if (puedeComentar === false) return "Solo el soporte asignado y quien reportó pueden escribir; tú ves la conversación en modo lectura.";
  return undefined;
}
