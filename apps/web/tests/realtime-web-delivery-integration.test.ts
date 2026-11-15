import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rmdir } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { NextRequest } from 'next/server';
import { io, type Socket } from 'socket.io-client';
import { prisma } from '../src/lib/prisma';
import { issueAccessSession } from '../src/lib/auth/session';
import { POST as createTicket } from '../src/app/api/tickets/route';
import { POST as mintSocketToken } from '../src/app/api/realtime/socket-token/route';
import { PATCH as repairItem } from '../src/app/api/tickets/items/[id]/route';
import { POST as closeTicket } from '../src/app/api/tickets/[id]/close/route';
import { PATCH as equipmentStatus } from '../src/app/api/equipos_api/[id]/status/route';
import { GET as laboratory } from '../src/app/api/laboratorios/[id]/route';
import { GET as floors } from '../src/app/api/pisos/route';
import { createSocketProvider } from '../src/lib/realtime/providers/socket';
import { queryKeys } from '../src/lib/realtime/query-keys';
import { desktopSocketOptions, subscribeDesktopLaboratory } from '../../desktop/src/main/realtimeTransport';

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
async function until(predicate: () => boolean | Promise<boolean>, label: string) {
  const deadline = Date.now() + 12_000;
  while (!await predicate()) {
    assert.ok(Date.now() < deadline, `Timeout: ${label}`);
    await sleep(20);
  }
}

class MemoryStorage {
  private values = new Map<string, string>();
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.values.set(key, value); }
  removeItem(key: string) { this.values.delete(key); }
}

const database = process.env.DATABASE_URL ? new URL(process.env.DATABASE_URL) : null;
const ephemeral = process.env.CF_TEST_EPHEMERAL_POSTGRES === '1' &&
  database?.hostname === '127.0.0.1' && database.port !== '5433';

test('cookie web → token → scopes → API/outbox/worker → lab y mapa sin foco', {
  skip: !ephemeral && 'Requiere arnés explícito de Postgres efímero, nunca la BD local',
  timeout: 45_000,
}, async t => {
  const oldWindow = globalThis.window;
  const oldDocument = globalThis.document;
  const oldUrl = process.env.NEXT_PUBLIC_WS_URL;
  const oldAuthSecret = process.env.NEXTAUTH_SECRET;
  const clients: ReturnType<typeof createSocketProvider>[] = [];
  const sockets: Socket[] = [];
  const errors: unknown[] = [];
  const pendingReads = new Set<Promise<void>>();
  let worker: ChildProcess | undefined;
  let workerDirectory: string | undefined;
  let workerBase: string | undefined;
  let tenantId: string | undefined;
  let dispatchDisabled = false;
  try {
    // Own both signing secrets. The caller only supplies the explicitly guarded
    // ephemeral DATABASE_URL; no shell secret or running service is required.
    process.env.NEXTAUTH_SECRET = randomBytes(32).toString('hex');
    const portProbe = createServer();
    await new Promise<void>(resolve => portProbe.listen(0, '127.0.0.1', resolve));
    const port = (portProbe.address() as { port: number }).port;
    await new Promise<void>(resolve => portProbe.close(() => resolve()));
    const base = `http://127.0.0.1:${port}`;
    workerBase = base;
    const origin = 'http://127.0.0.1:3011';
    process.env.NEXT_PUBLIC_WS_URL = base;
    Object.assign(globalThis, {
      window: { localStorage: new MemoryStorage(), addEventListener() {}, removeEventListener() {} },
      document: { addEventListener() {}, removeEventListener() {}, visibilityState: 'visible' },
    });
    await prisma.realtimeConfig.upsert({
      where: { id: 'default' },
      create: { id: 'default', configVersion: 1, mode: 'socket', effectiveAt: new Date(0) },
      update: { configVersion: 1, mode: 'socket', effectiveAt: new Date(0) },
    });
    // dotenv reads cwd/.env. Start the real entry point from an empty directory
    // and pass an allowlist, so local URLs, rest_only, Firebase or NODE_OPTIONS
    // cannot redirect this child to the developer's live worker/database.
    workerDirectory = await mkdtemp(path.join(tmpdir(), 'cf-realtime-test-'));
    worker = spawn(process.execPath, [path.resolve(process.cwd(), '../realtime-worker/src/index.js')], {
      cwd: workerDirectory,
      env: {
        DATABASE_URL: process.env.DATABASE_URL,
        NODE_ENV: 'test',
        TZ: 'UTC',
        NEXTAUTH_SECRET: process.env.NEXTAUTH_SECRET,
        WS_PORT: String(port),
        NEXTAUTH_URL: 'http://127.0.0.1:3000',
        CF_REALTIME_ALLOWED_ORIGINS: origin,
        CF_INTERNAL_EVENT_KEYS: `integration:${randomBytes(32).toString('hex')}`,
        CF_INTERNAL_EVENTS_URL: `${base}/internal/events`,
        REALTIME_MODE: 'socket',
        REALTIME_CONFIG_VERSION: '1',
        REALTIME_EFFECTIVE_AT: new Date(0).toISOString(),
        CF_WORKER_SHUTDOWN_TIMEOUT_MS: '3000',
      },
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    // No se publican logs de autenticación ni cuerpos de peticiones.
    worker.stderr?.on('data', chunk => {
      if (String(chunk).includes('CF_INTERNAL_EVENT_KEYS')) dispatchDisabled = true;
    });
    await until(async () => {
      assert.equal(worker?.exitCode, null, 'el worker propio debe seguir ejecutándose');
      try { return (await fetch(`${base}/readyz`)).ok; } catch { return false; }
    }, 'worker listo');
    assert.equal(dispatchDisabled, false, 'el dispatcher propio debe tener una clave interna');

    const suffix = randomUUID();
    const tenant = await prisma.tenant.create({ data: {
      status: 'ACTIVE', slug: `web-realtime-${suffix}`, nombre: 'Realtime test',
    } });
    tenantId = tenant.id;
    const user = await prisma.usuario.create({ data: {
      tenantId: tenant.id, rol: 'ADMIN', email: `${suffix}@example.test`, rut: suffix,
      nombre: 'Admin', telefono: '1', emailVerificado: true, accountState: 'ACTIVE',
    } });
    const floor = await prisma.piso.create({ data: { tenantId: tenant.id, numero: 1, nombre: 'Piso 1', tipo: 'LABORATORIO' } });
    const lab = await prisma.laboratorio.create({ data: { tenantId: tenant.id, nombre: 'Laboratorio', pisoId: floor.id } });
    const equipmentType = await prisma.tipoEquipo.create({ data: { tenantId: tenant.id, nombre: 'PC' } });
    const equipment = await prisma.equipo.create({ data: {
      tenantId: tenant.id, tipoId: equipmentType.id, laboratorioId: lab.id,
      codigoQR: suffix, estadoOperativo: 'ACTIVO', estadoTecnico: 'FALLA_REPORTADA',
    } });
    await prisma.laboratorio.update({ where: { id: lab.id }, data: {
      layoutJson: [[{ id: 'slot', x: 0, y: 0, type: 'ESTUDIANTE', equipoId: equipment.id }]],
    } });
    const ticket = await prisma.ticket.create({ data: {
      tenantId: tenant.id, titulo: 'Falla', asignadoA: user.id, laboratorioId: lab.id,
      itemsEquipo: { create: { equipoId: equipment.id, descripcionFalla: 'Sin señal' } },
    }, include: { itemsEquipo: true } });
    const session = await issueAccessSession({
      kind: 'USER', id: user.id, tenantId: tenant.id, tenantAccessEpoch: 0,
      role: 'ADMIN', authEpoch: user.authEpoch, email: user.email,
    });
    const headers = { cookie: `next-auth.session-token=${session.accessToken}` };
    const request = (url: string, method = 'GET', body?: unknown) => new NextRequest(`http://web.example.test${url}`, {
      method,
      headers: { ...headers, 'content-type': 'application/json', 'Idempotency-Key': randomUUID() },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    async function loadToken() {
      const response = await mintSocketToken(request('/api/realtime/socket-token', 'POST'));
      assert.equal(response.status, 200, 'la cookie web debe permitir emitir el token de socket');
      return (await response.json()).data.accessToken as string;
    }
    // The actual Electron main transport has no browser Origin. A lab-only
    // credential must hear changes to student equipment with no owner credential.
    const credential = await prisma.credencialDocente.create({ data: {
      tenantId: tenant.id, laboratorioId: lab.id, username: `desktop-${suffix}`, passwordHash: 'not-used',
    } });
    const desktopSession = await issueAccessSession({
      kind: 'DESKTOP_CREDENTIAL', id: credential.id, tenantId: tenant.id,
      tenantAccessEpoch: 0, role: 'DESKTOP_CREDENTIAL', authEpoch: credential.authEpoch,
      username: credential.username,
    });
    const desktopEvents = new Set<string>();
    const desktopCreatedTickets = new Set<string>();
    const desktop = io(base, desktopSocketOptions(() => desktopSession.accessToken));
    sockets.push(desktop);
    desktop.on('domain.event', payload => {
      const event = JSON.parse(Buffer.from(payload).toString('utf8'));
      if (event.type === 'EquipmentChanged') desktopEvents.add(event.eventId);
      if (event.type === 'TicketChanged' && event.changeKinds.includes('created')) {
        desktopCreatedTickets.add(String(event.aggregate.id));
      }
    });
    await new Promise<void>((resolve, reject) => {
      desktop.once('connect', () => resolve());
      desktop.once('connect_error', reject);
    });
    await subscribeDesktopLaboratory(desktop, lab.id);

    const states: (string | undefined)[] = [undefined, undefined];
    const connected = [false, false];
    const equipmentEvents = [new Set<string>(), new Set<string>()];
    const ticketEvents = [new Set<string>(), new Set<string>()];
    for (let tab = 0; tab < 2; tab++) {
      const client = createSocketProvider({
        createSocket: ((url: string, options: any) => {
          const socket = io(url, { ...options, extraHeaders: { Origin: origin } });
          socket.on('connect_error', error => errors.push(error.message));
          sockets.push(socket);
          return socket;
        }) as typeof io,
        loadToken,
        loadConfig: async () => {
          const response = await fetch(`${base}/realtime/config`, { headers: { Origin: origin } });
          assert.equal(response.headers.get('access-control-allow-origin'), origin);
          return response.json();
        },
      });
      clients.push(client);
      const channel = tab === 0 ? queryKeys.labLayout(tenant.id, lab.id) : queryKeys.mapGlobal(tenant.id);
      client.subscribe(channel, data => {
        if (data.resync) connected[tab] = true;
        if (data.frame?.type !== 'EquipmentChanged') return;
        equipmentEvents[tab].add(data.eventId);
        const read = (async () => {
          const response = tab === 0
            ? await laboratory(request(`/api/laboratorios/${lab.id}`), { params: { id: String(lab.id) } })
            : await floors(request('/api/pisos'));
          assert.equal(response.status, 200);
          const body = await response.json();
          const snapshot = tab === 0 ? body.data : body.data.find((p: any) => p.id === floor.id).laboratorios[0];
          states[tab] = snapshot.layoutJson[0][0].equipo.estadoTecnico;
        })().catch(error => { errors.push(error); });
        pendingReads.add(read);
        void read.finally(() => pendingReads.delete(read));
      });
      client.subscribe(queryKeys.ticketsList(tenant.id), data => {
        if (data.frame?.type === 'TicketChanged') ticketEvents[tab].add(data.eventId);
      });
    }
    await until(() => connected.every(Boolean), 'ambas ventanas conectadas y suscritas');
    const itemId = String(ticket.itemsEquipo[0].id);
    for (const [action, expected] of [['start_repair', 'EN_REPARACION'], ['mark_resolved', 'REPARADO']]) {
      const response = await repairItem(request(`/api/tickets/items/${itemId}`, 'PATCH', {
        action, qrCode: equipment.codigoQR, notasTecnico: 'Reparación de prueba',
      }), { params: { id: itemId } });
      assert.equal(response.status, 200);
      await until(() => states.every(state => state === expected), expected);
    }
    assert.equal((await closeTicket(request(`/api/tickets/${ticket.id}/close`, 'POST'), {
      params: { id: String(ticket.id) },
    })).status, 200);
    await until(() => states.every(state => state === 'OK'), 'OK tras cierre');
    assert.equal((await equipmentStatus(request(`/api/equipos_api/${equipment.id}/status`, 'PATCH', {
      estadoTecnico: 'FALLA_REPORTADA',
    }), { params: { id: String(equipment.id) } })).status, 200);
    await until(() => states.every(state => state === 'FALLA_REPORTADA'), 'cambio técnico directo');
    await until(() => ticketEvents.every(events => events.size === 3), 'eventos de inicio, reparación y cierre');
    await until(() => desktopEvents.size === 4, 'Electron recibe todos los cambios de equipos del laboratorio');
    assert.deepEqual(errors, []);
    assert.deepEqual(equipmentEvents.map(events => events.size), [4, 4]);
    const created = await createTicket(new NextRequest('http://web.example.test/api/tickets', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${desktopSession.accessToken}`,
        'content-type': 'application/json',
        'Idempotency-Key': randomUUID(),
      },
      body: JSON.stringify({
        tipo: 'SOLICITUD', titulo: 'Solicitud nueva', descripcionGeneral: 'Instalar software',
        alcanceEspacioCompleto: true,
      }),
    }));
    assert.equal(created.status, 201);
    const newTicket = (await created.json()).data;
    await until(() => desktopCreatedTickets.has(String(newTicket.id)), 'ticket recién creado llega a Electron');

    const events = await prisma.domainEvent.findMany({
      where: { tenantId: tenant.id, aggregateType: 'EQUIPMENT', aggregateId: String(equipment.id) },
      include: { deliveries: true },
    });
    assert.equal(events.length, 4);
    for (const event of events) {
      assert.ok((event.queryKeys as string[]).includes(queryKeys.mapGlobal(tenant.id)));
      assert.ok((event.queryKeys as string[]).includes(queryKeys.labLayout(tenant.id, lab.id)));
      assert.ok(event.deliveries.some(delivery => delivery.destinationKey === `tenant:${tenant.id}:map`));
      assert.ok(event.deliveries.some(delivery => delivery.destinationKey === `tenant:${tenant.id}:lab:${lab.id}`));
    }
  } catch (error) {
    // Report safe counters, never child logs, credentials, tokens or payloads.
    const metrics = workerBase
      ? await fetch(`${workerBase}/metrics`, { signal: AbortSignal.timeout(1000) })
        .then(response => response.json()).catch(() => null)
      : null;
    const deliveries = tenantId
      ? await prisma.eventDelivery.groupBy({
        by: ['sink', 'status'],
        where: { tenantId },
        _count: true,
      }).catch(() => [])
      : [];
    t.diagnostic(JSON.stringify({
      workerExitCode: worker?.exitCode,
      dispatchDisabled,
      callbackErrors: errors.length,
      pendingReads: pendingReads.size,
      metrics: metrics && {
        accepted: metrics.accepted,
        emitted: metrics.emitted,
        dispatched: metrics.dispatched,
        dispatchRetries: metrics.dispatchRetries,
        dispatchDeadLetter: metrics.dispatchDeadLetter,
      },
      deliveries,
    }));
    throw error;
  } finally {
    clients.forEach(client => client.disconnect());
    sockets.forEach(socket => socket.disconnect());
    await Promise.allSettled([...pendingReads]);
    if (worker && worker.exitCode === null) {
      const exited = once(worker, 'exit');
      worker.kill('SIGTERM');
      await exited;
    }
    await prisma.$disconnect();
    if (workerDirectory) await rmdir(workerDirectory);
    Object.assign(globalThis, { window: oldWindow, document: oldDocument });
    if (oldUrl === undefined) delete process.env.NEXT_PUBLIC_WS_URL;
    else process.env.NEXT_PUBLIC_WS_URL = oldUrl;
    if (oldAuthSecret === undefined) delete process.env.NEXTAUTH_SECRET;
    else process.env.NEXTAUTH_SECRET = oldAuthSecret;
  }
});
