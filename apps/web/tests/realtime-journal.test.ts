import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';

// Minimal localStorage shim so the journal module (browser-only API) can run
// under `tsx --test` in Node, matching this repo's existing test style.
class MemoryStorage {
  private store = new Map<string, string>();
  getItem(key: string) {
    return this.store.has(key) ? this.store.get(key)! : null;
  }
  setItem(key: string, value: string) {
    this.store.set(key, value);
  }
  removeItem(key: string) {
    this.store.delete(key);
  }
  clear() {
    this.store.clear();
  }
}

(globalThis as any).window = { localStorage: new MemoryStorage() };

const require = createRequire(import.meta.url);
const {
  journalReceive,
  journalSetState,
  journalGet,
  journalPending,
  checkWatermark,
  advanceWatermark,
  clearJournal,
} = require('../src/lib/realtime/journal') as typeof import('../src/lib/realtime/journal');

function frame(overrides: Partial<any> = {}) {
  return {
    schemaVersion: 1,
    eventId: overrides.eventId ?? 'evt-1',
    type: overrides.type ?? 'ticket.updated',
    aggregate: overrides.aggregate ?? { type: 'ticket', id: '1', version: 1 },
    changeKinds: [],
    queryKeys: overrides.queryKeys ?? ['tenant:t1:tickets:list'],
    occurredAt: new Date().toISOString(),
  };
}

test('journalReceive inserts RECEIVED and dedupes once APPLIED', () => {
  (globalThis as any).window.localStorage.clear();
  const f = frame();
  const { entry, duplicate } = journalReceive(f);
  assert.equal(duplicate, false);
  assert.equal(entry.state, 'RECEIVED');

  journalSetState(f.eventId, 'PENDING');
  journalSetState(f.eventId, 'INVALIDATIONS_APPLIED');
  journalSetState(f.eventId, 'APPLIED');

  const second = journalReceive(f);
  assert.equal(second.duplicate, true);
  assert.equal(journalGet(f.eventId)?.state, 'APPLIED');
});

test('journalReceive reclaims a non-APPLIED entry as PENDING-eligible RECEIVED', () => {
  (globalThis as any).window.localStorage.clear();
  const f = frame({ eventId: 'evt-2' });
  journalReceive(f);
  journalSetState(f.eventId, 'PENDING');

  const reclaimed = journalReceive(f);
  assert.equal(reclaimed.duplicate, false);
  assert.equal(journalPending().length, 1);
});

test('checkWatermark advances on consecutive versions and flags gaps', () => {
  (globalThis as any).window.localStorage.clear();
  const f1 = frame({ eventId: 'evt-3', aggregate: { type: 'ticket', id: '2', version: 1 } });
  assert.equal(checkWatermark(f1), 'advance');
  advanceWatermark(f1);

  const f2 = frame({ eventId: 'evt-4', aggregate: { type: 'ticket', id: '2', version: 2 } });
  assert.equal(checkWatermark(f2), 'advance');
  advanceWatermark(f2);

  const gapFrame = frame({ eventId: 'evt-5', aggregate: { type: 'ticket', id: '2', version: 5 } });
  assert.equal(checkWatermark(gapFrame), 'gap');

  const staleFrame = frame({ eventId: 'evt-6', aggregate: { type: 'ticket', id: '2', version: 1 } });
  assert.equal(checkWatermark(staleFrame), 'stale');
});

test('advanceWatermark never regresses on a stale version', () => {
  (globalThis as any).window.localStorage.clear();
  const f1 = frame({ eventId: 'evt-7', aggregate: { type: 'lab', id: '9', version: 3 } });
  advanceWatermark(f1);
  const stale = frame({ eventId: 'evt-8', aggregate: { type: 'lab', id: '9', version: 1 } });
  assert.equal(checkWatermark(stale), 'stale');
  advanceWatermark(stale);
  const advance = frame({ eventId: 'evt-9', aggregate: { type: 'lab', id: '9', version: 4 } });
  assert.equal(checkWatermark(advance), 'advance');
});

test('clearJournal wipes pending entries', () => {
  (globalThis as any).window.localStorage.clear();
  journalReceive(frame({ eventId: 'evt-10' }));
  assert.equal(journalPending().length, 1);
  clearJournal();
  assert.equal(journalPending().length, 0);
});
