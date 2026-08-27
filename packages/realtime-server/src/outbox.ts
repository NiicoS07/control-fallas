import type { Prisma } from "@prisma/client";
import { AggregateType, DeliverySink, DomainEventType, EventActorKind } from "@prisma/client";

import { buildTenantRoom, type TenantRoom } from "./rooms";
import { deriveEventId } from "./uuid5";
import type { EventScope } from "./events";

export class TenantMismatchError extends Error {
  readonly code = "TENANT_MISMATCH";
  constructor(message: string) {
    super(message);
    this.name = "TenantMismatchError";
  }
}

export type FcmTarget = {
  /** PushDevice.id the delivery should be routed to. */
  pushDeviceId: string;
  /** The user the caller expects to still own this device; revalidated below. */
  expectedUserId: string;
  /** Hard delivery deadline. The worker expires the row instead of dispatching after this instant. */
  expiresAt: Date;
};

export type DomainEventDraft = {
  aggregateType: AggregateType;
  aggregateId: string;
  /**
   * The aggregate version *after* the CAS bump the caller already performed
   * on the aggregate's own row inside this same transaction. This module
   * does not own the aggregate tables (they differ per model), only the
   * event/outbox side of the same Serializable transaction.
   */
  aggregateVersion: number;
  type: DomainEventType;
  changeKinds: string[];
  /** Rooms the aggregate was visible in before the change (delete keeps these so existing subscribers learn the tombstone). */
  beforeScopes: EventScope[];
  /** Rooms the aggregate is visible in after the change. Delete uses []. */
  afterScopes: EventScope[];
  /** Fully tenant-prefixed query keys, e.g. `tenant:{tenantId}:tickets:list`. */
  queryKeys: string[];
  payload: unknown;
  fcmTargets?: FcmTarget[];
};

export type AppendDomainEventsInput = {
  tenantId: string;
  /** Idempotency/command id the events are derived from (drives eventId). */
  commandId: string;
  /** Shared by every event produced by this command. Defaults to a fresh UUID. */
  correlationId?: string;
  actor: { kind: EventActorKind; id: string; role?: string };
  occurredAt?: Date;
  events: DomainEventDraft[];
};

export type AppendedDomainEvent = {
  eventId: string;
  correlationId: string;
  aggregateType: AggregateType;
  aggregateId: string;
  aggregateVersion: number;
  deliveryCount: number;
};

function roomKey(room: TenantRoom): string {
  if (room.family === "subscribe") {
    return `subscribe:${room.scopeType}:${room.resourceId ?? ""}`;
  }
  if (room.roomType === "role") return `automatic:role:${room.role}`;
  return `automatic:identity:${room.principalType}:${room.principalId}`;
}

/**
 * Appends one or more DomainEvents (and materializes their deliveries) as
 * part of the caller's already-open Serializable transaction. Cardinality:
 * one call may append N events (one per semantic aggregate touched by the
 * mutation), sharing `correlationId` but each with its own `eventId`.
 *
 * Tenant-match is enforced for both sinks before any delivery row is
 * inserted:
 *  - Socket.IO: every scope is resolved through `buildTenantRoom(tenantId, ...)`,
 *    so the destinationKey is structurally tenant-prefixed and grammar-checked;
 *    there is no live socket registry to cross-check against yet (ticket 4).
 *  - FCM: each target PushDevice row is re-read inside this transaction and
 *    must match both `tenantId` and the caller's `expectedUserId`, or the
 *    whole transaction throws `TenantMismatchError` and nothing commits.
 */
export async function appendDomainEvents(
  tx: Prisma.TransactionClient,
  input: AppendDomainEventsInput,
): Promise<AppendedDomainEvent[]> {
  if (!input.tenantId) throw new TypeError("tenantId is required");
  if (!input.events.length) return [];

  const correlationId = input.correlationId ?? crypto.randomUUID();
  const occurredAt = input.occurredAt ?? new Date();
  const results: AppendedDomainEvent[] = [];

  for (let ordinal = 0; ordinal < input.events.length; ordinal += 1) {
    const draft = input.events[ordinal];
    const eventId = deriveEventId(input.commandId, ordinal);

    await tx.domainEvent.create({
      data: {
        eventId,
        tenantId: input.tenantId,
        correlationId,
        type: draft.type,
        aggregateType: draft.aggregateType,
        aggregateId: draft.aggregateId,
        aggregateVersion: draft.aggregateVersion,
        actorKind: input.actor.kind,
        actorId: input.actor.id,
        actorRole: input.actor.role,
        changeKinds: draft.changeKinds,
        beforeScopes: draft.beforeScopes as unknown as Prisma.InputJsonValue,
        afterScopes: draft.afterScopes as unknown as Prisma.InputJsonValue,
        queryKeys: draft.queryKeys,
        occurredAt,
        payload: draft.payload as Prisma.InputJsonValue,
      },
    });

    const orderingKey = `${draft.aggregateType}:${draft.aggregateId}`;
    const socketRoomsByKey = new Map<string, TenantRoom>();
    for (const room of [...draft.beforeScopes, ...draft.afterScopes]) {
      socketRoomsByKey.set(roomKey(room), room);
    }

    let deliveryCount = 0;
    for (const room of socketRoomsByKey.values()) {
      const destinationKey = buildTenantRoom(input.tenantId, room);
      await tx.eventDelivery.create({
        data: {
          eventId,
          tenantId: input.tenantId,
          sink: DeliverySink.SOCKET,
          destinationKey,
          orderingKey,
        },
      });
      deliveryCount += 1;
    }

    for (const target of draft.fcmTargets ?? []) {
      const device = await tx.pushDevice.findUnique({
        where: { id: target.pushDeviceId },
        include: { expectedUser: { select: { tenantId: true, activo: true, rol: true, authEpoch: true } } },
      });
      if (!device) {
        throw new TenantMismatchError(
          `PushDevice ${target.pushDeviceId} does not exist; refusing to materialize FCM delivery`,
        );
      }
      if (device.tenantId !== input.tenantId || device.expectedUserId !== target.expectedUserId) {
        throw new TenantMismatchError(
          `PushDevice ${target.pushDeviceId} tenant/user mismatch: expected tenant ${input.tenantId} user ${target.expectedUserId}, found tenant ${device.tenantId} user ${device.expectedUserId}`,
        );
      }
      // Audience eligibility is revalidated at the final materialization
      // boundary. A stale/expired device is simply not part of the audience;
      // tenant/owner mismatch above remains a hard transaction error.
      if (
        device.state !== "ACTIVE" ||
        device.leaseExpiresAt <= occurredAt ||
        !device.expectedUser.activo ||
        device.expectedUser.rol !== "SOPORTE_TECNICO" ||
        target.expiresAt <= occurredAt
      ) {
        continue;
      }
      const destinationKey = `tenant:${input.tenantId}:device:${device.id}`;
      await tx.eventDelivery.create({
        data: {
          eventId,
          tenantId: input.tenantId,
          sink: DeliverySink.FCM,
          destinationKey,
          orderingKey,
          pushDeviceId: device.id,
          pushExpectedUserId: device.expectedUserId,
          pushRegistrationGeneration: device.generation,
          pushAuthEpoch: device.expectedUser.authEpoch,
          expiresAt: target.expiresAt,
        },
      });
      deliveryCount += 1;
    }

    results.push({
      eventId,
      correlationId,
      aggregateType: draft.aggregateType,
      aggregateId: draft.aggregateId,
      aggregateVersion: draft.aggregateVersion,
      deliveryCount,
    });
  }

  return results;
}

export { AggregateType, DomainEventType, EventActorKind, DeliverySink };
