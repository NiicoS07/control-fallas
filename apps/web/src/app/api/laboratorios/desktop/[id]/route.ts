import { NextRequest } from 'next/server';
import { hydrateLayoutEquipos, spaceRefOf } from '@/lib/api/equipment-command';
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
    // Antes del 403 generico de SPACE_READ: una credencial sin ningun equipo
    // propio con espacio (sin equipo, o el equipo quedo sin laboratorio/aula)
    // esta huerfana, no mirando el espacio de otra credencial. Solo se evalua
    // dentro del tenant de la propia credencial, para no filtrar nada sobre
    // un laboratorio de otro tenant antes del 404 de `authorize`.
    if (principal.kind === 'DESKTOP_CREDENTIAL' && principal.tenantId === lab.tenantId) {
      const ownEquipo = await prisma.equipo.findFirst({
        where: { tenantId: principal.tenantId, credencialDocenteId: principal.id },
        select: { laboratorioId: true, aulaId: true },
      });
      if (!ownEquipo || !spaceRefOf(ownEquipo)) {
        throw new ApiError(403, 'CREDENCIAL_SIN_EQUIPO', 'Esta sala no tiene un equipo asignado. Avisa al administrador.');
      }
    }
    authorize(principal, 'SPACE_READ', { tenantId: lab.tenantId,
      credentialIds: lab.equipos.map(({ credencialDocenteId }) => credencialDocenteId).filter((value): value is string => Boolean(value)) });
    const equipment = principal.kind === 'DESKTOP_CREDENTIAL'
      ? lab.equipos.filter(({ credencialDocenteId }) => credencialDocenteId === principal.id)
      : lab.equipos;
    const equiposById = new Map(lab.equipos.map((equipo) => [equipo.id, equipo]));
    const layoutJson = hydrateLayoutEquipos(lab.layoutJson, equiposById);
    return jsonSuccess({ ...lab, layoutJson, equipos: equipment });
  } catch (error) { return jsonError(toApiError(error)); }
}
