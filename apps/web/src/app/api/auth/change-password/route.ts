import { NextRequest } from 'next/server';
import { PrincipalKind, RevocationReason } from '@prisma/client';
import { withIdempotency } from '@/lib/api/idempotency';
import { ApiError, jsonError, successOutcome, toApiError } from '@/lib/api/rest';
import { authenticateRequest } from '@/lib/auth/session';
import { hashPassword, validatePassword, verifyPassword } from '@/lib/auth/password';
import { prisma } from '@/lib/prisma';

export async function POST(request: NextRequest) {
  try {
    const principal = await authenticateRequest(request);
    if (principal.kind !== 'USER') throw new ApiError(403, 'FORBIDDEN', 'Operacion no autorizada');
    const body = (await request.json()) as { currentPassword?: string; newPassword?: string };
    if (!body.currentPassword || !body.newPassword) {
      throw new ApiError(400, 'BAD_REQUEST', 'Contrasena actual y nueva son requeridas');
    }
    const validation = validatePassword(body.newPassword);
    if (!validation.valid) {
      throw new ApiError(400, 'BAD_REQUEST', 'Contrasena invalida', validation.errors);
    }

    const credential = await prisma.authCredential.findUnique({ where: { userId: principal.id } });
    if (!credential?.passwordHash || !(await verifyPassword(body.currentPassword, credential.passwordHash))) {
      throw new ApiError(401, 'AUTH_REQUIRED', 'Contrasena actual incorrecta');
    }
    const passwordHash = await hashPassword(body.newPassword);

    return withIdempotency({
      request,
      routeId: 'auth.changePassword',
      principalKind: PrincipalKind.USER,
      principalId: principal.id,
      body,
      execute: async (tx, context) => {
        const changed = await tx.authCredential.updateMany({
          where: {
            userId: principal.id,
            credentialVersion: credential.credentialVersion,
            passwordHash: credential.passwordHash,
          },
          data: {
            passwordHash,
            passwordChangedAt: new Date(),
            credentialVersion: { increment: 1 },
          },
        });
        if (changed.count !== 1) {
          throw new ApiError(409, 'CONFLICT', 'La credencial cambio durante la operacion');
        }
        const user = await tx.usuario.update({
          where: { id: principal.id },
          data: { authEpoch: { increment: 1 } },
        });
        await tx.principalRevocation.create({
          data: {
            principalKind: PrincipalKind.USER,
            principalId: user.id,
            tenantId: user.tenantId,
            authEpoch: user.authEpoch,
            reason: RevocationReason.PASSWORD_CHANGED,
          },
        });
        return successOutcome({ message: 'Contrasena actualizada exitosamente' }, context.meta);
      },
    });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}
