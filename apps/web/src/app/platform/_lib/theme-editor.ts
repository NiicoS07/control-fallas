/**
 * Estado puro del editor de "Apariencia avanzada" (ticket tema-editor):
 * por defecto vs. personalizado por grupo, edición de un campo, restablecer
 * un grupo y el aviso de contraste no bloqueante. Sin DOM ni React, para
 * poder probarlo directo — el componente solo llama a estas funciones.
 */

import {
  contrastRatio,
  resolveTheme,
  type BrandColors,
  type HexColor,
  type TenantTheme,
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

type ThemeGroupValue = Partial<Record<string, HexColor>>;

function groupOf(theme: TenantTheme | null, group: ThemeGroupKey): ThemeGroupValue | undefined {
  return theme ? (theme[group] as ThemeGroupValue | undefined) : undefined;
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

/** Un tema sin ningún grupo personalizado es, para publicar, lo mismo que "sin tema": se envía `null` para no dejar un objeto vacío guardado donde antes no había ninguno. */
export function normalizeThemeForPublish(theme: TenantTheme | null): TenantTheme | null {
  if (!theme) return null;
  const hasAnyGroup = THEME_GROUP_KEYS.some((group) => isGroupCustomized(theme, group));
  return hasAnyGroup ? theme : null;
}

const MIN_CONTRAST = 4.5;

// La página real detrás del botón secundario (no tiene fondo propio: se ve
// como texto/borde sobre la página) — mismo bg-slate-50/dark:bg-zinc-900
// del <body> en layout.tsx.
const PAGE_BG_LIGHT: HexColor = "#F8FAFC";
const PAGE_BG_DARK: HexColor = "#18181B";

export type ThemeContrastWarning = { ratio: number; min: number };

/**
 * Aviso de contraste no bloqueante de un grupo, en un modo dado: null si
 * pasa el mínimo (4.5:1). navbar/footer/buttonPrimary comparan su propio
 * texto contra su propio fondo; buttonSecondary compara su texto contra la
 * página real, porque no tiene fondo propio.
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
        return contrastRatio(tokens.buttonPrimary.text, tokens.buttonPrimary.bg);
      case "buttonSecondary":
        return contrastRatio(tokens.buttonSecondary.text, mode === "dark" ? PAGE_BG_DARK : PAGE_BG_LIGHT);
    }
  })();
  if (ratio >= MIN_CONTRAST) return null;
  return { ratio, min: MIN_CONTRAST };
}
