"use client";

import { useId } from "react";
import { resolveTheme, type BrandColors, type TenantTheme } from "@control-fallas/shared";
import { themeTokenDeclarations } from "@/lib/branding/themeCssVars";
import { BrandedLogo } from "@/components/branding/BrandedLogo";

export type PreviewSurfaceTheme = "web" | "escritorio";

type ThemePreviewProps = {
  brand: BrandColors;
  theme: TenantTheme | null;
  displayName: string;
  logoUrl: string | null;
  logoFondoActivo: boolean;
  logoFondoColor: string;
  logoPadding: number;
  logoRadiusPercent: number;
  logoSizeWeb: number;
  logoSizeDesktop: number;
  surface: PreviewSurfaceTheme;
  darkMode: boolean;
};

/**
 * Vista previa fiel de "Apariencia avanzada": mismas variables CSS
 * (`--theme-*`, vía `themeTokenDeclarations` — el mismo mapeo que usa el
 * `<style>` real del layout) y las mismas clases (`.btn-primary`,
 * `.btn-secondary`, definidas en globals.css) que la app real, más
 * `BrandedLogo`. Las variables quedan en un selector propio (la raíz de
 * este bloque, por `useId`), no en `:root`/`.dark`, para no afectar al
 * resto de la página del editor mientras se edita sin publicar.
 */
export function ThemePreview({
  brand,
  theme,
  displayName,
  logoUrl,
  logoFondoActivo,
  logoFondoColor,
  logoPadding,
  logoRadiusPercent,
  logoSizeWeb,
  logoSizeDesktop,
  surface,
  darkMode,
}: ThemePreviewProps) {
  const rawId = useId().replace(/[^a-zA-Z0-9]/g, "");
  const scopeClass = `theme-preview-${rawId}`;
  const resolved = resolveTheme(brand, theme);
  const tokens = darkMode ? resolved.dark : resolved.light;
  const pageBg = darkMode ? "#18181B" : "#F8FAFC";
  const pageText = darkMode ? "#F4F4F5" : "#0F172A";
  const logoSizePx = surface === "escritorio" ? logoSizeDesktop : logoSizeWeb;

  return (
    <div
      className={`${scopeClass} overflow-hidden rounded-xl border border-[var(--cf-borde)]`}
      style={{ backgroundColor: pageBg, color: pageText }}
    >
      <style dangerouslySetInnerHTML={{ __html: `.${scopeClass} { ${themeTokenDeclarations(tokens)} }` }} />

      {surface === "web" ? (
        <>
          <div className="flex items-center justify-between gap-3 bg-[var(--theme-navbar-bg)] px-4 py-2.5 text-[var(--theme-navbar-text)]">
            <div className="flex items-center gap-2">
              <BrandedLogo
                logoUrl={logoUrl}
                displayName={displayName}
                fondoActivo={logoFondoActivo}
                fondoColor={logoFondoColor}
                fondoPadding={logoPadding}
                fondoRadiusPercent={logoRadiusPercent}
                sizePx={logoSizePx}
                imageClassName="w-auto"
                fallbackClassName="flex items-center justify-center rounded-full bg-white/90 text-xs font-bold text-[var(--theme-navbar-bg)]"
                plain
              />
              <span className="text-xs font-semibold">{displayName}</span>
            </div>
            <span
              className="rounded-md px-2 py-1 text-[11px] font-medium"
              style={{ backgroundColor: "var(--theme-navbar-active)", color: "var(--theme-navbar-text)" }}
            >
              Inicio
            </span>
          </div>

          <div className="space-y-3 p-4">
            <p className="text-xs font-medium opacity-80">Vista previa</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn-primary rounded-lg px-3 py-1.5 text-xs font-medium">
                Botón principal
              </button>
              <button type="button" className="btn-secondary rounded-lg px-3 py-1.5 text-xs font-medium">
                Botón secundario
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 bg-[var(--theme-footer-bg)] px-4 py-2.5 text-xs text-[var(--theme-footer-text)]">
            <span>© {displayName}</span>
            <span className="underline" style={{ color: "var(--theme-footer-link)" }}>
              Enlace del footer
            </span>
          </div>
        </>
      ) : (
        <div className="space-y-3 p-4">
          <div
            className="flex items-center gap-3 rounded-lg px-4 py-3 text-[var(--theme-navbar-text)]"
            style={{
              background:
                "linear-gradient(to right, var(--theme-navbar-bg), var(--theme-navbar-active))",
            }}
          >
            <BrandedLogo
              logoUrl={logoUrl}
              displayName={displayName}
              fondoActivo={logoFondoActivo}
              fondoColor={logoFondoColor}
              fondoPadding={logoPadding}
              fondoRadiusPercent={logoRadiusPercent}
              sizePx={logoSizePx}
              imageClassName="w-auto"
              fallbackClassName="flex items-center justify-center rounded-full bg-white/90 text-xs font-bold text-[var(--theme-navbar-bg)]"
              plain
            />
            <span className="text-sm font-semibold">Control de Fallas — {displayName}</span>
          </div>
          <p className="text-xs font-medium opacity-80">Vista previa (escritorio)</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-primary rounded-lg px-3 py-1.5 text-xs font-medium">
              Botón principal
            </button>
            <button type="button" className="btn-secondary rounded-lg px-3 py-1.5 text-xs font-medium">
              Botón secundario
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
