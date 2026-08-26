import { NextRequest } from 'next/server';
import { ApiError, jsonError, jsonSuccess } from '@/lib/api/rest';
import { hashAuthToken } from '@/lib/auth/crypto';
import { prisma } from '@/lib/prisma';
import { enforceAuthRateLimit } from '@/lib/auth/rate-limit';

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as { token?: string };
    if (!body.token) throw new ApiError(400, 'BAD_REQUEST', 'Token requerido');
    const tokenHash = hashAuthToken(body.token);
    await enforceAuthRateLimit(request, 'auth.verifyActivationToken', tokenHash, 20);
    const credential = await prisma.authCredential.findUnique({
      where: { activationTokenHash: tokenHash },
      select: { activationExpiresAt: true, activationConsumedAt: true },
    });
    return jsonSuccess({
      valid: Boolean(
        credential &&
          !credential.activationConsumedAt &&
          credential.activationExpiresAt &&
          credential.activationExpiresAt > new Date(),
      ),
    });
  } catch (error) {
    return jsonError(error instanceof ApiError ? error : new ApiError(400, 'BAD_REQUEST', 'JSON invalido'));
  }
}
