import { Prisma } from '@prisma/client';

export function deviceLabel(userAgent: string | null | undefined): string {
  const ua = userAgent ?? '';
  if (/iphone|ipad|ipod/i.test(ua)) return 'App móvil iOS';
  if (/android/i.test(ua)) return 'App móvil Android';
  const browser = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Navegador';
  const os = /Windows/i.test(ua) ? 'Windows' : /Mac OS/i.test(ua) ? 'macOS' : /Linux/i.test(ua) ? 'Linux' : '';
  return os ? `${browser} en ${os}` : browser;
}

export async function registerUserSession(tx: Prisma.TransactionClient | typeof import('@/lib/prisma').prisma, input: {
  sessionId: string; principalId: string; tenantId: string | null; expiresAt: Date; userAgent?: string | null;
  replacedSessionId?: string;
}) {
  const now = new Date();
  if (input.replacedSessionId) {
    await tx.$executeRaw`UPDATE "user_sessions" SET "reemplazadaPor" = ${input.sessionId}, "revocadaEn" = ${now}, "ultimaActividadEn" = ${now} WHERE "sessionId" = ${input.replacedSessionId} AND "principalKind" = 'USER' AND "principalId" = ${input.principalId}`;
  }
  await tx.$executeRaw`INSERT INTO "user_sessions" ("sessionId", "tenantId", "principalKind", "principalId", "venceEn", "etiquetaDispositivo", "creadoEn", "ultimaActividadEn") VALUES (${input.sessionId}, ${input.tenantId}, 'USER', ${input.principalId}, ${input.expiresAt}, ${deviceLabel(input.userAgent)}, ${now}, ${now}) ON CONFLICT ("sessionId") DO UPDATE SET "ultimaActividadEn" = EXCLUDED."ultimaActividadEn"`;
}
