import { desktopSpaceSelect } from '@/lib/api/desktop-space-metadata';
import { NextRequest } from 'next/server';
import { ApiError, jsonError, jsonSuccess, toApiError } from '@/lib/api/rest';
import { authorize } from '@/lib/auth/authorize';
import { authenticateRequest } from '@/lib/auth/session';
import { prisma } from '@/lib/prisma';

export async function GET(req: NextRequest, { params }: { params: { code: string } }) {
  try {
    const principal = await authenticateRequest(req);
    if (!params.code) throw new ApiError(400, 'BAD_REQUEST', 'Codigo QR requerido');
    const equipment = await prisma.equipo.findFirst({
      where: { codigoQR: params.code },
      include: { tipo: true, marca: true, modelo: true, credencialDocente: { select: { id: true, username: true } },
        laboratorio: principal.kind === 'DESKTOP_CREDENTIAL' ? { select: desktopSpaceSelect } : { include: { piso: true } }, aula: principal.kind === 'DESKTOP_CREDENTIAL' ? { select: desktopSpaceSelect } : { include: { piso: true } },
        ticketItems: { ...(principal.kind === 'DESKTOP_CREDENTIAL' ? { where: { ticket: { reportadoPor: principal.id, tenantId: principal.tenantId! } } } : {}), select: { ticket: { select: { id: true, titulo: true, estado: true, fechaReporte: true } } }, orderBy: { ticket: { fechaReporte: 'desc' } }, take: 10 } },
    });
    if (!equipment) throw new ApiError(404, 'NOT_FOUND', 'Equipo no encontrado');
    authorize(principal, 'EQUIPMENT_READ', equipment);
    return jsonSuccess({ ...equipment, ubicacion: { aula: equipment.aula, laboratorio: equipment.laboratorio,
      piso: equipment.laboratorio?.piso ?? equipment.aula?.piso ?? null }, historialTickets: equipment.ticketItems.map(({ ticket }) => ticket) });
  } catch (error) { return jsonError(toApiError(error)); }
}
