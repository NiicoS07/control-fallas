"use client";

import { useId, useState } from "react";
import { ChevronDown, ChevronRight, Moon, RotateCcw, Sun } from "lucide-react";
import {
  generateThemePreset,
  resolveTheme,
  THEME_PRESET_IDS,
  THEME_PRESET_LABELS,
  type BrandColors,
  type TenantTheme,
} from "@control-fallas/shared";
import {
  applyThemePreset,
  groupContrastWarning,
  INVERTIBLE_GROUPS,
  isGroupCustomized,
  isGroupInverted,
  matchingPreset,
  resetThemeGroup,
  setGroupInvert,
  setThemeField,
  THEME_GROUP_FIELDS,
  THEME_GROUP_KEYS,
  THEME_GROUP_LABELS,
  type ThemeGroupKey,
} from "../../../_lib/theme-editor";
import { ThemePreview, type PreviewSurfaceTheme } from "./ThemePreview";

type AparienciaAvanzadaProps = {
  brand: BrandColors;
  theme: TenantTheme | null;
  onThemeChange: (theme: TenantTheme | null) => void;
  displayName: string;
  logoUrl: string | null;
  logoFondoActivo: boolean;
  logoFondoColor: string;
  logoPadding: number;
  logoRadiusPercent: number;
  logoSizeWeb: number;
  logoSizeDesktop: number;
};

const HEX_COLOR_PATTERN = /^#[0-9A-Fa-f]{6}$/;

function ContrastNotice({ brand, theme, group }: { brand: BrandColors; theme: TenantTheme | null; group: ThemeGroupKey }) {
  const light = groupContrastWarning(brand, theme, group, "light");
  const dark = groupContrastWarning(brand, theme, group, "dark");
  if (!light && !dark) return null;
  return (
    <div className="mt-2 space-y-1 rounded-md bg-amber-50 p-2 text-xs text-amber-800">
      {light && <p>Contraste en modo claro: {light.ratio.toFixed(1)}:1 (mínimo recomendado {light.min}:1).</p>}
      {dark && <p>Contraste en modo oscuro: {dark.ratio.toFixed(1)}:1 (mínimo recomendado {dark.min}:1).</p>}
    </div>
  );
}

function ThemeGroupEditor({
  brand,
  theme,
  group,
  onThemeChange,
}: {
  brand: BrandColors;
  theme: TenantTheme | null;
  group: ThemeGroupKey;
  onThemeChange: (theme: TenantTheme | null) => void;
}) {
  const customized = isGroupCustomized(theme, group);
  const effective = resolveTheme(brand, theme).light[group] as unknown as Record<string, string>;
  const idPrefix = useId();
  const invertible = INVERTIBLE_GROUPS.includes(group);
  const inverted = invertible && isGroupInverted(theme, group);

  // `bg`/`border` pueden resolver a 'transparent' cuando el grupo está
  // invertido (ver resolve.ts): el selector de color sigue mostrando el
  // color de relleno de base (el mismo que se usaría sin invertir), que
  // sigue siendo el valor que este campo edita.
  function swatchValue(field: string): string {
    const resolved = effective[field];
    if (resolved && HEX_COLOR_PATTERN.test(resolved)) return resolved;
    const custom = (theme?.[group] as Record<string, string> | undefined)?.[field];
    if (custom && HEX_COLOR_PATTERN.test(custom)) return custom;
    return group === "buttonSecondary" ? brand.secondaryColor : brand.primaryColor;
  }

  return (
    <div className="rounded-lg border border-[var(--cf-borde)] p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h4 className="text-sm font-semibold">{THEME_GROUP_LABELS[group]}</h4>
          <span
            className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
              customized ? "bg-emerald-50 text-emerald-700" : "bg-[var(--cf-fondo)] text-[var(--cf-gris-texto)]"
            }`}
          >
            {customized ? "personalizado" : "por defecto"}
          </span>
        </div>
        <div className="flex items-center gap-2">
          {invertible && (
            <button
              type="button"
              aria-pressed={inverted}
              onClick={() => onThemeChange(setGroupInvert(theme, group, !inverted))}
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs hover:bg-[var(--cf-fondo)] ${
                inverted ? "border-[var(--cf-boton)] bg-[var(--cf-boton)] text-white hover:bg-[var(--cf-boton)]" : "border-[var(--cf-borde)]"
              }`}
            >
              Invertir
            </button>
          )}
          <button
            type="button"
            onClick={() => onThemeChange(resetThemeGroup(theme, group))}
            disabled={!customized}
            className="inline-flex items-center gap-1 rounded-md border border-[var(--cf-borde)] px-2 py-1 text-xs hover:bg-[var(--cf-fondo)] disabled:opacity-40"
          >
            <RotateCcw className="h-3 w-3" />
            Restablecer este grupo
          </button>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
        {THEME_GROUP_FIELDS[group].map(({ field, label }) => {
          const inputId = `${idPrefix}-${field}`;
          return (
            <div key={field}>
              <label htmlFor={inputId} className="block text-xs font-medium text-[var(--cf-gris-texto)]">
                {label}
              </label>
              <input
                id={inputId}
                type="color"
                value={swatchValue(field)}
                onChange={(e) => onThemeChange(setThemeField(theme, group, field, e.target.value.toUpperCase()))}
                className="mt-1 h-8 w-full rounded-md border border-[var(--cf-borde)]"
              />
            </div>
          );
        })}
      </div>

      <ContrastNotice brand={brand} theme={theme} group={group} />
    </div>
  );
}

export function AparienciaAvanzada({
  brand,
  theme,
  onThemeChange,
  displayName,
  logoUrl,
  logoFondoActivo,
  logoFondoColor,
  logoPadding,
  logoRadiusPercent,
  logoSizeWeb,
  logoSizeDesktop,
}: AparienciaAvanzadaProps) {
  const [open, setOpen] = useState(false);
  const [surface, setSurface] = useState<PreviewSurfaceTheme>("web");
  const [darkMode, setDarkMode] = useState(false);
  const activePreset = matchingPreset(theme, brand);

  return (
    <div className="rounded-lg border border-[var(--cf-borde)] bg-[var(--cf-superficie)]">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between gap-2 p-4 text-left"
      >
        <span className="text-sm font-semibold">Apariencia avanzada</span>
        {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
      </button>

      {open && (
        <div className="space-y-4 border-t border-[var(--cf-borde)] p-4">
          <div>
            <p className="text-xs font-medium text-[var(--cf-gris-texto)]">Temas listos (a partir de los colores de la institución)</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {THEME_PRESET_IDS.map((presetId) => (
                <button
                  key={presetId}
                  type="button"
                  aria-pressed={activePreset === presetId}
                  onClick={() => onThemeChange(applyThemePreset(theme, generateThemePreset(presetId, brand)))}
                  className={`rounded-md border px-3 py-1.5 text-xs font-medium hover:bg-[var(--cf-fondo)] ${
                    activePreset === presetId
                      ? "border-[var(--cf-boton)] bg-[var(--cf-boton)] text-white hover:bg-[var(--cf-boton)]"
                      : "border-[var(--cf-borde)]"
                  }`}
                >
                  {THEME_PRESET_LABELS[presetId]}
                </button>
              ))}
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <div className="space-y-3">
              {THEME_GROUP_KEYS.map((group) => (
                <ThemeGroupEditor key={group} brand={brand} theme={theme} group={group} onThemeChange={onThemeChange} />
              ))}
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div role="tablist" aria-label="Superficie de la vista previa" className="flex gap-1 rounded-md border border-[var(--cf-borde)] p-0.5">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={surface === "web"}
                    onClick={() => setSurface("web")}
                    className={`rounded px-2 py-1 text-xs font-medium ${surface === "web" ? "bg-[var(--cf-boton)] text-white" : ""}`}
                  >
                    Web
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={surface === "escritorio"}
                    onClick={() => setSurface("escritorio")}
                    className={`rounded px-2 py-1 text-xs font-medium ${surface === "escritorio" ? "bg-[var(--cf-boton)] text-white" : ""}`}
                  >
                    Escritorio
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setDarkMode((v) => !v)}
                  aria-pressed={darkMode}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[var(--cf-borde)] px-2 py-1 text-xs font-medium hover:bg-[var(--cf-fondo)]"
                >
                  {darkMode ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
                  Modo {darkMode ? "claro" : "oscuro"}
                </button>
              </div>

              <ThemePreview
                brand={brand}
                theme={theme}
                displayName={displayName}
                logoUrl={logoUrl}
                logoFondoActivo={logoFondoActivo}
                logoFondoColor={logoFondoColor}
                logoPadding={logoPadding}
                logoRadiusPercent={logoRadiusPercent}
                logoSizeWeb={logoSizeWeb}
                logoSizeDesktop={logoSizeDesktop}
                surface={surface}
                darkMode={darkMode}
              />
              <p className="text-xs text-[var(--cf-gris-texto)]">Vista previa en vivo, no afecta a usuarios reales hasta publicar.</p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
