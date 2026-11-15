import { app, BrowserWindow, ipcMain, safeStorage } from 'electron';
import * as path from 'path';
import Store from 'electron-store';
import { io, Socket } from 'socket.io-client';
import { randomUUID } from 'crypto';
import * as dotenv from 'dotenv';
import { PRESET_SERVERS, validateServerUrl, resolveServerUrl } from './serverUrl';
import { fetchNoRedirect, RedirectNotAllowedError } from './serverHealth';
import { createRealtimeSessionConfirmation, isRealtimeAuthRejection } from './realtimeSession';
import { createRequestEpochGuard } from './requestEpoch';
import { REALTIME_CONFIG_PATH, desktopSocketOptions, subscribeDesktopLaboratory } from './realtimeTransport';
import { laboratorioIdDeSesion } from '../renderer/lib/desktopLaboratory';
import { resolveTheme, validateTenantTheme } from '@shared/theme';
import { validateTicketCreateBody } from './ticketCreateValidation';
import { isValidLogoPadding, isValidLogoRadiusPercent, isValidLogoSizeDesktop, LOGO_PADDING_DEFAULT, LOGO_RADIUS_PERCENT_DEFAULT, LOGO_SIZE_DESKTOP_DEFAULT } from '@shared/branding';
import { deriveSnapshotTheme } from './brandingSnapshotTheme';
import {
  RENEW_RETRY_INITIAL_DELAY_MS,
  RENEW_RETRY_MAX_ATTEMPTS,
  RenewAttemptOutcome,
  StoredSession,
  StoredSessionState,
  decideStartupAction,
  needsRenew,
  nextRenewRetryDelayMs,
  waitForSecureStorage,
} from './sessionStartup';

// The renderer bundle reads .env at webpack build time; the main process
// only sees real OS environment variables unless it loads .env itself.
// Without this, CONTROL_FALLAS_API_URL silently falls back to the dev
// default (localhost:3000) even when .env sets it, since nothing else in
// this process ever parses the file.
dotenv.config({ path: path.join(__dirname, '..', '..', '.env') });

// Configurar store para persistencia
const store = new Store();

let mainWindow: BrowserWindow | null = null;
let realtimeSocket: Socket | null = null;
let lifecycleTimer: NodeJS.Timeout | null = null;
let realtimeRetry: NodeJS.Timeout | null = null;
let socketModeEnabled = true;
function stopRealtimeRetry() {
  if (realtimeRetry) clearTimeout(realtimeRetry);
  realtimeRetry = null;
}
function retryRealtime(socket: Socket) {
  if (realtimeRetry || !socketModeEnabled || !session()?.accessToken) return;
  realtimeRetry = setTimeout(() => {
    realtimeRetry = null;
    if (realtimeSocket === socket && socketModeEnabled && session()?.accessToken) socket.connect();
  }, 1000);
}
let currentRealtimeStatus: { status: string; detail?: string } = { status: 'DISCONNECTED' };
let brandingOffline = false;
// Se incrementa en cada config.server.set. Las operaciones en vuelo (renovación,
// branding, realtime) capturan la época vigente al empezar y descartan su
// resultado si cambió al volver, para no aplicar sesión/branding/socket de un
// servidor que el usuario ya abandonó.
const serverEpoch = createRequestEpochGuard();

const allowedOperations: Record<string, { method: string; path: (input: any) => string; auth?: boolean }> = {
  'system.health': { method: 'GET', path: () => '/api/health' },
  'auth.desktopLogin': { method: 'POST', path: () => '/api/auth/login-desktop' },
  'auth.logout': { method: 'POST', path: () => '/api/auth/logout', auth: true },
  'catalog.failureTypes.list': { method: 'GET', path: () => '/api/tipos-falla', auth: true },
  'lab.desktopDetail': { method: 'GET', path: (i) => `/api/laboratorios/desktop/${encodeURIComponent(i.id)}`, auth: true },
  'lab.detail': { method: 'GET', path: (i) => `/api/laboratorios/${encodeURIComponent(i.id)}`, auth: true },
  'equipment.detail': { method: 'GET', path: (i) => `/api/equipos/${encodeURIComponent(i.id)}`, auth: true },
  'ticket.detail': { method: 'GET', path: (i) => `/api/tickets?ticketId=${encodeURIComponent(i.id)}`, auth: true },
  'ticket.listMine': { method: 'GET', path: () => '/api/tickets?reportadoPor=self', auth: true },
  'ticket.comment': { method: 'POST', path: (i) => `/api/tickets/${encodeURIComponent(i.id)}/comentarios`, auth: true },
  'ticket.reopen': { method: 'POST', path: (i) => `/api/tickets/${encodeURIComponent(i.id)}/reabrir`, auth: true },
  'ticket.cancel': { method: 'PATCH', path: (i) => `/api/tickets/${encodeURIComponent(i.id)}/cancelar`, auth: true },
  'ticket.create': { method: 'POST', path: () => '/api/tickets', auth: true },
  'ticket.edit': { method: 'PATCH', path: (i) => `/api/tickets/${encodeURIComponent(i.id)}/editar`, auth: true },
  'realtime.config.get': { method: 'GET', path: () => REALTIME_CONFIG_PATH, auth: true },
};

function resolvedServerUrl() { return resolveServerUrl({ saved: store.get('serverUrl') as string | undefined, envUrl: process.env.CONTROL_FALLAS_API_URL, packaged: app.isPackaged }); }
function apiBase() { return resolvedServerUrl().url; }
function serverConfigSnapshot() { const resolved = resolvedServerUrl(); return { url: resolved.url, source: resolved.source, presets: PRESET_SERVERS }; }
function writeSession(value: any) {
  const bytes = Buffer.from(JSON.stringify(value));
  if (!safeStorage.isEncryptionAvailable()) throw new Error('SECURE_STORAGE_UNAVAILABLE');
  store.set('encryptedSession', safeStorage.encryptString(bytes.toString('utf8')).toString('base64'));
}
function session(): any {
  const encoded = store.get('encryptedSession');
  if (typeof encoded !== 'string' || !safeStorage.isEncryptionAvailable()) return null;
  try { return JSON.parse(safeStorage.decryptString(Buffer.from(encoded, 'base64'))); } catch { return null; }
}
function clearSession() {
  stopRealtimeRetry();
  store.delete('encryptedSession');
  store.delete('principal');
  store.delete('realtimePendingInvalidations');
  store.delete('realtimeSeenEventIds');
  store.delete('realtimeAggregateVersions');
}

/**
 * A diferencia de `session()` (usado en el resto del archivo, que trata
 * "no disponible todavía" igual que "no hay sesión"), esta variante async
 * distingue ambos casos: reintenta `safeStorage.isEncryptionAvailable()`
 * unos segundos antes de concluir que no puede leer la sesión, y nunca
 * borra lo guardado por eso (ticket "sesión persistente del escritorio",
 * problema de `safeStorage` recién arrancado en Linux). La usan el handler
 * IPC `auth.session` y la renovación de arranque, no el resto del archivo.
 */
async function readSessionState(): Promise<StoredSessionState> {
  const available = safeStorage.isEncryptionAvailable() || await waitForSecureStorage({
    isAvailable: () => safeStorage.isEncryptionAvailable(),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  });
  if (!available) return { kind: 'UNREADABLE' };
  const encoded = store.get('encryptedSession');
  if (typeof encoded !== 'string') return { kind: 'NONE' };
  try {
    return { kind: 'PRESENT', session: JSON.parse(safeStorage.decryptString(Buffer.from(encoded, 'base64'))) };
  } catch {
    return { kind: 'UNREADABLE' };
  }
}

// Único punto que llama a POST /api/auth/renew: un `Promise` compartido
// evita que el chequeo de arranque y el timer de 60s (`refreshLifecycle`)
// disparen dos renovaciones a la vez para el mismo token (la segunda
// chocaría con la primera en el servidor, que revoca el sessionId viejo al
// renovar). Aplica el resultado (writeSession/clearSession/connectRealtime/
// aviso de sesión revocada) UNA sola vez, dentro de esta misma función: como
// el arranque y el timer comparten el mismo `Promise`, si cada llamador
// aplicara el resultado por su cuenta el renderer recibiría el aviso de
// sesión revocada duplicado (o reconectaría el socket dos veces) la primera
// vez que arranca con el token ya vencido.
let renewInFlight: Promise<RenewAttemptOutcome> | null = null;
function renewSessionOnce(accessToken: string): Promise<RenewAttemptOutcome> {
  if (renewInFlight) return renewInFlight;
  const epoch = serverEpoch.current();
  // Use the saved token, never a caller's stale startup snapshot.
  accessToken = session()?.accessToken;
  if (!accessToken) return Promise.resolve({ kind: 'UNAVAILABLE' });
  const run = (async (): Promise<RenewAttemptOutcome> => {
    const outcome = await (async (): Promise<RenewAttemptOutcome> => {
      try {
        const base = apiBase();
        const response = await fetchNoRedirect(`${base}/api/auth/renew`, {
          method: 'POST',
          headers: { authorization: `Bearer ${accessToken}`, 'content-type': 'application/json', 'idempotency-key': randomUUID() },
          body: '{}', signal: AbortSignal.timeout(15_000),
        });
        if (response.status === 401 || response.status === 403) {
          const payload: any = await response.json().catch(() => null);
          return { kind: 'REJECTED', reason: payload?.error?.code };
        }
        if (!response.ok) return { kind: 'UNAVAILABLE' };
        const payload: any = await response.json();
        return { kind: 'SUCCESS', session: payload.data.session as StoredSession, credential: payload.data.credential, tenantSlug: payload.data.tenantSlug };
      } catch {
        return { kind: 'UNAVAILABLE' };
      }
    })();
    // El usuario pudo cambiar de servidor mientras esta renovación estaba en
    // vuelo: no aplicar un resultado que ya no corresponde al servidor
    // vigente (config.server.set ya limpió su propia sesión por su cuenta).
    if (serverEpoch.isStale(epoch) || session()?.accessToken !== accessToken) return { kind: 'UNAVAILABLE' };
    if (outcome.kind === 'SUCCESS') {
      writeSession(outcome.session);
      if (outcome.credential) {
        store.set('principal', { ...(store.get('principal') as object ?? {}), ...outcome.credential,
          sessionId: outcome.session.sessionId, authEpoch: outcome.session.authEpoch,
          ...(outcome.tenantSlug ? { tenantSlug: outcome.tenantSlug } : {}) });
      }
      connectRealtime(apiBase());
    } else if (outcome.kind === 'REJECTED') {
      clearSession();
      realtimeSocket?.disconnect();
      mainWindow?.webContents.send('control-fallas:session-revoked', outcome.reason === 'TENANT_SUSPENDED' ? 'TENANT_SUSPENDED' : 'REVOKED');
    }
    return outcome;
  })();
  renewInFlight = run.finally(() => { renewInFlight = null; });
  return renewInFlight;
}

/**
 * Se dispara una vez al arrancar (desde `app.whenReady`), sin bloquear la
 * ventana: si la sesión guardada ya venció o está por vencer, intenta
 * renovarla con reintentos acotados (backoff). Solo un 401 real
 * (`RenewAttemptOutcome.REJECTED`) cierra la sesión; sin red o con el
 * servidor caído la conserva y, agotados los reintentos acotados, queda
 * en manos del timer normal de 60s, que sigue intentando indefinidamente.
 * `renewSessionOnce` ya aplicó el resultado (escribir/borrar la sesión,
 * avisar al renderer): aquí solo se decide si hay que seguir reintentando.
 */
async function runStartupRenewal(): Promise<void> {
  const storedState = await readSessionState();
  if (storedState.kind !== 'PRESENT' || !needsRenew(storedState.session, Date.now())) return;

  let delay = RENEW_RETRY_INITIAL_DELAY_MS;
  for (let attempt = 0; attempt < RENEW_RETRY_MAX_ATTEMPTS; attempt += 1) {
    const outcome = await renewSessionOnce(storedState.session.accessToken);
    const action = decideStartupAction(storedState, Date.now(), outcome);
    if (action.type === 'APPLY_SESSION' || action.type === 'CLEAR_SESSION') return;
    // KEEP_SESSION (sin red / 5xx): espera con backoff y reintenta.
    await new Promise((resolve) => setTimeout(resolve, delay));
    delay = nextRenewRetryDelayMs(delay);
  }
}

function emitStatus(status: string, detail?: string) { currentRealtimeStatus = { status, detail }; mainWindow?.webContents.send('control-fallas:realtime-status', currentRealtimeStatus); }
function validateInput(operationId: string, input: any) {
  const keys = Object.keys(input);
  const exactKeys = (expected: string[]) => keys.length === expected.length && expected.every(key => keys.includes(key));
  const idOperation = ['lab.desktopDetail', 'lab.detail', 'equipment.detail', 'ticket.detail'].includes(operationId);
  const mutationWithId = ['ticket.edit', 'ticket.cancel', 'ticket.reopen', 'ticket.comment'].includes(operationId);
  if (operationId === 'auth.desktopLogin') {
    if (!exactKeys(['body']) || typeof input.body?.username !== 'string' || typeof input.body?.password !== 'string') throw new Error('INVALID_INPUT');
  } else if (idOperation) {
    if (!exactKeys(['id']) || !['string', 'number'].includes(typeof input.id)) throw new Error('INVALID_INPUT');
  } else if (mutationWithId) {
    if (!exactKeys(['id', 'body']) || !['string', 'number'].includes(typeof input.id) || !input.body || typeof input.body !== 'object' || Array.isArray(input.body)) throw new Error('INVALID_INPUT');
  } else if (operationId === 'ticket.create') {
    if (!exactKeys(['body']) || !input.body || typeof input.body !== 'object' || Array.isArray(input.body)) throw new Error('INVALID_INPUT');
    validateTicketCreateBody(input.body);
  } else if (keys.length !== 0) throw new Error('INVALID_INPUT');
}
const confirmRealtimeSession = createRealtimeSessionConfirmation({
  currentToken: () => session()?.accessToken,
  waitForRenewal: async () => { await renewInFlight; },
  validate: async accessToken => {
    const epoch = serverEpoch.current();
    const base = apiBase();
    const response = await fetchNoRedirect(`${base}/api/auth/session-state`, {
      headers: { authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(15_000),
    });
    return serverEpoch.isStale(epoch) ? 503 : response.status;
  },
  renew: renewSessionOnce,
});

async function handleRealtimeSessionSignal(reason?: string) {
  const socket = realtimeSocket;
  const epoch = serverEpoch.current();
  const result = await confirmRealtimeSession(reason);
  if (result === 'IGNORED') { console.debug('[realtime] session.revoked RENEW descartado'); return; }
  // renewSessionOnce applies a confirmed revocation or new session itself.
  if (!serverEpoch.isStale(epoch) && result !== 'REJECTED' && realtimeSocket === socket) {
    realtimeSocket?.disconnect();
    emitStatus('REST_ONLY');
    if (socket) retryRealtime(socket);
  }
}

function connectRealtime(urlOverride?: string) {
  const current = session();
  if (!current?.accessToken || !socketModeEnabled) return;
  stopRealtimeRetry();
  const epoch = serverEpoch.current();
  realtimeSocket?.removeAllListeners();
  realtimeSocket?.disconnect();
  const socket = io(urlOverride ?? apiBase(), desktopSocketOptions(() => session()?.accessToken));
  realtimeSocket = socket;
  const isCurrent = () => realtimeSocket === socket && !serverEpoch.isStale(epoch);
  socket.on('connect', async () => {
    if (!isCurrent()) return;
    stopRealtimeRetry();
    try {
      await subscribeDesktopLaboratory(socket, laboratorioIdDeSesion((store.get('principal') as any) ?? {}));
      if (isCurrent() && socket.connected) emitStatus('CONNECTED');
    } catch (error) {
      if (isCurrent()) {
        emitStatus('REST_ONLY', error instanceof Error ? error.message : 'SCOPE_UNAVAILABLE');
        socket.disconnect();
        retryRealtime(socket);
      }
    }
  });
  socket.on('disconnect', reason => {
    if (!isCurrent()) return;
    emitStatus('DISCONNECTED', reason);
    void Promise.resolve(renewInFlight).then(() => {
      if (isCurrent() && !socket.active) retryRealtime(socket);
    });
  });
  socket.on('connect_error', (error: Error & { data?: { code?: string } }) => {
    if (!isCurrent()) return;
    emitStatus('REST_ONLY', error.data?.code || error.message);
    if (isRealtimeAuthRejection(error)) void handleRealtimeSessionSignal(error.data?.code || error.message);
    else if (!socket.active) retryRealtime(socket);
  });
  realtimeSocket.on('domain.event', raw => {
    if (!isCurrent() || !session()?.accessToken) return;
    try {
      if (Buffer.isBuffer(raw) && raw.byteLength > 64 * 1024) throw new Error('EVENT_FRAME_TOO_LARGE');
      const frame = Buffer.isBuffer(raw) ? JSON.parse(raw.toString('utf8')) : raw;
      if (
        !frame || frame.schemaVersion !== 1 || typeof frame.eventId !== 'string' || !frame.eventId ||
        typeof frame.type !== 'string' || !frame.aggregate || typeof frame.aggregate.type !== 'string' ||
        !['string', 'number'].includes(typeof frame.aggregate.id) || !Number.isSafeInteger(frame.aggregate.version) || frame.aggregate.version < 1 ||
        !Array.isArray(frame.changeKinds) || !frame.changeKinds.every((value: unknown) => typeof value === 'string') ||
        !Array.isArray(frame.queryKeys) || !frame.queryKeys.every((value: unknown) => typeof value === 'string') ||
        typeof frame.occurredAt !== 'string'
      ) throw new Error('INVALID_EVENT_FRAME');
      const seen = new Set<string>((store.get('realtimeSeenEventIds') as string[] | undefined) || []);
      const pending = ((store.get('realtimePendingInvalidations') as Record<string, any> | undefined) || {});
      if (seen.has(frame.eventId)) { if (pending[frame.eventId]) mainWindow?.webContents.send('control-fallas:invalidation', pending[frame.eventId]); return; }
      seen.add(frame.eventId);
      store.set('realtimeSeenEventIds', Array.from(seen).slice(-1000));
      const versions = ((store.get('realtimeAggregateVersions') as Record<string, number> | undefined) || {});
      const aggregateKey = `${frame.aggregate?.type}:${frame.aggregate?.id}`;
      const previous = versions[aggregateKey] || 0;
      const current = Number(frame.aggregate?.version || 0);
      frame.gapDetected = previous > 0 && current > previous + 1;
      if (current > previous) { versions[aggregateKey] = current; store.set('realtimeAggregateVersions', versions); }
      pending[frame.eventId] = frame;
      store.set('realtimePendingInvalidations', pending);
      mainWindow?.webContents.send('control-fallas:invalidation', frame);
    } catch { emitStatus('ERROR', 'INVALID_EVENT_FRAME'); }
  });
  realtimeSocket.on('session.revoked', (payload: any, ack?: (value: unknown) => void) => {
    ack?.({ schemaVersion: 1, received: true });
    void handleRealtimeSessionSignal(payload?.reason);
  });
}

/**
 * Único punto de salida del snapshot guardado (lo usan tanto la consulta
 * IPC `tenant.branding.get` como el evento `branding-updated`): deriva
 * `theme` cuando falta (snapshot de antes de este ticket, ver
 * `deriveSnapshotTheme`) para que el renderer nunca tenga que distinguir el
 * formato viejo del nuevo.
 */
function brandingSnapshot() {
  const snapshot = (store.get('brandingSnapshot') as any) || null;
  const theme = deriveSnapshotTheme(snapshot);
  return { ...(snapshot || {}), theme, offline: brandingOffline, stale: brandingOffline && !!snapshot };
}

async function refreshBranding() {
  const principal = store.get('principal') as any;
  const slug = principal?.tenantSlug;
  if (!slug) return;
  const epoch = serverEpoch.current();
  const base = apiBase();
  try {
    const etag = store.get('brandingEtag') as string | undefined;
    const headers: Record<string, string> = {};
    if (etag) headers['if-none-match'] = etag;
    const response = await fetchNoRedirect(`${base}/api/public/institutions/${encodeURIComponent(slug)}/branding`, { headers });
    if (serverEpoch.isStale(epoch)) return;
    if (response.status === 304) { brandingOffline = false; return; }
    if (!response.ok) { brandingOffline = true; return; }
    const payload: any = await response.json();
    if (serverEpoch.isStale(epoch)) return;
    const data = payload?.data ?? payload;
    const primaryColor = data.primaryColor;
    const accentColor = data.accentColor;
    const secondaryColor = data.secondaryColor || primaryColor;
    // Defensa en profundidad (igual que getTenantBranding.ts en la web): el
    // tema ya se validó al publicarlo, pero esto no confía ciegamente en lo
    // que haya quedado en la fila antes de resolverlo.
    const themeResult = validateTenantTheme(data.theme ?? null);
    const theme = themeResult.ok ? themeResult.value : null;
    const snapshot = {
      schemaVersion: data.schemaVersion,
      slug: data.slug,
      displayName: data.displayName,
      availability: data.availability,
      primaryColor,
      accentColor,
      secondaryColor,
      logoUrl: data.logoUrl ? `${base}${data.logoUrl}` : null,
      logoFondoActivo: Boolean(data.logoFondoActivo),
      logoFondoColor: data.logoFondoColor || '#FFFFFF',
      // Defensa en profundidad (igual patrón que logoFondoActivo/logoFondoColor):
      // valida rangos acá también, no solo al publicar, por si la API pública
      // quedara con un valor corrupto.
      logoPadding: isValidLogoPadding(data.logoPadding) ? data.logoPadding : LOGO_PADDING_DEFAULT,
      logoRadiusPercent: isValidLogoRadiusPercent(data.logoRadiusPercent) ? data.logoRadiusPercent : LOGO_RADIUS_PERCENT_DEFAULT,
      logoSizeDesktop: isValidLogoSizeDesktop(data.logoSizeDesktop) ? data.logoSizeDesktop : LOGO_SIZE_DESKTOP_DEFAULT,
      brandingVersion: data.brandingVersion,
      // Escritorio no tiene modo oscuro: solo se manda la variante clara
      // (ticket tema-base, punto "escritorio"). Default defensivo si algo
      // en la resolución fallara: igual que hoy (el fallback de
      // resolveTheme con theme=null reproduce primaryColor/accentColor).
      theme: resolveTheme({ primaryColor, accentColor, secondaryColor }, theme).light,
    };
    store.set('brandingSnapshot', snapshot);
    const newEtag = response.headers.get('etag');
    if (newEtag) store.set('brandingEtag', newEtag);
    brandingOffline = false;
    mainWindow?.webContents.send('control-fallas:branding-updated', brandingSnapshot());
  } catch {
    if (serverEpoch.isStale(epoch)) return;
    brandingOffline = true;
  }
}

async function refreshLifecycle() {
  void refreshBranding();
  const current = session();
  if (!current?.accessToken) return;
  const epoch = serverEpoch.current();
  const base = apiBase();
  try {
    const authHeaders = { authorization: `Bearer ${current.accessToken}`, 'content-type': 'application/json' };
    if (current.expiresAt && needsRenew(current, Date.now())) {
      // renewSessionOnce ya aplicó el resultado (escribir/borrar la sesión,
      // conectar el realtime, avisar al renderer) una sola vez, aunque este
      // tick y el chequeo de arranque compartan el mismo intento en vuelo.
      const outcome = await renewSessionOnce(current.accessToken);
      if (outcome.kind === 'REJECTED' || outcome.kind === 'SUCCESS') return;
      // UNAVAILABLE (sin red, 5xx, servidor caído): conserva la sesión y
      // sigue abajo con el chequeo de realtime; el próximo tick (60s)
      // vuelve a intentar la renovación.
    }
    const configResponse = await fetchNoRedirect(`${base}${REALTIME_CONFIG_PATH}`, { headers: authHeaders, signal: AbortSignal.timeout(8000) });
    if (serverEpoch.isStale(epoch)) return;
    if (!configResponse.ok) return;
    const config: any = await configResponse.json();
    if (serverEpoch.isStale(epoch)) return;
    const value = config.data ?? config;
    const effective = new Date(value.effectiveAt).getTime() <= Date.now();
    if (effective) socketModeEnabled = value.mode === 'socket';
    if (!socketModeEnabled) {
      stopRealtimeRetry();
      realtimeSocket?.disconnect();
      emitStatus('REST_ONLY');
    } else if (!realtimeSocket?.connected && !realtimeSocket?.active) connectRealtime(base);
  } catch (error: any) {
    if (serverEpoch.isStale(epoch)) return;
    if (!realtimeSocket?.connected) emitStatus('ERROR', error?.message || 'LIFECYCLE_UNAVAILABLE');
  }
}

// El contextBridge/ipcRenderer.invoke de Electron solo entrega `name` y
// `message` cuando un handler rechaza con un Error: cualquier propiedad
// extra (`status`, `payload`, con el codigo y los `details` en espanol de
// la API) se pierde, y el renderer termina viendo el texto generico que
// envuelve Electron ("Error invoking remote method ...: Error: CONFLICT").
// Para que el codigo y los `details` lleguen intactos, un fallo de operacion
// ya no rechaza la promesa: se resuelve con este objeto plano marcado, que
// si sobrevive la serializacion porque no es un Error. El renderer
// (`lib/ipc.ts`) lo detecta y recien ahi lo convierte en la excepcion que el
// resto del codigo espera.
function ipcErrorEnvelope(error: unknown): { __ipcError: true; code: string; status?: number; message?: string; details?: unknown } {
  const err = error as any;
  const status = typeof err?.status === 'number' ? err.status : undefined;
  const payload = err?.payload;
  const apiCode = typeof payload?.error?.code === 'string' ? payload.error.code : undefined;
  const rawCode = typeof err?.message === 'string' ? err.message : undefined;
  // Solo un codigo con esta forma (nuestras propias constantes, p.ej.
  // 'INVALID_INPUT' o el `code` de la API) se deja pasar: el texto de una
  // excepcion inesperada (TypeError, fallo de red) nunca llega al renderer
  // tal cual, para no filtrar un mensaje interno.
  const codeLike = (value: string | undefined) => !!value && /^[A-Z][A-Z0-9_]*$/.test(value);
  const causeCode = typeof err?.cause?.code === 'string' ? err.cause.code : undefined;
  const isTransportFailure = err?.name === 'AbortError' ||
    (err?.name === 'TypeError' && /fetch failed|network|socket/i.test(rawCode || '')) ||
    ['ECONNREFUSED', 'ECONNRESET', 'ENOTFOUND', 'EHOSTUNREACH', 'ETIMEDOUT', 'UND_ERR_CONNECT_TIMEOUT'].includes(causeCode);
  const code = apiCode || (isTransportFailure ? 'SERVER_UNAVAILABLE' : codeLike(rawCode) ? rawCode! : 'INTERNAL_ERROR');
  const message = typeof payload?.error?.message === 'string' ? payload.error.message : undefined;
  const details = payload?.error?.details;
  return { __ipcError: true, code, status, message, details };
}

ipcMain.handle('control-fallas:invoke', async (_event, operationId: string, input: any = {}) => {
  try {
    return await handleInvoke(operationId, input);
  } catch (error) {
    return ipcErrorEnvelope(error);
  }
});

async function handleInvoke(operationId: string, input: any) {
  if (operationId === 'auth.session') return (await readSessionState()).kind === 'PRESENT' ? (store.get('principal') || null) : null;
  if (operationId === 'realtime.status') return currentRealtimeStatus;
  if (operationId === 'realtime.pending') {
    if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).length) throw new Error('INVALID_INPUT');
    return session()?.accessToken ? Object.values((store.get('realtimePendingInvalidations') as object) ?? {}) : [];
  }
  if (operationId === 'tenant.branding.get') return brandingSnapshot();
  if (operationId === 'config.server.get') {
    if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).length !== 0) throw new Error('INVALID_INPUT');
    return serverConfigSnapshot();
  }
  if (operationId === 'config.server.check') {
    if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).length !== 1 || typeof input.url !== 'string') throw new Error('INVALID_INPUT');
    const validation = validateServerUrl(input.url);
    if (!validation.ok) return { status: 'error', error: validation.error };
    const startedAt = Date.now();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    try {
      const response = await fetchNoRedirect(`${validation.url}/api/health`, { signal: controller.signal });
      if (!response.ok) return { status: 'error', error: 'UNHEALTHY' };
      return { status: 'ok', latencyMs: Date.now() - startedAt };
    } catch (error: any) {
      if (error instanceof RedirectNotAllowedError) return { status: 'error', error: 'REDIRECTED' };
      return { status: 'error', error: error?.name === 'AbortError' ? 'TIMEOUT' : 'UNREACHABLE' };
    } finally {
      clearTimeout(timeout);
    }
  }
  if (operationId === 'config.server.set') {
    if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).length !== 1 || !('url' in input) || !(input.url === null || typeof input.url === 'string')) throw new Error('INVALID_INPUT');
    if (typeof input.url === 'string') {
      const validation = validateServerUrl(input.url);
      if (!validation.ok) throw new Error(validation.error);
      store.set('serverUrl', validation.url);
    } else {
      store.delete('serverUrl');
    }
    serverEpoch.next();
    stopRealtimeRetry();
    socketModeEnabled = true;
    realtimeSocket?.disconnect();
    realtimeSocket = null;
    emitStatus('DISCONNECTED');
    clearSession();
    store.delete('brandingSnapshot');
    store.delete('brandingEtag');
    brandingOffline = false;
    mainWindow?.webContents.send('control-fallas:branding-updated', brandingSnapshot());
    mainWindow?.webContents.send('control-fallas:session-revoked', 'SERVER_CHANGED');
    return serverConfigSnapshot();
  }
  if (operationId === 'realtime.applied') {
    if (!input || typeof input.eventId !== 'string' || Object.keys(input).length !== 1) throw new Error('INVALID_INPUT');
    const pending = ((store.get('realtimePendingInvalidations') as Record<string, any> | undefined) || {});
    delete pending[input.eventId];
    store.set('realtimePendingInvalidations', pending);
    return { applied: true };
  }
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('INVALID_INPUT');
  for (const forbidden of ['url', 'method', 'headers', 'bearer', 'token', 'path', 'storeKey']) {
    if (Object.prototype.hasOwnProperty.call(input, forbidden)) throw new Error('INVALID_INPUT');
  }
  validateInput(operationId, input);
  const operation = allowedOperations[operationId];
  if (!operation) throw new Error('INVALID_OPERATION');
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  let current = session();
  if (operation.auth) {
    if (!current?.accessToken) throw new Error('AUTH_REQUIRED');
    // Al arrancar con el token vencido, la renovación corre en segundo plano
    // y la primera petición del renderer (cargar el lab) salía con el token
    // viejo y recibía 401. Se espera la renovación antes de pedir; si el
    // servidor no responde (UNAVAILABLE) se sigue con la sesión guardada.
    if (current.expiresAt && needsRenew(current, Date.now())) {
      await renewSessionOnce(current.accessToken);
      current = session();
      if (!current?.accessToken) throw new Error('AUTH_REQUIRED');
    }
    headers.authorization = `Bearer ${current.accessToken}`;
  }
  if (operation.method !== 'GET') headers['idempotency-key'] = randomUUID();
  const epoch = serverEpoch.current();
  const base = apiBase();
  const requestBody = operation.method === 'GET' ? undefined : JSON.stringify(input.body ?? input);
  const send = (requestHeaders: Record<string, string>) => fetchNoRedirect(`${base}${operation.path(input)}`, { method: operation.method, headers: requestHeaders, body: requestBody });
  let response = await send(headers);
  // Un 401 con token no ejecutó nada: renueva una vez y reintenta con el
  // token nuevo (ventana de gracia del servidor) antes de mostrar el error.
  if (response.status === 401 && operation.auth && current?.accessToken && !serverEpoch.isStale(epoch)) {
    const outcome = await renewSessionOnce(current.accessToken);
    const renewed = outcome.kind === 'SUCCESS' ? session() : null;
    if (renewed?.accessToken) response = await send({ ...headers, authorization: `Bearer ${renewed.accessToken}` });
  }
  if (serverEpoch.isStale(epoch)) throw Object.assign(new Error('SERVER_CHANGED'), { status: 409 });
  const payload = response.status === 204 ? null : await response.json();
  if (serverEpoch.isStale(epoch)) throw Object.assign(new Error('SERVER_CHANGED'), { status: 409 });
  if (!response.ok) throw Object.assign(new Error(payload?.error?.code || 'REQUEST_FAILED'), { status: response.status, payload });
  if (operationId === 'auth.desktopLogin') {
    const s = payload.data.session;
    const credential = payload.data.credential;
    const principal = { id: credential.id, username: credential.username, descripcion: credential.descripcion, laboratorioId: credential.laboratorioId, laboratorio: credential.laboratorio, equiposAsignados: credential.equiposAsignados, sessionId: s.sessionId, authEpoch: s.authEpoch, tenantSlug: payload.data.tenantSlug, type: 'DESKTOP_CREDENTIAL' };
    writeSession({ accessToken: s.accessToken, sessionId: s.sessionId, authEpoch: s.authEpoch, expiresAt: s.expiresAt });
    store.set('principal', principal);
    connectRealtime(base);
    void refreshBranding();
    return principal;
  }
  if (operationId === 'auth.logout') { realtimeSocket?.disconnect(); clearSession(); }
  // Most REST routes wrap their body as { data, meta } (jsonSuccess/successOutcome);
  // a few (e.g. GET /api/tickets) return a raw array. Unwrap the envelope so the
  // renderer sees the same shape regardless of which helper the route used.
  const isEnvelope = payload && typeof payload === 'object' && !Array.isArray(payload) && 'data' in payload && 'meta' in payload;
  return isEnvelope ? payload.data : payload;
}

function createWindow() {
  const iconPath = app.isPackaged
    ? path.join(process.resourcesPath, 'icon.ico')
    : path.join(__dirname, '../../public/icon.ico');

  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 800,
    minHeight: 600,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js'),
    },
    show: false, // No mostrar hasta que esté listo
    backgroundColor: '#f9fafb', // Mismo color que la web
    titleBarStyle: 'default',
    autoHideMenuBar: true,
    resizable: true,
    icon: iconPath,
  });

  // En desarrollo, cargar desde webpack dev server
  console.log('NODE_ENV:', process.env.NODE_ENV);
  const isDevelopment = process.env.NODE_ENV === 'development' || !app.isPackaged;

  if (isDevelopment) {
    console.log('Modo desarrollo: cargando desde http://localhost:3200');
    mainWindow.loadURL('http://localhost:3200');
  } else {
    console.log('Modo producción: cargando desde archivo local');
    // En producción, cargar el HTML compilado
    mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));
  }

  mainWindow.webContents.on('did-fail-load', (_event, errorCode, errorDescription) => {
    console.error('Fallo al cargar renderer', { errorCode, errorDescription });
  });

  // Mostrar ventana cuando esté lista
  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
    mainWindow?.maximize();
    const pending = ((store.get('realtimePendingInvalidations') as Record<string, any> | undefined) || {});
    for (const frame of Object.values(pending)) mainWindow?.webContents.send('control-fallas:invalidation', frame);
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// Inicializar app
app.whenReady().then(() => {
  createWindow();
  void runStartupRenewal().then(() => { if (!realtimeSocket?.connected) connectRealtime(); });
  void refreshBranding();
  lifecycleTimer = setInterval(refreshLifecycle, 60_000);
  lifecycleTimer.unref();
  // No bloquea la ventana: si hace falta renovar, reintenta con backoff en
  // segundo plano (ver runStartupRenewal) mientras la UI ya muestra lo que
  // tenga (sesión + estado sin conexión), nunca el login, por un fallo de red.
  void refreshLifecycle();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

// Cerrar cuando todas las ventanas estén cerradas (excepto en macOS)
app.on('window-all-closed', () => {
  if (lifecycleTimer) clearInterval(lifecycleTimer);
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

// IPC Handlers para comunicación con el renderer
