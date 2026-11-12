import { readableTextOn } from "@control-fallas/shared";

export const COLOR_PRIMARIO_SWITCH_FALLBACK = "#1D3A6B";

function componentes(hex: string): [number, number, number] | null {
  const match = /^#([\da-f]{6})$/i.exec(hex.trim());
  if (!match) return null;
  return [0, 2, 4].map((offset) => Number.parseInt(match[1].slice(offset, offset + 2), 16)) as [number, number, number];
}

function mezclarColor(fondo: string, color: string, proporcion: number): string | null {
  const base = componentes(fondo);
  const primario = componentes(color);
  if (!base || !primario) return null;
  const canales = base.map((canal, indice) => Math.round(canal * (1 - proporcion) + primario[indice] * proporcion));
  return `#${canales.map((canal) => canal.toString(16).padStart(2, "0")).join("")}`;
}

/** Simula el disabled:opacity-50 de un botón primario sobre la superficie del switch. */
export function coloresSwitchDeshabilitado(primario: string, oscuro: boolean): { fondo: string; texto: string } | null {
  const superficie = oscuro ? "#18181b" : "#f4f4f5";
  const fondo = mezclarColor(superficie, primario, 0.5);
  return fondo ? { fondo, texto: readableTextOn(fondo) } : null;
}

/** Keeps disabled colors theme-correct before tenant branding is available. */
export function resolverColoresSwitchDeshabilitado(primario: string, oscuro: boolean): { fondo: string; texto: string } {
  return coloresSwitchDeshabilitado(primario, oscuro)
    ?? coloresSwitchDeshabilitado(COLOR_PRIMARIO_SWITCH_FALLBACK, oscuro)!;
}

export function debeDeshabilitarAlcanceProgramado(
  laboratorioElegido: boolean,
  origenId: string | null,
  guardando: boolean,
): boolean {
  return !laboratorioElegido || Boolean(origenId) || guardando;
}
