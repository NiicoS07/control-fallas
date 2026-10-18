import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createScopeJoinTracker } = require('../src/lib/realtime/scope-join-tracker') as typeof import('../src/lib/realtime/scope-join-tracker');

test('normal path: acquire, then the ack arrives while demand is still active -> store', () => {
  const tracker = createScopeJoinTracker();
  tracker.acquire('ticket:1');
  const action = tracker.resolveSubscribeAck('ticket:1', 'tenant:t1:ticket:1');
  assert.deepEqual(action, { type: 'store', key: 'ticket:1', canonicalScope: 'tenant:t1:ticket:1' });
  assert.equal(tracker.isJoined('ticket:1'), true);
});

test('revision hallazgo 1: unmount before the ack arrives -> the late ack is unsubscribed immediately, never stored', () => {
  const tracker = createScopeJoinTracker();
  tracker.acquire('ticket:1');
  // El componente se desmonta antes de que vuelva el ack: el refcount cae a
  // 0, pero todavía no hay nada en `joined` (el ack ni llegó), así que
  // `release` no tiene nada que desuscribir todavía.
  const releaseAction = tracker.release('ticket:1');
  assert.deepEqual(releaseAction, { type: 'none' });
  assert.equal(tracker.isJoined('ticket:1'), false);

  // El ack llega tarde. Antes del fix se guardaba en `joined` igual
  // (entrada fantasma); ahora, como la demanda ya está en 0, se suelta de
  // inmediato y nunca se guarda.
  const ackAction = tracker.resolveSubscribeAck('ticket:1', 'tenant:t1:ticket:1');
  assert.deepEqual(ackAction, { type: 'unsubscribe', key: 'ticket:1', canonicalScope: 'tenant:t1:ticket:1' });
  assert.equal(tracker.isJoined('ticket:1'), false);
});

test('two subscribers of the same scope do not step on each other', () => {
  const tracker = createScopeJoinTracker();
  tracker.acquire('map'); // equipment:list
  tracker.acquire('map'); // map:global
  assert.deepEqual(tracker.resolveSubscribeAck('map', 'tenant:t1:map'), { type: 'store', key: 'map', canonicalScope: 'tenant:t1:map' });

  // El primero se suelta: todavía queda demanda (el segundo), nada que desuscribir.
  assert.deepEqual(tracker.release('map'), { type: 'none' });
  assert.equal(tracker.isJoined('map'), true);

  // El segundo se suelta: ahora sí, nadie lo necesita.
  assert.deepEqual(tracker.release('map'), { type: 'unsubscribe', key: 'map', canonicalScope: 'tenant:t1:map' });
  assert.equal(tracker.isJoined('map'), false);
});

test('two subscribers, with the ack arriving late after the first already unmounted', () => {
  const tracker = createScopeJoinTracker();
  tracker.acquire('map');
  tracker.acquire('map');
  // El primero se va antes del ack: demanda baja de 2 a 1, nada que desuscribir.
  assert.deepEqual(tracker.release('map'), { type: 'none' });
  // El ack llega: todavía hay demanda (el segundo), se guarda.
  assert.deepEqual(tracker.resolveSubscribeAck('map', 'tenant:t1:map'), { type: 'store', key: 'map', canonicalScope: 'tenant:t1:map' });
  // El segundo se va: ahora sí se desuscribe.
  assert.deepEqual(tracker.release('map'), { type: 'unsubscribe', key: 'map', canonicalScope: 'tenant:t1:map' });
});

test('React StrictMode: mount, unmount, remount before the ack settles recovers correctly', () => {
  const tracker = createScopeJoinTracker();
  // Mount -> unmount, antes de que el ack original vuelva.
  tracker.acquire('ticket:1');
  assert.deepEqual(tracker.release('ticket:1'), { type: 'none' });
  // Remount inmediato (el patrón de StrictMode en dev): la demanda vuelve a 1.
  tracker.acquire('ticket:1');
  // El ack del primer `scope.subscribe` (duplicado, idempotente en el
  // worker vía `socket.join`) llega ahora: como hay demanda otra vez, se
  // guarda -- no se pierde la unión por el ciclo mount/unmount/remount.
  assert.deepEqual(tracker.resolveSubscribeAck('ticket:1', 'tenant:t1:ticket:1'), {
    type: 'store', key: 'ticket:1', canonicalScope: 'tenant:t1:ticket:1',
  });
  assert.equal(tracker.isJoined('ticket:1'), true);
  // El desmontaje final sí libera la room.
  assert.deepEqual(tracker.release('ticket:1'), { type: 'unsubscribe', key: 'ticket:1', canonicalScope: 'tenant:t1:ticket:1' });
});

test('reconnection: clearJoined forgets what was joined but keeps demand intact', () => {
  const tracker = createScopeJoinTracker();
  tracker.acquire('ticket:1');
  tracker.resolveSubscribeAck('ticket:1', 'tenant:t1:ticket:1');
  assert.equal(tracker.isJoined('ticket:1'), true);

  // Se cae la conexión y se va a resync: `startResync` limpia lo unido, pero
  // el componente sigue montado (la demanda no cambió).
  tracker.clearJoined();
  assert.equal(tracker.isJoined('ticket:1'), false);

  // El rejoin tras reconectar vuelve a pedir el scope porque ya no figura
  // unido, y como la demanda real sigue ahí, el ack se guarda de nuevo.
  assert.deepEqual(tracker.resolveSubscribeAck('ticket:1', 'tenant:t1:ticket:1'), {
    type: 'store', key: 'ticket:1', canonicalScope: 'tenant:t1:ticket:1',
  });
  // Y si el componente se desmonta después, todavía se libera correctamente
  // (la demanda sobrevivió al `clearJoined`, no quedó en un estado roto).
  assert.deepEqual(tracker.release('ticket:1'), { type: 'unsubscribe', key: 'ticket:1', canonicalScope: 'tenant:t1:ticket:1' });
});

test('full clear resets both what was joined and the demand count', () => {
  const tracker = createScopeJoinTracker();
  tracker.acquire('ticket:1');
  tracker.resolveSubscribeAck('ticket:1', 'tenant:t1:ticket:1');
  tracker.clear();
  assert.equal(tracker.isJoined('ticket:1'), false);
  // Tras un reset completo (revocación de sesión), un release sin un
  // acquire nuevo no debe reportar nada: la demanda también se olvidó.
  assert.deepEqual(tracker.release('ticket:1'), { type: 'none' });
});

test('release on a scope that was never acquired is a safe no-op', () => {
  const tracker = createScopeJoinTracker();
  assert.deepEqual(tracker.release('ticket:99'), { type: 'none' });
});
