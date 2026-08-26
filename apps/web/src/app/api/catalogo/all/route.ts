import { NextRequest } from 'next/server';
import { ApiError, jsonError, jsonSuccess, toApiError } from '@/lib/api/rest';
import { authenticateRequest } from '@/lib/auth/session';
import { prisma } from '@/lib/prisma';

export async function GET(req: NextRequest) {
  try {
    const principal = await authenticateRequest(req);
    if (!principal.tenantId) throw new ApiError(403, 'FORBIDDEN', 'Operacion no autorizada');
    const tenantId = principal.tenantId;
    const [tipos, marcasTipos, modelos] = await Promise.all([
      prisma.tipoEquipo.findMany({ where: { tenantId }, orderBy: { nombre: 'asc' } }),
      prisma.marcaTipo.findMany({ where: { tenantId }, select: { marcaId: true, tipoId: true, marca: { select: { id: true, nombre: true } } } }),
      prisma.modelo.findMany({ where: { tenantId }, select: { id: true, nombre: true, marcaId: true, tipoId: true }, orderBy: { nombre: 'asc' } }),
    ]);
    const marcasPorTipo: Record<number, Array<{ id: number; nombre: string }>> = {};
    for (const link of marcasTipos) (marcasPorTipo[link.tipoId] ??= []).push(link.marca);
    const modelosPorMarcaTipo: Record<string, Array<{ id: number; nombre: string }>> = {};
    for (const model of modelos) (modelosPorMarcaTipo[`${model.marcaId}-${model.tipoId}`] ??= []).push({ id: model.id, nombre: model.nombre });
    return jsonSuccess({ tipos, marcasPorTipo, modelosPorMarcaTipo });
  } catch (error) { return jsonError(toApiError(error)); }
}
