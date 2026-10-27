/**
 * Estado puro del editor de "Apariencia avanzada" (ticket tema-editor):
 * por defecto vs. personalizado por grupo, edición de un campo, restablecer
 * un grupo y el aviso de contraste no bloqueante. Sin DOM ni React, para
 * poder probarlo directo — el componente solo llama a estas funciones.
 */

import {
  contrastRatio,
  generateThemePreset,
  PAGE_BACKGROUND_DARK,
  PAGE_BACKGROUND_LIGHT,
  resolveTheme,
  THEME_PRESET_IDS,
  type BrandColors,
  type HexColor,
  type TenantTheme,
  type ThemePresetId,
} from "@control-fallas/shared";

export type ThemeGroupKey = "navbar" | "footer" | "buttonPrimary" | "buttonSecondary";

export const THEME_GROUP_KEYS: readonly ThemeGroupKey[] = [
  "navbar",
  "footer",
  "buttonPrimary",
  "buttonSecondary",
];

export const THEME_GROUP_LABELS: Record<ThemeGroupKey, string> = {
  navbar: "Navbar",
  footer: "Footer",
  buttonPrimary: "Botón principal",
  buttonSecondary: "Botón secundario",
};

/** Campos editables de cada grupo, con la etiqueta que ve el superadmin. */
export const THEME_GROUP_FIELDS: Record<ThemeGroupKey, ReadonlyArray<{ field: string; label: string }>> = {
  navbar: [
    { field: "bg", label: "Fondo" },
    { field: "text", label: "Texto" },
    { field: "active", label: "Ítem activo" },
  ],
  footer: [
    { field: "bg", label: "Fondo" },
    { field: "text", label: "Texto" },
    { field: "link", label: "Enlaces" },
  ],
  buttonPrimary: [
    { field: "bg", label: "Fondo" },
    { field: "text", label: "Texto" },
    { field: "hoverBg", label: "Fondo en hover" },
  ],
  buttonSecondary: [
    { field: "border", label: "Borde" },
    { field: "text", label: "Texto" },
  ],
};

type ThemeGroupValue = Partial<Record<string, HexColor | boolean>>;

function groupOf(theme: TenantTheme | null, group: ThemeGroupKey): ThemeGroupValue | undefined {
  return theme ? (theme[group] as ThemeGroupValue | undefined) : undefined;
}

/** Grupos con interruptor "Invertir" (ticket branding-logo-botones). */
export const INVERTIBLE_GROUPS: readonly ThemeGroupKey[] = ['buttonPrimary', 'buttonSecondary'];

export function isGroupInverted(theme: TenantTheme | null, group: ThemeGroupKey): boolean {
  return Boolean(groupOf(theme, group)?.invert);
}

/** Fija (o apaga) el interruptor "Invertir" de un grupo sin tocar sus colores. */
export function setGroupInvert(theme: TenantTheme | null, group: ThemeGroupKey, invert: boolean): TenantTheme {
  const currentGroup: Record<string, HexColor | boolean | undefined> = { ...(groupOf(theme, group) ?? {}) };
  if (invert) currentGroup.invert = true;
  else delete currentGroup.invert;
  const rest: Record<string, unknown> = { ...(theme ?? {}), schemaVersion: 1 };
  // Grupo sin ningún campo propio (ni colores ni invert): se quita, igual
  // que resetThemeGroup, para que isGroupCustomized lo siga viendo "por
  // defecto" sin depender de la limpieza de validateTenantTheme al publicar.
  if (Object.keys(currentGroup).length > 0) rest[group] = currentGroup;
  else delete rest[group];
  return rest as unknown as TenantTheme;
}

/** "personalizado" si el grupo tiene al menos un campo propio; "por defecto" si no. */
export function isGroupCustomized(theme: TenantTheme | null, group: ThemeGroupKey): boolean {
  const g = groupOf(theme, group);
  return Boolean(g && Object.keys(g).length > 0);
}

/** Fija un campo de un grupo sin tocar los demás campos del mismo grupo ni otros grupos. */
export function setThemeField(
  theme: TenantTheme | null,
  group: ThemeGroupKey,
  field: string,
  value: HexColor,
): TenantTheme {
  const currentGroup = groupOf(theme, group) ?? {};
  return {
    ...(theme ?? {}),
    schemaVersion: 1,
    [group]: { ...currentGroup, [field]: value },
  } as TenantTheme;
}

/** "Restablecer este grupo": borra la personalización del grupo, vuelve a lo derivado. */
export function resetThemeGroup(theme: TenantTheme | null, group: ThemeGroupKey): TenantTheme | null {
  if (!theme) return null;
  const rest: Record<string, unknown> = { ...theme };
  delete rest[group];
  return rest as unknown as TenantTheme;
}

/** Reemplaza los grupos que traiga el tema listo elegido; no toca los que el preset no fija. */
export function applyThemePreset(theme: TenantTheme | null, preset: TenantTheme): TenantTheme {
  return { ...(theme ?? {}), ...preset, schemaVersion: 1 };
}

/** Compara dos temas campo por campo (los campos conocidos de cada grupo),
 * sin depender del orden de las claves — a diferencia de comparar el JSON
 * como texto, que un `{...a, ...b}` puede reordenar sin cambiar el
 * significado. */
function themesEqual(a: TenantTheme, b: TenantTheme): boolean {
  return THEME_GROUP_KEYS.every((group) => {
    const ga = (groupOf(a, group) ?? {}) as Record<string, HexColor | boolean | undefined>;
    const gb = (groupOf(b, group) ?? {}) as Record<string, HexColor | boolean | undefined>;
    const colorsEqual = THEME_GROUP_FIELDS[group].every(({ field }) => ga[field] === gb[field]);
    // Ningún preset fija "invert": si el tema actual lo tiene encendido en un
    // grupo invertible, ya no coincide con ese preset aunque los colores sí.
    const invertEqual = !INVERTIBLE_GROUPS.includes(group) || Boolean(ga.invert) === Boolean(gb.invert);
    return colorsEqual && invertEqual;
  });
}

/**
 * El tema listo (si alguno) cuyo resultado coincide exactamente con el tema
 * actual, o `null` si no coincide con ninguno (porque no se eligió ninguno
 * todavía, o porque se retocó algo después de elegirlo, o porque queda una
 * personalización en un grupo que ese preset no fija). Derivado en cada
 * llamada a partir de `theme`/`brand` — no hay un "preset seleccionado"
 * guardado por separado que se pueda desincronizar del tema real (p.ej. al
 * descartar cambios o restablecer un grupo): así el botón del tema activo en
 * el editor (`aria-pressed`) siempre refleja el estado real.
 */
export function matchingPreset(theme: TenantTheme | null, brand: BrandColors): ThemePresetId | null {
  if (!theme) return null;
  for (const presetId of THEME_PRESET_IDS) {
    if (themesEqual(generateThemePreset(presetId, brand), theme)) return presetId;
  }
  return null;
}

/** Un tema sin ningún grupo personalizado es, para publicar, lo mismo que "sin tema": se envía `null` para no dejar un objeto vacío guardado donde antes no había ninguno. */
export function normalizeThemeForPublish(theme: TenantTheme | null): TenantTheme | null {
  if (!theme) return null;
  const hasAnyGroup = THEME_GROUP_KEYS.some((group) => isGroupCustomized(theme, group));
  return hasAnyGroup ? theme : null;
}

const MIN_CONTRAST = 4.5;

export type ThemeContrastWarning = { ratio: number; min: number };

/**
 * Fondo real contra el que se lee el texto de un botón: su propio `bg`
 * resuelto, salvo que sea literalmente 'transparent' (botón principal sin
 * invertir hoy; secundario sin invertir hoy, o principal SÍ invertido), en
 * cuyo caso lo que de verdad se ve detrás es la página.
 */
function effectiveButtonBg(bg: HexColor | 'transparent', mode: "light" | "dark"): HexColor {
  if (bg !== 'transparent') return bg;
  return mode === "dark" ? PAGE_BACKGROUND_DARK : PAGE_BACKGROUND_LIGHT;
}

/**
 * Aviso de contraste no bloqueante de un grupo, en un modo dado: null si
 * pasa el mínimo (4.5:1). navbar/footer comparan su propio texto contra su
 * propio fondo; los botones comparan contra lo que de verdad se ve detrás
 * (su propio fondo, o la página si están en contorno — ver `effectiveButtonBg`).
 */
export function groupContrastWarning(
  brand: BrandColors,
  theme: TenantTheme | null,
  group: ThemeGroupKey,
  mode: "light" | "dark",
): ThemeContrastWarning | null {
  const tokens = resolveTheme(brand, theme)[mode];
  const ratio = (() => {
    switch (group) {
      case "navbar":
        return contrastRatio(tokens.navbar.text, tokens.navbar.bg);
      case "footer":
        return contrastRatio(tokens.footer.text, tokens.footer.bg);
      case "buttonPrimary":
        return contrastRatio(tokens.buttonPrimary.text, effectiveButtonBg(tokens.buttonPrimary.bg, mode));
      case "buttonSecondary":
        return contrastRatio(tokens.buttonSecondary.text, effectiveButtonBg(tokens.buttonSecondary.bg, mode));
    }
  })();
  if (ratio >= MIN_CONTRAST) return null;
  return { ratio, min: MIN_CONTRAST };
}
