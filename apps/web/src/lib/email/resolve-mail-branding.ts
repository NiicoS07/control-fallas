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
      select: { primaryColor: true, accentColor: true, logoAssetId: true },
    }),
  ]);
  return {
    displayName: tenant?.nombre ?? DEFAULT_BRANDING.displayName,
    primaryColor: branding?.primaryColor ?? DEFAULT_BRANDING.primaryColor,
    accentColor: branding?.accentColor ?? DEFAULT_BRANDING.accentColor,
    logoUrl: branding?.logoAssetId ? `${baseUrl()}/api/public/branding-assets/${branding.logoAssetId}` : null,
  };
}
