import assert from 'node:assert/strict';
import test from 'node:test';
import type { Socket } from 'socket.io-client';
import { createSocketProvider } from '../src/lib/realtime/providers/socket';
import { queryKeys } from '../src/lib/realtime/query-keys';

class MemoryStorage {
  private values = new Map<string, string>();
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.values.set(key, value); }
  removeItem(key: string) { this.values.delete(key); }
}

class TestSocket {
  handlers = new Map<string, (...args: any[]) => void>();
  subscriptions: { scopeType: string; resourceId?: string }[] = [];
  on(name: string, callback: (...args: any[]) => void) { this.handlers.set(name, callback); }
  receive(name: string, data?: unknown) { this.handlers.get(name)?.(data); }
  timeout() { return this; }
  emit(name: string, payload: any, ack: (...args: any[]) => void) {
    if (name !== 'scope.subscribe') return;
    this.subscriptions.push(payload);
    ack(null, {
      accepted: true,
      canonicalScope: `tenant:t1:${payload.scopeType}${payload.resourceId ? `:${payload.resourceId}` : ''}`,
    });
  }
  removeAllListeners() { this.handlers.clear(); }
  disconnect() {}
}

const flush = () => new Promise<void>(resolve => setImmediate(resolve));

function frame(id: string, type: 'EquipmentChanged' | 'TicketChanged', keys: string[]) {
  return JSON.stringify({
    schemaVersion: 1,
    eventId: id,
    type,
    aggregate: { type: type === 'EquipmentChanged' ? 'EQUIPMENT' : 'TICKET', id: '7', version: 1 },
    changeKinds: ['status'],
    queryKeys: keys,
    occurredAt: new Date().toISOString(),
  });
}

test('cada ventana invalida sus vistas aunque otra ya marcó el evento APPLIED', async () => {
  const oldWindow = globalThis.window;
  const oldDocument = globalThis.document;
  const oldUrl = process.env.NEXT_PUBLIC_WS_URL;
  // Dos pestañas del mismo origen comparten localStorage, pero sus callbacks
  // y sockets son independientes. No se dispara ningún evento de foco.
  Object.assign(globalThis, {
    window: { localStorage: new MemoryStorage(), addEventListener() {}, removeEventListener() {} },
    document: { addEventListener() {}, removeEventListener() {}, visibilityState: 'visible' },
  });
  process.env.NEXT_PUBLIC_WS_URL = 'http://socket.example.test';
  const sockets: TestSocket[] = [];
  const clients: ReturnType<typeof createSocketProvider>[] = [];
  const calls = [new Map<string, number>(), new Map<string, number>()];
  const channels = [
    queryKeys.mapGlobal('t1'), queryKeys.labLayout('t1', 4),
    queryKeys.equipmentList('t1'), queryKeys.ticketsList('t1'),
  ];
  try {
    for (let tab = 0; tab < 2; tab++) {
      const client = createSocketProvider({
        createSocket: (() => {
          const socket = new TestSocket();
          sockets.push(socket);
          return socket as unknown as Socket;
        }) as typeof import('socket.io-client').io,
        loadToken: async () => 'test-token',
        loadConfig: async () => ({
          schemaVersion: 1, configVersion: 1, mode: 'socket',
          effectiveAt: new Date(0).toISOString(), serverTime: new Date().toISOString(),
          maxAgeSeconds: 300, pollSeconds: 30,
        }),
      });
      clients.push(client);
      for (const channel of channels) {
        client.subscribe(channel, () => calls[tab].set(channel, (calls[tab].get(channel) ?? 0) + 1));
      }
    }
    await flush();
    assert.equal(sockets.length, 2);
    for (const socket of sockets) socket.receive('connect');
    await flush();
    for (const counts of calls) counts.clear(); // omitir el resync inicial
    for (const socket of sockets) {
      assert.deepEqual(new Set(socket.subscriptions.map(scope => scope.scopeType)), new Set(['map', 'lab', 'tickets']));
    }
    const equipmentEvent = frame('equipment-1', 'EquipmentChanged', channels.slice(0, 3));
    const ticketEvent = frame('ticket-1', 'TicketChanged', [channels[3]]);
    for (const socket of sockets) {
      socket.receive('domain.event', new TextEncoder().encode(equipmentEvent));
      socket.receive('domain.event', ticketEvent);
      // La entrega por varias rooms sigue deduplicándose dentro de cada tab.
      socket.receive('domain.event', equipmentEvent);
      socket.receive('domain.event', ticketEvent);
    }
    for (const counts of calls) {
      assert.deepEqual(channels.map(channel => counts.get(channel)), [1, 1, 1, 1]);
    }
  } finally {
    clients.forEach(client => client.disconnect());
    Object.assign(globalThis, { window: oldWindow, document: oldDocument });
    if (oldUrl === undefined) delete process.env.NEXT_PUBLIC_WS_URL;
    else process.env.NEXT_PUBLIC_WS_URL = oldUrl;
  }
});
