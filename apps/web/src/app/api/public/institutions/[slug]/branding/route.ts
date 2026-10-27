import { NextRequest, NextResponse } from 'next/server';
import { TenantStatus } from '@prisma/client';
import { ApiError, jsonError, jsonSuccess, toApiError } from '@/lib/api/rest';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

const PUBLIC_STATUSES: TenantStatus[] = [TenantStatus.ACTIVE, TenantStatus.SUSPENDED];

const CACHE_CONTROL = 'private, max-age=0, must-revalidate';

export async function GET(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  try {
    const { slug } = await params;
    const tenant = await prisma.tenant.findUnique({
      where: { slug },
      select: {
        id: true,
        nombre: true,
        status: true,
        branding: {
          select: {
            primaryColor: true,
            accentColor: true,
            secondaryColor: true,
            logoFondoActivo: true,
            logoFondoColor: true,
            logoPadding: true,
            logoRadiusPercent: true,
            logoSizeWeb: true,
            logoSizeDesktop: true,
            logoAssetId: true,
            theme: true,
            version: true,
          },
        },
      },
    });

    // PREPARATION/ARCHIVED (and unknown slugs) must not leak existence.
    if (!tenant || !PUBLIC_STATUSES.includes(tenant.status)) {
      throw new ApiError(404, 'NOT_FOUND', 'Institucion no encontrada');
    }
    if (!tenant.branding) {
      throw new ApiError(404, 'NOT_FOUND', 'Institucion no encontrada');
    }

    const etag = `"branding-${tenant.branding.version}"`;
    const ifNoneMatch = req.headers.get('if-none-match');
    if (ifNoneMatch && ifNoneMatch === etag) {
      return new NextResponse(null, { status: 304, headers: { ETag: etag, 'Cache-Control': CACHE_CONTROL } });
    }

    const payload = {
      schemaVersion: 1,
      slug,
      displayName: tenant.nombre,
      availability: tenant.status === TenantStatus.ACTIVE ? 'AVAILABLE' : 'SUSPENDED',
      primaryColor: tenant.branding.primaryColor,
      accentColor: tenant.branding.accentColor,
      secondaryColor: tenant.branding.secondaryColor,
      logoFondoActivo: tenant.branding.logoFondoActivo,
      logoFondoColor: tenant.branding.logoFondoColor,
      logoPadding: tenant.branding.logoPadding,
      logoRadiusPercent: tenant.branding.logoRadiusPercent,
      logoSizeWeb: tenant.branding.logoSizeWeb,
      logoSizeDesktop: tenant.branding.logoSizeDesktop,
      logoUrl: tenant.branding.logoAssetId ? `/api/public/branding-assets/${tenant.branding.logoAssetId}` : null,
      // Tema por elemento (ticket tema-base): JSON crudo ya validado al
      // publicar. `resolveTheme` (de @control-fallas/shared) lo combina con
      // los 3 colores de marca; null significa "sin personalizar".
      theme: tenant.branding.theme ?? null,
      brandingVersion: tenant.branding.version,
    };

    return jsonSuccess(payload, { headers: { ETag: etag, 'Cache-Control': CACHE_CONTROL } });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}
