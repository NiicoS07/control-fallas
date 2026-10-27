/**
 * Esquema del tema por institución (ticket tema-base, versión 1). Primera
 * entrega: navbar, footer y botones principal/secundario — el resto de la
 * web sigue con --brand-*. Un color por elemento; el modo oscuro se deriva
 * automáticamente (ver resolve.ts), así que el dato nunca guarda dos colores
 * por token.
 *
 * `validateTenantTheme` es la única puerta de entrada desde datos externos
 * (PUT de branding, y más adelante el editor): rechaza claves desconocidas y
 * cualquier valor que no sea un hex de 6 dígitos, para que el JSON no pueda
 * usarse para inyectar CSS arbitrario.
 */

import type { HexColor } from './contrast';

export interface TenantThemeNavbar {
  bg?: HexColor;
  text?: HexColor;
  active?: HexColor;
}

export interface TenantThemeFooter {
  bg?: HexColor;
  text?: HexColor;
  link?: HexColor;
}

export interface TenantThemeButtonPrimary {
  bg?: HexColor;
  text?: HexColor;
  hoverBg?: HexColor;
  /** Invierte de relleno a contorno (ticket branding-logo-botones), usando los mismos colores. Apagado por defecto: igual que hoy. */
  invert?: boolean;
}

export interface TenantThemeButtonSecondary {
  border?: HexColor;
  text?: HexColor;
  /** Invierte de contorno a relleno (ticket branding-logo-botones), usando los mismos colores. Apagado por defecto: igual que hoy. */
  invert?: boolean;
}

export interface TenantTheme {
  schemaVersion: 1;
  navbar?: TenantThemeNavbar;
  footer?: TenantThemeFooter;
  buttonPrimary?: TenantThemeButtonPrimary;
  buttonSecondary?: TenantThemeButtonSecondary;
}

/**
 * Patrón de un hex de 6 dígitos. Exportado (fixup de la revisión de
 * branding-logo-botones, hallazgo #3) para que el editor no mantenga su
 * propia copia literal sincronizada a mano (ver `AparienciaAvanzada.tsx`).
 */
export const HEX_COLOR_PATTERN = /^#[0-9A-Fa-f]{6}$/;

const THEME_GROUPS: Record<string, readonly string[]> = {
  navbar: ['bg', 'text', 'active'],
  footer: ['bg', 'text', 'link'],
  buttonPrimary: ['bg', 'text', 'hoverBg', 'invert'],
  buttonSecondary: ['border', 'text', 'invert'],
};

/** Campos booleanos (no-hex) de cualquier grupo: hoy solo "invert". */
const BOOLEAN_FIELDS = new Set(['invert']);

const ALLOWED_TOP_LEVEL_KEYS = new Set(['schemaVersion', ...Object.keys(THEME_GROUPS)]);

export type ThemeValidationResult =
  | { ok: true; value: TenantTheme | null }
  | { ok: false; error: string };

/**
 * Valida un tema completo. `raw === null` es válido (limpia el tema: vuelve
 * todo a lo derivado). `raw === undefined` NO es una entrada válida para
 * este validador — el llamador decide qué hacer con un campo ausente
 * (conservar lo publicado), igual que ya hace con logoFondoActivo.
 */
export function validateTenantTheme(raw: unknown): ThemeValidationResult {
  if (raw === null) return { ok: true, value: null };
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'El tema debe ser un objeto JSON o null' };
  }

  const obj = raw as Record<string, unknown>;
  for (const key of Object.keys(obj)) {
    if (!ALLOWED_TOP_LEVEL_KEYS.has(key)) {
      return { ok: false, error: `Clave de tema desconocida: ${key}` };
    }
  }

  if (obj.schemaVersion !== undefined && obj.schemaVersion !== 1) {
    return { ok: false, error: 'schemaVersion de tema no soportada (solo 1)' };
  }

  const value: TenantTheme = { schemaVersion: 1 };

  for (const [group, fields] of Object.entries(THEME_GROUPS)) {
    const groupRaw = obj[group];
    if (groupRaw === undefined) continue;
    if (typeof groupRaw !== 'object' || groupRaw === null || Array.isArray(groupRaw)) {
      return { ok: false, error: `${group} debe ser un objeto` };
    }
    const groupObj = groupRaw as Record<string, unknown>;
    const allowedFields = new Set(fields);
    for (const fieldKey of Object.keys(groupObj)) {
      if (!allowedFields.has(fieldKey)) {
        return { ok: false, error: `Clave desconocida en ${group}: ${fieldKey}` };
      }
    }
    const resolvedGroup: Record<string, HexColor | boolean> = {};
    for (const field of fields) {
      const fieldValue = groupObj[field];
      if (fieldValue === undefined) continue;
      if (BOOLEAN_FIELDS.has(field)) {
        if (typeof fieldValue !== 'boolean') {
          return { ok: false, error: `${group}.${field} debe ser true o false` };
        }
        // `invert: false` explícito es idéntico a no mandarlo: no se guarda,
        // para que el tema siga siendo "sin ningún grupo personalizado" (y
        // se normalice a null al publicar) cuando nada más cambió.
        if (fieldValue) resolvedGroup[field] = true;
        continue;
      }
      if (typeof fieldValue !== 'string' || !HEX_COLOR_PATTERN.test(fieldValue)) {
        return { ok: false, error: `${group}.${field} debe ser un color hex #RRGGBB` };
      }
      resolvedGroup[field] = fieldValue.toUpperCase();
    }
    if (Object.keys(resolvedGroup).length > 0) {
      (value as any)[group] = resolvedGroup;
    }
  }

  return { ok: true, value };
}
