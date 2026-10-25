import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { IdempotencyStatus, RolUsuario } from '@prisma/client';
import { classifyIdempotencyRecord } from '../src/lib/api/idempotency';
import { apiFetch } from '../src/lib/api/client';
import { ApiError, createRequestMeta, successOutcome } from '../src/lib/api/rest';
import { authorize } from '../src/lib/auth/authorize';
import { assertSessionFresh, assertTenantAccessible, type AuthenticatedPrincipal } from '../src/lib/auth/session';

const admin: AuthenticatedPrincipal = {
  kind: 'USER',
  id: 'admin-a',
  tenantId: 'tenant-a',
  tenantAccessEpoch: 0,
  role: RolUsuario.ADMIN,
  authEpoch: 2,
  sessionId: 'session-admin',
  expiresAt: new Date(Date.now() + 60_000),
  email: 'admin@example.test',
};

test('tenant mismatch is hidden as 404 before role evaluation', () => {
  const support = { ...admin, role: RolUsuario.SOPORTE_TECNICO };
  assert.throws(
    () => authorize(support, 'ADMIN', { tenantId: 'tenant-b' }),
    (error: unknown) => error instanceof ApiError && error.status === 404 && error.code === 'NOT_FOUND',
  );
});

test('role and ownership predicates allow only the contracted actors', () => {
  assert.doesNotThrow(() => authorize(admin, 'ADMIN', { tenantId: 'tenant-a' }));
  const assignedSupport = { ...admin, id: 'support-a', role: RolUsuario.SOPORTE_TECNICO };
  assert.doesNotThrow(() =>
    authorize(assignedSupport, 'TICKET_REPAIR', {
      tenantId: 'tenant-a',
      asignadoA: 'support-a',
    }),
  );
  assert.throws(
    () =>
      authorize(assignedSupport, 'TICKET_REPAIR', {
        tenantId: 'tenant-a',
        asignadoA: 'support-b',
      }),
    (error: unknown) => error instanceof ApiError && error.status === 403,
  );
});

test('sessionId revocation is scoped to one parallel session while authEpoch revokes all', () => {
  assert.throws(
    () =>
      assertSessionFresh({
        sessionId: 'session-a',
        tokenAuthEpoch: 7,
        databaseAuthEpoch: 7,
        tokenTenantId: 'tenant-a',
        databaseTenantId: 'tenant-a',
        revoked: true,
        active: true,
      }),
    (error: unknown) => error instanceof ApiError && error.code === 'AUTH_REVOKED',
  );
  assert.doesNotThrow(() =>
    assertSessionFresh({
      sessionId: 'session-b',
      tokenAuthEpoch: 7,
      databaseAuthEpoch: 7,
      tokenTenantId: 'tenant-a',
      databaseTenantId: 'tenant-a',
      revoked: false,
      active: true,
    }),
  );
  assert.throws(
    () =>
      assertSessionFresh({
        sessionId: 'session-b',
        tokenAuthEpoch: 7,
        databaseAuthEpoch: 8,
        tokenTenantId: 'tenant-a',
        databaseTenantId: 'tenant-a',
        revoked: false,
        active: true,
      }),
    (error: unknown) => error instanceof ApiError && error.code === 'AUTH_REVOKED',
  );
});

test('assertTenantAccessible is the single gate REST, NextAuth and the socket handshake all share: suspended tenant or stale epoch is rejected immediately, independent of the worker', () => {
  // Suspended tenant: rejected regardless of epoch match, with no dependency
  // on the realtime worker having processed anything -- this check reads
  // straight from the tenant row loaded in the same request/session callback.
  assert.throws(
    () =>
      assertTenantAccessible({
        tokenTenantAccessEpoch: 3,
        tenant: { status: 'SUSPENDED', accessEpoch: 3 },
      }),
    (error: unknown) => error instanceof ApiError && error.status === 401 && error.code === 'TENANT_SUSPENDED',
  );
  // No tenant row (e.g. hard-deleted) is treated the same as suspended.
  assert.throws(
    () => assertTenantAccessible({ tokenTenantAccessEpoch: 0, tenant: null }),
    (error: unknown) => error instanceof ApiError && error.code === 'TENANT_SUSPENDED',
  );
  // Tenant reactivated (ACTIVE again) but the token still carries the epoch
  // minted before suspension: reactivation must not revive old tokens.
  assert.throws(
    () =>
      assertTenantAccessible({
        tokenTenantAccessEpoch: 3,
        tenant: { status: 'ACTIVE', accessEpoch: 4 },
      }),
    (error: unknown) => error instanceof ApiError && error.status === 401 && error.code === 'TENANT_ACCESS_STALE',
  );
  // A freshly issued token (current epoch, ACTIVE tenant) passes.
  assert.doesNotThrow(() =>
    assertTenantAccessible({
      tokenTenantAccessEpoch: 4,
      tenant: { status: 'ACTIVE', accessEpoch: 4 },
    }),
  );
});

test('idempotency distinguishes replay, collision and in-flight', () => {
  assert.equal(
    classifyIdempotencyRecord({ requestHash: 'same', status: IdempotencyStatus.COMPLETED }, 'same'),
    'REPLAY',
  );
  assert.equal(
    classifyIdempotencyRecord({ requestHash: 'same', status: IdempotencyStatus.IN_FLIGHT }, 'same'),
    'IN_FLIGHT',
  );
  assert.equal(
    classifyIdempotencyRecord({ requestHash: 'first', status: IdempotencyStatus.COMPLETED }, 'second'),
    'COLLISION',
  );
});

test('stored success bytes remain byte-identical for replay', () => {
  const meta = createRequestMeta('request-fixed');
  const first = successOutcome({ value: 42 }, meta, 201, { etag: 'fixed' });
  const replay = { ...first, body: new Uint8Array(first.body) };
  assert.deepEqual(Buffer.from(replay.body), Buffer.from(first.body));
  assert.equal(Buffer.from(first.body).toString('utf8'), JSON.stringify({ data: { value: 42 }, meta }));
});

test('every active domain mutation authenticates before entering the idempotency ledger', () => {
  const routeFiles = [
    'admin/tipos-falla/route.ts', 'admin/tipos-falla/[id]/route.ts',
    'aulas/route.ts', 'aulas/[id]/route.ts', 'laboratorios/route.ts', 'laboratorios/[id]/route.ts',
    'pisos/route.ts', 'pisos/[id]/route.ts', 'catalogo/marcas/route.ts', 'catalogo/marcas/[id]/route.ts',
    'catalogo/modelos/route.ts', 'catalogo/modelos/[id]/route.ts', 'catalogo/tipos/route.ts', 'catalogo/tipos/[id]/route.ts',
    'equipos_api/route.ts', 'equipos_api/[id]/route.ts', 'equipos_api/[id]/status/route.ts',
    'equipos_api/lote/route.ts', 'equipos_api/generar-qr-pdf/route.ts',
    'tickets/route.ts', 'tickets/[id]/asignar/route.ts', 'tickets/[id]/cancelar/route.ts',
    'tickets/[id]/close/route.ts', 'tickets/[id]/comentarios/route.ts', 'tickets/[id]/editar/route.ts',
    'tickets/[id]/liberar/route.ts', 'tickets/[id]/reabrir/route.ts', 'tickets/[id]/start-repair/route.ts',
    'tickets/items/[id]/route.ts', 'usuarios/route.ts',
    'usuarios/[id]/route.ts', 'usuarios/resend-activation/route.ts', 'credenciales-docente/route.ts',
    'credenciales-docente/[id]/route.ts',
  ];
  for (const route of routeFiles) {
    const source = readFileSync(new URL(`../src/app/api/${route}`, import.meta.url), 'utf8');
    const authentication = source.indexOf('await authenticateRequest(');
    const ledger = source.indexOf('withIdempotency({');
    assert.notEqual(authentication, -1, `${route} must authenticate`);
    assert.notEqual(ledger, -1, `${route} must use the ledger`);
    assert.ok(authentication < ledger, `${route} must authenticate before ledger access`);
  }
});

test('legacy arbitrary ticket status mutation is explicitly retired', () => {
  const source = readFileSync(new URL('../src/app/api/tickets/[id]/status/route.ts', import.meta.url), 'utf8');
  assert.match(source, /await authenticateRequest\(/);
  assert.match(source, /410, 'ENDPOINT_RETIRED'/);
  assert.doesNotMatch(source, /withIdempotency\(\{/);
});

test('every active JSON read either authenticates or is an explicit public/retired endpoint', () => {
  const publicOrRetired = new Set([
    'health/route.ts',
    'diagnostic/route.ts',
    'cleanup/events/route.ts',
  ]);
  const routeFiles = [
    'admin/tipos-falla/route.ts', 'admin/tipos-falla/[id]/route.ts',
    'auditoria/route.ts', 'aulas/route.ts', 'aulas/[id]/route.ts',
    'auth/session-state/route.ts', 'auth/validate-reset-token/route.ts', 'auth/validate-session/route.ts',
    'catalogo/all/route.ts', 'catalogo/marcas/route.ts', 'catalogo/marcas/[id]/route.ts',
    'catalogo/modelos/route.ts', 'catalogo/modelos/[id]/route.ts', 'catalogo/tipos/route.ts', 'catalogo/tipos/[id]/route.ts',
    'credenciales-docente/route.ts', 'credenciales-docente/[id]/route.ts',
    'equipos-historial/route.ts', 'equipos-todos/route.ts', 'equipos/[id]/detalle/route.ts',
    'equipos/[id]/historial/route.ts', 'equipos_api/route.ts', 'equipos_api/[id]/route.ts',
    'equipos_api/qr/[code]/route.ts', 'estadisticas/dashboard/route.ts',
    'laboratorios/route.ts', 'laboratorios/[id]/route.ts', 'laboratorios/desktop/[id]/route.ts',
    'pisos/route.ts', 'pisos/[id]/route.ts', 'reportes/equipos/export/route.ts',
    'reportes/tickets/export/route.ts', 'tickets/route.ts', 'tickets/[id]/route.ts',
    'tickets/[id]/comentarios/route.ts', 'tickets/recientes/route.ts', 'tipos-falla/route.ts',
    'usuarios/route.ts', 'usuarios/[id]/route.ts',
    ...publicOrRetired,
  ];
  for (const route of routeFiles) {
    const source = readFileSync(new URL(`../src/app/api/${route}`, import.meta.url), 'utf8');
    if (!/export async function GET/.test(source)) continue;
    if (publicOrRetired.has(route)) {
      assert.match(source, route === 'health/route.ts' ? /NextResponse\.json/ : /ENDPOINT_RETIRED/);
    } else {
      assert.match(source, /await authenticateRequest\(/, `${route} must authenticate its GET`);
    }
  }
});

test('web API boundary reuses one mutation key and unwraps the normative envelope', async () => {
  const originalFetch = globalThis.fetch;
  const keys: string[] = [];
  let calls = 0;
  globalThis.fetch = async (_input, init) => {
    calls += 1;
    keys.push(new Headers(init?.headers).get('idempotency-key') ?? '');
    if (calls === 1) {
      return Response.json(
        { error: { code: 'IDEMPOTENCY_IN_FLIGHT', message: 'retry' }, meta: { requestId: 'a', serverTime: 'now' } },
        { status: 409, headers: { 'retry-after': '0.001' } },
      );
    }
    return Response.json({ data: { id: 7 }, meta: { requestId: 'b', serverTime: 'now' } });
  };
  try {
    const response = await apiFetch('http://localhost/api/pisos', {
      method: 'POST', body: JSON.stringify({ numero: 1 }), headers: { 'content-type': 'application/json' },
    });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { id: 7 });
    assert.equal(calls, 2);
    assert.match(keys[0], /^[0-9a-f-]{36}$/i);
    assert.equal(keys[1], keys[0]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('web API boundary reintenta un 503 WRITE_CONFLICT con la misma clave y respeta Retry-After', async () => {
  const originalFetch = globalThis.fetch;
  const keys: string[] = [];
  let calls = 0;
  globalThis.fetch = async (_input, init) => {
    calls += 1;
    keys.push(new Headers(init?.headers).get('idempotency-key') ?? '');
    if (calls === 1) {
      return Response.json(
        { error: { code: 'WRITE_CONFLICT', message: 'El servidor esta bajo alta contencion de escritura, reintenta en un momento' }, meta: { requestId: 'a', serverTime: 'now' } },
        { status: 503, headers: { 'retry-after': '0.001' } },
      );
    }
    return Response.json({ data: { id: 9 }, meta: { requestId: 'b', serverTime: 'now' } });
  };
  try {
    const response = await apiFetch('http://localhost/api/tickets', {
      method: 'POST', body: JSON.stringify({ equipos: [{ equipoId: 1 }] }), headers: { 'content-type': 'application/json' },
    });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { id: 9 });
    assert.equal(calls, 2);
    assert.match(keys[0], /^[0-9a-f-]{36}$/i);
    assert.equal(keys[1], keys[0]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('web API boundary deja pasar un 503 WRITE_CONFLICT persistente con el mensaje en espanol de la API, sin reintentar indefinidamente', async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return Response.json(
      { error: { code: 'WRITE_CONFLICT', message: 'El servidor esta bajo alta contencion de escritura, reintenta en un momento' }, meta: { requestId: 'a', serverTime: 'now' } },
      { status: 503, headers: { 'retry-after': '0.001' } },
    );
  };
  try {
    const response = await apiFetch('http://localhost/api/tickets', {
      method: 'POST', body: JSON.stringify({ equipos: [{ equipoId: 1 }] }), headers: { 'content-type': 'application/json' },
    });
    assert.equal(response.status, 503);
    assert.equal(calls, 3, 'debe agotar sus 3 intentos, no reintentar sin limite');
    assert.deepEqual(await response.json(), { error: 'El servidor esta bajo alta contencion de escritura, reintenta en un momento', code: 'WRITE_CONFLICT' });
  } finally {
    globalThis.fetch = originalFetch;
  }
});
