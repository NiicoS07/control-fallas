import { randomBytes } from 'crypto';
import { NextRequest } from 'next/server';
import { AuthMailTemplate, PrincipalKind } from '@prisma/client';
import { withIdempotency } from '@/lib/api/idempotency';
import { ApiError, jsonError, successOutcome, toApiError } from '@/lib/api/rest';
import { authorize } from '@/lib/auth/authorize';
import { hashAuthToken } from '@/lib/auth/crypto';
import { materializeAuthMail } from '@/lib/auth/mail-delivery';
import { authenticateRequest } from '@/lib/auth/session';
import { prisma } from '@/lib/prisma';

export async function POST(request: NextRequest) {
  try {
    const principal = await authenticateRequest(request);
    const body = (await request.json()) as { userId?: string };
    if (!body.userId) throw new ApiError(400, 'BAD_REQUEST', 'userId requerido');

    // Resource/tenant policy precedes idempotency lookup.
    const user = await prisma.usuario.findUnique({
      where: { id: body.userId },
      include: { authCredential: true },
    });
    if (!user || !user.tenantId) throw new ApiError(404, 'NOT_FOUND', 'Usuario no encontrado');
    authorize(principal, 'ADMIN', { tenantId: user.tenantId });
    if (user.emailVerificado || user.activo || !user.authCredential) {
      throw new ApiError(409, 'CONFLICT', 'El usuario no admite reenvio de activacion');
    }

    return withIdempotency({
      request,
      routeId: 'user.resendActivation',
      principalKind: PrincipalKind.USER,
      principalId: principal.id,
      body: { userId: body.userId },
      execute: async (tx, context) => {
        const token = randomBytes(32).toString('hex');
        const expiresAt = new Date(Date.now() + 48 * 60 * 60 * 1000);
        await tx.authCredential.update({
          where: { userId: user.id },
          data: {
            activationTokenHash: hashAuthToken(token),
            activationExpiresAt: expiresAt,
            activationConsumedAt: null,
            credentialVersion: { increment: 1 },
          },
        });
        await materializeAuthMail(tx, {
          commandId: context.commandId,
          template: AuthMailTemplate.ACTIVATION,
          recipient: user.email,
          token,
          expiresAt,
          tenantId: user.tenantId,
          recipientNombre: user.nombre,
          recipientRol: user.rol,
        });
        return successOutcome({ userId: user.id }, context.meta, 202);
      },
    });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}
