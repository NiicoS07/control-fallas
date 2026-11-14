import { NextRequest } from 'next/server';
import { RevocationReason } from '@prisma/client';
import { withIdempotency } from '@/lib/api/idempotency';
import { ApiError, jsonError, successOutcome, toApiError } from '@/lib/api/rest';
import { authenticateRequest, principalKind } from '@/lib/auth/session';
import { markUserSessionRevokedBestEffort } from '@/lib/auth/user-sessions';

export async function POST(request: NextRequest) {
  try {
    const principal = await authenticateRequest(request);
    let body: Record<string, unknown>;
    try {
      body = await request.json();
    } catch {
      throw new ApiError(400, 'BAD_REQUEST', 'JSON invalido');
    }
    const response = await withIdempotency({
      request,
      routeId: 'auth.logout',
      principalKind: principalKind(principal),
      principalId: principal.id,
      body,
      execute: async (tx, context) => {
        if (Object.keys(body).length > 0) {
          throw new ApiError(400, 'BAD_REQUEST', 'El body de auth.logout debe ser {}');
        }
        await tx.sessionRevocation.create({
          data: {
            sessionId: principal.sessionId,
            principalKind: principalKind(principal),
            principalId: principal.id,
            tenantId: principal.tenantId,
            authEpoch: principal.authEpoch,
            reason: RevocationReason.LOGOUT,
          },
        });
        return successOutcome({ cerrada: true }, context.meta);
      },
    });
    if (principal.kind === 'USER' && response.ok) {
      await markUserSessionRevokedBestEffort({
        sessionId: principal.sessionId,
        principalId: principal.id,
      });
    }
    return response;
  } catch (error) {
    return jsonError(toApiError(error));
  }
}
