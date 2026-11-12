import { etiquetaEstado } from "../estados/presentacion";
/**
 * Columnas de las exportaciones de reportes (RF047).
 *
 * Una sola lista de columnas por reporte alimenta el XLSX y el CSV, así los
 * dos formatos no se pueden desalinear: agregar una columna es agregar una
 * entrada acá.
 *
 * El módulo es puro a propósito — no importa Prisma ni Next — para que los
 * tests puedan armar filas de prueba y comparar la salida. Por eso las
 * etiquetas de tipo y prioridad vienen de `lib/tickets/clasificacion-labels`,
 * que también es puro, y no del componente de badges, que trae JSX.
 */

import {
  PRIORIDAD_LABEL,
  TIPO_REPORTE_LABEL,
  esPrioridad,
  esTipoReporte,
} from '@/lib/tickets/clasificacion-labels';
import { formatearFechaHora } from '@/lib/fechas';

export type ExportColumn<T> = {
  /**
   * Identificador estable de la columna, independiente del `header` (que es
   * texto para mostrar y puede cambiar). Es lo que persiste `TenantReportTemplate.columnas`
   * (RF045): la plantilla guarda claves, no encabezados, para no romperse si
   * el texto del encabezado cambia de redacción más adelante.
   */
  key: string;
  /** Encabezado, tal cual sale en el XLSX y en la primera línea del CSV. */
  header: string;
  /** Ancho en caracteres de la columna del XLSX. */
  width: number;
  /**
   * Valor de la celda. Puede devolver número para que el XLSX lo guarde como
   * número; el CSV lo convierte a texto.
   */
  value: (row: T) => string | number;
};

/** Claves válidas de un conjunto de columnas, en el mismo orden que la lista. */
export function clavesDeColumnas<T>(columns: readonly ExportColumn<T>[]): string[] {
  return columns.map((column) => column.key);
}

/**
 * Subconjunto de `columns` que corresponde a `claves`, en el orden de
 * `claves` (no en el orden original de `columns`). Una clave que no exista en
 * `columns` se ignora en silencio: la validación de que las claves sean
 * válidas es responsabilidad de quien guarda la plantilla
 * (`lib/reportTemplates/validacion.ts`), no de este módulo puro.
 */
export function columnasPorClaves<T>(
  columns: readonly ExportColumn<T>[],
  claves: readonly string[],
): ExportColumn<T>[] {
  const porClave = new Map(columns.map((column) => [column.key, column] as const));
  const seleccionadas: ExportColumn<T>[] = [];
  for (const clave of claves) {
    const columna = porClave.get(clave);
    if (columna) seleccionadas.push(columna);
  }
  return seleccionadas;
}

export function encabezados<T>(columns: readonly ExportColumn<T>[]): string[] {
  return columns.map((column) => column.header);
}

/** Anchos de columna en el formato que espera `ws['!cols']` de SheetJS. */
export function anchosXlsx<T>(columns: readonly ExportColumn<T>[]): Array<{ wch: number }> {
  return columns.map((column) => ({ wch: column.width }));
}

/** Filas como objetos `{ encabezado: valor }`, que es lo que toma `json_to_sheet`. */
export function filasParaXlsx<T>(
  columns: readonly ExportColumn<T>[],
  rows: readonly T[],
): Array<Record<string, string | number>> {
  return rows.map((row) => {
    const fila: Record<string, string | number> = {};
    for (const column of columns) {
      fila[column.header] = column.value(row);
    }
    return fila;
  });
}

/** Filas como arreglos de celdas, en el orden de las columnas. */
export function filasParaCsv<T>(
  columns: readonly ExportColumn<T>[],
  rows: readonly T[],
): Array<Array<string | number>> {
  return rows.map((row) => columns.map((column) => column.value(row)));
}

/**
 * Formas mínimas que necesitan las columnas. Se declaran acá, laxas a
 * propósito, para no acoplar el módulo a los tipos generados de Prisma: a las
 * funciones les llega el resultado de un `findMany` con sus `include`, que
 * trae estos campos y muchos más.
 */
type Nombrado = { nombre?: string | null } | null;
type FechaExport = Date | string | number | null;

type EquipoExport = {
  codigoQR?: string | null;
  tipo?: Nombrado;
  marca?: Nombrado;
  modelo?: Nombrado;
  laboratorio?: Nombrado;
  aula?: Nombrado;
} | null;

export type TicketExport = {
  id: number;
  titulo?: string | null;
  estado?: string | null;
  tipo?: string | null;
  prioridad?: string | null;
  descripcion?: string | null;
  asignadoANombre?: string | null;
  createdAt?: FechaExport;
  updatedAt?: FechaExport;
  fechaCierre?: FechaExport;
  comentarios?: ReadonlyArray<unknown> | null;
  itemsEquipo?: ReadonlyArray<{ equipo?: EquipoExport }> | null;
};

export type HistorialEquipoExport = {
  id: number;
  fecha?: FechaExport;
  accion?: string | null;
  detalle?: string | null;
  responsable?: string | null;
  estadoOperativoAnterior?: string | null;
  estadoOperativoNuevo?: string | null;
  estadoTecnicoAnterior?: string | null;
  estadoTecnicoNuevo?: string | null;
  equipo?: EquipoExport;
};

function fechaLocal(valor: FechaExport | undefined, siNoHay = 'N/A'): string {
  if (!valor) return siNoHay;
  // En hora de Chile, no en la del proceso: el servidor corre en UTC.
  return formatearFechaHora(valor);
}

/** Descripción de un equipo: tipo, marca y modelo. */
function describirEquipo(equipo: NonNullable<EquipoExport>): string {
  return `${equipo.tipo?.nombre || 'N/A'} - ${equipo.marca?.nombre || ''} ${equipo.modelo?.nombre || ''}`;
}

export function equiposDeTicket(ticket: TicketExport): string {
  return (ticket.itemsEquipo ?? [])
    .map((item) => {
      const equipo = item.equipo;
      if (!equipo) return 'Equipo no disponible';
      return `${describirEquipo(equipo)} (${equipo.codigoQR || 'Sin código'})`;
    })
    .join('; ');
}

export function ubicacionDeEquipo(equipo: EquipoExport | undefined): string {
  return equipo?.laboratorio?.nombre || equipo?.aula?.nombre || 'Sin ubicación';
}

export function ubicacionDeTicket(ticket: TicketExport): string {
  return ubicacionDeEquipo(ticket.itemsEquipo?.[0]?.equipo);
}

/**
 * Etiquetas legibles de tipo y prioridad (RF039 / RF043). Las dos columnas de
 * la base son NOT NULL con default, así que el `??` de abajo solo entra si a
 * las funciones les llega una fila armada a mano (un test, por ejemplo).
 */
function tipoLegible(tipo: string | null | undefined): string {
  return esTipoReporte(tipo) ? TIPO_REPORTE_LABEL[tipo] : '';
}

function prioridadLegible(prioridad: string | null | undefined): string {
  return esPrioridad(prioridad) ? PRIORIDAD_LABEL[prioridad] : '';
}

/** Columnas del historial de tickets. */
export const COLUMNAS_TICKETS = [
  { key: 'id', header: 'ID Ticket', width: 10, value: (t) => t.id },
  { key: 'titulo', header: 'Título', width: 30, value: (t) => t.titulo ?? '' },
  { key: 'estado', header: 'Estado', width: 15, value: (t) => t.estado ? etiquetaEstado(t.estado, t.tipo) : '' },
  { key: 'tipo', header: 'Tipo', width: 14, value: (t) => tipoLegible(t.tipo) },
  { key: 'prioridad', header: 'Prioridad', width: 12, value: (t) => prioridadLegible(t.prioridad) },
  { key: 'descripcion', header: 'Descripción', width: 40, value: (t) => t.descripcion || 'Sin descripción' },
  { key: 'equipos', header: 'Equipos Afectados', width: 50, value: equiposDeTicket },
  { key: 'ubicacion', header: 'Ubicación', width: 20, value: ubicacionDeTicket },
  { key: 'asignadoA', header: 'Asignado a', width: 20, value: (t) => t.asignadoANombre || 'Sin asignar' },
  { key: 'fechaReporte', header: 'Fecha Reporte', width: 18, value: (t) => fechaLocal(t.createdAt) },
  { key: 'fechaActualizacion', header: 'Fecha Actualización', width: 18, value: (t) => fechaLocal(t.updatedAt) },
  { key: 'fechaCierre', header: 'Fecha Cierre', width: 18, value: (t) => fechaLocal(t.fechaCierre) },
  { key: 'totalComentarios', header: 'Total Comentarios', width: 12, value: (t) => t.comentarios?.length || 0 },
] satisfies ReadonlyArray<ExportColumn<TicketExport>>;

/** Columnas del historial de equipos. */
export const COLUMNAS_HISTORIAL_EQUIPOS = [
  { key: 'id', header: 'ID Historial', width: 12, value: (h) => h.id },
  { key: 'fecha', header: 'Fecha', width: 18, value: (h) => fechaLocal(h.fecha) },
  { key: 'accion', header: 'Acción', width: 25, value: (h) => h.accion ?? '' },
  {
    key: 'equipo',
    header: 'Equipo',
    width: 40,
    value: (h) => (h.equipo ? describirEquipo(h.equipo) : 'Equipo no disponible'),
  },
  { key: 'codigoQR', header: 'Código QR', width: 15, value: (h) => h.equipo?.codigoQR || 'Sin código' },
  { key: 'ubicacion', header: 'Ubicación', width: 20, value: (h) => ubicacionDeEquipo(h.equipo) },
  { key: 'detalle', header: 'Detalle', width: 50, value: (h) => h.detalle || 'Sin detalle' },
  { key: 'responsable', header: 'Responsable', width: 20, value: (h) => h.responsable || 'Sin responsable' },
  { key: 'estadoOperativoAnterior', header: 'Estado Operativo Anterior', width: 22, value: (h) => h.estadoOperativoAnterior ? etiquetaEstado(h.estadoOperativoAnterior) : 'N/A' },
  { key: 'estadoOperativoNuevo', header: 'Estado Operativo Nuevo', width: 22, value: (h) => h.estadoOperativoNuevo ? etiquetaEstado(h.estadoOperativoNuevo) : 'N/A' },
  { key: 'estadoTecnicoAnterior', header: 'Estado Técnico Anterior', width: 22, value: (h) => h.estadoTecnicoAnterior ? etiquetaEstado(h.estadoTecnicoAnterior) : 'N/A' },
  { key: 'estadoTecnicoNuevo', header: 'Estado Técnico Nuevo', width: 22, value: (h) => h.estadoTecnicoNuevo ? etiquetaEstado(h.estadoTecnicoNuevo) : 'N/A' },
] satisfies ReadonlyArray<ExportColumn<HistorialEquipoExport>>;

/** Claves válidas de columna, una por reporte (RF045: valida `TenantReportTemplate.columnas`). */
export type ClaveColumnaTickets = (typeof COLUMNAS_TICKETS)[number]['key'];
export type ClaveColumnaHistorialEquipos = (typeof COLUMNAS_HISTORIAL_EQUIPOS)[number]['key'];
