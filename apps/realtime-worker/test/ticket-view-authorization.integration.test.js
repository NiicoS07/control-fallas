// Parity: this file pins the same case matrix as `TICKET_VIEW` in
// apps/web/src/lib/auth/authorize.ts (apps/web/tests/auth-contract.test.ts,
// "TICKET_VIEW: a support can open their own, an unassigned PENDIENTE, but
// nothing else") against the worker's hand-ported `canViewTicket`
// (apps/realtime-worker/src/index.js). A support/credential who cannot open
// a ticket's REST detail must not be able to join its `ticket:{id}` socket
// room either; the real `scope.subscribe` handler is exercised end to end,
// not a copy of the predicate.
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { spawn } = require('node:child_process');
const test = require('node:test');
const { PrismaClient, RolUsuario } = require('@prisma/client');
const { encode } = require('next-auth/jwt');
const { io } = require('socket.io-client');

const prisma = new PrismaClient();
const authSecret = 'ticket-realtime-authz-nextauth-secret';
const port = 46_000 + (process.pid % 10_000);
const base = `http://127.0.0.1:${port}`;
let worker;

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const within = (promise, ms, label) => Promise.race([promise, sleep(ms).then(() => { throw new Error(label); })]);

async function userToken(user) {
  return encode({ secret: authSecret, token: { id: user.id, sub: user.id, tenantId: user.tenantId, tenantAccessEpoch: 0, authEpoch: user.authEpoch, sessionId: `session-${user.id}`, jti: `session-${user.id}`, principalKind: 'USER' } });
}
async function credentialToken(credential) {
  return encode({ secret: authSecret, token: { id: credential.id, sub: credential.id, tenantAccessEpoch: 0, authEpoch: credential.authEpoch, sessionId: `session-${credential.id}`, jti: `session-${credential.id}`, principalKind: 'DESKTOP_CREDENTIAL' } });
}
async function makeUser(tenant, rol, suffix) {
  return prisma.usuario.create({ data: { tenantId: tenant.id, email: `${suffix}@example.test`, rut: `r-${suffix}`, rol, nombre: suffix, telefono: '1', emailVerificado: true, accountState: 'ACTIVE' } });
}
async function makeCredential(tenant, suffix) {
  return prisma.credencialDocente.create({ data: { tenantId: tenant.id, username: `cred-${suffix}`, passwordHash: 'integration-not-used' } });
}
async function makeTicket(tenant, suffix, data = {}) {
  return prisma.ticket.create({ data: { tenantId: tenant.id, titulo: `Ticket ${suffix}`, ...data } });
}
async function connect(accessToken) {
  const socket = io(base, { path: '/socket.io/', transports: ['websocket'], auth: { token: accessToken }, reconnection: false });
  await once(socket, 'connect');
  return socket;
}
function subscribe(socket, message) { return new Promise(resolve => socket.emit('scope.subscribe', message, resolve)); }

test.before(async () => {
  await prisma.realtimeConfig.upsert({ where: { id: 'default' }, create: { id: 'default', configVersion: 1, mode: 'socket', effectiveAt: new Date(0) }, update: { configVersion: 1, mode: 'socket', effectiveAt: new Date(0) } });
  worker = spawn(process.execPath, ['src/index.js'], { cwd: process.cwd(), env: { ...process.env, WS_PORT: String(port), NEXTAUTH_SECRET: authSecret, NEXTAUTH_URL: base }, stdio: 'pipe' });
  worker.stderr.on('data', chunk => process.stderr.write(chunk));
  for (let attempt = 0; attempt < 30; attempt++) { try { if ((await fetch(`${base}/livez`)).ok) return; } catch {} await sleep(200); }
  throw new Error(`worker did not start: ${await new Response(worker.stderr).text()}`);
});
test.after(async () => { if (worker && !worker.killed) { const exited = once(worker, 'exit'); worker.kill('SIGTERM'); await within(exited, 3_000, 'worker did not stop'); } await prisma.$disconnect(); });

test('support subscribes to their own assigned ticket in any estado', async () => {
  const suffix = `${Date.now()}-own`;
  const tenant = await prisma.tenant.create({ data: { status: 'ACTIVE', slug: `tva-own-${suffix}`, nombre: 'Own' } });
  const support = await makeUser(tenant, RolUsuario.SOPORTE_TECNICO, `support-${suffix}`);
  const ticket = await makeTicket(tenant, suffix, { asignadoA: support.id, estado: 'REPARADO' });
  const socket = await connect(await userToken(support));
  const ack = await subscribe(socket, { schemaVersion: 1, requestId: 'r1', scopeType: 'ticket', resourceId: String(ticket.id) });
  assert.equal(ack.accepted, true);
  assert.equal(ack.canonicalScope, `tenant:${tenant.id}:ticket:${ticket.id}`);
  socket.close();
});

test('support subscribes to an unassigned PENDIENTE (can take it) but not to an unassigned ticket outside PENDIENTE', async () => {
  const suffix = `${Date.now()}-pendiente`;
  const tenant = await prisma.tenant.create({ data: { status: 'ACTIVE', slug: `tva-pend-${suffix}`, nombre: 'Pend' } });
  const support = await makeUser(tenant, RolUsuario.SOPORTE_TECNICO, `support-${suffix}`);
  const pendiente = await makeTicket(tenant, `${suffix}-p`, { asignadoA: null, estado: 'PENDIENTE' });
  const enRevision = await makeTicket(tenant, `${suffix}-er`, { asignadoA: null, estado: 'EN_REVISION' });
  const socket = await connect(await userToken(support));

  const okAck = await subscribe(socket, { schemaVersion: 1, requestId: 'r1', scopeType: 'ticket', resourceId: String(pendiente.id) });
  assert.equal(okAck.accepted, true);

  const forbiddenAck = await subscribe(socket, { schemaVersion: 1, requestId: 'r2', scopeType: 'ticket', resourceId: String(enRevision.id) });
  assert.equal(forbiddenAck.accepted, false);
  assert.equal(forbiddenAck.reason, 'FORBIDDEN');
  socket.close();
});

test('support cannot subscribe to another support\'s assigned ticket, and never receives its frames', async () => {
  const suffix = `${Date.now()}-ajeno`;
  const tenant = await prisma.tenant.create({ data: { status: 'ACTIVE', slug: `tva-ajeno-${suffix}`, nombre: 'Ajeno' } });
  const [supportA, supportB] = await Promise.all([
    makeUser(tenant, RolUsuario.SOPORTE_TECNICO, `a-${suffix}`),
    makeUser(tenant, RolUsuario.SOPORTE_TECNICO, `b-${suffix}`),
  ]);
  const ticket = await makeTicket(tenant, suffix, { asignadoA: supportB.id, estado: 'EN_REVISION' });
  const socketA = await connect(await userToken(supportA));
  const ack = await subscribe(socketA, { schemaVersion: 1, requestId: 'r1', scopeType: 'ticket', resourceId: String(ticket.id) });
  assert.equal(ack.accepted, false);
  assert.equal(ack.reason, 'FORBIDDEN');
  socketA.close();
});

test('admin subscribes to any ticket of their tenant regardless of assignment', async () => {
  const suffix = `${Date.now()}-admin`;
  const tenant = await prisma.tenant.create({ data: { status: 'ACTIVE', slug: `tva-admin-${suffix}`, nombre: 'Admin' } });
  const admin = await makeUser(tenant, RolUsuario.ADMIN, `admin-${suffix}`);
  const other = await makeUser(tenant, RolUsuario.SOPORTE_TECNICO, `other-${suffix}`);
  const ticket = await makeTicket(tenant, suffix, { asignadoA: other.id, estado: 'EN_REVISION' });
  const socket = await connect(await userToken(admin));
  const ack = await subscribe(socket, { schemaVersion: 1, requestId: 'r1', scopeType: 'ticket', resourceId: String(ticket.id) });
  assert.equal(ack.accepted, true);
  socket.close();
});

test('the reporting credential subscribes to their own ticket but not to another credential\'s ticket', async () => {
  const suffix = `${Date.now()}-credential`;
  const tenant = await prisma.tenant.create({ data: { status: 'ACTIVE', slug: `tva-cred-${suffix}`, nombre: 'Cred' } });
  const [credentialA, credentialB] = await Promise.all([
    makeCredential(tenant, `a-${suffix}`),
    makeCredential(tenant, `b-${suffix}`),
  ]);
  const own = await makeTicket(tenant, `${suffix}-own`, { reportadoPor: credentialA.id, estado: 'PENDIENTE' });
  const ajeno = await makeTicket(tenant, `${suffix}-ajeno`, { reportadoPor: credentialB.id, estado: 'PENDIENTE' });
  const socket = await connect(await credentialToken(credentialA));

  const okAck = await subscribe(socket, { schemaVersion: 1, requestId: 'r1', scopeType: 'ticket', resourceId: String(own.id) });
  assert.equal(okAck.accepted, true);

  const forbiddenAck = await subscribe(socket, { schemaVersion: 1, requestId: 'r2', scopeType: 'ticket', resourceId: String(ajeno.id) });
  assert.equal(forbiddenAck.accepted, false);
  assert.equal(forbiddenAck.reason, 'FORBIDDEN');
  socket.close();
});

test('a forbidden subscribe never joins the room: no frame destined to it is received', async () => {
  const suffix = `${Date.now()}-no-leak`;
  const tenant = await prisma.tenant.create({ data: { status: 'ACTIVE', slug: `tva-leak-${suffix}`, nombre: 'Leak' } });
  const [supportA, supportB] = await Promise.all([
    makeUser(tenant, RolUsuario.SOPORTE_TECNICO, `a-${suffix}`),
    makeUser(tenant, RolUsuario.SOPORTE_TECNICO, `b-${suffix}`),
  ]);
  const ticket = await makeTicket(tenant, suffix, { asignadoA: supportB.id, estado: 'EN_REVISION' });
  const socketA = await connect(await userToken(supportA));
  const ack = await subscribe(socketA, { schemaVersion: 1, requestId: 'r1', scopeType: 'ticket', resourceId: String(ticket.id) });
  assert.equal(ack.accepted, false);

  let received = false;
  socketA.once('domain.event', () => { received = true; });
  await prisma.domainEvent.create({
    data: {
      eventId: `event-${suffix}`, tenantId: tenant.id, correlationId: `cmd-${suffix}`, type: 'TicketChanged',
      aggregateType: 'TICKET', aggregateId: String(ticket.id), aggregateVersion: 1, actorKind: 'USER', actorId: supportB.id,
      changeKinds: ['UPDATED'], beforeScopes: [], afterScopes: [], queryKeys: [`tenant:${tenant.id}:tickets:detail:${ticket.id}`],
      occurredAt: new Date(), payload: {},
    },
  });
  await prisma.eventDelivery.create({
    data: { eventId: `event-${suffix}`, tenantId: tenant.id, sink: 'SOCKET', destinationKey: `tenant:${tenant.id}:ticket:${ticket.id}`, orderingKey: `TICKET:${ticket.id}` },
  });
  await sleep(1_500);
  assert.equal(received, false);
  socketA.close();
});

test('subscribing to a ticket id that does not exist in the caller\'s tenant is NOT_FOUND, not FORBIDDEN', async () => {
  const suffix = `${Date.now()}-missing`;
  const [tenant, otherTenant] = await Promise.all([
    prisma.tenant.create({ data: { status: 'ACTIVE', slug: `tva-missing-${suffix}`, nombre: 'Missing' } }),
    prisma.tenant.create({ data: { status: 'ACTIVE', slug: `tva-missing-other-${suffix}`, nombre: 'Other' } }),
  ]);
  const support = await makeUser(tenant, RolUsuario.SOPORTE_TECNICO, `support-${suffix}`);
  const foreignTicket = await makeTicket(otherTenant, `${suffix}-foreign`, { estado: 'PENDIENTE' });
  const socket = await connect(await userToken(support));

  const missingAck = await subscribe(socket, { schemaVersion: 1, requestId: 'r1', scopeType: 'ticket', resourceId: '999999999' });
  assert.equal(missingAck.accepted, false);
  assert.equal(missingAck.reason, 'NOT_FOUND');

  const crossTenantAck = await subscribe(socket, { schemaVersion: 1, requestId: 'r2', scopeType: 'ticket', resourceId: String(foreignTicket.id) });
  assert.equal(crossTenantAck.accepted, false);
  assert.equal(crossTenantAck.reason, 'NOT_FOUND');
  socket.close();
});
