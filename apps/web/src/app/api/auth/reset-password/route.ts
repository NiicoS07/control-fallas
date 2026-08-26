import { NextRequest } from 'next/server';
import { PrincipalKind, RevocationReason } from '@prisma/client';
import { withIdempotency } from '@/lib/api/idempotency';
import { ApiError, jsonError, successOutcome } from '@/lib/api/rest';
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
  const passwordValidation = validatePassword(body.password);
  if (!passwordValidation.valid) {
    return jsonError(
      new ApiError(400, 'BAD_REQUEST', 'Contrasena invalida', passwordValidation.errors),
    );
  }

  const tokenHash = hashAuthToken(body.token);
  try {
    await enforceAuthRateLimit(request, 'auth.resetPassword', tokenHash, 10);
  } catch (error) {
    return jsonError(error as ApiError);
  }
  // Token state is deliberately consumed inside execute. The HMAC principal
  // is stable after consumption, allowing same key+hash to replay its outcome.
  const passwordHash = await hashPassword(body.password);

  return withIdempotency({
    request,
    routeId: 'auth.resetPassword',
    principalKind: PrincipalKind.ANONYMOUS,
    principalId: anonymousPrincipalId(tokenHash),
    body,
    execute: async (tx, context) => {
      const current = await tx.authCredential.findUnique({
        where: { resetTokenHash: tokenHash },
        include: { user: true },
      });
      if (!current || current.resetConsumedAt || !current.resetExpiresAt || current.resetExpiresAt <= new Date()) {
        throw new ApiError(401, 'AUTH_REQUIRED', 'Token invalido o expirado');
      }
      const now = new Date();
      await tx.authCredential.update({
        where: { userId: current.userId },
        data: {
          passwordHash,
          passwordChangedAt: now,
          resetTokenHash: null,
          resetExpiresAt: null,
          resetConsumedAt: now,
          credentialVersion: { increment: 1 },
        },
      });
      const user = await tx.usuario.update({
        where: { id: current.userId },
        data: { authEpoch: { increment: 1 } },
      });
      await tx.principalRevocation.create({
        data: {
          principalKind: PrincipalKind.USER,
          principalId: user.id,
          tenantId: user.tenantId,
          authEpoch: user.authEpoch,
          reason: RevocationReason.RESET,
        },
      });
      return successOutcome({ message: 'Contrasena actualizada exitosamente' }, context.meta);
    },
  });
}
