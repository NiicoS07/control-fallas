#!/usr/bin/env node
// Deterministic, idempotent transform that applies the tenant-prefixed routing
// convention already fixed in production code
// (packages/realtime-server/src/rooms.ts, tenancy.test.ts, outbox.ts) to the
// acceptance operation-fixtures catalog.
//
// Scope decision (documented, not invented here):
//   - The whole operation-fixtures-v1.json catalog (271 requests / 355 events /
//     2269 deliveries, frozen counts enforced by validate-realtime-manifest.mjs)
//     exercises ONE logical tenant's CRUD flows end-to-end. It is not the
//     cross-tenant isolation check: that is acceptance/cross-tenant-smoke.mjs,
//     which already owns its own out-of-band tenant A/B fixtures
//     (ACCEPT_TENANT_A_TOKEN / ACCEPT_TENANT_B_TOKEN, foreign-resource ids).
//   - Duplicating every operation for both seeded tenants (acceptance-alpha /
//     acceptance-beta) would double domainEvents/expectedDeliveries and break
//     the FROZEN_COUNT_MISMATCH invariant the gate enforces; that is not a
//     mechanical fix available without changing the frozen contract.
//   - Therefore every operation in this catalog is assigned to the tenant.alpha
//     seed alias (added to seed-fixture-v1.json as tenants.alpha /
//     tenants.beta). tenants.beta exists in the seed for cross-tenant-smoke.mjs
//     and for future per-operation tenant assignment, but no operation in this
//     catalog currently maps to it.
//
// Convention applied (must match runtime exactly):
//   - socket rooms / scopes / destinationKeys.socket: "tenant:{tenantId}:{scopeType}"
//     or "tenant:{tenantId}:{scopeType}:{resourceId}" (rooms.ts)
//   - fcm destinationKeys: "fcm-device:${alias}" -> "tenant:{tenantId}:device:${alias}"
//     (outbox.ts)
//   - queryKeys: "tenant:{tenantId}:" prefix (outbox.ts comment)
//
// Idempotency: a string already starting with "tenant:" is left untouched, so
// re-running the script against an already-tenantized catalog is a no-op.

import { readFile, writeFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const bundleRoot = resolve(__dirname, '../artifacts/realtime-websocket-migration/acceptance-manifest');
const catalogPath = resolve(bundleRoot, 'operation-fixtures-v1.json');

const TENANT_ALIAS = '${tenant.alpha.id}';
const TENANT_PREFIX = `tenant:${TENANT_ALIAS}:`;

function prefixScope(value) {
  if (typeof value !== 'string') return value;
  if (value.startsWith('tenant:')) return value; // already tenantized (idempotent)
  return `${TENANT_PREFIX}${value}`;
}

function prefixScopeList(list) {
  if (!Array.isArray(list)) return list;
  return list.map(prefixScope);
}

const FCM_DEVICE_RE = /^fcm-device:(.+)$/;

function prefixFcmDeviceKey(value) {
  if (typeof value !== 'string') return value;
  if (value.startsWith('tenant:')) return value; // already tenantized (idempotent)
  const match = value.match(FCM_DEVICE_RE);
  if (!match) return value;
  return `tenant:${TENANT_ALIAS}:device:${match[1]}`;
}

function tenantizeEvent(event) {
  if (!event || typeof event !== 'object') return event;
  if (Array.isArray(event.scopes)) event.scopes = prefixScopeList(event.scopes);
  if (Array.isArray(event.queryKeys)) event.queryKeys = prefixScopeList(event.queryKeys);
  if (Array.isArray(event.beforeScopes)) event.beforeScopes = prefixScopeList(event.beforeScopes);
  if (Array.isArray(event.afterScopes)) event.afterScopes = prefixScopeList(event.afterScopes);
  if (event.destinationKeys && typeof event.destinationKeys === 'object') {
    if (Array.isArray(event.destinationKeys.socket)) {
      event.destinationKeys.socket = prefixScopeList(event.destinationKeys.socket);
    }
    if (Array.isArray(event.destinationKeys.fcm)) {
      event.destinationKeys.fcm = event.destinationKeys.fcm.map(prefixFcmDeviceKey);
    }
  }
  return event;
}

function tenantizeExpected(expected) {
  if (!expected || typeof expected !== 'object') return expected;
  if (Array.isArray(expected.events)) expected.events = expected.events.map(tenantizeEvent);
  return expected;
}

function tenantizeOperation(operation) {
  if (!operation || typeof operation !== 'object') return operation;
  // idempotent: only set tenantId if absent
  if (!('tenantId' in operation)) {
    operation.tenantId = TENANT_ALIAS;
  }
  if (operation.expected) {
    operation.expected = tenantizeExpected(operation.expected);
  }
  if (operation.variants && typeof operation.variants === 'object') {
    for (const variantKey of Object.keys(operation.variants)) {
      const variant = operation.variants[variantKey];
      if (variant && variant.expected) {
        variant.expected = tenantizeExpected(variant.expected);
      }
    }
  }
  return operation;
}

const TENANCY_DOC_MARKER = 'Tenant-qualified routing convention (fixed in production code, not invented here):';

function tenantizeTemplateSemantics(templateSemantics) {
  if (!templateSemantics || typeof templateSemantics !== 'object') return templateSemantics;
  if (typeof templateSemantics.interpolation === 'string'
    && !templateSemantics.interpolation.includes(TENANCY_DOC_MARKER)) {
    templateSemantics.interpolation += ` ${TENANCY_DOC_MARKER} socket rooms/scopes/destinationKeys use `
      + 'tenant:{tenantId}:{scopeType} or tenant:{tenantId}:{scopeType}:{resourceId} '
      + '(packages/realtime-server/src/rooms.ts); fcm destinationKeys use '
      + 'tenant:{tenantId}:device:{deviceId} (packages/realtime-server/src/outbox.ts); queryKeys use the '
      + 'tenant:{tenantId}: prefix (outbox.ts). In this catalog tenantId resolves via the tenant.alpha seed '
      + 'alias for every operation, since operation-fixtures-v1 exercises the primary acceptance tenant '
      + 'end-to-end; cross-tenant isolation is validated separately by acceptance/cross-tenant-smoke.mjs '
      + 'using its own out-of-band tenant A/B fixtures.';
  }
  return templateSemantics;
}

async function main() {
  const raw = await readFile(catalogPath, 'utf8');
  const catalog = JSON.parse(raw);

  if (catalog.kind !== 'operationCatalog') {
    throw new Error(`expected kind=operationCatalog, got ${catalog.kind}`);
  }

  catalog.templateSemantics = tenantizeTemplateSemantics(catalog.templateSemantics);

  const operations = catalog.operations || {};
  for (const key of Object.keys(operations)) {
    operations[key] = tenantizeOperation(operations[key]);
  }

  const output = `${JSON.stringify(catalog, null, 2)}\n`;
  await writeFile(catalogPath, output);
  process.stdout.write(`${JSON.stringify({
    status: 'pass',
    catalogPath,
    operationsTenantized: Object.keys(operations).length,
    tenantAlias: TENANT_ALIAS,
  })}\n`);
}

main().catch((error) => {
  process.stderr.write(`${JSON.stringify({ status: 'fail', error: error.message })}\n`);
  process.exitCode = 1;
});
