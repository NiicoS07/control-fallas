import { NextRequest } from 'next/server';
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
        _count: { select: { equiposAsignados: true } },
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
    const descripcion = typeof body.descripcion === 'string' ? body.descripcion.trim() : null;
    if (!username || !password) {
      throw new ApiError(400, 'BAD_REQUEST', 'Username y contrasena son requeridos');
    }
    const passwordHash = await hashPassword(password);

    return withIdempotency({
      request,
      routeId: 'credential.create',
      principalKind: PrincipalKind.USER,
      principalId: principal.id,
      body: { username, password, descripcion },
      execute: async (tx, context) => {
        if (await tx.credencialDocente.findUnique({ where: { username }, select: { id: true } })) {
          throw new ApiError(409, 'CONFLICT', 'Username ya registrado');
        }
        const credential = await tx.credencialDocente.create({
          data: {
            tenantId: principal.tenantId!,
            username,
            passwordHash,
            descripcion,
            activo: true,
            creadoPor: principal.id,
          },
        });
        await emitDomainEvents(tx, principal.tenantId!, context, actorFromPrincipal(principal), [{
          aggregateType: AggregateType.CREDENTIAL, aggregateId: credential.id, aggregateVersion: credential.version,
          type: DomainEventType.CredentialChanged, changeKinds: ['created'],
          beforeScopes: [], afterScopes: credentialScopes(credential),
          queryKeys: credentialQueryKeys(principal.tenantId!),
          payload: { credentialId: credential.id, username: credential.username, activo: credential.activo },
        }]);
        return successOutcome(
          { id: credential.id, username: credential.username, descripcion: credential.descripcion, resource: { id: credential.id } },
          context.meta,
          201,
        );
      },
    });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}
