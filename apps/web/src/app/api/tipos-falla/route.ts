import { NextRequest } from 'next/server';
import { ApiError, jsonError, jsonSuccess, toApiError } from '@/lib/api/rest';
import { authenticateRequest } from '@/lib/auth/session';
import { prisma } from '@/lib/prisma';

export async function GET(req: NextRequest) {
  try {
    const principal = await authenticateRequest(req);
    if (!principal.tenantId) throw new ApiError(403, 'FORBIDDEN', 'Operacion no autorizada');
    return jsonSuccess(await prisma.tipoFalla.findMany({
      where: { tenantId: principal.tenantId, activo: true },
      orderBy: { nombre: 'asc' }, select: { id: true, nombre: true, descripcion: true },
    }));
  } catch (error) { return jsonError(toApiError(error)); }
}
