import { NextRequest } from 'next/server';
import { PrincipalKind } from '@prisma/client';
import { withIdempotency } from '@/lib/api/idempotency';
import { ApiError, jsonError, jsonSuccess, successOutcome, toApiError } from '@/lib/api/rest';
import { authorize } from '@/lib/auth/authorize';
import { authenticateRequest } from '@/lib/auth/session';
import { prisma } from '@/lib/prisma';

const slug = (value: string) => value.toLowerCase().trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '');
const positive = (value: unknown) => Number.isInteger(Number(value)) && Number(value) > 0 ? Number(value) : null;

export async function GET(req: NextRequest) { try { const principal = await authenticateRequest(req); if (!principal.tenantId) throw new ApiError(403, 'FORBIDDEN', 'Operacion no autorizada'); const search = new URL(req.url).searchParams.get('search')?.trim();
  return jsonSuccess(await prisma.tipoEquipo.findMany({ where: { tenantId: principal.tenantId, ...(search ? { nombre: { contains: search, mode: 'insensitive' } } : {}) }, orderBy: { nombre: 'asc' } }));
} catch (error) { return jsonError(toApiError(error)); } }

export async function POST(req: NextRequest) { try { const principal = await authenticateRequest(req); if (!principal.tenantId) throw new ApiError(403, 'FORBIDDEN', 'Operacion no autorizada'); authorize(principal, 'ADMIN', { tenantId: principal.tenantId }); const body = await req.json().catch(() => ({})); const nombre = String(body.nombre || '').trim(); if (!nombre || nombre.length > 20) throw new ApiError(400, 'BAD_REQUEST', 'Nombre de tipo invalido');
  return withIdempotency({ request: req, routeId: 'catalog.type.create', principalKind: PrincipalKind.USER, principalId: principal.id, body, execute: async (tx, context) => successOutcome(await tx.tipoEquipo.create({ data: {
    tenantId: principal.tenantId!, nombre, slug: slug(nombre), icono: typeof body.icono === 'string' ? body.icono : 'monitor-speaker', allowLaboratorio: body.allowLaboratorio ?? true,
    allowAula: body.allowAula ?? false, allowSinUbicacion: body.allowSinUbicacion ?? true, allowRolDocente: body.allowRolDocente === true,
    maxPorLaboratorio: positive(body.maxPorLaboratorio), maxPorAula: positive(body.maxPorAula),
  } }), context.meta, 201) });
} catch (error) { return jsonError(toApiError(error)); } }
