import { NextRequest } from 'next/server';
import { ApiError, jsonError, jsonSuccess, toApiError } from '@/lib/api/rest';
import { authenticateRequest } from '@/lib/auth/session';
import { prisma } from '@/lib/prisma';

export async function GET(request: NextRequest) {
  try {
    const principal = await authenticateRequest(request);
    if (principal.kind !== 'USER') throw new ApiError(403, 'FORBIDDEN', 'Solo usuarios pueden administrar sesiones');
    await prisma.$executeRaw`UPDATE "user_sessions" SET "ultimaActividadEn" = NOW() WHERE "sessionId" = ${principal.sessionId} AND "principalKind" = 'USER' AND "principalId" = ${principal.id} AND "revocadaEn" IS NULL`;
    const rows = await prisma.$queryRaw<Array<{ sessionId: string; etiquetaDispositivo: string; creadoEn: Date; ultimaActividadEn: Date; venceEn: Date }>>`
      SELECT "sessionId", "etiquetaDispositivo", "creadoEn", "ultimaActividadEn", "venceEn"
      FROM "user_sessions" WHERE "principalKind" = 'USER' AND "principalId" = ${principal.id}
      AND "tenantId" IS NOT DISTINCT FROM ${principal.tenantId} AND "revocadaEn" IS NULL AND "venceEn" > NOW()
      ORDER BY "ultimaActividadEn" DESC`;
    return jsonSuccess(rows.map((row) => ({ ...row, actual: row.sessionId === principal.sessionId })));
  } catch (error) { return jsonError(toApiError(error)); }
}
