// Función pura: sin IO, para poder probarla directo con node:test (ver
// branding-snapshot-theme.test.js). Import relativo (no el alias @shared):
// este archivo se ejecuta tanto vía webpack (que sí resuelve el alias) como
// vía `require()` directo en los tests, que no lo resuelve.
import { resolveTheme, type ThemeTokens } from '../../../../packages/shared/theme';

/**
 * Completa un `buttonPrimary` cacheado que puede venir del formato de antes
 * del ticket branding-logo-botones (fixup de la revisión): sin `border` ni
 * `invert`. Mismo criterio defensivo que ya usa `refreshBranding()` para los
 * 4 campos del logo — un snapshot viejo no debe llegar al renderer con
 * campos no-opcionales (`DesktopThemeTokens`) en `undefined`.
 */
function withButtonPrimaryDefaults(tokens: any): ThemeTokens['buttonPrimary'] {
  return {
    bg: tokens?.bg,
    text: tokens?.text,
    hoverBg: tokens?.hoverBg,
    border: typeof tokens?.border === 'string' ? tokens.border : 'transparent',
    invert: typeof tokens?.invert === 'boolean' ? tokens.invert : false,
  };
}

/**
 * Igual que `withButtonPrimaryDefaults`, para `buttonSecondary`: un snapshot
 * viejo tampoco trae `bg`, `hoverBg` ni `invert` (los tres son nuevos de
 * este mismo ticket — `hoverBg` recién del fixup de la revisión).
 */
function withButtonSecondaryDefaults(tokens: any): ThemeTokens['buttonSecondary'] {
  const border = typeof tokens?.border === 'string' ? tokens.border : undefined;
  return {
    border: tokens?.border,
    text: tokens?.text,
    bg: typeof tokens?.bg === 'string' ? tokens.bg : 'transparent',
    hoverBg: typeof tokens?.hoverBg === 'string' ? tokens.hoverBg : (border ?? 'transparent'),
    invert: typeof tokens?.invert === 'boolean' ? tokens.invert : false,
  };
}

/**
 * Deriva los tokens de tema (navbar/botones) para un `brandingSnapshot`
 * guardado en `electron-store`. Una instalación existente, actualizada sin
 * borrar el store, puede tener un snapshot del formato de antes de este
 * ticket: sin `theme`, pero con `primaryColor`/`accentColor`. Sin este
 * respaldo, el renderer vería `theme` ausente y caería al azul genérico de
 * `global.css` en vez del color real de la institución — hasta el próximo
 * refresh exitoso, o indefinidamente si la app está sin red.
 *
 * Si el snapshot SÍ trae `theme` pero de un formato anterior a este ticket
 * (o al fixup de su revisión), los sub-campos nuevos de los botones
 * (`border`/`bg`/`hoverBg`/`invert`) se completan con los mismos defaults
 * que usaría un botón sin invertir — nunca se devuelven `undefined`.
 */
export function deriveSnapshotTheme(snapshot: any): ThemeTokens | null {
  if (!snapshot) return null;
  if (snapshot.theme) {
    return {
      ...snapshot.theme,
      buttonPrimary: withButtonPrimaryDefaults(snapshot.theme.buttonPrimary),
      buttonSecondary: withButtonSecondaryDefaults(snapshot.theme.buttonSecondary),
    };
  }
  if (!snapshot.primaryColor) return null;
  return resolveTheme({
    primaryColor: snapshot.primaryColor,
    accentColor: snapshot.accentColor || snapshot.primaryColor,
    secondaryColor: snapshot.secondaryColor || snapshot.primaryColor,
  }, null).light;
}
