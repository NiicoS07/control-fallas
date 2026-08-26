import { NextRequest } from 'next/server';
import { PrincipalKind } from '@prisma/client';
import { withIdempotency } from '@/lib/api/idempotency';
import { ApiError, emptyOutcome, jsonError, successOutcome, toApiError } from '@/lib/api/rest';
import { numericId } from '@/lib/api/ticket-command';
import { authorize } from '@/lib/auth/authorize';
import { authenticateRequest } from '@/lib/auth/session';

export async function PUT(req: NextRequest, { params }: { params: { id: string } }) { try { const principal = await authenticateRequest(req); const id = numericId(params.id); const body = await req.json().catch(() => ({}));
  if (body.nombre !== undefined && (typeof body.nombre !== 'string' || !body.nombre.trim() || body.nombre.trim().length > 20)) throw new ApiError(400, 'BAD_REQUEST', 'Nombre invalido');
  return withIdempotency({ request: req, routeId: 'catalog.type.update', principalKind: PrincipalKind.USER, principalId: principal.id, body, execute: async (tx, context) => { const current = await tx.tipoEquipo.findUnique({ where: { id } }); if (!current) throw new ApiError(404, 'NOT_FOUND', 'Tipo no encontrado'); authorize(principal, 'ADMIN', current);
    const data: Record<string, unknown> = {}; if (body.nombre !== undefined) data.nombre = body.nombre.trim(); if (typeof body.icono === 'string') data.icono = body.icono;
    for (const key of ['allowLaboratorio', 'allowAula', 'allowSinUbicacion', 'allowRolDocente']) if (typeof body[key] === 'boolean') data[key] = body[key];
    for (const key of ['maxPorLaboratorio', 'maxPorAula']) if (key in body) data[key] = Number.isInteger(Number(body[key])) && Number(body[key]) > 0 ? Number(body[key]) : null;
    return successOutcome(await tx.tipoEquipo.update({ where: { tenantId_id: { tenantId: current.tenantId, id } }, data }), context.meta); } });
} catch (error) { return jsonError(toApiError(error)); } }
export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) { try { const principal = await authenticateRequest(req); const id = numericId(params.id); return withIdempotency({ request: req, routeId: 'catalog.type.delete', principalKind: PrincipalKind.USER, principalId: principal.id, body: {}, execute: async (tx) => { const current = await tx.tipoEquipo.findUnique({ where: { id }, include: { _count: { select: { equipos: true, modelos: true, marcaTipos: true } } } }); if (!current) throw new ApiError(404, 'NOT_FOUND', 'Tipo no encontrado'); authorize(principal, 'ADMIN', current); if (current._count.equipos || current._count.modelos || current._count.marcaTipos) throw new ApiError(409, 'CONFLICT', 'El tipo tiene referencias'); await tx.tipoEquipo.delete({ where: { tenantId_id: { tenantId: current.tenantId, id } } }); return emptyOutcome(); } });
} catch (error) { return jsonError(toApiError(error)); } }
