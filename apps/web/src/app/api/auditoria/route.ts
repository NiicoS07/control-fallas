import { NextRequest } from 'next/server';
import { ApiError, jsonError, jsonSuccess, toApiError } from '@/lib/api/rest';
import { authorize } from '@/lib/auth/authorize';
import { authenticateRequest } from '@/lib/auth/session';
import { prisma } from '@/lib/prisma';

export async function GET(req: NextRequest) {
  try {
    const principal = await authenticateRequest(req);
    if (!principal.tenantId) throw new ApiError(403, 'FORBIDDEN', 'Operacion no autorizada');
    authorize(principal, 'ADMIN', { tenantId: principal.tenantId });
    const search = new URL(req.url).searchParams;
    const page = Math.max(1, Number(search.get('pagina')) || 1);
    const limit = Math.min(100, Math.max(1, Number(search.get('limite')) || 50));
    const createdAt: { gte?: Date; lte?: Date } = {};
    if (search.get('fechaInicio')) createdAt.gte = new Date(search.get('fechaInicio')!);
    if (search.get('fechaFin')) { createdAt.lte = new Date(search.get('fechaFin')!); createdAt.lte.setHours(23, 59, 59, 999); }
    const where = { tenantId: principal.tenantId,
      ...(search.get('accion') ? { accion: { contains: search.get('accion')!, mode: 'insensitive' as const } } : {}),
      ...(search.get('entidad') ? { entidad: { contains: search.get('entidad')!, mode: 'insensitive' as const } } : {}),
      ...(search.get('usuario') ? { usuarioNombre: { contains: search.get('usuario')!, mode: 'insensitive' as const } } : {}),
      ...(Object.keys(createdAt).length ? { createdAt } : {}),
    };
    const [logs, total] = await Promise.all([prisma.auditLog.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * limit, take: limit }), prisma.auditLog.count({ where })]);
    return jsonSuccess({ logs, total, pagina: page, limite: limit, totalPaginas: Math.ceil(total / limit) });
  } catch (error) { return jsonError(toApiError(error)); }
}

export async function POST(req: NextRequest) {
  try { await authenticateRequest(req); throw new ApiError(410, 'ENDPOINT_RETIRED', 'La auditoria se registra junto al comando de dominio'); }
  catch (error) { return jsonError(toApiError(error)); }
}
