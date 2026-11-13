import assert from 'node:assert/strict';
import test from 'node:test';
import { inicialesTomadoPor } from '../src/lib/tickets/tomado-por';

test('iniciales del soporte', () => {
  assert.equal(inicialesTomadoPor('María José Pérez'), 'MJ');
  assert.equal(inicialesTomadoPor(''), '—');
  assert.equal(inicialesTomadoPor('soporte.dos@example.com'), 'SD');
});
