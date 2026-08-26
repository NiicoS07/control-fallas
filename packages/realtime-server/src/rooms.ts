const TOKEN_SEGMENT = /^[A-Za-z0-9_-]+$/;

const SUBSCRIBE_GLOBAL_SCOPES = new Set(["tickets", "map"]);
const SUBSCRIBE_RESOURCE_SCOPES = new Set([
  "ticket",
  "equipment",
  "lab",
  "classroom",
  "floor",
]);

export type SubscribeRoom = {
  family: "subscribe";
  scopeType: "tickets" | "map" | "ticket" | "equipment" | "lab" | "classroom" | "floor";
  resourceId?: string;
};

export type AutomaticRoom =
  | { family: "automatic"; roomType: "role"; role: "admin" | "support" }
  | { family: "automatic"; roomType: "identity"; principalType: "user" | "credential"; principalId: string };

export type TenantRoom = SubscribeRoom | AutomaticRoom;

function assertSegment(value: unknown, label: string): asserts value is string {
  if (typeof value !== "string" || !TOKEN_SEGMENT.test(value)) {
    throw new TypeError(`${label} must be a non-empty canonical room segment`);
  }
}

export function buildTenantRoom(tenantId: string, room: TenantRoom): string {
  assertSegment(tenantId, "tenantId");

  if (!room || typeof room !== "object") {
    throw new TypeError("room descriptor is required");
  }

  if (room.family === "subscribe") {
    if (SUBSCRIBE_GLOBAL_SCOPES.has(room.scopeType)) {
      if (room.resourceId !== undefined) {
        throw new TypeError(`${room.scopeType} does not accept resourceId`);
      }
      return `tenant:${tenantId}:${room.scopeType}`;
    }

    if (SUBSCRIBE_RESOURCE_SCOPES.has(room.scopeType)) {
      assertSegment(room.resourceId, "resourceId");
      return `tenant:${tenantId}:${room.scopeType}:${room.resourceId}`;
    }

    throw new TypeError("unknown subscribe scopeType");
  }

  if (room.family === "automatic") {
    if (room.roomType === "role") {
      if (room.role !== "admin" && room.role !== "support") {
        throw new TypeError("unknown automatic role room");
      }
      return `tenant:${tenantId}:role:${room.role}`;
    }

    if (room.roomType === "identity") {
      if (room.principalType !== "user" && room.principalType !== "credential") {
        throw new TypeError("unknown automatic identity room");
      }
      assertSegment(room.principalId, "principalId");
      return `tenant:${tenantId}:${room.principalType}:${room.principalId}`;
    }
  }

  throw new TypeError("unknown tenant room family");
}
