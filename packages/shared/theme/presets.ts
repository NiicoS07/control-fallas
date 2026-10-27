/**
 * Temas listos (ticket tema-editor): puntos de partida que el superadmin
 * puede elegir en el editor y después retocar. Son funciones puras de los
 * colores DE LA institución (`BrandColors`) — nunca colores fijos — para
 * que cada institución obtenga su propia variante del mismo tema.
 *
 * El resultado es un `TenantTheme` completo (listo para `validateTenantTheme`
 * y para rellenar el editor), no un `ResolvedTheme`: sigue siendo
 * "personalización", así que después de elegir un tema el superadmin puede
 * editar cualquier campo individual sin perder los demás.
 */

import type { TenantTheme } from './schema';
import type { HexColor } from './contrast';
import { contrastRatio, mixHex, readableTextOn } from './contrast';
import { PAGE_BACKGROUND_LIGHT, resolveTheme, type BrandColors } from './resolve';

export type ThemePresetId = 'institucional' | 'barra-oscura' | 'alto-contraste';

export const THEME_PRESET_IDS: readonly ThemePresetId[] = ['institucional', 'barra-oscura', 'alto-contraste'];

export const THEME_PRESET_LABELS: Record<ThemePresetId, string> = {
  institucional: 'Institucional',
  'barra-oscura': 'Barra oscura',
  'alto-contraste': 'Alto contraste',
};

/** Mejor contraste alcanzable sobre `bg` (el que elegiría `readableTextOn`). */
function bestContrastOn(bg: HexColor): number {
  return Math.max(contrastRatio(bg, '#FFFFFF'), contrastRatio(bg, '#000000'));
}

/**
 * Oscurece `hex` hacia negro, en pasos, hasta que `contrastOf` alcance
 * `target` (o hasta `maxMix`, para no perder el matiz por completo si el
 * objetivo es inalcanzable — p.ej. un `target` muy alto sobre un color que
 * ya es casi blanco puro). Conserva el matiz de marca: nunca salta a un
 * color fijo ajeno al que se le pasó.
 */
function darkenUntil(hex: HexColor, contrastOf: (candidate: HexColor) => number, target: number, maxMix = 0.95): HexColor {
  let amount = 0;
  let result = hex;
  while (contrastOf(result) < target && amount < maxMix) {
    amount = Math.min(maxMix, amount + 0.05);
    result = mixHex(hex, '#000000', amount);
  }
  return result;
}

/**
 * "Institucional": el comportamiento actual, convertido en tema explícito
 * y editable. Elegirlo no cambia nada visualmente — usa exactamente lo que
 * ya se derivaría sin tema (`resolveTheme(brand, null)`) — pero deja los
 * valores como campos personalizados que el superadmin puede retocar.
 */
function institucional(brand: BrandColors): TenantTheme {
  const { navbar, buttonPrimary, buttonSecondary } = resolveTheme(brand, null).light;
  return {
    schemaVersion: 1,
    navbar: { ...navbar },
    // Selección explícita de campos, no un spread: resolveTheme(brand, null)
    // también devuelve `border`/`bg`/`invert` (derivados, no editables) en
    // estos dos grupos desde el ticket branding-logo-botones —
    // `validateTenantTheme` los rechazaría como claves desconocidas del
    // esquema. `bg` es un HexColor real acá porque invert es false sin tema.
    buttonPrimary: { bg: buttonPrimary.bg as HexColor, text: buttonPrimary.text, hoverBg: buttonPrimary.hoverBg },
    buttonSecondary: { border: buttonSecondary.border, text: buttonSecondary.text },
  };
}

// Qué tan oscuro se ve el navbar/footer de "Barra oscura" frente al footer
// (footer un poco más oscuro todavía, como ya hace el modo oscuro de hoy).
const DARK_BAR_MIX = 0.72;
const DARK_FOOTER_MIX = DARK_BAR_MIX + 0.08;

/**
 * "Barra oscura": navbar y footer oscuros (oscurecidos a partir del color
 * principal de la institución, no un gris fijo), botones del color
 * principal sin oscurecer.
 */
function barraOscura(brand: BrandColors): TenantTheme {
  const navbarBg = mixHex(brand.primaryColor, '#000000', DARK_BAR_MIX);
  const footerBg = mixHex(brand.primaryColor, '#000000', DARK_FOOTER_MIX);
  return {
    schemaVersion: 1,
    navbar: { bg: navbarBg, text: readableTextOn(navbarBg), active: brand.accentColor },
    footer: { bg: footerBg, text: readableTextOn(footerBg), link: readableTextOn(footerBg) },
    buttonPrimary: {
      bg: brand.primaryColor,
      text: readableTextOn(brand.primaryColor),
      hoverBg: brand.accentColor,
    },
    buttonSecondary: { border: brand.secondaryColor, text: brand.secondaryColor },
  };
}

// WCAG AAA (texto normal): el umbral que "alto contraste" promete por nombre.
const HIGH_CONTRAST_TARGET = 7;

/**
 * "Alto contraste": empuja navbar, footer y botón principal hacia negro
 * (conservando el matiz de marca) hasta asegurar AAA (7:1) contra su propio
 * texto automático; el botón secundario (que se ve como texto/borde sobre
 * la página, no como fondo) se oscurece hasta asegurar 7:1 contra la página
 * real (`PAGE_BACKGROUND_LIGHT`, la misma constante que usa el aviso de
 * contraste del editor — nunca blanco puro: medir contra blanco puro deja
 * pasar colores que no llegan a 7:1 contra el fondo real, levemente más
 * oscuro, ver hallazgo #1 de la revisión de este ticket). El modo oscuro de
 * cada grupo lo sigue ajustando `resolveTheme` como con cualquier otro tema
 * personalizado.
 */
function altoContraste(brand: BrandColors): TenantTheme {
  const navbarBg = darkenUntil(brand.primaryColor, bestContrastOn, HIGH_CONTRAST_TARGET);
  const footerBg = darkenUntil(brand.primaryColor, bestContrastOn, HIGH_CONTRAST_TARGET);
  const buttonPrimaryBg = darkenUntil(brand.primaryColor, bestContrastOn, HIGH_CONTRAST_TARGET);
  const buttonSecondaryColor = darkenUntil(
    brand.secondaryColor,
    (candidate) => contrastRatio(candidate, PAGE_BACKGROUND_LIGHT),
    HIGH_CONTRAST_TARGET,
  );
  return {
    schemaVersion: 1,
    navbar: { bg: navbarBg, text: readableTextOn(navbarBg), active: brand.accentColor },
    footer: { bg: footerBg, text: readableTextOn(footerBg), link: readableTextOn(footerBg) },
    buttonPrimary: {
      bg: buttonPrimaryBg,
      text: readableTextOn(buttonPrimaryBg),
      hoverBg: brand.accentColor,
    },
    buttonSecondary: { border: buttonSecondaryColor, text: buttonSecondaryColor },
  };
}

export function generateThemePreset(preset: ThemePresetId, brand: BrandColors): TenantTheme {
  switch (preset) {
    case 'institucional':
      return institucional(brand);
    case 'barra-oscura':
      return barraOscura(brand);
    case 'alto-contraste':
      return altoContraste(brand);
    default: {
      const exhaustive: never = preset;
      throw new Error(`Tema listo desconocido: ${exhaustive}`);
    }
  }
}
