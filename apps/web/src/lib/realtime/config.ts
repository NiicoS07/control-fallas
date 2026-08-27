/**
 * Durable realtime config fetched from the websocket worker's
 * `GET /realtime/config` endpoint (see apps/realtime-worker/src/index.js).
 *
 * Governs the socket <-> rest_only mode switch: cached for at most 5
 * minutes, ignores stale (lower) configVersions, and computes a
 * client/server clock offset from `serverTime` so `effectiveAt` can be
 * scheduled precisely even with clock skew.
 */

export interface RealtimeConfig {
  schemaVersion: number;
  configVersion: number;
  mode: 'socket' | 'rest_only';
  effectiveAt: string;
  serverTime: string;
  maxAgeSeconds: number;
  pollSeconds: number;
}

const CACHE_MAX_AGE_MS = 5 * 60_000;

let cached: { config: RealtimeConfig; fetchedAt: number; clockOffsetMs: number } | null = null;

function wsBaseUrl(): string | undefined {
  return process.env.NEXT_PUBLIC_WS_URL;
}

export function getCachedConfig(): RealtimeConfig | null {
  if (!cached) return null;
  if (Date.now() - cached.fetchedAt > CACHE_MAX_AGE_MS) return null;
  return cached.config;
}

export function getClockOffsetMs(): number {
  return cached?.clockOffsetMs ?? 0;
}

/**
 * Fetches the durable config. Returns null when the request fails or the
 * response is invalid/unauthenticated and there is no usable cache — the
 * caller must fall back to rest_only in that case.
 */
export async function fetchRealtimeConfig(): Promise<RealtimeConfig | null> {
  const base = wsBaseUrl();
  if (!base) return null;
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(`${base.replace(/\/$/, '')}/realtime/config`, {
      method: 'GET',
      signal: controller.signal,
      cache: 'no-store',
    });
    clearTimeout(timeout);
    if (!res.ok) return getCachedConfig();
    const body = (await res.json()) as Partial<RealtimeConfig>;
    if (
      !body ||
      typeof body.configVersion !== 'number' ||
      (body.mode !== 'socket' && body.mode !== 'rest_only') ||
      typeof body.effectiveAt !== 'string' ||
      typeof body.serverTime !== 'string'
    ) {
      return getCachedConfig();
    }
    // Ignore configVersion regressions (stale/out-of-order responses).
    if (cached && body.configVersion < cached.config.configVersion) {
      return cached.config;
    }
    const receivedAt = Date.now();
    const serverTimeMs = new Date(body.serverTime).getTime();
    const clockOffsetMs = Number.isFinite(serverTimeMs) ? serverTimeMs - receivedAt : getClockOffsetMs();
    const config: RealtimeConfig = {
      schemaVersion: body.schemaVersion ?? 1,
      configVersion: body.configVersion,
      mode: body.mode,
      effectiveAt: body.effectiveAt,
      serverTime: body.serverTime,
      maxAgeSeconds: body.maxAgeSeconds ?? 300,
      pollSeconds: body.pollSeconds ?? 30,
    };
    cached = { config, fetchedAt: receivedAt, clockOffsetMs };
    return config;
  } catch {
    return getCachedConfig();
  }
}

/** Local time (offset-corrected) at which a config's mode should take effect. */
export function effectiveAtLocalMs(config: RealtimeConfig): number {
  const serverEffectiveMs = new Date(config.effectiveAt).getTime();
  return serverEffectiveMs - getClockOffsetMs();
}

export function resetConfigCache(): void {
  cached = null;
}
