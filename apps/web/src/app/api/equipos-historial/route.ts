import { NextRequest } from 'next/server';
import { ApiError, jsonError, jsonSuccess, toApiError } from '@/lib/api/rest';
import { authenticateRequest } from '@/lib/auth/session';
import { prisma } from '@/lib/prisma';

export async function GET(req: NextRequest) {
  try {
    const principal = await authenticateRequest(req);
    if (!principal.tenantId) throw new ApiError(403, 'FORBIDDEN', 'Operacion no autorizada');
    const equipment = await prisma.equipo.findMany({
      where: { tenantId: principal.tenantId, ticketItems: { some: {} }, ...(principal.kind === 'DESKTOP_CREDENTIAL' ? { credencialDocenteId: principal.id } : {}) },
      include: { tipo: true, marca: true, modelo: true, laboratorio: true, aula: true,
        credencialDocente: { select: { id: true, username: true, descripcion: true } },
        historial: { orderBy: { fecha: 'desc' }, take: 1 },
        ticketItems: { select: { id: true, ticket: { select: { id: true, estado: true } } } } },
      orderBy: { id: 'desc' },
    });
    return jsonSuccess(equipment);
  } catch (error) { return jsonError(toApiError(error)); }
}
