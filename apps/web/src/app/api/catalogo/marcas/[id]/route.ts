import { NextRequest } from 'next/server';
import { PrincipalKind } from '@prisma/client';
import { withIdempotency } from '@/lib/api/idempotency';
import { ApiError, emptyOutcome, jsonError, successOutcome, toApiError } from '@/lib/api/rest';
import { numericId } from '@/lib/api/ticket-command';
import { authorize } from '@/lib/auth/authorize';
import { authenticateRequest } from '@/lib/auth/session';

export async function PUT(req: NextRequest, { params }: { params: { id: string } }) { try { const principal = await authenticateRequest(req); const id = numericId(params.id); const body = await req.json().catch(() => ({})); const nombre = String(body.nombre || '').trim(); if (!nombre || nombre.length > 20) throw new ApiError(400, 'BAD_REQUEST', 'Nombre invalido');
  return withIdempotency({ request: req, routeId: 'catalog.brand.update', principalKind: PrincipalKind.USER, principalId: principal.id, body, execute: async (tx, context) => { const current = await tx.marca.findUnique({ where: { id } }); if (!current) throw new ApiError(404, 'NOT_FOUND', 'Marca no encontrada'); authorize(principal, 'ADMIN', current); return successOutcome(await tx.marca.update({ where: { tenantId_id: { tenantId: current.tenantId, id } }, data: { nombre } }), context.meta); } });
} catch (error) { return jsonError(toApiError(error)); } }
export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) { try { const principal = await authenticateRequest(req); const id = numericId(params.id); return withIdempotency({ request: req, routeId: 'catalog.brand.delete', principalKind: PrincipalKind.USER, principalId: principal.id, body: {}, execute: async (tx) => { const current = await tx.marca.findUnique({ where: { id }, include: { _count: { select: { equipos: true, modelos: true } } } }); if (!current) throw new ApiError(404, 'NOT_FOUND', 'Marca no encontrada'); authorize(principal, 'ADMIN', current); if (current._count.equipos || current._count.modelos) throw new ApiError(409, 'CONFLICT', 'La marca tiene referencias'); await tx.marcaTipo.deleteMany({ where: { tenantId: current.tenantId, marcaId: id } }); await tx.marca.delete({ where: { tenantId_id: { tenantId: current.tenantId, id } } }); return emptyOutcome(); } });
} catch (error) { return jsonError(toApiError(error)); } }
