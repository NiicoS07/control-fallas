import { NextRequest } from 'next/server';
import { PrincipalKind } from '@prisma/client';
import { withIdempotency } from '@/lib/api/idempotency';
import { ApiError, jsonError, jsonSuccess, successOutcome, toApiError } from '@/lib/api/rest';
import { authorize, requireTenant } from '@/lib/auth/authorize';
import { authenticateRequest } from '@/lib/auth/session';
import { prisma } from '@/lib/prisma';

export async function GET(req: NextRequest) { try { const principal = await authenticateRequest(req); const tenantId = requireTenant(principal); const url = new URL(req.url); const marcaId = Number(url.searchParams.get('marcaId')); const tipoId = Number(url.searchParams.get('tipoId')); if (!marcaId || !tipoId) throw new ApiError(400, 'BAD_REQUEST', 'marcaId y tipoId son obligatorios'); const search = url.searchParams.get('search')?.trim();
  return jsonSuccess(await prisma.modelo.findMany({ where: { tenantId, marcaId, tipoId, ...(search ? { nombre: { contains: search, mode: 'insensitive' } } : {}) }, select: { id: true, nombre: true }, orderBy: { nombre: 'asc' } }));
} catch (error) { return jsonError(toApiError(error)); } }

export async function POST(req: NextRequest) { try { const principal = await authenticateRequest(req); const tenantId = requireTenant(principal); authorize(principal, 'ADMIN', { tenantId }); const body = await req.json().catch(() => ({})); const nombre = String(body.nombre || '').trim(); const marcaId = Number(body.marcaId); const tipoId = Number(body.tipoId);
  if (!nombre || nombre.length > 50 || !Number.isInteger(marcaId) || !Number.isInteger(tipoId)) throw new ApiError(400, 'BAD_REQUEST', 'Datos de modelo invalidos');
  return withIdempotency({ request: req, routeId: 'catalog.model.create', principalKind: PrincipalKind.USER, principalId: principal.id, body, execute: async (tx, context) => {
    const [brand, type] = await Promise.all([tx.marca.findUnique({ where: { tenantId_id: { tenantId, id: marcaId } } }), tx.tipoEquipo.findUnique({ where: { tenantId_id: { tenantId, id: tipoId } } })]);
    if (!brand || !type) throw new ApiError(404, 'NOT_FOUND', 'Marca o tipo no encontrado');
    const model = await tx.modelo.upsert({ where: { tenantId_nombre_marcaId_tipoId: { tenantId, nombre, marcaId, tipoId } }, update: {}, create: { tenantId, nombre, marcaId, tipoId } });
    await tx.marcaTipo.upsert({ where: { tenantId_marcaId_tipoId: { tenantId, marcaId, tipoId } }, update: {}, create: { tenantId, marcaId, tipoId } });
    return successOutcome(model, context.meta, 201); } });
} catch (error) { return jsonError(toApiError(error)); } }
