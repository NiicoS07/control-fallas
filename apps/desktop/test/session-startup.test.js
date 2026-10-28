const assert = require('node:assert/strict');
const test = require('node:test');

const {
  RENEW_BEFORE_EXPIRY_MS,
  RENEW_RETRY_MAX_DELAY_MS,
  SECURE_STORAGE_MAX_WAIT_MS,
  SECURE_STORAGE_RETRY_DELAY_MS,
  decideStartupAction,
  needsRenew,
  nextRenewRetryDelayMs,
  waitForSecureStorage,
} = require('../src/main/sessionStartup.ts');

const NOW = 1_800_000_000_000; // instante fijo arbitrario, para que las pruebas no dependan del reloj real
const storedSession = (expiresAtMs) => ({
  accessToken: 'token', sessionId: 'session-1', authEpoch: 1, expiresAt: new Date(expiresAtMs).toISOString(),
});

test('sin sesión guardada: no hay nada que renovar', () => {
  const action = decideStartupAction({ kind: 'NONE' }, NOW);
  assert.deepEqual(action, { type: 'NO_SESSION' });
});

test('llavero no disponible: distinto de "no hay sesión", y no se decide borrar nada', () => {
  const action = decideStartupAction({ kind: 'UNREADABLE' }, NOW);
  assert.deepEqual(action, { type: 'UNREADABLE' });
  assert.notDeepEqual(action, decideStartupAction({ kind: 'NONE' }, NOW));
});

test('token vigente: se conserva sin intentar renovar', () => {
  const session = storedSession(NOW + RENEW_BEFORE_EXPIRY_MS + 60_000);
  assert.equal(needsRenew(session, NOW), false);
  const action = decideStartupAction({ kind: 'PRESENT', session }, NOW);
  assert.deepEqual(action, { type: 'KEEP_SESSION' });
});

test('token por vencer o ya vencido, sin intento de renovación todavía: se conserva mientras se intenta', () => {
  const porVencer = storedSession(NOW + 60_000); // dentro del umbral de 5 min
  const vencido = storedSession(NOW - 60_000);
  assert.equal(needsRenew(porVencer, NOW), true);
  assert.equal(needsRenew(vencido, NOW), true);
  assert.deepEqual(decideStartupAction({ kind: 'PRESENT', session: porVencer }, NOW), { type: 'KEEP_SESSION' });
  assert.deepEqual(decideStartupAction({ kind: 'PRESENT', session: vencido }, NOW), { type: 'KEEP_SESSION' });
});

test('vencido con renovación exitosa: aplica la sesión nueva', () => {
  const vencido = storedSession(NOW - 60_000);
  const nueva = storedSession(NOW + 8 * 60 * 60_000);
  const action = decideStartupAction({ kind: 'PRESENT', session: vencido }, NOW, { kind: 'SUCCESS', session: nueva });
  assert.deepEqual(action, { type: 'APPLY_SESSION', session: nueva });
});

test('vencido con 401 definitivo: borra la sesión (único caso que lo hace)', () => {
  const vencido = storedSession(NOW - 60_000);
  const action = decideStartupAction({ kind: 'PRESENT', session: vencido }, NOW, { kind: 'REJECTED' });
  assert.deepEqual(action, { type: 'CLEAR_SESSION' });
});

test('vencido sin red (o 5xx): conserva la sesión, no la borra', () => {
  const vencido = storedSession(NOW - 60_000);
  const action = decideStartupAction({ kind: 'PRESENT', session: vencido }, NOW, { kind: 'UNAVAILABLE' });
  assert.deepEqual(action, { type: 'KEEP_SESSION' });
});

test('nextRenewRetryDelayMs duplica el retraso y lo limita al máximo configurado', () => {
  let delay = 2_000;
  delay = nextRenewRetryDelayMs(delay);
  assert.equal(delay, 4_000);
  delay = nextRenewRetryDelayMs(delay);
  assert.equal(delay, 8_000);
  for (let i = 0; i < 10; i += 1) delay = nextRenewRetryDelayMs(delay);
  assert.equal(delay, RENEW_RETRY_MAX_DELAY_MS, 'no debe crecer para siempre');
});

test('waitForSecureStorage no espera si ya está disponible', async () => {
  let sleeps = 0;
  const available = await waitForSecureStorage({
    isAvailable: () => true,
    sleep: async () => { sleeps += 1; },
  });
  assert.equal(available, true);
  assert.equal(sleeps, 0);
});

test('waitForSecureStorage reintenta y se recupera si el llavero despierta a tiempo', async () => {
  let calls = 0;
  const sleeps = [];
  const available = await waitForSecureStorage({
    isAvailable: () => { calls += 1; return calls >= 3; }, // disponible al tercer chequeo
    sleep: async (ms) => { sleeps.push(ms); },
    maxWaitMs: SECURE_STORAGE_MAX_WAIT_MS,
    retryDelayMs: SECURE_STORAGE_RETRY_DELAY_MS,
  });
  assert.equal(available, true);
  assert.equal(sleeps.length, 2, 'dos esperas entre el 1er y el 3er chequeo');
  assert.ok(sleeps.every((ms) => ms === SECURE_STORAGE_RETRY_DELAY_MS));
});

test('waitForSecureStorage concluye "no disponible" si se agota la ventana, sin inventar una sesión', async () => {
  let sleeps = 0;
  const available = await waitForSecureStorage({
    isAvailable: () => false,
    sleep: async () => { sleeps += 1; },
    maxWaitMs: 2_000,
    retryDelayMs: 500,
  });
  assert.equal(available, false);
  assert.equal(sleeps, 4, 'reintenta durante toda la ventana configurada (2000/500)');
});
