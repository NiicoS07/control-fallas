import Image from "next/image";
import { fetchTenantBranding, DEFAULT_BRAND_PRIMARY } from "@/lib/branding/getTenantBranding";

export const metadata = {
  title: "Institución no disponible",
};

// Reached when useSessionValidation detects a TENANT_SUSPENDED/TENANT_ACCESS_STALE
// session failure: the session is already invalid, but the tenant slug (still
// known from the stale JWT) lets this page fetch and show that tenant's own
// branding instead of falling back to a generic/platform screen.
export default async function InstitucionSuspendidaPage({
  searchParams,
}: {
  searchParams: Promise<{ slug?: string }>;
}) {
  const { slug } = await searchParams;
  const branding = slug ? await fetchTenantBranding(slug) : null;
  const primaryColor = branding?.primaryColor ?? DEFAULT_BRAND_PRIMARY;
  const displayName = branding?.displayName ?? "Tu institución";

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-6 bg-slate-50 px-4 text-center dark:bg-zinc-900">
      {branding?.logoUrl ? (
        <Image
          src={branding.logoUrl}
          unoptimized // el logo puede ser SVG; el optimizador de next/image no lo acepta
          alt={`Logo ${displayName}`}
          width={96}
          height={96}
          className="h-16 w-auto"
        />
      ) : (
        <span
          className="flex h-16 w-16 items-center justify-center rounded-full text-2xl font-bold text-white"
          style={{ backgroundColor: primaryColor }}
          aria-hidden="true"
        >
          {displayName.charAt(0).toUpperCase()}
        </span>
      )}

      <div className="max-w-md space-y-2">
        <h1 className="text-2xl font-semibold text-gray-900 dark:text-gray-100">
          {displayName} no está disponible
        </h1>
        <p className="text-sm text-gray-600 dark:text-gray-400">
          El acceso a esta institución está suspendido temporalmente. Contacta a tu administrador
          para más información.
        </p>
      </div>

      <a
        href="/auth/login"
        className="rounded-2xl px-5 py-2.5 text-sm font-semibold text-white shadow-lg transition"
        style={{ backgroundColor: primaryColor }}
      >
        Volver a iniciar sesión
      </a>
    </main>
  );
}
