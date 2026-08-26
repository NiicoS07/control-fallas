import { NextRequest } from 'next/server';
import { PrincipalKind } from '@prisma/client';
import { withIdempotency } from '@/lib/api/idempotency';
import { ApiError, jsonError, jsonSuccess, successOutcome, toApiError } from '@/lib/api/rest';
import { authorize, requireTenant } from '@/lib/auth/authorize';
import { authenticateRequest } from '@/lib/auth/session';
import { prisma } from '@/lib/prisma';

export async function GET(req: NextRequest) { try { const principal = await authenticateRequest(req); const tenantId = requireTenant(principal); authorize(principal, 'ADMIN', { tenantId }); return jsonSuccess(await prisma.tipoFalla.findMany({ where: { tenantId }, orderBy: { nombre: 'asc' }, include: { _count: { select: { items: true } } } })); } catch (error) { return jsonError(toApiError(error)); } }
export async function POST(req: NextRequest) { try { const principal = await authenticateRequest(req); const tenantId = requireTenant(principal); authorize(principal, 'ADMIN', { tenantId }); const body = await req.json().catch(() => ({})); const nombre = String(body.nombre || '').trim(); if (!nombre) throw new ApiError(400, 'BAD_REQUEST', 'Nombre obligatorio');
  return withIdempotency({ request: req, routeId: 'failureType.create', principalKind: PrincipalKind.USER, principalId: principal.id, body, execute: async (tx, context) => { const existing = await tx.tipoFalla.findUnique({ where: { tenantId_nombre: { tenantId, nombre } } }); if (existing) throw new ApiError(409, 'CONFLICT', 'El tipo de falla ya existe'); const created = await tx.tipoFalla.create({ data: { tenantId, nombre, descripcion: typeof body.descripcion === 'string' ? body.descripcion.trim() || null : null } }); return successOutcome(created, context.meta, 201); } });
} catch (error) { return jsonError(toApiError(error)); } }
