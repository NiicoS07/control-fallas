import { NextRequest } from 'next/server';
import { ApiError, jsonError, jsonSuccess, toApiError } from '@/lib/api/rest';
import { numericId } from '@/lib/api/ticket-command';
import { authorize } from '@/lib/auth/authorize';
import { authenticateRequest } from '@/lib/auth/session';
import { prisma } from '@/lib/prisma';

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const principal = await authenticateRequest(req);
    const id = numericId(params.id, 'Ticket ID');
    const ticket = await prisma.ticket.findUnique({ where: { id }, include: {
      itemsEquipo: { include: { equipo: { include: { tipo: true, marca: true, modelo: true, laboratorio: true, aula: true } }, tipoFalla: true } },
      comentarios: { orderBy: { createdAt: 'desc' } }, reaperturas: { orderBy: { fechaReapertura: 'asc' } },
    } });
    if (!ticket) throw new ApiError(404, 'NOT_FOUND', 'Ticket no encontrado');
    authorize(principal, 'TICKET_COMMENT', ticket);
    return jsonSuccess(ticket);
  } catch (error) { return jsonError(toApiError(error)); }
}

export async function PUT(req: NextRequest) {
  try {
    await authenticateRequest(req);
    throw new ApiError(410, 'ENDPOINT_RETIRED', 'Usa los comandos especificos de ticket');
  } catch (error) { return jsonError(toApiError(error)); }
}
