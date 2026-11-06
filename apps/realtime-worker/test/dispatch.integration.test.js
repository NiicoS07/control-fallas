const assert = require('node:assert/strict');
const { once } = require('node:events');
const { spawn } = require('node:child_process');
const test = require('node:test');
const { PrismaClient, RolUsuario } = require('@prisma/client');
const { encode } = require('next-auth/jwt');
const { io } = require('socket.io-client');

const prisma = new PrismaClient();
const secret = 'ticket-10-integration-secret';
const authSecret = 'ticket-10-nextauth-secret';
const port = 44_000 + (process.pid % 10_000);
const base = `http://127.0.0.1:${port}`;
let worker;

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const within = (promise, ms, label) => Promise.race([promise, sleep(ms).then(() => { throw new Error(label); })]);

async function token(user) {
  return encode({ secret: authSecret, token: { id: user.id, sub: user.id, tenantId: user.tenantId, tenantAccessEpoch: 0, authEpoch: user.authEpoch, sessionId: `session-${user.id}`, jti: `session-${user.id}`, principalKind: 'USER' } });
}
async function makeUser(tenant, suffix) {
  return prisma.usuario.create({ data: { tenantId: tenant.id, email: `${suffix}@example.test`, rut: `r-${suffix}`, rol: RolUsuario.ADMIN, nombre: suffix, telefono: '1', emailVerificado: true, accountState: 'ACTIVE' } });
}
async function connect(accessToken) {
  const socket = io(base, { path: '/socket.io/', transports: ['websocket'], auth: { token: accessToken }, reconnection: false });
  await once(socket, 'connect'); return socket;
}
function subscribe(socket, message) { return new Promise(resolve => socket.emit('scope.subscribe', message, resolve)); }

async function makeOutboxRow(tenant, { suffix, version, destinationKey, orderingKey = 'TICKET:1', aggregateId = '1' }) {
  const eventId = `event-${suffix}`;
  await prisma.domainEvent.create({
    data: {
      eventId,
      tenantId: tenant.id,
      correlationId: `cmd-${suffix}`,
      type: 'TicketChanged',
      aggregateType: 'TICKET',
      aggregateId,
      aggregateVersion: version,
      actorKind: 'USER',
      actorId: 'u1',
      changeKinds: ['UPDATED'],
      beforeScopes: [],
      afterScopes: [],
      queryKeys: [`tenant:${tenant.id}:tickets:list`],
      occurredAt: new Date(),
      payload: { titulo: 'Updated' },
    },
  });
  const delivery = await prisma.eventDelivery.create({
    data: { eventId, tenantId: tenant.id, sink: 'SOCKET', destinationKey, orderingKey },
  });
  return { eventId, delivery };
}

test.before(async () => {
  await prisma.realtimeConfig.upsert({ where: { id: 'default' }, create: { id: 'default', configVersion: 1, mode: 'socket', effectiveAt: new Date(0) }, update: { configVersion: 1, mode: 'socket', effectiveAt: new Date(0) } });
  worker = spawn(process.execPath, ['src/index.js'], { cwd: process.cwd(), env: { ...process.env, WS_PORT: String(port), NEXTAUTH_SECRET: authSecret, CF_INTERNAL_EVENT_KEYS: `test:${secret}`, NEXTAUTH_URL: base }, stdio: 'pipe' });
  worker.stderr.on('data', chunk => process.stderr.write(chunk));
  for (let attempt = 0; attempt < 30; attempt++) { try { if ((await fetch(`${base}/livez`)).ok) return; } catch {} await sleep(200); }
  throw new Error(`worker did not start: ${await new Response(worker.stderr).text()}`);
});
test.after(async () => { if (worker && !worker.killed) { const exited = once(worker, 'exit'); worker.kill('SIGTERM'); await within(exited, 3_000, 'worker did not stop'); } await prisma.$disconnect(); });

test('a materialized EventDelivery is dispatched to /internal/events and reaches a subscribed socket', async () => {
  const suffix = `${Date.now()}-dispatch`;
  const tenant = await prisma.tenant.create({ data: { status: 'ACTIVE', slug: `dispatch-${suffix}`, nombre: 'Dispatch' } });
  const user = await makeUser(tenant, suffix);
  const socket = await connect(await token(user));
  const ack = await subscribe(socket, { schemaVersion: 1, requestId: 'sub-1', scopeType: 'tickets' });
  assert.equal(ack.accepted, true);

  const destinationKey = `tenant:${tenant.id}:tickets`;
  const { eventId, delivery } = await makeOutboxRow(tenant, { suffix, version: 1, destinationKey });

  const received = once(socket, 'domain.event');
  const [emitted] = await within(received, 5_000, 'domain event was not dispatched to the socket');
  const frame = JSON.parse(Buffer.from(emitted));
  assert.equal(frame.eventId, eventId);
  assert.equal(frame.aggregate.version, 1);

  let row;
  for (let i = 0; i < 30; i++) {
    row = await prisma.eventDelivery.findUniqueOrThrow({ where: { id: delivery.id } });
    if (row.status === 'DELIVERED') break;
    await sleep(200);
  }
  assert.equal(row.status, 'DELIVERED');
  assert.ok(row.deliveredAt);
  socket.close();
});

test('a 409 from /internal/events (malformed destinationKey) is a terminal error and dead-letters immediately, without retrying', async () => {
  const suffix = `${Date.now()}-terminal`;
  const tenant = await prisma.tenant.create({ data: { status: 'ACTIVE', slug: `terminal-${suffix}`, nombre: 'Terminal' } });
  // destinationKey/orderingKey must be unique per run: a DEAD_LETTER row
  // permanently blocks its (sink,destinationKey,orderingKey) group (by
  // design, see claimDeliveries), so a fixed literal here would only pass
  // once and then fail on every subsequent run against the same database.
  const { delivery } = await makeOutboxRow(tenant, { suffix, version: 1, destinationKey: `not-a-valid-destination-key-${suffix}`, orderingKey: `TICKET:terminal-${suffix}` });

  let row;
  for (let i = 0; i < 30; i++) {
    row = await prisma.eventDelivery.findUniqueOrThrow({ where: { id: delivery.id } });
    if (row.status === 'DEAD_LETTER') break;
    await sleep(200);
  }
  assert.equal(row.status, 'DEAD_LETTER');
  assert.equal(row.lastError, 'HTTP_409');
  assert.equal(row.attempts, 1);
});

test('a later ordering key in the same group is blocked while an earlier version is undelivered, and does not block other groups', async () => {
  const suffix = `${Date.now()}-fifo`;
  const tenant = await prisma.tenant.create({ data: { status: 'ACTIVE', slug: `fifo-${suffix}`, nombre: 'FIFO' } });
  const destinationKey = `tenant:${tenant.id}:tickets`;

  const first = await makeOutboxRow(tenant, { suffix: `${suffix}-1`, version: 1, destinationKey, orderingKey: 'TICKET:fifo' });
  await prisma.eventDelivery.update({ where: { id: first.delivery.id }, data: { status: 'PROCESSING', attempts: 1, leaseOwner: 'stuck', leaseExpiresAt: new Date(Date.now() + 60_000) } });
  const second = await makeOutboxRow(tenant, { suffix: `${suffix}-2`, version: 2, destinationKey, orderingKey: 'TICKET:fifo' });
  const other = await makeOutboxRow(tenant, { suffix: `${suffix}-other`, version: 1, destinationKey, orderingKey: 'TICKET:other', aggregateId: '2' });

  let otherRow;
  for (let i = 0; i < 30; i++) {
    otherRow = await prisma.eventDelivery.findUniqueOrThrow({ where: { id: other.delivery.id } });
    if (otherRow.status === 'DELIVERED') break;
    await sleep(200);
  }
  assert.equal(otherRow.status, 'DELIVERED');

  const secondRow = await prisma.eventDelivery.findUniqueOrThrow({ where: { id: second.delivery.id } });
  assert.equal(secondRow.status, 'PENDING');
});

// Una SOLICITUD de laboratorio completo encola, en una rafaga, el resultado de
// cada equipo + dos cambios de estado del ticket + la mantencion + el cierre.
// Con una sola pasada de claim por tick, el FIFO estricto por
// (destinationKey, orderingKey) soltaba un frame cada dos segundos y el cierre
// llegaba >15 s tarde: el ticket se quedaba "sin actualizarse" en la web y en
// el movil. El tick drena la cola, asi que la rafaga entera llega junta.
test('una rafaga del mismo grupo FIFO se entrega entera en un tick, no de a uno por tick', async () => {
  const suffix = `${Date.now()}-rafaga`;
  const tenant = await prisma.tenant.create({ data: { status: 'ACTIVE', slug: `rafaga-${suffix}`, nombre: 'Rafaga' } });
  const user = await makeUser(tenant, suffix);
  const socket = await connect(await token(user));
  const ack = await subscribe(socket, { schemaVersion: 1, requestId: 'sub-rafaga', scopeType: 'tickets' });
  assert.equal(ack.accepted, true);

  const destinationKey = `tenant:${tenant.id}:tickets`;
  const orderingKey = `TICKET:rafaga-${suffix}`;
  const versiones = [1, 2, 3, 4, 5, 6];
  const recibidos = [];
  socket.on('domain.event', payload => recibidos.push(JSON.parse(Buffer.from(payload)).aggregate.version));
  for (const version of versiones) {
    await makeOutboxRow(tenant, { suffix: `${suffix}-${version}`, version, destinationKey, orderingKey, aggregateId: `rafaga-${suffix}` });
  }

  const inicio = Date.now();
  // 6 eventos a una pasada por tick tardaban ~12 s (dos ticks cada uno:
  // despachar y emitir). El margen deja holgura para un runner lento sin
  // dejar pasar la regresion.
  for (let i = 0; i < 60 && recibidos.length < versiones.length; i++) await sleep(100);
  const transcurrido = Date.now() - inicio;
  socket.close();

  assert.deepEqual(recibidos, versiones, `orden/entrega inesperados tras ${transcurrido} ms`);
  assert.ok(transcurrido < 6_000, `la rafaga tardo ${transcurrido} ms en llegar entera`);
});
