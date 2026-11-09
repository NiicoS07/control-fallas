import { desktopFloorSelect } from '@/lib/api/desktop-space-metadata';
import { NextRequest } from 'next/server';
import { hydrateLayoutEquipos } from '@/lib/api/equipment-command';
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
      piso: principal.kind === 'DESKTOP_CREDENTIAL' ? { select: desktopFloorSelect } : true,
      equipos: { include: { tipo: true, marca: true, modelo: true, credencialDocente: { select: { id: true, username: true } } } },
    } });
    if (!lab) throw new ApiError(404, 'NOT_FOUND', 'Laboratorio no encontrado');
    if (principal.kind === 'DESKTOP_CREDENTIAL' && principal.tenantId === lab.tenantId && principal.laboratorioId == null) {
      throw new ApiError(403, 'CREDENCIAL_SIN_LABORATORIO', 'Esta credencial no tiene laboratorio asignado. Avisa al administrador.');
    }
    authorize(principal, 'SPACE_READ', { tenantId: lab.tenantId, laboratorioId: lab.id });
    const equipment = lab.equipos;
    const equiposById = new Map(lab.equipos.map((equipo) => [equipo.id, equipo]));
    const layoutJson = hydrateLayoutEquipos(lab.layoutJson, equiposById);
    return jsonSuccess({ ...lab, layoutJson, equipos: equipment });
  } catch (error) { return jsonError(toApiError(error)); }
}
