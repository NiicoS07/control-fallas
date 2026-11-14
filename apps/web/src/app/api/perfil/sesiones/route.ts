import { NextRequest } from 'next/server';
import { ApiError, jsonError, jsonSuccess, toApiError } from '@/lib/api/rest';
import { authenticateRequest } from '@/lib/auth/session';
import { prisma } from '@/lib/prisma';
import {
  isUserSessionsTableMissing,
  listUserSessions,
  userSessionsUnavailable,
} from '@/lib/auth/user-sessions';

export async function GET(request: NextRequest) {
  try {
    const principal = await authenticateRequest(request);
    if (principal.kind !== 'USER') {
      throw new ApiError(403, 'FORBIDDEN', 'Solo usuarios pueden administrar sesiones');
    }
    const rows = await listUserSessions({
      principalId: principal.id,
      tenantId: principal.tenantId,
      currentSessionId: principal.sessionId,
    });
    return jsonSuccess(rows);
  } catch (error) {
    const apiError = isUserSessionsTableMissing(error)
      ? userSessionsUnavailable()
      : toApiError(error);
    return jsonError(apiError);
  }
}
