import { randomBytes } from 'crypto';
import { NextRequest } from 'next/server';
import { AuthMailTemplate, PrincipalKind } from '@prisma/client';
import { withIdempotency } from '@/lib/api/idempotency';
import { ApiError, jsonError, successOutcome } from '@/lib/api/rest';
import { anonymousPrincipalId, hashAuthToken, normalizeEmail } from '@/lib/auth/crypto';
import { materializeAuthMail } from '@/lib/auth/mail-delivery';
import { enforceAuthRateLimit } from '@/lib/auth/rate-limit';

const UNIFORM_MESSAGE = 'Si el correo existe, recibiras un enlace de restablecimiento';

export async function POST(request: NextRequest) {
  let body: { email?: string };
  try {
    body = await request.json();
  } catch {
    return jsonError(new ApiError(400, 'BAD_REQUEST', 'JSON invalido'));
  }
  if (!body.email) return jsonError(new ApiError(400, 'BAD_REQUEST', 'Email requerido'));
  const email = normalizeEmail(body.email);
  try {
    await enforceAuthRateLimit(request, 'auth.forgotPassword', email, 5);
  } catch (error) {
    return jsonError(error as ApiError);
  }

  return withIdempotency({
    request,
    routeId: 'auth.forgotPassword',
    principalKind: PrincipalKind.ANONYMOUS,
    principalId: anonymousPrincipalId(email),
    body: { email },
    execute: async (tx, context) => {
      const user = await tx.usuario.findUnique({
        where: { email },
        include: { authCredential: true },
      });
      if (user?.activo && user.emailVerificado && user.authCredential) {
        const token = randomBytes(32).toString('hex');
        const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
        await tx.authCredential.update({
          where: { userId: user.id },
          data: {
            resetTokenHash: hashAuthToken(token),
            resetExpiresAt: expiresAt,
            resetConsumedAt: null,
            credentialVersion: { increment: 1 },
          },
        });
        await materializeAuthMail(tx, {
          commandId: context.commandId,
          template: AuthMailTemplate.RESET_PASSWORD,
          recipient: email,
          token,
          expiresAt,
          tenantId: user.tenantId,
          recipientNombre: user.nombre,
        });
      }
      return successOutcome({ message: UNIFORM_MESSAGE }, context.meta, 202);
    },
  });
}
