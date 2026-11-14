import { NextRequest } from 'next/server';
import { PrincipalKind, RevocationReason } from '@prisma/client';
import { withIdempotency } from '@/lib/api/idempotency';
import { ApiError, emptyOutcome, jsonError, toApiError } from '@/lib/api/rest';
import { authenticateRequest } from '@/lib/auth/session';
import { enforceAuthRateLimit } from '@/lib/auth/rate-limit';

export async function DELETE(request: NextRequest, { params }: { params: { sessionId: string } }) {
  try {
    const principal = await authenticateRequest(request);
    if (principal.kind !== 'USER') throw new ApiError(403, 'FORBIDDEN', 'Solo usuarios pueden administrar sesiones');
    await enforceAuthRateLimit(request, 'profile.closeSession', principal.id, 20);
    const body = {};
    return withIdempotency({ request, routeId: 'profile.closeSession', principalKind: PrincipalKind.USER, principalId: principal.id, body, execute: async (tx) => {
      if (params.sessionId === principal.sessionId) throw new ApiError(409, 'CONFLICT', 'No puedes cerrar la sesión actual desde aquí');
      const rows = await tx.$queryRaw<Array<{ sessionId: string }>>`SELECT "sessionId" FROM "user_sessions" s WHERE s."sessionId" = ${params.sessionId} AND s."principalKind" = 'USER' AND s."principalId" = ${principal.id} AND s."tenantId" IS NOT DISTINCT FROM ${principal.tenantId} AND s."revocadaEn" IS NULL AND s."venceEn" > NOW()`;
      const row = rows[0];
      if (!row) throw new ApiError(404, 'NOT_FOUND', 'Sesión no encontrada');
      await tx.sessionRevocation.create({ data: { sessionId: row.sessionId, principalKind: PrincipalKind.USER, principalId: principal.id, tenantId: principal.tenantId, authEpoch: principal.authEpoch, reason: RevocationReason.LOGOUT } });
      await tx.$executeRaw`UPDATE "user_sessions" SET "revocadaEn" = NOW() WHERE "sessionId" = ${row.sessionId}`;
      if (principal.tenantId) await tx.auditLog.create({ data: { tenantId: principal.tenantId, accion: 'SESION_CERRADA', entidad: 'Sesion', entidadId: row.sessionId, usuarioId: principal.id, usuarioNombre: principal.email, usuarioTipo: principal.role, descripcion: 'Sesión cerrada desde el perfil', metadata: { sessionId: row.sessionId } } });
      return emptyOutcome();
    } });
  } catch (error) { return jsonError(toApiError(error)); }
}
