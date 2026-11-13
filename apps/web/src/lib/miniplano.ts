export interface MiniPlanoEquipo {
  id: number;
  codigoQR?: string | null;
  tipo?: { nombre?: string | null } | null;
  nombre?: string | null;
  rol?: string | null;
  estadoOperativo?: string | null;
  estadoTecnico?: string | null;
}

export interface MiniPlanoSlot {
  x: number;
  y: number;
  type: string;
  equipoId?: number;
  equipo?: MiniPlanoEquipo | null;
  label?: string;
}

/** Normaliza JSON persistido sin confiar en su forma ni mutarlo. */
export function parsearLayoutMiniPlano(value: unknown): MiniPlanoSlot[][] {
  if (!Array.isArray(value)) return [];
  return value.map((row, y) => {
    if (!Array.isArray(row)) return [];
    return row.map((raw, x) => {
      const slot = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
      const equipo = slot.equipo && typeof slot.equipo === "object" ? slot.equipo as MiniPlanoEquipo : null;
      const id = Number(slot.equipoId ?? equipo?.id);
      return {
        x: Number.isFinite(Number(slot.x)) ? Number(slot.x) : x,
        y: Number.isFinite(Number(slot.y)) ? Number(slot.y) : y,
        type: typeof slot.type === "string" ? slot.type : "VACIO",
        equipoId: Number.isInteger(id) && id > 0 ? id : undefined,
        equipo,
        label: typeof slot.label === "string" ? slot.label : undefined,
      };
    });
  });
}

export function derivarUbicacionEquipo(layout: unknown, equipoId: number): { fila: number; posicion: number } | null {
  const grid = parsearLayoutMiniPlano(layout);
  for (const [y, row] of grid.entries()) {
    for (const [x, slot] of row.entries()) {
      if (slot.equipoId === equipoId) return { fila: y + 1, posicion: x + 1 };
    }
  }
  return null;
}

export function alternarSeleccion(seleccion: number[], id: number): number[] {
  return seleccion.includes(id) ? seleccion.filter((item) => item !== id) : [...seleccion, id];
}

export function seleccionarTodos(ids: number[]): number[] { return [...new Set(ids)]; }

/** True when every selectable device is selected (ignoring duplicate/stale IDs). */
export function debeSerAlcanceCompleto(seleccionados: number[], disponibles: number[]): boolean {
  const disponiblesUnicos = new Set(disponibles);
  if (disponiblesUnicos.size === 0) return false;
  const seleccionadosDisponibles = new Set(seleccionados.filter((id) => disponiblesUnicos.has(id)));
  return seleccionadosDisponibles.size === disponiblesUnicos.size;
}
export function invertirSeleccion(seleccion: number[], ids: number[]): number[] {
  const current = new Set(seleccion);
  return ids.filter((id) => !current.has(id));
}

/** Etiqueta de 4 caracteres para resúmenes; el minimapa usa un icono de PC. */
export function etiquetaCortaEquipo(codigo?: string | null): string {
  if (codigo?.trim()) return codigo.trim().slice(-4);
  return "PC";
}

export function resolverEstadoUbicacionEquipo(input: {
  equipoId: number;
  estadoOperativo?: string | null;
  laboratorioId?: number | null;
  layoutJson?: unknown;
}): "dado-baja" | "sin-laboratorio" | "sin-plano" | "sin-ubicar" | "ubicado" {
  if (input.estadoOperativo === "DADO_BAJA") return "dado-baja";
  if (!input.laboratorioId) return "sin-laboratorio";
  const layout = parsearLayoutMiniPlano(input.layoutJson);
  if (!layout.length || !layout.some((row) => row.length)) return "sin-plano";
  return derivarUbicacionEquipo(layout, input.equipoId) ? "ubicado" : "sin-ubicar";
}

export function parseEquipoQueryParam(value: string | null): number | null {
  if (!value || !/^\d+$/.test(value)) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export function parsearMarcasEntrada(href: string): { ids: number[]; urlLimpia: string; marca: "falla" | "info" } {
  const url = new URL(href);
  const values = [...url.searchParams.getAll("equipos").flatMap((item) => item.split(",")), ...url.searchParams.getAll("equipo")];
  const ids = [...new Set(values.map((value) => parseEquipoQueryParam(value.trim())).filter((id): id is number => id !== null))];
  const marca = parseMarcaQueryParam(url.searchParams.get("marca"));
  url.searchParams.delete("equipo");
  url.searchParams.delete("equipos");
  url.searchParams.delete("marca");
  return { ids, urlLimpia: `${url.pathname}${url.search}${url.hash}`, marca };
}

export type TonoMiniPlano = "peligro" | "primario";

export type EstadoCeldaMiniPlano = "neutral" | "activo" | "seleccionado" | "informacion" | "falla";

/** Resuelve la apariencia de una celda en un único lugar para evitar clases
 * de estado que se pisen por el orden de generación de Tailwind. */
export function estadoCeldaMiniPlano(estado: {
  selected?: boolean;
  marked?: boolean;
  marcaPrimaria?: boolean;
  activo?: boolean;
}): EstadoCeldaMiniPlano {
  // A mark is an annotation over the real equipment state, never a state itself.
  if (estado.selected) return "seleccionado";
  if (estado.activo) return "activo";
  return "neutral";
}

export function clasesEstadoCeldaMiniPlano(estado: EstadoCeldaMiniPlano): string {
  switch (estado) {
    case "seleccionado":
    case "informacion":
      return "!border-blue-300 !bg-blue-50 !text-blue-700 dark:!border-blue-400/60 dark:!bg-blue-500/20 dark:!text-blue-200";
    case "falla":
      return "!border-red-300 !bg-red-50 !text-red-700 dark:!border-red-400/60 dark:!bg-red-500/20 dark:!text-red-200";
    case "activo":
      return "!border-green-300 !bg-green-50 !text-green-700 dark:!border-green-400/60 dark:!bg-green-500/20 dark:!text-green-200";
    default:
      return "!border-zinc-200 !bg-white !text-zinc-400 dark:!border-zinc-700 dark:!bg-zinc-950 dark:!text-zinc-400";
  }
}

export function equipoActivoMiniPlano(equipo: MiniPlanoEquipo | null | undefined): boolean {
  return equipo?.estadoOperativo === "ACTIVO" && equipo.estadoTecnico === "OK";
}

export function tonoTicketMiniPlano(tipo: string | null | undefined): TonoMiniPlano {
  void tipo;
  return "primario";
}

export function parseMarcaQueryParam(value: string | null): "falla" | "info" {
  // Keep accepting legacy URLs; both values now mean the same neutral blue mark.
  void value;
  return "info";
}

export function duracionMarcaReducida(prefersReducedMotion: boolean): number {
  return prefersReducedMotion ? 3_000 : 2_200;
}

export function duracionMarcaActiva(prefersReducedMotion: boolean): number {
  return prefersReducedMotion ? 3_000 : 6_000;
}

export interface EstadoMarcaLlegada {
  ids: number[];
  activa: boolean;
  pulsando: boolean;
}

export type EventoMarcaLlegada =
  | { tipo: "entrada"; ids: number[] }
  | { tipo: "celda-lista" }
  | { tipo: "pulso-finalizado" }
  | { tipo: "hover" }
  | { tipo: "escape" | "click" | "timeout" | "limpiar" };

/** Flujo puro de la marca llegada: se activa solo al renderizar el objetivo. */
export function transicionarMarcaLlegada(
  estado: EstadoMarcaLlegada,
  evento: EventoMarcaLlegada,
): EstadoMarcaLlegada {
  switch (evento.tipo) {
    case "entrada":
      return { ids: [...new Set(evento.ids)], activa: false, pulsando: false };
    case "celda-lista":
      return estado.ids.length ? { ...estado, activa: true, pulsando: true } : estado;
    case "pulso-finalizado":
      return estado.activa ? { ...estado, pulsando: false } : estado;
    case "hover":
      return estado;
    case "escape":
    case "click":
    case "timeout":
    case "limpiar":
      return { ids: [], activa: false, pulsando: false };
  }
}

export function leyendaMiniPlano(tamano: "mini" | "medio" | "grande") {
  if (tamano === "mini") return [];
  return [
    { tipo: "equipo", etiqueta: "Equipo" },
    { tipo: "proyector", etiqueta: "Proyector" },
    { tipo: "docente", etiqueta: "Puesto docente" },
    { tipo: "pasillo", etiqueta: "Pasillo (casilla tenue)" },
    { tipo: "vacio", etiqueta: "Vacío" },
    { tipo: "seleccion", etiqueta: "Selección / equipo marcado" },
  ] as const;
}

export function consumirMarcasEntrada(href: string, history: { state?: unknown; replaceState: (data: unknown, unused: string, url?: string | URL | null) => void }): { ids: number[]; marca: "falla" | "info" } {
  const parsed = parsearMarcasEntrada(href);
  const url = new URL(href);
  if (url.searchParams.has("equipo") || url.searchParams.has("equipos") || url.searchParams.has("marca")) history.replaceState(history.state ?? {}, "", parsed.urlLimpia);
  return { ids: parsed.ids, marca: parsed.marca };
}

/** Grupos contiguos por fila: los huecos, pasillos y equipos ajenos separan las marcas. */
export function agruparMarcasPorFila(layout: unknown, ids: number[]): number[][] {
  const selected = new Set(ids);
  const grid = parsearLayoutMiniPlano(layout);
  const ubicados = new Set(grid.flat().flatMap((slot) => slot.equipoId ? [slot.equipoId] : []));
  if (ids.length > 0 && ubicados.size === selected.size && [...ubicados].every((id) => selected.has(id))) {
    return [ids];
  }
  const groups: number[][] = [];
  for (const row of grid) {
    let group: number[] = [];
    for (const slot of row) {
      if (slot.equipoId && selected.has(slot.equipoId)) group.push(slot.equipoId);
      else if (group.length) { groups.push(group); group = []; }
    }
    if (group.length) groups.push(group);
  }
  return groups;
}

export function calcularTamanoCeldaMiniPlano(
  tamano: "mini" | "medio" | "grande",
  columnas: number,
  compacto = false,
): number {
  if (tamano === "mini" || compacto) return compacto ? 25 : 30;
  const totalColumnas = Math.max(1, columnas);
  if (tamano === "grande") return Math.max(60, Math.min(68, (820 - (totalColumnas - 1) * 4 - 16) / totalColumnas));
  return Math.max(48, Math.min(54, (620 - (totalColumnas - 1) * 4 - 16) / totalColumnas));
}

export function validarAlcanceConEquipos(alcanceCompleto: boolean, ids: number[]): boolean {
  return alcanceCompleto || ids.some((id) => Number.isInteger(id) && id > 0);
}

export function idsEquiposAfectadosTicket(
  items: ReadonlyArray<{ equipoId: number; equipo?: { id?: number } | null }> = [],
): number[] {
  return [...new Set(items.map((item) => item.equipo?.id ?? item.equipoId)
    .filter((id) => Number.isInteger(id) && id > 0))];
}
