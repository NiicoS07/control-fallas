import { NextRequest } from 'next/server';
import { PrincipalKind } from '@prisma/client';
import { withIdempotency } from '@/lib/api/idempotency';
import { ApiError, emptyOutcome, jsonError, successOutcome, toApiError } from '@/lib/api/rest';
import { numericId } from '@/lib/api/ticket-command';
import { parseTipoReporte } from '@/lib/api/ticket-clasificacion';
import { authorize } from '@/lib/auth/authorize';
import { authenticateRequest } from '@/lib/auth/session';

export async function PUT(req: NextRequest, { params }: { params: { id: string } }) { try { const principal = await authenticateRequest(req); const id = numericId(params.id); const body = await req.json().catch(() => ({}));
  // RF039: solo se toca si viene en el cuerpo, para no pisarlo desde el toggle de activo.
  const tipoReporte = parseTipoReporte(body.tipoReporte, 'tipo de reporte'); if (tipoReporte && tipoReporte !== 'FALLA') throw new ApiError(400, 'BAD_REQUEST', 'Los tipos de falla solo se usan para FALLA; la mantención usa categorías'); return withIdempotency({ request: req, routeId: 'failureType.update', principalKind: PrincipalKind.USER, principalId: principal.id, body,
  execute: async (tx, context) => { const current = await tx.tipoFalla.findUnique({ where: { id } }); if (!current) throw new ApiError(404, 'NOT_FOUND', 'Tipo de falla no encontrado'); authorize(principal, 'ADMIN', current); const nombre = typeof body.nombre === 'string' ? body.nombre.trim() : current.nombre; if (!nombre) throw new ApiError(400, 'BAD_REQUEST', 'Nombre obligatorio'); const duplicate = await tx.tipoFalla.findFirst({ where: { tenantId: current.tenantId, nombre, NOT: { id } } }); if (duplicate) throw new ApiError(409, 'CONFLICT', 'El tipo de falla ya existe'); return successOutcome(await tx.tipoFalla.update({ where: { tenantId_id: { tenantId: current.tenantId, id } }, data: { nombre, ...(body.descripcion !== undefined ? { descripcion: typeof body.descripcion === 'string' ? body.descripcion.trim() || null : null } : {}), ...(typeof body.activo === 'boolean' ? { activo: body.activo } : {}), ...(tipoReporte ? { tipoReporte } : {}) } }), context.meta); } });
} catch (error) { return jsonError(toApiError(error)); } }
export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) { try { const principal = await authenticateRequest(req); const id = numericId(params.id); return withIdempotency({ request: req, routeId: 'failureType.delete', principalKind: PrincipalKind.USER, principalId: principal.id, body: {}, execute: async (tx) => { const current = await tx.tipoFalla.findUnique({ where: { id }, include: { _count: { select: { items: true } } } }); if (!current) throw new ApiError(404, 'NOT_FOUND', 'Tipo de falla no encontrado'); authorize(principal, 'ADMIN', current); if (current._count.items) throw new ApiError(409, 'CONFLICT', 'El tipo de falla tiene tickets'); await tx.tipoFalla.delete({ where: { tenantId_id: { tenantId: current.tenantId, id } } }); return emptyOutcome(); } });
} catch (error) { return jsonError(toApiError(error)); } }
