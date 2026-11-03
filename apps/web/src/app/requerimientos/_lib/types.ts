/**
 * Formas de lo que devuelve `/api/requerimientos/**`, tal como las pantallas
 * las consumen. Se duplican a propósito en vez de importar los tipos del
 * servidor (`lib/api/requirements-command.ts`), que arrastra `@prisma/client`
 * y no debe entrar al bundle del navegador.
 */

import type { EstadoCampana } from './permisos';
import type { EstadoEspacioBadge } from './estilos';

export type Campana = {
  id: number;
  periodo: string;
  estado: EstadoCampana;
  fechaApertura: string;
  fechaLimite: string;
  fechaCierre: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
};

/** Fila de `GET /api/requerimientos/campanas`: la campaña con su avance. */
export type CampanaConAvance = Campana & {
  espacios: number;
  cargadas: number;
  pendientes: number;
  sinAbrir: number;
  noIncluidos: number;
};

export type LineaRequerimiento = {
  id: number;
  tipo: 'SOFTWARE' | 'HARDWARE' | 'OTRO';
  descripcion: string;
  versionPedida: string | null;
  cantidad: number;
  prioridad: 'BAJA' | 'MEDIA' | 'ALTA';
  orden: number;
};

export type EspacioRef = {
  tipo: 'LABORATORIO' | 'AULA';
  id: number;
  nombre: string;
  numero: string | null;
};

export type RespuestaConsolidada = {
  espacio: EspacioRef;
  respuestaId: number | null;
  estado: EstadoEspacioBadge;
  cargadaPor: string | null;
  cargadaPorNombre: string | null;
  cargadaEn: string | null;
  observaciones: string | null;
  version: number | null;
  lineas: LineaRequerimiento[];
};

export type ResumenConsolidado = {
  espacios: number;
  cargadas: number;
  pendientes: number;
  sinAbrir: number;
  noIncluidos: number;
  lineas: number;
  lineasPorTipo: Record<'SOFTWARE' | 'HARDWARE' | 'OTRO', number>;
};

export type DetalleCampana = {
  campana: Campana;
  resumen: ResumenConsolidado;
  respuestas: RespuestaConsolidada[];
};

export type GrupoConsolidado = {
  tipo: 'SOFTWARE' | 'HARDWARE' | 'OTRO';
  descripcion: string;
  versionPedida: string | null;
  cantidadTotal: number;
  espacios: number;
  prioridadMaxima: 'BAJA' | 'MEDIA' | 'ALTA';
  detalle: Array<{ espacio: EspacioRef; cantidad: number; prioridad: 'BAJA' | 'MEDIA' | 'ALTA' }>;
};

export type Consolidado = {
  campana: Campana;
  resumen: ResumenConsolidado;
  porEspacio: RespuestaConsolidada[];
  agrupado: GrupoConsolidado[];
};
