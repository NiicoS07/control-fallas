import { NextRequest } from 'next/server';
import { PrincipalKind, RevocationReason } from '@prisma/client';
import { withIdempotency } from '@/lib/api/idempotency';
import { ApiError, jsonError, successOutcome, toApiError } from '@/lib/api/rest';
import {
  AggregateType, DomainEventType, actorFromPrincipal, credentialActivationQueryKeys, credentialScopes, emitDomainEvents,
} from '@/lib/api/realtime-events';
import { authorize } from '@/lib/auth/authorize';
import { authenticateRequest } from '@/lib/auth/session';
import { prisma } from '@/lib/prisma';

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> | { id: string } },
) {
  try {
    const principal = await authenticateRequest(request);
    const { id } = params instanceof Promise ? await params : params;
    const body = (await request.json()) as { activo?: boolean };
    if (typeof body.activo !== 'boolean') {
      throw new ApiError(400, 'BAD_REQUEST', 'activo debe ser boolean');
    }
    const credential = await prisma.credencialDocente.findUnique({ where: { id } });
    if (!credential) throw new ApiError(404, 'NOT_FOUND', 'Credencial no encontrada');
    authorize(principal, 'ADMIN', credential);

    return withIdempotency({
      request,
      routeId: 'credential.setActive',
      principalKind: PrincipalKind.USER,
      principalId: principal.id,
      body,
      execute: async (tx, context) => {
        const current = await tx.credencialDocente.findUniqueOrThrow({ where: { tenantId_id: { tenantId: credential.tenantId, id: credential.id } } });
        const changesActivation = current.activo !== body.activo;
        if (!changesActivation) {
          return successOutcome(
            { id: current.id, activo: current.activo, authEpoch: current.authEpoch },
            context.meta,
          );
        }
        const cas = await tx.credencialDocente.updateMany({
          where: { tenantId: current.tenantId, id: current.id, version: current.version },
          data: {
            activo: body.activo,
            authEpoch: { increment: 1 },
            version: { increment: 1 },
          },
        });
        if (cas.count !== 1) throw new ApiError(409, 'CONFLICT', 'La credencial fue modificada por otra operacion, reintente');
        const updated = await tx.credencialDocente.findUniqueOrThrow({ where: { tenantId_id: { tenantId: current.tenantId, id: current.id } } });
        if (current.activo && !body.activo) {
          await tx.principalRevocation.create({
            data: {
              principalKind: PrincipalKind.DESKTOP_CREDENTIAL,
              principalId: updated.id,
              tenantId: updated.tenantId,
              authEpoch: updated.authEpoch,
              reason: RevocationReason.INACTIVE,
            },
          });
        }
        await emitDomainEvents(tx, updated.tenantId, context, actorFromPrincipal(principal), [{
          aggregateType: AggregateType.CREDENTIAL, aggregateId: updated.id, aggregateVersion: updated.version,
          type: DomainEventType.CredentialChanged, changeKinds: ['authorization_changed'],
          beforeScopes: credentialScopes(current), afterScopes: credentialScopes(updated),
          queryKeys: credentialActivationQueryKeys(updated.tenantId, updated.id),
          payload: { credentialId: updated.id, activo: updated.activo },
        }]);
        return successOutcome(
          { id: updated.id, activo: updated.activo, authEpoch: updated.authEpoch },
          context.meta,
        );
      },
    });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}
