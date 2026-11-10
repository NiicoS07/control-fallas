const assert = require('node:assert/strict');
const test = require('node:test');
const { createHandshakeRejectionLogger } = require('../src/handshake-logger');

function harness(options = {}) {
  let time = 0;
  const logs = [];
  const logger = createHandshakeRejectionLogger({ write: (...args) => logs.push(args), now: () => time, schedule: false, ...options });
  return { logs, logger, advance: ms => { time += ms; } };
}

test('repeated rejections emit one sample and an exact aggregate each window', () => {
  const { logs, logger, advance } = harness();
  for (let i = 0; i < 1000; i++) logger.log('AUTH_REVOKED', { kind: 'USER', id: 'principal-long-id' });
  assert.equal(logs.length, 1);
  advance(30_000);
  logger.log('AUTH_REVOKED', { kind: 'USER', id: 'principal-long-id' });
  assert.equal(logs.length, 3); // sample, aggregate, next-window sample
  assert.match(logs[1][0], /999 rechazos adicionales en los últimos 30 s/);
  assert.equal(logs[1][1].suppressedCount, 999);
});

test('sampling distinguishes reason and principal using truncated identifiers', () => {
  const { logs, logger } = harness();
  logger.log('AUTH_REVOKED', { kind: 'USER', id: 'abcdefgh-one' });
  logger.log('AUTH_REVOKED', { kind: 'USER', id: 'abcdefgh-two' });
  logger.log('PRINCIPAL_INACTIVE', { kind: 'USER', id: 'abcdefgh-one' });
  logger.log('AUTH_REVOKED', { kind: 'USER', id: 'different' });
  assert.equal(logs.length, 3);
  logger.flush();
  assert.equal(logs[3][1].suppressedCount, 1);
  assert.equal(logs[0][1].principalId, 'abcdefgh');
  assert.ok(!JSON.stringify(logs).includes('abcdefgh-one'));
});

test('anonymous errors are grouped and arbitrary sensitive context is never logged', () => {
  const { logs, logger } = harness();
  logger.log('AUTH_REQUIRED', { token: 'private-token', secret: 'private-secret' }, 'TOKEN_MISSING');
  logger.log('AUTH_REQUIRED', {}, 'TOKEN_MISSING');
  logger.close(); // flushes counts even when there will be no next request
  assert.equal(logs.length, 2);
  assert.equal(logs[1][1].suppressedCount, 1);
  assert.ok(!JSON.stringify(logs).includes('private-'));
});

test('distinct-principal flood uses a bounded overflow bucket without eviction churn', () => {
  const { logs, logger } = harness({ maxKeys: 2 });
  for (let i = 0; i < 1000; i++) logger.log('AUTH_REVOKED', { id: String(i) });
  assert.equal(logs.length, 3); // two keys plus a single overflow sample
  logger.flush();
  assert.equal(logs.length, 4);
  assert.equal(logs[3][1].reason, 'DIAGNOSTIC_KEY_LIMIT');
  assert.equal(logs[3][1].suppressedCount, 997);
});

test('idle flush renews the window, without replaying already reported counts', () => {
  const { logs, logger } = harness();
  logger.log('AUTH_REQUIRED'); logger.log('AUTH_REQUIRED');
  logger.flush(); logger.flush();
  assert.equal(logs.length, 2);
  logger.log('AUTH_REQUIRED');
  assert.equal(logs.length, 3);
});
