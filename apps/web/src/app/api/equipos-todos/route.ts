import { desktopSpaceSelect } from '@/lib/api/desktop-space-metadata';
import { NextRequest } from 'next/server';
import { ApiError, jsonError, jsonSuccess, toApiError } from '@/lib/api/rest';
import { authenticateRequest } from '@/lib/auth/session';
import { prisma } from '@/lib/prisma';

export async function GET(req: NextRequest) {
  try {
    const principal = await authenticateRequest(req);
    if (!principal.tenantId) throw new ApiError(403, 'FORBIDDEN', 'Operacion no autorizada');
    const equipment = await prisma.equipo.findMany({
      where: { tenantId: principal.tenantId, ...(principal.kind === 'DESKTOP_CREDENTIAL' ? { laboratorio: { is: { credencialDocente: { is: { id: principal.id } } } } } : {}) },
      include: { tipo: true, marca: true, modelo: true, laboratorio: principal.kind === 'DESKTOP_CREDENTIAL' ? { select: desktopSpaceSelect } : true, aula: principal.kind === 'DESKTOP_CREDENTIAL' ? { select: desktopSpaceSelect } : true,
        credencialDocente: { select: { id: true, username: true, descripcion: true } },
        historial: { orderBy: { fecha: 'desc' }, take: 1 },
        ticketItems: { ...(principal.kind === 'DESKTOP_CREDENTIAL' ? { where: { ticket: { tenantId: principal.tenantId, reportadoPor: principal.id } } } : {}), select: { id: true, ticket: { select: { id: true, estado: true } } } } },
      orderBy: { id: 'desc' },
    });
    return jsonSuccess(equipment);
  } catch (error) { return jsonError(toApiError(error)); }
}
