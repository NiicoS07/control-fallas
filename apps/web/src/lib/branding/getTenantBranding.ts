import "server-only";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth/config";

export type TenantBranding = {
  slug: string;
  displayName: string;
  availability: "AVAILABLE" | "SUSPENDED";
  primaryColor: string;
  accentColor: string;
  logoUrl: string | null;
};

// Matches the pre-branding INACAP look, so tenants without a configured
// branding row (or any fetch failure) fall back to the historical palette.
export const DEFAULT_BRAND_PRIMARY = "#b91c1c"; // tailwind red-700
export const DEFAULT_BRAND_ACCENT = "#dc2626"; // tailwind red-600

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
    const envelope = (await res.json()) as { data?: Partial<TenantBranding> & { schemaVersion?: number } };
    const data = envelope?.data;
    if (!data || typeof data.slug !== "string") return null;
    return {
      slug: data.slug,
      displayName: data.displayName ?? data.slug,
      availability: data.availability === "SUSPENDED" ? "SUSPENDED" : "AVAILABLE",
      primaryColor: data.primaryColor || DEFAULT_BRAND_PRIMARY,
      accentColor: data.accentColor || DEFAULT_BRAND_ACCENT,
      logoUrl: data.logoUrl ?? null,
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
