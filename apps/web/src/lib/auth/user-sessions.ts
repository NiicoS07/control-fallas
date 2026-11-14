import { Prisma } from '@prisma/client';
import { ApiError } from '@/lib/api/rest';
import { prisma } from '@/lib/prisma';

export type UserSessionSummary = {
  sessionId: string;
  etiquetaDispositivo: string;
  creadoEn: Date;
  ultimaActividadEn: Date;
  venceEn: Date;
  actual: boolean;
};

export function deviceLabel(userAgent: string | null | undefined): string {
  const ua = userAgent ?? '';
  if (/iphone|ipad|ipod/i.test(ua)) return 'App móvil iOS';
  if (/android/i.test(ua)) return 'App móvil Android';

  let browser = 'Navegador';
  if (/Edg\//.test(ua)) browser = 'Edge';
  else if (/Firefox\//.test(ua)) browser = 'Firefox';
  else if (/Chrome\//.test(ua)) browser = 'Chrome';
  else if (/Safari\//.test(ua)) browser = 'Safari';

  let operatingSystem = '';
  if (/Windows/i.test(ua)) operatingSystem = 'Windows';
  else if (/Mac OS/i.test(ua)) operatingSystem = 'macOS';
  else if (/Linux/i.test(ua)) operatingSystem = 'Linux';

  return operatingSystem ? `${browser} en ${operatingSystem}` : browser;
}

export async function registerUserSession(input: {
  sessionId: string;
  principalId: string;
  tenantId: string | null;
  expiresAt: Date;
  userAgent?: string | null;
  replacedSessionId?: string;
}): Promise<void> {
  const now = new Date();
  if (input.replacedSessionId) {
    await prisma.$executeRaw`
      UPDATE "user_sessions"
      SET "reemplazadaPor" = ${input.sessionId},
          "revocadaEn" = ${now},
          "ultimaActividadEn" = ${now}
      WHERE "sessionId" = ${input.replacedSessionId}
        AND "principalKind" = 'USER'
        AND "principalId" = ${input.principalId}
    `;
  }

  await prisma.$executeRaw`
    INSERT INTO "user_sessions" (
      "sessionId", "tenantId", "principalKind", "principalId",
      "venceEn", "etiquetaDispositivo", "creadoEn", "ultimaActividadEn"
    ) VALUES (
      ${input.sessionId}, ${input.tenantId}, 'USER', ${input.principalId},
      ${input.expiresAt}, ${deviceLabel(input.userAgent)}, ${now}, ${now}
    )
    ON CONFLICT ("sessionId") DO UPDATE
      SET "ultimaActividadEn" = EXCLUDED."ultimaActividadEn"
  `;
}

export async function registerUserSessionBestEffort(input: Parameters<typeof registerUserSession>[0]): Promise<void> {
  try {
    await registerUserSession(input);
  } catch {
    console.warn('[auth/user-sessions] Registro omitido; la autenticación continúa', {
      operation: input.replacedSessionId ? 'renew' : 'login',
    });
  }
}

export async function registerSessionResponseBestEffort(input: {
  response: Response;
  principalId: string;
  tenantId: string | null;
  userAgent?: string | null;
  replacedSessionId?: string;
}): Promise<void> {
  if (!input.response.ok) return;
  try {
    const payload: unknown = await input.response.clone().json();
    if (!payload || typeof payload !== 'object') return;
    const data = (payload as { data?: unknown }).data;
    if (!data || typeof data !== 'object') return;
    const session = (data as { session?: unknown }).session;
    if (!session || typeof session !== 'object') return;
    const values = session as { sessionId?: unknown; expiresAt?: unknown };
    if (typeof values.sessionId !== 'string' || typeof values.expiresAt !== 'string') return;
    await registerUserSessionBestEffort({
      sessionId: values.sessionId,
      principalId: input.principalId,
      tenantId: input.tenantId,
      expiresAt: new Date(values.expiresAt),
      userAgent: input.userAgent,
      replacedSessionId: input.replacedSessionId,
    });
  } catch {
    console.warn('[auth/user-sessions] No fue posible registrar la sesión emitida', {
      operation: input.replacedSessionId ? 'renew' : 'login',
    });
  }
}

export async function markUserSessionRevokedBestEffort(input: {
  sessionId: string;
  principalId: string;
}): Promise<void> {
  try {
    await prisma.$executeRaw`
      UPDATE "user_sessions"
      SET "revocadaEn" = NOW()
      WHERE "sessionId" = ${input.sessionId}
        AND "principalKind" = 'USER'
        AND "principalId" = ${input.principalId}
    `;
  } catch {
    console.warn('[auth/user-sessions] No fue posible actualizar el registro al cerrar sesión');
  }
}

export async function listUserSessions(input: {
  principalId: string;
  tenantId: string | null;
  currentSessionId: string;
}): Promise<UserSessionSummary[]> {
  const rows = await prisma.$queryRaw<Array<Omit<UserSessionSummary, 'actual'>>>
  `SELECT s."sessionId", s."etiquetaDispositivo", s."creadoEn", s."ultimaActividadEn", s."venceEn"
   FROM "user_sessions" AS s
   WHERE s."principalKind" = 'USER'
     AND s."principalId" = ${input.principalId}
     AND s."tenantId" IS NOT DISTINCT FROM ${input.tenantId}
     AND s."revocadaEn" IS NULL
     AND s."venceEn" > NOW()
     AND NOT EXISTS (
       SELECT 1 FROM "session_revocations" AS r WHERE r."sessionId" = s."sessionId"
     )
   ORDER BY s."ultimaActividadEn" DESC`;

  return rows.map((row) => ({
    ...row,
    actual: row.sessionId === input.currentSessionId,
  }));
}

export async function assertUserSessionsTableAvailable(): Promise<void> {
  await prisma.$queryRaw`SELECT 1 FROM "user_sessions" LIMIT 0`;
}

export async function revokeUserSession(
  tx: Prisma.TransactionClient,
  input: {
    sessionId: string;
    principalId: string;
    tenantId: string | null;
  },
): Promise<boolean> {
  const count = await tx.$executeRaw`
    UPDATE "user_sessions"
    SET "revocadaEn" = NOW()
    WHERE "sessionId" = ${input.sessionId}
      AND "principalKind" = 'USER'
      AND "principalId" = ${input.principalId}
      AND "tenantId" IS NOT DISTINCT FROM ${input.tenantId}
      AND "revocadaEn" IS NULL
      AND "venceEn" > NOW()
  `;
  return count === 1;
}

export async function revokeOtherUserSessions(
  tx: Prisma.TransactionClient,
  input: {
    principalId: string;
    tenantId: string | null;
    currentSessionId: string;
  },
): Promise<string[]> {
  const sessions = await tx.$queryRaw<Array<{ sessionId: string }>>`
    SELECT "sessionId"
    FROM "user_sessions"
    WHERE "principalKind" = 'USER'
      AND "principalId" = ${input.principalId}
      AND "tenantId" IS NOT DISTINCT FROM ${input.tenantId}
      AND "sessionId" <> ${input.currentSessionId}
      AND "revocadaEn" IS NULL
      AND "venceEn" > NOW()
    FOR UPDATE
  `;

  if (sessions.length) {
    await tx.$executeRaw`
      UPDATE "user_sessions"
      SET "revocadaEn" = NOW()
      WHERE "sessionId" <> ${input.currentSessionId}
        AND "principalKind" = 'USER'
        AND "principalId" = ${input.principalId}
        AND "tenantId" IS NOT DISTINCT FROM ${input.tenantId}
        AND "revocadaEn" IS NULL
        AND "venceEn" > NOW()
    `;
  }

  return sessions.map(({ sessionId }) => sessionId);
}

export function isUserSessionsTableMissing(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const candidate = error as {
    code?: unknown;
    meta?: { code?: unknown; message?: unknown; table?: unknown };
  };
  const tableName = typeof candidate.meta?.table === 'string' ? candidate.meta.table : '';
  const message = typeof candidate.meta?.message === 'string' ? candidate.meta.message : '';
  const mentionsSessionTable = tableName.includes('user_sessions') || message.includes('user_sessions');
  return (candidate.code === 'P2021' && mentionsSessionTable)
    || (candidate.code === 'P2010' && candidate.meta?.code === '42P01');
}

export function userSessionsUnavailable(): ApiError {
  return new ApiError(503, 'SERVICE_UNAVAILABLE', 'Función no disponible hasta aplicar la migración');
}
