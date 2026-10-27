// Función pura: sin IO, para poder probarla directo con node:test (ver
// branding-snapshot-theme.test.js). Import relativo (no el alias @shared):
// este archivo se ejecuta tanto vía webpack (que sí resuelve el alias) como
// vía `require()` directo en los tests, que no lo resuelve.
import { resolveTheme, type ThemeTokens } from '../../../../packages/shared/theme';

/**
 * Deriva los tokens de tema (navbar/botones) para un `brandingSnapshot`
 * guardado en `electron-store`. Una instalación existente, actualizada sin
 * borrar el store, puede tener un snapshot del formato de antes de este
 * ticket: sin `theme`, pero con `primaryColor`/`accentColor`. Sin este
 * respaldo, el renderer vería `theme` ausente y caería al azul genérico de
 * `global.css` en vez del color real de la institución — hasta el próximo
 * refresh exitoso, o indefinidamente si la app está sin red.
 */
export function deriveSnapshotTheme(snapshot: any): ThemeTokens | null {
  if (!snapshot) return null;
  if (snapshot.theme) return snapshot.theme;
  if (!snapshot.primaryColor) return null;
  return resolveTheme({
    primaryColor: snapshot.primaryColor,
    accentColor: snapshot.accentColor || snapshot.primaryColor,
    secondaryColor: snapshot.secondaryColor || snapshot.primaryColor,
  }, null).light;
}
