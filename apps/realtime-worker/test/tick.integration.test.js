const assert = require('node:assert/strict');
const test = require('node:test');
const { spawn } = require('node:child_process');
const path = require('node:path');
const { PrismaClient } = require('@prisma/client');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const { encode } = require('next-auth/jwt');
const { io } = require('socket.io-client');
const { workerHarness, emptyPrisma, deferred, waitFor, sleep } = require('./helpers/worker-harness');

test('slow ticks never overlap, discard missed intervals and recover after errors', async () => {
  const db = emptyPrisma();
  const worker = await workerHarness(db);
  const gate = deferred();
  let active = 0, maxActive = 0, starts = 0;
  db.$queryRaw = async () => { starts++; active++; maxActive = Math.max(maxActive, active); await gate.promise; };
  db.socketNonce.deleteMany = async () => { active--; };
  try {
    const first = worker.fire();
    // The slow dependency stays active across two 1 s scheduler intervals.
    await sleep(1050); worker.fire();
    await sleep(1050); worker.fire();
    gate.resolve();
    await first;
    await waitFor(() => active === 0, 'ticks did not finish');
    assert.equal(maxActive, 1, 'active ticks must never exceed one');
    assert.equal(starts, 1, 'missed ticks must not form a deferred queue');
    assert.equal(worker.metrics.ticksSkipped, 2);
    assert.equal(worker.logs.filter(args => String(args[0]).includes('tick skipped')).length, 1, 'skip logs must be sampled');
    await worker.fire();
    assert.equal(starts, 2);
    db.$queryRaw = async () => { throw new Error('slow dependency failed'); };
    await worker.fire();
    db.$queryRaw = async () => { starts++; active++; };
    await worker.fire();
    assert.equal(starts, 3, 'a failed tick must release the guard');
  } finally { gate.resolve(); await worker.stop(); }
});

test('SIGTERM during an active tick waits before disconnecting Prisma and clears the scheduler', async () => {
  const db = emptyPrisma();
  const worker = await workerHarness(db);
  const gate = deferred();
  const finishing = deferred();
  const finishGate = deferred();
  let finished = false, disconnected = false, disconnectedTooSoon = false, starts = 0;
  db.$queryRaw = async () => { starts++; await gate.promise; };
  db.socketNonce.deleteMany = async () => { finishing.resolve(); await finishGate.promise; finished = true; };
  db.$disconnect = async () => { disconnectedTooSoon = !finished; disconnected = true; };
  const running = worker.fire();
  try {
    worker.signal('SIGTERM');
    await sleep(50);
    const earlyDisconnect = disconnected;
    gate.resolve();
    await finishing.promise;
    assert.equal(earlyDisconnect, false, 'Prisma must stay connected until the active tick completes');
    assert.equal((await fetch(`${worker.base}/readyz`)).status, 503, 'finishing a tick must not restore readiness after SIGTERM');
    finishGate.resolve();
    await running;
    await waitFor(() => disconnected, 'shutdown did not disconnect Prisma');
    assert.equal(disconnectedTooSoon, false);
    assert.equal(worker.intervals.size, 0);
    assert.equal(worker.httpServer.listening, false);
    await worker.fire();
    assert.equal(starts, 1, 'closed worker must not start another tick');
    assert.equal((await worker.stop()), undefined, 'close is idempotent');
  } finally { gate.resolve(); finishGate.resolve(); await running; await worker.stop(); }
});

test('a real SIGTERM process waits for its slow database tick and exits without live timers', async () => {
  const child = spawn(process.execPath, ['--require', path.resolve(__dirname, 'helpers/slow-tick.cjs'), 'src/index.js'], {
    env: { ...process.env, WS_PORT: '0', NEXTAUTH_SECRET: randomUUID(), CF_INTERNAL_EVENT_KEYS: `test:${randomUUID()}` },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '', stderr = '';
  child.stdout.on('data', chunk => { stdout += chunk; });
  child.stderr.on('data', chunk => { stderr += chunk; });
  const exited = once(child, 'exit');
  try {
    await waitFor(() => stdout.includes('slow tick started'), 'slow process did not start');
    child.kill('SIGTERM');
    await waitFor(() => child.exitCode !== null, `process did not exit: ${stderr}`);
    const [code, signal] = await exited;
    assert.equal(code, 0);
    assert.equal(signal, null);
    assert.ok(stdout.includes('slow tick finished'), 'shutdown exited before the in-flight database work finished');
  } finally {
    if (child.exitCode === null) { child.kill('SIGKILL'); await exited; }
  }
});

for (const table of ['sessionRevocation', 'principalRevocation', 'tenantRevocation']) {
  test(`${table}: concurrent stale reads fan out exactly once to a real Socket.IO client`, async () => {
    const db = new PrismaClient();
    const worker = await workerHarness(db);
    const suffix = randomUUID();
    const tenant = await db.tenant.create({ data: { slug: `claim-${suffix}`, nombre: 'Claim', status: 'ACTIVE' } });
    const user = await db.usuario.create({ data: { tenantId: tenant.id, email: `${suffix}@example.test`, rut: suffix, nombre: 'Claim', telefono: '0', rol: 'ADMIN', accountState: 'ACTIVE', emailVerificado: true } });
    const sessionId = `session-${suffix}`;
    const token = await encode({ secret: worker.env.NEXTAUTH_SECRET, token: { id: user.id, sessionId, principalKind: 'USER', authEpoch: user.authEpoch, tenantAccessEpoch: tenant.accessEpoch } });
    const socket = io(worker.base, { transports: ['websocket'], reconnection: false, auth: { token } });
    const findMany = db[table].findMany.bind(db[table]);
    try {
      await once(socket, 'connect');
      let events = 0;
      socket.on('session.revoked', (_frame, ack) => { events++; setTimeout(ack, 100); });
      const row = await db[table].create({ data: table === 'tenantRevocation'
        ? { tenantId: tenant.id, accessEpoch: 1, reason: 'TENANT_SUSPENDED' }
        : { tenantId: tenant.id, principalKind: 'USER', principalId: user.id, authEpoch: user.authEpoch, reason: 'LOGOUT', ...(table === 'sessionRevocation' ? { sessionId } : {}) } });
      // Force both callers to observe the SAME PENDING snapshot before either
      // is allowed to claim. Prisma and its CAS updates remain real.
      let readers = 0;
      const barrier = deferred();
      db[table].findMany = async args => {
        const rows = await findMany(args);
        if (++readers === 2) barrier.resolve();
        await barrier.promise;
        return rows;
      };
      const revoke = table === 'tenantRevocation' ? worker.revokeTenants : worker.revoke;
      await Promise.all([revoke(), revoke()]);
      await sleep(50);
      const final = await db[table].findUniqueOrThrow({ where: { controlId: row.controlId } });
      assert.equal(events, 1, 'session.revoked must be emitted once');
      assert.equal(final.status, 'PROCESSED');
      assert.equal(final.attempts, 1, 'only one claimant may process this row');
      assert.equal(await db.socketRevocationResult.count({ where: { controlId: row.controlId } }), 1);
      const result = await db.socketRevocationResult.findFirst({ where: { controlId: row.controlId } });
      assert.ok(result.ackedAt && result.disconnectedAt);
    } finally { db[table].findMany = findMany; socket.close(); await worker.stop(); }
  });
}

test('delivery dispatch claim is atomic across concurrent owners and preserves a live PROCESSING lease', async () => {
  const db = new PrismaClient();
  const worker = await workerHarness(db);
  try {
    const suffix = randomUUID();
    const tenant = await db.tenant.create({ data: { slug: `delivery-${suffix}`, nombre: 'Delivery', status: 'ACTIVE' } });
    const event = await db.domainEvent.create({ data: { eventId: suffix, tenantId: tenant.id, correlationId: suffix, type: 'TicketChanged', aggregateType: 'TICKET', aggregateId: suffix, aggregateVersion: 1, actorKind: 'USER', actorId: 'test', changeKinds: [], beforeScopes: [], afterScopes: [], queryKeys: [], occurredAt: new Date(), payload: {} } });
    const delivery = await db.eventDelivery.create({ data: { eventId: event.eventId, tenantId: tenant.id, sink: 'SOCKET', destinationKey: `tenant:${tenant.id}:tickets`, orderingKey: suffix } });
    const claims = await Promise.all(['a', 'b'].map(owner => worker.claimDeliveries('SOCKET', owner, 15000, 25)));
    assert.equal(claims.flat().filter(row => row.id === delivery.id).length, 1);
    const again = await worker.claimDeliveries('SOCKET', 'c', 15000, 25);
    assert.equal(again.filter(row => row.id === delivery.id).length, 0);
    assert.equal((await db.eventDelivery.findUniqueOrThrow({ where: { id: delivery.id } })).attempts, 1);
  } finally { await worker.stop(); }
});

test('concurrent dispatchers deliver one frame to a real Socket.IO client', async () => {
  const db = new PrismaClient();
  const worker = await workerHarness(db);
  const suffix = randomUUID();
  try {
    const tenant = await db.tenant.create({ data: { slug: `dispatch-race-${suffix}`, nombre: 'Dispatch race', status: 'ACTIVE' } });
    const user = await db.usuario.create({ data: { tenantId: tenant.id, email: `${suffix}@example.test`, rut: suffix, nombre: 'Dispatch', telefono: '0', rol: 'ADMIN', accountState: 'ACTIVE', emailVerificado: true } });
    const token = await encode({ secret: worker.env.NEXTAUTH_SECRET, token: { id: user.id, sessionId: suffix, principalKind: 'USER', authEpoch: user.authEpoch, tenantAccessEpoch: tenant.accessEpoch } });
    const socket = io(worker.base, { transports: ['websocket'], reconnection: false, auth: { token } });
    try {
      await once(socket, 'connect');
      const destinationKey = `tenant:${tenant.id}:user:${user.id}`;
      await db.domainEvent.create({ data: { eventId: suffix, tenantId: tenant.id, correlationId: suffix, type: 'TicketChanged', aggregateType: 'TICKET', aggregateId: suffix, aggregateVersion: 1, actorKind: 'USER', actorId: user.id, changeKinds: [], beforeScopes: [], afterScopes: [], queryKeys: [], occurredAt: new Date(), payload: {} } });
      const delivery = await db.eventDelivery.create({ data: { eventId: suffix, tenantId: tenant.id, sink: 'SOCKET', destinationKey, orderingKey: suffix } });
      worker.replace('fetch', (_url, options) => fetch(`${worker.base}/internal/events`, options));
      let frames = 0;
      socket.on('domain.event', () => { frames++; });
      await Promise.all([worker.dispatchOutbox('SOCKET'), worker.dispatchOutbox('SOCKET')]);
      await worker.emitBatch();
      await waitFor(() => frames > 0, 'dispatch did not emit a frame');
      await sleep(50);
      assert.equal(frames, 1);
      const final = await db.eventDelivery.findUniqueOrThrow({ where: { id: delivery.id } });
      assert.equal(final.status, 'DELIVERED');
      assert.equal(final.attempts, 1);
      assert.equal(await db.socketAcceptance.count({ where: { eventId: suffix, status: 'EMITTED', attempts: 1 } }), 1);
    } finally { socket.close(); }
  } finally { await worker.stop(); }
});

test('a pending revocation precedes a 500-delivery burst, and draining stops at its time budget', async () => {
  const db = new PrismaClient();
  const worker = await workerHarness(db);
  const suffix = randomUUID();
  try {
    const tenant = await db.tenant.create({ data: { slug: `burst-${suffix}`, nombre: 'Burst', status: 'ACTIVE' } });
    const user = await db.usuario.create({ data: { tenantId: tenant.id, email: `${suffix}@example.test`, rut: suffix, nombre: 'Burst', telefono: '0', rol: 'ADMIN', accountState: 'ACTIVE', emailVerificado: true } });
    const sessionId = `burst-${suffix}`;
    const token = await encode({ secret: worker.env.NEXTAUTH_SECRET, token: { id: user.id, sessionId, principalKind: 'USER', authEpoch: user.authEpoch, tenantAccessEpoch: tenant.accessEpoch } });
    const socket = io(worker.base, { transports: ['websocket'], reconnection: false, auth: { token } });
    await once(socket, 'connect');
    try {
      const events = Array.from({ length: 500 }, (_, i) => ({ eventId: `${suffix}-${i}`, tenantId: tenant.id, correlationId: suffix, type: 'TicketChanged', aggregateType: 'TICKET', aggregateId: suffix, aggregateVersion: i + 1, actorKind: 'USER', actorId: user.id, changeKinds: [], beforeScopes: [], afterScopes: [], queryKeys: [], occurredAt: new Date(), payload: {} }));
      await db.domainEvent.createMany({ data: events });
      await db.eventDelivery.createMany({ data: events.map(event => ({ eventId: event.eventId, tenantId: tenant.id, sink: 'SOCKET', destinationKey: `tenant:${tenant.id}:tickets`, orderingKey: suffix })) });
      await db.sessionRevocation.create({ data: { tenantId: tenant.id, principalKind: 'USER', principalId: user.id, authEpoch: user.authEpoch, sessionId, reason: 'LOGOUT' } });
      let dispatchCalls = 0, callsAtRevocation;
      socket.on('session.revoked', (_frame, ack) => { callsAtRevocation = dispatchCalls; ack(); });
      // Model an expensive socket dispatch while keeping the real backlog,
      // revocation journal, Socket.IO event and ack in the regression test.
      worker.replace('dispatchOutbox', async () => { dispatchCalls++; await sleep(150); return 1; });
      worker.replace('emitBatch', async () => 0);
      const start = performance.now();
      const running = worker.fire();
      await once(socket, 'disconnect');
      const revocationMs = performance.now() - start;
      await running;
      assert.ok(callsAtRevocation <= 1, 'revocations must be scheduled before sustained socket draining');
      assert.ok(revocationMs < 600, `revocation was delayed ${revocationMs} ms`);
      assert.ok(dispatchCalls <= 4, `drain started ${dispatchCalls} slow operations past its budget`);
      assert.ok(performance.now() - start < 1000, 'socket burst exceeded a tick interval');
      assert.equal(await db.eventDelivery.count({ where: { tenantId: tenant.id, status: 'PENDING' } }), 500);
    } finally { socket.close(); }
  } finally { await worker.stop(); }
});
