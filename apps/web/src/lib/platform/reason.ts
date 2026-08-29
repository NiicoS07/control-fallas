import { ApiError } from '@/lib/api/rest';

const MAX_REASON_LENGTH = 500;

/** Sensitive platform actions require a non-empty, reasonably bounded reason before entering the transaction. */
export function requireReason(body: Record<string, unknown>): string {
  const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
  if (!reason || reason.length > MAX_REASON_LENGTH) {
    throw new ApiError(400, 'BAD_REQUEST', 'reason es requerido');
  }
  return reason;
}
