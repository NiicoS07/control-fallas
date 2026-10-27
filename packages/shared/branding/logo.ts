/**
 * Rango y resolución del fondo/tamaño ajustable del logo (ticket
 * branding-logo-botones). Compartido por la validación del servidor (web),
 * el editor y el escritorio, para que los tres midan exactamente lo mismo.
 *
 * Defaults elegidos para reproducir EXACTAMENTE el aspecto actual del logo
 * en la web (padding `p-1.5` = 6px, `rounded-xl` = 12px, alto `h-8` = 32px):
 * una institución ya publicada, sin estos campos, se ve igual que hoy. El
 * tamaño por defecto del escritorio es la única excepción a propósito (el
 * ticket lo pide más chico: antes 72px, fijo en el código, ocupaba casi
 * todo el alto del encabezado).
 */

export const LOGO_PADDING_MIN = 0;
export const LOGO_PADDING_MAX = 32; // px
export const LOGO_PADDING_DEFAULT = 6; // == p-1.5 (0.375rem) de siempre

export const LOGO_RADIUS_PERCENT_MIN = 0;
export const LOGO_RADIUS_PERCENT_MAX = 100;
export const LOGO_RADIUS_PERCENT_DEFAULT = 30; // -> 12px == rounded-xl de siempre

/**
 * Referencia fija (NO relativa al tamaño del recuadro, que varía según el
 * ancho real del logo): a partir de este valor el redondeo en px ya supera
 * la mitad de cualquier recuadro de logo razonable (40-120px de lado) y el
 * navegador lo recorta solo, dando el efecto "totalmente redondeado"
 * (píldora/círculo) sin necesitar medir el DOM.
 */
const LOGO_RADIUS_MAX_PX = 40;

/** Convierte el porcentaje guardado (0-100) al radio real en px. */
export function logoRadiusPx(percent: number): number {
  return Math.round((percent / LOGO_RADIUS_PERCENT_MAX) * LOGO_RADIUS_MAX_PX);
}

export const LOGO_SIZE_MIN = 16; // px
export const LOGO_SIZE_WEB_MAX = 96; // px
export const LOGO_SIZE_WEB_DEFAULT = 32; // == h-8 de siempre

export const LOGO_SIZE_DESKTOP_MAX = 120; // el encabezado de escritorio tiene más alto disponible
// Antes fijo en 72px (h-[4.5rem]): ocupaba casi todo el alto del encabezado
// (queja del usuario). 48px deja el logo proporcionado al bloque de texto
// contiguo ("APLICACIÓN DE ESCRITORIO" + "Control de Fallas").
export const LOGO_SIZE_DESKTOP_DEFAULT = 48;

function isIntInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}

export function isValidLogoPadding(value: unknown): value is number {
  return isIntInRange(value, LOGO_PADDING_MIN, LOGO_PADDING_MAX);
}

export function isValidLogoRadiusPercent(value: unknown): value is number {
  return isIntInRange(value, LOGO_RADIUS_PERCENT_MIN, LOGO_RADIUS_PERCENT_MAX);
}

export function isValidLogoSizeWeb(value: unknown): value is number {
  return isIntInRange(value, LOGO_SIZE_MIN, LOGO_SIZE_WEB_MAX);
}

export function isValidLogoSizeDesktop(value: unknown): value is number {
  return isIntInRange(value, LOGO_SIZE_MIN, LOGO_SIZE_DESKTOP_MAX);
}
