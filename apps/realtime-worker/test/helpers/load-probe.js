const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const { encode } = require('next-auth/jwt');
const { io } = require('socket.io-client');
const { sleep } = require('./worker-harness');

async function fixture(db, worker, name = 'Review') {
  const id = randomUUID();
  const tenant = await db.tenant.create({ data: { slug: `review-${id}`, nombre: name, status: 'ACTIVE' } });
  const user = await db.usuario.create({ data: { tenantId: tenant.id, email: `${id}@example.test`, rut: id, nombre: name, telefono: '0', rol: 'ADMIN', accountState: 'ACTIVE', emailVerificado: true } });
  return { id, tenant, user };
}
async function connect(worker, { user, tenant }, sessionId = randomUUID()) {
  const token = await encode({ secret: worker.env.NEXTAUTH_SECRET, token: { id: user.id, sessionId, principalKind: 'USER', authEpoch: user.authEpoch, tenantAccessEpoch: tenant.accessEpoch } });
  const socket = io(worker.base, { transports: ['websocket'], reconnection: false, auth: { token } });
  await once(socket, 'connect');
  return { socket, sessionId };
}
async function deliveries(db, f, count, group = 'independent') {
  const events = Array.from({ length: count }, (_, i) => ({ eventId: `${f.id}-${i}`, tenantId: f.tenant.id, correlationId: f.id, type: 'TicketChanged', aggregateType: 'TICKET', aggregateId: group === 'independent' ? `${f.id}-${i}` : f.id, aggregateVersion: group === 'independent' ? 1 : i + 1, actorKind: 'USER', actorId: f.user.id, changeKinds: [], beforeScopes: [], afterScopes: [], queryKeys: [], occurredAt: new Date(), payload: {} }));
  await db.domainEvent.createMany({ data: events });
  await db.eventDelivery.createMany({ data: events.map(event => ({ eventId: event.eventId, tenantId: f.tenant.id, sink: 'SOCKET', destinationKey: `tenant:${f.tenant.id}:user:${f.user.id}`, orderingKey: `TICKET:${event.aggregateId}` })) });
  return events;
}
async function measureDrain(db, worker, { count = 500, group = 'independent', diagnostic = () => {} } = {}) {
  const f = await fixture(db, worker, 'Throughput');
  const { socket } = await connect(worker, f);
  const times = new Map();
  let start;
  socket.on('domain.event', bytes => {
    const eventId = JSON.parse(Buffer.from(bytes)).eventId;
    if (eventId.startsWith(f.id)) times.set(eventId, performance.now() - start);
  });
  try {
    await deliveries(db, f, count, group);
    for (const table of ['"EventDelivery"', '"DomainEvent"', 'socket_acceptances']) await db.$executeRawUnsafe(`VACUUM ANALYZE ${table}`);
    worker.replace('fetch', (_url, options) => fetch(`${worker.base}/internal/events`, options));
    let ticks = 0, remaining = count;
    const beforeRetries = worker.metrics.dispatchRetries;
    start = performance.now();
    while (++ticks <= 32) {
      const tickStart = performance.now();
      await worker.fire();
      await sleep(20);
      remaining = await db.eventDelivery.count({ where: { tenantId: f.tenant.id, status: { not: 'DELIVERED' } } });
      diagnostic({ tick: ticks, tickMs: Math.round(performance.now() - tickStart), received: times.size, remaining });
      if (!remaining && times.size === count) break;
      await sleep(Math.max(0, 1000 - (performance.now() - tickStart)));
    }
    const sorted = [...times.values()].sort((a, b) => a - b);
    return { count, group, ticks, remaining, received: times.size, totalMs: Math.round(performance.now() - start), p50: Math.round(sorted[Math.floor(sorted.length * .5)] || 0), p95: Math.round(sorted[Math.floor(sorted.length * .95)] || 0), retries: worker.metrics.dispatchRetries - beforeRetries };
  } finally { socket.close(); }
}
module.exports = { fixture, connect, deliveries, measureDrain };
