import assert from 'node:assert/strict';
import test from 'node:test';
import { RealtimeClient } from '../src/renderer/lib/realtime';

const flush = () => new Promise(resolve => setImmediate(resolve));

test('no se confirma un ticket nuevo antes de que Inicio tenga un suscriptor', async () => {
  let deliver;
  const acks = [];
  const client = new RealtimeClient({
    onInvalidation: callback => { deliver = callback; return () => {}; },
    invoke: async (...args) => { if (args[0] === 'realtime.applied') acks.push(args); return []; },
  });
  const event = { eventId: 'created-1', queryKeys: ['tenant:T:tickets:list'] };
  deliver(event);
  await flush();
  assert.equal(acks.length, 0);
  const seen = [];
  client.subscribe('query-keys', frame => { seen.push(frame.eventId); });
  await flush();
  assert.deepEqual(seen, ['created-1']);
  assert.equal(acks.length, 1);
  client.cleanup();
});

test('una lectura fallida no confirma ni pierde la invalidación', async () => {
  let deliver, fail = true, acks = 0;
  const client = new RealtimeClient({
    onInvalidation: callback => { deliver = callback; return () => {}; },
    invoke: async operation => { if (operation === 'realtime.applied') acks++; return []; },
  });
  client.subscribe('query-keys', async () => { if (fail) throw new Error('offline'); });
  const frame = { eventId: 'created-2', queryKeys: ['tenant:T:tickets:list'] };
  deliver(frame);
  await flush();
  assert.equal(acks, 0);
  fail = false;
  deliver(frame);
  await flush();
  assert.equal(acks, 1);
  client.cleanup();
});

test('Inicio recupera el evento duradero que llegó antes de crear el bridge', async () => {
  let reads = 0;
  const client = new RealtimeClient({
    onInvalidation: () => () => {},
    invoke: async operation => operation === 'realtime.pending'
      ? [{ eventId: 'created-before-mount', queryKeys: ['tenant:T:tickets:list'] }] : undefined,
  });
  client.subscribe('query-keys', async () => { reads++; });
  await flush();
  assert.equal(reads, 1);
  client.cleanup();
});
