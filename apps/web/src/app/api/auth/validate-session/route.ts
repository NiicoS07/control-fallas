import { NextRequest } from 'next/server';
import { jsonError, jsonSuccess, toApiError } from '@/lib/api/rest';
import { authenticateRequest } from '@/lib/auth/session';

/** @deprecated Use GET /api/auth/session-state. */
export async function GET(request: NextRequest) {
  try {
    const principal = await authenticateRequest(request);
    return jsonSuccess({ valid: true, authEpoch: principal.authEpoch });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}
