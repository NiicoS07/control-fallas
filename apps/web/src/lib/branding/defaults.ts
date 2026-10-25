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
};

// Control de Fallas brand palette (identidad visual kit), used whenever no
// tenant branding is available (platform/superadmin views, unauthenticated
// pages, fetch failures). primary = azul profundo, accent = azul de hover.
export const DEFAULT_BRANDING: TenantBrandingView = {
  displayName: "Control de Fallas",
  logoUrl: null,
  primaryColor: "#1D3A6B",
  accentColor: "#2F5FB8",
  secondaryColor: "#1D3A6B",
  logoFondoActivo: false,
  logoFondoColor: "#FFFFFF",
};
