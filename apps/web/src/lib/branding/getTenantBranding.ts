import "server-only";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth/config";
import { DEFAULT_BRANDING } from "@/lib/branding/defaults";
import {
  isValidLogoPadding,
  isValidLogoRadiusPercent,
  isValidLogoSizeDesktop,
  isValidLogoSizeWeb,
  resolveTheme,
  validateTenantTheme,
  type ResolvedTheme,
  type TenantTheme,
} from "@control-fallas/shared";

export type TenantBranding = {
  slug: string;
  displayName: string;
  availability: "AVAILABLE" | "SUSPENDED";
  primaryColor: string;
  accentColor: string;
  secondaryColor: string;
  logoFondoActivo: boolean;
  logoFondoColor: string;
  logoPadding: number;
  logoRadiusPercent: number;
  logoSizeWeb: number;
  logoSizeDesktop: number;
  logoUrl: string | null;
  theme: ResolvedTheme;
};

// Tenants without a configured branding row (or any fetch failure) fall back
// to the Control de Fallas brand palette (see defaults.ts).
export const DEFAULT_BRAND_PRIMARY = DEFAULT_BRANDING.primaryColor;
export const DEFAULT_BRAND_ACCENT = DEFAULT_BRANDING.accentColor;

function baseUrl(): string {
  return process.env.NEXTAUTH_URL || "http://localhost:3000";
}

/**
 * Fetches public branding for a known tenant slug. Deliberately does not
 * require an authenticated/valid session: it must keep working for a
 * SUSPENDED tenant whose session just got invalidated, as long as the slug
 * is still known (from a stale JWT or a redirect query param).
 */
export async function fetchTenantBranding(slug: string): Promise<TenantBranding | null> {
  try {
    const res = await fetch(
      `${baseUrl()}/api/public/institutions/${encodeURIComponent(slug)}/branding`,
      // Short revalidation window: cheap for a solo-tenant capstone app and
      // avoids a client-side waterfall on every page load while still
      // picking up branding changes within a minute.
      { next: { revalidate: 60 } },
    );
    if (!res.ok) return null;
    // El tema crudo de la API es TenantTheme | null, no los tokens ya
    // resueltos: por eso el envelope lo tipa como `unknown` y se valida
    // antes de pasarlo a resolveTheme (defensa en profundidad — ya se validó
    // una vez al publicar, pero esto no confía ciegamente en lo que haya
    // quedado en la fila).
    const envelope = (await res.json()) as {
      data?: Partial<Omit<TenantBranding, "theme">> & { schemaVersion?: number; theme?: unknown };
    };
    const data = envelope?.data;
    if (!data || typeof data.slug !== "string") return null;
    const primaryColor = data.primaryColor || DEFAULT_BRAND_PRIMARY;
    const accentColor = data.accentColor || DEFAULT_BRAND_ACCENT;
    const secondaryColor = data.secondaryColor || data.primaryColor || DEFAULT_BRANDING.secondaryColor;
    const themeResult = validateTenantTheme(data.theme ?? null);
    const theme: TenantTheme | null = themeResult.ok ? themeResult.value : null;
    return {
      slug: data.slug,
      displayName: data.displayName ?? data.slug,
      availability: data.availability === "SUSPENDED" ? "SUSPENDED" : "AVAILABLE",
      primaryColor,
      accentColor,
      secondaryColor,
      logoFondoActivo: Boolean(data.logoFondoActivo),
      logoFondoColor: data.logoFondoColor || DEFAULT_BRANDING.logoFondoColor,
      logoPadding: isValidLogoPadding(data.logoPadding) ? data.logoPadding : DEFAULT_BRANDING.logoPadding,
      logoRadiusPercent: isValidLogoRadiusPercent(data.logoRadiusPercent) ? data.logoRadiusPercent : DEFAULT_BRANDING.logoRadiusPercent,
      logoSizeWeb: isValidLogoSizeWeb(data.logoSizeWeb) ? data.logoSizeWeb : DEFAULT_BRANDING.logoSizeWeb,
      logoSizeDesktop: isValidLogoSizeDesktop(data.logoSizeDesktop) ? data.logoSizeDesktop : DEFAULT_BRANDING.logoSizeDesktop,
      logoUrl: data.logoUrl ?? null,
      theme: resolveTheme({ primaryColor, accentColor, secondaryColor }, theme),
    };
  } catch {
    return null;
  }
}

/** Resolves the current session's tenant branding, server-side. Returns null
 * for platform/superadmin sessions, unauthenticated visitors, or when the
 * tenant has no branding configured yet. */
export async function getTenantBrandingForSession(): Promise<TenantBranding | null> {
  const session = await getServerSession(authOptions);
  const user = session?.user as { tenantSlug?: string | null } | undefined;
  const tenantSlug = typeof user?.tenantSlug === "string" ? user.tenantSlug : null;
  if (!tenantSlug) return null;
  return fetchTenantBranding(tenantSlug);
}
