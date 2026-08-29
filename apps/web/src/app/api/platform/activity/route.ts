import { NextRequest } from 'next/server';
import { jsonError, jsonSuccess, toApiError } from '@/lib/api/rest';
import { authenticateRequest } from '@/lib/auth/session';
import { requireSuperadmin } from '@/lib/auth/superadmin';
import { parseActivityFilters, queryPlatformActivity } from '@/lib/platform/activity';

/**
 * `GET /api/platform/activity` — cursor-paginated listing consumed by both
 * the global `/platform/activity` view and the per-institution "Actividad"
 * tab (which simply fixes `tenantId`). Read-only: rejected attempts and
 * operational (tenant-scoped) audit never surface here, per Core Flows §8.
 */
export async function GET(request: NextRequest) {
  try {
    const principal = await authenticateRequest(request);
    requireSuperadmin(principal);

    const { searchParams } = new URL(request.url);
    const filters = parseActivityFilters(searchParams);
    const cursor = searchParams.get('cursor') || undefined;
    const limit = searchParams.get('limit') ? Number(searchParams.get('limit')) : undefined;

    const { items, nextCursor } = await queryPlatformActivity({ ...filters, cursor, limit });

    return jsonSuccess({ items, nextCursor });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}
