/**
 * Lógica pura de la decisión que toma el escritorio al arrancar sobre la
 * sesión guardada (credencial de sala o docente). Separada de `main.ts`
 * para poder probarla sin Electron ni jsdom: toma datos planos (sesión
 * guardada, hora actual, resultado de un intento de renovación) y devuelve
 * qué hacer, sin tocar `safeStorage`, `electron-store` ni la red.
 *
 * Motivo (ticket "sesión persistente del escritorio"): los docentes no
 * conocen la credencial de la sala, así que un vencimiento nocturno no
 * puede traducirse en "pedir la contraseña" — solo un 401 definitivo del
 * servidor (credencial desactivada, sesión revocada, etc.) puede cerrar la
 * sesión; un error de red o un `safeStorage` que todavía no despierta tras
 * un reinicio deben conservarla.
 */

export type StoredSession = {
  accessToken: string;
  sessionId: string;
  authEpoch: number;
  expiresAt: string;
};

/** "No hay sesión" (nunca se inició sesión / se cerró) es distinto de
 * "no pude leerla ahora" (el llavero del sistema no respondió todavía). */
export type StoredSessionState =
  | { kind: 'NONE' }
  | { kind: 'UNREADABLE' }
  | { kind: 'PRESENT'; session: StoredSession };

export type RenewAttemptOutcome =
  | { kind: 'SUCCESS'; session: StoredSession; credential?: Record<string, unknown>; tenantSlug?: string }
  // Rechazo definitivo del servidor (401: credencial/usuario inactivo, sesión
  // revocada, authEpoch obsoleto, fuera de la ventana de gracia, etc.).
  | { kind: 'REJECTED'; reason?: string }
  // Red caída, el servidor no responde, 5xx, timeout: todo lo que no es un
  // 401 explícito se trata igual, conservando la sesión.
  | { kind: 'UNAVAILABLE' };

export type StartupAction =
  | { type: 'NO_SESSION' }
  | { type: 'UNREADABLE' }
  | { type: 'KEEP_SESSION' }
  | { type: 'APPLY_SESSION'; session: StoredSession }
  | { type: 'CLEAR_SESSION' };

/** Mismo umbral que ya usaba `refreshLifecycle` (renovar 5 min antes de que
 * expire), ahora con nombre y compartido entre el chequeo de arranque y el
 * timer de 60s en régimen normal. */
export const RENEW_BEFORE_EXPIRY_MS = 5 * 60_000;

/** `safeStorage.isEncryptionAvailable()` puede devolver `false` un momento
 * justo después de un reinicio (el llavero del sistema todavía no
 * despertó). Antes de concluir "no hay sesión", el arranque reintenta
 * durante esta ventana. */
export const SECURE_STORAGE_RETRY_DELAY_MS = 500;
export const SECURE_STORAGE_MAX_WAIT_MS = 5_000;

/** Reintentos acotados de la renovación al arrancar cuando no hay red: tras
 * agotarlos, el timer normal de 60s (`refreshLifecycle`) sigue intentando
 * indefinidamente, pero sin bloquear el arranque de la ventana. */
export const RENEW_RETRY_INITIAL_DELAY_MS = 2_000;
export const RENEW_RETRY_MAX_DELAY_MS = 30_000;
export const RENEW_RETRY_MAX_ATTEMPTS = 5;

export function needsRenew(session: StoredSession, nowMs: number): boolean {
  return new Date(session.expiresAt).getTime() - nowMs <= RENEW_BEFORE_EXPIRY_MS;
}

export function nextRenewRetryDelayMs(previousDelayMs: number): number {
  return Math.min(previousDelayMs * 2, RENEW_RETRY_MAX_DELAY_MS);
}

/**
 * Reintenta `isAvailable()` con espera entre intentos hasta que devuelva
 * `true` o se agote `maxWaitMs`. Inyectar `sleep` permite probar la espera
 * sin temporizadores reales.
 */
export async function waitForSecureStorage(options: {
  isAvailable: () => boolean;
  sleep: (ms: number) => Promise<void>;
  maxWaitMs?: number;
  retryDelayMs?: number;
}): Promise<boolean> {
  const maxWaitMs = options.maxWaitMs ?? SECURE_STORAGE_MAX_WAIT_MS;
  const retryDelayMs = options.retryDelayMs ?? SECURE_STORAGE_RETRY_DELAY_MS;
  if (options.isAvailable()) return true;
  let waited = 0;
  while (waited < maxWaitMs) {
    await options.sleep(retryDelayMs);
    waited += retryDelayMs;
    if (options.isAvailable()) return true;
  }
  return options.isAvailable();
}

/**
 * Decide qué hacer con la sesión al arrancar. Sin `renewOutcome` (todavía no
 * se intentó renovar, o no hacía falta), una sesión presente se conserva
 * tal cual. Con `renewOutcome`, un 401 es lo único que la borra.
 */
export function decideStartupAction(
  storedState: StoredSessionState,
  nowMs: number,
  renewOutcome?: RenewAttemptOutcome,
): StartupAction {
  if (storedState.kind === 'NONE') return { type: 'NO_SESSION' };
  if (storedState.kind === 'UNREADABLE') return { type: 'UNREADABLE' };

  if (!needsRenew(storedState.session, nowMs)) return { type: 'KEEP_SESSION' };
  if (!renewOutcome) return { type: 'KEEP_SESSION' };

  switch (renewOutcome.kind) {
    case 'SUCCESS':
      return { type: 'APPLY_SESSION', session: renewOutcome.session };
    case 'REJECTED':
      return { type: 'CLEAR_SESSION' };
    case 'UNAVAILABLE':
      return { type: 'KEEP_SESSION' };
    default:
      return { type: 'KEEP_SESSION' };
  }
}
