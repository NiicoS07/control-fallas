import { NextRequest } from 'next/server';
import { PrincipalKind } from '@prisma/client';
import { withIdempotency } from '@/lib/api/idempotency';
import { ApiError, jsonError, jsonSuccess, successOutcome, toApiError } from '@/lib/api/rest';
import { authorize, requireTenant } from '@/lib/auth/authorize';
import { authenticateRequest } from '@/lib/auth/session';
import { prisma } from '@/lib/prisma';

export async function GET(req: NextRequest) { try { const principal = await authenticateRequest(req); const tenantId = requireTenant(principal); const url = new URL(req.url); const tipoId = Number(url.searchParams.get('tipoId')) || undefined; const search = url.searchParams.get('search')?.trim();
  return jsonSuccess(await prisma.marca.findMany({ where: { tenantId, ...(search ? { nombre: { contains: search, mode: 'insensitive' } } : {}), ...(tipoId ? { OR: [{ tipos: { some: { tenantId, tipoId } } }, { modelos: { some: { tenantId, tipoId } } }] } : {}) }, select: { id: true, nombre: true }, orderBy: { nombre: 'asc' } }));
} catch (error) { return jsonError(toApiError(error)); } }

export async function POST(req: NextRequest) { try { const principal = await authenticateRequest(req); const tenantId = requireTenant(principal); authorize(principal, 'ADMIN', { tenantId }); const body = await req.json().catch(() => ({})); const nombre = String(body.nombre || '').trim(); const tipoId = Number(body.tipoId);
  if (!nombre || nombre.length > 20 || !Number.isInteger(tipoId)) throw new ApiError(400, 'BAD_REQUEST', 'Datos de marca invalidos');
  return withIdempotency({ request: req, routeId: 'catalog.brand.create', principalKind: PrincipalKind.USER, principalId: principal.id, body, execute: async (tx, context) => {
    const type = await tx.tipoEquipo.findUnique({ where: { tenantId_id: { tenantId, id: tipoId } } }); if (!type) throw new ApiError(404, 'NOT_FOUND', 'Tipo no encontrado');
    const brand = await tx.marca.upsert({ where: { tenantId_nombre: { tenantId, nombre } }, update: {}, create: { tenantId, nombre } });
    await tx.marcaTipo.upsert({ where: { tenantId_marcaId_tipoId: { tenantId, marcaId: brand.id, tipoId } }, update: {}, create: { tenantId, marcaId: brand.id, tipoId } });
    return successOutcome(brand, context.meta, 201); } });
} catch (error) { return jsonError(toApiError(error)); } }
