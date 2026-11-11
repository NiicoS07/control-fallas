const assert = require('node:assert/strict');
const test = require('node:test');
const { randomUUID, createHash } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
const { workerHarness, waitFor, sleep } = require('./helpers/worker-harness');

const sha = value => createHash('sha256').update(value).digest('hex');

test('an emission/reset failure keeps sibling writes inside the tick guard and shutdown scope', async t => {
  const db = new PrismaClient();
  const admin = new PrismaClient();
  const worker = await workerHarness(db);
  const suffix = randomUUID().replace(/-/g, '');
  const trigger = `emit_settlement_${suffix}`;
  const failId = `emit-failure-${suffix}`;
  const slowId = `emit-slow-${suffix}`;
  const ids = [failId, slowId];
  let siblingPending = false;
  let disconnectWhilePending = false;
  let running, stopping;
  const update = db.socketAcceptance.updateMany.bind(db.socketAcceptance);
  const disconnect = db.$disconnect.bind(db);
  db.socketAcceptance.updateMany = async args => {
    const slow = args.where.id === slowId && args.data.status === 'EMITTED';
    if (slow) siblingPending = true;
    try { return await update(args); }
    finally { if (slow) siblingPending = false; }
  };
  db.$disconnect = async () => { disconnectWhilePending ||= siblingPending; await disconnect(); };
  try {
    for (const eventId of ids) {
      const bytes = Buffer.from(JSON.stringify({ schemaVersion: 1, eventId }));
      await admin.socketAcceptance.create({ data: {
        id: eventId, eventId, destinationKey: `tenant:${suffix}:tickets`, orderingKey: eventId, schemaVersion: 1,
        requestBodyBytes: bytes, requestBodySha256: sha(bytes), eventFrameBytes: bytes, eventFrameSha256: sha(bytes),
      } });
    }
    // Only this test's two rows are affected. A fails both the EMITTED write
    // and its catch/reset; B remains in a real Postgres write for 2.5 s.
    await admin.$executeRawUnsafe(`CREATE FUNCTION "${trigger}"() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.id = '${failId}' AND NEW.status IN ('EMITTED', 'RECEIVED') THEN
          PERFORM pg_sleep(0.1);
          RAISE EXCEPTION 'forced emission and reset failure';
        END IF;
        IF NEW.id = '${slowId}' AND NEW.status = 'EMITTED' THEN
          PERFORM pg_sleep(2.5);
        END IF;
        RETURN NEW;
      END $$`);
    await admin.$executeRawUnsafe(`CREATE TRIGGER "${trigger}" BEFORE UPDATE ON socket_acceptances FOR EACH ROW EXECUTE FUNCTION "${trigger}"()`);
    let tickReturned = false;
    const start = performance.now();
    running = worker.fire().then(() => { tickReturned = true; });
    await waitFor(() => siblingPending, 'slow sibling write did not start');
    await sleep(400);
    const observed = { tickReturned, siblingPending, guardActive: Boolean(worker.inFlight()) };
    const skipped = worker.metrics.ticksSkipped;
    await worker.fire();
    const skippedDelta = worker.metrics.ticksSkipped - skipped;
    stopping = worker.stop();
    await Promise.allSettled([running, stopping]);
    await waitFor(() => !siblingPending, 'sibling write did not settle');
    const rows = await admin.socketAcceptance.findMany({ where: { id: { in: ids } } });
    t.diagnostic(JSON.stringify({ ...observed, skippedDelta, disconnectWhilePending, elapsedMs: Math.round(performance.now() - start) }));
    assert.equal(observed.siblingPending, true, 'the assertion must run while the real delayed write is active');
    assert.equal(observed.tickReturned, false, 'a rejected row must not let the tick return before its sibling settles');
    assert.equal(observed.guardActive, true, 'the guard must stay held until all rows settle');
    assert.equal(skippedDelta, 1, 'the next tick must be skipped while the sibling write is pending');
    assert.equal(disconnectWhilePending, false, 'shutdown must not disconnect Prisma with emission work pending');
    assert.equal(rows.find(row => row.id === slowId).status, 'EMITTED');
    assert.ok(worker.logs.some(args => String(args[0]).includes('realtime loop unavailable')), 'the batch failure must still reach the tick error handler');
  } finally {
    await Promise.allSettled([running, stopping]);
    await waitFor(() => !siblingPending, 'test sibling did not settle during cleanup');
    await admin.$executeRawUnsafe(`DROP TRIGGER IF EXISTS "${trigger}" ON socket_acceptances`);
    await admin.$executeRawUnsafe(`DROP FUNCTION IF EXISTS "${trigger}"()`);
    await admin.socketAcceptance.deleteMany({ where: { id: { in: ids } } });
    await worker.stop();
    await admin.$disconnect();
  }
});
