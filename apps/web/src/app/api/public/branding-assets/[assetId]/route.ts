import { NextRequest, NextResponse } from 'next/server';
import { ApiError, jsonError, toApiError } from '@/lib/api/rest';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

const ALLOWED_MIME_TYPES = new Set(['image/png', 'image/webp']);

export async function GET(_req: NextRequest, { params }: { params: Promise<{ assetId: string }> }) {
  try {
    const { assetId } = await params;
    const asset = await prisma.tenantBrandingAsset.findUnique({
      where: { id: assetId },
      select: { bytes: true, mimeType: true },
    });
    if (!asset || !ALLOWED_MIME_TYPES.has(asset.mimeType)) {
      throw new ApiError(404, 'NOT_FOUND', 'Asset no encontrado');
    }

    return new NextResponse(new Uint8Array(asset.bytes), {
      status: 200,
      headers: {
        'Content-Type': asset.mimeType,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'public, max-age=31536000, immutable',
      },
    });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}
