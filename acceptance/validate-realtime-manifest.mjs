#!/usr/bin/env node
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import Ajv from 'ajv';

function argsOf(argv) {
  const args = new Map();
  for (let i = 2; i < argv.length; i++) {
    if (!argv[i].startsWith('--')) continue;
    const [key, inline] = argv[i].split('=', 2);
    if (inline !== undefined) args.set(key, inline);
    else if (argv[i + 1] && !argv[i + 1].startsWith('--')) args.set(key, argv[++i]);
    else args.set(key, true);
  }
  return args;
}

async function json(path) {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch (error) {
    if (error?.code === 'ENOENT') fail('MANIFEST_BUNDLE_FILE_MISSING', path);
    throw error;
  }
}

function fail(code, detail) {
  const error = new Error(detail || code);
  error.code = code;
  throw error;
}

const args = argsOf(process.argv);
const configuredRoot = args.get('--bundle-root') || process.env.ACCEPTANCE_MANIFEST_ROOT;
const bundleRoot = configuredRoot ? resolve(String(configuredRoot))
  : args.get('--manifest') ? dirname(resolve(String(args.get('--manifest')))) : undefined;
const manifestPath = resolve(String(args.get('--manifest') || (bundleRoot ? resolve(bundleRoot, 'manifest-v1.json') : 'manifest-v1.json')));
const catalogPath = resolve(String(args.get('--catalog') || (bundleRoot ? resolve(bundleRoot, 'operation-fixtures-v1.json') : 'operation-fixtures-v1.json')));
const rulesPath = resolve(String(args.get('--rules') || (bundleRoot ? resolve(bundleRoot, 'semantic-validator-v1.json') : 'semantic-validator-v1.json')));
const outputPath = resolve(String(args.get('--output') || 'evidence/semantic-validation.json'));
const startedAt = new Date().toISOString();

let result;
try {
  if (!bundleRoot) fail('MANIFEST_BUNDLE_ROOT_REQUIRED', 'pass --bundle-root or ACCEPTANCE_MANIFEST_ROOT');
  const manifest = await json(manifestPath);
  const catalog = await json(catalogPath);
  const rules = await json(rulesPath);
  const manifestSchema = await json(resolve(dirname(manifestPath), manifest.$schema || 'manifest-schema-v1.json'));
  const catalogSchema = await json(resolve(dirname(catalogPath), catalog.$schema || 'fixture-schema-v1.json'));
  const rulesSchema = await json(resolve(dirname(rulesPath), rules.$schema || 'semantic-validator-schema-v1.json'));
  for (const requiredFile of ['seed-fixture-v1.json', 'evidence-schema-v1.json']) {
    const requiredPath = resolve(dirname(manifestPath), requiredFile);
    try { await access(requiredPath); } catch { fail('MANIFEST_BUNDLE_FILE_MISSING', requiredPath); }
  }
  const ajv = new Ajv({ allErrors: true, schemaId: 'auto', strictDefaults: true, strictKeywords: true });

  for (const [name, schema, value] of [
    ['manifest', manifestSchema, manifest],
    ['catalog', catalogSchema, catalog],
    ['semanticRules', rulesSchema, rules],
  ]) {
    const validate = ajv.compile(schema);
    if (!validate(value)) fail('DRAFT07_SCHEMA_INVALID', `${name}: ${ajv.errorsText(validate.errors)}`);
  }

  const expected = manifest.expectedCounts || {};
  const frozenCounts = {
    totalHttpRequests: 271,
    committedStateMutations: 201,
    newCommandOutcomes: 210,
    domainEvents: 355,
    expectedDeliveries: 2269,
  };
  for (const [key, value] of Object.entries(frozenCounts)) {
    if (expected[key] !== value) fail('FROZEN_COUNT_MISMATCH', `${key}: expected ${value}, got ${expected[key]}`);
  }

  const serialized = JSON.stringify({ manifest, catalog });
  const hasTenantFixture = Array.isArray(manifest.tenants) && manifest.tenants.length >= 2;
  const hasTenantRouting = serialized.includes('tenantId') && serialized.includes('tenant:{tenantId}:');
  if ((!hasTenantFixture || !hasTenantRouting) && !args.has('--allow-stale-pretenancy')) {
    fail('TENANCY_MANIFEST_STALE', 'manifest/catalog do not yet encode two tenants and tenant-qualified routing');
  }

  let negativeFixtures = { requested: args.has('--run-negative-fixtures'), executed: 0, passed: false };
  if (args.has('--run-negative-fixtures')) {
    const fixtures = rules.negativeFixtures || [];
    if (fixtures.length !== 32) fail('NEGATIVE_FIXTURE_SET_INCOMPLETE', `expected 32 semantic fixtures, found ${fixtures.length}`);
    const runner = args.get('--semantic-runner');
    const evidenceDir = args.get('--evidence-dir');
    if (!runner || !evidenceDir) {
      fail('SEMANTIC_FIXTURE_RUNNER_REQUIRED', '--run-negative-fixtures requires --semantic-runner and --evidence-dir; fixture IDs are never accepted by counting alone');
    }
    for (const fixture of fixtures) {
      const child = spawnSync(process.execPath, [resolve(String(runner)),
        '--fixture-id', fixture.id, '--manifest', manifestPath, '--catalog', catalogPath,
        '--rules', rulesPath, '--evidence-dir', resolve(String(evidenceDir))], { encoding: 'utf8' });
      let observed;
      try { observed = JSON.parse(child.stdout || '{}'); } catch { fail('NEGATIVE_FIXTURE_RUNNER_INVALID_OUTPUT', fixture.id); }
      const expected = [...fixture.expectedErrors].sort();
      const actual = [...(observed.errors || [])].sort();
      if (child.status !== 1 || JSON.stringify(actual) !== JSON.stringify(expected)) {
        fail('NEGATIVE_FIXTURE_ERROR_MISMATCH', `${fixture.id}: expected ${expected.join(',')}; got ${actual.join(',')}`);
      }
      negativeFixtures.executed++;
    }
    negativeFixtures.passed = true;
  }

  result = {
    status: 'pass',
    evidenceComplete: false,
    startedAt,
    completedAt: new Date().toISOString(),
    inputs: { manifestPath, catalogPath, rulesPath },
    checks: { draft07: true, frozenCounts: true, tenancy: hasTenantFixture && hasTenantRouting, negativeFixtures },
    expectedCounts: expected,
  };
} catch (error) {
  result = {
    status: 'fail',
    evidenceComplete: false,
    startedAt,
    completedAt: new Date().toISOString(),
    inputs: { manifestPath, catalogPath, rulesPath },
    errors: [{ code: error.code || 'VALIDATION_ERROR', detail: error.message }],
  };
  process.exitCode = 1;
}

await mkdir(dirname(outputPath), { recursive: true });
await writeFile(outputPath, `${JSON.stringify(result, null, 2)}\n`);
process.stdout.write(`${JSON.stringify(result)}\n`);
