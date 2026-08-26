import { NextRequest } from 'next/server';
import { jsonError, jsonSuccess, toApiError } from '@/lib/api/rest';
import { authenticateRequest } from '@/lib/auth/session';

export async function GET(request: NextRequest) {
  try {
    const principal = await authenticateRequest(request);
    return jsonSuccess({
      principal: {
        kind: principal.kind,
        id: principal.id,
        tenantId: principal.tenantId,
        role: principal.role,
      },
      authEpoch: principal.authEpoch,
      sessionId: principal.sessionId,
      expiresAt: principal.expiresAt.toISOString(),
    });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}
