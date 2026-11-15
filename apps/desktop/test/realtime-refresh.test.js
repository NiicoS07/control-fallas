import assert from 'node:assert/strict';
import test from 'node:test';
import { invalidatedDatasets, createRefreshQueue, dataIsStale, staleRefreshDue } from '../src/renderer/lib/realtimeRefresh';

const flush = () => new Promise(resolve => setImmediate(resolve));
test('solo se recarga el dataset invalidado, incluido un ticket nuevo', () => {
  assert.deepEqual(invalidatedDatasets({ queryKeys: ['tenant:T:equipment:list'] }, 4), { lab: true, tickets: false });
  assert.deepEqual(invalidatedDatasets({ queryKeys: ['tenant:T:tickets:list'] }, 4), { lab: false, tickets: true });
  assert.deepEqual(invalidatedDatasets({ queryKeys: ['tenant:T:lab:40:layout'] }, 4), { lab: false, tickets: false });
  assert.deepEqual(invalidatedDatasets({ gapDetected: true }, 4), { lab: true, tickets: true });
  assert.equal(dataIsStale(1000, 120999), false);
  assert.equal(dataIsStale(1000, 121000), true);
  assert.equal(staleRefreshDue(0, 120000, 121000), false);
  assert.equal(staleRefreshDue(0, 90000, 121000), true);
});

test('los eventos durante una carga se agrupan y esperan una lectura final', async () => {
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  const calls = [];
  const queue = createRefreshQueue(async silent => {
    calls.push(silent);
    if (calls.length === 1) await pending;
  });
  const first = queue.request(false);
  await flush();
  const second = queue.request(true);
  const third = queue.request(true);
  release();
  await Promise.all([first, second, third]);
  assert.deepEqual(calls, [false, true]);
});
