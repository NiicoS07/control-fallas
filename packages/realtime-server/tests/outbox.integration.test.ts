import assert from "node:assert/strict";
import test from "node:test";

import {
  AggregateType,
  DeliveryStatus,
  DomainEventType,
  EstadoTicket,
  EventActorKind,
  PrismaClient,
  RolUsuario,
} from "@prisma/client";

import { appendDomainEvents, TenantMismatchError } from "../src/outbox";
import { claimNextDeliveries, markDelivered, markFailed } from "../src/delivery-worker";

const prisma = new PrismaClient();

async function makeTenant(suffix: string) {
  return prisma.tenant.create({ data: { slug: `outbox-${suffix}`, nombre: `Outbox ${suffix}` } });
}

async function makeTicket(tenantId: string, suffix: string) {
  return prisma.ticket.create({
    data: { tenantId, titulo: `Ticket ${suffix}`, estado: EstadoTicket.PENDIENTE },
  });
}

test("appendDomainEvents commits event + deliveries atomically with the aggregate mutation", async () => {
  const suffix = `${Date.now()}-${process.pid}-atomic`;
  const tenant = await makeTenant(suffix);
  const ticket = await makeTicket(tenant.id, suffix);

  await prisma.$transaction(async (tx) => {
    await tx.ticket.updateMany({
      where: { tenantId: tenant.id, id: ticket.id, version: 1 },
      data: { version: 2, titulo: "Updated" },
    });
    await appendDomainEvents(tx, {
      tenantId: tenant.id,
      commandId: `cmd-${suffix}`,
      actor: { kind: EventActorKind.USER, id: "u1" },
      events: [
        {
          aggregateType: AggregateType.TICKET,
          aggregateId: String(ticket.id),
          aggregateVersion: 2,
          type: DomainEventType.TicketChanged,
          changeKinds: ["UPDATED"],
          beforeScopes: [{ family: "subscribe", scopeType: "tickets" }],
          afterScopes: [{ family: "subscribe", scopeType: "tickets" }],
          queryKeys: [`tenant:${tenant.id}:tickets:list`],
          payload: { titulo: "Updated" },
        },
      ],
    });
  });

  const event = await prisma.domainEvent.findFirst({ where: { tenantId: tenant.id } });
  assert.ok(event);
  assert.equal(event?.aggregateVersion, 2);
  const deliveries = await prisma.eventDelivery.findMany({ where: { eventId: event!.eventId } });
  assert.equal(deliveries.length, 1);
  assert.equal(deliveries[0].destinationKey, `tenant:${tenant.id}:tickets`);
});

test("a thrown error inside the transaction rolls back the aggregate, event and deliveries together", async () => {
  const suffix = `${Date.now()}-${process.pid}-rollback`;
  const tenant = await makeTenant(suffix);
  const ticket = await makeTicket(tenant.id, suffix);

  await assert.rejects(
    prisma.$transaction(async (tx) => {
      await tx.ticket.updateMany({
        where: { tenantId: tenant.id, id: ticket.id, version: 1 },
        data: { version: 2 },
      });
      await appendDomainEvents(tx, {
        tenantId: tenant.id,
        commandId: `cmd-${suffix}`,
        actor: { kind: EventActorKind.USER, id: "u1" },
        events: [
          {
            aggregateType: AggregateType.TICKET,
            aggregateId: String(ticket.id),
            aggregateVersion: 2,
            type: DomainEventType.TicketChanged,
            changeKinds: ["UPDATED"],
            beforeScopes: [],
            afterScopes: [{ family: "subscribe", scopeType: "tickets" }],
            queryKeys: [`tenant:${tenant.id}:tickets:list`],
            payload: {},
          },
        ],
      });
      throw new Error("boom");
    }),
    /boom/,
  );

  const reread = await prisma.ticket.findUniqueOrThrow({ where: { id: ticket.id } });
  assert.equal(reread.version, 1);
  const events = await prisma.domainEvent.findMany({ where: { tenantId: tenant.id } });
  assert.equal(events.length, 0);
});

test("concurrent CAS updates on the same aggregate version: only one wins, no duplicate event", async () => {
  const suffix = `${Date.now()}-${process.pid}-concurrency`;
  const tenant = await makeTenant(suffix);
  const ticket = await makeTicket(tenant.id, suffix);

  const attempt = () =>
    prisma.$transaction(
      async (tx) => {
        const updated = await tx.ticket.updateMany({
          where: { tenantId: tenant.id, id: ticket.id, version: 1 },
          data: { version: 2 },
        });
        if (updated.count === 0) throw new Error("CAS_CONFLICT");
        await appendDomainEvents(tx, {
          tenantId: tenant.id,
          commandId: `cmd-${suffix}`,
          actor: { kind: EventActorKind.USER, id: "u1" },
          events: [
            {
              aggregateType: AggregateType.TICKET,
              aggregateId: String(ticket.id),
              aggregateVersion: 2,
              type: DomainEventType.TicketChanged,
              changeKinds: ["UPDATED"],
              beforeScopes: [],
              afterScopes: [{ family: "subscribe", scopeType: "tickets" }],
              queryKeys: [`tenant:${tenant.id}:tickets:list`],
              payload: {},
            },
          ],
        });
      },
      { isolationLevel: "Serializable" },
    );

  const results = await Promise.allSettled([attempt(), attempt()]);
  const fulfilled = results.filter((r) => r.status === "fulfilled");
  const rejected = results.filter((r) => r.status === "rejected");
  assert.equal(fulfilled.length, 1);
  assert.equal(rejected.length, 1);

  const events = await prisma.domainEvent.findMany({ where: { tenantId: tenant.id } });
  assert.equal(events.length, 1);
});

test("outbox unique constraint prevents duplicate (tenantId,aggregateType,aggregateId,aggregateVersion)", async () => {
  const suffix = `${Date.now()}-${process.pid}-dedupe-event`;
  const tenant = await makeTenant(suffix);

  const draft = {
    aggregateType: AggregateType.TICKET,
    aggregateId: "999",
    aggregateVersion: 1,
    type: DomainEventType.TicketChanged,
    changeKinds: ["CREATED"],
    beforeScopes: [],
    afterScopes: [{ family: "subscribe" as const, scopeType: "tickets" as const }],
    queryKeys: [`tenant:${tenant.id}:tickets:list`],
    payload: {},
  };

  await prisma.$transaction((tx) =>
    appendDomainEvents(tx, {
      tenantId: tenant.id,
      commandId: `cmd-a-${suffix}`,
      actor: { kind: EventActorKind.USER, id: "u1" },
      events: [draft],
    }),
  );

  await assert.rejects(
    prisma.$transaction((tx) =>
      appendDomainEvents(tx, {
        tenantId: tenant.id,
        commandId: `cmd-b-${suffix}`,
        actor: { kind: EventActorKind.USER, id: "u1" },
        events: [draft],
      }),
    ),
  );
});

test("two tenants never collide on the same outbox unique key", async () => {
  const suffix = `${Date.now()}-${process.pid}-tenant-outbox`;
  const tenantA = await makeTenant(`${suffix}-a`);
  const tenantB = await makeTenant(`${suffix}-b`);

  const draftFor = (tenantId: string) => ({
    aggregateType: AggregateType.TICKET,
    aggregateId: "1",
    aggregateVersion: 1,
    type: DomainEventType.TicketChanged,
    changeKinds: ["CREATED"],
    beforeScopes: [],
    afterScopes: [{ family: "subscribe" as const, scopeType: "tickets" as const }],
    queryKeys: [`tenant:${tenantId}:tickets:list`],
    payload: {},
  });

  await prisma.$transaction((tx) =>
    appendDomainEvents(tx, {
      tenantId: tenantA.id,
      commandId: `cmd-a-${suffix}`,
      actor: { kind: EventActorKind.USER, id: "u1" },
      events: [draftFor(tenantA.id)],
    }),
  );
  await prisma.$transaction((tx) =>
    appendDomainEvents(tx, {
      tenantId: tenantB.id,
      commandId: `cmd-b-${suffix}`,
      actor: { kind: EventActorKind.USER, id: "u1" },
      events: [draftFor(tenantB.id)],
    }),
  );

  const eventsA = await prisma.domainEvent.findMany({ where: { tenantId: tenantA.id } });
  const eventsB = await prisma.domainEvent.findMany({ where: { tenantId: tenantB.id } });
  assert.equal(eventsA.length, 1);
  assert.equal(eventsB.length, 1);
  assert.notEqual(eventsA[0].eventId, eventsB[0].eventId);
});

test("a multi-aggregate command produces N events sharing correlationId with distinct eventIds", async () => {
  const suffix = `${Date.now()}-${process.pid}-multi`;
  const tenant = await makeTenant(suffix);
  const ticket = await makeTicket(tenant.id, suffix);

  const results = await prisma.$transaction((tx) =>
    appendDomainEvents(tx, {
      tenantId: tenant.id,
      commandId: `cmd-${suffix}`,
      actor: { kind: EventActorKind.USER, id: "u1" },
      events: [
        {
          aggregateType: AggregateType.TICKET,
          aggregateId: String(ticket.id),
          aggregateVersion: 1,
          type: DomainEventType.TicketChanged,
          changeKinds: ["COMMENTED"],
          beforeScopes: [],
          afterScopes: [{ family: "subscribe", scopeType: "ticket", resourceId: String(ticket.id) }],
          queryKeys: [`tenant:${tenant.id}:ticket:${ticket.id}`],
          payload: {},
        },
        {
          aggregateType: AggregateType.EQUIPMENT,
          aggregateId: "42",
          aggregateVersion: 1,
          type: DomainEventType.EquipmentChanged,
          changeKinds: ["STATE_CHANGED"],
          beforeScopes: [],
          afterScopes: [{ family: "subscribe", scopeType: "equipment", resourceId: "42" }],
          queryKeys: [`tenant:${tenant.id}:equipment:42`],
          payload: {},
        },
      ],
    }),
  );

  assert.equal(results.length, 2);
  assert.equal(results[0].correlationId, results[1].correlationId);
  assert.notEqual(results[0].eventId, results[1].eventId);
});

test("delete emits a tombstone with afterScopes=[] but still delivers to beforeScopes", async () => {
  const suffix = `${Date.now()}-${process.pid}-tombstone`;
  const tenant = await makeTenant(suffix);
  const ticket = await makeTicket(tenant.id, suffix);

  const [result] = await prisma.$transaction((tx) =>
    appendDomainEvents(tx, {
      tenantId: tenant.id,
      commandId: `cmd-${suffix}`,
      actor: { kind: EventActorKind.USER, id: "u1" },
      events: [
        {
          aggregateType: AggregateType.TICKET,
          aggregateId: String(ticket.id),
          aggregateVersion: 2,
          type: DomainEventType.TicketChanged,
          changeKinds: ["DELETED"],
          beforeScopes: [{ family: "subscribe", scopeType: "ticket", resourceId: String(ticket.id) }],
          afterScopes: [],
          queryKeys: [`tenant:${tenant.id}:ticket:${ticket.id}`],
          payload: {},
        },
      ],
    }),
  );

  assert.equal(result.deliveryCount, 1);
  const deliveries = await prisma.eventDelivery.findMany({ where: { eventId: result.eventId } });
  assert.equal(deliveries[0].destinationKey, `tenant:${tenant.id}:ticket:${ticket.id}`);
});

test("FCM delivery to a device of another tenant is rejected inside the same transaction", async () => {
  const suffix = `${Date.now()}-${process.pid}-fcm-cross`;
  const tenantA = await makeTenant(`${suffix}-a`);
  const tenantB = await makeTenant(`${suffix}-b`);

  const userB = await prisma.usuario.create({
    data: {
      tenantId: tenantB.id,
      email: `soporte-${suffix}@example.test`,
      rol: RolUsuario.SOPORTE_TECNICO,
      nombre: "Soporte",
      rut: `RUT-${suffix}`,
      telefono: "000",
    },
  });
  const deviceB = await prisma.pushDevice.create({
    data: {
      tenantId: tenantB.id,
      installationId: `install-${suffix}`,
      expectedUserId: userB.id,
      platform: "android",
      appVersion: "test",
      tokenCiphertext: "cipher",
      tokenFingerprint: `fp-${suffix}`,
      leaseExpiresAt: new Date(Date.now() + 86_400_000),
    },
  });

  const ticket = await makeTicket(tenantA.id, suffix);

  await assert.rejects(
    prisma.$transaction((tx) =>
      appendDomainEvents(tx, {
        tenantId: tenantA.id,
        commandId: `cmd-${suffix}`,
        actor: { kind: EventActorKind.USER, id: "u1" },
        events: [
          {
            aggregateType: AggregateType.TICKET,
            aggregateId: String(ticket.id),
            aggregateVersion: 1,
            type: DomainEventType.TicketChanged,
            changeKinds: ["CREATED"],
            beforeScopes: [],
            afterScopes: [],
            queryKeys: [`tenant:${tenantA.id}:ticket:${ticket.id}`],
            payload: {},
            fcmTargets: [{ pushDeviceId: deviceB.id, expectedUserId: userB.id, expiresAt: new Date(Date.now() + 15 * 60_000) }],
          },
        ],
      }),
    ),
    (error: unknown) => error instanceof TenantMismatchError,
  );

  const events = await prisma.domainEvent.findMany({ where: { tenantId: tenantA.id } });
  assert.equal(events.length, 0);
});

test("FCM delivery succeeds when device tenant/user match, one delivery per PushDevice", async () => {
  const suffix = `${Date.now()}-${process.pid}-fcm-match`;
  const tenant = await makeTenant(suffix);
  const user = await prisma.usuario.create({
    data: {
      tenantId: tenant.id,
      email: `soporte-${suffix}@example.test`,
      rol: RolUsuario.SOPORTE_TECNICO,
      nombre: "Soporte",
      rut: `RUT-${suffix}`,
      telefono: "000",
    },
  });
  const device = await prisma.pushDevice.create({
    data: {
      tenantId: tenant.id,
      installationId: `install-${suffix}`,
      expectedUserId: user.id,
      platform: "android",
      appVersion: "test",
      tokenCiphertext: "cipher",
      tokenFingerprint: `fp-${suffix}`,
      leaseExpiresAt: new Date(Date.now() + 86_400_000),
    },
  });
  const ticket = await makeTicket(tenant.id, suffix);

  const [result] = await prisma.$transaction((tx) =>
    appendDomainEvents(tx, {
      tenantId: tenant.id,
      commandId: `cmd-${suffix}`,
      actor: { kind: EventActorKind.USER, id: "u1" },
      events: [
        {
          aggregateType: AggregateType.TICKET,
          aggregateId: String(ticket.id),
          aggregateVersion: 1,
          type: DomainEventType.TicketChanged,
          changeKinds: ["CREATED"],
          beforeScopes: [],
          afterScopes: [],
          queryKeys: [`tenant:${tenant.id}:ticket:${ticket.id}`],
          payload: {},
          fcmTargets: [{ pushDeviceId: device.id, expectedUserId: user.id, expiresAt: new Date(Date.now() + 15 * 60_000) }],
        },
      ],
    }),
  );

  const deliveries = await prisma.eventDelivery.findMany({ where: { eventId: result.eventId } });
  assert.equal(deliveries.length, 1);
  assert.equal(deliveries[0].sink, "FCM");
  assert.equal(deliveries[0].destinationKey, `tenant:${tenant.id}:device:${device.id}`);
});

test("delivery unique (eventId,sink,destinationKey) dedupes overlapping before/after scopes into one row", async () => {
  const suffix = `${Date.now()}-${process.pid}-dedupe-delivery`;
  const tenant = await makeTenant(suffix);
  const ticket = await makeTicket(tenant.id, suffix);

  const [result] = await prisma.$transaction((tx) =>
    appendDomainEvents(tx, {
      tenantId: tenant.id,
      commandId: `cmd-${suffix}`,
      actor: { kind: EventActorKind.USER, id: "u1" },
      events: [
        {
          aggregateType: AggregateType.TICKET,
          aggregateId: String(ticket.id),
          aggregateVersion: 1,
          type: DomainEventType.TicketChanged,
          changeKinds: ["UPDATED"],
          beforeScopes: [{ family: "subscribe", scopeType: "tickets" }],
          afterScopes: [{ family: "subscribe", scopeType: "tickets" }],
          queryKeys: [`tenant:${tenant.id}:tickets:list`],
          payload: {},
        },
      ],
    }),
  );

  assert.equal(result.deliveryCount, 1);
});

test("FIFO claim never returns a later aggregateVersion before an earlier one for the same destination", async () => {
  const suffix = `${Date.now()}-${process.pid}-fifo`;
  const tenant = await makeTenant(suffix);
  const ticket = await makeTicket(tenant.id, suffix);
  const room = { family: "subscribe" as const, scopeType: "ticket" as const, resourceId: String(ticket.id) };

  for (const version of [1, 2, 3]) {
    await prisma.$transaction((tx) =>
      appendDomainEvents(tx, {
        tenantId: tenant.id,
        commandId: `cmd-${suffix}-${version}`,
        actor: { kind: EventActorKind.USER, id: "u1" },
        events: [
          {
            aggregateType: AggregateType.TICKET,
            aggregateId: String(ticket.id),
            aggregateVersion: version,
            type: DomainEventType.TicketChanged,
            changeKinds: ["UPDATED"],
            beforeScopes: [],
            afterScopes: [room],
            queryKeys: [`tenant:${tenant.id}:ticket:${ticket.id}`],
            payload: {},
          },
        ],
      }),
    );
  }

  const leaseOwner = `worker-${suffix}`;
  const firstBatch = await claimNextDeliveries(prisma, { leaseOwner, batchSize: 10, tenantId: tenant.id });
  const ours = firstBatch.filter((d) => d.tenantId === tenant.id);
  assert.equal(ours.length, 1, "only the lowest version for this destination should be claimable");

  const claimedEvent = await prisma.domainEvent.findUniqueOrThrow({ where: { eventId: ours[0].eventId } });
  assert.equal(claimedEvent.aggregateVersion, 1);

  // While version 1 is still PROCESSING, version 2/3 must remain unclaimable.
  const secondAttempt = await claimNextDeliveries(prisma, { leaseOwner: `${leaseOwner}-2`, batchSize: 10, tenantId: tenant.id });
  assert.equal(secondAttempt.filter((d) => d.tenantId === tenant.id).length, 0);

  const delivered = await markDelivered(prisma, ours[0].id, leaseOwner);
  assert.ok(delivered);

  const thirdAttempt = await claimNextDeliveries(prisma, { leaseOwner: `${leaseOwner}-3`, batchSize: 10, tenantId: tenant.id });
  const next = thirdAttempt.filter((d) => d.tenantId === tenant.id);
  assert.equal(next.length, 1);
  const nextEvent = await prisma.domainEvent.findUniqueOrThrow({ where: { eventId: next[0].eventId } });
  assert.equal(nextEvent.aggregateVersion, 2);
});

test("claim honors running=false and leaves backlog materialized untouched", async () => {
  const suffix = `${Date.now()}-${process.pid}-paused`;
  const tenant = await makeTenant(suffix);
  const ticket = await makeTicket(tenant.id, suffix);

  await prisma.$transaction((tx) =>
    appendDomainEvents(tx, {
      tenantId: tenant.id,
      commandId: `cmd-${suffix}`,
      actor: { kind: EventActorKind.USER, id: "u1" },
      events: [
        {
          aggregateType: AggregateType.TICKET,
          aggregateId: String(ticket.id),
          aggregateVersion: 1,
          type: DomainEventType.TicketChanged,
          changeKinds: ["CREATED"],
          beforeScopes: [],
          afterScopes: [{ family: "subscribe", scopeType: "tickets" }],
          queryKeys: [`tenant:${tenant.id}:tickets:list`],
          payload: {},
        },
      ],
    }),
  );

  const claimed = await claimNextDeliveries(prisma, { leaseOwner: "paused-worker", running: false });
  assert.equal(claimed.length, 0);

  const backlog = await prisma.eventDelivery.findMany({ where: { tenantId: tenant.id } });
  assert.equal(backlog.length, 1);
  assert.equal(backlog[0].status, DeliveryStatus.PENDING);
});

test("markFailed retries with backoff then reaches DEAD_LETTER after max attempts", async () => {
  const suffix = `${Date.now()}-${process.pid}-deadletter`;
  const tenant = await makeTenant(suffix);
  const ticket = await makeTicket(tenant.id, suffix);

  await prisma.$transaction((tx) =>
    appendDomainEvents(tx, {
      tenantId: tenant.id,
      commandId: `cmd-${suffix}`,
      actor: { kind: EventActorKind.USER, id: "u1" },
      events: [
        {
          aggregateType: AggregateType.TICKET,
          aggregateId: String(ticket.id),
          aggregateVersion: 1,
          type: DomainEventType.TicketChanged,
          changeKinds: ["CREATED"],
          beforeScopes: [],
          afterScopes: [{ family: "subscribe", scopeType: "tickets" }],
          queryKeys: [`tenant:${tenant.id}:tickets:list`],
          payload: {},
        },
      ],
    }),
  );

  const leaseOwner = `worker-${suffix}`;
  const maxAttempts = 2;
  let outcome: string | undefined;
  for (let i = 0; i < maxAttempts + 1; i += 1) {
    const [claimed] = await claimNextDeliveries(prisma, { leaseOwner, batchSize: 1, tenantId: tenant.id });
    assert.ok(claimed, `expected a claimable delivery on iteration ${i}`);
    outcome = await markFailed(prisma, claimed.id, leaseOwner, "boom", { maxAttempts, backoffBaseMs: 1 });
    if (outcome === "DEAD_LETTER") break;
    // availableAt backoff is tiny (1ms base) but still in the future; wait it out.
    await new Promise((resolve) => setTimeout(resolve, 20));
  }

  assert.equal(outcome, "DEAD_LETTER");
  const finalRow = await prisma.eventDelivery.findFirstOrThrow({ where: { tenantId: tenant.id } });
  assert.equal(finalRow.status, DeliveryStatus.DEAD_LETTER);
});

test("DEAD_LETTER blocks the entire group: a later version stays unclaimable while v1 is dead-lettered", async () => {
  const suffix = `${Date.now()}-${process.pid}-deadletter-blocks-group`;
  const tenant = await makeTenant(suffix);
  const ticket = await makeTicket(tenant.id, suffix);
  const room = { family: "subscribe" as const, scopeType: "ticket" as const, resourceId: String(ticket.id) };

  for (const version of [1, 2]) {
    await prisma.$transaction((tx) =>
      appendDomainEvents(tx, {
        tenantId: tenant.id,
        commandId: `cmd-${suffix}-${version}`,
        actor: { kind: EventActorKind.USER, id: "u1" },
        events: [
          {
            aggregateType: AggregateType.TICKET,
            aggregateId: String(ticket.id),
            aggregateVersion: version,
            type: DomainEventType.TicketChanged,
            changeKinds: ["UPDATED"],
            beforeScopes: [],
            afterScopes: [room],
            queryKeys: [`tenant:${tenant.id}:ticket:${ticket.id}`],
            payload: {},
          },
        ],
      }),
    );
  }

  const leaseOwner = `worker-${suffix}`;

  // Claim and dead-letter v1 (maxAttempts=1 -> the first failure is terminal).
  const [claimedV1] = await claimNextDeliveries(prisma, { leaseOwner, batchSize: 10, tenantId: tenant.id });
  assert.ok(claimedV1, "expected v1 to be claimable first");
  const v1Event = await prisma.domainEvent.findUniqueOrThrow({ where: { eventId: claimedV1.eventId } });
  assert.equal(v1Event.aggregateVersion, 1);

  const outcome = await markFailed(prisma, claimedV1.id, leaseOwner, "boom", { maxAttempts: 1 });
  assert.equal(outcome, "DEAD_LETTER");

  // v2 must remain unclaimable: dead-letter blocks the whole (sink,destinationKey,orderingKey) group.
  const secondAttempt = await claimNextDeliveries(prisma, { leaseOwner: `${leaseOwner}-2`, batchSize: 10, tenantId: tenant.id });
  assert.equal(
    secondAttempt.filter((d) => d.tenantId === tenant.id).length,
    0,
    "v2 should not be claimable while v1 is DEAD_LETTER for the same group",
  );
});

test("claim terminally expires a delivery whose persisted deadline elapsed", async () => {
  const suffix = `${Date.now()}-${process.pid}-delivery-expiry`;
  const tenant = await makeTenant(suffix);
  const ticket = await makeTicket(tenant.id, suffix);
  await prisma.$transaction((tx) => appendDomainEvents(tx, {
    tenantId: tenant.id,
    commandId: `cmd-${suffix}`,
    actor: { kind: EventActorKind.USER, id: "u1" },
    events: [{
      aggregateType: AggregateType.TICKET,
      aggregateId: String(ticket.id),
      aggregateVersion: 1,
      type: DomainEventType.TicketChanged,
      changeKinds: ["CREATED"],
      beforeScopes: [],
      afterScopes: [{ family: "subscribe", scopeType: "tickets" }],
      queryKeys: [`tenant:${tenant.id}:tickets:list`],
      payload: {},
    }],
  }));
  const delivery = await prisma.eventDelivery.findFirstOrThrow({ where: { tenantId: tenant.id } });
  await prisma.eventDelivery.update({ where: { id: delivery.id }, data: { expiresAt: new Date(Date.now() - 1_000) } });

  const claimed = await claimNextDeliveries(prisma, { tenantId: tenant.id, leaseOwner: `worker-${suffix}` });
  assert.equal(claimed.length, 0);
  const expired = await prisma.eventDelivery.findUniqueOrThrow({ where: { id: delivery.id } });
  assert.equal(expired.status, DeliveryStatus.FAILED);
  assert.equal(expired.lastError, "DELIVERY_EXPIRED");
  assert.equal(expired.leaseOwner, null);
});
