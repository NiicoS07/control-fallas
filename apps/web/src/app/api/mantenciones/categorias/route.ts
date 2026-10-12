import { NextRequest } from 'next/server';
import { jsonError, jsonSuccess, toApiError } from '@/lib/api/rest';
import { authorize, requireTenant } from '@/lib/auth/authorize';
import { authenticateRequest } from '@/lib/auth/session';
import { prisma } from '@/lib/prisma';

// GET /api/mantenciones/categorias - Catálogo activo para la carga rápida (RF040)
export async function GET(req: NextRequest) {
  try {
    const principal = await authenticateRequest(req);
    const tenantId = requireTenant(principal);
    authorize(principal, 'SUPPORT_OR_ADMIN', { tenantId });
    return jsonSuccess(await prisma.categoriaMantencion.findMany({
      where: { tenantId, activo: true },
      orderBy: { nombre: 'asc' },
      select: { id: true, nombre: true, descripcion: true },
    }));
  } catch (error) {
    return jsonError(toApiError(error));
  }
}
