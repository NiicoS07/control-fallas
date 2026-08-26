import { NextRequest } from 'next/server';
import { PrincipalKind } from '@prisma/client';
import { withIdempotency } from '@/lib/api/idempotency';
import { ApiError, emptyOutcome, jsonError, successOutcome, toApiError } from '@/lib/api/rest';
import { numericId } from '@/lib/api/ticket-command';
import { authorize } from '@/lib/auth/authorize';
import { authenticateRequest } from '@/lib/auth/session';

export async function PUT(req: NextRequest, { params }: { params: { id: string } }) { try { const principal = await authenticateRequest(req); const id = numericId(params.id); const body = await req.json().catch(() => ({})); const nombre = String(body.nombre || '').trim(); if (!nombre || nombre.length > 50) throw new ApiError(400, 'BAD_REQUEST', 'Nombre invalido');
  return withIdempotency({ request: req, routeId: 'catalog.model.update', principalKind: PrincipalKind.USER, principalId: principal.id, body, execute: async (tx, context) => { const current = await tx.modelo.findUnique({ where: { id } }); if (!current) throw new ApiError(404, 'NOT_FOUND', 'Modelo no encontrado'); authorize(principal, 'ADMIN', current); const duplicate = await tx.modelo.findFirst({ where: { tenantId: current.tenantId, nombre, marcaId: current.marcaId, tipoId: current.tipoId, NOT: { id } } }); if (duplicate) throw new ApiError(409, 'CONFLICT', 'El modelo ya existe'); return successOutcome(await tx.modelo.update({ where: { tenantId_id: { tenantId: current.tenantId, id } }, data: { nombre } }), context.meta); } });
} catch (error) { return jsonError(toApiError(error)); } }
export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) { try { const principal = await authenticateRequest(req); const id = numericId(params.id); return withIdempotency({ request: req, routeId: 'catalog.model.delete', principalKind: PrincipalKind.USER, principalId: principal.id, body: {}, execute: async (tx) => { const current = await tx.modelo.findUnique({ where: { id }, include: { _count: { select: { equipos: true } } } }); if (!current) throw new ApiError(404, 'NOT_FOUND', 'Modelo no encontrado'); authorize(principal, 'ADMIN', current); if (current._count.equipos) throw new ApiError(409, 'CONFLICT', 'El modelo tiene equipos'); await tx.modelo.delete({ where: { tenantId_id: { tenantId: current.tenantId, id } } }); return emptyOutcome(); } });
} catch (error) { return jsonError(toApiError(error)); } }
