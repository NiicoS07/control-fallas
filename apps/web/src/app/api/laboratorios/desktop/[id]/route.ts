import { NextRequest } from 'next/server';
import { ApiError, jsonError, jsonSuccess, toApiError } from '@/lib/api/rest';
import { numericId } from '@/lib/api/ticket-command';
import { authorize } from '@/lib/auth/authorize';
import { authenticateRequest } from '@/lib/auth/session';
import { prisma } from '@/lib/prisma';

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const principal = await authenticateRequest(req, { bearerOnly: true });
    const id = numericId(params.id, 'Laboratorio ID');
    const lab = await prisma.laboratorio.findUnique({ where: { id }, include: {
      piso: true,
      equipos: { include: { tipo: true, marca: true, modelo: true, credencialDocente: { select: { id: true, username: true } } } },
    } });
    if (!lab) throw new ApiError(404, 'NOT_FOUND', 'Laboratorio no encontrado');
    authorize(principal, 'SPACE_READ', { tenantId: lab.tenantId,
      credentialIds: lab.equipos.map(({ credencialDocenteId }) => credencialDocenteId).filter((value): value is string => Boolean(value)) });
    const equipment = principal.kind === 'DESKTOP_CREDENTIAL'
      ? lab.equipos.filter(({ credencialDocenteId }) => credencialDocenteId === principal.id)
      : lab.equipos;
    return jsonSuccess({ ...lab, equipos: equipment });
  } catch (error) { return jsonError(toApiError(error)); }
}
