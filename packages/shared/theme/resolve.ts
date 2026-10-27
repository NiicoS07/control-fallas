/**
 * resolveTheme: función pura que combina el tema personalizado (si existe)
 * con los colores de marca para producir todos los tokens finales, en sus
 * variantes claro y oscuro. La usan la web, el escritorio y, más adelante,
 * los correos — así que no depende del DOM ni de Next.js.
 *
 * Regla central (ticket tema-base): sin personalización, cada token se
 * deriva de los colores actuales con los mismos valores que ya se ven hoy en
 * la web, para que `resolveTheme` sobre un tema nulo no cambie nada.
 */

import type { TenantTheme } from './schema';
import type { HexColor } from './contrast';
import { contrastRatio, mixHex, readableTextOn, relativeLuminance } from './contrast';

const MIN_CONTRAST = 4.5;

export interface BrandColors {
  primaryColor: HexColor;
  accentColor: HexColor;
  secondaryColor: HexColor;
}

export interface NavbarTokens {
  bg: HexColor;
  text: HexColor;
  active: HexColor;
}

export interface FooterTokens {
  bg: HexColor;
  text: HexColor;
  link: HexColor;
}

export interface ButtonPrimaryTokens {
  /** `'transparent'` cuando `invert` está encendido: el relleno pasa al contorno. */
  bg: HexColor | 'transparent';
  text: HexColor;
  hoverBg: HexColor;
  /** Color del borde visible; coincide con `bg` (invisible) cuando no está invertido. */
  border: HexColor | 'transparent';
  invert: boolean;
}

export interface ButtonSecondaryTokens {
  border: HexColor;
  text: HexColor;
  /** `'transparent'` de contorno (hoy); un color real cuando `invert` rellena el botón. */
  bg: HexColor | 'transparent';
  /**
   * Fondo final en `:hover` (fixup de la revisión: antes el CSS improvisaba
   * un `color-mix(... 10%, transparent)` pensado solo para el contorno, que
   * con el relleno invertido dejaba el botón casi invisible). Siempre un hex
   * real — nunca 'transparent' — y siempre con >= 4.5:1 contra `text` por
   * construcción (ver `hoverBackgroundFor`), para que el CSS no tenga que
   * adivinar ni el color de fondo ni si el contraste alcanza.
   */
  hoverBg: HexColor;
  invert: boolean;
}

export interface ThemeTokens {
  navbar: NavbarTokens;
  footer: FooterTokens;
  buttonPrimary: ButtonPrimaryTokens;
  buttonSecondary: ButtonSecondaryTokens;
}

export interface ResolvedTheme {
  light: ThemeTokens;
  dark: ThemeTokens;
}

// Footer hoy no se deriva de la marca: usa el zinc-800/zinc-900 fijo de
// siempre (ver LayoutContent.tsx), independiente de primaryColor. Esto
// preserva "con theme = null, la web se ve igual que hoy" exactamente.
const FOOTER_DEFAULT_BG_LIGHT: HexColor = '#27272A'; // zinc-800
const FOOTER_DEFAULT_BG_DARK: HexColor = '#18181B'; // zinc-900
const FOOTER_DEFAULT_TEXT: HexColor = '#D1D5DB'; // gray-300 (igual en ambos modos: el footer ya es oscuro)

/**
 * Fondo real de la página detrás de elementos sin fondo propio (el botón
 * secundario, que es solo texto/borde) — el mismo `bg-slate-50`/
 * `dark:bg-zinc-900` del `<body>` en `apps/web/src/app/layout.tsx`. Única
 * fuente para esta constante: el editor (`theme-editor.ts`, el aviso de
 * contraste) y los temas listos (`presets.ts`, "Alto contraste") deben medir
 * siempre contra el mismo fondo, nunca cada uno con su propia copia (eso fue
 * el hallazgo #1 de la revisión de este ticket: "Alto contraste" medía
 * contra blanco puro en vez de este fondo real, levemente más oscuro, y por
 * eso un color secundario claro podía quedar bajo 7:1 contra la página
 * verdadera aunque pasara contra blanco).
 */
export const PAGE_BACKGROUND_LIGHT: HexColor = '#F8FAFC'; // bg-slate-50
export const PAGE_BACKGROUND_DARK: HexColor = '#18181B'; // dark:bg-zinc-900

/**
 * Ajuste automático de un fondo para modo oscuro (sin pedir un segundo
 * color en los datos): un fondo muy claro se oscurece para no deslumbrar
 * sobre una interfaz oscura; uno casi negro se aclara un poco para no
 * perderse contra la página. Los colores de marca típicos (tonos medios o
 * saturados, como el primario/acento por defecto) caen fuera de ambos
 * umbrales y no cambian — así el navbar y los botones sin personalizar se
 * ven igual en modo oscuro que hoy.
 */
export function adjustColorForDarkMode(hex: HexColor): HexColor {
  const lum = relativeLuminance(hex);
  if (lum > 0.55) return mixHex(hex, '#000000', 0.3);
  if (lum < 0.02) return mixHex(hex, '#FFFFFF', 0.22);
  return hex;
}

/** Variante oscura del footer: siempre un poco más oscuro que el claro, para
 * que siga leyéndose como parte de una página oscura (igual que hoy, que pasa
 * de zinc-800 a zinc-900 sin que eso dependa de la marca). */
function footerDarkBg(lightBg: HexColor, customized: boolean): HexColor {
  if (!customized) return FOOTER_DEFAULT_BG_DARK;
  return mixHex(lightBg, '#000000', 0.15);
}

function resolveNavbar(brand: BrandColors, custom: TenantTheme['navbar']): { light: NavbarTokens; dark: NavbarTokens } {
  const bg = custom?.bg ?? brand.primaryColor;
  const text = custom?.text ?? readableTextOn(bg);
  const active = custom?.active ?? brand.accentColor;
  const light: NavbarTokens = { bg, text, active };
  const dark: NavbarTokens = custom
    ? {
      bg: adjustColorForDarkMode(bg),
      text: custom?.text ?? readableTextOn(adjustColorForDarkMode(bg)),
      active: adjustColorForDarkMode(active),
    }
    : light;
  return { light, dark };
}

/**
 * Texto (o enlace) del footer para un modo concreto. Sin personalizar, se
 * deriva por contraste contra el fondo real de ese modo — igual que el
 * navbar — en vez de quedar fijo en `FOOTER_DEFAULT_TEXT` sin importar qué
 * fondo se haya elegido (ver `footerDarkBg`: el fondo sí puede cambiar por
 * institución). Sin ningún `bg` personalizado tampoco, se mantiene el valor
 * fijo de siempre, para no romper la regresión visual con `theme = null`.
 *
 * Personalizado, se respeta tal cual el valor elegido salvo que ya no
 * alcance el contraste mínimo contra el fondo real de ESE modo (hallazgo de
 * la revisión de la parte 1: un `footer.text`/`footer.link` fijado sin tocar
 * `footer.bg` nunca se reverificaba contra el fondo oscuro por defecto). En
 * ese caso se readapta solo para ese modo — nunca se ignora la elección del
 * usuario en el modo donde sigue siendo legible.
 */
function resolveFooterTextLike(customValue: HexColor | undefined, bgCustomized: boolean, bg: HexColor): HexColor {
  if (customValue === undefined) {
    return bgCustomized ? readableTextOn(bg) : FOOTER_DEFAULT_TEXT;
  }
  return contrastRatio(customValue, bg) >= MIN_CONTRAST ? customValue : readableTextOn(bg);
}

/** Igual criterio que `resolveFooterTextLike`, pero el valor derivado (sin
 * personalizar) es el texto ya resuelto de ese modo, no un fijo aparte —
 * así el enlace sigue al texto a menos que la institución lo distinga. */
function resolveFooterLink(customLink: HexColor | undefined, resolvedText: HexColor, bg: HexColor): HexColor {
  if (customLink === undefined) return resolvedText;
  return contrastRatio(customLink, bg) >= MIN_CONTRAST ? customLink : readableTextOn(bg);
}

function resolveFooter(custom: TenantTheme['footer']): { light: FooterTokens; dark: FooterTokens } {
  const bgCustomized = Boolean(custom?.bg);
  const bgLight = custom?.bg ?? FOOTER_DEFAULT_BG_LIGHT;
  const bgDark = footerDarkBg(bgLight, bgCustomized);

  const textLight = resolveFooterTextLike(custom?.text, bgCustomized, bgLight);
  const textDark = resolveFooterTextLike(custom?.text, bgCustomized, bgDark);

  const linkLight = resolveFooterLink(custom?.link, textLight, bgLight);
  const linkDark = resolveFooterLink(custom?.link, textDark, bgDark);

  return {
    light: { bg: bgLight, text: textLight, link: linkLight },
    dark: { bg: bgDark, text: textDark, link: linkDark },
  };
}

/**
 * Fixup de la revisión de este ticket: un hover improvisado en CSS (reusar
 * el mismo tono de marca que el texto, o mezclar hacia transparente) podía
 * quedar en ~1.85:1 de contraste o directamente invisible con botones
 * invertidos. Esta función SIEMPRE devuelve un fondo con `contrastRatio(text,
 * resultado) >= target`: parte de `base` (el tinte "ideal", el que mejor se
 * ve) y, solo si no alcanza, se mueve hacia blanco o negro — el que dé más
 * contraste contra `text` — en pasos de 5%. Nunca puede fallar: en el límite
 * (mezcla 100%), `contrastRatio(text, blanco) * contrastRatio(text, negro) ===
 * 21` siempre (propiedad de la fórmula de contraste de WCAG), así que el
 * mayor de los dos es siempre >= sqrt(21) ≈ 4.58, por encima del mínimo
 * (4.5). Cuanto más alto el contraste ya en `base`, menos se aleja del tinte
 * original — en el caso común (colores de marca típicos) ni se mueve.
 */
function hoverBackgroundFor(base: HexColor, text: HexColor, target = MIN_CONTRAST): HexColor {
  if (contrastRatio(text, base) >= target) return base;
  const toward: HexColor = contrastRatio(text, '#FFFFFF') >= contrastRatio(text, '#000000') ? '#FFFFFF' : '#000000';
  let amount = 0;
  let candidate: HexColor = base;
  while (contrastRatio(text, candidate) < target && amount < 1) {
    amount = Math.min(1, amount + 0.05);
    candidate = mixHex(base, toward, amount);
  }
  return candidate;
}

// Tintes de partida para `hoverBackgroundFor` (ver ahí la garantía de
// contraste): sutiles a propósito, para que el hover se sienta como un
// matiz y no un cambio brusco — `hoverBackgroundFor` los empuja más solo si
// hiciera falta para llegar a 4.5:1.
const HOVER_TINT_PRIMARY_INVERTED = 0.16; // tinte del acento sobre la página, para el contorno invertido
const HOVER_TINT_SECONDARY_OUTLINE = 0.10; // igual al 10% que ya usaba el CSS de siempre para el contorno
const HOVER_DARKEN_SECONDARY_FILLED = 0.12; // oscurece el relleno, como ya hace cualquier botón sólido en hover

/**
 * `invert` (ticket branding-logo-botones) cambia el botón principal de
 * relleno a contorno reusando los mismos colores: `bg` pasa a `text`/`border`
 * (ya no hay recuadro, por eso `bg` literalmente se vuelve 'transparent' —
 * no un color de página, para que funcione sobre cualquier superficie, igual
 * que hoy funciona `border: 1px solid transparent` sin invertir).
 *
 * El hover sin invertir no cambia (mismo `hoverBg` sólido de siempre).
 * Invertido, el hover pasa a ser un tinte del acento sobre el fondo de la
 * página (`hoverBackgroundFor`), con el mismo texto de marca que ya se usa
 * en reposo — nunca el texto sobre un fondo de la misma familia de color
 * (el bug que reportó la revisión).
 */
function resolveButtonPrimary(brand: BrandColors, custom: TenantTheme['buttonPrimary']): { light: ButtonPrimaryTokens; dark: ButtonPrimaryTokens } {
  const bg = custom?.bg ?? brand.primaryColor;
  const hoverAccent = custom?.hoverBg ?? brand.accentColor;
  const invert = custom?.invert ?? false;

  function build(resolvedBg: HexColor, resolvedHoverAccent: HexColor, pageBg: HexColor): ButtonPrimaryTokens {
    if (!invert) {
      return {
        bg: resolvedBg,
        text: custom?.text ?? readableTextOn(resolvedBg),
        hoverBg: resolvedHoverAccent,
        border: 'transparent',
        invert: false,
      };
    }
    const text = custom?.text ?? resolvedBg;
    const hoverBase = mixHex(pageBg, resolvedHoverAccent, HOVER_TINT_PRIMARY_INVERTED);
    return {
      bg: 'transparent',
      text,
      hoverBg: hoverBackgroundFor(hoverBase, text),
      border: resolvedBg,
      invert: true,
    };
  }

  const light = build(bg, hoverAccent, PAGE_BACKGROUND_LIGHT);
  const dark = custom ? build(adjustColorForDarkMode(bg), adjustColorForDarkMode(hoverAccent), PAGE_BACKGROUND_DARK) : light;
  return { light, dark };
}

// El botón secundario (contorno) hoy siempre se aclara en modo oscuro con
// `color-mix(in srgb, secondaryColor 55%, white)` (ver `.dark .btn-secondary`
// en globals.css antes de este ticket) — a diferencia del navbar y el botón
// principal, que no cambian. CSS color-mix pesa el PRIMER color al 55%, así
// que el blanco aporta el 45% restante: se mantiene ese mismo aclarado fijo
// (no el umbral genérico de `adjustColorForDarkMode`) para que el valor por
// defecto siga siendo exactamente el de hoy.
const BUTTON_SECONDARY_DARK_WHITE_MIX = 0.45;

/**
 * `invert` (ticket branding-logo-botones) cambia el botón secundario de
 * contorno (hoy) a relleno, reusando el mismo color: `border` pasa a `bg`.
 * El texto, si no está personalizado, se deriva por contraste contra ese
 * nuevo fondo (igual patrón que el resto de los grupos) en vez de quedar en
 * el mismo tono que el fondo, que sería ilegible.
 *
 * `hoverBg` (fixup de la revisión): antes el CSS mezclaba `border` 10% sobre
 * transparente SIEMPRE, pensado para el contorno (ahí funciona: un tinte
 * leve sobre lo que sea que esté detrás). Con el relleno invertido, ese
 * mismo cálculo convertía un botón sólido en uno casi transparente al pasar
 * el mouse — exactamente lo opuesto al feedback que un hover debería dar.
 * Ahora se resuelve en los dos sentidos: sin invertir, un tinte de 10% sobre
 * el fondo de la página (mismo resultado visual que el `color-mix` de
 * siempre, ya que mezclar X% sobre transparente y luego pintarlo sobre un
 * fondo sólido da matemáticamente el mismo color que mezclar X% directo
 * contra ese fondo); invertido, el relleno se oscurece un poco (como
 * cualquier botón sólido en hover). `hoverBackgroundFor` garantiza >= 4.5:1
 * contra el texto en ambos casos.
 */
function resolveButtonSecondary(brand: BrandColors, custom: TenantTheme['buttonSecondary']): { light: ButtonSecondaryTokens; dark: ButtonSecondaryTokens } {
  const border = custom?.border ?? brand.secondaryColor;
  const text = custom?.text ?? brand.secondaryColor;
  const invert = custom?.invert ?? false;

  const borderDark = mixHex(border, '#FFFFFF', BUTTON_SECONDARY_DARK_WHITE_MIX);
  const textDarkBase = mixHex(text, '#FFFFFF', BUTTON_SECONDARY_DARK_WHITE_MIX);

  function build(resolvedBorder: HexColor, nonInvertedText: HexColor, pageBg: HexColor): ButtonSecondaryTokens {
    if (!invert) {
      const hoverBase = mixHex(pageBg, resolvedBorder, HOVER_TINT_SECONDARY_OUTLINE);
      return {
        border: resolvedBorder,
        text: nonInvertedText,
        bg: 'transparent',
        hoverBg: hoverBackgroundFor(hoverBase, nonInvertedText),
        invert: false,
      };
    }
    const filledText = custom?.text ?? readableTextOn(resolvedBorder);
    const hoverBase = mixHex(resolvedBorder, '#000000', HOVER_DARKEN_SECONDARY_FILLED);
    return {
      border: resolvedBorder,
      text: filledText,
      bg: resolvedBorder,
      hoverBg: hoverBackgroundFor(hoverBase, filledText),
      invert: true,
    };
  }

  const light = build(border, text, PAGE_BACKGROUND_LIGHT);
  const dark = build(borderDark, textDarkBase, PAGE_BACKGROUND_DARK);
  return { light, dark };
}

/**
 * Resuelve todos los tokens finales. `theme` es el JSON crudo ya validado
 * (o null/undefined si la institución no personalizó nada): esta función no
 * vuelve a validar, así que no debe recibir datos sin pasar por
 * `validateTenantTheme` primero.
 */
export function resolveTheme(brand: BrandColors, theme: TenantTheme | null | undefined): ResolvedTheme {
  const navbar = resolveNavbar(brand, theme?.navbar);
  const footer = resolveFooter(theme?.footer);
  const buttonPrimary = resolveButtonPrimary(brand, theme?.buttonPrimary);
  const buttonSecondary = resolveButtonSecondary(brand, theme?.buttonSecondary);

  return {
    light: {
      navbar: navbar.light,
      footer: footer.light,
      buttonPrimary: buttonPrimary.light,
      buttonSecondary: buttonSecondary.light,
    },
    dark: {
      navbar: navbar.dark,
      footer: footer.dark,
      buttonPrimary: buttonPrimary.dark,
      buttonSecondary: buttonSecondary.dark,
    },
  };
}
