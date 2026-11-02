import assert from 'node:assert/strict';
import test from 'node:test';
import { newUuid } from '../src/lib/uuid';

const V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

test('newUuid devuelve un UUID v4 valido y distinto cada vez', () => {
  const a = newUuid();
  assert.match(a, V4);
  assert.notEqual(a, newUuid());
});

test('sin crypto.randomUUID (contexto no seguro, p. ej. http://IP-de-la-LAN) sigue funcionando', () => {
  const original = globalThis.crypto.randomUUID;
  // @ts-expect-error simula un navegador en contexto no seguro
  globalThis.crypto.randomUUID = undefined;
  try {
    const ids = new Set(Array.from({ length: 50 }, () => newUuid()));
    assert.equal(ids.size, 50);
    for (const id of ids) assert.match(id, V4);
  } finally {
    globalThis.crypto.randomUUID = original;
  }
});
