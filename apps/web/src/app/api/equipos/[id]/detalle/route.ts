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
    const equipment = await prisma.equipo.findUnique({ where: { id }, include: {
      tipo: true, marca: true, modelo: true, laboratorio: { include: { piso: true } }, aula: { include: { piso: true } },
      credencialDocente: { select: { id: true, username: true, descripcion: true } },
      historial: { orderBy: { fecha: 'desc' } },
      ticketItems: { include: { ticket: { include: { comentarios: { orderBy: { createdAt: 'desc' }, take: 3 } } }, tipoFalla: true }, orderBy: { createdAt: 'desc' } },
    } });
    if (!equipment) throw new ApiError(404, 'NOT_FOUND', 'Equipo no encontrado');
    authorize(principal, 'EQUIPMENT_READ', equipment);
    return jsonSuccess({ equipment, statistics: {
      historyCount: equipment.historial.length, ticketCount: equipment.ticketItems.length,
      openTickets: equipment.ticketItems.filter(({ ticket }) => !['CERRADO', 'CANCELADO'].includes(ticket.estado)).length,
    } });
  } catch (error) { return jsonError(toApiError(error)); }
}
