import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createScopeRefCounter } = require('../src/lib/realtime/scope-refcount') as typeof import('../src/lib/realtime/scope-refcount');

test('acquire reports the active transition only on 0 -> 1', () => {
  const counter = createScopeRefCounter();
  assert.equal(counter.acquire('ticket:1'), true);
  assert.equal(counter.acquire('ticket:1'), false);
  assert.equal(counter.acquire('ticket:1'), false);
  assert.equal(counter.count('ticket:1'), 3);
});

test('release reports the drained transition only when the count reaches 0', () => {
  const counter = createScopeRefCounter();
  counter.acquire('ticket:1');
  counter.acquire('ticket:1');
  assert.equal(counter.release('ticket:1'), false);
  assert.equal(counter.count('ticket:1'), 1);
  assert.equal(counter.release('ticket:1'), true);
  assert.equal(counter.count('ticket:1'), 0);
});

test('releasing a scope nobody acquired stays at zero and never reports a drain', () => {
  const counter = createScopeRefCounter();
  assert.equal(counter.release('ticket:1'), false);
  assert.equal(counter.count('ticket:1'), 0);
});

test('two different channels sharing one scope do not step on each other', () => {
  // `tenant:X:equipment:list` y `tenant:X:map:global` resuelven ambos al
  // scope "map" (ver `inferScope` en providers/socket.ts): soltar uno no
  // debe apagar el scope mientras el otro sigue activo.
  const counter = createScopeRefCounter();
  assert.equal(counter.acquire('map'), true); // equipment:list se activa
  assert.equal(counter.acquire('map'), false); // map:global se activa también
  assert.equal(counter.release('map'), false); // equipment:list se suelta, map:global lo sigue necesitando
  assert.equal(counter.count('map'), 1);
  assert.equal(counter.release('map'), true); // map:global se suelta: ahora sí, nadie queda
});

test('a scope can be re-acquired after being fully released', () => {
  const counter = createScopeRefCounter();
  counter.acquire('ticket:1');
  assert.equal(counter.release('ticket:1'), true);
  assert.equal(counter.acquire('ticket:1'), true);
  assert.equal(counter.count('ticket:1'), 1);
});

test('clear resets every scope independently', () => {
  const counter = createScopeRefCounter();
  counter.acquire('a');
  counter.acquire('b');
  counter.acquire('b');
  counter.clear();
  assert.equal(counter.count('a'), 0);
  assert.equal(counter.count('b'), 0);
  assert.equal(counter.acquire('a'), true);
});
