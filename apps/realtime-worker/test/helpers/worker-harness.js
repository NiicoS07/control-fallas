// Load the unmodified entry point in an isolated global context. Signals,
// scheduling, Prisma and the self-POST address are injected; HTTP/Socket.IO stay real.
// This also runs against the pre-fix entry point in the regression copy.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const { EventEmitter, once } = require('node:events');
const { randomBytes } = require('node:crypto');

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function waitFor(predicate, label, timeout = 5000) {
  const start = Date.now();
  while (!await predicate()) {
    if (Date.now() - start > timeout) throw new Error(label);
    await sleep(10);
  }
}
function deferred() {
  let resolve;
  const promise = new Promise(r => { resolve = r; });
  return { promise, resolve };
}
function emptyPrisma() {
  return {
    $queryRaw: async () => [], $queryRawUnsafe: async () => [], $disconnect: async () => {},
    realtimeConfig: { upsert: async () => ({ mode: 'socket', effectiveAt: new Date(0) }) },
    sessionRevocation: { findMany: async () => [] }, principalRevocation: { findMany: async () => [] },
    tenantRevocation: { findMany: async () => [] },
    eventDelivery: { updateMany: async () => ({ count: 0 }), count: async () => 0, groupBy: async () => [] },
    socketNonce: { deleteMany: async () => ({ count: 0 }) },
  };
}
async function workerHarness(prisma = emptyPrisma(), { automatic = false, env: overrides = {} } = {}) {
  const filename = path.resolve(__dirname, '../../src/index.js');
  const requireFromWorker = createRequire(filename);
  const signals = new EventEmitter();
  const intervals = new Set();
  const logs = [];
  const env = { ...process.env, WS_PORT: '0', NEXTAUTH_SECRET: randomBytes(32).toString('hex'), CF_INTERNAL_EVENT_KEYS: `test:${randomBytes(32).toString('hex')}`, ...overrides };
  let tickTimer;
  const transportReady = deferred();
  const context = vm.createContext({
    require: name => name === '@prisma/client' ? { PrismaClient: function () { return prisma; } }
      : name === 'dotenv' ? { config() {} } : requireFromWorker(name),
    process: { env, on: signals.on.bind(signals), exit: code => logs.push(['exit', code]) },
    console: { log: (...args) => logs.push(args), warn: (...args) => logs.push(args), error: (...args) => logs.push(args) },
    Buffer, URL, AbortController, performance,
    // Installed before evaluating the entry point: its initial tick may claim
    // pre-existing deliveries before workerHarness() returns to the caller.
    fetch: async (_url, options) => fetch(`${await transportReady.promise}/internal/events`, options),
    setTimeout, clearTimeout,
    setInterval: (fn, ms) => {
      const timer = automatic ? setInterval(fn, ms) : { unref() {} };
      timer.fn = fn; timer.ms = ms;
      intervals.add(timer);
      if (ms === 1000) tickTimer = timer;
      return timer;
    },
    clearInterval: timer => { clearInterval(timer); intervals.delete(timer); },
  });
  const startup = deferred();
  const cleanup = prisma.socketNonce.deleteMany;
  prisma.socketNonce.deleteMany = async (...args) => {
    const result = await cleanup(...args);
    startup.resolve();
    return result;
  };
  vm.runInContext(fs.readFileSync(filename, 'utf8') + `\n;globalThis.workerTest = {
    tick, revoke, revokeTenants, claimDeliveries, dispatchOutbox, drainSocketQueue, emitBatch,
    io, httpServer, metrics, prisma,
    pollRevocations: typeof pollRevocations === 'function' ? pollRevocations : null,
    close: typeof close === 'function' ? close : null,
    inFlight: () => typeof tickInFlight === 'undefined' ? null : tickInFlight,
  };`, context, { filename });
  const worker = context.workerTest;
  if (!worker.httpServer.listening) await once(worker.httpServer, 'listening');
  const base = `http://127.0.0.1:${worker.httpServer.address().port}`;
  transportReady.resolve(base);
  await startup.promise;
  await worker.inFlight();
  return {
    ...worker, env, logs, intervals,
    base,
    fire: () => tickTimer.fn(),
    replace(name, value) { context.injected = value; vm.runInContext(`${name} = injected`, context); delete context.injected; },
    async stop() {
      if (worker.close) await worker.close();
      else {
        intervals.clear();
        // Old signal handler disconnects Prisma before finishing the tick.
        signals.emit('SIGTERM');
        await new Promise(resolve => worker.io.close(resolve));
      }
    },
    signal: signal => signals.emit(signal),
  };
}
module.exports = { workerHarness, emptyPrisma, deferred, waitFor, sleep };
