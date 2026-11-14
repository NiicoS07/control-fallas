import { NextRequest } from 'next/server';
import { PrincipalKind, RevocationReason } from '@prisma/client';
import { withIdempotency } from '@/lib/api/idempotency';
import { ApiError, jsonError, successOutcome, toApiError } from '@/lib/api/rest';
import { authenticateRequest } from '@/lib/auth/session';
import { enforceAuthRateLimit } from '@/lib/auth/rate-limit';

export async function POST(request: NextRequest) {
  try {
    const principal = await authenticateRequest(request);
    if (principal.kind !== 'USER') throw new ApiError(403, 'FORBIDDEN', 'Solo usuarios pueden administrar sesiones');
    await enforceAuthRateLimit(request, 'profile.closeOtherSessions', principal.id, 10);
    let body: Record<string, unknown>;
    try { body = await request.json(); } catch { throw new ApiError(400, 'BAD_REQUEST', 'JSON invalido'); }
    return withIdempotency({ request, routeId: 'profile.closeOtherSessions', principalKind: PrincipalKind.USER, principalId: principal.id, body, execute: async (tx, context) => {
      if (Object.keys(body).length) throw new ApiError(400, 'BAD_REQUEST', 'El body debe ser {}');
      const rows = await tx.$queryRaw<Array<{ sessionId: string }>>`SELECT "sessionId" FROM "user_sessions" WHERE "principalKind" = 'USER' AND "principalId" = ${principal.id} AND "tenantId" IS NOT DISTINCT FROM ${principal.tenantId} AND "sessionId" <> ${principal.sessionId} AND "revocadaEn" IS NULL AND "venceEn" > NOW() FOR UPDATE`;
      if (rows.length) {
        await tx.sessionRevocation.createMany({ data: rows.map(({ sessionId }) => ({ sessionId, principalKind: PrincipalKind.USER, principalId: principal.id, tenantId: principal.tenantId, authEpoch: principal.authEpoch, reason: RevocationReason.LOGOUT })) });
        await tx.$executeRaw`UPDATE "user_sessions" SET "revocadaEn" = NOW() WHERE "sessionId" <> ${principal.sessionId} AND "principalKind" = 'USER' AND "principalId" = ${principal.id} AND "tenantId" IS NOT DISTINCT FROM ${principal.tenantId} AND "revocadaEn" IS NULL AND "venceEn" > NOW()`;
        if (principal.tenantId) await tx.auditLog.create({ data: { tenantId: principal.tenantId, accion: 'SESION_CERRADA', entidad: 'Sesion', usuarioId: principal.id, usuarioNombre: principal.email, usuarioTipo: principal.role, descripcion: 'Otras sesiones cerradas desde el perfil', metadata: { cantidad: rows.length } } });
      }
      return successOutcome({ cerradas: rows.length }, context.meta);
    } });
  } catch (error) { return jsonError(toApiError(error)); }
}
