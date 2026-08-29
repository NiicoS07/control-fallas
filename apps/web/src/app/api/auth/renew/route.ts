import { NextRequest } from 'next/server';
import { RevocationReason } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { withIdempotency } from '@/lib/api/idempotency';
import { ApiError, jsonError, successOutcome, toApiError } from '@/lib/api/rest';
import {
  assertTenantAccessible,
  authenticateRequest,
  issueAccessSession,
  principalKind,
} from '@/lib/auth/session';

export async function POST(request: NextRequest) {
  try {
    // authenticateRequest already re-validates tenant status/epoch as of the
    // request, but re-checks here too: nothing must be able to mint a fresh,
    // longer-lived token from data staler than "right now".
    const principal = await authenticateRequest(request, { bearerOnly: true });
    const tenant = principal.tenantId
      ? await prisma.tenant.findUnique({
          where: { id: principal.tenantId },
          select: { status: true, accessEpoch: true },
        })
      : null;
    if (principal.tenantId) {
      assertTenantAccessible({ tokenTenantAccessEpoch: principal.tenantAccessEpoch, tenant });
    }
    let body: Record<string, unknown>;
    try {
      body = await request.json();
    } catch {
      throw new ApiError(400, 'BAD_REQUEST', 'JSON invalido');
    }
    return withIdempotency({
      request,
      routeId: 'auth.renew',
      principalKind: principalKind(principal),
      principalId: principal.id,
      body,
      execute: async (tx, context) => {
        if (Object.keys(body).length > 0) {
          throw new ApiError(400, 'BAD_REQUEST', 'El body de auth.renew debe ser {}');
        }
        const session = await issueAccessSession(
          principal.kind === 'USER'
            ? {
                kind: 'USER',
                id: principal.id,
                tenantId: principal.tenantId,
                tenantAccessEpoch: tenant?.accessEpoch ?? null,
                role: principal.role,
                authEpoch: principal.authEpoch,
                email: principal.email,
              }
            : {
                kind: 'DESKTOP_CREDENTIAL',
                id: principal.id,
                tenantId: principal.tenantId,
                tenantAccessEpoch: tenant!.accessEpoch,
                role: 'DESKTOP_CREDENTIAL',
                authEpoch: principal.authEpoch,
                username: principal.username,
              },
        );
        await tx.sessionRevocation.create({
          data: {
            sessionId: principal.sessionId,
            principalKind: principalKind(principal),
            principalId: principal.id,
            tenantId: principal.tenantId,
            authEpoch: principal.authEpoch,
            reason: RevocationReason.RENEW,
          },
        });
        return successOutcome({ session }, context.meta);
      },
    });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}
