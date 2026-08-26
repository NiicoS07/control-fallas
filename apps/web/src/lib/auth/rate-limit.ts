import { NextRequest } from 'next/server';
import { ApiError } from '@/lib/api/rest';
import { anonymousPrincipalId } from './crypto';
import { prisma } from '@/lib/prisma';

const WINDOW_MS = 15 * 60 * 1000;
const DEFAULT_LIMIT = 10;

function requestIp(request: NextRequest): string {
  return (
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    request.headers.get('x-real-ip')?.trim() ||
    'unknown'
  );
}

export async function enforceAuthRateLimit(
  request: NextRequest,
  routeId: string,
  subject: string,
  limit = DEFAULT_LIMIT,
): Promise<void> {
  const now = Date.now();
  const windowStart = new Date(Math.floor(now / WINDOW_MS) * WINDOW_MS);
  const expiresAt = new Date(windowStart.getTime() + WINDOW_MS + 24 * 60 * 60 * 1000);
  const subjectHash = anonymousPrincipalId(`${requestIp(request)}:${subject}`);
  const record = await prisma.authRateLimit.upsert({
    where: { routeId_subjectHash_windowStart: { routeId, subjectHash, windowStart } },
    update: { count: { increment: 1 } },
    create: { routeId, subjectHash, windowStart, expiresAt },
  });
  if (record.count > limit) {
    const retryAfter = Math.max(1, Math.ceil((windowStart.getTime() + WINDOW_MS - now) / 1000));
    throw new ApiError(
      429,
      'RATE_LIMITED',
      'Demasiadas solicitudes',
      undefined,
      { 'retry-after': String(retryAfter) },
    );
  }
}
