// Plain data module (no "use client"/"server-only" directive) so both
// Server Components (root layout) and Client Components (BrandingContext)
// can import it directly, without crossing a client/server module boundary.
export type TenantBrandingView = {
  displayName: string;
  logoUrl: string | null;
  primaryColor: string;
  accentColor: string;
};

// Mirrors the historical hardcoded INACAP look, used whenever no tenant
// branding is available (platform/superadmin views, unauthenticated pages,
// fetch failures).
export const DEFAULT_BRANDING: TenantBrandingView = {
  displayName: "Control de Fallas",
  logoUrl: null,
  primaryColor: "#b91c1c",
  accentColor: "#dc2626",
};
