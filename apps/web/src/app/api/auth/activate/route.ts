import { NextRequest } from 'next/server';
import { EventActorKind, PrincipalKind, RevocationReason } from '@prisma/client';
import { withIdempotency } from '@/lib/api/idempotency';
import { ApiError, jsonError, successOutcome } from '@/lib/api/rest';
import { AggregateType, DomainEventType, emitDomainEvents, userQueryKeys, userScopes } from '@/lib/api/realtime-events';
import { anonymousPrincipalId, hashAuthToken } from '@/lib/auth/crypto';
import { hashPassword, validatePassword } from '@/lib/auth/password';
import { enforceAuthRateLimit } from '@/lib/auth/rate-limit';

export async function POST(request: NextRequest) {
  let body: { token?: string; password?: string };
  try {
    body = await request.json();
  } catch {
    return jsonError(new ApiError(400, 'BAD_REQUEST', 'JSON invalido'));
  }
  if (!body.token || !body.password) {
    return jsonError(new ApiError(400, 'BAD_REQUEST', 'Token y contrasena son requeridos'));
  }
  const validation = validatePassword(body.password);
  if (!validation.valid) {
    return jsonError(new ApiError(400, 'BAD_REQUEST', 'Contrasena invalida', validation.errors));
  }

  const tokenHash = hashAuthToken(body.token);
  try {
    await enforceAuthRateLimit(request, 'auth.activate', tokenHash, 10);
  } catch (error) {
    return jsonError(error as ApiError);
  }
  // The HMAC fingerprint is the reproducible anonymous principal. State of the
  // one-shot token is checked only inside the first command transaction so an
  // authorized replay can reach the byte-identical stored outcome.
  const passwordHash = await hashPassword(body.password);

  return withIdempotency({
    request,
    routeId: 'auth.activate',
    principalKind: PrincipalKind.ANONYMOUS,
    principalId: anonymousPrincipalId(tokenHash),
    body,
    execute: async (tx, context) => {
      const current = await tx.authCredential.findUnique({
        where: { activationTokenHash: tokenHash },
        include: { user: true },
      });
      if (!current || current.activationConsumedAt || !current.activationExpiresAt || current.activationExpiresAt <= new Date()) {
        throw new ApiError(401, 'AUTH_REQUIRED', 'Token invalido o expirado');
      }
      const now = new Date();
      await tx.authCredential.update({
        where: { userId: current.userId },
        data: {
          passwordHash,
          passwordChangedAt: now,
          activationTokenHash: null,
          activationExpiresAt: null,
          activationConsumedAt: now,
          credentialVersion: { increment: 1 },
        },
      });
      const before = current.user;
      const cas = await tx.usuario.updateMany({
        where: { tenantId: before.tenantId, id: before.id, version: before.version },
        // `accountState` es lo único que gobierna el login (session.ts,
        // config.ts); `activo` es legado pero se mantiene en espejo mientras
        // algo lo siga leyendo (userScopes).
        data: { emailVerificado: true, activo: true, accountState: 'ACTIVE', authEpoch: { increment: 1 }, version: { increment: 1 } },
      });
      if (cas.count !== 1) throw new ApiError(409, 'CONFLICT', 'El usuario fue modificado por otra operacion, reintente');
      const user = await tx.usuario.findUniqueOrThrow({ where: { tenantId_id: { tenantId: before.tenantId!, id: before.id } } });
      await tx.principalRevocation.create({
        data: {
          principalKind: PrincipalKind.USER,
          principalId: user.id,
          tenantId: user.tenantId,
          authEpoch: user.authEpoch,
          reason: RevocationReason.ACTIVATED,
        },
      });
      // No authenticated principal performs this command: it is the newly
      // activated user's own one-shot token, not an admin/support actor.
      await emitDomainEvents(tx, user.tenantId!, context, { kind: EventActorKind.SYSTEM, id: user.id }, [{
        aggregateType: AggregateType.USER, aggregateId: user.id, aggregateVersion: user.version,
        type: DomainEventType.UserChanged, changeKinds: ['activated', 'authorization_changed'],
        beforeScopes: userScopes(before), afterScopes: userScopes(user),
        queryKeys: userQueryKeys(user.tenantId!),
        payload: { userId: user.id, emailVerificado: user.emailVerificado, activo: user.activo },
      }]);
      return successOutcome({ message: 'Cuenta activada exitosamente' }, context.meta);
    },
  });
}
