const assert = require('node:assert/strict');
const test = require('node:test');

const { createRequestEpochGuard } = require('../src/main/requestEpoch.ts');

test('una operación capturada antes de un cambio de servidor queda marcada como obsoleta', () => {
  const guard = createRequestEpochGuard();
  const capturedBeforeChange = guard.current();
  assert.equal(guard.isStale(capturedBeforeChange), false);

  guard.next(); // equivalente a config.server.set

  assert.equal(guard.isStale(capturedBeforeChange), true, 'la época capturada antes del cambio debe quedar obsoleta');
  assert.equal(guard.isStale(guard.current()), false, 'una época recién capturada nunca es obsoleta');
});

test('varios cambios de servidor en fila invalidan todas las capturas anteriores', () => {
  const guard = createRequestEpochGuard();
  const first = guard.current();
  guard.next();
  const second = guard.current();
  guard.next();

  assert.equal(guard.isStale(first), true);
  assert.equal(guard.isStale(second), true);
  assert.equal(guard.isStale(guard.current()), false);
});

test('sin cambios de servidor, ninguna captura queda obsoleta', () => {
  const guard = createRequestEpochGuard();
  const captured = guard.current();
  assert.equal(guard.isStale(captured), false);
  assert.equal(guard.isStale(captured), false); // repetible, sin efectos secundarios
});
