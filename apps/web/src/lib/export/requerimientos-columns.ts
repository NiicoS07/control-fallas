/**
 * Columnas de exportación del consolidado de una campaña de requerimientos.
 *
 * Es el punto de enchufe con la infraestructura de reportes que ya existe
 * (RF047): estas listas tienen la misma forma `ExportColumn<T>` que
 * `COLUMNAS_TICKETS` y `COLUMNAS_HISTORIAL_EQUIPOS`, así que sirven tal cual
 * para los tres formatos sin escribir nada nuevo:
 *
 * - **CSV**: `buildCsv(encabezados(cols), filasParaCsv(cols, filas))`, que es
 *   justo lo que hace `GET .../consolidado?format=csv` en este ticket.
 * - **XLSX**: `XLSX.utils.json_to_sheet(filasParaXlsx(cols, filas), { header:
 *   encabezados(cols) })` más `ws['!cols'] = anchosXlsx(cols)`, igual que
 *   `/api/reportes/tickets/export`.
 * - **PDF**: `generarPdfConPlantilla({ columnas: cols, filas, ... })` toma esta
 *   misma lista. Lo que falta para el PDF no es el dataset sino la plantilla:
 *   `TipoReportePlantilla` no tiene todavía un valor `REQUERIMIENTOS`, y
 *   agregarlo arrastra el editor de plantillas y el preview, que son pantallas
 *   —es decir, el ticket de web—. Hasta entonces el PDF se puede generar con
 *   una plantilla armada en memoria, sin fila en `TenantReportTemplate`.
 *
 * El módulo es puro (no importa Prisma ni Next) para que los tests armen filas
 * a mano y comparen la salida.
 */

import { formatearFechaHora } from '@/lib/fechas';
import {
  estadoRespuestaLegible,
  etiquetaEspacio,
  prioridadRequerimientoLegible,
  tipoEspacioLegible,
  tipoRequerimientoLegible,
  type TipoEspacio,
} from '@/lib/requerimientos/labels';
import type { ExportColumn } from './columns';

type FechaExport = Date | string | number | null;

function fechaLocal(valor: FechaExport | undefined, siNoHay = ''): string {
  if (!valor) return siNoHay;
  // En hora de Chile, no en la del proceso: el servidor corre en UTC.
  return formatearFechaHora(valor);
}

/* ─────────── Vista por espacio ─────────── */

/**
 * Una fila por línea de requerimiento, con el espacio repetido — la forma
 * plana que espera una planilla.
 *
 * Un espacio **sin líneas** también aporta una fila, con las columnas de la
 * línea vacías: "a esta sala no le cargaron nada" es justamente lo que hay que
 * ver en el consolidado, y desaparecer la fila lo escondería.
 */
export type FilaRequerimientoPorEspacio = {
  espacioTipo: TipoEspacio;
  espacioNombre: string;
  espacioNumero: string | null;
  estado: string;
  cargadaPorNombre: string | null;
  cargadaEn: FechaExport;
  observaciones: string | null;
  tipo: string | null;
  descripcion: string | null;
  versionPedida: string | null;
  cantidad: number | null;
  prioridad: string | null;
};

export const COLUMNAS_REQUERIMIENTOS_POR_ESPACIO = [
  { key: 'espacioTipo', header: 'Tipo de espacio', width: 16, value: (f) => tipoEspacioLegible(f.espacioTipo) },
  {
    key: 'espacio',
    header: 'Espacio',
    width: 28,
    value: (f) => etiquetaEspacio({ tipo: f.espacioTipo, nombre: f.espacioNombre, numero: f.espacioNumero }),
  },
  { key: 'estado', header: 'Estado de la respuesta', width: 20, value: (f) => estadoRespuestaLegible(f.estado) },
  { key: 'cargadaPor', header: 'Cargada por', width: 24, value: (f) => f.cargadaPorNombre ?? '' },
  { key: 'cargadaEn', header: 'Cargada el', width: 18, value: (f) => fechaLocal(f.cargadaEn) },
  { key: 'tipo', header: 'Tipo', width: 12, value: (f) => tipoRequerimientoLegible(f.tipo) },
  { key: 'descripcion', header: 'Requerimiento', width: 44, value: (f) => f.descripcion ?? '' },
  { key: 'versionPedida', header: 'Versión', width: 14, value: (f) => f.versionPedida ?? '' },
  // `?? ''` y no `?? 0`: la fila de un espacio sin líneas no pide nada, y un 0
  // en la planilla se leería como "pidió cero unidades".
  { key: 'cantidad', header: 'Cantidad', width: 10, value: (f) => f.cantidad ?? '' },
  { key: 'prioridad', header: 'Prioridad', width: 12, value: (f) => prioridadRequerimientoLegible(f.prioridad) },
  { key: 'observaciones', header: 'Observaciones', width: 36, value: (f) => f.observaciones ?? '' },
] satisfies ReadonlyArray<ExportColumn<FilaRequerimientoPorEspacio>>;

/* ─────────── Vista agrupada ─────────── */

/** Una fila por grupo: lo que se compra o se instala una sola vez. */
export type FilaRequerimientoAgrupado = {
  tipo: string;
  descripcion: string;
  versionPedida: string | null;
  cantidadTotal: number;
  espacios: number;
  prioridadMaxima: string;
  espaciosTexto: string;
};

export const COLUMNAS_REQUERIMIENTOS_AGRUPADO = [
  { key: 'tipo', header: 'Tipo', width: 12, value: (f) => tipoRequerimientoLegible(f.tipo) },
  { key: 'descripcion', header: 'Requerimiento', width: 44, value: (f) => f.descripcion },
  { key: 'versionPedida', header: 'Versión', width: 14, value: (f) => f.versionPedida ?? '' },
  { key: 'cantidadTotal', header: 'Cantidad total', width: 14, value: (f) => f.cantidadTotal },
  { key: 'espacios', header: 'Espacios que lo piden', width: 20, value: (f) => f.espacios },
  {
    key: 'prioridadMaxima',
    header: 'Prioridad máxima',
    width: 16,
    value: (f) => prioridadRequerimientoLegible(f.prioridadMaxima),
  },
  { key: 'espaciosTexto', header: 'Detalle por espacio', width: 54, value: (f) => f.espaciosTexto },
] satisfies ReadonlyArray<ExportColumn<FilaRequerimientoAgrupado>>;

/* ─────────── Aplanado ─────────── */

/**
 * Formas mínimas de lo que devuelve `construirConsolidado`. Laxas a propósito,
 * como las de `columns.ts`: a estas funciones les llega la estructura completa
 * del endpoint, que trae estos campos y más.
 */
type EspacioLike = { tipo: TipoEspacio; nombre: string; numero?: string | null };

type RespuestaLike = {
  espacio: EspacioLike;
  estado: string;
  cargadaPorNombre?: string | null;
  cargadaEn?: FechaExport;
  observaciones?: string | null;
  lineas: ReadonlyArray<{
    tipo: string;
    descripcion: string;
    versionPedida?: string | null;
    cantidad: number;
    prioridad: string;
  }>;
};

type GrupoLike = {
  tipo: string;
  descripcion: string;
  versionPedida?: string | null;
  cantidadTotal: number;
  espacios: number;
  prioridadMaxima: string;
  detalle: ReadonlyArray<{ espacio: EspacioLike; cantidad: number }>;
};

export function filasPorEspacio(
  respuestas: ReadonlyArray<RespuestaLike>,
): FilaRequerimientoPorEspacio[] {
  return respuestas.flatMap<FilaRequerimientoPorEspacio>((respuesta) => {
    const base = {
      espacioTipo: respuesta.espacio.tipo,
      espacioNombre: respuesta.espacio.nombre,
      espacioNumero: respuesta.espacio.numero ?? null,
      estado: respuesta.estado,
      cargadaPorNombre: respuesta.cargadaPorNombre ?? null,
      cargadaEn: respuesta.cargadaEn ?? null,
      observaciones: respuesta.observaciones ?? null,
    };
    if (!respuesta.lineas.length) {
      return [{ ...base, tipo: null, descripcion: null, versionPedida: null, cantidad: null, prioridad: null }];
    }
    return respuesta.lineas.map((linea) => ({
      ...base,
      tipo: linea.tipo,
      descripcion: linea.descripcion,
      versionPedida: linea.versionPedida ?? null,
      cantidad: linea.cantidad,
      prioridad: linea.prioridad,
    }));
  });
}

export function filasAgrupado(grupos: ReadonlyArray<GrupoLike>): FilaRequerimientoAgrupado[] {
  return grupos.map((grupo) => ({
    tipo: grupo.tipo,
    descripcion: grupo.descripcion,
    versionPedida: grupo.versionPedida ?? null,
    cantidadTotal: grupo.cantidadTotal,
    espacios: grupo.espacios,
    prioridadMaxima: grupo.prioridadMaxima,
    // "Lab 503 (503) x30; Aula 201 x10": una celda legible sin tener que
    // cruzar con la otra hoja.
    espaciosTexto: grupo.detalle
      .map((d) => `${etiquetaEspacio(d.espacio)} x${d.cantidad}`)
      .join('; '),
  }));
}
