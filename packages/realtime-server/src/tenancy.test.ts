import assert from "node:assert/strict";
import test from "node:test";

import { buildTenantRoom } from "./rooms";
import { resolveTenant, TenantResolutionError } from "./resolve-tenant";

test("resolveTenant trusts only the authenticated principal", () => {
  const tenantId = resolveTenant(
    { tenantId: "tenant-authenticated" },
    { tenantId: "tenant-from-body", tenantSlug: "tenant-from-url" },
  );

  assert.equal(tenantId, "tenant-authenticated");
});

test("resolveTenant rejects principals without an operational tenant", () => {
  assert.throws(() => resolveTenant({ tenantId: null }), TenantResolutionError);
  assert.throws(() => resolveTenant(undefined), TenantResolutionError);
});

test("buildTenantRoom maps every subscribable family to the canonical grammar", () => {
  assert.equal(buildTenantRoom("tenant-a", { family: "subscribe", scopeType: "tickets" }), "tenant:tenant-a:tickets");
  assert.equal(buildTenantRoom("tenant-a", { family: "subscribe", scopeType: "map" }), "tenant:tenant-a:map");
  assert.equal(buildTenantRoom("tenant-a", { family: "subscribe", scopeType: "ticket", resourceId: "42" }), "tenant:tenant-a:ticket:42");
  assert.equal(buildTenantRoom("tenant-a", { family: "subscribe", scopeType: "equipment", resourceId: "7" }), "tenant:tenant-a:equipment:7");
  assert.equal(buildTenantRoom("tenant-a", { family: "subscribe", scopeType: "lab", resourceId: "5" }), "tenant:tenant-a:lab:5");
  assert.equal(buildTenantRoom("tenant-a", { family: "subscribe", scopeType: "classroom", resourceId: "3" }), "tenant:tenant-a:classroom:3");
  assert.equal(buildTenantRoom("tenant-a", { family: "subscribe", scopeType: "floor", resourceId: "1" }), "tenant:tenant-a:floor:1");
});

test("buildTenantRoom maps automatic role and identity rooms", () => {
  assert.equal(buildTenantRoom("tenant-a", { family: "automatic", roomType: "role", role: "admin" }), "tenant:tenant-a:role:admin");
  assert.equal(buildTenantRoom("tenant-a", { family: "automatic", roomType: "role", role: "support" }), "tenant:tenant-a:role:support");
  assert.equal(buildTenantRoom("tenant-a", { family: "automatic", roomType: "identity", principalType: "user", principalId: "user-1" }), "tenant:tenant-a:user:user-1");
  assert.equal(buildTenantRoom("tenant-a", { family: "automatic", roomType: "identity", principalType: "credential", principalId: "credential-1" }), "tenant:tenant-a:credential:credential-1");
});

test("buildTenantRoom rejects non-normative spellings and injected segments", () => {
  assert.throws(() => buildTenantRoom("tenant-a", { family: "subscribe", scopeType: "tickets", resourceId: "42" }));
  assert.throws(() => buildTenantRoom("tenant-a", { family: "subscribe", scopeType: "ticket" }));
  assert.throws(() => buildTenantRoom("tenant-a", { family: "subscribe", scopeType: "tickets:42" } as never));
  assert.throws(() => buildTenantRoom("tenant-a", { family: "automatic", roomType: "role", role: "superadmin" } as never));
  assert.throws(() => buildTenantRoom("tenant-a", { family: "subscribe", scopeType: "ticket", resourceId: "other:room" }));
});
