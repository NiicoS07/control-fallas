import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import path from 'node:path';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { config as loadEnv } from 'dotenv';

// Explicit, cwd-independent env loading: this suite must not depend on
// whichever implicit dotenv convention the invoking runner happens to apply
// (e.g. NODE_ENV=test skipping `.env.local`). DATABASE_URL passed by the
// caller (the ephemeral Postgres 16 harness) is never overridden, since
// dotenv.config() does not clobber an already-set process.env key.
const testDir = path.dirname(fileURLToPath(import.meta.url));
loadEnv({ path: path.resolve(testDir, '../.env.local') });
loadEnv({ path: path.resolve(testDir, '../.env') });

import { AuthMailTemplate, PrincipalKind, RevocationReason, RolUsuario, TenantStatus, UserAccountState } from '@prisma/client';
import { NextRequest } from 'next/server';
import { cleanupExpiredIdempotencyRecords, withIdempotency } from '../src/lib/api/idempotency';
import { successOutcome } from '../src/lib/api/rest';
import { anonymousPrincipalId, hashAuthToken } from '../src/lib/auth/crypto';
import { materializeAuthMail } from '../src/lib/auth/mail-delivery';
import { dispatchOneAuthMail } from '../src/lib/auth/mail-worker';
import { hashPassword } from '../src/lib/auth/password';
import { enforceAuthRateLimit } from '../src/lib/auth/rate-limit';
import { authenticateRequest, issueAccessSession } from '../src/lib/auth/session';
import { prisma } from '../src/lib/prisma';
import { PATCH as assignTicket } from '../src/app/api/tickets/[id]/asignar/route';
import { POST as createTicket } from '../src/app/api/tickets/route';
import { POST as activateAccount } from '../src/app/api/auth/activate/route';
import { POST as renewRoute } from '../src/app/api/auth/renew/route';
import { POST as resetPassword } from '../src/app/api/auth/reset-password/route';
import { POST as changePassword } from '../src/app/api/auth/change-password/route';
import { PATCH as legacyTicketStatus } from '../src/app/api/tickets/[id]/status/route';
import { PATCH as releaseTicket } from '../src/app/api/tickets/[id]/liberar/route';
import { PATCH as updateTicketItem } from '../src/app/api/tickets/items/[id]/route';
import { PATCH as editTicket } from '../src/app/api/tickets/[id]/editar/route';
import { POST as startTicketRepair } from '../src/app/api/tickets/[id]/start-repair/route';
import { POST as closeTicket } from '../src/app/api/tickets/[id]/close/route';
import { POST as reopenTicket } from '../src/app/api/tickets/[id]/reabrir/route';
import { PATCH as cancelTicket } from '../src/app/api/tickets/[id]/cancelar/route';
import { POST as commentTicket } from '../src/app/api/tickets/[id]/comentarios/route';
import { POST as createEquipment } from '../src/app/api/equipos_api/route';
import { POST as batchCreateEquipment } from '../src/app/api/equipos_api/lote/route';
import { PUT as updateEquipment, DELETE as deleteEquipment } from '../src/app/api/equipos_api/[id]/route';
import { PATCH as updateEquipmentStatus } from '../src/app/api/equipos_api/[id]/status/route';
import { POST as generateQrPdf } from '../src/app/api/equipos_api/generar-qr-pdf/route';
import { setQrRenderTestHook } from '../src/lib/api/qr-render-coordination';
import { POST as createLaboratory } from '../src/app/api/laboratorios/route';
import { PUT as updateLaboratory, DELETE as deleteLaboratory } from '../src/app/api/laboratorios/[id]/route';
import { POST as createClassroom } from '../src/app/api/aulas/route';
import { PUT as updateClassroom, DELETE as deleteClassroom } from '../src/app/api/aulas/[id]/route';
import { POST as createFloor } from '../src/app/api/pisos/route';
import { PUT as updateFloor, DELETE as deleteFloor } from '../src/app/api/pisos/[id]/route';
import { POST as createUser } from '../src/app/api/usuarios/route';
import { PATCH as updateUser, DELETE as deleteUser } from '../src/app/api/usuarios/[id]/route';
import { POST as createCredential } from '../src/app/api/credenciales-docente/route';
import { PATCH as setCredentialActive } from '../src/app/api/credenciales-docente/[id]/route';
import { userScopes, credentialScopes } from '../src/lib/api/realtime-events';
import { GET as equipmentByQr } from '../src/app/api/equipos_api/qr/[code]/route';
import { GET as equipmentHistory } from '../src/app/api/equipos/[id]/historial/route';
import { GET as equipmentDetail } from '../src/app/api/equipos/[id]/detalle/route';
import { GET as laboratoryDetail } from '../src/app/api/laboratorios/[id]/route';
import { GET as ticketDetail } from '../src/app/api/tickets/[id]/route';
import {
  fixtureFor,
  readBindPath,
  resolvePlaceholders,
  scopeToRoom,
  tenantQualified,
} from './acceptance-oracle';

/**
 * operation-fixtures-v1.json's `interpolation` note says its scopes/queryKeys/
 * destinationKeys strings resolve `tenantId` via a `tenant.alpha` seed alias
 * "for every operation" (the catalog's single acceptance tenant). This suite
 * has no such seed: each test creates its own ad hoc tenant, so there is
 * nothing to bind `tenant.alpha.id` to. The literal `tenant:${tenant.alpha.id}:`
 * prefix is stripped back to the catalog's underlying bare label/key (e.g.
 * `role:admin`, `equipment:list`, `scope:map`) before resolving the fixture's
 * remaining placeholders and re-qualifying with the test's real tenant via
 * `tenantQualified`/`scopeToRoom`.
 */
const CATALOG_TENANT_PREFIX = 'tenant:${tenant.alpha.id}:';
function stripCatalogTenantPrefix(key: string): string {
  if (!key.startsWith(CATALOG_TENANT_PREFIX)) {
    throw new Error(`catalog key missing the tenant.alpha.id prefix: ${key}`);
  }
  return key.slice(CATALOG_TENANT_PREFIX.length);
}

test('database-backed replay, collision, in-flight, mail dedupe and revocation semantics', async () => {
  const suffix = `${Date.now()}-${process.pid}`;
  const tenant = await prisma.tenant.create({
    data: { status: TenantStatus.ACTIVE, slug: `auth-int-${suffix}`, nombre: `Auth integration ${suffix}` },
  });
  const user = await prisma.usuario.create({
    data: {
      tenantId: tenant.id,
      email: `support-${suffix}@example.test`,
      rol: RolUsuario.SOPORTE_TECNICO,
      nombre: 'Support',
      rut: `AUTH-${suffix}`,
      telefono: '000000000',
      activo: true, accountState: UserAccountState.ACTIVE,
      emailVerificado: true,
      authCredential: { create: { passwordHash: 'integration-not-used' } },
    },
  });
  const secondUser = await prisma.usuario.create({
    data: {
      tenantId: tenant.id,
      email: `support-2-${suffix}@example.test`,
      rol: RolUsuario.SOPORTE_TECNICO,
      nombre: 'Second Support',
      rut: `AUTH-2-${suffix}`,
      telefono: '000000001',
      activo: true, accountState: UserAccountState.ACTIVE,
      emailVerificado: true,
      authCredential: { create: { passwordHash: 'integration-not-used' } },
    },
  });

  try {
    let executions = 0;
    const key = randomUUID();
    const request = new Request('http://localhost/api/test-command', {
      method: 'POST',
      headers: { 'Idempotency-Key': key },
    });
    const run = (body: unknown) =>
      withIdempotency({
        request,
        routeId: 'test.command',
        principalKind: PrincipalKind.USER,
        principalId: user.id,
        body,
        execute: async (_tx, context) => {
          executions += 1;
          return successOutcome({ executions }, context.meta, 201);
        },
      });

    const first = await run({ value: 1 });
    const firstBytes = Buffer.from(await first.arrayBuffer());
    const replay = await run({ value: 1 });
    const replayBytes = Buffer.from(await replay.arrayBuffer());
    assert.equal(executions, 1);
    assert.deepEqual(replayBytes, firstBytes);
    assert.equal(replay.status, first.status);

    const collision = await run({ value: 2 });
    assert.equal(collision.status, 409);
    assert.equal((await collision.json()).error.code, 'IDEMPOTENCY_KEY_REUSED');

    let releaseExecution!: () => void;
    let markStarted!: () => void;
    const started = new Promise<void>((resolve) => { markStarted = resolve; });
    const release = new Promise<void>((resolve) => { releaseExecution = resolve; });
    const inFlightKey = randomUUID();
    const inFlightRequest = new Request('http://localhost/api/slow-command', {
      method: 'POST',
      headers: { 'Idempotency-Key': inFlightKey },
    });
    const firstSlow = withIdempotency({
      request: inFlightRequest,
      routeId: 'test.slow',
      principalKind: PrincipalKind.USER,
      principalId: user.id,
      body: {},
      execute: async (_tx, context) => {
        markStarted();
        await release;
        return successOutcome({ done: true }, context.meta);
      },
    });
    await started;
    const secondSlow = await withIdempotency({
      request: inFlightRequest,
      routeId: 'test.slow',
      principalKind: PrincipalKind.USER,
      principalId: user.id,
      body: {},
      execute: async (_tx, context) => successOutcome({ impossible: true }, context.meta),
    });
    assert.equal(secondSlow.status, 409);
    const retryAfter = Number(secondSlow.headers.get('retry-after'));
    releaseExecution();
    assert.equal((await firstSlow).status, 200);
    assert.ok(retryAfter >= 1 && retryAfter <= 30);

    const crashKey = randomUUID();
    const crashRequest = new Request('http://localhost/api/crash-command', {
      method: 'POST', headers: { 'Idempotency-Key': crashKey },
    });
    await assert.rejects(withIdempotency({
      request: crashRequest, routeId: 'test.crash', principalKind: PrincipalKind.USER,
      principalId: user.id, body: { value: 1 },
      execute: async () => { throw new Error('simulated worker crash'); },
    }));
    const abandoned = await prisma.idempotencyRecord.findUniqueOrThrow({
      where: { principalKind_principalId_routeId_key: {
        principalKind: PrincipalKind.USER, principalId: user.id, routeId: 'test.crash', key: crashKey,
      } },
    });
    assert.equal(abandoned.status, 'IN_FLIGHT');
    await prisma.idempotencyRecord.update({
      where: { id: abandoned.id }, data: { leaseExpiresAt: new Date(Date.now() - 1_000) },
    });
    const recovered = await withIdempotency({
      request: crashRequest, routeId: 'test.crash', principalKind: PrincipalKind.USER,
      principalId: user.id, body: { value: 1 },
      execute: async (_tx, context) => successOutcome({ recovered: true }, context.meta),
    });
    assert.equal(recovered.status, 200);
    assert.equal((await prisma.idempotencyRecord.findUniqueOrThrow({ where: { id: abandoned.id } })).attempts, 2);

    const expiredKey = randomUUID();
    const expiredRequest = new Request('http://localhost/api/expired-command', {
      method: 'POST', headers: { 'Idempotency-Key': expiredKey },
    });
    await withIdempotency({
      request: expiredRequest, routeId: 'test.expired', principalKind: PrincipalKind.USER,
      principalId: user.id, body: {}, execute: async (_tx, context) => successOutcome({}, context.meta),
    });
    await prisma.idempotencyRecord.updateMany({
      where: { principalId: user.id, routeId: 'test.expired', key: expiredKey },
      data: { expiresAt: new Date(Date.now() - 1_000) },
    });
    assert.ok(await cleanupExpiredIdempotencyRecords() >= 1);
    assert.equal(await prisma.idempotencyRecord.count({ where: { principalId: user.id, routeId: 'test.expired', key: expiredKey } }), 0);

    const commandId = randomUUID();
    const mailInput = {
      commandId,
      template: AuthMailTemplate.ACTIVATION,
      recipient: user.email,
      token: randomBytes(32).toString('hex'),
      expiresAt: new Date(Date.now() + 60_000),
      tenantId: user.tenantId,
      recipientNombre: user.nombre,
      recipientRol: user.rol,
    };
    await prisma.$transaction((tx) => materializeAuthMail(tx, mailInput));
    await assert.rejects(prisma.$transaction((tx) => materializeAuthMail(tx, mailInput)));
    assert.equal(await prisma.authMailDelivery.count({ where: { commandId } }), 1);

    const sentTokens: string[] = [];
    const dispatched = await dispatchOneAuthMail('test-worker', {
      send: async ({ recipient, token }) => {
        assert.equal(recipient, user.email);
        sentTokens.push(token);
      },
    });
    assert.equal(dispatched, true);
    assert.deepEqual(sentTokens, [mailInput.token]);
    const sentDelivery = await prisma.authMailDelivery.findFirstOrThrow({ where: { commandId } });
    assert.equal(sentDelivery.status, 'SENT');
    assert.equal(sentDelivery.tokenCiphertext, null);
    assert.equal(await dispatchOneAuthMail('test-worker', { send: async () => assert.fail('nothing pending') }), false);

    const rateRoute = `test.rate.${suffix}`;
    const rateRequest = new NextRequest('http://localhost/api/auth/verify-token', {
      headers: { 'x-forwarded-for': '192.0.2.10' },
    });
    await enforceAuthRateLimit(rateRequest, rateRoute, 'subject', 2);
    await enforceAuthRateLimit(rateRequest, rateRoute, 'subject', 2);
    await assert.rejects(enforceAuthRateLimit(rateRequest, rateRoute, 'subject', 2));

    const sessionOne = await issueAccessSession({
      kind: 'USER',
      id: user.id,
      tenantId: tenant.id, tenantAccessEpoch: 0,
      role: user.rol,
      authEpoch: user.authEpoch,
      email: user.email,
    });
    const sessionTwo = await issueAccessSession({
      kind: 'USER',
      id: user.id,
      tenantId: tenant.id, tenantAccessEpoch: 0,
      role: user.rol,
      authEpoch: user.authEpoch,
      email: user.email,
    });
    const requestFor = (token: string) =>
      new NextRequest('http://localhost/api/auth/session-state', {
        headers: { authorization: `Bearer ${token}` },
      });
    assert.equal((await authenticateRequest(requestFor(sessionOne.accessToken))).sessionId, sessionOne.sessionId);
    assert.equal((await authenticateRequest(requestFor(sessionTwo.accessToken))).sessionId, sessionTwo.sessionId);

    await prisma.sessionRevocation.create({
      data: {
        sessionId: sessionOne.sessionId,
        principalKind: PrincipalKind.USER,
        principalId: user.id,
        tenantId: tenant.id,
        authEpoch: user.authEpoch,
        reason: RevocationReason.LOGOUT,
      },
    });
    await assert.rejects(authenticateRequest(requestFor(sessionOne.accessToken)));
    assert.equal((await authenticateRequest(requestFor(sessionTwo.accessToken))).sessionId, sessionTwo.sessionId);

    await prisma.usuario.update({ where: { id: user.id }, data: { authEpoch: { increment: 1 } } });
    await assert.rejects(authenticateRequest(requestFor(sessionTwo.accessToken)));

    const raceTicket = await prisma.ticket.create({
      data: { tenantId: tenant.id, titulo: 'Assignment race integration' },
    });
    const firstRaceSession = await issueAccessSession({
      kind: 'USER', id: user.id, tenantId: tenant.id, tenantAccessEpoch: 0, role: user.rol,
      authEpoch: user.authEpoch + 1, email: user.email,
    });
    const secondRaceSession = await issueAccessSession({
      kind: 'USER', id: secondUser.id, tenantId: tenant.id, tenantAccessEpoch: 0, role: secondUser.rol,
      authEpoch: secondUser.authEpoch, email: secondUser.email,
    });
    const assignmentRequest = (token: string, key: string) => new NextRequest(
      `http://localhost/api/tickets/${raceTicket.id}/asignar`,
      { method: 'PATCH', headers: { authorization: `Bearer ${token}`, 'idempotency-key': key } },
    );
    const firstRaceKey = randomUUID();
    const secondRaceKey = randomUUID();
    const [raceOne, raceTwo] = await Promise.all([
      assignTicket(assignmentRequest(firstRaceSession.accessToken, firstRaceKey), { params: { id: String(raceTicket.id) } }),
      assignTicket(assignmentRequest(secondRaceSession.accessToken, secondRaceKey), { params: { id: String(raceTicket.id) } }),
    ]);
    assert.deepEqual([raceOne.status, raceTwo.status].sort(), [200, 409]);

    // Ticket 3 (mutation-producers): the winning assign must produce exactly
    // one DomainEvent at aggregateVersion 2 (Ticket started at version 1) with
    // changeKinds=['assigned'], and materialize deliveries for the admin/support
    // role rooms plus the new assignee's identity room, all tenant-prefixed.
    const assignEvents = await prisma.domainEvent.findMany({
      where: { tenantId: tenant.id, aggregateType: 'TICKET', aggregateId: String(raceTicket.id) },
    });
    assert.equal(assignEvents.length, 1);
    assert.equal(assignEvents[0].aggregateVersion, 2);
    assert.deepEqual(assignEvents[0].changeKinds, ['assigned']);
    const assignDeliveries = await prisma.eventDelivery.findMany({
      where: { eventId: assignEvents[0].eventId },
    });
    const destinationKeys = assignDeliveries.map((d) => d.destinationKey).sort();
    const winnerId = raceOne.status === 200 ? user.id : secondUser.id;
    assert.deepEqual(destinationKeys, [
      `tenant:${tenant.id}:role:admin`, `tenant:${tenant.id}:role:support`, `tenant:${tenant.id}:ticket:${raceTicket.id}`,
      `tenant:${tenant.id}:tickets`, `tenant:${tenant.id}:user:${winnerId}`,
    ].sort());
    assert.deepEqual(assignEvents[0].queryKeys, [
      `tenant:${tenant.id}:tickets:list`, `tenant:${tenant.id}:tickets:detail:${raceTicket.id}`, `tenant:${tenant.id}:tickets:assigned:${winnerId}`,
    ]);
    assert.deepEqual(assignEvents[0].beforeScopes, [
      { family: 'automatic', roomType: 'role', role: 'admin' },
      { family: 'automatic', roomType: 'role', role: 'support' },
      { family: 'subscribe', scopeType: 'tickets' },
      { family: 'subscribe', scopeType: 'ticket', resourceId: String(raceTicket.id) },
    ]);
    assert.deepEqual(assignEvents[0].afterScopes, [
      ...(assignEvents[0].beforeScopes as any[]),
      { family: 'automatic', roomType: 'identity', principalType: 'user', principalId: winnerId },
    ]);
    assert.deepEqual(assignEvents[0].payload, { ticketId: raceTicket.id, asignadoA: winnerId, estado: 'EN_REVISION' });
    assert.ok(assignDeliveries.every((delivery) => delivery.orderingKey === `TICKET:${raceTicket.id}` && delivery.expiresAt === null));

    const losing = raceOne.status === 409
      ? { token: firstRaceSession.accessToken, key: firstRaceKey, response: raceOne }
      : { token: secondRaceSession.accessToken, key: secondRaceKey, response: raceTwo };
    const losingBytes = Buffer.from(await losing.response.arrayBuffer());
    const losingReplay = await assignTicket(assignmentRequest(losing.token, losing.key), { params: { id: String(raceTicket.id) } });
    assert.deepEqual(Buffer.from(await losingReplay.arrayBuffer()), losingBytes);

    const beforeLegacyStatus = await prisma.ticket.findUniqueOrThrow({ where: { id: raceTicket.id } });
    const retired = await legacyTicketStatus(new NextRequest(
      `http://localhost/api/tickets/${raceTicket.id}/status`,
      { method: 'PATCH', headers: { authorization: `Bearer ${firstRaceSession.accessToken}` }, body: JSON.stringify({ estado: 'CERRADO' }) },
    ));
    assert.equal(retired.status, 410);
    assert.equal((await retired.json()).error.code, 'ENDPOINT_RETIRED');
    assert.equal((await prisma.ticket.findUniqueOrThrow({ where: { id: raceTicket.id } })).estado, beforeLegacyStatus.estado);

    const otherTenant = await prisma.tenant.create({ data: { status: TenantStatus.ACTIVE, slug: `other-${suffix}`, nombre: 'Other tenant' } });
    const otherTicket = await prisma.ticket.create({ data: { tenantId: otherTenant.id, titulo: 'Hidden ticket' } });
    const crossTenant = await assignTicket(
      assignmentRequest(firstRaceSession.accessToken, randomUUID()),
      { params: { id: String(otherTicket.id) } },
    );
    assert.equal(crossTenant.status, 404);
    assert.equal((await crossTenant.json()).error.code, 'NOT_FOUND');
    // Negative case for ticket 3 tenant-match requirement: a rejected cross-tenant
    // assign attempt must not have persisted any DomainEvent for the other tenant's
    // ticket (nothing partially committed before the tenant check failed).
    const crossTenantEvents = await prisma.domainEvent.findMany({
      where: { tenantId: otherTenant.id, aggregateType: 'TICKET', aggregateId: String(otherTicket.id) },
    });
    assert.equal(crossTenantEvents.length, 0);
    await prisma.eventDelivery.deleteMany({ where: { tenantId: otherTenant.id } });
    await prisma.domainEvent.deleteMany({ where: { tenantId: otherTenant.id } });
    await prisma.ticket.delete({ where: { id: otherTicket.id } });
    await prisma.tenant.delete({ where: { id: otherTenant.id } });
  } finally {
    await prisma.authMailDelivery.deleteMany({ where: { recipient: { in: [user.email, secondUser.email] } } });
    await prisma.idempotencyRecord.deleteMany({ where: { principalId: { in: [user.id, secondUser.id] } } });
    await prisma.sessionRevocation.deleteMany({ where: { principalId: { in: [user.id, secondUser.id] } } });
    await prisma.principalRevocation.deleteMany({ where: { principalId: { in: [user.id, secondUser.id] } } });
    await prisma.authRateLimit.deleteMany({ where: { routeId: `test.rate.${suffix}` } });
    await prisma.eventDelivery.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.domainEvent.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.ticket.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.auditLog.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.usuario.deleteMany({ where: { id: { in: [user.id, secondUser.id] } } });
    await prisma.tenant.delete({ where: { id: tenant.id } });
  }
});

test('a suspended tenant blocks renew via REST immediately, independent of the realtime worker', async () => {
  // No realtime-worker process is started anywhere in this suite: the worker
  // only cuts sockets that are already connected. This proves the REST
  // boundary itself (ticket 2's assertTenantAccessible, exercised through the
  // real /api/auth/renew route) rejects a suspended tenant on its own, with
  // nothing running that could be mistaken for the worker doing the blocking.
  const suffix = `auth-tenant-suspend-${Date.now()}-${process.pid}`;
  const tenant = await prisma.tenant.create({
    data: { status: TenantStatus.ACTIVE, slug: `auth-ts-${suffix}`, nombre: `Suspend ${suffix}` },
  });
  const user = await prisma.usuario.create({
    data: {
      tenantId: tenant.id,
      email: `${suffix}@example.test`,
      rut: `rut-${suffix}`,
      rol: RolUsuario.ADMIN,
      nombre: suffix,
      telefono: '1',
      emailVerificado: true,
      accountState: UserAccountState.ACTIVE,
    },
  });
  try {
    const issueSession = () => issueAccessSession({
      kind: 'USER',
      id: user.id,
      tenantId: tenant.id,
      tenantAccessEpoch: 0,
      role: user.rol,
      authEpoch: user.authEpoch,
      email: user.email,
    });
    const renewRequest = (accessToken: string) => new NextRequest('http://localhost/api/auth/renew', {
      method: 'POST',
      headers: { authorization: `Bearer ${accessToken}`, 'content-type': 'application/json', 'idempotency-key': randomUUID() },
      body: '{}',
    });
    const activeSession = await issueSession();
    assert.equal((await renewRoute(renewRequest(activeSession.accessToken))).status, 200);

    await prisma.tenant.update({ where: { id: tenant.id }, data: { status: TenantStatus.SUSPENDED, accessEpoch: { increment: 1 } } });
    const suspendedSession = await issueSession();
    const suspended = await renewRoute(renewRequest(suspendedSession.accessToken));
    assert.equal(suspended.status, 401);
    assert.equal((await suspended.json()).error?.code, 'TENANT_SUSPENDED');

    await prisma.tenant.update({ where: { id: tenant.id }, data: { status: TenantStatus.ACTIVE } });
    // suspendedSession was minted with tenantAccessEpoch 0, which is now stale
    // (the SUSPENDED update above bumped accessEpoch) — reactivating the
    // tenant must not let that stale token slip back in.
    const staleEpoch = await renewRoute(renewRequest(suspendedSession.accessToken));
    assert.equal(staleEpoch.status, 401);
    assert.equal((await staleEpoch.json()).error?.code, 'TENANT_ACCESS_STALE');
  } finally {
    await prisma.idempotencyRecord.deleteMany({ where: { principalId: user.id } });
    await prisma.sessionRevocation.deleteMany({ where: { principalId: user.id } });
    await prisma.eventDelivery.deleteMany({ where: { event: { tenantId: tenant.id } } });
    await prisma.domainEvent.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.auditLog.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.usuario.delete({ where: { id: user.id } });
    await prisma.tenant.delete({ where: { id: tenant.id } });
  }
});

test('one-shot activation/reset replay and password credential CAS are durable', async () => {
  const suffix = `auth-one-shot-${Date.now()}-${process.pid}`;
  const tenant = await prisma.tenant.create({ data: { status: TenantStatus.ACTIVE, slug: suffix, nombre: suffix } });
  const activationToken = randomBytes(32).toString('hex');
  const resetToken = randomBytes(32).toString('hex');
  const currentPassword = 'Current1!Password';
  const users = await Promise.all([
    prisma.usuario.create({ data: {
      tenantId: tenant.id, email: `activate-${suffix}@example.test`, nombre: 'Activate', rut: `A-${suffix}`,
      telefono: '1', rol: RolUsuario.ADMIN, activo: false, accountState: UserAccountState.DISABLED, emailVerificado: false,
      authCredential: { create: { passwordHash: await hashPassword('Temporary1!'), activationTokenHash: hashAuthToken(activationToken), activationExpiresAt: new Date(Date.now() + 60_000) } },
    } }),
    prisma.usuario.create({ data: {
      tenantId: tenant.id, email: `reset-${suffix}@example.test`, nombre: 'Reset', rut: `R-${suffix}`,
      telefono: '2', rol: RolUsuario.ADMIN, activo: true, accountState: UserAccountState.ACTIVE, emailVerificado: true,
      authCredential: { create: { passwordHash: await hashPassword('OldReset1!'), resetTokenHash: hashAuthToken(resetToken), resetExpiresAt: new Date(Date.now() + 60_000) } },
    } }),
    prisma.usuario.create({ data: {
      tenantId: tenant.id, email: `cas-${suffix}@example.test`, nombre: 'CAS', rut: `C-${suffix}`,
      telefono: '3', rol: RolUsuario.ADMIN, activo: true, accountState: UserAccountState.ACTIVE, emailVerificado: true,
      authCredential: { create: { passwordHash: await hashPassword(currentPassword) } },
    } }),
  ]);
  const [activationUser, resetUser, casUser] = users;
  const anonymousIds = [
    anonymousPrincipalId(hashAuthToken(activationToken)),
    anonymousPrincipalId(hashAuthToken(resetToken)),
  ];
  const jsonRequest = (url: string, body: unknown, key: string, token?: string) => new NextRequest(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'idempotency-key': key, 'x-forwarded-for': `198.51.100.${token ? '11' : '10'}`, ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
  try {
    const activateKey = randomUUID();
    const activateBody = { token: activationToken, password: 'Activated1!Password' };
    const activation = await activateAccount(jsonRequest('http://localhost/api/auth/activate', activateBody, activateKey));
    const activationBytes = Buffer.from(await activation.arrayBuffer());
    const activationReplay = await activateAccount(jsonRequest('http://localhost/api/auth/activate', activateBody, activateKey));
    assert.equal(activation.status, 200);
    assert.equal(activationReplay.status, 200);
    assert.deepEqual(Buffer.from(await activationReplay.arrayBuffer()), activationBytes);
    assert.equal((await activateAccount(jsonRequest('http://localhost/api/auth/activate', activateBody, randomUUID()))).status, 401);

    const resetKey = randomUUID();
    const resetBody = { token: resetToken, password: 'ResetDone1!Password' };
    const reset = await resetPassword(jsonRequest('http://localhost/api/auth/reset-password', resetBody, resetKey));
    const resetBytes = Buffer.from(await reset.arrayBuffer());
    const resetReplay = await resetPassword(jsonRequest('http://localhost/api/auth/reset-password', resetBody, resetKey));
    assert.equal(reset.status, 200);
    assert.deepEqual(Buffer.from(await resetReplay.arrayBuffer()), resetBytes);
    assert.equal((await resetPassword(jsonRequest('http://localhost/api/auth/reset-password', resetBody, randomUUID()))).status, 401);

    const sessionOne = await issueAccessSession({ kind: 'USER', id: casUser.id, tenantId: tenant.id, tenantAccessEpoch: 0, role: casUser.rol, authEpoch: 0, email: casUser.email });
    const sessionTwo = await issueAccessSession({ kind: 'USER', id: casUser.id, tenantId: tenant.id, tenantAccessEpoch: 0, role: casUser.rol, authEpoch: 0, email: casUser.email });
    const [changeOne, changeTwo] = await Promise.all([
      changePassword(jsonRequest('http://localhost/api/auth/change-password', { currentPassword, newPassword: 'WinnerOne1!' }, randomUUID(), sessionOne.accessToken)),
      changePassword(jsonRequest('http://localhost/api/auth/change-password', { currentPassword, newPassword: 'WinnerTwo2!' }, randomUUID(), sessionTwo.accessToken)),
    ]);
    assert.deepEqual([changeOne.status, changeTwo.status].sort(), [200, 409]);
    const credential = await prisma.authCredential.findUniqueOrThrow({ where: { userId: casUser.id } });
    const refreshedUser = await prisma.usuario.findUniqueOrThrow({ where: { id: casUser.id } });
    assert.equal(credential.credentialVersion, 2);
    assert.equal(refreshedUser.authEpoch, 1);
    assert.equal(await prisma.auditLog.count({ where: { tenantId: tenant.id, accion: 'auth.changePassword', usuarioId: casUser.id } }), 1);
  } finally {
    await prisma.authRateLimit.deleteMany({ where: { routeId: { in: ['auth.activate', 'auth.resetPassword'] } } });
    await prisma.idempotencyRecord.deleteMany({ where: { OR: [{ principalId: { in: users.map(({ id }) => id) } }, { principalId: { in: anonymousIds } }] } });
    await prisma.sessionRevocation.deleteMany({ where: { principalId: { in: users.map(({ id }) => id) } } });
    await prisma.principalRevocation.deleteMany({ where: { principalId: { in: users.map(({ id }) => id) } } });
    await prisma.eventDelivery.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.domainEvent.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.auditLog.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.usuario.deleteMany({ where: { id: { in: users.map(({ id }) => id) } } });
    await prisma.tenant.delete({ where: { id: tenant.id } });
  }
});

test('direct GET resources hide cross-tenant equipment, spaces and tickets', async () => {
  const suffix = `read-scope-${Date.now()}-${process.pid}`;
  const [ownTenant, foreignTenant] = await Promise.all([
    prisma.tenant.create({ data: { status: TenantStatus.ACTIVE, slug: `own-${suffix}`, nombre: 'Own' } }),
    prisma.tenant.create({ data: { status: TenantStatus.ACTIVE, slug: `foreign-${suffix}`, nombre: 'Foreign' } }),
  ]);
  const support = await prisma.usuario.create({ data: {
    tenantId: ownTenant.id, email: `reader-${suffix}@example.test`, nombre: 'Reader', rut: `READ-${suffix}`,
    telefono: '4', rol: RolUsuario.SOPORTE_TECNICO, activo: true, accountState: UserAccountState.ACTIVE, emailVerificado: true,
    authCredential: { create: { passwordHash: await hashPassword('Reader1!Password') } },
  } });
  const floor = await prisma.piso.create({ data: { tenantId: foreignTenant.id, numero: 9, tipo: 'LABORATORIO', nombre: 'Hidden floor' } });
  const laboratory = await prisma.laboratorio.create({ data: { tenantId: foreignTenant.id, nombre: 'Hidden lab', pisoId: floor.id } });
  const equipmentType = await prisma.tipoEquipo.create({ data: { tenantId: foreignTenant.id, nombre: `Hidden type ${suffix}` } });
  const equipment = await prisma.equipo.create({ data: {
    tenantId: foreignTenant.id, tipoId: equipmentType.id, laboratorioId: laboratory.id, codigoQR: `HIDDEN-${suffix}`,
  } });
  await prisma.historialEquipo.create({ data: { tenantId: foreignTenant.id, equipoId: equipment.id, accion: 'CREADO' } });
  const ticket = await prisma.ticket.create({ data: { tenantId: foreignTenant.id, titulo: 'Hidden ticket', asignadoA: support.id } });
  const session = await issueAccessSession({
    kind: 'USER', id: support.id, tenantId: ownTenant.id, tenantAccessEpoch: 0, role: support.rol,
    authEpoch: support.authEpoch, email: support.email,
  });
  const request = (path: string) => new NextRequest(`http://localhost${path}`, {
    headers: { authorization: `Bearer ${session.accessToken}` },
  });
  try {
    const responses = await Promise.all([
      equipmentByQr(request(`/api/equipos_api/qr/${equipment.codigoQR}`), { params: { code: equipment.codigoQR! } }),
      equipmentHistory(request(`/api/equipos/${equipment.id}/historial`), { params: { id: String(equipment.id) } }),
      laboratoryDetail(request(`/api/laboratorios/${laboratory.id}`), { params: { id: String(laboratory.id) } }),
      ticketDetail(request(`/api/tickets/${ticket.id}`), { params: { id: String(ticket.id) } }),
    ]);
    assert.deepEqual(responses.map(({ status }) => status), [404, 404, 404, 404]);
    for (const response of responses) assert.equal((await response.json()).error.code, 'NOT_FOUND');
  } finally {
    await prisma.ticket.delete({ where: { id: ticket.id } });
    await prisma.historialEquipo.deleteMany({ where: { tenantId: foreignTenant.id } });
    await prisma.equipo.delete({ where: { id: equipment.id } });
    await prisma.laboratorio.delete({ where: { id: laboratory.id } });
    await prisma.piso.delete({ where: { id: floor.id } });
    await prisma.tipoEquipo.delete({ where: { id: equipmentType.id } });
    await prisma.usuario.delete({ where: { id: support.id } });
    await prisma.tenant.deleteMany({ where: { id: { in: [ownTenant.id, foreignTenant.id] } } });
  }
});

test('ticket release and item transitions reject invalid source states', async () => {
  const suffix = `state-machine-${Date.now()}-${process.pid}`;
  const tenant = await prisma.tenant.create({ data: { status: TenantStatus.ACTIVE, slug: suffix, nombre: suffix } });
  const support = await prisma.usuario.create({ data: {
    tenantId: tenant.id, email: `state-${suffix}@example.test`, nombre: 'State support', rut: `STATE-${suffix}`,
    telefono: '5', rol: RolUsuario.SOPORTE_TECNICO, activo: true, accountState: UserAccountState.ACTIVE, emailVerificado: true,
    authCredential: { create: { passwordHash: await hashPassword('State1!Password') } },
  } });
  const equipmentType = await prisma.tipoEquipo.create({ data: { tenantId: tenant.id, nombre: `State type ${suffix}` } });
  const equipment = await prisma.equipo.create({ data: { tenantId: tenant.id, tipoId: equipmentType.id, codigoQR: `STATE-${suffix}` } });
  const ticket = await prisma.ticket.create({ data: {
    tenantId: tenant.id, titulo: 'Closed source state', estado: 'CERRADO', asignadoA: support.id, asignadoANombre: support.nombre,
  } });
  const item = await prisma.ticketEquipoItem.create({ data: {
    tenantId: tenant.id, ticketId: ticket.id, equipoId: equipment.id, descripcionFalla: 'Test', estado: 'PENDIENTE',
  } });
  const session = await issueAccessSession({ kind: 'USER', id: support.id, tenantId: tenant.id, tenantAccessEpoch: 0, role: support.rol, authEpoch: 0, email: support.email });
  const mutation = (path: string, body: unknown) => new NextRequest(`http://localhost${path}`, {
    method: 'PATCH', headers: { authorization: `Bearer ${session.accessToken}`, 'content-type': 'application/json', 'idempotency-key': randomUUID() },
    body: JSON.stringify(body),
  });
  try {
    const release = await releaseTicket(mutation(`/api/tickets/${ticket.id}/liberar`, {}), { params: { id: String(ticket.id) } });
    assert.equal(release.status, 409);
    const start = await updateTicketItem(mutation(`/api/tickets/items/${item.id}`, { action: 'start_repair', qrCode: equipment.codigoQR }), { params: { id: String(item.id) } });
    assert.equal(start.status, 409);
    const resolve = await updateTicketItem(mutation(`/api/tickets/items/${item.id}`, { action: 'mark_resolved', notasTecnico: 'Done' }), { params: { id: String(item.id) } });
    assert.equal(resolve.status, 409);
    const invalidPost = (path: string, body: unknown) => new NextRequest(`http://localhost${path}`, {
      method: 'POST', headers: { authorization: `Bearer ${session.accessToken}`, 'content-type': 'application/json', 'idempotency-key': randomUUID() }, body: JSON.stringify(body),
    });
    const legacyStart = await startTicketRepair(invalidPost(`/api/tickets/${ticket.id}/start-repair`, { qrCode: equipment.codigoQR }), { params: { id: String(ticket.id) } });
    assert.equal(legacyStart.status, 409);
    const closeAgain = await closeTicket(invalidPost(`/api/tickets/${ticket.id}/close`, {}), { params: { id: String(ticket.id) } });
    assert.equal(closeAgain.status, 409);
    assert.equal(await prisma.domainEvent.count({ where: { tenantId: tenant.id } }), 0);
    assert.equal((await prisma.ticket.findUniqueOrThrow({ where: { id: ticket.id } })).estado, 'CERRADO');
    assert.equal((await prisma.ticketEquipoItem.findUniqueOrThrow({ where: { id: item.id } })).estado, 'PENDIENTE');
  } finally {
    await prisma.idempotencyRecord.deleteMany({ where: { principalId: support.id } });
    await prisma.ticketEquipoItem.delete({ where: { id: item.id } });
    await prisma.ticket.delete({ where: { id: ticket.id } });
    await prisma.equipo.delete({ where: { id: equipment.id } });
    await prisma.tipoEquipo.delete({ where: { id: equipmentType.id } });
    await prisma.usuario.delete({ where: { id: support.id } });
    await prisma.tenant.delete({ where: { id: tenant.id } });
  }
});

test('ticket.item.update emits an ordered item/equipment event pair and rejects a foreign item', async () => {
  const suffix = `item-events-${Date.now()}-${process.pid}`;
  const [tenant, foreignTenant] = await Promise.all([
    prisma.tenant.create({ data: { status: TenantStatus.ACTIVE, slug: `item-${suffix}`, nombre: suffix } }),
    prisma.tenant.create({ data: { status: TenantStatus.ACTIVE, slug: `item-foreign-${suffix}`, nombre: `Foreign ${suffix}` } }),
  ]);
  const support = await prisma.usuario.create({ data: {
    tenantId: tenant.id, email: `item-${suffix}@example.test`, nombre: 'Item support', rut: `ITEM-${suffix}`,
    telefono: '9', rol: RolUsuario.SOPORTE_TECNICO, activo: true, accountState: UserAccountState.ACTIVE, emailVerificado: true,
    authCredential: { create: { passwordHash: 'integration-not-used' } },
  } });
  const type = await prisma.tipoEquipo.create({ data: { tenantId: tenant.id, nombre: `Item type ${suffix}` } });
  const equipment = await prisma.equipo.create({ data: { tenantId: tenant.id, tipoId: type.id, codigoQR: `ITEM-${suffix}`, estadoTecnico: 'FALLA_REPORTADA' } });
  const ticket = await prisma.ticket.create({ data: { tenantId: tenant.id, titulo: 'Item events', estado: 'EN_REVISION', asignadoA: support.id, asignadoANombre: support.nombre } });
  const item = await prisma.ticketEquipoItem.create({ data: { tenantId: tenant.id, ticketId: ticket.id, equipoId: equipment.id, descripcionFalla: 'Broken' } });
  const foreignType = await prisma.tipoEquipo.create({ data: { tenantId: foreignTenant.id, nombre: `Foreign item type ${suffix}` } });
  const foreignEquipment = await prisma.equipo.create({ data: { tenantId: foreignTenant.id, tipoId: foreignType.id, codigoQR: `FOREIGN-ITEM-${suffix}` } });
  const foreignTicket = await prisma.ticket.create({ data: { tenantId: foreignTenant.id, titulo: 'Foreign item' } });
  const foreignItem = await prisma.ticketEquipoItem.create({ data: { tenantId: foreignTenant.id, ticketId: foreignTicket.id, equipoId: foreignEquipment.id, descripcionFalla: 'Foreign' } });
  const session = await issueAccessSession({ kind: 'USER', id: support.id, tenantId: tenant.id, tenantAccessEpoch: 0, role: support.rol, authEpoch: support.authEpoch, email: support.email });
  const request = (id: number, body: unknown) => new NextRequest(`http://localhost/api/tickets/items/${id}`, {
    method: 'PATCH', headers: { authorization: `Bearer ${session.accessToken}`, 'content-type': 'application/json', 'idempotency-key': randomUUID() }, body: JSON.stringify(body),
  });
  try {
    assert.equal((await updateTicketItem(request(item.id, { action: 'start_repair', qrCode: equipment.codigoQR }), { params: { id: String(item.id) } })).status, 200);
    assert.equal((await updateTicketItem(request(item.id, { action: 'mark_resolved', notasTecnico: 'Fixed' }), { params: { id: String(item.id) } })).status, 200);
    assert.equal((await updateTicketItem(request(foreignItem.id, { action: 'start_repair', qrCode: foreignEquipment.codigoQR }), { params: { id: String(foreignItem.id) } })).status, 404);

    const events = await prisma.domainEvent.findMany({ where: { tenantId: tenant.id, aggregateId: { in: [String(item.id), String(equipment.id)] } }, orderBy: { aggregateVersion: 'asc' } });
    assert.equal(events.filter((event) => event.aggregateType === 'TICKET_ITEM').length, 2);
    assert.equal(events.filter((event) => event.aggregateType === 'EQUIPMENT').length, 2);
    assert.deepEqual(events.filter((event) => event.aggregateType === 'TICKET_ITEM').map((event) => event.aggregateVersion), [2, 3]);
    assert.deepEqual(events.filter((event) => event.aggregateType === 'EQUIPMENT').map((event) => event.aggregateVersion), [2, 3]);
    for (const event of events.filter((candidate) => candidate.aggregateType === 'TICKET_ITEM')) {
      assert.deepEqual(event.queryKeys, [`tenant:${tenant.id}:tickets:detail:${ticket.id}`]);
      const deliveries = await prisma.eventDelivery.findMany({ where: { eventId: event.eventId } });
      assert.deepEqual(deliveries.map((delivery) => delivery.destinationKey).sort(), [
        `tenant:${tenant.id}:role:admin`, `tenant:${tenant.id}:role:support`, `tenant:${tenant.id}:ticket:${ticket.id}`,
        `tenant:${tenant.id}:tickets`, `tenant:${tenant.id}:user:${support.id}`,
      ].sort());
      assert.ok(deliveries.every((delivery) => delivery.orderingKey === `TICKET_ITEM:${item.id}`));
    }
    for (const event of events.filter((candidate) => candidate.aggregateType === 'EQUIPMENT')) {
      assert.deepEqual(event.queryKeys, [
        `tenant:${tenant.id}:equipment:list`, `tenant:${tenant.id}:equipment:detail:${equipment.id}`, `tenant:${tenant.id}:map:global`,
      ]);
      const deliveries = await prisma.eventDelivery.findMany({ where: { eventId: event.eventId } });
      assert.deepEqual(deliveries.map((delivery) => delivery.destinationKey).sort(), [
        `tenant:${tenant.id}:equipment:${equipment.id}`, `tenant:${tenant.id}:map`,
        `tenant:${tenant.id}:role:admin`, `tenant:${tenant.id}:role:support`,
      ].sort());
    }
    const itemVersions = events.filter((candidate) => candidate.aggregateType === 'TICKET_ITEM');
    assert.equal(await prisma.domainEvent.count({ where: { correlationId: itemVersions[0].correlationId } }), 2);
    const resolvedCommand = await prisma.domainEvent.findMany({ where: { correlationId: itemVersions[1].correlationId } });
    assert.deepEqual(resolvedCommand.map((event) => `${event.aggregateType}:${event.changeKinds.join('+')}`).sort(), [
      'EQUIPMENT:status', 'TICKET:status', 'TICKET_ITEM:status',
    ]);
    assert.equal(await prisma.domainEvent.count({ where: { tenantId: foreignTenant.id } }), 0);
  } finally {
    await prisma.eventDelivery.deleteMany({ where: { tenantId: { in: [tenant.id, foreignTenant.id] } } });
    await prisma.domainEvent.deleteMany({ where: { tenantId: { in: [tenant.id, foreignTenant.id] } } });
    await prisma.auditLog.deleteMany({ where: { tenantId: { in: [tenant.id, foreignTenant.id] } } });
    await prisma.idempotencyRecord.deleteMany({ where: { principalId: support.id } });
    await prisma.ticketEquipoItem.deleteMany({ where: { tenantId: { in: [tenant.id, foreignTenant.id] } } });
    await prisma.ticket.deleteMany({ where: { tenantId: { in: [tenant.id, foreignTenant.id] } } });
    await prisma.historialEquipo.deleteMany({ where: { tenantId: { in: [tenant.id, foreignTenant.id] } } });
    await prisma.equipo.deleteMany({ where: { tenantId: { in: [tenant.id, foreignTenant.id] } } });
    await prisma.tipoEquipo.deleteMany({ where: { tenantId: { in: [tenant.id, foreignTenant.id] } } });
    await prisma.usuario.delete({ where: { id: support.id } });
    await prisma.tenant.deleteMany({ where: { id: { in: [tenant.id, foreignTenant.id] } } });
  }
});

test('ticket.close normalizes every REPARADO equipo together, driven end-to-end through report/start_repair/mark_resolved/close (1 and 3 equipos)', async () => {
  const suffix = `multi-repair-${Date.now()}-${process.pid}`;
  const tenant = await prisma.tenant.create({ data: { status: TenantStatus.ACTIVE, slug: suffix, nombre: suffix } });
  const admin = await prisma.usuario.create({ data: {
    tenantId: tenant.id, email: `multi-admin-${suffix}@example.test`, nombre: 'Multi admin', rut: `MULTI-${suffix}`,
    telefono: '70', rol: RolUsuario.ADMIN, activo: true, accountState: UserAccountState.ACTIVE, emailVerificado: true,
    authCredential: { create: { passwordHash: 'integration-not-used' } },
  } });
  const type = await prisma.tipoEquipo.create({ data: { tenantId: tenant.id, nombre: `Multi type ${suffix}` } });
  const credential = await prisma.credencialDocente.create({ data: {
    tenantId: tenant.id, username: `multi-cred-${suffix}`, passwordHash: 'integration-not-used', descripcion: 'Multi lab',
  } });
  const lab = await prisma.laboratorio.create({ data: { tenantId: tenant.id, nombre: `Multi lab ${suffix}` } });
  const [anchor, second, third, solo] = await Promise.all([
    prisma.equipo.create({ data: { tenantId: tenant.id, tipoId: type.id, codigoQR: `ANCHOR-${suffix}`, credencialDocenteId: credential.id, laboratorioId: lab.id } }),
    prisma.equipo.create({ data: { tenantId: tenant.id, tipoId: type.id, codigoQR: `SECOND-${suffix}`, laboratorioId: lab.id } }),
    prisma.equipo.create({ data: { tenantId: tenant.id, tipoId: type.id, codigoQR: `THIRD-${suffix}`, laboratorioId: lab.id } }),
    prisma.equipo.create({ data: { tenantId: tenant.id, tipoId: type.id, codigoQR: `SOLO-${suffix}`, laboratorioId: lab.id } }),
  ]);
  const credentialSession = await issueAccessSession({
    kind: 'DESKTOP_CREDENTIAL', id: credential.id, tenantId: tenant.id, tenantAccessEpoch: 0, role: 'DESKTOP_CREDENTIAL',
    authEpoch: credential.authEpoch, username: credential.username,
  });
  const adminSession = await issueAccessSession({ kind: 'USER', id: admin.id, tenantId: tenant.id, tenantAccessEpoch: 0, role: admin.rol, authEpoch: admin.authEpoch, email: admin.email });
  const credRequest = (path: string, body: unknown) => new NextRequest(`http://localhost${path}`, {
    method: 'POST', headers: { authorization: `Bearer ${credentialSession.accessToken}`, 'content-type': 'application/json', 'idempotency-key': randomUUID() }, body: JSON.stringify(body),
  });
  const adminRequest = (path: string, method: string, body: unknown) => new NextRequest(`http://localhost${path}`, {
    method, headers: { authorization: `Bearer ${adminSession.accessToken}`, 'content-type': 'application/json', 'idempotency-key': randomUUID() }, body: JSON.stringify(body),
  });

  let ticketId: number | undefined;
  let soloTicketId: number | undefined;
  try {
    // ---- 3 equipos, reportados juntos: reparar de a uno (ver REPARADO en cada uno sin tocar los demas), cerrar y ver todos en OK ----
    const createResponse = await createTicket(credRequest('/api/tickets', {
      equipos: [anchor, second, third].map((eq) => ({ equipoId: eq.id, descripcion: `Falla ${eq.codigoQR}` })),
      titulo: 'Multi equipo', tipo: 'FALLA',
    }));
    assert.equal(createResponse.status, 201);
    ticketId = (await createResponse.json()).data.id;
    const items = await prisma.ticketEquipoItem.findMany({ where: { tenantId: tenant.id, ticketId } });
    assert.equal(items.length, 3);
    const itemFor = (equipoId: number) => items.find((item) => item.equipoId === equipoId)!;

    for (const eq of [anchor, second, third]) {
      const item = itemFor(eq.id);
      assert.equal((await updateTicketItem(adminRequest(`/api/tickets/items/${item.id}`, 'PATCH', { action: 'start_repair', qrCode: eq.codigoQR }), { params: { id: String(item.id) } })).status, 200);
      assert.equal((await prisma.equipo.findUniqueOrThrow({ where: { id: eq.id } })).estadoTecnico, 'EN_REPARACION');
      assert.equal((await updateTicketItem(adminRequest(`/api/tickets/items/${item.id}`, 'PATCH', { action: 'mark_resolved', notasTecnico: `Fixed ${eq.codigoQR}` }), { params: { id: String(item.id) } })).status, 200);
      assert.equal((await prisma.equipo.findUniqueOrThrow({ where: { id: eq.id } })).estadoTecnico, 'REPARADO');
      // Reparar un equipo no debe tocar a los demas que siguen en curso o ya reparados.
      for (const other of [anchor, second, third].filter((candidate) => candidate.id !== eq.id)) {
        const otherState = (await prisma.equipo.findUniqueOrThrow({ where: { id: other.id } })).estadoTecnico;
        assert.notEqual(otherState, 'OK', `${other.codigoQR} no debe normalizarse antes del cierre`);
      }
    }
    assert.equal((await prisma.ticket.findUniqueOrThrow({ where: { id: ticketId } })).estado, 'REPARADO');

    const closeResponse = await closeTicket(adminRequest(`/api/tickets/${ticketId}/close`, 'POST', { comentario: 'Listo' }), { params: { id: String(ticketId) } });
    assert.equal(closeResponse.status, 200);
    for (const eq of [anchor, second, third]) {
      assert.equal((await prisma.equipo.findUniqueOrThrow({ where: { id: eq.id } })).estadoTecnico, 'OK');
    }
    const closeEvent = await prisma.domainEvent.findFirstOrThrow({ where: { tenantId: tenant.id, aggregateType: 'TICKET', aggregateId: String(ticketId), changeKinds: { has: 'closed' } } });
    const closeCommandEvents = await prisma.domainEvent.findMany({ where: { tenantId: tenant.id, correlationId: closeEvent.correlationId } });
    // Los 3 equipos pasan a OK juntos, en la misma transaccion del cierre: un EquipmentChanged por equipo, mas el TicketChanged.
    assert.deepEqual(closeCommandEvents.map((event) => `${event.aggregateType}:${event.changeKinds.join('+')}`).sort(), [
      'EQUIPMENT:status', 'EQUIPMENT:status', 'EQUIPMENT:status', 'TICKET:closed',
    ]);
    assert.deepEqual(
      closeCommandEvents.filter((event) => event.aggregateType === 'EQUIPMENT').map((event) => event.aggregateId).sort(),
      [anchor, second, third].map((eq) => String(eq.id)).sort(),
    );
    const closeHistory = await prisma.historialEquipo.findMany({ where: { tenantId: tenant.id, equipoId: { in: [anchor.id, second.id, third.id] }, detalle: `Ticket #${ticketId} cerrado` } });
    assert.equal(closeHistory.length, 3);
    assert.ok(closeHistory.every((row) => row.estadoTecnicoAnterior === 'REPARADO' && row.estadoTecnicoNuevo === 'OK'));

    // ---- 1 equipo, el mismo camino real ----
    const soloCreateResponse = await createTicket(credRequest('/api/tickets', {
      equipos: [{ equipoId: solo.id, descripcion: `Falla ${solo.codigoQR}` }], titulo: 'Solo equipo', tipo: 'FALLA',
    }));
    assert.equal(soloCreateResponse.status, 201);
    soloTicketId = (await soloCreateResponse.json()).data.id;
    const soloItem = await prisma.ticketEquipoItem.findFirstOrThrow({ where: { tenantId: tenant.id, ticketId: soloTicketId } });
    assert.equal((await updateTicketItem(adminRequest(`/api/tickets/items/${soloItem.id}`, 'PATCH', { action: 'start_repair', qrCode: solo.codigoQR }), { params: { id: String(soloItem.id) } })).status, 200);
    assert.equal((await updateTicketItem(adminRequest(`/api/tickets/items/${soloItem.id}`, 'PATCH', { action: 'mark_resolved', notasTecnico: 'Fixed solo' }), { params: { id: String(soloItem.id) } })).status, 200);
    assert.equal((await prisma.equipo.findUniqueOrThrow({ where: { id: solo.id } })).estadoTecnico, 'REPARADO');
    assert.equal((await prisma.ticket.findUniqueOrThrow({ where: { id: soloTicketId } })).estado, 'REPARADO');
    assert.equal((await closeTicket(adminRequest(`/api/tickets/${soloTicketId}/close`, 'POST', {}), { params: { id: String(soloTicketId) } })).status, 200);
    assert.equal((await prisma.equipo.findUniqueOrThrow({ where: { id: solo.id } })).estadoTecnico, 'OK');
    const soloCloseEvent = await prisma.domainEvent.findFirstOrThrow({ where: { tenantId: tenant.id, aggregateType: 'TICKET', aggregateId: String(soloTicketId), changeKinds: { has: 'closed' } } });
    const soloCommandEvents = await prisma.domainEvent.findMany({ where: { tenantId: tenant.id, correlationId: soloCloseEvent.correlationId } });
    assert.deepEqual(soloCommandEvents.map((event) => `${event.aggregateType}:${event.changeKinds.join('+')}`).sort(), ['EQUIPMENT:status', 'TICKET:closed']);
  } finally {
    await prisma.eventDelivery.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.domainEvent.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.auditLog.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.idempotencyRecord.deleteMany({ where: { principalId: { in: [admin.id, credential.id] } } });
    await prisma.comentarioTicket.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.ticketEquipoItem.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.ticket.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.historialEquipo.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.equipo.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.laboratorio.delete({ where: { id: lab.id } });
    await prisma.credencialDocente.delete({ where: { id: credential.id } });
    await prisma.tipoEquipo.delete({ where: { id: type.id } });
    await prisma.usuario.delete({ where: { id: admin.id } });
    await prisma.tenant.delete({ where: { id: tenant.id } });
  }
});

test('ticket.close salta un equipo modificado externamente a OK (no lo toca, no falla); mark_resolved no retrocede un equipo ya en OK', async () => {
  const suffix = `repair-skip-${Date.now()}-${process.pid}`;
  const tenant = await prisma.tenant.create({ data: { status: TenantStatus.ACTIVE, slug: suffix, nombre: suffix } });
  const admin = await prisma.usuario.create({ data: {
    tenantId: tenant.id, email: `skip-admin-${suffix}@example.test`, nombre: 'Skip admin', rut: `SKIP-${suffix}`,
    telefono: '71', rol: RolUsuario.ADMIN, activo: true, accountState: UserAccountState.ACTIVE, emailVerificado: true,
    authCredential: { create: { passwordHash: 'integration-not-used' } },
  } });
  const type = await prisma.tipoEquipo.create({ data: { tenantId: tenant.id, nombre: `Skip type ${suffix}` } });
  const adminSession = await issueAccessSession({ kind: 'USER', id: admin.id, tenantId: tenant.id, tenantAccessEpoch: 0, role: admin.rol, authEpoch: admin.authEpoch, email: admin.email });
  const adminRequest = (path: string, method: string, body: unknown) => new NextRequest(`http://localhost${path}`, {
    method, headers: { authorization: `Bearer ${adminSession.accessToken}`, 'content-type': 'application/json', 'idempotency-key': randomUUID() }, body: JSON.stringify(body),
  });

  // ---- Parte A: close salta un equipo que otra via dejo en OK antes del cierre ----
  const equipoA = await prisma.equipo.create({ data: { tenantId: tenant.id, tipoId: type.id, codigoQR: `SKIP-A-${suffix}`, estadoTecnico: 'EN_REPARACION' } });
  const equipoB = await prisma.equipo.create({ data: { tenantId: tenant.id, tipoId: type.id, codigoQR: `SKIP-B-${suffix}`, estadoTecnico: 'EN_REPARACION' } });
  const ticket = await prisma.ticket.create({ data: { tenantId: tenant.id, titulo: 'Skip close', estado: 'EN_REVISION' } });
  const [itemA, itemB] = await Promise.all([
    prisma.ticketEquipoItem.create({ data: { tenantId: tenant.id, ticketId: ticket.id, equipoId: equipoA.id, descripcionFalla: 'A', estado: 'EN_REVISION' } }),
    prisma.ticketEquipoItem.create({ data: { tenantId: tenant.id, ticketId: ticket.id, equipoId: equipoB.id, descripcionFalla: 'B', estado: 'EN_REVISION' } }),
  ]);
  // ---- Parte B: mark_resolved no debe retroceder un equipo que ya esta en OK por otra via ----
  const equipoC = await prisma.equipo.create({ data: { tenantId: tenant.id, tipoId: type.id, codigoQR: `SKIP-C-${suffix}`, estadoTecnico: 'EN_REPARACION' } });
  const ticketC = await prisma.ticket.create({ data: { tenantId: tenant.id, titulo: 'No regression', estado: 'EN_REVISION' } });
  const itemC = await prisma.ticketEquipoItem.create({ data: { tenantId: tenant.id, ticketId: ticketC.id, equipoId: equipoC.id, descripcionFalla: 'C', estado: 'EN_REVISION' } });

  try {
    // Parte A: ambos items se resuelven por la ruta real; A y B quedan en REPARADO, el ticket pasa a REPARADO.
    assert.equal((await updateTicketItem(adminRequest(`/api/tickets/items/${itemA.id}`, 'PATCH', { action: 'mark_resolved', notasTecnico: 'Fixed A' }), { params: { id: String(itemA.id) } })).status, 200);
    assert.equal((await prisma.equipo.findUniqueOrThrow({ where: { id: equipoA.id } })).estadoTecnico, 'REPARADO');
    assert.equal((await prisma.ticket.findUniqueOrThrow({ where: { id: ticket.id } })).estado, 'EN_REVISION', 'el ticket no pasa a REPARADO hasta que el ultimo item se resuelva');
    assert.equal((await updateTicketItem(adminRequest(`/api/tickets/items/${itemB.id}`, 'PATCH', { action: 'mark_resolved', notasTecnico: 'Fixed B' }), { params: { id: String(itemB.id) } })).status, 200);
    assert.equal((await prisma.equipo.findUniqueOrThrow({ where: { id: equipoB.id } })).estadoTecnico, 'REPARADO');
    assert.equal((await prisma.ticket.findUniqueOrThrow({ where: { id: ticket.id } })).estado, 'REPARADO');

    // Un admin fuerza A a OK por fuera del flujo del ticket (equipment.status), antes del cierre.
    assert.equal((await updateEquipmentStatus(adminRequest(`/api/equipos_api/${equipoA.id}/status`, 'PATCH', { estadoTecnico: 'OK' }), { params: { id: String(equipoA.id) } })).status, 200);
    const equipoAAfterExternal = await prisma.equipo.findUniqueOrThrow({ where: { id: equipoA.id } });
    assert.equal(equipoAAfterExternal.estadoTecnico, 'OK');

    const closeResponse = await closeTicket(adminRequest(`/api/tickets/${ticket.id}/close`, 'POST', {}), { params: { id: String(ticket.id) } });
    assert.equal(closeResponse.status, 200, 'el cierre no debe fallar aunque un equipo ya no este en REPARADO');

    const equipoAAfterClose = await prisma.equipo.findUniqueOrThrow({ where: { id: equipoA.id } });
    assert.equal(equipoAAfterClose.estadoTecnico, 'OK');
    assert.equal(equipoAAfterClose.version, equipoAAfterExternal.version, 'close no debe tocar un equipo que ya no esta en REPARADO');
    const equipoBAfterClose = await prisma.equipo.findUniqueOrThrow({ where: { id: equipoB.id } });
    assert.equal(equipoBAfterClose.estadoTecnico, 'OK');

    const closeEvent = await prisma.domainEvent.findFirstOrThrow({ where: { tenantId: tenant.id, aggregateType: 'TICKET', aggregateId: String(ticket.id), changeKinds: { has: 'closed' } } });
    const closeCommandEvents = await prisma.domainEvent.findMany({ where: { tenantId: tenant.id, correlationId: closeEvent.correlationId } });
    // Solo B produce un EquipmentChanged de cierre; A quedo fuera de REPARADO antes del commit y no genera evento.
    assert.deepEqual(closeCommandEvents.map((event) => `${event.aggregateType}:${event.changeKinds.join('+')}`).sort(), ['EQUIPMENT:status', 'TICKET:closed']);
    assert.equal(closeCommandEvents.find((event) => event.aggregateType === 'EQUIPMENT')!.aggregateId, String(equipoB.id));
    const closeHistoryA = await prisma.historialEquipo.findMany({ where: { tenantId: tenant.id, equipoId: equipoA.id, detalle: `Ticket #${ticket.id} cerrado` } });
    assert.equal(closeHistoryA.length, 0, 'no hay historial de cierre para el equipo que el cierre salto');

    // Parte B: un admin fuerza C a OK a mitad de la reparacion (antes de mark_resolved).
    assert.equal((await updateEquipmentStatus(adminRequest(`/api/equipos_api/${equipoC.id}/status`, 'PATCH', { estadoTecnico: 'OK' }), { params: { id: String(equipoC.id) } })).status, 200);
    const equipoCAfterExternal = await prisma.equipo.findUniqueOrThrow({ where: { id: equipoC.id } });
    assert.equal(equipoCAfterExternal.estadoTecnico, 'OK');

    const resolveResponse = await updateTicketItem(adminRequest(`/api/tickets/items/${itemC.id}`, 'PATCH', { action: 'mark_resolved', notasTecnico: 'Fixed C' }), { params: { id: String(itemC.id) } });
    assert.equal(resolveResponse.status, 200);
    const equipoCAfterResolve = await prisma.equipo.findUniqueOrThrow({ where: { id: equipoC.id } });
    assert.equal(equipoCAfterResolve.estadoTecnico, 'OK', 'mark_resolved no debe retroceder un equipo que ya esta en OK por otra via');
    assert.equal(equipoCAfterResolve.version, equipoCAfterExternal.version, 'mark_resolved no debe tocar la version del equipo si lo deja intacto');
    assert.equal((await prisma.ticketEquipoItem.findUniqueOrThrow({ where: { id: itemC.id } })).estado, 'REPARADO', 'el item si se resuelve, independiente del equipo');
    assert.equal((await prisma.ticket.findUniqueOrThrow({ where: { id: ticketC.id } })).estado, 'REPARADO');

    // Por correlationId del propio comando mark_resolved, no por aggregateId: los
    // contadores de Ticket/TicketEquipoItem/Equipo son independientes y un id
    // puede coincidir numericamente con el de un equipo de otra parte del test.
    const resolveItemEvent = await prisma.domainEvent.findFirstOrThrow({ where: { tenantId: tenant.id, aggregateType: 'TICKET_ITEM', aggregateId: String(itemC.id), changeKinds: { has: 'status' } } });
    const resolveEvents = await prisma.domainEvent.findMany({ where: { tenantId: tenant.id, correlationId: resolveItemEvent.correlationId } });
    assert.deepEqual(resolveEvents.map((event) => event.aggregateType).sort(), ['TICKET', 'TICKET_ITEM'].sort(), 'mark_resolved no emite EquipmentChanged si no toco el equipo');
  } finally {
    await prisma.eventDelivery.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.domainEvent.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.auditLog.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.idempotencyRecord.deleteMany({ where: { principalId: admin.id } });
    await prisma.ticketEquipoItem.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.ticket.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.historialEquipo.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.equipo.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.tipoEquipo.delete({ where: { id: type.id } });
    await prisma.usuario.delete({ where: { id: admin.id } });
    await prisma.tenant.delete({ where: { id: tenant.id } });
  }
});

test('ticket.edit rejects an item present in both the update and delete sets before writing', async () => {
  const suffix = `edit-overlap-${Date.now()}-${process.pid}`;
  const tenant = await prisma.tenant.create({ data: { status: TenantStatus.ACTIVE, slug: suffix, nombre: suffix } });
  const credential = await prisma.credencialDocente.create({ data: { tenantId: tenant.id, username: `edit-${suffix}`, passwordHash: 'integration-not-used' } });
  const type = await prisma.tipoEquipo.create({ data: { tenantId: tenant.id, nombre: `Edit type ${suffix}` } });
  const equipment = await prisma.equipo.create({ data: { tenantId: tenant.id, tipoId: type.id, codigoQR: `EDIT-${suffix}`, credencialDocenteId: credential.id, estadoTecnico: 'FALLA_REPORTADA' } });
  const ticket = await prisma.ticket.create({ data: { tenantId: tenant.id, titulo: 'Edit overlap', reportadoPor: credential.id } });
  const item = await prisma.ticketEquipoItem.create({ data: { tenantId: tenant.id, ticketId: ticket.id, equipoId: equipment.id, descripcionFalla: 'Broken' } });
  const session = await issueAccessSession({ kind: 'DESKTOP_CREDENTIAL', id: credential.id, tenantId: tenant.id, tenantAccessEpoch: 0, role: 'DESKTOP_CREDENTIAL', authEpoch: credential.authEpoch, username: credential.username });
  try {
    const response = await editTicket(new NextRequest(`http://localhost/api/tickets/${ticket.id}/editar`, {
      method: 'PATCH', headers: { authorization: `Bearer ${session.accessToken}`, 'content-type': 'application/json', 'idempotency-key': randomUUID() },
      body: JSON.stringify({ itemsEquipo: [{ id: item.id, descripcionFalla: 'Changed' }], itemsARemover: [item.id] }),
    }), { params: { id: String(ticket.id) } });
    assert.equal(response.status, 400);
    assert.equal(await prisma.domainEvent.count({ where: { tenantId: tenant.id } }), 0);
  } finally {
    await prisma.idempotencyRecord.deleteMany({ where: { principalId: credential.id } });
    await prisma.ticketEquipoItem.delete({ where: { id: item.id } });
    await prisma.ticket.delete({ where: { id: ticket.id } });
    await prisma.equipo.delete({ where: { id: equipment.id } });
    await prisma.tipoEquipo.delete({ where: { id: type.id } });
    await prisma.credencialDocente.delete({ where: { id: credential.id } });
    await prisma.tenant.delete({ where: { id: tenant.id } });
  }
});

test('ticket.release delivers the invalidation to the former assignee', async () => {
  const suffix = `release-events-${Date.now()}-${process.pid}`;
  const tenant = await prisma.tenant.create({ data: { status: TenantStatus.ACTIVE, slug: suffix, nombre: suffix } });
  const support = await prisma.usuario.create({ data: {
    tenantId: tenant.id, email: `release-${suffix}@example.test`, nombre: 'Release support', rut: `RELEASE-${suffix}`,
    telefono: '10', rol: RolUsuario.SOPORTE_TECNICO, activo: true, accountState: UserAccountState.ACTIVE, emailVerificado: true,
    authCredential: { create: { passwordHash: 'integration-not-used' } },
  } });
  const ticket = await prisma.ticket.create({ data: {
    tenantId: tenant.id, titulo: 'Release event', estado: 'EN_REVISION', asignadoA: support.id, asignadoANombre: support.nombre,
  } });
  const session = await issueAccessSession({ kind: 'USER', id: support.id, tenantId: tenant.id, tenantAccessEpoch: 0, role: support.rol, authEpoch: support.authEpoch, email: support.email });
  try {
    const response = await releaseTicket(new NextRequest(`http://localhost/api/tickets/${ticket.id}/liberar`, {
      method: 'PATCH', headers: { authorization: `Bearer ${session.accessToken}`, 'idempotency-key': randomUUID() },
    }), { params: { id: String(ticket.id) } });
    assert.equal(response.status, 200);
    const event = await prisma.domainEvent.findFirstOrThrow({ where: { tenantId: tenant.id, aggregateType: 'TICKET', aggregateId: String(ticket.id) } });
    assert.deepEqual(event.changeKinds, ['released']);
    const destinations = await prisma.eventDelivery.findMany({ where: { eventId: event.eventId }, select: { destinationKey: true } });
    assert.deepEqual(destinations.map(({ destinationKey }) => destinationKey).sort(), [
      `tenant:${tenant.id}:role:admin`, `tenant:${tenant.id}:role:support`, `tenant:${tenant.id}:ticket:${ticket.id}`,
      `tenant:${tenant.id}:tickets`, `tenant:${tenant.id}:user:${support.id}`,
    ].sort());
    assert.deepEqual(event.queryKeys, [
      `tenant:${tenant.id}:tickets:list`, `tenant:${tenant.id}:tickets:detail:${ticket.id}`, `tenant:${tenant.id}:tickets:assigned:${support.id}`,
    ]);
    assert.deepEqual(event.beforeScopes, [
      { family: 'automatic', roomType: 'role', role: 'admin' }, { family: 'automatic', roomType: 'role', role: 'support' },
      { family: 'subscribe', scopeType: 'tickets' }, { family: 'subscribe', scopeType: 'ticket', resourceId: String(ticket.id) },
      { family: 'automatic', roomType: 'identity', principalType: 'user', principalId: support.id },
    ]);
    assert.deepEqual(event.afterScopes, (event.beforeScopes as any[]).slice(0, -1));
    assert.equal((await prisma.ticket.findUniqueOrThrow({ where: { id: ticket.id } })).asignadoA, null);
  } finally {
    await prisma.eventDelivery.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.domainEvent.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.auditLog.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.idempotencyRecord.deleteMany({ where: { principalId: support.id } });
    await prisma.ticket.delete({ where: { id: ticket.id } });
    await prisma.usuario.delete({ where: { id: support.id } });
    await prisma.tenant.delete({ where: { id: tenant.id } });
  }
});

test('ticket.assign rejects ADMIN and returns an immutable no-op for the current support assignee', async () => {
  const suffix = `assign-policy-${Date.now()}-${process.pid}`;
  const tenant = await prisma.tenant.create({ data: { status: TenantStatus.ACTIVE, slug: suffix, nombre: suffix } });
  const makeUser = (label: string, rol: RolUsuario) => prisma.usuario.create({ data: {
    tenantId: tenant.id, email: `${label}-${suffix}@example.test`, nombre: label, rut: `${label}-${suffix}`,
    telefono: '14', rol, activo: true, accountState: UserAccountState.ACTIVE, emailVerificado: true,
    authCredential: { create: { passwordHash: 'integration-not-used' } },
  } });
  const [support, admin] = await Promise.all([
    makeUser('assign-support', RolUsuario.SOPORTE_TECNICO),
    makeUser('assign-admin', RolUsuario.ADMIN),
  ]);
  const ticket = await prisma.ticket.create({ data: {
    tenantId: tenant.id, titulo: 'Already assigned', estado: 'EN_REVISION',
    asignadoA: support.id, asignadoANombre: support.nombre,
  } });
  const [supportSession, adminSession] = await Promise.all([
    issueAccessSession({ kind: 'USER', id: support.id, tenantId: tenant.id, tenantAccessEpoch: 0, role: support.rol, authEpoch: support.authEpoch, email: support.email }),
    issueAccessSession({ kind: 'USER', id: admin.id, tenantId: tenant.id, tenantAccessEpoch: 0, role: admin.rol, authEpoch: admin.authEpoch, email: admin.email }),
  ]);
  const request = (token: string) => new NextRequest(`http://localhost/api/tickets/${ticket.id}/asignar`, {
    method: 'PATCH', headers: { authorization: `Bearer ${token}`, 'idempotency-key': randomUUID() },
  });
  try {
    const before = {
      ticket: await prisma.ticket.findUniqueOrThrow({ where: { id: ticket.id } }),
      comments: await prisma.comentarioTicket.count({ where: { tenantId: tenant.id, ticketId: ticket.id } }),
      events: await prisma.domainEvent.count({ where: { tenantId: tenant.id } }),
      deliveries: await prisma.eventDelivery.count({ where: { tenantId: tenant.id } }),
    };
    const noOp = await assignTicket(request(supportSession.accessToken), { params: { id: String(ticket.id) } });
    assert.equal(noOp.status, 200);
    const noOpBody = await noOp.json();
    assert.equal(noOpBody.data.alreadyAssigned, true);
    const afterTicket = await prisma.ticket.findUniqueOrThrow({ where: { id: ticket.id } });
    assert.equal(afterTicket.version, before.ticket.version);
    assert.equal(afterTicket.updatedAt.getTime(), before.ticket.updatedAt.getTime());
    assert.equal(await prisma.comentarioTicket.count({ where: { tenantId: tenant.id, ticketId: ticket.id } }), before.comments);
    assert.equal(await prisma.domainEvent.count({ where: { tenantId: tenant.id } }), before.events);
    assert.equal(await prisma.eventDelivery.count({ where: { tenantId: tenant.id } }), before.deliveries);

    const denied = await assignTicket(request(adminSession.accessToken), { params: { id: String(ticket.id) } });
    assert.equal(denied.status, 403);
    assert.equal((await denied.json()).error.code, 'FORBIDDEN');
    assert.equal((await prisma.ticket.findUniqueOrThrow({ where: { id: ticket.id } })).version, before.ticket.version);
    assert.equal(await prisma.domainEvent.count({ where: { tenantId: tenant.id } }), 0);
    assert.equal(await prisma.eventDelivery.count({ where: { tenantId: tenant.id } }), 0);
  } finally {
    await prisma.eventDelivery.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.domainEvent.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.auditLog.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.idempotencyRecord.deleteMany({ where: { principalId: { in: [support.id, admin.id] } } });
    await prisma.comentarioTicket.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.ticket.delete({ where: { id: ticket.id } });
    await prisma.usuario.deleteMany({ where: { id: { in: [support.id, admin.id] } } });
    await prisma.tenant.delete({ where: { id: tenant.id } });
  }
});

test('ticket.create emits Ticket+Item+Equipment DomainEvents and rejects cross-tenant equipoId', async () => {
  const suffix = `create-${Date.now()}-${process.pid}`;
  const [tenant, foreignTenant] = await Promise.all([
    prisma.tenant.create({ data: { status: TenantStatus.ACTIVE, slug: `create-${suffix}`, nombre: 'Create tenant' } }),
    prisma.tenant.create({ data: { status: TenantStatus.ACTIVE, slug: `create-foreign-${suffix}`, nombre: 'Foreign' } }),
  ]);
  const support = await prisma.usuario.create({ data: {
    tenantId: tenant.id, email: `create-support-${suffix}@example.test`, nombre: 'Create support', rut: `CREATE-${suffix}`,
    telefono: '6', rol: RolUsuario.SOPORTE_TECNICO, activo: true, accountState: UserAccountState.ACTIVE, emailVerificado: true,
    authCredential: { create: { passwordHash: 'integration-not-used' } },
  } });
  const equipmentType = await prisma.tipoEquipo.create({ data: { tenantId: tenant.id, nombre: `Create type ${suffix}` } });
  const credential = await prisma.credencialDocente.create({ data: {
    tenantId: tenant.id, username: `create-cred-${suffix}`, passwordHash: 'integration-not-used', descripcion: 'Lab 1',
  } });
  // Only one Equipo per laboratorio/aula carries the docente CredencialDocente
  // (4b0bbe1): ticket.create authorizes by matching that anchor's space, so
  // the anchor itself must have one, exactly like the real desktop login flow.
  const laboratory = await prisma.laboratorio.create({ data: { tenantId: tenant.id, nombre: `Create lab ${suffix}` } });
  const equipment = await prisma.equipo.create({ data: {
    tenantId: tenant.id, tipoId: equipmentType.id, codigoQR: `CREATE-${suffix}`, credencialDocenteId: credential.id, laboratorioId: laboratory.id,
  } });
  const foreignType = await prisma.tipoEquipo.create({ data: { tenantId: foreignTenant.id, nombre: `Foreign type ${suffix}` } });
  const foreignFailureType = await prisma.tipoFalla.create({ data: { tenantId: foreignTenant.id, nombre: `Foreign failure ${suffix}` } });
  const foreignEquipment = await prisma.equipo.create({ data: { tenantId: foreignTenant.id, tipoId: foreignType.id, codigoQR: `FOREIGN-${suffix}` } });

  const session = await issueAccessSession({
    kind: 'DESKTOP_CREDENTIAL', id: credential.id, tenantId: tenant.id, tenantAccessEpoch: 0, role: 'DESKTOP_CREDENTIAL',
    authEpoch: credential.authEpoch, username: credential.username,
  });
  const createRequest = (equipoId: number, idempotencyKey = randomUUID()) => new NextRequest('http://localhost/api/tickets', {
    method: 'POST',
    headers: { authorization: `Bearer ${session.accessToken}`, 'content-type': 'application/json', 'idempotency-key': idempotencyKey },
    // `tipo` es obligatorio desde RF039; sin el la creacion es un 400.
    body: JSON.stringify({ equipos: [{ equipoId, descripcion: 'Fails to boot' }], titulo: 'Create test', tipo: 'FALLA' }),
  });

  let ticketId: number | undefined;
  try {
    // Positive path: create ticket for own-tenant equipment, assert exact DomainEvent multiset.
    const response = await createTicket(createRequest(equipment.id));
    assert.equal(response.status, 201);
    const created = await response.json();
    ticketId = created.data.id;

    const events = await prisma.domainEvent.findMany({
      where: { tenantId: tenant.id, aggregateId: { in: [String(ticketId), String(equipment.id)] } },
      orderBy: [{ aggregateType: 'asc' }],
    });
    const byType = new Map(events.map((e) => [e.aggregateType, e]));
    assert.equal(events.length, 2, 'expected exactly one Ticket event and one Equipment event (item is a separate aggregateId not filtered above)');
    const ticketEvent = byType.get('TICKET');
    assert.ok(ticketEvent);
    assert.equal(ticketEvent!.aggregateVersion, 1);
    assert.deepEqual(ticketEvent!.changeKinds, ['created']);
    const equipmentEvent = byType.get('EQUIPMENT');
    assert.ok(equipmentEvent);
    assert.equal(equipmentEvent!.aggregateVersion, 2);
    assert.deepEqual(equipmentEvent!.changeKinds, ['status']);

    const itemEvents = await prisma.domainEvent.findMany({ where: { tenantId: tenant.id, aggregateType: 'TICKET_ITEM' } });
    assert.equal(itemEvents.length, 1);
    assert.equal(itemEvents[0].aggregateVersion, 1);
    assert.deepEqual(itemEvents[0].queryKeys, [`tenant:${tenant.id}:tickets:detail:${ticketId}`]);
    const ticketDestinations = [
      `tenant:${tenant.id}:credential:${credential.id}`, `tenant:${tenant.id}:role:admin`, `tenant:${tenant.id}:role:support`,
      `tenant:${tenant.id}:ticket:${ticketId}`, `tenant:${tenant.id}:tickets`,
    ].sort();
    for (const event of [ticketEvent!, itemEvents[0]]) {
      const deliveries = await prisma.eventDelivery.findMany({ where: { eventId: event.eventId } });
      assert.deepEqual(deliveries.map((delivery) => delivery.destinationKey).sort(), ticketDestinations);
      assert.ok(deliveries.every((delivery) => delivery.orderingKey === `${event.aggregateType}:${event.aggregateId}`));
    }
    const equipmentDeliveries = await prisma.eventDelivery.findMany({ where: { eventId: equipmentEvent!.eventId } });
    assert.deepEqual(equipmentDeliveries.map((delivery) => delivery.destinationKey).sort(), [
      `tenant:${tenant.id}:credential:${credential.id}`, `tenant:${tenant.id}:equipment:${equipment.id}`, `tenant:${tenant.id}:map`,
      `tenant:${tenant.id}:role:admin`, `tenant:${tenant.id}:role:support`, `tenant:${tenant.id}:lab:${laboratory.id}`,
    ].sort());
    assert.deepEqual(equipmentEvent!.queryKeys, [
      `tenant:${tenant.id}:equipment:list`, `tenant:${tenant.id}:equipment:detail:${equipment.id}`,
      `tenant:${tenant.id}:equipment:mine:${credential.id}`, `tenant:${tenant.id}:lab:${laboratory.id}:layout`, `tenant:${tenant.id}:map:global`,
    ]);

    // Shared correlationId across the whole command's events.
    assert.equal(ticketEvent!.correlationId, equipmentEvent!.correlationId);
    assert.equal(itemEvents[0].correlationId, ticketEvent!.correlationId);

    // Equipment moved to FALLA_REPORTADA with a CAS version bump, visible outside the route too.
    const persistedEquipment = await prisma.equipo.findUniqueOrThrow({ where: { id: equipment.id } });
    assert.equal(persistedEquipment.estadoTecnico, 'FALLA_REPORTADA');
    assert.equal(persistedEquipment.version, 2);

    // Negative path: equipoId belongs to another tenant. Must be rejected (404, equipment "not found"
    // from this tenant's perspective) and must not persist any Ticket/DomainEvent for it.
    const crossTenantResponse = await createTicket(createRequest(foreignEquipment.id));
    assert.equal(crossTenantResponse.status, 404);
    const crossTenantTicketCount = await prisma.ticket.count({ where: { tenantId: tenant.id, laboratorioId: laboratory.id, titulo: 'Create test' } });
    assert.equal(crossTenantTicketCount, 1, 'only the positive-path ticket should exist; the cross-tenant attempt must not have created one');
    // Solo eventos de equipo: los ids numericos de ticket/item comparten rango y chocan en una base nueva.
    const foreignEvents = await prisma.domainEvent.count({ where: { aggregateType: 'EQUIPMENT', aggregateId: String(foreignEquipment.id) } });
    assert.equal(foreignEvents, 0, 'cross-tenant equipoId must never reach appendDomainEvents');
    const foreignFailureResponse = await createTicket(new NextRequest('http://localhost/api/tickets', {
      method: 'POST',
      headers: { authorization: `Bearer ${session.accessToken}`, 'content-type': 'application/json', 'idempotency-key': randomUUID() },
      body: JSON.stringify({ equipos: [{ equipoId: equipment.id, tipoFallaId: foreignFailureType.id, descripcion: 'Nope' }], tipo: 'FALLA' }),
    }));
    assert.equal(foreignFailureResponse.status, 404);
    assert.equal(await prisma.domainEvent.count({ where: { tenantId: foreignTenant.id } }), 0);
  } finally {
    await prisma.eventDelivery.deleteMany({ where: { tenantId: { in: [tenant.id, foreignTenant.id] } } });
    await prisma.domainEvent.deleteMany({ where: { tenantId: { in: [tenant.id, foreignTenant.id] } } });
    await prisma.auditLog.deleteMany({ where: { tenantId: { in: [tenant.id, foreignTenant.id] } } });
    await prisma.idempotencyRecord.deleteMany({ where: { principalId: credential.id } });
    await prisma.ticketEquipoItem.deleteMany({ where: { tenantId: { in: [tenant.id, foreignTenant.id] } } });
    await prisma.ticket.deleteMany({ where: { tenantId: { in: [tenant.id, foreignTenant.id] } } });
    await prisma.historialEquipo.deleteMany({ where: { tenantId: { in: [tenant.id, foreignTenant.id] } } });
    await prisma.equipo.deleteMany({ where: { tenantId: { in: [tenant.id, foreignTenant.id] } } });
    await prisma.laboratorio.delete({ where: { id: laboratory.id } });
    await prisma.credencialDocente.delete({ where: { id: credential.id } });
    await prisma.tipoFalla.deleteMany({ where: { tenantId: foreignTenant.id } });
    await prisma.tipoEquipo.deleteMany({ where: { tenantId: { in: [tenant.id, foreignTenant.id] } } });
    await prisma.usuario.delete({ where: { id: support.id } });
    await prisma.tenant.deleteMany({ where: { id: { in: [tenant.id, foreignTenant.id] } } });
  }
});

test('remaining ticket producers emit the exact aggregate multiset and reject cross-tenant resources atomically', async () => {
  const suffix = `ticket-producers-${Date.now()}-${process.pid}`;
  const [tenant, foreignTenant] = await Promise.all([
    prisma.tenant.create({ data: { status: TenantStatus.ACTIVE, slug: suffix, nombre: suffix } }),
    prisma.tenant.create({ data: { status: TenantStatus.ACTIVE, slug: `foreign-${suffix}`, nombre: `Foreign ${suffix}` } }),
  ]);
  const admin = await prisma.usuario.create({ data: {
    tenantId: tenant.id, email: `${suffix}@example.test`, nombre: 'Producer admin', rut: `PROD-${suffix}`,
    telefono: '11', rol: RolUsuario.ADMIN, activo: true, accountState: UserAccountState.ACTIVE, emailVerificado: true,
    authCredential: { create: { passwordHash: 'integration-not-used' } },
  } });
  // La conversacion del ticket es solo del soporte asignado y de quien reporto:
  // el admin la ve en modo lectura, asi que el comentario lo escribe un soporte.
  const supporter = await prisma.usuario.create({ data: {
    tenantId: tenant.id, email: `support-${suffix}@example.test`, nombre: 'Producer support', rut: `PROD-S-${suffix}`,
    telefono: '12', rol: RolUsuario.SOPORTE_TECNICO, activo: true, accountState: UserAccountState.ACTIVE, emailVerificado: true,
    authCredential: { create: { passwordHash: 'integration-not-used' } },
  } });
  const [type, foreignType] = await Promise.all([
    prisma.tipoEquipo.create({ data: { tenantId: tenant.id, nombre: `Type ${suffix}` } }),
    prisma.tipoEquipo.create({ data: { tenantId: foreignTenant.id, nombre: `Foreign type ${suffix}` } }),
  ]);
  const makeEquipment = (label: string, estadoTecnico: 'OK' | 'FALLA_REPORTADA' | 'REPARADO' = 'FALLA_REPORTADA') =>
    prisma.equipo.create({ data: { tenantId: tenant.id, tipoId: type.id, codigoQR: `${label}-${suffix}`, estadoTecnico } });
  const [startEquipment, closeEquipment, reopenEquipment, cancelEquipment, editEquipment, removeEquipment, addEquipment] = await Promise.all([
    makeEquipment('START'), makeEquipment('CLOSE', 'REPARADO'), makeEquipment('REOPEN', 'OK'),
    makeEquipment('CANCEL'), makeEquipment('EDIT'), makeEquipment('REMOVE'), makeEquipment('ADD', 'OK'),
  ]);
  const foreignEquipment = await prisma.equipo.create({ data: {
    tenantId: foreignTenant.id, tipoId: foreignType.id, codigoQR: `FOREIGN-${suffix}`, estadoTecnico: 'OK',
  } });
  const floor = await prisma.piso.create({ data: { tenantId: tenant.id, numero: 91, tipo: 'LABORATORIO', nombre: `Floor ${suffix}` } });
  const lab = await prisma.laboratorio.create({ data: { tenantId: tenant.id, nombre: `Lab ${suffix}`, pisoId: floor.id } });
  await prisma.equipo.update({ where: { id: startEquipment.id }, data: { laboratorioId: lab.id } });
  const [start, close, reopen, reopenNegative, cancel, edit, comment, foreign] = await Promise.all([
    prisma.ticket.create({ data: { tenantId: tenant.id, titulo: 'Start', estado: 'PENDIENTE', asignadoA: admin.id, asignadoANombre: admin.nombre } }),
    prisma.ticket.create({ data: { tenantId: tenant.id, titulo: 'Close', estado: 'REPARADO', asignadoA: admin.id, asignadoANombre: admin.nombre } }),
    prisma.ticket.create({ data: { tenantId: tenant.id, titulo: 'Reopen', estado: 'CERRADO', asignadoA: admin.id, asignadoANombre: admin.nombre, fechaCierre: new Date() } }),
    prisma.ticket.create({ data: { tenantId: tenant.id, titulo: 'Reopen negative', estado: 'CERRADO', asignadoA: admin.id, asignadoANombre: admin.nombre, fechaCierre: new Date() } }),
    prisma.ticket.create({ data: { tenantId: tenant.id, titulo: 'Cancel', estado: 'PENDIENTE' } }),
    prisma.ticket.create({ data: { tenantId: tenant.id, titulo: 'Edit', estado: 'PENDIENTE' } }),
    prisma.ticket.create({ data: { tenantId: tenant.id, titulo: 'Comment', estado: 'EN_REVISION', asignadoA: supporter.id, asignadoANombre: supporter.nombre } }),
    prisma.ticket.create({ data: { tenantId: foreignTenant.id, titulo: 'Foreign', estado: 'PENDIENTE' } }),
  ]);
  const [startItem, closeItem, reopenItem, reopenNegativeItem, cancelItem, editItem, removeItem, foreignItem] = await Promise.all([
    prisma.ticketEquipoItem.create({ data: { tenantId: tenant.id, ticketId: start.id, equipoId: startEquipment.id, descripcionFalla: 'Start' } }),
    prisma.ticketEquipoItem.create({ data: { tenantId: tenant.id, ticketId: close.id, equipoId: closeEquipment.id, estado: 'REPARADO', descripcionFalla: 'Close' } }),
    prisma.ticketEquipoItem.create({ data: { tenantId: tenant.id, ticketId: reopen.id, equipoId: reopenEquipment.id, estado: 'REPARADO', descripcionFalla: 'Reopen' } }),
    prisma.ticketEquipoItem.create({ data: { tenantId: tenant.id, ticketId: reopenNegative.id, equipoId: closeEquipment.id, estado: 'REPARADO', descripcionFalla: 'Reopen negative' } }),
    prisma.ticketEquipoItem.create({ data: { tenantId: tenant.id, ticketId: cancel.id, equipoId: cancelEquipment.id, descripcionFalla: 'Cancel' } }),
    prisma.ticketEquipoItem.create({ data: { tenantId: tenant.id, ticketId: edit.id, equipoId: editEquipment.id, descripcionFalla: 'Edit' } }),
    prisma.ticketEquipoItem.create({ data: { tenantId: tenant.id, ticketId: edit.id, equipoId: removeEquipment.id, descripcionFalla: 'Remove' } }),
    prisma.ticketEquipoItem.create({ data: { tenantId: foreignTenant.id, ticketId: foreign.id, equipoId: foreignEquipment.id, descripcionFalla: 'Foreign' } }),
  ]);
  const session = await issueAccessSession({ kind: 'USER', id: admin.id, tenantId: tenant.id, tenantAccessEpoch: 0, role: admin.rol, authEpoch: admin.authEpoch, email: admin.email });
  const request = (path: string, method: string, body: unknown = {}) => new NextRequest(`http://localhost${path}`, {
    method,
    headers: { authorization: `Bearer ${session.accessToken}`, 'content-type': 'application/json', 'idempotency-key': randomUUID() },
    body: JSON.stringify(body),
  });
  const aggregateMultiset = async (ticketId: number) => (await prisma.domainEvent.findMany({
    where: { tenantId: tenant.id, correlationId: (await prisma.domainEvent.findFirstOrThrow({ where: { tenantId: tenant.id, aggregateType: 'TICKET', aggregateId: String(ticketId) } })).correlationId },
    orderBy: [{ aggregateType: 'asc' }, { aggregateId: 'asc' }],
  })).map((event) => `${event.aggregateType}:${event.changeKinds.join('+')}:v${event.aggregateVersion}`).sort();

  try {
    assert.equal((await startTicketRepair(request(`/api/tickets/${start.id}/start-repair`, 'POST', { qrCode: startEquipment.codigoQR }), { params: { id: String(start.id) } })).status, 200);
    assert.deepEqual(await aggregateMultiset(start.id), ['EQUIPMENT:status:v2', 'TICKET:status:v2', 'TICKET_ITEM:status:v2']);
    const startEquipmentEvent = await prisma.domainEvent.findFirstOrThrow({
      where: { tenantId: tenant.id, aggregateType: 'EQUIPMENT', aggregateId: String(startEquipment.id) },
    });
    assert.deepEqual((startEquipmentEvent.queryKeys as string[]).sort(), [
      `tenant:${tenant.id}:equipment:detail:${startEquipment.id}`,
      `tenant:${tenant.id}:equipment:list`,
      `tenant:${tenant.id}:floor:${floor.id}:layout`,
      `tenant:${tenant.id}:lab:${lab.id}:layout`,
      `tenant:${tenant.id}:map:global`,
    ].sort());
    assert.deepEqual((await prisma.eventDelivery.findMany({ where: { eventId: startEquipmentEvent.eventId }, select: { destinationKey: true } }))
      .map(({ destinationKey }) => destinationKey).sort(), [
        `tenant:${tenant.id}:equipment:${startEquipment.id}`,
        `tenant:${tenant.id}:floor:${floor.id}`,
        `tenant:${tenant.id}:lab:${lab.id}`,
        `tenant:${tenant.id}:map`,
        `tenant:${tenant.id}:role:admin`,
        `tenant:${tenant.id}:role:support`,
      ].sort());

    assert.equal((await closeTicket(request(`/api/tickets/${close.id}/close`, 'POST', { comentario: 'Done' }), { params: { id: String(close.id) } })).status, 200);
    // close normalizes every REPARADO equipo of the ticket back to OK, in the
    // same transaction: closeEquipment started in REPARADO (set up above) and
    // must bump version/emit here. The item itself is not touched by close.
    assert.deepEqual(await aggregateMultiset(close.id), ['EQUIPMENT:status:v2', 'TICKET:closed:v2']);
    assert.equal((await prisma.equipo.findUniqueOrThrow({ where: { id: closeEquipment.id } })).version, 2);
    assert.equal((await prisma.ticketEquipoItem.findUniqueOrThrow({ where: { id: closeItem.id } })).version, 1);

    assert.equal((await reopenTicket(request(`/api/tickets/${reopen.id}/reabrir`, 'POST', {
      motivo: 'Still broken', equiposSeleccionados: [reopenItem.id], equiposData: [{ itemId: reopenItem.id, nuevaDescripcion: 'Again' }],
    }), { params: { id: String(reopen.id) } })).status, 200);
    assert.deepEqual(await aggregateMultiset(reopen.id), ['EQUIPMENT:status:v2', 'TICKET:reopened:v2', 'TICKET_ITEM:status:v2']);

    assert.equal((await cancelTicket(request(`/api/tickets/${cancel.id}/cancelar`, 'PATCH', { motivo: 'Mistake' }), { params: { id: String(cancel.id) } })).status, 200);
    assert.deepEqual(await aggregateMultiset(cancel.id), ['EQUIPMENT:status:v2', 'TICKET:cancelled:v2']);

    assert.equal((await editTicket(request(`/api/tickets/${edit.id}/editar`, 'PATCH', {
      titulo: 'Edited', itemsEquipo: [{ id: editItem.id, descripcionFalla: 'Updated' }], itemsARemover: [removeItem.id],
      equiposAAgregar: [{ equipoId: addEquipment.id, descripcionFalla: 'Added' }],
    }), { params: { id: String(edit.id) } })).status, 200);
    const editEvents = await prisma.domainEvent.findMany({ where: { tenantId: tenant.id, correlationId: (await prisma.domainEvent.findFirstOrThrow({ where: { tenantId: tenant.id, aggregateType: 'TICKET', aggregateId: String(edit.id) } })).correlationId } });
    assert.deepEqual(editEvents.map((event) => `${event.aggregateType}:${event.changeKinds.join('+')}`).sort(), [
      'EQUIPMENT:status', 'EQUIPMENT:status', 'TICKET:updated', 'TICKET_ITEM:created', 'TICKET_ITEM:deleted', 'TICKET_ITEM:updated',
    ]);
    const deletedItemEvent = editEvents.find((event) => event.aggregateType === 'TICKET_ITEM' && event.changeKinds.includes('deleted'))!;
    assert.deepEqual(deletedItemEvent.afterScopes, []);
    assert.notDeepEqual(deletedItemEvent.beforeScopes, []);
    for (const event of editEvents.filter((candidate) => candidate.aggregateType === 'TICKET_ITEM')) {
      assert.deepEqual(event.queryKeys, [`tenant:${tenant.id}:tickets:detail:${edit.id}`]);
    }

    // El admin no es parte de la conversacion: 403 y nada se escribe.
    assert.equal((await commentTicket(request(`/api/tickets/${comment.id}/comentarios`, 'POST', { mensaje: 'Admin note' }), { params: { id: String(comment.id) } })).status, 403);
    assert.equal(await prisma.comentarioTicket.count({ where: { tenantId: tenant.id, ticketId: comment.id } }), 0);
    const supporterSession = await issueAccessSession({ kind: 'USER', id: supporter.id, tenantId: tenant.id, tenantAccessEpoch: 0, role: supporter.rol, authEpoch: supporter.authEpoch, email: supporter.email });
    const supporterRequest = new NextRequest(`http://localhost/api/tickets/${comment.id}/comentarios`, {
      method: 'POST',
      headers: { authorization: `Bearer ${supporterSession.accessToken}`, 'content-type': 'application/json', 'idempotency-key': randomUUID() },
      body: JSON.stringify({ mensaje: 'Note' }),
    });
    assert.equal((await commentTicket(supporterRequest, { params: { id: String(comment.id) } })).status, 201);
    assert.deepEqual(await aggregateMultiset(comment.id), ['TICKET:commented:v2']);

    // Exact table oracle for the six commands above. It rejects extra scopes,
    // query keys and deliveries, not merely missing required values.
    const automaticRole = (role: 'admin' | 'support') => ({ family: 'automatic', roomType: 'role', role });
    const userScopeFor = (principalId: string) => ({ family: 'automatic', roomType: 'identity', principalType: 'user', principalId });
    const subscribeScope = (scopeType: string, resourceId?: number) => ({
      family: 'subscribe', scopeType, ...(resourceId === undefined ? {} : { resourceId: String(resourceId) }),
    });
    const expectedTicketScopes = (id: number, assigneeId: string | null) => [
      automaticRole('admin'), automaticRole('support'), subscribeScope('tickets'), subscribeScope('ticket', id),
      ...(assigneeId ? [userScopeFor(assigneeId)] : []),
    ];
    const destination = (scope: any) => scope.family === 'subscribe'
      ? `tenant:${tenant.id}:${scope.scopeType}${scope.resourceId ? `:${scope.resourceId}` : ''}`
      : scope.roomType === 'role'
        ? `tenant:${tenant.id}:role:${scope.role}`
        : `tenant:${tenant.id}:${scope.principalType}:${scope.principalId}`;
    const commandOracle = [
      { id: start.id, assigned: true, ticketKind: 'status', ticketKeys: [`tenant:${tenant.id}:tickets:list`, `tenant:${tenant.id}:tickets:detail:${start.id}`, `tenant:${tenant.id}:tickets:assigned:${admin.id}`] },
      { id: close.id, assigned: true, ticketKind: 'closed', ticketKeys: [`tenant:${tenant.id}:tickets:list`, `tenant:${tenant.id}:tickets:detail:${close.id}`, `tenant:${tenant.id}:tickets:assigned:${admin.id}`] },
      { id: reopen.id, assigned: true, ticketKind: 'reopened', ticketKeys: [`tenant:${tenant.id}:tickets:list`, `tenant:${tenant.id}:tickets:detail:${reopen.id}`, `tenant:${tenant.id}:tickets:assigned:${admin.id}`] },
      { id: cancel.id, assigned: false, ticketKind: 'cancelled', ticketKeys: [`tenant:${tenant.id}:tickets:list`, `tenant:${tenant.id}:tickets:detail:${cancel.id}`] },
      { id: edit.id, assigned: false, ticketKind: 'updated', ticketKeys: [`tenant:${tenant.id}:tickets:list`, `tenant:${tenant.id}:tickets:detail:${edit.id}`] },
      { id: comment.id, assigned: true, actor: supporter, ticketKind: 'commented', ticketKeys: [`tenant:${tenant.id}:tickets:detail:${comment.id}`] },
    ];
    for (const oracle of commandOracle) {
      const ticketEvent = await prisma.domainEvent.findFirstOrThrow({
        where: { tenantId: tenant.id, aggregateType: 'TICKET', aggregateId: String(oracle.id), changeKinds: { has: oracle.ticketKind } },
      });
      const commandEvents = await prisma.domainEvent.findMany({ where: { tenantId: tenant.id, correlationId: ticketEvent.correlationId } });
      for (const event of commandEvents) {
        assert.equal(event.schemaVersion, 1);
        assert.equal(event.actorKind, 'USER');
        // El comentario lo escribe el soporte asignado (el admin no comenta); el resto, el admin.
        const oracleActor = (oracle as { actor?: typeof supporter }).actor ?? admin;
        assert.equal(event.actorId, oracleActor.id);
        assert.equal(event.actorRole, oracleActor.rol);
        assert.match(event.eventId, /^[0-9a-f-]{36}$/i);
        const ticketScopesExpected = expectedTicketScopes(oracle.id, oracle.assigned ? oracleActor.id : null);
        if (event.aggregateType === 'TICKET') {
          assert.equal(event.type, 'TicketChanged');
          assert.deepEqual(event.changeKinds, [oracle.ticketKind]);
          assert.deepEqual(event.beforeScopes, ticketScopesExpected);
          assert.deepEqual(event.afterScopes, ticketScopesExpected);
          assert.deepEqual((event.queryKeys as string[]).sort(), oracle.ticketKeys.sort());
        } else if (event.aggregateType === 'TICKET_ITEM') {
          assert.equal(event.type, 'TicketItemChanged');
          assert.deepEqual(event.queryKeys, [`tenant:${tenant.id}:tickets:detail:${oracle.id}`]);
          if (event.changeKinds.includes('created')) {
            assert.deepEqual(event.beforeScopes, []);
            assert.deepEqual(event.afterScopes, ticketScopesExpected);
          } else if (event.changeKinds.includes('deleted')) {
            assert.deepEqual(event.beforeScopes, ticketScopesExpected);
            assert.deepEqual(event.afterScopes, []);
          } else {
            assert.deepEqual(event.beforeScopes, ticketScopesExpected);
            assert.deepEqual(event.afterScopes, ticketScopesExpected);
          }
        } else {
          assert.equal(event.type, 'EquipmentChanged');
          assert.deepEqual(event.changeKinds, ['status']);
          const equipmentId = Number(event.aggregateId);
          const isLocatedStartEquipment = equipmentId === startEquipment.id;
          const equipmentScopeExpected = [
            automaticRole('admin'), automaticRole('support'), subscribeScope('equipment', equipmentId), subscribeScope('map'),
            ...(isLocatedStartEquipment ? [subscribeScope('lab', lab.id), subscribeScope('floor', floor.id)] : []),
          ];
          assert.deepEqual(event.beforeScopes, equipmentScopeExpected);
          assert.deepEqual(event.afterScopes, equipmentScopeExpected);
          assert.deepEqual((event.queryKeys as string[]).sort(), [
            `tenant:${tenant.id}:equipment:list`, `tenant:${tenant.id}:equipment:detail:${equipmentId}`, `tenant:${tenant.id}:map:global`,
            ...(isLocatedStartEquipment ? [`tenant:${tenant.id}:lab:${lab.id}:layout`, `tenant:${tenant.id}:floor:${floor.id}:layout`] : []),
          ].sort());
        }
        const scopeUnion = new Map<string, any>();
        for (const scope of [...(event.beforeScopes as any[]), ...(event.afterScopes as any[])]) scopeUnion.set(destination(scope), scope);
        const expectedDeliveries = [...scopeUnion.keys()].sort();
        const actualDeliveries = await prisma.eventDelivery.findMany({ where: { eventId: event.eventId, sink: 'SOCKET' } });
        assert.deepEqual(actualDeliveries.map((delivery) => delivery.destinationKey).sort(), expectedDeliveries);
        assert.ok(actualDeliveries.every((delivery) => delivery.orderingKey === `${event.aggregateType}:${event.aggregateId}`));
        assert.ok(actualDeliveries.every((delivery) => delivery.expiresAt === null));
      }
    }

    // Run these serially: they deliberately share a principal but exercise
    // independent commands, not the idempotency ledger's concurrency behavior.
    const foreignCalls: Response[] = [];
    foreignCalls.push(await startTicketRepair(request(`/api/tickets/${foreign.id}/start-repair`, 'POST', { qrCode: foreignEquipment.codigoQR }), { params: { id: String(foreign.id) } }));
    foreignCalls.push(await closeTicket(request(`/api/tickets/${foreign.id}/close`, 'POST'), { params: { id: String(foreign.id) } }));
    foreignCalls.push(await cancelTicket(request(`/api/tickets/${foreign.id}/cancelar`, 'PATCH'), { params: { id: String(foreign.id) } }));
    foreignCalls.push(await commentTicket(request(`/api/tickets/${foreign.id}/comentarios`, 'POST', { mensaje: 'Nope' }), { params: { id: String(foreign.id) } }));
    foreignCalls.push(await editTicket(request(`/api/tickets/${edit.id}/editar`, 'PATCH', { equiposAAgregar: [{ equipoId: foreignEquipment.id, descripcionFalla: 'Nope' }] }), { params: { id: String(edit.id) } }));
    foreignCalls.push(await reopenTicket(request(`/api/tickets/${reopenNegative.id}/reabrir`, 'POST', {
      motivo: 'Nope', equiposSeleccionados: [reopenNegativeItem.id], equiposData: [{ itemId: foreignItem.id, nuevaDescripcion: 'Foreign' }],
    }), { params: { id: String(reopenNegative.id) } }));
    assert.deepEqual(foreignCalls.map((response) => response.status), [404, 404, 404, 404, 404, 404]);
    assert.equal(await prisma.domainEvent.count({ where: { tenantId: foreignTenant.id } }), 0);
  } finally {
    await prisma.eventDelivery.deleteMany({ where: { tenantId: { in: [tenant.id, foreignTenant.id] } } });
    await prisma.domainEvent.deleteMany({ where: { tenantId: { in: [tenant.id, foreignTenant.id] } } });
    await prisma.auditLog.deleteMany({ where: { tenantId: { in: [tenant.id, foreignTenant.id] } } });
    await prisma.idempotencyRecord.deleteMany({ where: { principalId: admin.id } });
    await prisma.comentarioTicket.deleteMany({ where: { tenantId: { in: [tenant.id, foreignTenant.id] } } });
    await prisma.ticketReapertura.deleteMany({ where: { tenantId: { in: [tenant.id, foreignTenant.id] } } });
    await prisma.ticketEquipoItem.deleteMany({ where: { tenantId: { in: [tenant.id, foreignTenant.id] } } });
    await prisma.ticket.deleteMany({ where: { tenantId: { in: [tenant.id, foreignTenant.id] } } });
    await prisma.historialEquipo.deleteMany({ where: { tenantId: { in: [tenant.id, foreignTenant.id] } } });
    await prisma.equipo.deleteMany({ where: { tenantId: { in: [tenant.id, foreignTenant.id] } } });
    await prisma.laboratorio.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.piso.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.tipoEquipo.deleteMany({ where: { tenantId: { in: [tenant.id, foreignTenant.id] } } });
    await prisma.usuario.delete({ where: { id: supporter.id } });
    await prisma.usuario.delete({ where: { id: admin.id } });
    await prisma.tenant.deleteMany({ where: { id: { in: [tenant.id, foreignTenant.id] } } });
  }
});

test('ticket FCM audience excludes stale principals/devices and persists the 15m/30m delivery deadline', async () => {
  const suffix = `ticket-fcm-${Date.now()}-${process.pid}`;
  const tenant = await prisma.tenant.create({ data: { status: TenantStatus.ACTIVE, slug: suffix, nombre: suffix } });
  const credential = await prisma.credencialDocente.create({ data: {
    tenantId: tenant.id, username: `fcm-cred-${suffix}`, passwordHash: 'integration-not-used', descripcion: 'FCM reporter',
  } });
  const makeUser = (label: string, rol: RolUsuario, activo: boolean) => prisma.usuario.create({ data: {
    tenantId: tenant.id, email: `${label}-${suffix}@example.test`, nombre: label, rut: `${label}-${suffix}`,
    telefono: '12', rol, activo, accountState: activo ? UserAccountState.ACTIVE : UserAccountState.DISABLED, emailVerificado: true, authCredential: { create: { passwordHash: 'integration-not-used' } },
  } });
  const [support, inactiveSupport, roleChanged] = await Promise.all([
    makeUser('valid', RolUsuario.SOPORTE_TECNICO, true),
    makeUser('inactive', RolUsuario.SOPORTE_TECNICO, false),
    makeUser('admin-role', RolUsuario.ADMIN, true),
  ]);
  const type = await prisma.tipoEquipo.create({ data: { tenantId: tenant.id, nombre: `FCM type ${suffix}` } });
  // Only one Equipo per laboratorio/aula carries the docente CredencialDocente
  // (4b0bbe1): ticket.create authorizes by matching that anchor's space, so
  // the anchor itself must have one, exactly like the real desktop login flow.
  const laboratory = await prisma.laboratorio.create({ data: { tenantId: tenant.id, nombre: `FCM lab ${suffix}` } });
  const equipment = await prisma.equipo.create({ data: {
    tenantId: tenant.id, tipoId: type.id, codigoQR: `FCM-${suffix}`, credencialDocenteId: credential.id, laboratorioId: laboratory.id,
  } });
  const now = Date.now();
  const device = (label: string, expectedUserId: string, leaseExpiresAt: Date) => prisma.pushDevice.create({ data: {
    tenantId: tenant.id, installationId: randomUUID(), expectedUserId, platform: 'android', appVersion: 'test',
    tokenCiphertext: `cipher-${label}-${suffix}`, tokenFingerprint: `fingerprint-${label}-${suffix}`,
    leaseExpiresAt,
  } });
  const [validDevice] = await Promise.all([
    device('valid', support.id, new Date(now + 60 * 60_000)),
    device('expired', support.id, new Date(now - 1_000)),
    device('inactive', inactiveSupport.id, new Date(now + 60 * 60_000)),
    device('role', roleChanged.id, new Date(now + 60 * 60_000)),
  ]);
  const session = await issueAccessSession({
    kind: 'DESKTOP_CREDENTIAL', id: credential.id, tenantId: tenant.id, tenantAccessEpoch: 0, role: 'DESKTOP_CREDENTIAL',
    authEpoch: credential.authEpoch, username: credential.username,
  });
  const command = (path: string, body: unknown) => new NextRequest(`http://localhost${path}`, {
    method: 'POST', headers: { authorization: `Bearer ${session.accessToken}`, 'content-type': 'application/json', 'idempotency-key': randomUUID() },
    body: JSON.stringify(body),
  });
  let ticketId: number | undefined;
  try {
    const createdResponse = await createTicket(command('/api/tickets', { equipos: [{ equipoId: equipment.id, descripcion: 'FCM' }], tipo: 'FALLA' }));
    assert.equal(createdResponse.status, 201);
    ticketId = (await createdResponse.json()).data.id;
    const createdEvent = await prisma.domainEvent.findFirstOrThrow({ where: { tenantId: tenant.id, aggregateType: 'TICKET', aggregateId: String(ticketId), changeKinds: { has: 'created' } } });
    const createdFcm = await prisma.eventDelivery.findMany({ where: { eventId: createdEvent.eventId, sink: 'FCM' } });
    assert.equal(createdFcm.length, 1);
    assert.equal(createdFcm[0].pushDeviceId, validDevice.id);
    assert.ok(createdFcm[0].expiresAt);
    assert.ok(Math.abs(createdFcm[0].expiresAt!.getTime() - createdEvent.occurredAt.getTime() - 15 * 60_000) < 2_000);

    const item = await prisma.ticketEquipoItem.findFirstOrThrow({ where: { tenantId: tenant.id, ticketId } });
    await prisma.ticket.update({ where: { id: ticketId }, data: { estado: 'CERRADO', asignadoA: support.id, asignadoANombre: support.nombre, fechaCierre: new Date() } });
    await prisma.ticketEquipoItem.update({ where: { id: item.id }, data: { estado: 'REPARADO' } });
    await prisma.equipo.update({ where: { id: equipment.id }, data: { estadoTecnico: 'OK' } });

    const reopenedResponse = await reopenTicket(command(`/api/tickets/${ticketId}/reabrir`, {
      motivo: 'Again', equiposSeleccionados: [item.id], equiposData: [{ itemId: item.id, nuevaDescripcion: 'Again' }],
    }), { params: { id: String(ticketId) } });
    assert.equal(reopenedResponse.status, 200);
    const reopenedEvent = await prisma.domainEvent.findFirstOrThrow({ where: { tenantId: tenant.id, aggregateType: 'TICKET', aggregateId: String(ticketId), changeKinds: { has: 'reopened' } } });
    const reopenedFcm = await prisma.eventDelivery.findMany({ where: { eventId: reopenedEvent.eventId, sink: 'FCM' } });
    assert.equal(reopenedFcm.length, 1);
    assert.equal(reopenedFcm[0].pushDeviceId, validDevice.id);
    assert.ok(Math.abs(reopenedFcm[0].expiresAt!.getTime() - reopenedEvent.occurredAt.getTime() - 15 * 60_000) < 2_000);

    const commentResponse = await commentTicket(command(`/api/tickets/${ticketId}/comentarios`, { mensaje: 'Teacher comment' }), { params: { id: String(ticketId) } });
    assert.equal(commentResponse.status, 201);
    const commentEvent = await prisma.domainEvent.findFirstOrThrow({ where: { tenantId: tenant.id, aggregateType: 'TICKET', aggregateId: String(ticketId), changeKinds: { has: 'commented' } } });
    const commentFcm = await prisma.eventDelivery.findMany({ where: { eventId: commentEvent.eventId, sink: 'FCM' } });
    assert.equal(commentFcm.length, 1);
    assert.equal(commentFcm[0].pushDeviceId, validDevice.id);
    assert.ok(Math.abs(commentFcm[0].expiresAt!.getTime() - commentEvent.occurredAt.getTime() - 30 * 60_000) < 2_000);
  } finally {
    await prisma.eventDelivery.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.domainEvent.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.auditLog.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.idempotencyRecord.deleteMany({ where: { principalId: credential.id } });
    await prisma.comentarioTicket.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.ticketReapertura.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.ticketEquipoItem.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.ticket.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.historialEquipo.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.equipo.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.laboratorio.delete({ where: { id: laboratory.id } });
    await prisma.pushDevice.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.tipoEquipo.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.credencialDocente.delete({ where: { id: credential.id } });
    await prisma.usuario.deleteMany({ where: { id: { in: [support.id, inactiveSupport.id, roleChanged.id] } } });
    await prisma.tenant.delete({ where: { id: tenant.id } });
  }
});

test('semantic 4xx ticket commands are ledgered and replayed byte-identically for every producer family', async () => {
  const suffix = `ticket-4xx-${Date.now()}-${process.pid}`;
  const tenant = await prisma.tenant.create({ data: { status: TenantStatus.ACTIVE, slug: suffix, nombre: suffix } });
  const admin = await prisma.usuario.create({ data: {
    tenantId: tenant.id, email: `${suffix}@example.test`, nombre: '4xx admin', rut: `4XX-${suffix}`,
    telefono: '13', rol: RolUsuario.ADMIN, activo: true, accountState: UserAccountState.ACTIVE, emailVerificado: true,
    authCredential: { create: { passwordHash: 'integration-not-used' } },
  } });
  const credential = await prisma.credencialDocente.create({ data: {
    tenantId: tenant.id, username: `4xx-${suffix}`, passwordHash: 'integration-not-used',
  } });
  const type = await prisma.tipoEquipo.create({ data: { tenantId: tenant.id, nombre: `4xx type ${suffix}` } });
  const equipment = await prisma.equipo.create({ data: { tenantId: tenant.id, tipoId: type.id, codigoQR: `4XX-${suffix}`, estadoTecnico: 'FALLA_REPORTADA' } });
  const [pendingTicket, closedTicket] = await Promise.all([
    prisma.ticket.create({ data: { tenantId: tenant.id, titulo: '4xx pending', estado: 'PENDIENTE', asignadoA: admin.id } }),
    prisma.ticket.create({ data: { tenantId: tenant.id, titulo: '4xx closed', estado: 'CERRADO', asignadoA: admin.id } }),
  ]);
  const item = await prisma.ticketEquipoItem.create({ data: { tenantId: tenant.id, ticketId: pendingTicket.id, equipoId: equipment.id, descripcionFalla: '4xx' } });
  const [adminSession, credentialSession] = await Promise.all([
    issueAccessSession({ kind: 'USER', id: admin.id, tenantId: tenant.id, tenantAccessEpoch: 0, role: admin.rol, authEpoch: admin.authEpoch, email: admin.email }),
    issueAccessSession({ kind: 'DESKTOP_CREDENTIAL', id: credential.id, tenantId: tenant.id, tenantAccessEpoch: 0, role: 'DESKTOP_CREDENTIAL', authEpoch: credential.authEpoch, username: credential.username }),
  ]);
  type InvalidCase = {
    routeId: string;
    principalId: string;
    invoke: (key: string | null, body: unknown) => Promise<Response>;
    invalidBody: unknown;
    collisionBody: unknown;
  };
  const req = (path: string, method: string, token: string, key: string | null, body: unknown) => new NextRequest(`http://localhost${path}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`, 'content-type': 'application/json',
      ...(key ? { 'idempotency-key': key } : {}),
    },
    body: JSON.stringify(body),
  });
  const cases: InvalidCase[] = [
    {
      routeId: 'ticket.create', principalId: credential.id, invalidBody: { equipos: [] }, collisionBody: { equipos: [{ equipoId: 'bad' }] },
      invoke: (key, body) => createTicket(req('/api/tickets', 'POST', credentialSession.accessToken, key, body)),
    },
    {
      routeId: 'ticket.startRepair', principalId: admin.id, invalidBody: {}, collisionBody: { qrCode: '' },
      invoke: (key, body) => startTicketRepair(req(`/api/tickets/${pendingTicket.id}/start-repair`, 'POST', adminSession.accessToken, key, body), { params: { id: String(pendingTicket.id) } }),
    },
    {
      routeId: 'ticket.reopen', principalId: admin.id, invalidBody: { equiposSeleccionados: [] }, collisionBody: { equiposSeleccionados: [null] },
      invoke: (key, body) => reopenTicket(req(`/api/tickets/${closedTicket.id}/reabrir`, 'POST', adminSession.accessToken, key, body), { params: { id: String(closedTicket.id) } }),
    },
    {
      routeId: 'ticket.edit', principalId: admin.id,
      invalidBody: { itemsEquipo: [{ id: item.id }], itemsARemover: [item.id] }, collisionBody: { itemsARemover: [item.id, item.id] },
      invoke: (key, body) => editTicket(req(`/api/tickets/${pendingTicket.id}/editar`, 'PATCH', adminSession.accessToken, key, body), { params: { id: String(pendingTicket.id) } }),
    },
    {
      routeId: 'ticket.comment', principalId: admin.id, invalidBody: { mensaje: '' }, collisionBody: { content: '' },
      invoke: (key, body) => commentTicket(req(`/api/tickets/${pendingTicket.id}/comentarios`, 'POST', adminSession.accessToken, key, body), { params: { id: String(pendingTicket.id) } }),
    },
    {
      routeId: 'ticket.item.update', principalId: admin.id, invalidBody: { action: 'bad' }, collisionBody: { action: 'other' },
      invoke: (key, body) => updateTicketItem(req(`/api/tickets/items/${item.id}`, 'PATCH', adminSession.accessToken, key, body), { params: { id: String(item.id) } }),
    },
  ];
  try {
    for (const fixture of cases) {
      const missing = await fixture.invoke(null, fixture.invalidBody);
      assert.equal(missing.status, 400, `${fixture.routeId}: missing key`);
      assert.equal((await missing.json()).error.code, 'IDEMPOTENCY_KEY_REQUIRED');

      const key = randomUUID();
      const first = await fixture.invoke(key, fixture.invalidBody);
      assert.equal(first.status, 400, `${fixture.routeId}: semantic 4xx`);
      const firstBytes = Buffer.from(await first.arrayBuffer());
      const replay = await fixture.invoke(key, fixture.invalidBody);
      assert.equal(replay.status, 400, `${fixture.routeId}: replay status`);
      assert.deepEqual(Buffer.from(await replay.arrayBuffer()), firstBytes, `${fixture.routeId}: replay bytes`);
      const record = await prisma.idempotencyRecord.findUniqueOrThrow({
        where: { principalKind_principalId_routeId_key: {
          principalKind: fixture.principalId === credential.id ? 'DESKTOP_CREDENTIAL' : 'USER',
          principalId: fixture.principalId, routeId: fixture.routeId, key,
        } },
      });
      assert.equal(record.status, 'COMPLETED');
      assert.equal(record.responseStatus, 400);
      const collision = await fixture.invoke(key, fixture.collisionBody);
      assert.equal(collision.status, 409, `${fixture.routeId}: collision`);
      assert.equal((await collision.json()).error.code, 'IDEMPOTENCY_KEY_REUSED');
    }
    assert.equal(await prisma.domainEvent.count({ where: { tenantId: tenant.id } }), 0);
  } finally {
    await prisma.idempotencyRecord.deleteMany({ where: { principalId: { in: [admin.id, credential.id] } } });
    await prisma.ticketEquipoItem.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.ticket.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.equipo.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.tipoEquipo.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.credencialDocente.delete({ where: { id: credential.id } });
    await prisma.usuario.delete({ where: { id: admin.id } });
    await prisma.tenant.delete({ where: { id: tenant.id } });
  }
});

test('equipment producers emit the exact aggregate multiset, move/delete layout events and reject cross-tenant references', async () => {
  const suffix = `equipment-producers-${Date.now()}-${process.pid}`;
  const [tenant, foreignTenant] = await Promise.all([
    prisma.tenant.create({ data: { status: TenantStatus.ACTIVE, slug: suffix, nombre: suffix } }),
    prisma.tenant.create({ data: { status: TenantStatus.ACTIVE, slug: `foreign-${suffix}`, nombre: `Foreign ${suffix}` } }),
  ]);
  const admin = await prisma.usuario.create({ data: {
    tenantId: tenant.id, email: `${suffix}@example.test`, nombre: 'Equipment admin', rut: `EQP-${suffix}`,
    telefono: '21', rol: RolUsuario.ADMIN, activo: true, accountState: UserAccountState.ACTIVE, emailVerificado: true,
    authCredential: { create: { passwordHash: 'integration-not-used' } },
  } });
  const [floorOne, floorTwo] = await Promise.all([
    prisma.piso.create({ data: { tenantId: tenant.id, nombre: 'F1', numero: 1, tipo: 'LABORATORIO' } }),
    prisma.piso.create({ data: { tenantId: tenant.id, nombre: 'F2', numero: 2, tipo: 'LABORATORIO' } }),
  ]);
  const labOne = await prisma.laboratorio.create({ data: { tenantId: tenant.id, nombre: 'Lab 1', pisoId: floorOne.id } });
  const labTwo = await prisma.laboratorio.create({ data: { tenantId: tenant.id, nombre: 'Lab 2', pisoId: floorTwo.id } });
  const [alpha, beta] = await Promise.all([
    prisma.credencialDocente.create({ data: { tenantId: tenant.id, username: `alpha-${suffix}`, passwordHash: 'integration-not-used' } }),
    prisma.credencialDocente.create({ data: { tenantId: tenant.id, username: `beta-${suffix}`, passwordHash: 'integration-not-used' } }),
  ]);
  const type = await prisma.tipoEquipo.create({ data: { tenantId: tenant.id, nombre: `Type ${suffix}` } });

  const foreignType = await prisma.tipoEquipo.create({ data: { tenantId: foreignTenant.id, nombre: `Foreign type ${suffix}` } });
  const foreignLab = await prisma.laboratorio.create({ data: { tenantId: foreignTenant.id, nombre: 'Foreign lab' } });
  const foreignCredential = await prisma.credencialDocente.create({ data: { tenantId: foreignTenant.id, username: `foreign-${suffix}`, passwordHash: 'integration-not-used' } });
  const foreignEquipment = await prisma.equipo.create({ data: { tenantId: foreignTenant.id, tipoId: foreignType.id, codigoQR: `FOREIGN-EQP-${suffix}` } });

  const session = await issueAccessSession({ kind: 'USER', id: admin.id, tenantId: tenant.id, tenantAccessEpoch: 0, role: admin.rol, authEpoch: admin.authEpoch, email: admin.email });
  const request = (path: string, method: string, body: unknown = {}, key = randomUUID()) => new NextRequest(`http://localhost${path}`, {
    method,
    headers: { authorization: `Bearer ${session.accessToken}`, 'content-type': 'application/json', 'idempotency-key': key },
    body: JSON.stringify(body),
  });

  const room = (suffixKey: string) => `tenant:${tenant.id}:${suffixKey}`;
  const key = (suffixKey: string) => `tenant:${tenant.id}:${suffixKey}`;
  const seen = new Set<string>();
  /** Events this tenant gained since the previous call, in a stable aggregate order. */
  const newEvents = async () => {
    const all = await prisma.domainEvent.findMany({
      where: { tenantId: tenant.id },
      orderBy: [{ aggregateType: 'asc' }, { aggregateId: 'asc' }, { aggregateVersion: 'asc' }],
    });
    const fresh = all.filter((event) => !seen.has(event.eventId));
    for (const event of fresh) seen.add(event.eventId);
    return fresh;
  };
  const destinationsOf = async (eventId: string) => (await prisma.eventDelivery.findMany({ where: { eventId }, select: { destinationKey: true } }))
    .map(({ destinationKey }) => destinationKey).sort();

  const equipmentRooms = (equipmentId: number, opts: { owner?: string[]; lab?: number[]; floor?: number[] }) => [
    room('role:admin'), room('role:support'), room('map'), room(`equipment:${equipmentId}`),
    ...(opts.owner ?? []).map((id) => room(`credential:${id}`)),
    ...(opts.lab ?? []).map((id) => room(`lab:${id}`)),
    ...(opts.floor ?? []).map((id) => room(`floor:${id}`)),
  ].sort();
  const labRooms = (labId: number, floorId: number) => [
    room('role:admin'), room('role:support'), room('map'), room(`lab:${labId}`), room(`floor:${floorId}`),
  ].sort();
  const equipmentFixtureKeys = (
    variant: 'move' | 'owner',
    aliases: [string, string | number][],
  ) => {
    const expected = fixtureFor('equipment.update', variant).expected.events!
      .find((event) => event.eventRef === 'equipment')!;
    const aliasMap = new Map(aliases);
    return expected.queryKeys
      .map(stripCatalogTenantPrefix)
      .map((queryKey) => resolvePlaceholders(queryKey, aliasMap) as string)
      .map((queryKey) => tenantQualified(tenant.id, queryKey));
  };

  let equipmentId = 0;
  const batchIds: number[] = [];
  try {
    // ---- equipment.create: one Equipment `created` v1, no Space event ----
    const createResponse = await createEquipment(request('/api/equipos_api', 'POST', {
      tipoId: type.id, laboratorioId: labOne.id, credencialDocenteId: alpha.id,
      estadoOperativo: 'ACTIVO', estadoTecnico: 'OK', descripcion: 'Acceptance single',
    }));
    assert.equal(createResponse.status, 201);
    equipmentId = (await createResponse.json()).data.id;

    let events = await newEvents();
    assert.equal(events.length, 1, 'create emits only the Equipment aggregate');
    assert.equal(events[0].aggregateType, 'EQUIPMENT');
    assert.equal(events[0].aggregateVersion, 1);
    assert.deepEqual(events[0].changeKinds, ['created']);
    assert.deepEqual(events[0].beforeScopes, []);
    assert.deepEqual(events[0].queryKeys, [
      key('equipment:list'), key(`equipment:detail:${equipmentId}`), key(`equipment:mine:${alpha.id}`),
      key(`lab:${labOne.id}:layout`), key(`floor:${floorOne.id}:layout`), key('map:global'),
    ]);
    assert.deepEqual(await destinationsOf(events[0].eventId), equipmentRooms(equipmentId, { owner: [alpha.id], lab: [labOne.id], floor: [floorOne.id] }));

    // ---- equipment.batchCreate: N `created` events, one per unit, shared correlationId ----
    const batchResponse = await batchCreateEquipment(request('/api/equipos_api/lote', 'POST', {
      tipoId: type.id, cantidad: 2, estadoOperativo: 'ACTIVO', estadoTecnico: 'OK', ubicacion: { laboratorioId: labOne.id },
    }));
    assert.equal(batchResponse.status, 201);
    batchIds.push(...(await batchResponse.json()).data.equipment.map((item: { id: number }) => item.id));
    events = await newEvents();
    assert.equal(events.length, 2, 'batchCreate emits exactly one event per created unit and no batch aggregate');
    assert.ok(events.every((event) => event.aggregateType === 'EQUIPMENT' && event.aggregateVersion === 1));
    assert.ok(events.every((event) => event.changeKinds.join() === 'created'));
    assert.equal(events[0].correlationId, events[1].correlationId);
    assert.deepEqual(events.map((event) => event.aggregateId).sort(), batchIds.map(String).sort());

    // ---- equipment.update (description only): stable scopes, no Space event ----
    assert.equal((await updateEquipment(request(`/api/equipos_api/${equipmentId}`, 'PUT', { descripcion: 'Acceptance updated' }), { params: { id: String(equipmentId) } })).status, 200);
    events = await newEvents();
    assert.equal(events.length, 1, 'a description-only update never touches a Space aggregate');
    assert.equal(events[0].aggregateVersion, 2);
    assert.deepEqual(events[0].changeKinds, ['updated']);
    assert.deepEqual(events[0].beforeScopes, events[0].afterScopes);

    // ---- equipment.update (move): Equipment + old Space + new Space ----
    assert.equal((await updateEquipment(request(`/api/equipos_api/${equipmentId}`, 'PUT', { laboratorioId: labTwo.id, aulaId: null }), { params: { id: String(equipmentId) } })).status, 200);
    events = await newEvents();
    assert.equal(events.length, 3, 'a move emits Equipment plus one event per space whose occupancy really changed');
    const movedEquipment = events.find((event) => event.aggregateType === 'EQUIPMENT')!;
    assert.equal(movedEquipment.aggregateVersion, 3);
    assert.deepEqual(movedEquipment.changeKinds, ['updated', 'moved']);
    assert.deepEqual(await destinationsOf(movedEquipment.eventId), equipmentRooms(equipmentId, {
      owner: [alpha.id], lab: [labOne.id, labTwo.id], floor: [floorOne.id, floorTwo.id],
    }));
    assert.deepEqual(movedEquipment.queryKeys, equipmentFixtureKeys('move', [
      ['resource.id', equipmentId], ['resource.owner.id', alpha.id],
      ['lab.1.id', labOne.id], ['lab.2.id', labTwo.id],
      ['floor.1.id', floorOne.id], ['floor.2.id', floorTwo.id],
    ]));
    const labEvents = events.filter((event) => event.aggregateType === 'LABORATORY');
    assert.deepEqual(labEvents.map((event) => event.aggregateId).sort(), [String(labOne.id), String(labTwo.id)].sort());
    for (const labEvent of labEvents) {
      assert.equal(labEvent.type, 'LaboratoryChanged');
      assert.deepEqual(labEvent.changeKinds, ['updated']);
      assert.equal(labEvent.aggregateVersion, 2, 'each affected space is bumped exactly once by the command');
      assert.equal(labEvent.correlationId, movedEquipment.correlationId);
      const isOld = labEvent.aggregateId === String(labOne.id);
      assert.deepEqual(labEvent.queryKeys, [
        key(`lab:${isOld ? labOne.id : labTwo.id}:layout`), key(`floor:${isOld ? floorOne.id : floorTwo.id}:layout`), key('map:global'),
      ]);
      assert.deepEqual(await destinationsOf(labEvent.eventId), labRooms(isOld ? labOne.id : labTwo.id, isOld ? floorOne.id : floorTwo.id));
    }
    assert.equal((await prisma.laboratorio.findUniqueOrThrow({ where: { id: labOne.id } })).version, 2);
    assert.equal((await prisma.laboratorio.findUniqueOrThrow({ where: { id: labTwo.id } })).version, 2);

    // ---- equipment.update (owner): old and new owner both reached, no Space event ----
    assert.equal((await updateEquipment(request(`/api/equipos_api/${equipmentId}`, 'PUT', { credencialDocenteId: beta.id }), { params: { id: String(equipmentId) } })).status, 200);
    events = await newEvents();
    assert.equal(events.length, 1, 'an owner change moves nothing, so no Space aggregate is touched');
    assert.equal(events[0].aggregateVersion, 4);
    assert.deepEqual(events[0].changeKinds, ['updated', 'owner_changed']);
    assert.deepEqual(await destinationsOf(events[0].eventId), equipmentRooms(equipmentId, {
      owner: [alpha.id, beta.id], lab: [labTwo.id], floor: [floorTwo.id],
    }));
    assert.deepEqual(events[0].queryKeys, equipmentFixtureKeys('owner', [
      ['resource.id', equipmentId], ['credential.alpha.id', alpha.id], ['credential.beta.id', beta.id],
      ['lab.2.id', labTwo.id], ['floor.2.id', floorTwo.id],
    ]));

    // ---- equipment.status ----
    assert.equal((await updateEquipmentStatus(request(`/api/equipos_api/${equipmentId}/status`, 'PATCH', { estadoTecnico: 'REPARADO' }), { params: { id: String(equipmentId) } })).status, 200);
    events = await newEvents();
    assert.equal(events.length, 1);
    assert.equal(events[0].aggregateVersion, 5);
    assert.deepEqual(events[0].changeKinds, ['status']);
    assert.deepEqual(events[0].beforeScopes, events[0].afterScopes);

    // ---- equipment.qrPdf: full audience, EK/ED/EM only, byte-identical replay ----
    await prisma.equipo.update({ where: { id: equipmentId }, data: { codigoQR: `QR-${suffix}` } });
    const qrKey = randomUUID();
    const qrResponse = await generateQrPdf(request('/api/equipos_api/generar-qr-pdf', 'POST', { equipoIds: [equipmentId] }, qrKey));
    assert.equal(qrResponse.status, 200);
    assert.equal(qrResponse.headers.get('content-type'), 'application/pdf');
    const qrBytes = Buffer.from(await qrResponse.arrayBuffer());
    assert.ok(qrBytes.length > 0);
    events = await newEvents();
    assert.equal(events.length, 1);
    assert.equal(events[0].aggregateVersion, 6);
    assert.deepEqual(events[0].changeKinds, ['qr_printed']);
    assert.deepEqual(events[0].queryKeys, [
      key('equipment:list'), key(`equipment:detail:${equipmentId}`), key(`equipment:mine:${beta.id}`),
    ], 'qr_printed invalidates EK/ED/EM only — never layout or map');
    assert.deepEqual(await destinationsOf(events[0].eventId), equipmentRooms(equipmentId, {
      owner: [beta.id], lab: [labTwo.id], floor: [floorTwo.id],
    }), 'qr_printed keeps the full stable Equipment audience including lab/floor');
    const qrReplay = await generateQrPdf(request('/api/equipos_api/generar-qr-pdf', 'POST', { equipoIds: [equipmentId] }, qrKey));
    assert.equal(qrReplay.status, 200);
    assert.deepEqual(Buffer.from(await qrReplay.arrayBuffer()), qrBytes, 'replay returns the stored bytes verbatim');
    assert.equal((await newEvents()).length, 0, 'a replay never mints a new event');

    // ---- equipment.qrPdf CAS race: exactly one winner, the loser is QR_RENDER_STALE ----
    const [raceA, raceB] = await Promise.all([
      generateQrPdf(request('/api/equipos_api/generar-qr-pdf', 'POST', { equipoIds: [equipmentId] })),
      generateQrPdf(request('/api/equipos_api/generar-qr-pdf', 'POST', { equipoIds: [equipmentId] })),
    ]);
    assert.deepEqual([raceA.status, raceB.status].sort(), [200, 409]);
    const loser = raceA.status === 409 ? raceA : raceB;
    assert.equal((await loser.json()).error.code, 'QR_RENDER_STALE');
    assert.equal((await prisma.equipo.findUniqueOrThrow({ where: { id: equipmentId } })).version, 7, 'only the winner bumped the aggregate');
    events = await newEvents();
    assert.equal(events.length, 1, 'the stale render committed nothing');
    assert.equal(events[0].aggregateVersion, 7);

    // ---- Cross-tenant negatives: nothing reaches the outbox of either tenant ----
    const foreignParams = { params: { id: String(foreignEquipment.id) } };
    assert.equal((await updateEquipment(request(`/api/equipos_api/${foreignEquipment.id}`, 'PUT', { descripcion: 'nope' }), foreignParams)).status, 404);
    assert.equal((await updateEquipmentStatus(request(`/api/equipos_api/${foreignEquipment.id}/status`, 'PATCH', { estadoTecnico: 'OK' }), foreignParams)).status, 404);
    assert.equal((await deleteEquipment(request(`/api/equipos_api/${foreignEquipment.id}`, 'DELETE'), foreignParams)).status, 404);
    assert.equal((await generateQrPdf(request('/api/equipos_api/generar-qr-pdf', 'POST', { equipoIds: [foreignEquipment.id] }))).status, 404);
    assert.equal((await createEquipment(request('/api/equipos_api', 'POST', { tipoId: foreignType.id }))).status, 404);
    assert.equal((await createEquipment(request('/api/equipos_api', 'POST', { tipoId: type.id, credencialDocenteId: foreignCredential.id }))).status, 404);
    assert.equal((await batchCreateEquipment(request('/api/equipos_api/lote', 'POST', { tipoId: type.id, cantidad: 1, ubicacion: { laboratorioId: foreignLab.id } }))).status, 404);
    assert.equal((await updateEquipment(request(`/api/equipos_api/${equipmentId}`, 'PUT', { laboratorioId: foreignLab.id }), { params: { id: String(equipmentId) } })).status, 404);
    assert.equal(await prisma.domainEvent.count({ where: { tenantId: foreignTenant.id } }), 0);
    assert.equal((await newEvents()).length, 0, 'every rejected command aborted before appendDomainEvents');
    assert.equal((await prisma.equipo.findUniqueOrThrow({ where: { id: equipmentId } })).version, 7);

    // ---- equipment.delete: tombstone with empty afterScopes plus its space ----
    assert.equal((await deleteEquipment(request(`/api/equipos_api/${equipmentId}`, 'DELETE'), { params: { id: String(equipmentId) } })).status, 204);
    events = await newEvents();
    assert.equal(events.length, 2, 'deleting a located equipment also updates the space it leaves');
    const tombstone = events.find((event) => event.aggregateType === 'EQUIPMENT')!;
    assert.equal(tombstone.aggregateVersion, 8, 'tombstone is v+1 over the last committed version');
    assert.deepEqual(tombstone.changeKinds, ['deleted']);
    assert.deepEqual(tombstone.afterScopes, []);
    assert.deepEqual(await destinationsOf(tombstone.eventId), equipmentRooms(equipmentId, {
      owner: [beta.id], lab: [labTwo.id], floor: [floorTwo.id],
    }), 'the tombstone still reaches everyone who could see the equipment');
    const deletedLabEvent = events.find((event) => event.aggregateType === 'LABORATORY')!;
    assert.equal(deletedLabEvent.aggregateId, String(labTwo.id));
    assert.equal(deletedLabEvent.aggregateVersion, 3);
    assert.equal(await prisma.equipo.count({ where: { id: equipmentId } }), 0);

    // ---- equipment.delete of a spaceless unit: Equipment only ----
    const spaceless = await prisma.equipo.create({ data: { tenantId: tenant.id, tipoId: type.id } });
    assert.equal((await deleteEquipment(request(`/api/equipos_api/${spaceless.id}`, 'DELETE'), { params: { id: String(spaceless.id) } })).status, 204);
    events = await newEvents();
    assert.equal(events.length, 1, 'a spaceless delete has no layout to update');
    assert.equal(events[0].aggregateType, 'EQUIPMENT');
  } finally {
    await prisma.eventDelivery.deleteMany({ where: { tenantId: { in: [tenant.id, foreignTenant.id] } } });
    await prisma.domainEvent.deleteMany({ where: { tenantId: { in: [tenant.id, foreignTenant.id] } } });
    await prisma.auditLog.deleteMany({ where: { tenantId: { in: [tenant.id, foreignTenant.id] } } });
    await prisma.idempotencyRecord.deleteMany({ where: { principalId: admin.id } });
    await prisma.historialEquipo.deleteMany({ where: { tenantId: { in: [tenant.id, foreignTenant.id] } } });
    await prisma.equipo.deleteMany({ where: { tenantId: { in: [tenant.id, foreignTenant.id] } } });
    await prisma.loteRegistro.deleteMany({ where: { tenantId: { in: [tenant.id, foreignTenant.id] } } });
    await prisma.credencialDocente.deleteMany({ where: { tenantId: { in: [tenant.id, foreignTenant.id] } } });
    await prisma.tipoEquipo.deleteMany({ where: { tenantId: { in: [tenant.id, foreignTenant.id] } } });
    await prisma.laboratorio.deleteMany({ where: { tenantId: { in: [tenant.id, foreignTenant.id] } } });
    await prisma.aula.deleteMany({ where: { tenantId: { in: [tenant.id, foreignTenant.id] } } });
    await prisma.piso.deleteMany({ where: { tenantId: { in: [tenant.id, foreignTenant.id] } } });
    await prisma.usuario.delete({ where: { id: admin.id } });
    await prisma.tenant.deleteMany({ where: { id: { in: [tenant.id, foreignTenant.id] } } });
  }
});

test('space producers emit created/updated/deleted with floor reparenting and reject cross-tenant references', async () => {
  const suffix = `space-producers-${Date.now()}-${process.pid}`;
  const [tenant, foreignTenant] = await Promise.all([
    prisma.tenant.create({ data: { status: TenantStatus.ACTIVE, slug: suffix, nombre: suffix } }),
    prisma.tenant.create({ data: { status: TenantStatus.ACTIVE, slug: `foreign-${suffix}`, nombre: `Foreign ${suffix}` } }),
  ]);
  const admin = await prisma.usuario.create({ data: {
    tenantId: tenant.id, email: `${suffix}@example.test`, nombre: 'Space admin', rut: `SPC-${suffix}`,
    telefono: '22', rol: RolUsuario.ADMIN, activo: true, accountState: UserAccountState.ACTIVE, emailVerificado: true,
    authCredential: { create: { passwordHash: 'integration-not-used' } },
  } });
  const foreignFloor = await prisma.piso.create({ data: { tenantId: foreignTenant.id, nombre: 'FF', numero: 9, tipo: 'LABORATORIO' } });
  const foreignLab = await prisma.laboratorio.create({ data: { tenantId: foreignTenant.id, nombre: 'Foreign lab' } });
  const foreignClassroom = await prisma.aula.create({ data: { tenantId: foreignTenant.id, nombre: 'Foreign room' } });

  const session = await issueAccessSession({ kind: 'USER', id: admin.id, tenantId: tenant.id, tenantAccessEpoch: 0, role: admin.rol, authEpoch: admin.authEpoch, email: admin.email });
  const request = (path: string, method: string, body: unknown = {}) => new NextRequest(`http://localhost${path}`, {
    method,
    headers: { authorization: `Bearer ${session.accessToken}`, 'content-type': 'application/json', 'idempotency-key': randomUUID() },
    body: JSON.stringify(body),
  });
  const key = (suffixKey: string) => `tenant:${tenant.id}:${suffixKey}`;
  const seen = new Set<string>();
  const newEvents = async () => {
    const all = await prisma.domainEvent.findMany({ where: { tenantId: tenant.id }, orderBy: [{ aggregateType: 'asc' }, { aggregateVersion: 'asc' }] });
    const fresh = all.filter((event) => !seen.has(event.eventId));
    for (const event of fresh) seen.add(event.eventId);
    return fresh;
  };
  const destinationsOf = async (eventId: string) => (await prisma.eventDelivery.findMany({ where: { eventId }, select: { destinationKey: true } }))
    .map(({ destinationKey }) => destinationKey).sort();

  try {
    // ---- floor.create/update/delete ----
    const floorResponse = await createFloor(request('/api/pisos', 'POST', { nombre: 'Acceptance Floor', tipo: 'LABORATORIO', numero: 99 }));
    assert.equal(floorResponse.status, 201);
    const floorId: number = (await floorResponse.json()).data.id;
    let events = await newEvents();
    assert.equal(events.length, 1);
    assert.equal(events[0].type, 'FloorChanged');
    assert.equal(events[0].aggregateVersion, 1);
    assert.deepEqual(events[0].changeKinds, ['created']);
    assert.deepEqual(events[0].beforeScopes, []);
    assert.deepEqual(events[0].queryKeys, [key(`floor:${floorId}:layout`), key('map:global')]);
    assert.deepEqual(await destinationsOf(events[0].eventId), [
      key('role:admin'), key('role:support'), key('map'), key(`floor:${floorId}`),
    ].sort());

    assert.equal((await updateFloor(request(`/api/pisos/${floorId}`, 'PUT', { nombre: 'Acceptance Floor Updated', numero: 98 }), { params: { id: String(floorId) } })).status, 200);
    events = await newEvents();
    assert.equal(events.length, 1);
    assert.equal(events[0].aggregateVersion, 2);
    assert.deepEqual(events[0].changeKinds, ['updated']);
    assert.deepEqual(events[0].beforeScopes, events[0].afterScopes, 'a floor has no parent, so its scopes are stable');

    // ---- lab.create -> reparent onto the floor -> delete ----
    const labResponse = await createLaboratory(request('/api/laboratorios', 'POST', { nombre: 'Acceptance Lab', numero: 'A-1' }));
    assert.equal(labResponse.status, 201);
    const labId: number = (await labResponse.json()).data.id;
    events = await newEvents();
    assert.equal(events.length, 1);
    assert.equal(events[0].type, 'LaboratoryChanged');
    assert.deepEqual(events[0].changeKinds, ['created']);
    assert.deepEqual(events[0].queryKeys, [key(`lab:${labId}:layout`), key('map:global')]);
    assert.deepEqual(await destinationsOf(events[0].eventId), [
      key('role:admin'), key('role:support'), key('map'), key(`lab:${labId}`),
    ].sort(), 'a floorless lab carries no floor scope');

    assert.equal((await updateLaboratory(request(`/api/laboratorios/${labId}`, 'PUT', { nombre: 'Acceptance Lab Updated', pisoId: floorId }), { params: { id: String(labId) } })).status, 200);
    events = await newEvents();
    assert.equal(events.length, 1);
    assert.equal(events[0].aggregateVersion, 2);
    assert.deepEqual(events[0].changeKinds, ['updated']);
    const scopeIds = (scopes: unknown) => (scopes as { scopeType?: string; role?: string; resourceId?: string }[])
      .map((scope) => (scope.scopeType ? `${scope.scopeType}${scope.resourceId ? `:${scope.resourceId}` : ''}` : `role:${scope.role}`)).sort();
    assert.deepEqual(scopeIds(events[0].beforeScopes), ['map', `lab:${labId}`, 'role:admin', 'role:support'].sort(),
      'before the reparent the lab belonged to no floor');
    assert.deepEqual(scopeIds(events[0].afterScopes), ['map', `lab:${labId}`, `floor:${floorId}`, 'role:admin', 'role:support'].sort());
    assert.deepEqual(await destinationsOf(events[0].eventId), [
      key('role:admin'), key('role:support'), key('map'), key(`lab:${labId}`), key(`floor:${floorId}`),
    ].sort(), 'reparenting delivers to the union of the old and the new floor scope');
    assert.deepEqual(events[0].queryKeys, [
      key(`lab:${labId}:layout`), key(`floor:${floorId}:layout`), key('map:global'),
    ], 'both the old and the new floor layout keys are invalidated in canonical Space order');

    // ---- classroom.create/update/delete ----
    const classroomResponse = await createClassroom(request('/api/aulas', 'POST', { nombre: 'Acceptance Room', numero: 'R-1' }));
    assert.equal(classroomResponse.status, 201);
    const classroomId: number = (await classroomResponse.json()).data.id;
    events = await newEvents();
    assert.equal(events.length, 1);
    assert.equal(events[0].type, 'ClassroomChanged');
    assert.deepEqual(events[0].queryKeys, [key(`classroom:${classroomId}:layout`), key('map:global')]);
    assert.equal((await updateClassroom(request(`/api/aulas/${classroomId}`, 'PUT', { nombre: 'Acceptance Room Updated' }), { params: { id: String(classroomId) } })).status, 200);
    events = await newEvents();
    assert.equal(events.length, 1);
    assert.deepEqual(events[0].changeKinds, ['updated']);
    assert.equal(events[0].aggregateVersion, 2);

    // ---- Cross-tenant and precondition negatives ----
    assert.equal((await updateLaboratory(request(`/api/laboratorios/${foreignLab.id}`, 'PUT', { nombre: 'nope' }), { params: { id: String(foreignLab.id) } })).status, 404);
    assert.equal((await deleteLaboratory(request(`/api/laboratorios/${foreignLab.id}`, 'DELETE'), { params: { id: String(foreignLab.id) } })).status, 404);
    assert.equal((await updateClassroom(request(`/api/aulas/${foreignClassroom.id}`, 'PUT', { nombre: 'nope' }), { params: { id: String(foreignClassroom.id) } })).status, 404);
    assert.equal((await deleteClassroom(request(`/api/aulas/${foreignClassroom.id}`, 'DELETE'), { params: { id: String(foreignClassroom.id) } })).status, 404);
    assert.equal((await updateFloor(request(`/api/pisos/${foreignFloor.id}`, 'PUT', { nombre: 'nope' }), { params: { id: String(foreignFloor.id) } })).status, 404);
    assert.equal((await deleteFloor(request(`/api/pisos/${foreignFloor.id}`, 'DELETE'), { params: { id: String(foreignFloor.id) } })).status, 404);
    assert.equal((await updateLaboratory(request(`/api/laboratorios/${labId}`, 'PUT', { pisoId: foreignFloor.id }), { params: { id: String(labId) } })).status, 404, 'a foreign pisoId can never be persisted');
    assert.equal((await updateClassroom(request(`/api/aulas/${classroomId}`, 'PUT', { pisoId: foreignFloor.id }), { params: { id: String(classroomId) } })).status, 404);
    assert.equal((await deleteFloor(request(`/api/pisos/${floorId}`, 'DELETE'), { params: { id: String(floorId) } })).status, 409, 'a floor with spaces cannot be deleted');
    assert.equal(await prisma.domainEvent.count({ where: { tenantId: foreignTenant.id } }), 0);
    assert.equal((await newEvents()).length, 0, 'every rejected space command aborted before appendDomainEvents');
    assert.equal((await prisma.laboratorio.findUniqueOrThrow({ where: { id: labId } })).version, 2, 'a rejected update never bumps the aggregate');

    // ---- deletes: tombstone v+1 with empty afterScopes ----
    assert.equal((await deleteClassroom(request(`/api/aulas/${classroomId}`, 'DELETE'), { params: { id: String(classroomId) } })).status, 204);
    events = await newEvents();
    assert.equal(events.length, 1);
    assert.deepEqual(events[0].changeKinds, ['deleted']);
    assert.equal(events[0].aggregateVersion, 3);
    assert.deepEqual(events[0].afterScopes, []);

    assert.equal((await deleteLaboratory(request(`/api/laboratorios/${labId}`, 'DELETE'), { params: { id: String(labId) } })).status, 204);
    events = await newEvents();
    assert.equal(events.length, 1);
    assert.equal(events[0].aggregateVersion, 3);
    assert.deepEqual(events[0].afterScopes, []);
    assert.deepEqual(await destinationsOf(events[0].eventId), [
      key('role:admin'), key('role:support'), key('map'), key(`lab:${labId}`), key(`floor:${floorId}`),
    ].sort(), 'the tombstone still reaches the floor the lab belonged to');

    assert.equal((await deleteFloor(request(`/api/pisos/${floorId}`, 'DELETE'), { params: { id: String(floorId) } })).status, 204);
    events = await newEvents();
    assert.equal(events.length, 1);
    assert.equal(events[0].type, 'FloorChanged');
    assert.equal(events[0].aggregateVersion, 3);
    assert.deepEqual(events[0].afterScopes, []);
  } finally {
    await prisma.eventDelivery.deleteMany({ where: { tenantId: { in: [tenant.id, foreignTenant.id] } } });
    await prisma.domainEvent.deleteMany({ where: { tenantId: { in: [tenant.id, foreignTenant.id] } } });
    await prisma.auditLog.deleteMany({ where: { tenantId: { in: [tenant.id, foreignTenant.id] } } });
    await prisma.idempotencyRecord.deleteMany({ where: { principalId: admin.id } });
    await prisma.laboratorio.deleteMany({ where: { tenantId: { in: [tenant.id, foreignTenant.id] } } });
    await prisma.aula.deleteMany({ where: { tenantId: { in: [tenant.id, foreignTenant.id] } } });
    await prisma.piso.deleteMany({ where: { tenantId: { in: [tenant.id, foreignTenant.id] } } });
    await prisma.usuario.delete({ where: { id: admin.id } });
    await prisma.tenant.deleteMany({ where: { id: { in: [tenant.id, foreignTenant.id] } } });
  }
});

test('semantic 4xx equipment and space commands are ledgered and replayed byte-identically', async () => {
  const suffix = `space-4xx-${Date.now()}-${process.pid}`;
  const tenant = await prisma.tenant.create({ data: { status: TenantStatus.ACTIVE, slug: suffix, nombre: suffix } });
  const admin = await prisma.usuario.create({ data: {
    tenantId: tenant.id, email: `${suffix}@example.test`, nombre: '4xx space admin', rut: `S4XX-${suffix}`,
    telefono: '23', rol: RolUsuario.ADMIN, activo: true, accountState: UserAccountState.ACTIVE, emailVerificado: true,
    authCredential: { create: { passwordHash: 'integration-not-used' } },
  } });
  const type = await prisma.tipoEquipo.create({ data: { tenantId: tenant.id, nombre: `4xx space type ${suffix}` } });
  const equipment = await prisma.equipo.create({ data: { tenantId: tenant.id, tipoId: type.id } });
  const lab = await prisma.laboratorio.create({ data: { tenantId: tenant.id, nombre: '4xx lab' } });
  const classroom = await prisma.aula.create({ data: { tenantId: tenant.id, nombre: '4xx room' } });
  const floor = await prisma.piso.create({ data: { tenantId: tenant.id, nombre: '4xx floor', numero: 7, tipo: 'LABORATORIO' } });
  const session = await issueAccessSession({ kind: 'USER', id: admin.id, tenantId: tenant.id, tenantAccessEpoch: 0, role: admin.rol, authEpoch: admin.authEpoch, email: admin.email });
  const req = (path: string, method: string, key: string | null, body: unknown) => new NextRequest(`http://localhost${path}`, {
    method,
    headers: { authorization: `Bearer ${session.accessToken}`, 'content-type': 'application/json', ...(key ? { 'idempotency-key': key } : {}) },
    body: JSON.stringify(body),
  });
  const cases = [
    {
      routeId: 'equipment.create', invalidBody: {}, collisionBody: { tipoId: 0 },
      invoke: (key: string | null, body: unknown) => createEquipment(req('/api/equipos_api', 'POST', key, body)),
    },
    {
      routeId: 'equipment.batchCreate', invalidBody: { tipoId: type.id, cantidad: 0 }, collisionBody: { tipoId: type.id, cantidad: 501 },
      invoke: (key: string | null, body: unknown) => batchCreateEquipment(req('/api/equipos_api/lote', 'POST', key, body)),
    },
    {
      routeId: 'equipment.update', invalidBody: { estadoOperativo: 'BAD' }, collisionBody: { estadoTecnico: 'BAD' },
      invoke: (key: string | null, body: unknown) => updateEquipment(req(`/api/equipos_api/${equipment.id}`, 'PUT', key, body), { params: { id: String(equipment.id) } }),
    },
    {
      routeId: 'equipment.status', invalidBody: {}, collisionBody: { estadoTecnico: 'BAD' },
      invoke: (key: string | null, body: unknown) => updateEquipmentStatus(req(`/api/equipos_api/${equipment.id}/status`, 'PATCH', key, body), { params: { id: String(equipment.id) } }),
    },
    {
      routeId: 'equipment.qrPdf', invalidBody: { equipoIds: [] }, collisionBody: { equipoIds: [1, 1] },
      invoke: (key: string | null, body: unknown) => generateQrPdf(req('/api/equipos_api/generar-qr-pdf', 'POST', key, body)),
    },
    {
      routeId: 'lab.create', invalidBody: {}, collisionBody: { nombre: '   ' },
      invoke: (key: string | null, body: unknown) => createLaboratory(req('/api/laboratorios', 'POST', key, body)),
    },
    {
      routeId: 'classroom.create', invalidBody: {}, collisionBody: { nombre: '   ' },
      invoke: (key: string | null, body: unknown) => createClassroom(req('/api/aulas', 'POST', key, body)),
    },
    {
      routeId: 'floor.create', invalidBody: {}, collisionBody: { nombre: 'x', tipo: 'BAD', numero: 1 },
      invoke: (key: string | null, body: unknown) => createFloor(req('/api/pisos', 'POST', key, body)),
    },
    {
      routeId: 'floor.update', invalidBody: { tipo: 'BAD' }, collisionBody: { numero: 'x' },
      invoke: (key: string | null, body: unknown) => updateFloor(req(`/api/pisos/${floor.id}`, 'PUT', key, body), { params: { id: String(floor.id) } }),
    },
  ];
  try {
    for (const fixture of cases) {
      const missing = await fixture.invoke(null, fixture.invalidBody);
      assert.equal(missing.status, 400, `${fixture.routeId}: missing key`);
      assert.equal((await missing.json()).error.code, 'IDEMPOTENCY_KEY_REQUIRED');

      const key = randomUUID();
      const first = await fixture.invoke(key, fixture.invalidBody);
      assert.equal(first.status, 400, `${fixture.routeId}: semantic 4xx`);
      const firstBytes = Buffer.from(await first.arrayBuffer());
      const replay = await fixture.invoke(key, fixture.invalidBody);
      assert.equal(replay.status, 400, `${fixture.routeId}: replay status`);
      assert.deepEqual(Buffer.from(await replay.arrayBuffer()), firstBytes, `${fixture.routeId}: replay bytes`);
      const record = await prisma.idempotencyRecord.findUniqueOrThrow({
        where: { principalKind_principalId_routeId_key: { principalKind: 'USER', principalId: admin.id, routeId: fixture.routeId, key } },
      });
      assert.equal(record.status, 'COMPLETED');
      assert.equal(record.responseStatus, 400);
      const collision = await fixture.invoke(key, fixture.collisionBody);
      assert.equal(collision.status, 409, `${fixture.routeId}: collision`);
      assert.equal((await collision.json()).error.code, 'IDEMPOTENCY_KEY_REUSED');
    }
    assert.equal(await prisma.domainEvent.count({ where: { tenantId: tenant.id } }), 0);
    assert.equal((await prisma.equipo.findUniqueOrThrow({ where: { id: equipment.id } })).version, 1);
    assert.equal((await prisma.piso.findUniqueOrThrow({ where: { id: floor.id } })).version, 1);
  } finally {
    await prisma.idempotencyRecord.deleteMany({ where: { principalId: admin.id } });
    await prisma.auditLog.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.historialEquipo.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.equipo.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.loteRegistro.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.tipoEquipo.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.laboratorio.deleteMany({ where: { id: lab.id } });
    await prisma.aula.deleteMany({ where: { id: classroom.id } });
    await prisma.piso.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.usuario.delete({ where: { id: admin.id } });
    await prisma.tenant.delete({ where: { id: tenant.id } });
  }
});

test('the frozen systemMutations sequence reproduces operation-fixtures verbatim for all fifteen equipment/space operations', async () => {
  const suffix = `oracle-${Date.now()}-${process.pid}`;
  const tenant = await prisma.tenant.create({ data: { status: TenantStatus.ACTIVE, slug: suffix, nombre: suffix } });
  const admin = await prisma.usuario.create({ data: {
    tenantId: tenant.id, email: `${suffix}@example.test`, nombre: 'Oracle admin', rut: `ORC-${suffix}`,
    telefono: '31', rol: RolUsuario.ADMIN, activo: true, accountState: UserAccountState.ACTIVE, emailVerificado: true,
    authCredential: { create: { passwordHash: 'integration-not-used' } },
  } });
  const [floorOne, floorTwo] = await Promise.all([
    prisma.piso.create({ data: { tenantId: tenant.id, nombre: 'Seed F1', numero: 1, tipo: 'LABORATORIO' } }),
    prisma.piso.create({ data: { tenantId: tenant.id, nombre: 'Seed F2', numero: 2, tipo: 'LABORATORIO' } }),
  ]);
  const labOne = await prisma.laboratorio.create({ data: { tenantId: tenant.id, nombre: 'Seed lab 1', pisoId: floorOne.id } });
  const labTwo = await prisma.laboratorio.create({ data: { tenantId: tenant.id, nombre: 'Seed lab 2', pisoId: floorTwo.id } });
  const [alpha, beta] = await Promise.all([
    prisma.credencialDocente.create({ data: { tenantId: tenant.id, username: `oracle-alpha-${suffix}`, passwordHash: 'integration-not-used' } }),
    prisma.credencialDocente.create({ data: { tenantId: tenant.id, username: `oracle-beta-${suffix}`, passwordHash: 'integration-not-used' } }),
  ]);
  const computer = await prisma.tipoEquipo.create({ data: { tenantId: tenant.id, nombre: `Oracle computer ${suffix}` } });
  const session = await issueAccessSession({ kind: 'USER', id: admin.id, tenantId: tenant.id, tenantAccessEpoch: 0, role: admin.rol, authEpoch: admin.authEpoch, email: admin.email });

  // Seed aliases the catalogue references directly.
  const aliases = new Map<string, string | number>([
    ['equipmentType.computer.id', computer.id],
    ['lab.1.id', labOne.id], ['lab.1', labOne.id], ['lab.2.id', labTwo.id], ['lab.2', labTwo.id],
    ['floor.1.id', floorOne.id], ['floor.2.id', floorTwo.id],
    ['credential.alpha.id', alpha.id], ['credential.beta.id', beta.id],
  ]);

  /** Refreshes the `${prefix.*}` projections the catalogue reads off a live equipment row before each step. */
  const refreshEquipmentAliasesAt = async (prefix: string, equipmentId: number) => {
    const row = await prisma.equipo.findUniqueOrThrow({
      where: { id: equipmentId },
      include: { laboratorio: { select: { id: true, pisoId: true } }, aula: { select: { id: true, pisoId: true } } },
    });
    aliases.set(prefix, row.id);
    aliases.set(`${prefix}.id`, row.id);
    aliases.set(`${prefix}.codigoQR`, row.codigoQR ?? '');
    if (row.credencialDocenteId) aliases.set(`${prefix}.owner.id`, row.credencialDocenteId);
    if (row.laboratorio) {
      aliases.set(`${prefix}.lab`, row.laboratorio.id);
      aliases.set(`${prefix}.lab.id`, row.laboratorio.id);
      if (row.laboratorio.pisoId) aliases.set(`${prefix}.floor.id`, row.laboratorio.pisoId);
    }
    return row;
  };
  const refreshEquipmentAliases = (equipmentId: number) => refreshEquipmentAliasesAt('resource', equipmentId);

  const seen = new Set<string>();
  const newEvents = async () => {
    const all = await prisma.domainEvent.findMany({ where: { tenantId: tenant.id }, orderBy: [{ aggregateType: 'asc' }, { aggregateId: 'asc' }] });
    const fresh = all.filter((event) => !seen.has(event.eventId));
    for (const event of fresh) seen.add(event.eventId);
    return fresh;
  };

  const handlers: Record<string, (req: NextRequest, ctx: { params: { id: string } }) => Promise<Response>> = {
    'equipment.create': (req) => createEquipment(req),
    'equipment.batchCreate': (req) => batchCreateEquipment(req),
    'equipment.update': (req, ctx) => updateEquipment(req, ctx),
    'equipment.status': (req, ctx) => updateEquipmentStatus(req, ctx),
    'equipment.qrPdf': (req) => generateQrPdf(req),
    'equipment.delete': (req, ctx) => deleteEquipment(req, ctx),
    'lab.create': (req) => createLaboratory(req),
    'lab.update': (req, ctx) => updateLaboratory(req, ctx),
    'lab.delete': (req, ctx) => deleteLaboratory(req, ctx),
    'classroom.create': (req) => createClassroom(req),
    'classroom.update': (req, ctx) => updateClassroom(req, ctx),
    'classroom.delete': (req, ctx) => deleteClassroom(req, ctx),
    'floor.create': (req) => createFloor(req),
    'floor.update': (req, ctx) => updateFloor(req, ctx),
    'floor.delete': (req, ctx) => deleteFloor(req, ctx),
  };

  type AggregateKind = 'EQUIPMENT' | 'LABORATORY' | 'CLASSROOM' | 'FLOOR';
  const EXPECTED_AGGREGATE_TYPE: Record<string, AggregateKind> = {
    EquipmentChanged: 'EQUIPMENT', LaboratoryChanged: 'LABORATORY', ClassroomChanged: 'CLASSROOM', FloorChanged: 'FLOOR',
  };
  /** Independent, DB-sourced version oracle: null when the aggregate no longer exists (post-delete). */
  const versionOf = async (aggregateType: AggregateKind, id: number): Promise<number | null> => {
    const row = aggregateType === 'EQUIPMENT' ? await prisma.equipo.findUnique({ where: { id }, select: { version: true } })
      : aggregateType === 'LABORATORY' ? await prisma.laboratorio.findUnique({ where: { id }, select: { version: true } })
        : aggregateType === 'CLASSROOM' ? await prisma.aula.findUnique({ where: { id }, select: { version: true } })
          : await prisma.piso.findUnique({ where: { id }, select: { version: true } });
    return row?.version ?? null;
  };

  type RawScope = { family: string; scopeType?: string; resourceId?: string; roomType?: string; role?: string; principalType?: string; principalId?: string };
  /** Mirrors the label grammar the fixture's `scopes` arrays already use (`role:admin`, `lab:5`, `scope:map`, ...). */
  const labelOfScope = (scope: RawScope): string => {
    if (scope.family === 'subscribe') return scope.scopeType === 'map' ? 'scope:map' : `${scope.scopeType}:${scope.resourceId}`;
    if (scope.roomType === 'role') return `role:${scope.role}`;
    return `${scope.principalType}:${scope.principalId}`;
  };
  const scopeLabelSet = (scopes: unknown): string[] => (scopes as RawScope[]).map(labelOfScope).sort();

  const canonicalJson = (value: unknown): string => {
    if (value === null || typeof value !== 'object') return JSON.stringify(value);
    if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
    return `{${Object.keys(value as Record<string, unknown>).sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson((value as Record<string, unknown>)[key])}`).join(',')}}`;
  };
  type DeliveryRow = { eventRef: string; eventId: string; sink: string; destinationKey: string; orderingKey: string };
  /**
   * The manifest's `deliveryMultisetCanonicalization` invariant (sort by
   * eventRef,eventId,sink,destinationKey,orderingKey; canonically encode each
   * row; SHA-256 the concatenation), applied per physical request. This uses a
   * sorted-keys compact JSON encoding rather than byte-exact RFC 8785 — that
   * exact wire format is the ticket 09 runner's concern — but the same
   * sort/hash strategy, so any drifted field, missing row or unexpected extra
   * row changes the hash.
   */
  const deliveryMultisetHash = (rows: DeliveryRow[]): string => {
    const sorted = [...rows].sort((a, b) => a.eventRef.localeCompare(b.eventRef) || a.eventId.localeCompare(b.eventId)
      || a.sink.localeCompare(b.sink) || a.destinationKey.localeCompare(b.destinationKey) || a.orderingKey.localeCompare(b.orderingKey));
    return createHash('sha256').update(sorted.map(canonicalJson).join('\n'), 'utf8').digest('hex');
  };
  /** Strips the catalogue's `tenant.alpha.id` prefix off each entry, then resolves this run's other placeholders. */
  const resolveCatalogKeys = (keys: string[]): string[] =>
    keys.map(stripCatalogTenantPrefix).map((key) => resolvePlaceholders(key, aliases) as string);

  /** Runs one catalogue operation and reconciles its response and its whole event multiset against the fixture. */
  const runOperation = async (operationId: string, variant?: string) => {
    const fixture = fixtureFor(operationId, variant);
    const url = `http://localhost${resolvePlaceholders(fixture.pathTemplate, aliases) as string}`;
    const body = resolvePlaceholders(fixture.body, aliases);
    const idFromPath = /\/(\d+)(?:\/[a-z-]+)?$/.exec(new URL(url).pathname)?.[1] ?? '0';
    const label = variant ? `${operationId}/${variant}` : operationId;
    const expectedEvents = fixture.expected.events ?? [];

    // Pre-operation version snapshots for aggregates that already exist, so a
    // tombstone's aggregateVersion can be checked against a value independent
    // of the row itself (which is gone after the delete). A create's aggregate
    // id is not resolvable yet at this point, so it is simply skipped here.
    const preVersions = new Map<string, number>();
    for (const expected of expectedEvents) {
      try {
        const aggId = String(resolvePlaceholders(expected.aggregate, aliases));
        const aggregateType = EXPECTED_AGGREGATE_TYPE[expected.type];
        const version = await versionOf(aggregateType, Number(aggId));
        if (version !== null) preVersions.set(`${aggregateType}:${aggId}`, version);
      } catch { /* unresolved: this event's aggregate is created by this very call */ }
    }

    const response = await handlers[operationId](
      new NextRequest(url, {
        method: fixture.method,
        headers: { authorization: `Bearer ${session.accessToken}`, 'content-type': 'application/json', 'idempotency-key': randomUUID() },
        body: JSON.stringify(body),
      }),
      { params: { id: idFromPath } },
    );

    assert.equal(response.status, fixture.expected.status, `${label}: status must match the catalogue`);
    if (fixture.expected.mediaType) {
      assert.equal(response.headers.get('content-type'), fixture.expected.mediaType, `${label}: mediaType`);
    }

    if (Object.keys(fixture.bind).length && response.status < 300 && response.status !== 204) {
      const payload = await response.clone().json();
      for (const [placeholder, expression] of Object.entries(fixture.bind)) {
        const bound = readBindPath(payload, expression);
        const name = placeholder.replace(/^\$\{|\}$/g, '').replace(/\}\./, '.');
        if (Array.isArray(bound)) {
          bound.forEach((value, index) => aliases.set(`${name}[${index}]`, value as number));
        } else if (bound !== null && typeof bound === 'object') {
          const record = bound as { id: number };
          assert.ok(record && record.id !== undefined, `${label}: bind ${expression} must resolve to a row with an id`);
          aliases.set(name, record.id);
          aliases.set(`${name}.id`, record.id);
        } else {
          aliases.set(name, bound as string | number);
        }
      }
    }

    // Exact multiset reconciliation against the catalogue's events[]: every
    // field the operational contract matrix normatively defines, plus a
    // canonical hash of the whole delivery multiset as a final safety net.
    const actual = await newEvents();
    assert.equal(actual.length, expectedEvents.length, `${label}: event cardinality`);
    const actualDeliveryRows: DeliveryRow[] = [];
    const expectedDeliveryRows: DeliveryRow[] = [];
    for (const expected of expectedEvents) {
      const aggregateId = String(resolvePlaceholders(expected.aggregate, aliases));
      const expectedAggregateType = EXPECTED_AGGREGATE_TYPE[expected.type];
      const match = actual.find((event) => event.aggregateId === aggregateId && event.type === expected.type);
      assert.ok(match, `${label}: no ${expected.type} event for aggregate ${aggregateId}`);

      assert.equal(match!.aggregateType, expectedAggregateType, `${label}/${expected.eventRef}: aggregateType`);
      assert.equal(match!.actorKind, 'USER', `${label}/${expected.eventRef}: actor kind`);
      assert.equal(match!.actorId, admin.id, `${label}/${expected.eventRef}: actor id`);
      assert.equal(match!.actorRole, 'ADMIN', `${label}/${expected.eventRef}: actor role`);

      const liveVersion = await versionOf(expectedAggregateType, Number(aggregateId));
      if (expected.changeKinds.includes('deleted')) {
        assert.equal(liveVersion, null, `${label}/${expected.eventRef}: deleted aggregate must not exist`);
        const pre = preVersions.get(`${expectedAggregateType}:${aggregateId}`);
        assert.ok(pre !== undefined, `${label}/${expected.eventRef}: missing pre-delete version snapshot`);
        assert.equal(match!.aggregateVersion, pre! + 1, `${label}/${expected.eventRef}: tombstone version must be pre-delete version + 1`);
      } else {
        assert.equal(liveVersion, match!.aggregateVersion, `${label}/${expected.eventRef}: aggregateVersion must match the live row`);
        if (expected.changeKinds.includes('created')) {
          assert.equal(match!.aggregateVersion, 1, `${label}/${expected.eventRef}: a freshly created aggregate starts at version 1`);
        }
      }

      assert.deepEqual(match!.changeKinds, expected.changeKinds, `${label}/${expected.eventRef}: changeKinds`);

      const fullScopeLabels = resolveCatalogKeys(expected.scopes);
      const beforeLabels = expected.beforeScopes
        ? resolveCatalogKeys(expected.beforeScopes)
        : (expected.changeKinds.includes('created') ? [] : fullScopeLabels);
      const afterLabels = expected.afterScopes
        ? resolveCatalogKeys(expected.afterScopes)
        : (expected.changeKinds.includes('deleted') ? [] : fullScopeLabels);
      assert.deepEqual(scopeLabelSet(match!.beforeScopes), [...beforeLabels].sort(), `${label}/${expected.eventRef}: beforeScopes`);
      assert.deepEqual(scopeLabelSet(match!.afterScopes), [...afterLabels].sort(), `${label}/${expected.eventRef}: afterScopes`);

      assert.deepEqual(
        match!.queryKeys,
        resolveCatalogKeys(expected.queryKeys).map((key) => tenantQualified(tenant.id, key)),
        `${label}/${expected.eventRef}: queryKeys must match the catalogue verbatim, order included`,
      );

      if (expected.payload !== undefined) {
        assert.deepEqual(match!.payload, resolvePlaceholders(expected.payload, aliases), `${label}/${expected.eventRef}: payload contractual`);
      }

      const deliveries = await prisma.eventDelivery.findMany({ where: { eventId: match!.eventId } });
      assert.deepEqual(
        deliveries.filter((delivery) => delivery.sink === 'SOCKET').map((delivery) => delivery.destinationKey).sort(),
        resolveCatalogKeys(expected.destinationKeys.socket).map((scope) => scopeToRoom(tenant.id, scope)).sort(),
        `${label}/${expected.eventRef}: socket destinationKeys multiset`,
      );
      assert.equal(deliveries.filter((delivery) => delivery.sink === 'FCM').length, expected.destinationKeys.fcm.length, `${label}/${expected.eventRef}: fcm deliveries`);
      assert.ok(
        deliveries.every((delivery) => delivery.orderingKey === (resolvePlaceholders(expected.orderingKey, aliases) as string)),
        `${label}/${expected.eventRef}: orderingKey`,
      );

      for (const delivery of deliveries) {
        actualDeliveryRows.push({ eventRef: expected.eventRef, eventId: delivery.eventId, sink: delivery.sink, destinationKey: delivery.destinationKey, orderingKey: delivery.orderingKey });
      }
      const expectedOrderingKey = resolvePlaceholders(expected.orderingKey, aliases) as string;
      for (const scope of resolveCatalogKeys(expected.destinationKeys.socket)) {
        expectedDeliveryRows.push({ eventRef: expected.eventRef, eventId: match!.eventId, sink: 'SOCKET', destinationKey: scopeToRoom(tenant.id, scope), orderingKey: expectedOrderingKey });
      }
    }
    assert.equal(
      deliveryMultisetHash(actualDeliveryRows), deliveryMultisetHash(expectedDeliveryRows),
      `${label}: canonical delivery multiset hash must match the catalogue exactly (cero extras/faltantes)`,
    );
    return response;
  };

  try {
    // The literal systemMutations order for the equipment/space families.
    await runOperation('equipment.create');
    const single = Number(aliases.get('resource.id'));
    await refreshEquipmentAliases(single);

    await runOperation('equipment.batchCreate');
    const batchIds = [Number(aliases.get('resource.ids[0]')), Number(aliases.get('resource.ids[1]'))];
    aliases.set('equipment.1', batchIds[0]); aliases.set('equipment.1.id', batchIds[0]);
    aliases.set('equipment.2', batchIds[1]); aliases.set('equipment.2.id', batchIds[1]);
    // The pair variant's fixture requires an owner scope on both members; the
    // batch command itself never assigns one (matrix-correct), so this test
    // seeds ownership directly, bypassing the ledger like any other fixture
    // precondition (e.g. the populated layoutJson grids in the sibling test).
    await prisma.equipo.update({ where: { id: batchIds[0] }, data: { credencialDocenteId: alpha.id } });
    await prisma.equipo.update({ where: { id: batchIds[1] }, data: { credencialDocenteId: beta.id } });
    await refreshEquipmentAliasesAt('equipment.1', batchIds[0]);
    await refreshEquipmentAliasesAt('equipment.2', batchIds[1]);
    await runOperation('equipment.qrPdf', 'pair');
    aliases.set('resource', single);
    aliases.set('resource.id', single);

    await refreshEquipmentAliases(single);
    await runOperation('equipment.update', 'description');
    assert.equal((await prisma.equipo.findUniqueOrThrow({ where: { id: single } })).laboratorioId, labOne.id,
      'a description-only update must never unassign an INACTIVO equipment');

    await refreshEquipmentAliases(single);
    await runOperation('equipment.status');

    await refreshEquipmentAliases(single);
    await runOperation('equipment.update', 'move');
    assert.equal((await prisma.equipo.findUniqueOrThrow({ where: { id: single } })).laboratorioId, labTwo.id,
      'the frozen move variant must actually relocate the equipment');

    await refreshEquipmentAliases(single);
    await runOperation('equipment.update', 'owner');

    await refreshEquipmentAliases(single);
    await runOperation('equipment.qrPdf', 'single');

    await refreshEquipmentAliases(single);
    await runOperation('equipment.delete');

    for (const family of ['lab', 'classroom', 'floor'] as const) {
      await runOperation(`${family}.create`);
      await runOperation(`${family}.update`);
      await runOperation(`${family}.delete`);
    }
  } finally {
    await prisma.eventDelivery.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.domainEvent.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.auditLog.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.idempotencyRecord.deleteMany({ where: { principalId: admin.id } });
    await prisma.historialEquipo.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.equipo.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.loteRegistro.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.credencialDocente.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.tipoEquipo.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.laboratorio.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.aula.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.piso.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.usuario.delete({ where: { id: admin.id } });
    await prisma.tenant.delete({ where: { id: tenant.id } });
  }
});

test('equipment and space commands clean real layoutJson references atomically and authorize before the ledger', async () => {
  const suffix = `layout-authz-${Date.now()}-${process.pid}`;
  const tenant = await prisma.tenant.create({ data: { status: TenantStatus.ACTIVE, slug: suffix, nombre: suffix } });
  const [admin, support] = await Promise.all([
    prisma.usuario.create({ data: {
      tenantId: tenant.id, email: `admin-${suffix}@example.test`, nombre: 'Layout admin', rut: `LAY-${suffix}`,
      telefono: '32', rol: RolUsuario.ADMIN, activo: true, accountState: UserAccountState.ACTIVE, emailVerificado: true,
      authCredential: { create: { passwordHash: 'integration-not-used' } },
    } }),
    prisma.usuario.create({ data: {
      tenantId: tenant.id, email: `support-${suffix}@example.test`, nombre: 'Layout support', rut: `LAYS-${suffix}`,
      telefono: '33', rol: RolUsuario.SOPORTE_TECNICO, activo: true, accountState: UserAccountState.ACTIVE, emailVerificado: true,
      authCredential: { create: { passwordHash: 'integration-not-used' } },
    } }),
  ]);
  const floor = await prisma.piso.create({ data: {
    tenantId: tenant.id, nombre: 'Mapped floor', numero: 3, tipo: 'LABORATORIO',
    layoutJson: [[{ id: 'c0', x: 0, y: 0, labId: 0, labNombre: 'A' }, { id: 'c1', x: 1, y: 0, salaId: 0, salaNombre: 'B' }]],
  } });
  const type = await prisma.tipoEquipo.create({ data: { tenantId: tenant.id, nombre: `Layout type ${suffix}` } });
  const deniedCredential = await prisma.credencialDocente.create({
    data: { tenantId: tenant.id, username: `layout-denied-${suffix}`, passwordHash: 'integration-not-used' },
  });
  const [labFrom, labTo] = await Promise.all([
    prisma.laboratorio.create({ data: { tenantId: tenant.id, nombre: 'From', pisoId: floor.id } }),
    prisma.laboratorio.create({ data: { tenantId: tenant.id, nombre: 'To', pisoId: floor.id } }),
  ]);
  const equipment = await prisma.equipo.create({ data: {
    tenantId: tenant.id, tipoId: type.id, laboratorioId: labFrom.id, estadoOperativo: 'ACTIVO', estadoTecnico: 'OK',
  } });
  // A populated occupancy grid: the moved equipment really sits in a slot.
  await prisma.laboratorio.update({ where: { id: labFrom.id }, data: {
    layoutJson: [[
      { id: 's0', x: 0, y: 0, type: 'ESTUDIANTE', equipoId: equipment.id, equipo: { id: equipment.id } },
      { id: 's1', x: 1, y: 0, type: 'ESTUDIANTE' },
    ]],
  } });
  const [adminSession, supportSession, deniedSession] = await Promise.all([
    issueAccessSession({ kind: 'USER', id: admin.id, tenantId: tenant.id, tenantAccessEpoch: 0, role: admin.rol, authEpoch: admin.authEpoch, email: admin.email }),
    issueAccessSession({ kind: 'USER', id: support.id, tenantId: tenant.id, tenantAccessEpoch: 0, role: support.rol, authEpoch: support.authEpoch, email: support.email }),
    issueAccessSession({
      kind: 'DESKTOP_CREDENTIAL', id: deniedCredential.id, tenantId: tenant.id, tenantAccessEpoch: 0,
      role: 'DESKTOP_CREDENTIAL', authEpoch: deniedCredential.authEpoch, username: deniedCredential.username,
    }),
  ]);
  const request = (token: string, path: string, method: string, body: unknown = {}) => new NextRequest(`http://localhost${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'idempotency-key': randomUUID() },
    body: JSON.stringify(body),
  });
  const slotsOf = async (labId: number) => ((await prisma.laboratorio.findUniqueOrThrow({ where: { id: labId } })).layoutJson as { equipoId?: number }[][])
    .flat().filter((slot) => slot.equipoId !== undefined);

  try {
    // ---- Moving the equipment clears its slot from the space it leaves ----
    assert.equal(await slotsOf(labFrom.id).then((slots) => slots.length), 1);
    assert.equal((await updateEquipment(request(adminSession.accessToken, `/api/equipos_api/${equipment.id}`, 'PUT', { laboratorioId: labTo.id, aulaId: null }), { params: { id: String(equipment.id) } })).status, 200);
    assert.deepEqual(await slotsOf(labFrom.id), [], 'the old space must not keep pointing at an equipment that moved away');

    // ---- Deleting the equipment clears the slot of the space it occupied ----
    await prisma.laboratorio.update({ where: { id: labTo.id }, data: {
      layoutJson: [[{ id: 't0', x: 0, y: 0, type: 'ESTUDIANTE', equipoId: equipment.id, equipo: { id: equipment.id } }]],
    } });
    const versionBeforeDelete = (await prisma.laboratorio.findUniqueOrThrow({ where: { id: labTo.id } })).version;
    assert.equal((await deleteEquipment(request(adminSession.accessToken, `/api/equipos_api/${equipment.id}`, 'DELETE'), { params: { id: String(equipment.id) } })).status, 204);
    assert.deepEqual(await slotsOf(labTo.id), [], 'the deleted equipment must not survive in the space grid');
    assert.equal((await prisma.laboratorio.findUniqueOrThrow({ where: { id: labTo.id } })).version, versionBeforeDelete + 1);

    // ---- Deleting a lab clears its cells from the floor map and emits Floor ----
    await prisma.piso.update({ where: { id: floor.id }, data: {
      layoutJson: [[{ id: 'c0', x: 0, y: 0, labId: labFrom.id, labNombre: 'From' }, { id: 'c1', x: 1, y: 0 }]],
    } });
    const floorVersionBefore = (await prisma.piso.findUniqueOrThrow({ where: { id: floor.id } })).version;
    const beforeLabDelete = new Set((await prisma.domainEvent.findMany({ where: { tenantId: tenant.id }, select: { eventId: true } })).map((e) => e.eventId));
    assert.equal((await deleteLaboratory(request(adminSession.accessToken, `/api/laboratorios/${labFrom.id}`, 'DELETE'), { params: { id: String(labFrom.id) } })).status, 204);
    const labDeleteEvents = (await prisma.domainEvent.findMany({ where: { tenantId: tenant.id } })).filter((e) => !beforeLabDelete.has(e.eventId));
    assert.deepEqual(labDeleteEvents.map((e) => e.aggregateType).sort(), ['FLOOR', 'LABORATORY']);
    assert.equal((await prisma.piso.findUniqueOrThrow({ where: { id: floor.id } })).version, floorVersionBefore + 1);
    const floorCells = ((await prisma.piso.findUniqueOrThrow({ where: { id: floor.id } })).layoutJson as { labId?: number | null }[][]).flat();
    assert.ok(floorCells.every((cell) => !cell.labId), 'the floor grid must not keep pointing at a deleted lab');

    // ---- A floor whose grid never mentioned the space is not an aggregate that changed ----
    const beforeLabTwoDelete = new Set((await prisma.domainEvent.findMany({ where: { tenantId: tenant.id }, select: { eventId: true } })).map((e) => e.eventId));
    const floorVersionUnchanged = (await prisma.piso.findUniqueOrThrow({ where: { id: floor.id } })).version;
    assert.equal((await deleteLaboratory(request(adminSession.accessToken, `/api/laboratorios/${labTo.id}`, 'DELETE'), { params: { id: String(labTo.id) } })).status, 204);
    const labTwoEvents = (await prisma.domainEvent.findMany({ where: { tenantId: tenant.id } })).filter((e) => !beforeLabTwoDelete.has(e.eventId));
    assert.deepEqual(labTwoEvents.map((e) => e.aggregateType), ['LABORATORY'], 'no Floor event without an observable floor change');
    assert.equal((await prisma.piso.findUniqueOrThrow({ where: { id: floor.id } })).version, floorVersionUnchanged);

    // ---- The alternate persisted classroom grammar (`aulaId`) is cleaned too ----
    const mappedClassroom = await prisma.aula.create({
      data: { tenantId: tenant.id, nombre: 'Mapped classroom', pisoId: floor.id },
    });
    await prisma.piso.update({ where: { id: floor.id }, data: {
      layoutJson: [[{ id: 'a0', x: 0, y: 0, aulaId: mappedClassroom.id, aulaNombre: 'Mapped classroom', aula: { id: mappedClassroom.id } }]],
    } });
    const classroomFloorVersion = (await prisma.piso.findUniqueOrThrow({ where: { id: floor.id } })).version;
    const beforeClassroomDelete = new Set((await prisma.domainEvent.findMany({ where: { tenantId: tenant.id }, select: { eventId: true } })).map((e) => e.eventId));
    assert.equal((await deleteClassroom(request(adminSession.accessToken, `/api/aulas/${mappedClassroom.id}`, 'DELETE'), { params: { id: String(mappedClassroom.id) } })).status, 204);
    const classroomDeleteEvents = (await prisma.domainEvent.findMany({ where: { tenantId: tenant.id } })).filter((e) => !beforeClassroomDelete.has(e.eventId));
    assert.deepEqual(classroomDeleteEvents.map((e) => e.aggregateType).sort(), ['CLASSROOM', 'FLOOR']);
    const floorAfterClassroomDelete = await prisma.piso.findUniqueOrThrow({ where: { id: floor.id } });
    assert.equal(floorAfterClassroomDelete.version, classroomFloorVersion + 1);
    const classroomCells = (floorAfterClassroomDelete.layoutJson as { aulaId?: number | null; aulaNombre?: string | null; aula?: unknown }[][]).flat();
    assert.ok(classroomCells.every((cell) => !cell.aulaId && !cell.aulaNombre && !cell.aula),
      'the floor grid must drop aulaId and every associated classroom payload');

    // ---- Authz precedes the ledger: 403 with commandOutcomeDelta = 0 ----
    const spaceEquipment = await prisma.equipo.create({ data: { tenantId: tenant.id, tipoId: type.id } });
    const classroom = await prisma.aula.create({ data: { tenantId: tenant.id, nombre: 'Authz room' } });
    const authzLab = await prisma.laboratorio.create({ data: { tenantId: tenant.id, nombre: 'Authz lab' } });
    const forbidden: [string, () => Promise<Response>][] = [
      ['equipment.update', () => updateEquipment(request(deniedSession.accessToken, `/api/equipos_api/${spaceEquipment.id}`, 'PUT', { descripcion: 'nope' }), { params: { id: String(spaceEquipment.id) } })],
      ['equipment.status', () => updateEquipmentStatus(request(deniedSession.accessToken, `/api/equipos_api/${spaceEquipment.id}/status`, 'PATCH', { estadoTecnico: 'REPARADO' }), { params: { id: String(spaceEquipment.id) } })],
      ['equipment.delete', () => deleteEquipment(request(deniedSession.accessToken, `/api/equipos_api/${spaceEquipment.id}`, 'DELETE'), { params: { id: String(spaceEquipment.id) } })],
      ['lab.update', () => updateLaboratory(request(deniedSession.accessToken, `/api/laboratorios/${authzLab.id}`, 'PUT', { nombre: 'nope' }), { params: { id: String(authzLab.id) } })],
      ['lab.delete', () => deleteLaboratory(request(deniedSession.accessToken, `/api/laboratorios/${authzLab.id}`, 'DELETE'), { params: { id: String(authzLab.id) } })],
      ['classroom.update', () => updateClassroom(request(deniedSession.accessToken, `/api/aulas/${classroom.id}`, 'PUT', { nombre: 'nope' }), { params: { id: String(classroom.id) } })],
      ['classroom.delete', () => deleteClassroom(request(deniedSession.accessToken, `/api/aulas/${classroom.id}`, 'DELETE'), { params: { id: String(classroom.id) } })],
      ['floor.update', () => updateFloor(request(deniedSession.accessToken, `/api/pisos/${floor.id}`, 'PUT', { nombre: 'nope' }), { params: { id: String(floor.id) } })],
      ['floor.delete', () => deleteFloor(request(deniedSession.accessToken, `/api/pisos/${floor.id}`, 'DELETE'), { params: { id: String(floor.id) } })],
    ];
    const outcomesBefore = await prisma.idempotencyRecord.count({ where: { principalId: deniedCredential.id } });
    for (const [label, invoke] of forbidden) {
      const response = await invoke();
      assert.equal(response.status, 403, `${label}: an insufficient role must be rejected`);
      assert.equal((await response.json()).error.code, 'FORBIDDEN', `${label}: error code`);
    }
    assert.equal(await prisma.idempotencyRecord.count({ where: { principalId: deniedCredential.id } }), outcomesBefore,
      'commandOutcomeDelta must be 0: authz resolves before the Idempotency-Key is ever claimed');
    // equipment.status accepts SUPPORT, so the same principal still succeeds there.
    const supportOutcomesBefore = await prisma.idempotencyRecord.count({ where: { principalId: support.id } });
    assert.equal((await updateEquipmentStatus(request(supportSession.accessToken, `/api/equipos_api/${spaceEquipment.id}/status`, 'PATCH', { estadoTecnico: 'REPARADO' }), { params: { id: String(spaceEquipment.id) } })).status, 200);
    assert.equal(await prisma.idempotencyRecord.count({ where: { principalId: support.id } }), supportOutcomesBefore + 1);
  } finally {
    await prisma.eventDelivery.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.domainEvent.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.auditLog.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.idempotencyRecord.deleteMany({ where: { principalId: { in: [admin.id, support.id, deniedCredential.id] } } });
    await prisma.historialEquipo.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.equipo.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.tipoEquipo.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.laboratorio.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.aula.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.piso.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.credencialDocente.delete({ where: { id: deniedCredential.id } });
    await prisma.usuario.deleteMany({ where: { id: { in: [admin.id, support.id] } } });
    await prisma.tenant.delete({ where: { id: tenant.id } });
  }
});

test('lab.update with layoutJson is the authoritative atomic layout command: FK/status reconciliation, cross-space cleanup and all-or-nothing failure', async () => {
  const suffix = `atomic-layout-${Date.now()}-${process.pid}`;
  const tenant = await prisma.tenant.create({ data: { status: TenantStatus.ACTIVE, slug: suffix, nombre: suffix } });
  const foreignTenant = await prisma.tenant.create({ data: { status: TenantStatus.ACTIVE, slug: `${suffix}-foreign`, nombre: `${suffix}-foreign` } });
  const admin = await prisma.usuario.create({ data: {
    tenantId: tenant.id, email: `${suffix}@example.test`, nombre: 'Atomic admin', rut: `ATL-${suffix}`,
    telefono: '35', rol: RolUsuario.ADMIN, activo: true, accountState: UserAccountState.ACTIVE, emailVerificado: true,
    authCredential: { create: { passwordHash: 'integration-not-used' } },
  } });
  const type = await prisma.tipoEquipo.create({ data: { tenantId: tenant.id, nombre: `Atomic type ${suffix}` } });
  const foreignType = await prisma.tipoEquipo.create({ data: { tenantId: foreignTenant.id, nombre: `Atomic foreign type ${suffix}` } });
  const [labA, labB] = await Promise.all([
    prisma.laboratorio.create({ data: { tenantId: tenant.id, nombre: 'Lab A' } }),
    prisma.laboratorio.create({ data: { tenantId: tenant.id, nombre: 'Lab B' } }),
  ]);
  const [eqActive, eqInactive, eqBroken] = await Promise.all([
    prisma.equipo.create({ data: { tenantId: tenant.id, tipoId: type.id, laboratorioId: labA.id, estadoOperativo: 'ACTIVO', estadoTecnico: 'OK' } }),
    prisma.equipo.create({ data: { tenantId: tenant.id, tipoId: type.id, estadoOperativo: 'INACTIVO', estadoTecnico: 'OK' } }),
    prisma.equipo.create({ data: { tenantId: tenant.id, tipoId: type.id, estadoOperativo: 'INACTIVO', estadoTecnico: 'FALLA_REPORTADA' } }),
  ]);
  const foreignEquipment = await prisma.equipo.create({ data: { tenantId: foreignTenant.id, tipoId: foreignType.id, estadoOperativo: 'INACTIVO', estadoTecnico: 'OK' } });
  await prisma.laboratorio.update({ where: { id: labA.id }, data: {
    layoutJson: [[
      { id: 's0', x: 0, y: 0, type: 'ESTUDIANTE', equipoId: eqActive.id, equipo: { id: eqActive.id } },
      { id: 's1', x: 1, y: 0, type: 'ESTUDIANTE' },
    ]],
  } });
  await prisma.laboratorio.update({ where: { id: labB.id }, data: {
    layoutJson: [[{ id: 'b0', x: 0, y: 0, type: 'ESTUDIANTE' }]],
  } });
  const session = await issueAccessSession({ kind: 'USER', id: admin.id, tenantId: tenant.id, tenantAccessEpoch: 0, role: admin.rol, authEpoch: admin.authEpoch, email: admin.email });
  const request = (path: string, body: unknown) => new NextRequest(`http://localhost${path}`, {
    method: 'PUT',
    headers: { authorization: `Bearer ${session.accessToken}`, 'content-type': 'application/json', 'idempotency-key': randomUUID() },
    body: JSON.stringify(body),
  });
  const newEventsSince = async (seen: Set<string>) => {
    const rows = await prisma.domainEvent.findMany({ where: { tenantId: tenant.id } });
    return rows.filter((row) => !seen.has(row.eventId));
  };
  const eventIds = async () => new Set((await prisma.domainEvent.findMany({ where: { tenantId: tenant.id }, select: { eventId: true } })).map((r) => r.eventId));

  try {
    // ---- Individual assign: entering the grid activates an INACTIVO equipment, the other member is untouched ----
    let seen = await eventIds();
    let res = await updateLaboratory(request(`/api/laboratorios/${labA.id}`, { layoutJson: [[
      { id: 's0', x: 0, y: 0, type: 'ESTUDIANTE', equipoId: eqActive.id, equipo: { id: eqActive.id } },
      { id: 's1', x: 1, y: 0, type: 'ESTUDIANTE', equipoId: eqInactive.id, equipo: { id: eqInactive.id } },
    ]] }), { params: { id: String(labA.id) } });
    assert.equal(res.status, 200);
    const afterAssign = await prisma.equipo.findUniqueOrThrow({ where: { id: eqInactive.id } });
    assert.equal(afterAssign.estadoOperativo, 'ACTIVO');
    assert.equal(afterAssign.laboratorioId, labA.id);
    assert.equal(afterAssign.version, 2, 'entering the grid bumps the equipment exactly once');
    assert.equal((await prisma.equipo.findUniqueOrThrow({ where: { id: eqActive.id } })).version, 1, 'an unaffected member of the same grid is not touched');
    let newEvents = await newEventsSince(seen);
    assert.deepEqual(newEvents.map((e) => e.aggregateType).sort(), ['EQUIPMENT', 'LABORATORY']);
    const assignEquipmentEvent = newEvents.find((e) => e.aggregateType === 'EQUIPMENT')!;
    assert.deepEqual([...assignEquipmentEvent.changeKinds].sort(), ['moved', 'status', 'updated']);
    const historyAfterAssign = await prisma.historialEquipo.findMany({ where: { tenantId: tenant.id, equipoId: eqInactive.id } });
    assert.deepEqual(historyAfterAssign.map((h) => h.accion).sort(), ['ASIGNADO', 'CAMBIO_ESTADO_OPERATIVO']);

    // ---- Pure repositioning within the same space is not a membership change: zero Equipment events ----
    seen = await eventIds();
    res = await updateLaboratory(request(`/api/laboratorios/${labA.id}`, { layoutJson: [[
      { id: 's0', x: 0, y: 0, type: 'ESTUDIANTE', equipoId: eqInactive.id, equipo: { id: eqInactive.id } },
      { id: 's1', x: 1, y: 0, type: 'ESTUDIANTE', equipoId: eqActive.id, equipo: { id: eqActive.id } },
    ]] }), { params: { id: String(labA.id) } });
    assert.equal(res.status, 200);
    newEvents = await newEventsSince(seen);
    assert.deepEqual(newEvents.map((e) => e.aggregateType), ['LABORATORY'], 'a slot swap with no membership change emits no Equipment event');
    assert.equal((await prisma.equipo.findUniqueOrThrow({ where: { id: eqActive.id } })).version, 1);
    assert.equal((await prisma.equipo.findUniqueOrThrow({ where: { id: eqInactive.id } })).version, 2);

    // ---- Cross-lab move in one PUT: the target and the space it leaves both get cleaned/emitted atomically ----
    seen = await eventIds();
    res = await updateLaboratory(request(`/api/laboratorios/${labB.id}`, { layoutJson: [[
      { id: 'b0', x: 0, y: 0, type: 'ESTUDIANTE', equipoId: eqActive.id, equipo: { id: eqActive.id } },
    ]] }), { params: { id: String(labB.id) } });
    assert.equal(res.status, 200);
    const afterCrossMove = await prisma.equipo.findUniqueOrThrow({ where: { id: eqActive.id } });
    assert.equal(afterCrossMove.laboratorioId, labB.id);
    assert.equal(afterCrossMove.version, 2, 'moved but status unchanged: exactly one bump');
    newEvents = await newEventsSince(seen);
    assert.deepEqual(newEvents.map((e) => e.aggregateType).sort(), ['EQUIPMENT', 'LABORATORY', 'LABORATORY'],
      'the target lab, the equipment, and the lab it left all emit from the single PUT on the target');
    const labEventIds = new Set(newEvents.filter((e) => e.aggregateType === 'LABORATORY').map((e) => e.aggregateId));
    assert.deepEqual(labEventIds, new Set([String(labA.id), String(labB.id)]));
    const labASlots = ((await prisma.laboratorio.findUniqueOrThrow({ where: { id: labA.id } })).layoutJson as { equipoId?: number }[][])
      .flat().filter((slot) => slot.equipoId !== undefined);
    assert.deepEqual(labASlots.map((s) => s.equipoId), [eqInactive.id], 'labA no longer references the equipment that moved to labB');

    // ---- Retiring from the target grid deactivates the equipment and updates only the target space ----
    seen = await eventIds();
    res = await updateLaboratory(request(`/api/laboratorios/${labB.id}`, { layoutJson: [[
      { id: 'b0', x: 0, y: 0, type: 'ESTUDIANTE' },
    ]] }), { params: { id: String(labB.id) } });
    assert.equal(res.status, 200);
    const afterRetire = await prisma.equipo.findUniqueOrThrow({ where: { id: eqActive.id } });
    assert.equal(afterRetire.estadoOperativo, 'INACTIVO');
    assert.equal(afterRetire.laboratorioId, null);
    newEvents = await newEventsSince(seen);
    assert.deepEqual(newEvents.map((e) => e.aggregateType).sort(), ['EQUIPMENT', 'LABORATORY']);

    // ---- All-or-nothing: a business-rule violation on one member leaves the whole command's state untouched ----
    const labABefore = await prisma.laboratorio.findUniqueOrThrow({ where: { id: labA.id } });
    const eqInactiveBefore = await prisma.equipo.findUniqueOrThrow({ where: { id: eqInactive.id } });
    seen = await eventIds();
    res = await updateLaboratory(request(`/api/laboratorios/${labA.id}`, { layoutJson: [[
      { id: 's0', x: 0, y: 0, type: 'ESTUDIANTE' },
      { id: 's1', x: 1, y: 0, type: 'ESTUDIANTE', equipoId: eqInactive.id, equipo: { id: eqInactive.id } },
      { id: 's2', x: 2, y: 0, type: 'ESTUDIANTE', equipoId: eqBroken.id, equipo: { id: eqBroken.id } },
    ]] }), { params: { id: String(labA.id) } });
    assert.equal(res.status, 409, 'a member with an active fault cannot be assigned');
    assert.deepEqual(await prisma.laboratorio.findUniqueOrThrow({ where: { id: labA.id } }), labABefore, 'the whole command rolled back, including the valid repositioning');
    assert.deepEqual(await prisma.equipo.findUniqueOrThrow({ where: { id: eqInactive.id } }), eqInactiveBefore);
    assert.equal((await newEventsSince(seen)).length, 0);

    // ---- A foreign-tenant equipoId in the layout is rejected before any write ----
    seen = await eventIds();
    res = await updateLaboratory(request(`/api/laboratorios/${labA.id}`, { layoutJson: [[
      { id: 's0', x: 0, y: 0, type: 'ESTUDIANTE', equipoId: foreignEquipment.id, equipo: { id: foreignEquipment.id } },
      { id: 's1', x: 1, y: 0, type: 'ESTUDIANTE', equipoId: eqInactive.id, equipo: { id: eqInactive.id } },
    ]] }), { params: { id: String(labA.id) } });
    assert.equal(res.status, 404);
    assert.deepEqual(await prisma.laboratorio.findUniqueOrThrow({ where: { id: labA.id } }), labABefore);
    assert.equal((await newEventsSince(seen)).length, 0);
    assert.equal(await prisma.domainEvent.count({ where: { tenantId: foreignTenant.id } }), 0);
  } finally {
    await prisma.eventDelivery.deleteMany({ where: { tenantId: { in: [tenant.id, foreignTenant.id] } } });
    await prisma.domainEvent.deleteMany({ where: { tenantId: { in: [tenant.id, foreignTenant.id] } } });
    await prisma.auditLog.deleteMany({ where: { tenantId: { in: [tenant.id, foreignTenant.id] } } });
    await prisma.idempotencyRecord.deleteMany({ where: { principalId: admin.id } });
    await prisma.historialEquipo.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.equipo.deleteMany({ where: { tenantId: { in: [tenant.id, foreignTenant.id] } } });
    await prisma.tipoEquipo.deleteMany({ where: { tenantId: { in: [tenant.id, foreignTenant.id] } } });
    await prisma.laboratorio.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.usuario.delete({ where: { id: admin.id } });
    await prisma.tenant.deleteMany({ where: { id: { in: [tenant.id, foreignTenant.id] } } });
  }
});

test('equipment.qrPdf rejects a stale render when a catalogue field changes or one member of a pair moves', async () => {
  const suffix = `qr-stale-${Date.now()}-${process.pid}`;
  const tenant = await prisma.tenant.create({ data: { status: TenantStatus.ACTIVE, slug: suffix, nombre: suffix } });
  const admin = await prisma.usuario.create({ data: {
    tenantId: tenant.id, email: `${suffix}@example.test`, nombre: 'QR admin', rut: `QRS-${suffix}`,
    telefono: '34', rol: RolUsuario.ADMIN, activo: true, accountState: UserAccountState.ACTIVE, emailVerificado: true,
    authCredential: { create: { passwordHash: 'integration-not-used' } },
  } });
  const type = await prisma.tipoEquipo.create({ data: { tenantId: tenant.id, nombre: `QR type ${suffix}` } });
  const [first, second] = await Promise.all([
    prisma.equipo.create({ data: { tenantId: tenant.id, tipoId: type.id, codigoQR: `QR1-${suffix}` } }),
    prisma.equipo.create({ data: { tenantId: tenant.id, tipoId: type.id, codigoQR: `QR2-${suffix}` } }),
  ]);
  const session = await issueAccessSession({ kind: 'USER', id: admin.id, tenantId: tenant.id, tenantAccessEpoch: 0, role: admin.rol, authEpoch: admin.authEpoch, email: admin.email });
  const qrRequest = (ids: number[]) => new NextRequest('http://localhost/api/equipos_api/generar-qr-pdf', {
    method: 'POST',
    headers: { authorization: `Bearer ${session.accessToken}`, 'content-type': 'application/json', 'idempotency-key': randomUUID() },
    body: JSON.stringify({ equipoIds: ids }),
  });

  try {
    // ---- A rendered catalogue field changes without any Equipo version bump ----
    const versionsBefore = [first.version, second.version];
    let releaseCatalogue!: () => void;
    const catalogueRendered = new Promise<void>((resolveRendered) => {
      setQrRenderTestHook(async () => {
        resolveRendered();
        await new Promise<void>((resolveRelease) => { releaseCatalogue = resolveRelease; });
      });
    });
    const pending = generateQrPdf(qrRequest([first.id]));
    await catalogueRendered;
    await prisma.tipoEquipo.update({ where: { id: type.id }, data: { nombre: `QR type renamed ${suffix}` } });
    releaseCatalogue();
    const catalogueRace = await pending;
    setQrRenderTestHook(null);
    assert.equal(catalogueRace.status, 409);
    assert.equal((await catalogueRace.json()).error.code, 'QR_RENDER_STALE');
    assert.equal((await prisma.equipo.findUniqueOrThrow({ where: { id: first.id } })).version, versionsBefore[0],
      'a stale catalogue render must not bump the aggregate');
    assert.equal(await prisma.domainEvent.count({ where: { tenantId: tenant.id } }), 0);

    // ---- A pair where one member goes stale must fail atomically for both ----
    await prisma.domainEvent.deleteMany({ where: { tenantId: tenant.id } });
    const pairVersions = [
      (await prisma.equipo.findUniqueOrThrow({ where: { id: first.id } })).version,
      (await prisma.equipo.findUniqueOrThrow({ where: { id: second.id } })).version,
    ];
    let releasePair!: () => void;
    const pairRendered = new Promise<void>((resolveRendered) => {
      setQrRenderTestHook(async () => {
        resolveRendered();
        await new Promise<void>((resolveRelease) => { releasePair = resolveRelease; });
      });
    });
    const pairPending = generateQrPdf(qrRequest([first.id, second.id]));
    await pairRendered;
    await prisma.equipo.update({ where: { id: second.id }, data: { version: { increment: 1 } } });
    releasePair();
    const pairResponse = await pairPending;
    setQrRenderTestHook(null);
    assert.equal(pairResponse.status, 409, 'a pair with one stale member cannot print');
    assert.equal((await pairResponse.json()).error.code, 'QR_RENDER_STALE');
    assert.equal((await prisma.equipo.findUniqueOrThrow({ where: { id: first.id } })).version, pairVersions[0],
      'the still-fresh member must not be bumped when its partner is stale');
    assert.equal((await prisma.equipo.findUniqueOrThrow({ where: { id: second.id } })).version, pairVersions[1] + 1,
      'only the out-of-band bump applied');
    assert.equal(await prisma.domainEvent.count({ where: { tenantId: tenant.id } }), 0, 'a stale pair emits nothing at all');
    assert.equal(await prisma.equipo.count({ where: { tenantId: tenant.id, qrImpreso: true } }), 0);
  } finally {
    setQrRenderTestHook(null);
    await prisma.eventDelivery.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.domainEvent.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.auditLog.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.idempotencyRecord.deleteMany({ where: { principalId: admin.id } });
    await prisma.equipo.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.tipoEquipo.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.usuario.delete({ where: { id: admin.id } });
    await prisma.tenant.delete({ where: { id: tenant.id } });
  }
});

test('user and credential producers emit UserChanged/CredentialChanged with authorization scope transitions, revoke PushDevices and reject cross-tenant references', async () => {
  const suffix = `user-cred-${Date.now()}-${process.pid}`;
  const [tenant, foreignTenant] = await Promise.all([
    prisma.tenant.create({ data: { status: TenantStatus.ACTIVE, slug: suffix, nombre: suffix } }),
    prisma.tenant.create({ data: { status: TenantStatus.ACTIVE, slug: `${suffix}-foreign`, nombre: `${suffix}-foreign` } }),
  ]);
  const admin = await prisma.usuario.create({ data: {
    tenantId: tenant.id, email: `admin-${suffix}@example.test`, nombre: 'UC admin', rut: `UCA-${suffix}`,
    telefono: '40', rol: RolUsuario.ADMIN, activo: true, accountState: UserAccountState.ACTIVE, emailVerificado: true,
    authCredential: { create: { passwordHash: 'integration-not-used' } },
  } });
  const foreignTarget = await prisma.usuario.create({ data: {
    tenantId: foreignTenant.id, email: `target-${suffix}-foreign@example.test`, nombre: 'Foreign target', rut: `UCTF-${suffix}`,
    telefono: '42', rol: RolUsuario.SOPORTE_TECNICO, activo: true, accountState: UserAccountState.ACTIVE, emailVerificado: true,
    authCredential: { create: { passwordHash: 'integration-not-used' } },
  } });
  const foreignCredential = await prisma.credencialDocente.create({
    data: { tenantId: foreignTenant.id, username: `foreign-cred-${suffix}`, passwordHash: 'integration-not-used' },
  });
  const activationToken = randomBytes(32).toString('hex');
  const activationUser = await prisma.usuario.create({ data: {
    tenantId: tenant.id, email: `activate-${suffix}@example.test`, nombre: 'Activate', rut: `UCACT-${suffix}`,
    telefono: '44', rol: RolUsuario.SOPORTE_TECNICO, activo: false, accountState: UserAccountState.DISABLED, emailVerificado: false,
    authCredential: { create: { passwordHash: null, activationTokenHash: hashAuthToken(activationToken), activationExpiresAt: new Date(Date.now() + 60_000) } },
  } });
  const session = await issueAccessSession({ kind: 'USER', id: admin.id, tenantId: tenant.id, tenantAccessEpoch: 0, role: admin.rol, authEpoch: admin.authEpoch, email: admin.email });
  const request = (path: string, method: string, body?: unknown, token = session.accessToken) => new NextRequest(`http://localhost${path}`, {
    method,
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), 'content-type': 'application/json', 'idempotency-key': randomUUID() },
    body: JSON.stringify(body ?? {}),
  });
  const seen = new Set<string>();
  const newEvents = async () => {
    const all = await prisma.domainEvent.findMany({ where: { tenantId: tenant.id }, orderBy: { createdAt: 'asc' } });
    const fresh = all.filter((event) => !seen.has(event.eventId));
    for (const event of fresh) seen.add(event.eventId);
    return fresh;
  };
  const createdUserIds: string[] = [];
  let pushDevice: { id: string } | null = null;

  try {
    // ---- user.create: an inactive SOPORTE_TECNICO gets no support room yet ----
    const createRes = await createUser(request('/api/usuarios', 'POST', {
      email: `new-${suffix}@example.test`, nombre: 'New', apellido: 'User', rut: `NEW-${suffix}`, telefono: '45', rol: 'SOPORTE_TECNICO',
    }));
    assert.equal(createRes.status, 201);
    const newUserId = (await createRes.json()).data.userId as string;
    createdUserIds.push(newUserId);
    let events = await newEvents();
    assert.equal(events.length, 1, 'user.create emits exactly one UserChanged');
    let ev = events[0];
    assert.equal(ev.aggregateType, 'USER'); assert.equal(ev.aggregateId, newUserId); assert.equal(ev.aggregateVersion, 1);
    assert.deepEqual(ev.changeKinds, ['created']);
    assert.deepEqual(ev.beforeScopes, []);
    assert.deepEqual(ev.afterScopes, userScopes({ id: newUserId, rol: 'SOPORTE_TECNICO', activo: false }));
    assert.deepEqual(ev.queryKeys, [`tenant:${tenant.id}:admin:users`]);
    assert.equal(ev.actorKind, 'USER'); assert.equal(ev.actorId, admin.id);
    assert.equal((await prisma.eventDelivery.count({ where: { eventId: ev.eventId, destinationKey: `tenant:${tenant.id}:role:support` } })), 0,
      'an inactive support user must not deliver to the support room yet');

    // ---- auth.activate: activation flips activo/emailVerificado and joins the support room ----
    const activation = await activateAccount(new NextRequest('http://localhost/api/auth/activate', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': randomUUID(), 'x-forwarded-for': '198.51.100.20' },
      body: JSON.stringify({ token: activationToken, password: 'Activated1!Password' }),
    }));
    assert.equal(activation.status, 200);
    events = await newEvents();
    assert.equal(events.length, 1, 'auth.activate emits exactly one UserChanged');
    ev = events[0];
    assert.equal(ev.aggregateId, activationUser.id); assert.equal(ev.aggregateVersion, 2);
    assert.deepEqual(ev.changeKinds, ['activated', 'authorization_changed']);
    assert.deepEqual(ev.beforeScopes, userScopes({ id: activationUser.id, rol: 'SOPORTE_TECNICO', activo: false }));
    assert.deepEqual(ev.afterScopes, userScopes({ id: activationUser.id, rol: 'SOPORTE_TECNICO', activo: true }));
    assert.equal(ev.actorKind, 'SYSTEM', 'a self-service one-shot token has no authenticated principal actor');
    assert.equal((await prisma.usuario.findUniqueOrThrow({ where: { id: activationUser.id } })).version, 2);

    // ---- Register a PushDevice for the now-active support user, to prove it gets revoked below ----
    pushDevice = await prisma.pushDevice.create({ data: {
      tenantId: tenant.id, installationId: `install-${suffix}`, expectedUserId: activationUser.id,
      platform: 'android', appVersion: 'test', tokenCiphertext: 'cipher', tokenFingerprint: `fp-${suffix}`,
      leaseExpiresAt: new Date(Date.now() + 3600_000),
    } });

    // ---- user.update/name: no authorization change, both role rooms stay (already active support) ----
    const nameRes = await updateUser(request(`/api/usuarios/${activationUser.id}`, 'PATCH', { nombre: 'Activate Updated' }), { params: { id: activationUser.id } });
    assert.equal(nameRes.status, 200);
    events = await newEvents();
    assert.equal(events.length, 1);
    ev = events[0];
    assert.equal(ev.aggregateVersion, 3);
    assert.deepEqual(ev.changeKinds, ['updated']);
    assert.deepEqual(ev.beforeScopes, ev.afterScopes, 'a name-only edit does not move the user between authorization rooms');
    assert.equal(await prisma.pushDevice.count({ where: { id: pushDevice.id, state: 'ACTIVE' } }), 1);

    // ---- user.update/role: ADMIN drops the support room and revokes the PushDevice ----
    const revocationsBefore = await prisma.principalRevocation.count({ where: { principalId: activationUser.id } });
    const roleRes = await updateUser(request(`/api/usuarios/${activationUser.id}`, 'PATCH', { rol: 'ADMIN' }), { params: { id: activationUser.id } });
    assert.equal(roleRes.status, 200);
    events = await newEvents();
    assert.equal(events.length, 1);
    ev = events[0];
    assert.equal(ev.aggregateVersion, 4);
    assert.deepEqual(ev.changeKinds, ['updated', 'authorization_changed']);
    assert.deepEqual(ev.beforeScopes, userScopes({ id: activationUser.id, rol: 'SOPORTE_TECNICO', activo: true }));
    assert.deepEqual(ev.afterScopes, userScopes({ id: activationUser.id, rol: 'ADMIN', activo: true }));
    assert.equal(await prisma.principalRevocation.count({ where: { principalId: activationUser.id } }), revocationsBefore + 1);
    assert.equal(await prisma.pushDevice.count({ where: { id: pushDevice.id, state: 'REVOKED' } }), 1,
      'leaving active SOPORTE_TECNICO must revoke the PushDevice in the same transaction');

    // ---- user.update/deactivate: now ADMIN, so scopes stay RA-only on both sides ----
    const deactivateRes = await updateUser(request(`/api/usuarios/${activationUser.id}`, 'PATCH', { activo: false }), { params: { id: activationUser.id } });
    assert.equal(deactivateRes.status, 200);
    events = await newEvents();
    assert.equal(events.length, 1);
    ev = events[0];
    assert.equal(ev.aggregateVersion, 5);
    assert.deepEqual(ev.changeKinds, ['updated', 'authorization_changed']);
    assert.deepEqual(ev.beforeScopes, userScopes({ id: activationUser.id, rol: 'ADMIN', activo: true }));
    assert.deepEqual(ev.afterScopes, userScopes({ id: activationUser.id, rol: 'ADMIN', activo: false }));

    // ---- user.delete: tombstone with revoke-all ----
    const preDeleteVersion = (await prisma.usuario.findUniqueOrThrow({ where: { id: newUserId } })).version;
    const deleteRes = await deleteUser(request(`/api/usuarios/${newUserId}`, 'DELETE'), { params: { id: newUserId } });
    assert.equal(deleteRes.status, 204);
    events = await newEvents();
    assert.equal(events.length, 1);
    ev = events[0];
    assert.equal(ev.aggregateId, newUserId); assert.equal(ev.aggregateVersion, preDeleteVersion + 1);
    assert.deepEqual(ev.changeKinds, ['deleted', 'authorization_changed']);
    assert.deepEqual(ev.afterScopes, []);
    assert.equal(await prisma.usuario.count({ where: { id: newUserId } }), 0);

    // ---- credential.create ----
    const credRes = await createCredential(request('/api/credenciales-docente', 'POST', { username: `new-cred-${suffix}`, password: 'CredPass1!' }));
    assert.equal(credRes.status, 201);
    const newCredentialId = (await credRes.json()).data.id as string;
    events = await newEvents();
    assert.equal(events.length, 1);
    ev = events[0];
    assert.equal(ev.aggregateType, 'CREDENTIAL'); assert.equal(ev.aggregateId, newCredentialId); assert.equal(ev.aggregateVersion, 1);
    assert.deepEqual(ev.changeKinds, ['created']);
    assert.deepEqual(ev.beforeScopes, []);
    assert.deepEqual(ev.afterScopes, credentialScopes({ id: newCredentialId, activo: true }));
    assert.deepEqual(ev.queryKeys, [`tenant:${tenant.id}:admin:credentials`]);

    // ---- credential.setActive(false) then (true) ----
    const deactivateCredRes = await setCredentialActive(request(`/api/credenciales-docente/${newCredentialId}`, 'PATCH', { activo: false }), { params: { id: newCredentialId } });
    assert.equal(deactivateCredRes.status, 200);
    events = await newEvents();
    assert.equal(events.length, 1);
    ev = events[0];
    assert.equal(ev.aggregateVersion, 2);
    assert.deepEqual(ev.changeKinds, ['authorization_changed']);
    assert.deepEqual(ev.queryKeys, [
      `tenant:${tenant.id}:admin:credentials`, `tenant:${tenant.id}:tickets:mine:${newCredentialId}`, `tenant:${tenant.id}:equipment:mine:${newCredentialId}`,
    ]);
    assert.deepEqual(ev.beforeScopes, credentialScopes({ id: newCredentialId, activo: true }));
    assert.deepEqual(ev.afterScopes, credentialScopes({ id: newCredentialId, activo: false }));
    assert.equal(await prisma.principalRevocation.count({ where: { principalId: newCredentialId, reason: 'INACTIVE' } }), 1);

    const reactivateCredRes = await setCredentialActive(request(`/api/credenciales-docente/${newCredentialId}`, 'PATCH', { activo: true }), { params: { id: newCredentialId } });
    assert.equal(reactivateCredRes.status, 200);
    events = await newEvents();
    assert.equal(events.length, 1);
    assert.equal(events[0].aggregateVersion, 3);
    assert.deepEqual(events[0].beforeScopes, credentialScopes({ id: newCredentialId, activo: false }));
    assert.deepEqual(events[0].afterScopes, credentialScopes({ id: newCredentialId, activo: true }));

    // A replay-equivalent no-op does not advance the aggregate or create an event.
    const noOpCredRes = await setCredentialActive(request(`/api/credenciales-docente/${newCredentialId}`, 'PATCH', { activo: true }), { params: { id: newCredentialId } });
    assert.equal(noOpCredRes.status, 200);
    events = await newEvents();
    assert.equal(events.length, 0);
    assert.equal((await prisma.credencialDocente.findUniqueOrThrow({ where: { id: newCredentialId } })).version, 3);

    // ---- Cross-tenant negatives: 404 before any write, zero events in the foreign tenant ----
    const foreignEventsBefore = await prisma.domainEvent.count({ where: { tenantId: foreignTenant.id } });
    const crossUpdate = await updateUser(request(`/api/usuarios/${foreignTarget.id}`, 'PATCH', { nombre: 'nope' }), { params: { id: foreignTarget.id } });
    assert.equal(crossUpdate.status, 404);
    const crossDelete = await deleteUser(request(`/api/usuarios/${foreignTarget.id}`, 'DELETE'), { params: { id: foreignTarget.id } });
    assert.equal(crossDelete.status, 404);
    const crossCredential = await setCredentialActive(request(`/api/credenciales-docente/${foreignCredential.id}`, 'PATCH', { activo: false }), { params: { id: foreignCredential.id } });
    assert.equal(crossCredential.status, 404);
    assert.equal(await prisma.domainEvent.count({ where: { tenantId: foreignTenant.id } }), foreignEventsBefore,
      'no cross-tenant reference may write a DomainEvent to the foreign tenant');
    assert.equal((await prisma.usuario.findUniqueOrThrow({ where: { id: foreignTarget.id } })).version, 1);
    assert.equal((await prisma.credencialDocente.findUniqueOrThrow({ where: { id: foreignCredential.id } })).version, 1);
  } finally {
    if (pushDevice) await prisma.pushDevice.deleteMany({ where: { id: pushDevice.id } });
    // user.create materializes an AuthMailDelivery (ACTIVATION) for every new
    // user — left uncleaned, a PENDING row survives across test-file runs and
    // is claimed ahead of a later run's own fixture by dispatchOneAuthMail's
    // oldest-first order (observed corrupting the mail-dedupe test above).
    await prisma.authMailDelivery.deleteMany({ where: { recipient: { in: [admin.email, activationUser.email, `new-${suffix}@example.test`] } } });
    await prisma.eventDelivery.deleteMany({ where: { tenantId: { in: [tenant.id, foreignTenant.id] } } });
    await prisma.domainEvent.deleteMany({ where: { tenantId: { in: [tenant.id, foreignTenant.id] } } });
    await prisma.auditLog.deleteMany({ where: { tenantId: { in: [tenant.id, foreignTenant.id] } } });
    await prisma.idempotencyRecord.deleteMany({ where: { principalId: { in: [admin.id, activationUser.id, ...createdUserIds] } } });
    await prisma.principalRevocation.deleteMany({ where: { principalId: { in: [admin.id, activationUser.id, foreignTarget.id, ...createdUserIds] } } });
    await prisma.credencialDocente.deleteMany({ where: { tenantId: { in: [tenant.id, foreignTenant.id] } } });
    await prisma.usuario.deleteMany({ where: { tenantId: { in: [tenant.id, foreignTenant.id] } } });
    await prisma.tenant.deleteMany({ where: { id: { in: [tenant.id, foreignTenant.id] } } });
  }
});

test('LAST_ADMIN counts by accountState, not the legacy activo flag: a platform-disabled admin never counts as active', async () => {
  // A platform-level disable (api/platform/institutions/[id]/admins/[userId]/state)
  // only ever writes accountState — activo is legacy and that route never
  // touches it, so a disabled admin can be left with activo:true forever.
  // LAST_ADMIN must still refuse to leave the tenant with zero accountState
  // ACTIVE admins, regardless of what activo says.
  const suffix = `last-admin-${Date.now()}-${process.pid}`;
  const tenant = await prisma.tenant.create({ data: { status: TenantStatus.ACTIVE, slug: suffix, nombre: suffix } });
  const realAdmin = await prisma.usuario.create({ data: {
    tenantId: tenant.id, email: `real-${suffix}@example.test`, nombre: 'Real admin', rut: `REAL-${suffix}`,
    telefono: '50', rol: RolUsuario.ADMIN, activo: true, accountState: UserAccountState.ACTIVE, emailVerificado: true,
    authCredential: { create: { passwordHash: 'integration-not-used' } },
  } });
  const platformDisabledAdmin = await prisma.usuario.create({ data: {
    tenantId: tenant.id, email: `disabled-${suffix}@example.test`, nombre: 'Platform disabled admin', rut: `DIS-${suffix}`,
    // activo stays true on purpose: the platform disable path never writes it.
    telefono: '51', rol: RolUsuario.ADMIN, activo: true, accountState: UserAccountState.DISABLED, emailVerificado: true,
    authCredential: { create: { passwordHash: 'integration-not-used' } },
  } });
  const session = await issueAccessSession({ kind: 'USER', id: realAdmin.id, tenantId: tenant.id, tenantAccessEpoch: 0, role: realAdmin.rol, authEpoch: realAdmin.authEpoch, email: realAdmin.email });
  const request = (path: string, method: string, body: unknown) => new NextRequest(`http://localhost${path}`, {
    method, headers: { authorization: `Bearer ${session.accessToken}`, 'content-type': 'application/json', 'idempotency-key': randomUUID() },
    body: JSON.stringify(body),
  });
  try {
    // platformDisabledAdmin never reaches the guard's count as "active" despite activo:true.
    const degradeReal = await updateUser(request(`/api/usuarios/${realAdmin.id}`, 'PATCH', { rol: 'SOPORTE_TECNICO' }), { params: { id: realAdmin.id } });
    assert.equal(degradeReal.status, 409);
    assert.equal((await degradeReal.json()).error.code, 'LAST_ADMIN');
    const deactivateReal = await updateUser(request(`/api/usuarios/${realAdmin.id}`, 'PATCH', { activo: false }), { params: { id: realAdmin.id } });
    assert.equal(deactivateReal.status, 409);
    assert.equal((await deactivateReal.json()).error.code, 'LAST_ADMIN');
    // DELETE's own LAST_ADMIN guard uses the same accountState count (fixed
    // alongside PATCH's), but exercising it with a real HTTP call needs a
    // second distinct ADMIN actor to authenticate as — and any such actor is,
    // by construction, itself accountState:ACTIVE, which makes the count 2
    // and the deletion legitimately allowed. Deleting yourself is separately
    // blocked by the self-delete guard before the count is ever reached. So
    // there is no reachable request that exercises DELETE's branch without
    // also being blocked by one of those two guards first; only the PATCH
    // path above is driven through a real request.
    assert.equal((await prisma.usuario.findUniqueOrThrow({ where: { id: realAdmin.id } })).rol, 'ADMIN');
    assert.equal(await prisma.usuario.count({ where: { id: realAdmin.id } }), 1);
  } finally {
    await prisma.idempotencyRecord.deleteMany({ where: { principalId: realAdmin.id } });
    await prisma.usuario.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.tenant.delete({ where: { id: tenant.id } });
  }
});

test('equipos/[id]/detalle repairs counter rises on mark_resolved, independent of the transient estadoTecnico value', async () => {
  const suffix = `repairs-tile-${Date.now()}-${process.pid}`;
  const tenant = await prisma.tenant.create({ data: { status: TenantStatus.ACTIVE, slug: suffix, nombre: suffix } });
  const support = await prisma.usuario.create({ data: {
    tenantId: tenant.id, email: `repairs-${suffix}@example.test`, nombre: 'Repairs support', rut: `REP-${suffix}`,
    telefono: '52', rol: RolUsuario.SOPORTE_TECNICO, activo: true, accountState: UserAccountState.ACTIVE, emailVerificado: true,
    authCredential: { create: { passwordHash: 'integration-not-used' } },
  } });
  const type = await prisma.tipoEquipo.create({ data: { tenantId: tenant.id, nombre: `Repairs type ${suffix}` } });
  const equipment = await prisma.equipo.create({ data: { tenantId: tenant.id, tipoId: type.id, codigoQR: `REPAIRS-${suffix}`, estadoTecnico: 'EN_REPARACION' } });
  const ticket = await prisma.ticket.create({ data: { tenantId: tenant.id, titulo: 'Repairs tile', estado: 'EN_REVISION', asignadoA: support.id, asignadoANombre: support.nombre } });
  const item = await prisma.ticketEquipoItem.create({ data: { tenantId: tenant.id, ticketId: ticket.id, equipoId: equipment.id, descripcionFalla: 'Broken', estado: 'EN_REVISION' } });
  const session = await issueAccessSession({ kind: 'USER', id: support.id, tenantId: tenant.id, tenantAccessEpoch: 0, role: support.rol, authEpoch: support.authEpoch, email: support.email });
  const detailRequest = () => new NextRequest(`http://localhost/api/equipos/${equipment.id}/detalle`, { headers: { authorization: `Bearer ${session.accessToken}` } });
  try {
    const before = await (await equipmentDetail(detailRequest(), { params: { id: String(equipment.id) } })).json();
    assert.equal(before.data.statistics.repairs, 0);

    const resolve = await updateTicketItem(new NextRequest(`http://localhost/api/tickets/items/${item.id}`, {
      method: 'PATCH', headers: { authorization: `Bearer ${session.accessToken}`, 'content-type': 'application/json', 'idempotency-key': randomUUID() },
      body: JSON.stringify({ action: 'mark_resolved', notasTecnico: 'Fixed' }),
    }), { params: { id: String(item.id) } });
    assert.equal(resolve.status, 200);
    // mark_resolved leaves the equipo in the transient 'REPARADO' (ticket.close
    // is what normalizes it to OK); the repairs tile counts by the Item's
    // estado, so it must not depend on which estadoTecnico the equipo is in.
    assert.equal((await prisma.equipo.findUniqueOrThrow({ where: { id: equipment.id } })).estadoTecnico, 'REPARADO');

    const after = await (await equipmentDetail(detailRequest(), { params: { id: String(equipment.id) } })).json();
    assert.equal(after.data.statistics.repairs, 1);
  } finally {
    await prisma.eventDelivery.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.domainEvent.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.auditLog.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.idempotencyRecord.deleteMany({ where: { principalId: support.id } });
    await prisma.ticketEquipoItem.delete({ where: { id: item.id } });
    await prisma.ticket.delete({ where: { id: ticket.id } });
    await prisma.historialEquipo.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.equipo.delete({ where: { id: equipment.id } });
    await prisma.tipoEquipo.delete({ where: { id: type.id } });
    await prisma.usuario.delete({ where: { id: support.id } });
    await prisma.tenant.delete({ where: { id: tenant.id } });
  }
});

after(async () => {
  await prisma.$disconnect();
});
