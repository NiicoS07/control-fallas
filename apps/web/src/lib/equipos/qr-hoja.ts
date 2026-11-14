import { derivarUbicacionEquipo } from "@/lib/miniplano";

export type TamanoEtiqueta = "grande" | "mediana" | "pequena";
export type OrdenQr = "ubicacion" | "codigo" | "tipo";
export interface OpcionesQr {
  orden: OrdenQr;
  agrupar: boolean;
  tamano: TamanoEtiqueta;
  logo: boolean;
}

export interface LaboratorioQr {
  id: number;
  nombre: string;
  piso?: string | null;
  layoutJson?: unknown;
}

export interface EquipoQr {
  id: number;
  codigoQR: string | null;
  tipo: { nombre: string };
  laboratorioId: number | null;
  aulaId: number | null;
  laboratorio?: {
    id: number;
    nombre: string;
  } | null;
  aula?: {
    id: number;
    nombre: string;
  } | null;
}

export interface GrupoQr {
  nombre: string;
  tipo: "laboratorio" | "aula" | "sin";
  equipos: EquipoQr[];
  laboratorioId?: number;
  piso?: string | null;
}

export const OPCIONES_QR_DEFAULT: OpcionesQr = {
  orden: "ubicacion",
  agrupar: true,
  tamano: "mediana",
  logo: false,
};

const GEOMETRIAS: Record<TamanoEtiqueta, { columnas: number; filas: number }> = {
  grande: { columnas: 2, filas: 3 },
  mediana: { columnas: 3, filas: 4 },
  pequena: { columnas: 4, filas: 5 },
};

export function validarOpcionesQr(value: Record<string, unknown>): OpcionesQr | null {
  const allowed = new Set(["equipoIds", "orden", "agrupar", "tamano", "logo"]);
  if (Object.keys(value).some((key) => !allowed.has(key))) return null;
  if (value.orden !== undefined && !["ubicacion", "codigo", "tipo"].includes(String(value.orden))) return null;
  if (value.tamano !== undefined && !["grande", "mediana", "pequena"].includes(String(value.tamano))) return null;
  if (value.agrupar !== undefined && typeof value.agrupar !== "boolean") return null;
  if (value.logo !== undefined && typeof value.logo !== "boolean") return null;
  return {
    orden: (value.orden as OrdenQr | undefined) ?? "ubicacion",
    agrupar: (value.agrupar as boolean | undefined) ?? true,
    tamano: (value.tamano as TamanoEtiqueta | undefined) ?? "mediana",
    logo: (value.logo as boolean | undefined) ?? false,
  };
}

export function calcularGeometria(tamano: TamanoEtiqueta) {
  const { columnas, filas } = GEOMETRIAS[tamano];
  const anchoHoja = 210;
  const altoHoja = 297;
  const margen = 10;
  const gapX = 3;
  const gapY = 3;
  const ancho = (anchoHoja - margen * 2 - gapX * (columnas - 1)) / columnas;
  const altoDisponible = altoHoja - 47;
  const alto = (altoDisponible - gapY * (filas - 1)) / filas;
  return {
    columnas,
    filas,
    porHoja: columnas * filas,
    margen,
    gapX,
    gapY,
    ancho,
    alto,
    qr: Math.min(ancho - 8, alto - (tamano === "pequena" ? 24 : 32)),
  };
}

function compararTexto(a: string, b: string): number {
  return a.localeCompare(b, "es", { numeric: true, sensitivity: "base" });
}

export function etiquetaOrdenQr(opciones: OpcionesQr): string {
  if (opciones.orden === "tipo") return "Ordenado por tipo y código";
  if (opciones.orden === "codigo" || !opciones.agrupar) return "Ordenado por código";
  return "Ordenado por fila y puesto";
}

export function colorPrimarioRgb(color: string | null | undefined): [number, number, number] {
  const match = color?.match(/^#([0-9a-f]{6})$/i);
  if (!match) return [220, 38, 38];
  const value = match[1];
  return [0, 2, 4].map((offset) => Number.parseInt(value.slice(offset, offset + 2), 16)) as [number, number, number];
}

export function agruparYOrdenarEquipos(
  equipos: EquipoQr[],
  laboratorios: LaboratorioQr[],
  opciones: OpcionesQr,
): GrupoQr[] {
  const labMap = new Map(laboratorios.map((lab) => [lab.id, lab]));
  const compareCode = (a: EquipoQr, b: EquipoQr) => compararTexto(a.codigoQR ?? "", b.codigoQR ?? "");
  const compare = (a: EquipoQr, b: EquipoQr) => opciones.orden === "tipo"
    ? compararTexto(a.tipo.nombre, b.tipo.nombre) || compareCode(a, b)
    : compareCode(a, b);
  if (!opciones.agrupar) {
    return [{ nombre: "Equipos", tipo: "sin", equipos: [...equipos].sort(compare) }];
  }

  const labGroups = new Map<number, EquipoQr[]>();
  const aulaGroups = new Map<number, EquipoQr[]>();
  const sin: EquipoQr[] = [];
  for (const equipo of equipos) {
    if (equipo.laboratorioId && labMap.has(equipo.laboratorioId)) {
      const group = labGroups.get(equipo.laboratorioId) ?? [];
      group.push(equipo);
      labGroups.set(equipo.laboratorioId, group);
    } else if (equipo.aulaId && equipo.aula) {
      const group = aulaGroups.get(equipo.aulaId) ?? [];
      group.push(equipo);
      aulaGroups.set(equipo.aulaId, group);
    } else {
      sin.push(equipo);
    }
  }
  const groups: GrupoQr[] = [];
  for (const lab of laboratorios) {
    const group = labGroups.get(lab.id);
    if (!group?.length) continue;
    const positions = new Map(group.map((item) => [item.id, derivarUbicacionEquipo(lab.layoutJson, item.id)]));
    ordenarGrupoPorUbicacion(group, positions, opciones, compare, compareCode);
    groups.push({
      nombre: lab.nombre,
      tipo: "laboratorio",
      equipos: group,
      laboratorioId: lab.id,
      piso: lab.piso,
    });
  }
  for (const [id, group] of aulaGroups) {
    groups.push({
      nombre: group[0]?.aula?.nombre ?? `Aula ${id}`,
      tipo: "aula",
      equipos: group.sort(compare),
    });
  }
  if (sin.length) {
    const sinOrdenados = sin.sort((a, b) => compararTexto(a.tipo.nombre, b.tipo.nombre) || compareCode(a, b));
    groups.push({ nombre: "Sin ubicación", tipo: "sin", equipos: sinOrdenados });
  }
  return groups;
}

function ordenarGrupoPorUbicacion(
  equipos: EquipoQr[],
  posiciones: Map<number, { fila: number; posicion: number } | null>,
  opciones: OpcionesQr,
  comparar: (a: EquipoQr, b: EquipoQr) => number,
  compararCodigo: (a: EquipoQr, b: EquipoQr) => number,
): void {
  equipos.sort((a, b) => {
    const posicionA = posiciones.get(a.id);
    const posicionB = posiciones.get(b.id);
    if (opciones.orden !== "ubicacion") return comparar(a, b);
    if (posicionA && posicionB) {
      return posicionA.fila - posicionB.fila
        || posicionA.posicion - posicionB.posicion
        || compararCodigo(a, b);
    }
    if (posicionA) return -1;
    if (posicionB) return 1;
    return compararCodigo(a, b);
  });
}
