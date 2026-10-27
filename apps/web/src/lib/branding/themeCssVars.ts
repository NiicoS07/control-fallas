// Plain data module (no "use client"/"server-only"): el root layout
// (servidor) y cualquier previsualización cliente (editor, parte 2) pueden
// usarlo para construir el mismo <style> a partir de un ResolvedTheme.
import type { ResolvedTheme } from "@control-fallas/shared";

const HEX_COLOR_PATTERN = /^#[0-9A-Fa-f]{6}$/;

// Si algo corrupto llegara a pasar los validadores de arriba, esto evita que
// un valor no-hex se cuele en un <style> inyectado con dangerouslySetInnerHTML.
function safeHex(value: string, fallback: string): string {
  return HEX_COLOR_PATTERN.test(value) ? value : fallback;
}

// bg/border de los botones (ticket branding-logo-botones) pueden ser el
// literal 'transparent' (contorno, invert apagado en el principal o
// encendido en el secundario) además de un hex: a diferencia de safeHex,
// este también deja pasar 'transparent' tal cual.
function safeButtonColor(value: string, fallback: string): string {
  return value === 'transparent' || HEX_COLOR_PATTERN.test(value) ? value : fallback;
}

/**
 * Declaraciones `--theme-*` de un modo, sin el selector que las envuelve.
 * Exportada para que la vista previa del editor (tema-editor) pueda armar
 * el mismo CSS pero en un selector propio (la raíz del bloque de vista
 * previa, no `:root`), con exactamente el mismo mapeo de variables que usa
 * la app real — así la vista previa no puede divergir silenciosamente.
 */
export function themeTokenDeclarations(tokens: ResolvedTheme["light"]): string {
  return [
    `--theme-navbar-bg: ${safeHex(tokens.navbar.bg, "#1D3A6B")};`,
    `--theme-navbar-text: ${safeHex(tokens.navbar.text, "#FFFFFF")};`,
    `--theme-navbar-active: ${safeHex(tokens.navbar.active, "#2F5FB8")};`,
    `--theme-footer-bg: ${safeHex(tokens.footer.bg, "#27272A")};`,
    `--theme-footer-text: ${safeHex(tokens.footer.text, "#D1D5DB")};`,
    `--theme-footer-link: ${safeHex(tokens.footer.link, "#D1D5DB")};`,
    `--theme-button-primary-bg: ${safeButtonColor(tokens.buttonPrimary.bg, "#1D3A6B")};`,
    `--theme-button-primary-text: ${safeHex(tokens.buttonPrimary.text, "#FFFFFF")};`,
    `--theme-button-primary-hover-bg: ${safeHex(tokens.buttonPrimary.hoverBg, "#2F5FB8")};`,
    `--theme-button-primary-border: ${safeButtonColor(tokens.buttonPrimary.border, "transparent")};`,
    `--theme-button-secondary-border: ${safeHex(tokens.buttonSecondary.border, "#1D3A6B")};`,
    `--theme-button-secondary-text: ${safeHex(tokens.buttonSecondary.text, "#1D3A6B")};`,
    `--theme-button-secondary-bg: ${safeButtonColor(tokens.buttonSecondary.bg, "transparent")};`,
    `--theme-button-secondary-hover-bg: ${safeHex(tokens.buttonSecondary.hoverBg, "#1D3A6B")};`,
  ].join(' ');
}

/**
 * CSS de las variables `--theme-*` (ticket tema-base): claro en `:root`,
 * oscuro bajo `.dark` (misma clase que ya usa el resto de la web para el
 * modo oscuro). Así los componentes solo escriben `var(--theme-navbar-bg)`
 * una vez y el cambio de modo es automático, sin variantes `dark:` por
 * componente.
 */
export function buildThemeStyleTag(theme: ResolvedTheme): string {
  return `:root { ${themeTokenDeclarations(theme.light)} } .dark { ${themeTokenDeclarations(theme.dark)} }`;
}
