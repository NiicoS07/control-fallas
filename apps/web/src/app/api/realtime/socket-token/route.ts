import { NextRequest } from 'next/server';
import { jsonError, jsonSuccess, toApiError } from '@/lib/api/rest';
import { authenticateRequest, issueAccessSession } from '@/lib/auth/session';

/**
 * Mints a short-lived bearer token, bound to the caller's existing
 * NextAuth session id/authEpoch, for the browser's Socket.IO handshake.
 * Unlike /api/auth/renew this does NOT rotate the sessionId or write a
 * SessionRevocation row: it is meant to be called repeatedly (initial
 * connect, every reconnect, config-driven re-materialization) without any
 * side effect on the session lifecycle.
 */
export async function POST(request: NextRequest) {
  try {
    const principal = await authenticateRequest(request);
    const session = await issueAccessSession(
      principal.kind === 'USER'
        ? {
            kind: 'USER',
            id: principal.id,
            tenantId: principal.tenantId,
            tenantAccessEpoch: principal.tenantAccessEpoch,
            role: principal.role,
            authEpoch: principal.authEpoch,
            email: principal.email,
          }
        : {
            kind: 'DESKTOP_CREDENTIAL',
            id: principal.id,
            tenantId: principal.tenantId,
            tenantAccessEpoch: principal.tenantAccessEpoch,
            role: 'DESKTOP_CREDENTIAL',
            authEpoch: principal.authEpoch,
            username: principal.username,
          },
      principal.sessionId as `${string}-${string}-${string}-${string}-${string}`,
    );
    return jsonSuccess({ accessToken: session.accessToken, expiresAt: session.expiresAt });
  } catch (error) {
    return jsonError(toApiError(error));
  }
}
