import { readFileSync } from 'node:fs';
import path from 'node:path';

/**
 * Loader and placeholder resolver for the frozen acceptance catalogue
 * (`operation-fixtures-v1.json`). Integration tests derive their expectations
 * from this file instead of duplicating them, so an implementation that drifts
 * from the normative oracle fails here rather than at soak time.
 *
 * The file lives at the repo-relative path the manifest's runner command
 * already references, which makes it the single machine-readable source shared
 * by the tests and by the ticket 09 runner.
 */
const FIXTURES_PATH = path.resolve(
  __dirname,
  '../../../artifacts/realtime-websocket-migration/acceptance-manifest/operation-fixtures-v1.json',
);

export type FixtureEvent = {
  eventRef: string;
  type: string;
  aggregate: string;
  changeKinds: string[];
  scopes: string[];
  /** Explicit override; when absent, derived from `changeKinds`/`scopes` (created -> [], deleted -> scopes, else -> scopes). */
  beforeScopes?: string[];
  /** Explicit override; when absent, derived from `changeKinds`/`scopes` (created -> scopes, deleted -> [], else -> scopes). */
  afterScopes?: string[];
  queryKeys: string[];
  destinations: string[];
  destinationKeys: { socket: string[]; fcm: string[] };
  orderingKey: string;
  fcm: string;
  /** Contractual payload literal, resolved with the same placeholder grammar as the rest of the fixture. */
  payload?: unknown;
};

export type FixtureExpectation = {
  status: number;
  mediaType?: string;
  events?: FixtureEvent[];
};

export type OperationFixture = {
  method: string;
  path: string;
  body?: unknown;
  bind?: Record<string, string>;
  expected?: FixtureExpectation;
  variants?: Record<string, { body?: unknown; expected: FixtureExpectation }>;
};

let cached: Record<string, OperationFixture> | undefined;

export function operationFixtures(): Record<string, OperationFixture> {
  if (!cached) {
    cached = JSON.parse(readFileSync(FIXTURES_PATH, 'utf8')).operations as Record<string, OperationFixture>;
    // The historical WebSocket cutover catalogue predates lab credentials.
    // Keep it archived verbatim; these explicit product-contract revisions
    // cover derived equipment owners and retired per-PC assignment.
    Object.assign(cached, JSON.parse(readFileSync(path.resolve(__dirname,
      'fixtures/laboratory-credential-operation-overrides.json'), 'utf8')));
  }
  return cached;
}

export function fixtureFor(operationId: string, variant?: string): {
  method: string; pathTemplate: string; body: unknown; bind: Record<string, string>; expected: FixtureExpectation;
} {
  const fixture = operationFixtures()[operationId];
  if (!fixture) throw new Error(`operation-fixtures has no entry for ${operationId}`);
  if (variant) {
    const chosen = fixture.variants?.[variant];
    if (!chosen) throw new Error(`operation-fixtures has no variant ${variant} for ${operationId}`);
    return { method: fixture.method, pathTemplate: fixture.path, body: chosen.body ?? {}, bind: fixture.bind ?? {}, expected: chosen.expected };
  }
  if (!fixture.expected) throw new Error(`operation ${operationId} is variant-only; a variant must be named`);
  return { method: fixture.method, pathTemplate: fixture.path, body: fixture.body ?? {}, bind: fixture.bind ?? {}, expected: fixture.expected };
}

/** `${a.b.c}` placeholders resolved against a flat alias table built by the caller. */
export function resolvePlaceholders(value: unknown, aliases: Map<string, string | number>): unknown {
  if (typeof value === 'string') {
    const whole = /^\$\{([^}]+)\}$/.exec(value);
    if (whole) {
      if (!aliases.has(whole[1])) throw new Error(`unresolved placeholder \${${whole[1]}}`);
      return aliases.get(whole[1]);
    }
    return value.replace(/\$\{([^}]+)\}/g, (_match, key: string) => {
      if (!aliases.has(key)) throw new Error(`unresolved placeholder \${${key}}`);
      return String(aliases.get(key));
    });
  }
  if (Array.isArray(value)) return value.map((item) => resolvePlaceholders(item, aliases));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, resolvePlaceholders(item, aliases)]));
  }
  return value;
}

/** Catalogue scope/query-key strings are tenant-relative; runtime keys carry the mandatory tenant prefix. */
export function tenantQualified(tenantId: string, key: string): string {
  return `tenant:${tenantId}:${key}`;
}

/**
 * Catalogue scope label -> Socket room, the single frozen mapping shared by
 * subscribe policy, outbox materialization and acceptance. `scope:map` is the
 * only label whose room name is not its own literal.
 */
export function scopeToRoom(tenantId: string, scope: string): string {
  return tenantQualified(tenantId, scope === 'scope:map' ? 'map' : scope);
}

/** Minimal JSONPath subset used by the catalogue's `bind` entries. */
export function readBindPath(payload: unknown, expression: string): unknown {
  if (expression === '$.data') return (payload as { data: unknown }).data;
  const list = /^\$\.data\.([A-Za-z0-9_]+)\[\*\]\.([A-Za-z0-9_]+)$/.exec(expression);
  if (list) {
    const rows = ((payload as Record<string, Record<string, unknown[]>>).data)[list[1]];
    return (rows as Record<string, unknown>[]).map((row) => row[list[2]]);
  }
  const nested = /^\$\.data((?:\.[A-Za-z0-9_]+)+)$/.exec(expression);
  if (nested) {
    let cursor: unknown = (payload as { data: unknown }).data;
    for (const segment of nested[1].split('.').filter(Boolean)) {
      cursor = (cursor as Record<string, unknown> | undefined)?.[segment];
    }
    return cursor;
  }
  throw new Error(`unsupported bind expression ${expression}`);
}
