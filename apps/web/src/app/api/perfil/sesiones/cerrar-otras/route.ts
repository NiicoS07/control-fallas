import { NextRequest } from 'next/server';
import { PrincipalKind, RevocationReason } from '@prisma/client';
import { withIdempotency } from '@/lib/api/idempotency';
import { ApiError, jsonError, successOutcome, toApiError } from '@/lib/api/rest';
import { authenticateRequest } from '@/lib/auth/session';
import { enforceAuthRateLimit } from '@/lib/auth/rate-limit';
import {
  assertUserSessionsTableAvailable,
  isUserSessionsTableMissing,
  revokeOtherUserSessions,
  userSessionsUnavailable,
} from '@/lib/auth/user-sessions';

export async function POST(request: NextRequest) {
  try {
    const principal = await authenticateRequest(request);
    if (principal.kind !== 'USER') {
      throw new ApiError(403, 'FORBIDDEN', 'Solo usuarios pueden administrar sesiones');
    }
    await enforceAuthRateLimit(request, 'profile.closeOtherSessions', principal.id, 10);
    await assertUserSessionsTableAvailable();
    let body: Record<string, unknown>;
    try {
      body = await request.json();
    } catch {
      throw new ApiError(400, 'BAD_REQUEST', 'JSON invalido');
    }
    return withIdempotency({
      request,
      routeId: 'profile.closeOtherSessions',
      principalKind: PrincipalKind.USER,
      principalId: principal.id,
      body,
      execute: async (tx, context) => {
        if (Object.keys(body).length > 0) {
          throw new ApiError(400, 'BAD_REQUEST', 'El body debe ser {}');
        }

        const sessionIds = await revokeOtherUserSessions(tx, {
          principalId: principal.id,
          tenantId: principal.tenantId,
          currentSessionId: principal.sessionId,
        });

        if (sessionIds.length > 0) {
          await tx.sessionRevocation.createMany({
            data: sessionIds.map((sessionId) => ({
              sessionId,
              principalKind: PrincipalKind.USER,
              principalId: principal.id,
              tenantId: principal.tenantId,
              authEpoch: principal.authEpoch,
              reason: RevocationReason.LOGOUT,
            })),
          });

          if (principal.tenantId) {
            await tx.auditLog.create({
              data: {
                tenantId: principal.tenantId,
                accion: 'SESION_CERRADA',
                entidad: 'Sesion',
                usuarioId: principal.id,
                usuarioNombre: principal.email,
                usuarioTipo: principal.role,
                descripcion: 'Otras sesiones cerradas desde el perfil',
                metadata: { cantidad: sessionIds.length },
              },
            });
          }
        }

        return successOutcome({ cerradas: sessionIds.length }, context.meta);
      },
    });
  } catch (error) {
    const apiError = isUserSessionsTableMissing(error) ? userSessionsUnavailable() : toApiError(error);
    return jsonError(apiError);
  }
}
