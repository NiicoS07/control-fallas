const assert = require('node:assert/strict');
const test = require('node:test');
const { createRealtimeSessionConfirmation, isRealtimeAuthRejection } = require('../src/main/realtimeSession.ts');

function harness(status = 200, outcome = { kind: 'REJECTED' }) {
  const state = { token: 'S2', validations: [], renewals: 0 };
  const confirm = createRealtimeSessionConfirmation({
    currentToken: () => state.token,
    waitForRenewal: async () => {},
    validate: async token => { state.validations.push(token); if (status instanceof Error) throw status; return status; },
    renew: async () => { state.renewals++; if (outcome.kind === 'REJECTED') state.token = undefined; return outcome; },
  });
  return { state, confirm };
}

test('RENEW never validates, renews or clears S2', async () => {
  const { state, confirm } = harness(401);
  assert.equal(await confirm('RENEW'), 'IGNORED');
  assert.equal(state.token, 'S2'); assert.equal(state.renewals, 0); assert.deepEqual(state.validations, []);
});
for (const reason of ['LOGOUT', 'PASSWORD_CHANGED', 'TENANT_SUSPENDED', 'AUTH_REQUIRED', 'AUTH_REVOKED']) {
  test(`${reason}: stale socket event with API 200 preserves current session`, async () => {
    const { state, confirm } = harness();
    assert.equal(await confirm(reason), 'VALID'); assert.equal(state.token, 'S2'); assert.equal(state.renewals, 0);
  });
  test(`${reason}: API 401 and rejected renew confirm revocation`, async () => {
    const { state, confirm } = harness(401);
    assert.equal(await confirm(reason), 'REJECTED'); assert.equal(state.token, undefined); assert.equal(state.renewals, 1);
  });
}
for (const status of [403, 500, 502, new Error('offline')]) {
  test(`unavailable API/renew preserves session (${status})`, async () => {
    const { state, confirm } = harness(status, { kind: 'UNAVAILABLE' });
    assert.equal(await confirm('LOGOUT'), 'UNAVAILABLE'); assert.equal(state.token, 'S2');
  });
}
test('concurrent signals share one validation and renewal', async () => {
  const { state, confirm } = harness(401, { kind: 'SUCCESS', session: {} });
  assert.deepEqual(await Promise.all([confirm('LOGOUT'), confirm('AUTH_REVOKED')]), ['VALID', 'VALID']);
  assert.equal(state.validations.length, 1); assert.equal(state.renewals, 1);
});
test('response for S1 cannot invalidate S2', async () => {
  let token = 'S1', calls = 0;
  const confirm = createRealtimeSessionConfirmation({
    currentToken: () => token, waitForRenewal: async () => {},
    validate: async () => { calls++; if (calls === 1) { token = 'S2'; return 401; } return 200; },
    renew: async () => { throw new Error('must not renew S1'); },
  });
  assert.equal(await confirm('LOGOUT'), 'VALID'); assert.equal(calls, 2); assert.equal(token, 'S2');
});
test('misconfiguration is not an auth rejection; tenant suspension is', () => {
  assert.equal(isRealtimeAuthRejection({ message: 'SERVER_MISCONFIGURED' }), false);
  assert.equal(isRealtimeAuthRejection({ data: { code: 'TENANT_SUSPENDED' } }), true);
});
