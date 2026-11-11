const assert = require('node:assert/strict');
const test = require('node:test');
const { once } = require('node:events');
const { spawn } = require('node:child_process');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
const { workerHarness, waitFor, sleep } = require('./helpers/worker-harness');
const { fixture, connect, deliveries, measureDrain } = require('./helpers/load-probe');

async function stop(worker, sockets) {
  // A failed pre-fix repro must not spend 50 x 2 s in its old sequential
  // teardown. Only after assertions: settle any future obsolete server emits.
  for (const socket of worker.io.sockets.sockets.values()) {
    socket.timeout = () => ({ emit: (_name, _frame, callback) => callback(new Error('test teardown')) });
  }
  for (const socket of sockets) socket.close();
  await worker.stop();
}
async function sessionRevocation(db, f, sessionId) {
  return db.sessionRevocation.create({ data: { tenantId: f.tenant.id, principalKind: 'USER', principalId: f.user.id, authEpoch: f.user.authEpoch, sessionId, reason: 'LOGOUT' } });
}

test('50 unacked sockets cannot delay a new tenant or another user revocation', async t => {
  const db = new PrismaClient();
  const worker = await workerHarness(db, { automatic: true });
  const sockets = [];
  const seen = new Map();
  const observe = (socket, ack) => socket.on('session.revoked', (frame, reply) => {
    const key = `${socket.id}:${frame.controlId}`;
    seen.set(key, (seen.get(key) || 0) + 1);
    if (ack) reply();
  });
  try {
    const [first, other, tenant] = await Promise.all(['No ack', 'Other user', 'Other tenant'].map(name => fixture(db, worker, name)));
    const crowd = await Promise.all(Array.from({ length: 50 }, () => connect(worker, first)));
    for (const { socket } of crowd) { sockets.push(socket); observe(socket, false); }
    const target = await connect(worker, other); sockets.push(target.socket); observe(target.socket, true);
    const tenantTarget = await connect(worker, tenant); sockets.push(tenantTarget.socket); observe(tenantTarget.socket, true);
    let firstObserved = false;
    crowd[0].socket.once('session.revoked', () => { firstObserved = true; });
    await db.principalRevocation.create({ data: { tenantId: first.tenant.id, principalKind: 'USER', principalId: first.user.id, authEpoch: first.user.authEpoch, reason: 'PASSWORD_CHANGED' } });
    await waitFor(() => firstObserved, 'first fan-out did not begin');
    // These rows are created DURING the unacked fan-out, not before its scan.
    const start = performance.now();
    let userAt, tenantAt;
    target.socket.once('session.revoked', () => { userAt = performance.now() - start; });
    tenantTarget.socket.once('session.revoked', () => { tenantAt = performance.now() - start; });
    await sessionRevocation(db, other, target.sessionId);
    await db.tenantRevocation.create({ data: { tenantId: tenant.tenant.id, accessEpoch: 1, reason: 'TENANT_SUSPENDED' } });
    await waitFor(() => userAt !== undefined && tenantAt !== undefined, 'new controls blocked behind 50 unacked sockets', 3800);
    assert.ok(userAt < 4000 && tenantAt < 4000);
    await waitFor(() => crowd.every(({ socket }) => !socket.connected), 'parallel acknowledgement deadline did not disconnect every target', 3000);
    assert.equal([...seen.values()].filter(n => n !== 1).length, 0, 'no control may be emitted twice to the same socket');
    assert.equal(seen.size, 52);
    t.diagnostic(JSON.stringify({ userMs: Math.round(userAt), tenantMs: Math.round(tenantAt), crowd: crowd.length, skipped: worker.metrics.ticksSkipped }));
  } finally { await stop(worker, sockets); }
});

test('a new session is revoked within two seconds while three old sockets retain acks', async t => {
  const db = new PrismaClient();
  const worker = await workerHarness(db, { automatic: true });
  const sockets = [];
  try {
    const f = await fixture(db, worker, 'Late session');
    const old = await Promise.all(Array.from({ length: 3 }, () => connect(worker, f)));
    sockets.push(...old.map(client => client.socket));
    let started = false;
    for (const { socket } of old) socket.on('session.revoked', () => { started = true; });
    await db.principalRevocation.create({ data: { tenantId: f.tenant.id, principalKind: 'USER', principalId: f.user.id, authEpoch: f.user.authEpoch, reason: 'PASSWORD_CHANGED' } });
    await waitFor(() => started, 'old session fan-out did not begin');
    const fresh = await connect(worker, f); sockets.push(fresh.socket);
    let arrived;
    let frames = 0;
    const start = performance.now();
    fresh.socket.on('session.revoked', (_frame, ack) => { frames++; arrived = performance.now() - start; ack(); });
    await sessionRevocation(db, f, fresh.sessionId);
    await waitFor(() => arrived !== undefined, 'fresh session waited for old acknowledgement fan-out', 1900);
    assert.ok(arrived < 2000);
    assert.equal(frames, 1);
    t.diagnostic(JSON.stringify({ freshSessionMs: Math.round(arrived), oldSockets: old.length }));
  } finally { await stop(worker, sockets); }
});

test('a 610 ms DomainEvent read defers without burning attempts or dead-lettering its FIFO group', async t => {
  const db = new PrismaClient();
  // A delivery outside this test's FIFO group already exists when the entry
  // point fires its initial tick. It must use real HTTP from the outset.
  const foreign = await fixture(db, null, 'Foreign pending');
  const [foreignEvent] = await deliveries(db, foreign, 1);
  const worker = await workerHarness(db);
  const retriesBefore = worker.metrics.dispatchRetries;
  const deadLettersBefore = worker.metrics.dispatchDeadLetter;
  const f = await fixture(db, worker, 'Budget');
  const originalUnique = db.domainEvent.findUnique.bind(db.domainEvent);
  const originalMany = db.domainEvent.findMany.bind(db.domainEvent);
  try {
    const foreignRow = await db.eventDelivery.findFirstOrThrow({ where: { eventId: foreignEvent.eventId } });
    assert.equal(foreignRow.status, 'DELIVERED', 'the initial harness tick must route its self-POST to the listening server');
    assert.equal(foreignRow.attempts, 1, 'an unrelated startup delivery must not consume a spurious retry');
    assert.equal(foreignRow.lastError, null);
    const events = await deliveries(db, f, 2, 'same');
    const ids = events.map(event => event.eventId);
    db.domainEvent.findUnique = async args => { await db.$queryRawUnsafe('SELECT pg_sleep(0.61)::text'); return originalUnique(args); };
    db.domainEvent.findMany = async args => { await db.$queryRawUnsafe('SELECT pg_sleep(0.61)::text'); return originalMany(args); };
    worker.replace('fetch', (_url, options) => fetch(`${worker.base}/internal/events`, options));
    for (let i = 0; i < 8; i++) {
      await worker.dispatchOutbox('SOCKET', performance.now() + 600);
      const rows = await db.eventDelivery.findMany({ where: { eventId: { in: ids } }, orderBy: { eventId: 'asc' } });
      t.diagnostic(JSON.stringify({ pass: i + 1, rows: rows.map(row => ({ status: row.status, attempts: row.attempts })) }));
      if (rows.every(row => row.status === 'DELIVERED')) break;
      // Accelerate the old retry/backoff only in the pre-fix repro. Scheduling
      // deferrals in the fixed worker already remain immediately available.
      await db.eventDelivery.updateMany({ where: { eventId: { in: ids }, status: 'PENDING' }, data: { availableAt: new Date(0) } });
    }
    const rows = await db.eventDelivery.findMany({ where: { eventId: { in: ids } } });
    assert.deepEqual(rows.map(row => row.status), ['DELIVERED', 'DELIVERED']);
    assert.deepEqual(rows.map(row => row.attempts), [1, 1]);
    assert.ok(rows.every(row => row.lastError === null));
    assert.equal(worker.metrics.dispatchRetries - retriesBefore, 0);
    assert.equal(worker.metrics.dispatchDeadLetter - deadLettersBefore, 0);
    assert.equal(await db.socketAcceptance.count({ where: { eventId: { in: ids } } }), 2);
  } finally { db.domainEvent.findUnique = originalUnique; db.domainEvent.findMany = originalMany; await worker.stop(); }
});

test('500 independent deliveries drain within eight ticks without delivery retries', async t => {
  const db = new PrismaClient();
  const worker = await workerHarness(db);
  try {
    const result = await measureDrain(db, worker, { diagnostic: value => t.diagnostic(JSON.stringify(value)) });
    t.diagnostic(JSON.stringify(result));
    assert.equal(result.received, 500);
    assert.equal(result.remaining, 0);
    // Base needs 3 batches of 8 x 25. Allow up to 8 ticks for shared-runner
    // variance, while rejecting the 24-tick one-row drain regression.
    assert.ok(result.ticks <= 8, `500 independent deliveries took ${result.ticks} ticks`);
    assert.equal(result.retries, 0);
  } finally { await worker.stop(); }
});

test('shutdown deadline forces a stuck process to exit and explains the configured limit', async () => {
  const child = spawn(process.execPath, ['--require', path.resolve(__dirname, 'helpers/stuck-tick.cjs'), 'src/index.js'], {
    env: { ...process.env, WS_PORT: '0', CF_WORKER_SHUTDOWN_TIMEOUT_MS: '100', NEXTAUTH_SECRET: randomUUID(), CF_INTERNAL_EVENT_KEYS: `test:${randomUUID()}` }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '', stderr = '';
  child.stdout.on('data', chunk => { stdout += chunk; });
  child.stderr.on('data', chunk => { stderr += chunk; });
  const exited = once(child, 'exit');
  try {
    await waitFor(() => stdout.includes('stuck tick started'), 'stuck process not started');
    child.kill('SIGTERM');
    await waitFor(() => child.exitCode !== null, 'shutdown timeout did not stop the process', 1500);
    const [code] = await exited;
    assert.equal(code, 1);
    assert.match(stderr, /shutdown deadline exceeded \(100 ms\)/);
  } finally { if (child.exitCode === null) { child.kill('SIGKILL'); await exited; } }
});
