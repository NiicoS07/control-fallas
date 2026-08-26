import { NextRequest } from 'next/server';
import { ApiError, jsonError, jsonSuccess, toApiError } from '@/lib/api/rest';
import { numericId } from '@/lib/api/ticket-command';
import { authorize } from '@/lib/auth/authorize';
import { authenticateRequest } from '@/lib/auth/session';
import { prisma } from '@/lib/prisma';

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const principal = await authenticateRequest(req);
    const id = numericId(params.id, 'Equipo ID');
    const equipment = await prisma.equipo.findUnique({ where: { id } });
    if (!equipment) throw new ApiError(404, 'NOT_FOUND', 'Equipo no encontrado');
    authorize(principal, 'EQUIPMENT_READ', equipment);
    return jsonSuccess(await prisma.historialEquipo.findMany({
      where: { tenantId: equipment.tenantId, equipoId: id }, orderBy: { fecha: 'desc' }, take: 10,
    }));
  } catch (error) { return jsonError(toApiError(error)); }
}
