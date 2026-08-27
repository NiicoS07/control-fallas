#!/usr/bin/env node
import { io } from 'socket.io-client';
import { randomUUID } from 'node:crypto';

const baseUrl = new URL(process.env.ACCEPT_BASE_URL || '');
const websocketUrl = new URL(process.env.ACCEPT_WS_URL || '');
if (baseUrl.protocol !== 'https:' || websocketUrl.protocol !== 'wss:') throw new Error('HTTPS_WSS_REQUIRED');
if (baseUrl.host !== websocketUrl.host) throw new Error('PUBLIC_ORIGIN_HOST_MISMATCH');
const cases = [
  {
    actor: 'A', token: process.env.ACCEPT_TENANT_A_TOKEN, ownerToken: process.env.ACCEPT_TENANT_B_TOKEN,
    foreignEquipmentId: process.env.ACCEPT_TENANT_B_EQUIPMENT_ID,
    foreignTicketId: process.env.ACCEPT_TENANT_B_TICKET_ID,
    foreignTicketItemId: process.env.ACCEPT_TENANT_B_TICKET_ITEM_ID,
  },
  {
    actor: 'B', token: process.env.ACCEPT_TENANT_B_TOKEN, ownerToken: process.env.ACCEPT_TENANT_A_TOKEN,
    foreignEquipmentId: process.env.ACCEPT_TENANT_A_EQUIPMENT_ID,
    foreignTicketId: process.env.ACCEPT_TENANT_A_TICKET_ID,
    foreignTicketItemId: process.env.ACCEPT_TENANT_A_TICKET_ITEM_ID,
  },
];
for (const item of cases) {
  for (const fixture of ['token', 'foreignEquipmentId', 'foreignTicketId', 'foreignTicketItemId']) {
    if (!item[fixture]) throw new Error(`MISSING_CROSS_TENANT_FIXTURE:${item.actor}:${fixture}`);
  }
}

const evidence = [];

async function readEquipment(token, equipmentId) {
  const response = await fetch(new URL(`/api/equipos/${encodeURIComponent(equipmentId)}`, baseUrl), {
    headers: { authorization: `Bearer ${token}`, accept: 'application/json' }, redirect: 'error',
  });
  const body = await response.json().catch(() => null);
  return { response, body };
}

async function readTicket(token, ticketId) {
  const response = await fetch(new URL(`/api/tickets/${encodeURIComponent(ticketId)}`, baseUrl), {
    headers: { authorization: `Bearer ${token}`, accept: 'application/json' }, redirect: 'error',
  });
  const body = await response.json().catch(() => null);
  return { response, body };
}

async function assertSocketNotFound(item, resource, resourceId) {
  await new Promise((resolve, reject) => {
    const socket = io(websocketUrl.origin, { path: '/socket.io/', transports: ['websocket'], auth: { token: item.token }, reconnection: false });
    let settled = false;
    const finish = (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.removeAllListeners();
      socket.close();
      error ? reject(error) : resolve();
    };
    const timer = setTimeout(() => finish(new Error(`SOCKET_TIMEOUT:${item.actor}`)), 10_000);
    socket.once('connect_error', (error) => finish(error));
    socket.once('connect', () => socket.emit('scope.subscribe', {
      schemaVersion: 1, requestId: `cross-tenant-${resource}-${item.actor}`, scopeType: resource, resourceId: String(resourceId),
    }, (ack) => {
      if (ack?.accepted !== false || ack?.reason !== 'NOT_FOUND' || ack?.canonicalScope !== undefined) {
        finish(new Error(`SOCKET_CROSS_TENANT_LEAK:${resource}:${item.actor}`));
      } else {
        evidence.push({ actor: item.actor, resource, transport: 'WSS', accepted: false, reason: 'NOT_FOUND' });
        finish();
      }
    }));
  });
}

for (const item of cases) {
  const ownerBefore = await readEquipment(item.ownerToken, item.foreignEquipmentId);
  if (!ownerBefore.response.ok || !ownerBefore.body?.data) throw new Error(`OWNER_BASELINE_UNAVAILABLE:${item.actor}`);
  const baseline = JSON.stringify(ownerBefore.body.data);

  const { response, body } = await readEquipment(item.token, item.foreignEquipmentId);
  const code = body?.error?.code || body?.code;
  if (response.status !== 404 || !['NOT_FOUND', 'EQUIPO_NO_ENCONTRADO'].includes(code)) {
    throw new Error(`REST_CROSS_TENANT_LEAK:${item.actor}:${response.status}`);
  }
  evidence.push({ actor: item.actor, resource: 'equipment', transport: 'REST', status: 404, code });

  const mutation = await fetch(new URL(`/api/equipos/${encodeURIComponent(item.foreignEquipmentId)}`, baseUrl), {
    method: 'PUT', redirect: 'error', body: JSON.stringify({ descripcion: `cross-tenant-probe-${item.actor}` }),
    headers: {
      authorization: `Bearer ${item.token}`, accept: 'application/json', 'content-type': 'application/json',
      'idempotency-key': randomUUID(),
    },
  });
  const mutationBody = await mutation.json().catch(() => null);
  const mutationCode = mutationBody?.error?.code || mutationBody?.code;
  if (mutation.status !== 404 || mutationCode !== 'NOT_FOUND') throw new Error(`MUTATION_CROSS_TENANT_LEAK:${item.actor}:${mutation.status}`);

  const ownerAfter = await readEquipment(item.ownerToken, item.foreignEquipmentId);
  if (!ownerAfter.response.ok || JSON.stringify(ownerAfter.body?.data) !== baseline) throw new Error(`CROSS_TENANT_RESOURCE_CHANGED:${item.actor}`);
  evidence.push({ actor: item.actor, resource: 'equipment', transport: 'REST_MUTATION', status: 404, code: mutationCode, ownerStateUnchanged: true });

  await assertSocketNotFound(item, 'equipment', item.foreignEquipmentId);

  // A ticket GET includes its items, so this is the owner baseline for both
  // ticket and ticket-item data before the foreign item command is attempted.
  const ticketOwnerBefore = await readTicket(item.ownerToken, item.foreignTicketId);
  if (!ticketOwnerBefore.response.ok || !ticketOwnerBefore.body?.data) throw new Error(`TICKET_OWNER_BASELINE_UNAVAILABLE:${item.actor}`);
  const ticketBaseline = JSON.stringify(ticketOwnerBefore.body.data);

  const foreignTicket = await readTicket(item.token, item.foreignTicketId);
  const ticketCode = foreignTicket.body?.error?.code || foreignTicket.body?.code;
  if (foreignTicket.response.status !== 404 || ticketCode !== 'NOT_FOUND') {
    throw new Error(`TICKET_REST_CROSS_TENANT_LEAK:${item.actor}:${foreignTicket.response.status}`);
  }
  evidence.push({ actor: item.actor, resource: 'ticket', transport: 'REST', status: 404, code: ticketCode });

  // The only ticket-item endpoint is a command endpoint. `start_repair` is
  // syntactically valid; tenant authorization happens before QR/state checks,
  // so a foreign item must be indistinguishable from a missing item.
  const foreignItemMutation = await fetch(new URL(`/api/tickets/items/${encodeURIComponent(item.foreignTicketItemId)}`, baseUrl), {
    method: 'PATCH', redirect: 'error', body: JSON.stringify({ action: 'start_repair', qrCode: 'cross-tenant-probe' }),
    headers: {
      authorization: `Bearer ${item.token}`, accept: 'application/json', 'content-type': 'application/json',
      'idempotency-key': randomUUID(),
    },
  });
  const foreignItemBody = await foreignItemMutation.json().catch(() => null);
  const itemCode = foreignItemBody?.error?.code || foreignItemBody?.code;
  if (foreignItemMutation.status !== 404 || itemCode !== 'NOT_FOUND') {
    throw new Error(`TICKET_ITEM_MUTATION_CROSS_TENANT_LEAK:${item.actor}:${foreignItemMutation.status}`);
  }
  const ticketOwnerAfter = await readTicket(item.ownerToken, item.foreignTicketId);
  if (!ticketOwnerAfter.response.ok || JSON.stringify(ticketOwnerAfter.body?.data) !== ticketBaseline) {
    throw new Error(`CROSS_TENANT_TICKET_RESOURCE_CHANGED:${item.actor}`);
  }
  evidence.push({ actor: item.actor, resource: 'ticket-item', transport: 'REST_MUTATION', status: 404, code: itemCode, ownerStateUnchanged: true });

  // TicketItemChanged events are addressed to the owning ticket scope (see
  // ticketItemQueryKeys/ticketScopes), rather than to a separate item room.
  await assertSocketNotFound(item, 'ticket', item.foreignTicketId);
}

process.stdout.write(`${JSON.stringify({ status: 'pass', crossTenantLeakCount: 0, evidence })}\n`);
