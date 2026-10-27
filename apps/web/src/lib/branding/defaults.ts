import { resolveTheme, type ResolvedTheme } from "@control-fallas/shared";

// Plain data module (no "use client"/"server-only" directive) so both
// Server Components (root layout) and Client Components (BrandingContext)
// can import it directly, without crossing a client/server module boundary.
export type TenantBrandingView = {
  displayName: string;
  logoUrl: string | null;
  primaryColor: string;
  accentColor: string;
  secondaryColor: string;
  logoFondoActivo: boolean;
  logoFondoColor: string;
  // Tokens de navbar/footer/botones ya resueltos (ticket tema-base): claro y
  // oscuro. Sin personalización, igualan exactamente los valores actuales.
  theme: ResolvedTheme;
};

// Control de Fallas brand palette (identidad visual kit), used whenever no
// tenant branding is available (platform/superadmin views, unauthenticated
// pages, fetch failures). primary = azul profundo, accent = azul de hover.
const DEFAULT_BRAND_COLORS = {
  primaryColor: "#1D3A6B",
  accentColor: "#2F5FB8",
  secondaryColor: "#1D3A6B",
};

export const DEFAULT_BRANDING: TenantBrandingView = {
  displayName: "Control de Fallas",
  logoUrl: null,
  ...DEFAULT_BRAND_COLORS,
  logoFondoActivo: false,
  logoFondoColor: "#FFFFFF",
  theme: resolveTheme(DEFAULT_BRAND_COLORS, null),
};
