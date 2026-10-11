import { NextRequest } from 'next/server';
import { ApiError, jsonError, jsonSuccess, toApiError } from '@/lib/api/rest';
import { authenticateRequest } from '@/lib/auth/session';
import { prisma } from '@/lib/prisma';

export async function GET(req: NextRequest) {
  try {
    const principal = await authenticateRequest(req);
    if (!principal.tenantId) throw new ApiError(403, 'FORBIDDEN', 'Operacion no autorizada');
    // `tipoReporte` se agrega para que el formulario del escritorio filtre las
    // opciones segun Falla/Mantencion (RF018/RF039) con la lista que ya cachea.
    return jsonSuccess(await prisma.tipoFalla.findMany({
      where: { tenantId: principal.tenantId, activo: true },
      orderBy: { nombre: 'asc' }, select: { id: true, nombre: true, descripcion: true, tipoReporte: true },
    }));
  } catch (error) { return jsonError(toApiError(error)); }
}
