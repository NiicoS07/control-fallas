import { NextRequest } from 'next/server';
import { ApiError, jsonError, toApiError } from '@/lib/api/rest';
import { authenticateRequest } from '@/lib/auth/session';

export async function PATCH(req: NextRequest) {
  try {
    await authenticateRequest(req);
    throw new ApiError(410, 'ENDPOINT_RETIRED', 'Usa los comandos de transicion especificos');
  } catch (error) {
    return jsonError(toApiError(error));
  }
}
