import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { publicarTicketMutado } = require('../src/lib/realtime/ticket-events') as typeof import('../src/lib/realtime/ticket-events');

function fakeClient() {
  const calls: Array<{ channel: string; data: any }> = [];
  return {
    calls,
    publish(channel: string, data: any) {
      calls.push({ channel, data });
    },
  };
}

test('publishes tickets-updated after a successful mutation', () => {
  const client = fakeClient();
  const published = publicarTicketMutado(true, 42, ['commented'], client);
  assert.equal(published, true);
  assert.equal(client.calls.length, 1);
  assert.equal(client.calls[0].channel, 'tickets-updated');
  assert.equal(client.calls[0].data.ticketId, 42);
  assert.deepEqual(client.calls[0].data.changeKinds, ['commented']);
  assert.equal(typeof client.calls[0].data.timestamp, 'number');
});

test('does not publish anything when the mutation failed', () => {
  const client = fakeClient();
  const published = publicarTicketMutado(false, 42, ['commented'], client);
  assert.equal(published, false);
  assert.equal(client.calls.length, 0);
});

test('a publish that throws is swallowed and reported as not published', () => {
  const client = { publish() { throw new Error('canal cerrado'); } };
  const published = publicarTicketMutado(true, 1, ['updated'], client);
  assert.equal(published, false);
});

test('carries whatever changeKinds the caller passes, matching server vocabulary', () => {
  const client = fakeClient();
  publicarTicketMutado(true, 7, ['updated'], client);
  assert.deepEqual(client.calls[0].data.changeKinds, ['updated']);
});
