export interface MiniPlanoEquipo {
  id: number;
  codigoQR?: string | null;
  tipo?: { nombre?: string | null } | null;
  nombre?: string | null;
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
export function invertirSeleccion(seleccion: number[], ids: number[]): number[] {
  const current = new Set(seleccion);
  return ids.filter((id) => !current.has(id));
}

/** Etiqueta de 4 caracteres para resúmenes; el minimapa usa un icono de PC. */
export function etiquetaCortaEquipo(codigo?: string | null): string {
  if (codigo?.trim()) return codigo.trim().slice(-4);
  return "PC";
}
