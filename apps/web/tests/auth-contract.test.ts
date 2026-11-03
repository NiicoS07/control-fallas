import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { EstadoTicket, IdempotencyStatus, RolUsuario } from '@prisma/client';
import { classifyIdempotencyRecord } from '../src/lib/api/idempotency';
import { apiFetch } from '../src/lib/api/client';
import { ApiError, createRequestMeta, successOutcome } from '../src/lib/api/rest';
import { authorize, isAuthorized } from '../src/lib/auth/authorize';
import { assertSessionFresh, assertTenantAccessible, type AuthenticatedPrincipal } from '../src/lib/auth/session';

type TicketViewCase = {
  id: string;
  descripcion: string;
  principal: { kind: 'USER' | 'DESKTOP_CREDENTIAL'; role?: 'ADMIN' | 'SOPORTE_TECNICO' };
  ticket: { asignadoA: 'self' | 'other' | null; estado: string; reportadoPor: 'self' | 'other' | null };
  esperado: boolean;
};

/**
 * Fixture compartida con apps/realtime-worker/test/ticket-view-authorization.integration.test.js
 * (ver apps/web/tests/fixtures/ticket-view-matrix.json). Ambos consumidores la recorren de forma
 * independiente para que una divergencia futura entre TICKET_VIEW (aqui) y canViewTicket (el
 * hand-port del worker) falle en al menos una suite, en vez de que las dos listas de casos
 * escritas a mano coincidan solo por disciplina del autor.
 */
const TICKET_VIEW_MATRIX_PATH = path.resolve(__dirname, './fixtures/ticket-view-matrix.json');
const ticketViewMatrix: { requiredCaseIds: string[]; cases: TicketViewCase[] } = JSON.parse(
  readFileSync(TICKET_VIEW_MATRIX_PATH, 'utf8'),
);

function principalFor(tenantId: string, principal: TicketViewCase['principal']): AuthenticatedPrincipal {
  if (principal.kind === 'DESKTOP_CREDENTIAL') {
    return {
      kind: 'DESKTOP_CREDENTIAL', id: 'self-id', tenantId, tenantAccessEpoch: 0,
      role: 'DESKTOP_CREDENTIAL', authEpoch: 0, sessionId: 'session-self', expiresAt: new Date(Date.now() + 60_000),
      username: 'credencial-self',
    };
  }
  return {
    kind: 'USER', id: 'self-id', tenantId, tenantAccessEpoch: 0,
    role: principal.role === 'ADMIN' ? RolUsuario.ADMIN : RolUsuario.SOPORTE_TECNICO,
    authEpoch: 0, sessionId: 'session-self', expiresAt: new Date(Date.now() + 60_000), email: 'self@example.test',
  };
}

function resolveRef(ref: 'self' | 'other' | null): string | null {
  if (ref === null) return null;
  return ref === 'self' ? 'self-id' : 'other-id';
}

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

test('TICKET_VIEW: a support can open their own, an unassigned PENDIENTE, and any CERRADO/CANCELADO, but nothing else', () => {
  const support = { ...admin, id: 'support-a', role: RolUsuario.SOPORTE_TECNICO };

  // Lo suyo, en cualquier estado.
  assert.doesNotThrow(() =>
    authorize(support, 'TICKET_VIEW', { tenantId: 'tenant-a', asignadoA: 'support-a', estado: 'REPARADO' }),
  );
  // Un PENDIENTE sin asignar: lo puede tomar, así que lo puede abrir.
  assert.doesNotThrow(() =>
    authorize(support, 'TICKET_VIEW', { tenantId: 'tenant-a', asignadoA: null, estado: 'PENDIENTE' }),
  );
  // Lo de otro soporte, abierto (EN_REVISION): no.
  assert.throws(
    () => authorize(support, 'TICKET_VIEW', { tenantId: 'tenant-a', asignadoA: 'support-b', estado: 'EN_REVISION' }),
    (error: unknown) => error instanceof ApiError && error.status === 403,
  );
  // Sin asignar pero ya fuera de PENDIENTE y fuera de CERRADO/CANCELADO
  // (alcanzable al iniciar una reparación sin haber tomado el ticket):
  // decisión A lo deja solo para "lo mío más lo que puedo tomar", y tomar es
  // solo desde PENDIENTE.
  assert.throws(
    () => authorize(support, 'TICKET_VIEW', { tenantId: 'tenant-a', asignadoA: null, estado: 'EN_REVISION' }),
    (error: unknown) => error instanceof ApiError && error.status === 403,
  );
  // CERRADO o CANCELADO de otro soporte: sí, aunque no sea suyo ni lo pueda
  // tomar (decisión del usuario, tablero-modal-ticket: son historial). No
  // habilita a comentar, esa regla no cambia (TICKET_COMMENT es otra acción).
  assert.doesNotThrow(() =>
    authorize(support, 'TICKET_VIEW', { tenantId: 'tenant-a', asignadoA: 'support-b', estado: 'CERRADO' }),
  );
  assert.doesNotThrow(() =>
    authorize(support, 'TICKET_VIEW', { tenantId: 'tenant-a', asignadoA: null, estado: 'CANCELADO' }),
  );
  // El admin lo abre todo.
  assert.doesNotThrow(() =>
    authorize(admin, 'TICKET_VIEW', { tenantId: 'tenant-a', asignadoA: 'support-b', estado: 'EN_REVISION' }),
  );

  // TICKET_VIEW es mas amplia que TICKET_COMMENT a propósito: ver un
  // PENDIENTE sin asignar no habilita a comentarlo todavía, y un CERRADO de
  // otro soporte tampoco (nadie comenta un ticket cerrado o cancelado).
  assert.throws(
    () => authorize(support, 'TICKET_COMMENT', { tenantId: 'tenant-a', asignadoA: null, estado: 'PENDIENTE' }),
    (error: unknown) => error instanceof ApiError && error.status === 403,
  );
  assert.throws(
    () => authorize(support, 'TICKET_COMMENT', { tenantId: 'tenant-a', asignadoA: 'support-b', estado: 'CERRADO' }),
    (error: unknown) => error instanceof ApiError && error.status === 403,
  );
  // La conversacion es solo entre el soporte asignado y quien reporto: el admin
  // la ve en modo lectura (sigue pudiendo reabrir), igual que un soporte ajeno.
  assert.throws(
    () => authorize(admin, 'TICKET_COMMENT', { tenantId: 'tenant-a', asignadoA: 'support-b', estado: 'EN_REVISION' }),
    (error: unknown) => error instanceof ApiError && error.status === 403,
  );
  assert.throws(
    () => authorize(support, 'TICKET_COMMENT', { tenantId: 'tenant-a', asignadoA: 'support-b', estado: 'EN_REVISION' }),
    (error: unknown) => error instanceof ApiError && error.status === 403,
  );
  assert.doesNotThrow(() =>
    authorize(admin, 'TICKET_REOPEN', { tenantId: 'tenant-a', asignadoA: 'support-b', estado: 'CERRADO' }),
  );

  // La variante que no lanza, que usa el tablero para marcar cada tarjeta.
  assert.equal(
    isAuthorized(support, 'TICKET_VIEW', { tenantId: 'tenant-a', asignadoA: null, estado: 'PENDIENTE' }),
    true,
  );
  assert.equal(
    isAuthorized(support, 'TICKET_VIEW', { tenantId: 'tenant-a', asignadoA: 'support-b', estado: 'EN_REVISION' }),
    false,
  );
  assert.equal(
    isAuthorized(support, 'TICKET_VIEW', { tenantId: 'tenant-a', asignadoA: 'support-b', estado: 'CANCELADO' }),
    true,
  );
});

test('SOLICITUD_EXECUTE / SOLICITUD_REOPEN: ejecutar una solicitud es solo del soporte asignado; reabrirla, de el o del admin', () => {
  const asignado = { ...admin, id: 'support-a', role: RolUsuario.SOPORTE_TECNICO };
  const ajeno = { ...admin, id: 'support-b', role: RolUsuario.SOPORTE_TECNICO };
  const credencial: AuthenticatedPrincipal = {
    kind: 'DESKTOP_CREDENTIAL', id: 'cred-a', tenantId: 'tenant-a', tenantAccessEpoch: 0,
    role: 'DESKTOP_CREDENTIAL', authEpoch: 0, sessionId: 'session-cred',
    expiresAt: new Date(Date.now() + 60_000), username: 'credencial-a',
  };
  const solicitud = { tenantId: 'tenant-a', asignadoA: 'support-a', reportadoPor: 'cred-a' };

  // Ejecutar: marcar el resultado de cada equipo y abrir la falla enlazada. Es
  // la unica accion de ticket que el admin NO tiene.
  assert.equal(isAuthorized(asignado, 'SOLICITUD_EXECUTE', solicitud), true);
  assert.equal(isAuthorized(admin, 'SOLICITUD_EXECUTE', solicitud), false);
  assert.equal(isAuthorized(ajeno, 'SOLICITUD_EXECUTE', solicitud), false);
  assert.equal(isAuthorized(credencial, 'SOLICITUD_EXECUTE', solicitud), false);
  // Y sin asignar no la ejecuta nadie: hay que tomarla primero.
  assert.equal(isAuthorized(asignado, 'SOLICITUD_EXECUTE', { ...solicitud, asignadoA: null }), false);

  // Reabrir: resetea los resultados, asi que no lo pide quien la encargo.
  assert.equal(isAuthorized(admin, 'SOLICITUD_REOPEN', solicitud), true);
  assert.equal(isAuthorized(asignado, 'SOLICITUD_REOPEN', solicitud), true);
  assert.equal(isAuthorized(ajeno, 'SOLICITUD_REOPEN', solicitud), false);
  assert.equal(isAuthorized(credencial, 'SOLICITUD_REOPEN', solicitud), false);

  // En una FALLA nada de esto cambia: el admin repara y la credencial que
  // reporto puede pedir la reapertura (es la regresion que importa).
  assert.equal(isAuthorized(admin, 'TICKET_REPAIR', solicitud), true);
  assert.equal(isAuthorized(credencial, 'TICKET_REOPEN', solicitud), true);

  // Cerrar una solicitud no necesita accion propia: TICKET_CLOSE ya es
  // "soporte asignado o admin", que es justo la regla acordada.
  assert.equal(isAuthorized(admin, 'TICKET_CLOSE', solicitud), true);
  assert.equal(isAuthorized(asignado, 'TICKET_CLOSE', solicitud), true);
  assert.equal(isAuthorized(credencial, 'TICKET_CLOSE', solicitud), false);
  assert.equal(isAuthorized(ajeno, 'TICKET_CLOSE', solicitud), false);

  // El tenant se evalua antes que el rol: una solicitud de otro tenant es 404
  // con las acciones nuevas igual que con las viejas, y nunca un 403 que
  // delataria que existe.
  assert.throws(
    () => authorize(asignado, 'SOLICITUD_EXECUTE', { ...solicitud, tenantId: 'tenant-b' }),
    (error: unknown) => error instanceof ApiError && error.status === 404 && error.code === 'NOT_FOUND',
  );
  assert.throws(
    () => authorize(admin, 'SOLICITUD_REOPEN', { ...solicitud, tenantId: 'tenant-b' }),
    (error: unknown) => error instanceof ApiError && error.status === 404,
  );
});

test('requerimientos: el modulo es de admin y soporte, y la credencial de sala no entra ni a leer', () => {
  const support = { ...admin, id: 'support-a', role: RolUsuario.SOPORTE_TECNICO };
  const credencial: AuthenticatedPrincipal = {
    kind: 'DESKTOP_CREDENTIAL', id: 'credencial-a', tenantId: 'tenant-a', tenantAccessEpoch: 0,
    role: 'DESKTOP_CREDENTIAL', authEpoch: 0, sessionId: 'session-credencial',
    expiresAt: new Date(Date.now() + 60_000), username: 'docente-sala-503',
  };
  const recurso = { tenantId: 'tenant-a' };

  // Leer y cargar: admin y soporte.
  for (const accion of ['REQUIREMENT_READ', 'REQUIREMENT_RESPONSE_EDIT'] as const) {
    assert.doesNotThrow(() => authorize(admin, accion, recurso));
    assert.doesNotThrow(() => authorize(support, accion, recurso));
  }

  // El calendario de la campaña (crear, editar el borrador, abrir, cerrar) es
  // solo del admin: soporte carga respuestas, no abre ni cierra semestres.
  assert.doesNotThrow(() => authorize(admin, 'REQUIREMENT_CAMPAIGN_MANAGE', recurso));
  assert.throws(
    () => authorize(support, 'REQUIREMENT_CAMPAIGN_MANAGE', recurso),
    (error: unknown) => error instanceof ApiError && error.status === 403,
  );

  // Y el docente no tiene acceso a nada del módulo, ni siquiera de lectura.
  for (const accion of [
    'REQUIREMENT_READ', 'REQUIREMENT_RESPONSE_EDIT', 'REQUIREMENT_CAMPAIGN_MANAGE',
  ] as const) {
    assert.throws(
      () => authorize(credencial, accion, recurso),
      (error: unknown) => error instanceof ApiError && error.status === 403 && error.code === 'FORBIDDEN',
      `${accion} debe ser 403 para una credencial de sala`,
    );
    assert.equal(isAuthorized(credencial, accion, recurso), false);
  }

  // El aislamiento entre instituciones se evalúa antes del rol, como siempre:
  // una campaña de otro tenant es 404, no 403.
  assert.throws(
    () => authorize(admin, 'REQUIREMENT_READ', { tenantId: 'tenant-b' }),
    (error: unknown) => error instanceof ApiError && error.status === 404,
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
    'equipos_api/lote/route.ts', 'equipos_api/generar-qr-pdf/route.ts', 'equipos_api/generar-qr/route.ts',
    'tickets/route.ts', 'tickets/[id]/asignar/route.ts', 'tickets/[id]/cancelar/route.ts',
    'tickets/[id]/close/route.ts', 'tickets/[id]/comentarios/route.ts', 'tickets/[id]/editar/route.ts',
    'tickets/[id]/liberar/route.ts', 'tickets/[id]/reabrir/route.ts', 'tickets/[id]/start-repair/route.ts',
    'tickets/items/[id]/route.ts', 'tickets/items/[id]/resultado/route.ts',
    'tickets/items/[id]/falla/route.ts', 'usuarios/route.ts',
    'usuarios/[id]/route.ts', 'usuarios/resend-activation/route.ts', 'credenciales-docente/route.ts',
    'credenciales-docente/[id]/route.ts',
    'requerimientos/campanas/route.ts', 'requerimientos/campanas/[id]/route.ts',
    'requerimientos/campanas/[id]/abrir/route.ts', 'requerimientos/campanas/[id]/cerrar/route.ts',
    'requerimientos/campanas/[id]/respuestas/route.ts',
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
    'requerimientos/campanas/route.ts', 'requerimientos/campanas/[id]/route.ts',
    'requerimientos/campanas/[id]/respuestas/route.ts', 'requerimientos/campanas/[id]/consolidado/route.ts',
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

test('ticket-view-matrix.json covers every required TICKET_VIEW branch', () => {
  const caseIds = new Set(ticketViewMatrix.cases.map((c) => c.id));
  for (const requiredId of ticketViewMatrix.requiredCaseIds) {
    assert.ok(caseIds.has(requiredId), `falta el caso obligatorio "${requiredId}" en ticket-view-matrix.json`);
  }
});

test('TICKET_VIEW: paridad con ticket-view-matrix.json (compartida con el worker de realtime)', () => {
  const tenantId = 'tenant-matrix';
  for (const testCase of ticketViewMatrix.cases) {
    const principal = principalFor(tenantId, testCase.principal);
    const resource = {
      tenantId,
      asignadoA: resolveRef(testCase.ticket.asignadoA),
      estado: testCase.ticket.estado as EstadoTicket,
      reportadoPor: resolveRef(testCase.ticket.reportadoPor),
    };
    assert.equal(
      isAuthorized(principal, 'TICKET_VIEW', resource),
      testCase.esperado,
      `caso "${testCase.id}" (${testCase.descripcion}): esperaba ${testCase.esperado}`,
    );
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
