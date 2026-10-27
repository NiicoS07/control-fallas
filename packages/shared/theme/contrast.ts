/**
 * Utilidades puras de contraste WCAG (luminancia relativa y razón de
 * contraste 1:1 a 21:1). No dependen del DOM: las usa el servidor (resolución
 * de tema), la web, el escritorio y el editor de la parte 2.
 */

export type HexColor = string;

function hexToRgb01(hex: HexColor): { r: number; g: number; b: number } {
  const normalized = hex.replace('#', '');
  return {
    r: parseInt(normalized.slice(0, 2), 16) / 255,
    g: parseInt(normalized.slice(2, 4), 16) / 255,
    b: parseInt(normalized.slice(4, 6), 16) / 255,
  };
}

function linearize(channel: number): number {
  return channel <= 0.03928 ? channel / 12.92 : Math.pow((channel + 0.055) / 1.055, 2.4);
}

/** Luminancia relativa WCAG (0 = negro, 1 = blanco). */
export function relativeLuminance(hex: HexColor): number {
  const { r, g, b } = hexToRgb01(hex);
  return 0.2126 * linearize(r) + 0.7152 * linearize(g) + 0.0722 * linearize(b);
}

/** Razón de contraste WCAG entre dos colores, de 1 (idénticos) a 21 (blanco/negro). */
export function contrastRatio(a: HexColor, b: HexColor): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);
  return (lighter + 0.05) / (darker + 0.05);
}

/** Elige blanco o negro, el que dé más contraste contra `bg`. */
export function readableTextOn(bg: HexColor): HexColor {
  const whiteContrast = contrastRatio(bg, '#FFFFFF');
  const blackContrast = contrastRatio(bg, '#000000');
  return whiteContrast >= blackContrast ? '#FFFFFF' : '#000000';
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

/** Mezcla `hex` hacia `target` en la proporción `amount` (0-1). */
export function mixHex(hex: HexColor, target: HexColor, amount: number): HexColor {
  const a = hexToRgb01(hex);
  const b = hexToRgb01(target);
  const t = clamp01(amount);
  const mix = (x: number, y: number) => Math.round((x + (y - x) * t) * 255);
  const toHex = (n: number) => n.toString(16).padStart(2, '0').toUpperCase();
  return `#${toHex(mix(a.r, b.r))}${toHex(mix(a.g, b.g))}${toHex(mix(a.b, b.b))}`;
}
