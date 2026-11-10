import type { RenewAttemptOutcome } from './sessionStartup';

/** A socket is only a hint: validate the current token, then use renew's
 * grace period before treating a 401/403 as a definitive revocation. */
export function createRealtimeSessionConfirmation(options: {
  currentToken: () => string | undefined;
  waitForRenewal: () => Promise<unknown>;
  validate: (token: string) => Promise<number>;
  renew: (token: string) => Promise<RenewAttemptOutcome>;
}) {
  let pending: Promise<'IGNORED' | 'VALID' | 'REJECTED' | 'UNAVAILABLE'> | null = null;
  return (reason?: string) => {
    if (reason === 'RENEW') return Promise.resolve('IGNORED' as const);
    if (pending) return pending;
    const run = async (): Promise<'VALID' | 'REJECTED' | 'UNAVAILABLE'> => {
      try {
        await options.waitForRenewal();
        // A response about S1 must not invalidate S2 or a different login.
        for (let attempt = 0; attempt < 2; attempt++) {
          const token = options.currentToken();
          if (!token) return 'UNAVAILABLE';
          const status = await options.validate(token);
          if (options.currentToken() !== token) continue;
          if (status === 200) return 'VALID';
          if (status !== 401 && status !== 403) return 'UNAVAILABLE';
          const result = await options.renew(token);
          return result.kind === 'REJECTED' ? 'REJECTED' : result.kind === 'SUCCESS' ? 'VALID' : 'UNAVAILABLE';
        }
      } catch { /* Network, timeout, proxy failure: keep the saved session. */ }
      return 'UNAVAILABLE';
    };
    pending = run().finally(() => { pending = null; });
    return pending;
  };
}

export function isRealtimeAuthRejection(error: { message?: string; data?: { code?: string } }): boolean {
  return /AUTH_REQUIRED|AUTH_EXPIRED|AUTH_REVOKED|PRINCIPAL_INACTIVE|CONTRACT_UNSUPPORTED|TENANT_SUSPENDED|TENANT_ACCESS_STALE/.test(error.data?.code || error.message || '');
}
