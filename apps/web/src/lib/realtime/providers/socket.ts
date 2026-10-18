'use client';

/**
 * Socket.IO realtime provider for the web app.
 *
 * Talks to apps/realtime-worker/src/index.js: authenticated handshake (bearer
 * token minted from the existing NextAuth session), `scope.subscribe` /
 * `scope.unsubscribe` acks that hand back a server-computed
 * `canonicalScope` (never built client-side), and `domain.event` frames
 * (raw bytes, exact EventFrame JSON) delivered to joined rooms.
 *
 * Implements the durable client journal (RECEIVED -> PENDING ->
 * INVALIDATIONS_APPLIED -> APPLIED), gap detection against a per-aggregate
 * watermark, and the socket/rest_only lifecycle (durable config polling,
 * resync-before-live, buffer-overflow -> dirtyAll -> rest_only fallback).
 *
 * Singleton per tab: see `createSocketProvider`'s memoized instance in
 * `../index.ts`.
 */

import { io, type Socket } from 'socket.io-client';
import type { RealtimeClient } from '../types';
import {
  journalReceive,
  journalSetState,
  journalPending,
  checkWatermark,
  advanceWatermark,
  clearJournal,
  type EventFrame,
} from '../journal';
import { fetchRealtimeConfig, effectiveAtLocalMs, getCachedConfig, type RealtimeConfig } from '../config';
import { createScopeRefCounter } from '../scope-refcount';

type Callback = (data: any) => void;
type Mode = 'socket' | 'rest_only';
type LiveState = 'connecting' | 'resyncing' | 'live' | 'rest_only' | 'disconnected';

const RESYNC_BUFFER_LIMIT = 1000;
const RESYNC_TIMEOUT_MS = 30_000;
const REST_POLL_MS = 30_000;
const CONFIG_POLL_MS = 60_000;
const CONFIG_STALE_TIMEOUT_MS = 8_000;

function jitter(baseMs: number): number {
  return baseMs + Math.random() * baseMs * 0.5;
}

interface ScopeRef {
  scopeType: string;
  resourceId?: string;
}

/** Best-effort mapping from a `tenant:{id}:...` queryKey to the worker's subscribe-family scope. */
function inferScope(queryKey: string): ScopeRef | null {
  const parts = queryKey.split(':');
  // tenant:{tenantId}:{...}
  if (parts[0] !== 'tenant' || parts.length < 3) return null;
  const domain = parts[2];
  if (domain === 'tickets') {
    if (parts[3] === 'detail' && parts[4]) return { scopeType: 'ticket', resourceId: parts[4] };
    return { scopeType: 'tickets' };
  }
  if (domain === 'equipment') {
    if (parts[3] === 'detail' && parts[4]) return { scopeType: 'equipment', resourceId: parts[4] };
    return { scopeType: 'map' };
  }
  if (domain === 'map') return { scopeType: 'map' };
  if (domain === 'lab' && parts[3]) return { scopeType: 'lab', resourceId: parts[3] };
  if (domain === 'classroom' && parts[3]) return { scopeType: 'classroom', resourceId: parts[3] };
  if (domain === 'floor' && parts[3]) return { scopeType: 'floor', resourceId: parts[3] };
  // admin:* rides the automatic role:admin room joined at handshake time.
  return null;
}

function scopeKey(scope: ScopeRef): string {
  return scope.resourceId ? `${scope.scopeType}:${scope.resourceId}` : scope.scopeType;
}

export function createSocketProvider(): RealtimeClient {
  const subscribers = new Map<string, Set<Callback>>();
  const joinedScopes = new Map<string, string>(); // scopeKey -> canonicalScope
  // Varios canales distintos (queryKeys) pueden resolver al mismo scope del
  // worker (ver `inferScope`): este contador asegura que dos componentes
  // suscritos al mismo scope no se pisen al desmontarse en momentos distintos.
  const scopeRefs = createScopeRefCounter();
  let socket: Socket | null = null;
  let sessionEpoch = 0;
  let liveState: LiveState = 'disconnected';
  let resyncBuffer: EventFrame[] = [];
  let resyncDeadline = 0;
  let overflowCount = 0;
  let restPollTimer: ReturnType<typeof setTimeout> | null = null;
  let restPollDelayMs = REST_POLL_MS;
  let configTimer: ReturnType<typeof setInterval> | null = null;
  let scheduledModeSwitchTimer: ReturnType<typeof setTimeout> | null = null;
  let currentMode: Mode = 'rest_only';
  let disposed = false;

  function notify(channel: string, data: any) {
    subscribers.get(channel)?.forEach((cb) => {
      try {
        cb(data);
      } catch (e) {
        console.error(`[realtime/socket] listener error for ${channel}`, e);
      }
    });
  }

  function notifyAll() {
    subscribers.forEach((cbs, channel) => cbs.forEach((cb) => {
      try {
        cb({ dirtyAll: true, channel });
      } catch (e) {
        console.error('[realtime/socket] dirtyAll listener error', e);
      }
    }));
  }

  async function getSocketToken(): Promise<string | null> {
    try {
      const res = await fetch('/api/realtime/socket-token', { method: 'POST' });
      if (!res.ok) return null;
      const body = await res.json();
      return body?.data?.accessToken ?? body?.accessToken ?? null;
    } catch {
      return null;
    }
  }

  /** Applies the journal algorithm for a single frame. Idempotent per eventId. */
  function applyFrame(frame: EventFrame) {
    const { entry, duplicate } = journalReceive(frame);
    if (duplicate) return;
    journalSetState(entry.eventId, 'PENDING');

    // Invalidate ALL queryKeys idempotently, even on a stale/old version.
    for (const key of frame.queryKeys) notify(key, { eventId: frame.eventId, type: frame.type, queryKey: key, frame });
    journalSetState(entry.eventId, 'INVALIDATIONS_APPLIED');

    const watermarkResult = checkWatermark(frame);
    if (watermarkResult === 'gap') {
      // Full resync is handled by the caller (startResync); here we just
      // avoid regressing the watermark and let INVALIDATIONS_APPLIED stand
      // until the resync settles the aggregate's true state.
      void startResync('gap');
    } else if (watermarkResult === 'advance') {
      advanceWatermark(frame);
    }
    journalSetState(entry.eventId, 'APPLIED');
  }

  function replayJournalOnResume() {
    for (const entry of journalPending()) {
      applyFrame(entry.frame);
    }
  }

  function bufferOrApply(frame: EventFrame) {
    if (liveState === 'resyncing') {
      resyncBuffer.push(frame);
      if (resyncBuffer.length > RESYNC_BUFFER_LIMIT) {
        void handleResyncOverflow();
      }
      return;
    }
    applyFrame(frame);
  }

  function onDomainEvent(payload: ArrayBuffer | Buffer | string) {
    try {
      const text =
        typeof payload === 'string'
          ? payload
          : new TextDecoder().decode(payload instanceof ArrayBuffer ? new Uint8Array(payload) : payload);
      const frame = JSON.parse(text) as EventFrame;
      if (!frame || frame.schemaVersion !== 1 || !frame.eventId || !Array.isArray(frame.queryKeys)) return;
      bufferOrApply(frame);
    } catch (e) {
      console.error('[realtime/socket] malformed domain.event frame', e);
    }
  }

  async function joinScopesForActiveChannels(): Promise<void> {
    const wanted = new Map<string, ScopeRef>();
    for (const channel of subscribers.keys()) {
      const scope = inferScope(channel);
      if (scope) wanted.set(scopeKey(scope), scope);
    }
    const s = socket;
    if (!s) return;
    await Promise.all(
      [...wanted.entries()].map(([key, scope]) =>
        new Promise<void>((resolve) => {
          if (joinedScopes.has(key)) return resolve();
          const requestId = `${key}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
          s.timeout(5000).emit(
            'scope.subscribe',
            { schemaVersion: 1, requestId, scopeType: scope.scopeType, resourceId: scope.resourceId },
            (err: unknown, ack: any) => {
              if (!err && ack?.accepted && ack.canonicalScope) {
                joinedScopes.set(key, ack.canonicalScope);
              }
              resolve();
            },
          );
        }),
      ),
    );
  }

  /**
   * Libera una referencia al scope de `channel`. Cuando el conteo llega a 0
   * (nadie más lo necesita) emite `scope.unsubscribe` con el `canonicalScope`
   * que devolvió el `scope.subscribe` original -- nunca uno reconstruido
   * localmente -- y limpia `joinedScopes`. El contrato define `Unsubscribe`
   * como idempotente (`NOT_SUBSCRIBED` se trata como éxito local), así que no
   * hace falta esperar el ack para avanzar: es fire-and-forget, igual que el
   * resto de los frames best-effort de este provider.
   */
  function releaseScope(scope: ScopeRef): void {
    const key = scopeKey(scope);
    const lastRef = scopeRefs.release(key);
    if (!lastRef) return;
    const canonicalScope = joinedScopes.get(key);
    joinedScopes.delete(key);
    if (canonicalScope && socket && liveState === 'live') {
      const requestId = `unsub-${key}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      socket.timeout(5000).emit('scope.unsubscribe', { schemaVersion: 1, requestId, canonicalScope }, () => {});
    }
  }

  /** Concurrency-4 REST refetch of every currently active channel (best-effort: notifies subscribers to refetch). */
  async function refetchActiveChannels(): Promise<void> {
    const channels = [...subscribers.keys()];
    const concurrency = 4;
    let idx = 0;
    async function worker() {
      while (idx < channels.length) {
        const channel = channels[idx++];
        notify(channel, { resync: true, queryKey: channel });
      }
    }
    await Promise.all(Array.from({ length: Math.min(concurrency, channels.length) }, worker));
  }

  async function handleResyncOverflow(): Promise<void> {
    overflowCount++;
    if (overflowCount >= 2) {
      await enterRestOnly('resync-overflow');
      return;
    }
    resyncBuffer = [];
    notifyAll();
    await refetchActiveChannels();
  }

  async function startResync(_reason: string): Promise<void> {
    if (disposed) return;
    liveState = 'resyncing';
    resyncBuffer = [];
    resyncDeadline = Date.now() + RESYNC_TIMEOUT_MS;
    joinedScopes.clear();

    await joinScopesForActiveChannels();
    await refetchActiveChannels();

    let iterations = 0;
    while (resyncBuffer.length > 0 || iterations === 0) {
      if (Date.now() > resyncDeadline) {
        await handleResyncOverflow();
        return;
      }
      const buffered = resyncBuffer;
      resyncBuffer = [];
      for (const frame of buffered) applyFrame(frame);
      iterations++;
      if (iterations > 50) {
        await handleResyncOverflow();
        return;
      }
    }
    overflowCount = 0;
    liveState = 'live';
  }

  function stopRestPolling() {
    if (restPollTimer) {
      clearTimeout(restPollTimer);
      restPollTimer = null;
    }
  }

  function scheduleRestPoll(delayMs: number) {
    stopRestPolling();
    restPollTimer = setTimeout(async () => {
      try {
        await refetchActiveChannels();
        restPollDelayMs = REST_POLL_MS;
      } catch {
        restPollDelayMs = Math.min(jitter(restPollDelayMs * 2), 120_000);
      } finally {
        if (currentMode === 'rest_only') scheduleRestPoll(restPollDelayMs);
      }
    }, delayMs);
  }

  async function enterRestOnly(_reason: string): Promise<void> {
    currentMode = 'rest_only';
    liveState = 'rest_only';
    if (socket) {
      socket.removeAllListeners();
      socket.disconnect();
      socket = null;
    }
    joinedScopes.clear();
    restPollDelayMs = REST_POLL_MS;
    scheduleRestPoll(0);
  }

  async function enterSocketMode(): Promise<void> {
    if (currentMode === 'socket' && socket) return;
    currentMode = 'socket';
    stopRestPolling();
    // No retroactive replay across a mode switch: always resync from REST first.
    await connectSocket();
  }

  async function connectSocket(): Promise<void> {
    const base = process.env.NEXT_PUBLIC_WS_URL;
    if (!base) {
      await enterRestOnly('no-ws-url');
      return;
    }
    const token = await getSocketToken();
    if (!token) {
      await enterRestOnly('auth-unavailable');
      return;
    }
    const epoch = sessionEpoch;
    liveState = 'connecting';
    const s = io(base, {
      path: '/socket.io/',
      auth: { token },
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 10_000,
      withCredentials: true,
    });
    socket = s;

    s.on('connect', () => {
      if (epoch !== sessionEpoch || disposed) return;
      void startResync('connect');
    });
    s.on('disconnect', () => {
      if (epoch !== sessionEpoch || disposed) return;
      liveState = 'connecting';
    });
    s.on('connect_error', (err: any) => {
      if (epoch !== sessionEpoch || disposed) return;
      const code = err?.data?.code || err?.message;
      if (code === 'AUTH_REQUIRED' || code === 'AUTH_REVOKED' || code === 'PRINCIPAL_INACTIVE') {
        void handleAuthRejected();
      }
    });
    s.on('session.revoked', (payload: any) => {
      if (epoch !== sessionEpoch || disposed) return;
      void handleAuthRejected(payload?.reason === 'TENANT_SUSPENDED' ? 'tenant-suspended' : 'revoked');
    });
    s.on('domain.event', (payload: any) => {
      if (epoch !== sessionEpoch || disposed) return;
      onDomainEvent(payload);
    });
  }

  async function handleAuthRejected(reason: 'revoked' | 'tenant-suspended' = 'revoked'): Promise<void> {
    sessionEpoch++;
    clearJournal();
    subscribers.clear();
    joinedScopes.clear();
    // `subscribers` se vacía sin pasar por los cleanup de `subscribe()`
    // (las páginas siguen montadas, solo cambia la sesión), así que el
    // conteo de scopes también se resetea a mano: si no, quedaría en
    // positivo para siempre y `scope.unsubscribe` nunca volvería a emitirse.
    scopeRefs.clear();
    if (socket) {
      socket.removeAllListeners();
      socket.disconnect();
      socket = null;
    }
    await enterRestOnly('auth-rejected');
    if (typeof window !== 'undefined') {
      const [{ toast }, { signOut }] = await Promise.all([import('sonner'), import('next-auth/react')]);
      toast.error(reason === 'tenant-suspended' ? 'Institución no disponible' : 'Tu sesión ya no es válida');
      await signOut({ callbackUrl: '/auth/login' });
    }
  }

  function applyConfig(config: RealtimeConfig) {
    const targetLocalMs = effectiveAtLocalMs(config);
    if (scheduledModeSwitchTimer) {
      clearTimeout(scheduledModeSwitchTimer);
      scheduledModeSwitchTimer = null;
    }
    const now = Date.now();
    const apply = () => {
      if (config.mode === 'socket') void enterSocketMode();
      else void enterRestOnly('config');
    };
    if (targetLocalMs <= now) {
      apply();
    } else {
      scheduledModeSwitchTimer = setTimeout(apply, targetLocalMs - now);
    }
  }

  async function pollConfig() {
    const config = await fetchRealtimeConfig();
    if (!config) {
      if (!getCachedConfig()) await enterRestOnly('config-unavailable');
      return;
    }
    applyConfig(config);
  }

  function startConfigLifecycle() {
    void pollConfig();
    configTimer = setInterval(() => void pollConfig(), CONFIG_POLL_MS);
    if (typeof window !== 'undefined') {
      window.addEventListener('focus', () => void pollConfig());
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') void pollConfig();
      });
    }
  }

  replayJournalOnResume();
  startConfigLifecycle();
  void Promise.race([
    fetchRealtimeConfig(),
    new Promise((resolve) => setTimeout(resolve, CONFIG_STALE_TIMEOUT_MS)),
  ]);

  return {
    subscribe(channel: string, callback: Callback): () => void {
      const isNewChannel = !subscribers.has(channel);
      if (isNewChannel) subscribers.set(channel, new Set());
      subscribers.get(channel)!.add(callback);
      if (isNewChannel) {
        const scope = inferScope(channel);
        if (scope) scopeRefs.acquire(scopeKey(scope));
      }
      if (liveState === 'live' && socket) void joinScopesForActiveChannels();
      return () => {
        const set = subscribers.get(channel);
        if (!set) return;
        set.delete(callback);
        if (set.size === 0) {
          subscribers.delete(channel);
          const scope = inferScope(channel);
          if (scope) releaseScope(scope);
        }
      };
    },
    publish(): void {
      // The socket provider is receive-only: mutations are published by the
      // server-side outbox (Ticket 3), never by the browser directly.
    },
    disconnect(): void {
      disposed = true;
      if (configTimer) clearInterval(configTimer);
      if (scheduledModeSwitchTimer) clearTimeout(scheduledModeSwitchTimer);
      stopRestPolling();
      if (socket) {
        socket.removeAllListeners();
        socket.disconnect();
        socket = null;
      }
      subscribers.clear();
      joinedScopes.clear();
      scopeRefs.clear();
    },
  };
}
