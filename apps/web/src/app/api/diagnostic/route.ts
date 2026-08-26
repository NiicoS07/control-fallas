import { ApiError, jsonError } from '@/lib/api/rest';

export const dynamic = 'force-dynamic';
export async function GET() {
  return jsonError(new ApiError(410, 'ENDPOINT_RETIRED', 'Usa /api/health'));
}
