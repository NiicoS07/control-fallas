import { prisma } from '@/lib/prisma';
import { DEFAULT_BRANDING } from '@/lib/branding/defaults';
import type { TenantMailBranding } from './templates/tenant-mail';

function baseUrl(): string {
  return process.env.NEXTAUTH_URL || 'http://localhost:3000';
}

/**
 * RF046: branding resuelto en vivo (no se congela con el texto de la
 * plantilla — ver mail-delivery.ts). Compartido por el adapter de envio y
 * por la vista previa, para que ambos muestren exactamente el mismo logo y
 * colores.
 */
export async function resolveMailBranding(tenantId: string): Promise<TenantMailBranding> {
  const [tenant, branding] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: tenantId }, select: { nombre: true } }),
    prisma.tenantBranding.findUnique({
      where: { tenantId },
      select: {
        primaryColor: true,
        accentColor: true,
        logoAssetId: true,
        logoPngAssetId: true,
        logoFondoActivo: true,
        logoFondoColor: true,
      },
    }),
  ]);
  // La variante PNG se prefiere siempre: Outlook de escritorio y otros
  // clientes de correo no muestran SVG en un <img>. Sin variante (branding
  // publicado antes de que existiera, o sin logo), se cae al logo original.
  const logoAssetId = branding?.logoPngAssetId ?? branding?.logoAssetId ?? null;
  return {
    displayName: tenant?.nombre ?? DEFAULT_BRANDING.displayName,
    primaryColor: branding?.primaryColor ?? DEFAULT_BRANDING.primaryColor,
    accentColor: branding?.accentColor ?? DEFAULT_BRANDING.accentColor,
    logoUrl: logoAssetId ? `${baseUrl()}/api/public/branding-assets/${logoAssetId}` : null,
    logoFondoActivo: branding?.logoFondoActivo ?? DEFAULT_BRANDING.logoFondoActivo,
    logoFondoColor: branding?.logoFondoColor ?? DEFAULT_BRANDING.logoFondoColor,
  };
}
