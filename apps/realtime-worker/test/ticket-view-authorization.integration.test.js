// Parity: this file exercises the real `scope.subscribe` handler end to end
// (not a copy of the predicate) against two sources:
// 1. A hand-written set of behavioral cases below (canonicalScope value,
//    NOT_FOUND vs FORBIDDEN, no frame leaks after a rejected subscribe) that
//    the shared matrix can't express.
// 2. `apps/web/tests/fixtures/ticket-view-matrix.json`, the same JSON fixture
//    `apps/web/tests/auth-contract.test.ts` runs against `isAuthorized()`. A
//    future branch added to `TICKET_VIEW` (apps/web/src/lib/auth/authorize.ts)
//    without updating `canViewTicket`'s hand-port (apps/realtime-worker/src/
//    index.js) fails here once a matching case is added to the fixture,
//    instead of two independently-written case lists silently agreeing by
//    author discipline alone.
const assert = require('node:assert/strict');
const { createHash, randomUUID } = require('node:crypto');
const { once } = require('node:events');
const { spawn } = require('node:child_process');
const path = require('node:path');
const { readFileSync } = require('node:fs');
const test = require('node:test');
const { PrismaClient, RolUsuario } = require('@prisma/client');
const { encode } = require('next-auth/jwt');
const { io } = require('socket.io-client');

const prisma = new PrismaClient();
const authSecret = 'ticket-realtime-authz-nextauth-secret';
const port = 46_000 + (process.pid % 10_000);
const base = `http://127.0.0.1:${port}`;
let worker;

const TICKET_VIEW_MATRIX_PATH = path.resolve(__dirname, '../../web/tests/fixtures/ticket-view-matrix.json');
const ticketViewMatrix = JSON.parse(readFileSync(TICKET_VIEW_MATRIX_PATH, 'utf8'));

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

/**
 * Materializes one `ticket-view-matrix.json` case as real tenant/principal/
 * ticket rows and a connected, authenticated socket for its principal.
 * 'other' resolves to a freshly created entity of the kind the ticket field
 * expects (a support user for `asignadoA`, a credential for `reportadoPor`),
 * never the test's own principal, so the matrix's "ajeno" cases are genuinely
 * someone else's row, not a coincidental id match.
 */
async function buildMatrixCase(testCase) {
  const suffix = `${Date.now()}-${testCase.id}-${Math.random().toString(36).slice(2, 8)}`;
  const tenant = await prisma.tenant.create({ data: { status: 'ACTIVE', slug: `tvm-${suffix}`, nombre: testCase.id } });

  let principalId, token;
  if (testCase.principal.kind === 'DESKTOP_CREDENTIAL') {
    const credential = await makeCredential(tenant, `self-${suffix}`);
    principalId = credential.id;
    token = await credentialToken(credential);
  } else {
    const rol = testCase.principal.role === 'ADMIN' ? RolUsuario.ADMIN : RolUsuario.SOPORTE_TECNICO;
    const user = await makeUser(tenant, rol, `self-${suffix}`);
    principalId = user.id;
    token = await userToken(user);
  }

  const resolveAsignadoA = async (ref) => {
    if (ref === 'self') return principalId;
    if (ref === 'other') return (await makeUser(tenant, RolUsuario.SOPORTE_TECNICO, `other-support-${suffix}`)).id;
    return null;
  };
  const resolveReportadoPor = async (ref) => {
    if (ref === 'self') return principalId;
    if (ref === 'other') return (await makeCredential(tenant, `other-credential-${suffix}`)).id;
    return null;
  };

  const ticket = await makeTicket(tenant, suffix, {
    asignadoA: await resolveAsignadoA(testCase.ticket.asignadoA),
    estado: testCase.ticket.estado,
    reportadoPor: await resolveReportadoPor(testCase.ticket.reportadoPor),
  });

  const socket = await connect(token);
  return { socket, ticket };
}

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

test('ticket-view-matrix.json covers every required TICKET_VIEW branch', () => {
  const caseIds = new Set(ticketViewMatrix.cases.map(c => c.id));
  for (const requiredId of ticketViewMatrix.requiredCaseIds) {
    assert.ok(caseIds.has(requiredId), `falta el caso obligatorio "${requiredId}" en ticket-view-matrix.json`);
  }
});

for (const testCase of ticketViewMatrix.cases) {
  test(`scope.subscribe ticket:{id} matrix case "${testCase.id}": ${testCase.descripcion}`, async () => {
    const { socket, ticket } = await buildMatrixCase(testCase);
    const ack = await subscribe(socket, { schemaVersion: 1, requestId: 'matrix', scopeType: 'ticket', resourceId: String(ticket.id) });
    assert.equal(ack.accepted, testCase.esperado, `caso "${testCase.id}": esperaba accepted=${testCase.esperado}, reason=${ack.reason}`);
    if (!testCase.esperado) assert.equal(ack.reason, 'FORBIDDEN');
    socket.close();
  });
}

test('lab credentials subscribe only to their laboratory and its equipment, including future student PCs', async () => {
  const suffix = `lab-isolation-${Date.now()}`;
  const tenant = await prisma.tenant.create({ data: { slug: suffix, nombre: suffix, status: 'ACTIVE' } });
  const foreign = await prisma.tenant.create({ data: { slug: `foreign-${suffix}`, nombre: suffix, status: 'ACTIVE' } });
  const ownLab = await prisma.laboratorio.create({ data: { tenantId: tenant.id, nombre: 'Own' } });
  const otherLab = await prisma.laboratorio.create({ data: { tenantId: tenant.id, nombre: 'Other' } });
  const foreignLab = await prisma.laboratorio.create({ data: { tenantId: foreign.id, nombre: 'Foreign' } });
  const credential = await prisma.credencialDocente.create({ data: { tenantId: tenant.id, laboratorioId: ownLab.id, username: suffix, passwordHash: 'unused' } });
  const type = await prisma.tipoEquipo.create({ data: { tenantId: tenant.id, nombre: 'PC' } });
  const own = await prisma.equipo.create({ data: { tenantId: tenant.id, tipoId: type.id, laboratorioId: ownLab.id, rol: 'ESTUDIANTE' } });
  const other = await prisma.equipo.create({ data: { tenantId: tenant.id, tipoId: type.id, laboratorioId: otherLab.id } });
  const socket = await connect(await credentialToken(credential));
  try {
    for (const [scopeType, resourceId, accepted, reason] of [
      ['lab', ownLab.id, true], ['equipment', own.id, true],
      ['lab', otherLab.id, false, 'FORBIDDEN'], ['equipment', other.id, false, 'FORBIDDEN'],
      ['lab', foreignLab.id, false, 'NOT_FOUND'], ['map', undefined, false, 'FORBIDDEN'], ['tickets', undefined, false, 'FORBIDDEN'],
    ]) {
      const ack = await subscribe(socket, { schemaVersion: 1, requestId: `${scopeType}-${resourceId}`, scopeType, ...(resourceId ? { resourceId: String(resourceId) } : {}) });
      assert.equal(ack.accepted, accepted, JSON.stringify(ack));
      if (reason) assert.equal(ack.reason, reason);
    }
    const future = await prisma.equipo.create({ data: { tenantId: tenant.id, tipoId: type.id, laboratorioId: ownLab.id } });
    assert.equal((await subscribe(socket, { schemaVersion: 1, requestId: 'future', scopeType: 'equipment', resourceId: String(future.id) })).accepted, true);
    await prisma.equipo.update({ where: { id: future.id }, data: { laboratorioId: otherLab.id } });
    const moved = await subscribe(socket, { schemaVersion: 1, requestId: 'moved', scopeType: 'equipment', resourceId: String(future.id) });
    assert.equal(moved.accepted, false);
    assert.equal(moved.reason, 'FORBIDDEN');
    // Exercise the real emitter, too: the previously joined equipment room
    // must be pruned after the move, while the own-equipment room still works.
    const received = [];
    socket.on('domain.event', frame => received.push(JSON.parse(Buffer.from(frame).toString()).eventId));
    const enqueue = async equipoId => {
      const eventId = randomUUID();
      const bytes = Buffer.from(JSON.stringify({ schemaVersion: 1, eventId }));
      const digest = createHash('sha256').update(bytes).digest('hex');
      const row = await prisma.socketAcceptance.create({ data: {
        eventId, destinationKey: `tenant:${tenant.id}:equipment:${equipoId}`, orderingKey: `EQUIPMENT:${equipoId}`,
        schemaVersion: 1, requestBodyBytes: bytes, requestBodySha256: digest, eventFrameBytes: bytes, eventFrameSha256: digest,
      } });
      return row;
    };
    const [deniedFrame, ownFrame] = await Promise.all([enqueue(future.id), enqueue(own.id)]);
    for (let i = 0; i < 30; i++) {
      if (await prisma.socketAcceptance.count({ where: { id: { in: [deniedFrame.id, ownFrame.id] }, status: 'EMITTED' } }) === 2) break;
      await sleep(100);
    }
    await sleep(50);
    assert.ok(received.includes(ownFrame.eventId), 'own laboratory equipment still delivers live frames');
    assert.ok(!received.includes(deniedFrame.eventId), 'a moved equipment cannot leak frames through a stale subscription');
  } finally { socket.close(); }
});

test('scheduled maintenance scopes allow all tenant supports, participants keep independent memberships; credentials/foreign tenants cannot join', async () => {
  const suffix = `scheduled-${randomUUID()}`;
  const tenant = await prisma.tenant.create({ data: { slug: suffix, nombre: suffix, status: 'ACTIVE' } });
  const foreign = await prisma.tenant.create({ data: { slug: `foreign-${suffix}`, nombre: suffix, status: 'ACTIVE' } });
  const [one, two, reader, outside] = await Promise.all([
    makeUser(tenant, RolUsuario.SOPORTE_TECNICO, `one-${suffix}`), makeUser(tenant, RolUsuario.SOPORTE_TECNICO, `two-${suffix}`),
    makeUser(tenant, RolUsuario.SOPORTE_TECNICO, `reader-${suffix}`), makeUser(foreign, RolUsuario.SOPORTE_TECNICO, `outside-${suffix}`),
  ]);
  const lab = await prisma.laboratorio.create({ data: { tenantId: tenant.id, nombre: 'Lab' } });
  const category = await prisma.categoriaMantencion.create({ data: { tenantId: tenant.id, nombre: 'Cat' } });
  const credential = await prisma.credencialDocente.create({ data: { tenantId: tenant.id, username: suffix, passwordHash: 'unused', laboratorioId: lab.id } });
  const ticket = await makeTicket(tenant, suffix, { tipo: 'MANTENCION', mantencionProgramada: true, periodo: '2027-1', laboratorioId: lab.id, categoriaMantencionId: category.id, estado: 'EN_REVISION' });
  await prisma.mantencionAsignacion.createMany({ data: [one, two].map(u => ({ tenantId: tenant.id, ticketId: ticket.id, usuarioId: u.id, nombre: u.nombre })) });
  const sockets = [];
  try {
    for (const [token, accepted, reason] of [
      [await userToken(one), true], [await userToken(two), true], [await userToken(reader), true],
      [await userToken(outside), false, 'NOT_FOUND'], [await credentialToken(credential), false, 'FORBIDDEN'],
    ]) {
      const socket = await connect(token); sockets.push(socket);
      const ack = await subscribe(socket, { schemaVersion: 1, requestId: randomUUID(), scopeType: 'ticket', resourceId: String(ticket.id) });
      assert.equal(ack.accepted, accepted, JSON.stringify(ack)); if (reason) assert.equal(ack.reason, reason);
    }
    await prisma.mantencionAsignacion.delete({ where: { tenantId_ticketId_usuarioId: { tenantId: tenant.id, ticketId: ticket.id, usuarioId: one.id } } });
    assert.equal((await subscribe(sockets[0], { schemaVersion: 1, requestId: randomUUID(), scopeType: 'ticket', resourceId: String(ticket.id) })).accepted, true, 'dejar conserva lectura');
  } finally { for (const socket of sockets) socket.close(); }
});
