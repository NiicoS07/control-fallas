import { NextRequest } from 'next/server';
import { randomUUID } from 'crypto';
import { PrincipalKind } from '@prisma/client';
import { withIdempotency } from '@/lib/api/idempotency';
import { ApiError, jsonError, jsonSuccess, successOutcome, toApiError } from '@/lib/api/rest';
import {
  AggregateType, DomainEventType, actorFromPrincipal, credentialQueryKeys, credentialScopes, emitDomainEvents,
} from '@/lib/api/realtime-events';
import { authorize } from '@/lib/auth/authorize';
import { hashPassword } from '@/lib/auth/password';
import { authenticateRequest } from '@/lib/auth/session';
import { prisma } from '@/lib/prisma';

export async function GET(request: NextRequest) {
  try {
    const principal = await authenticateRequest(request);
    if (!principal.tenantId) throw new ApiError(403, 'FORBIDDEN', 'Operacion no autorizada');
    authorize(principal, 'ADMIN', { tenantId: principal.tenantId });
    const credentials = await prisma.credencialDocente.findMany({
      where: { tenantId: principal.tenantId },
      select: {
        id: true,
        username: true,
        activo: true,
        descripcion: true,
        createdAt: true,
        updatedAt: true,
        laboratorioId: true,
        laboratorio: { select: { id: true, nombre: true } },
        revisionAsignacion: true,
      },
      orderBy: { createdAt: 'desc' },
    });
    return jsonSuccess(credentials);
  } catch (error) {
    return jsonError(toApiError(error));
  }
}

export async function POST(request: NextRequest) {
  try {
    const principal = await authenticateRequest(request);
    if (!principal.tenantId) throw new ApiError(403, 'FORBIDDEN', 'Operacion no autorizada');
    authorize(principal, 'ADMIN', { tenantId: principal.tenantId });
    const body = (await request.json()) as Record<string, unknown>;
    if ('tenantId' in body || 'tenantSlug' in body) {
      throw new ApiError(400, 'BAD_REQUEST', 'El tenant se deriva de la sesion');
    }
    const username = typeof body.username === 'string' ? body.username.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const laboratorioId = Number(body.laboratorioId);
    if (!Number.isSafeInteger(laboratorioId) || laboratorioId <= 0) throw new ApiError(400, 'BAD_REQUEST', 'laboratorioId es obligatorio');
    if (!username || !password) {
      throw new ApiError(400, 'BAD_REQUEST', 'Username y contrasena son requeridos');
    }
    const passwordHash = await hashPassword(password);

    return await withIdempotency({
      request,
      routeId: 'credential.create',
      principalKind: PrincipalKind.USER,
      principalId: principal.id,
      body: { username, password, laboratorioId },
      execute: async (tx, context) => {
        const laboratory = await tx.laboratorio.findUnique({ where: { tenantId_id: { tenantId: principal.tenantId!, id: laboratorioId } } });
        if (!laboratory) throw new ApiError(404, 'NOT_FOUND', 'Laboratorio no encontrado');
        const id = randomUUID();
        const inserted = await tx.credencialDocente.createMany({
          data: { id, tenantId: principal.tenantId!, laboratorioId, username,
            passwordHash, descripcion: laboratory.nombre, activo: true, creadoPor: principal.id },
          skipDuplicates: true,
        });
        if (!inserted.count) throw new ApiError(409, 'CONFLICT', 'El laboratorio ya tiene credencial o el usuario ya existe');
        const credential = await tx.credencialDocente.findUniqueOrThrow({ where: { id } });
        await emitDomainEvents(tx, principal.tenantId!, context, actorFromPrincipal(principal), [{
          aggregateType: AggregateType.CREDENTIAL, aggregateId: credential.id, aggregateVersion: credential.version,
          type: DomainEventType.CredentialChanged, changeKinds: ['created'],
          beforeScopes: [], afterScopes: credentialScopes(credential),
          queryKeys: credentialQueryKeys(principal.tenantId!),
          payload: { credentialId: credential.id, username: credential.username, activo: credential.activo },
        }]);
        return successOutcome(
          { id: credential.id, username: credential.username, descripcion: credential.descripcion, laboratorioId: credential.laboratorioId, resource: { id: credential.id } },
          context.meta,
          201,
        );
      },
    });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}
