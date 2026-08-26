import type { AggregateType, DomainEventType } from "@prisma/client";

import type { TenantRoom } from "./rooms";

/**
 * `EventScope` is exactly a `TenantRoom` descriptor (see rooms.ts): the same
 * two closed families (subscribe / automatic) double as before/after scopes
 * on a DomainEvent. This keeps a single canonical vocabulary for "who should
 * hear about this change" between Socket.IO subscribe policy and outbox
 * materialization, per the plan's rooms/scopes grammar.
 */
export type EventScope = TenantRoom;

/**
 * The public EventFrame contract, frozen by runtime-protocol and the
 * multi-tenancy decision log: it NEVER carries tenantId. Isolation lives
 * exclusively in destinationKey/routing, never in the frame itself.
 */
export type EventFrameV1 = {
  schemaVersion: 1;
  eventId: string;
  type: DomainEventType;
  aggregate: { type: AggregateType; id: string; version: number };
  changeKinds: string[];
  queryKeys: string[];
  occurredAt: string;
};

export function buildEventFrame(input: {
  eventId: string;
  type: DomainEventType;
  aggregateType: AggregateType;
  aggregateId: string;
  aggregateVersion: number;
  changeKinds: string[];
  queryKeys: string[];
  occurredAt: Date;
}): EventFrameV1 {
  return {
    schemaVersion: 1,
    eventId: input.eventId,
    type: input.type,
    aggregate: {
      type: input.aggregateType,
      id: input.aggregateId,
      version: input.aggregateVersion,
    },
    changeKinds: input.changeKinds,
    queryKeys: input.queryKeys,
    occurredAt: input.occurredAt.toISOString(),
  };
}
