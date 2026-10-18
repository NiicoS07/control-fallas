import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { tipoRefetchParaEvento } = require('../src/lib/tickets/realtime-refetch') as typeof import('../src/lib/tickets/realtime-refetch');

test('a socket frame with only "commented" asks for comments only', () => {
  assert.equal(tipoRefetchParaEvento({ frame: { changeKinds: ['commented'] } }), 'comentarios');
});

test('a broadcast event with only "commented" at the top level asks for comments only', () => {
  assert.equal(tipoRefetchParaEvento({ ticketId: 1, changeKinds: ['commented'] }), 'comentarios');
});

for (const kind of ['status', 'assigned', 'closed', 'reopened', 'cancelled', 'released', 'created', 'updated', 'algo-desconocido']) {
  test(`a socket frame with changeKind "${kind}" asks for the full detail`, () => {
    assert.equal(tipoRefetchParaEvento({ frame: { changeKinds: [kind] } }), 'completo');
  });
}

test('mixed changeKinds (commented + something else) asks for the full detail', () => {
  assert.equal(tipoRefetchParaEvento({ frame: { changeKinds: ['commented', 'status'] } }), 'completo');
});

test('a resync event (no changeKinds at all) asks for the full detail', () => {
  assert.equal(tipoRefetchParaEvento({ resync: true, queryKey: 'tenant:t1:tickets:detail:1' }), 'completo');
});

test('a dirtyAll event (no changeKinds at all) asks for the full detail', () => {
  assert.equal(tipoRefetchParaEvento({ dirtyAll: true, channel: 'tenant:t1:tickets:detail:1' }), 'completo');
});

test('an empty changeKinds array asks for the full detail', () => {
  assert.equal(tipoRefetchParaEvento({ frame: { changeKinds: [] } }), 'completo');
});

test('null, undefined or a bare object all ask for the full detail', () => {
  assert.equal(tipoRefetchParaEvento(null), 'completo');
  assert.equal(tipoRefetchParaEvento(undefined), 'completo');
  assert.equal(tipoRefetchParaEvento({}), 'completo');
});
