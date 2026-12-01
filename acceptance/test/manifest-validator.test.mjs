import assert from 'node:assert/strict';
import { access, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import test from 'node:test';

const governedRoot = process.env.GOVERNED_MANIFEST_ROOT
  || fileURLToPath(new URL('../../artifacts/realtime-websocket-migration/acceptance-manifest/', import.meta.url));

function run(args) {
  return spawnSync(process.execPath, ['acceptance/validate-realtime-manifest.mjs', ...args], { cwd: process.cwd(), encoding: 'utf8' });
}

async function outputOf(path) {
  return JSON.parse(await readFile(path, 'utf8'));
}

test('missing bundle root and missing bundle files produce classified fail-closed evidence', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'cf-manifest-validator-'));
  try {
    const noRootOutput = join(dir, 'no-root.json');
    const noRoot = run(['--output', noRootOutput]);
    assert.equal(noRoot.status, 1);
    assert.deepEqual((await outputOf(noRootOutput)).errors.map((row) => row.code), ['MANIFEST_BUNDLE_ROOT_REQUIRED']);
    assert.equal((await outputOf(noRootOutput)).evidenceComplete, false);

    const missingOutput = join(dir, 'missing.json');
    const missing = run(['--bundle-root', dir, '--output', missingOutput]);
    assert.equal(missing.status, 1);
    assert.deepEqual((await outputOf(missingOutput)).errors.map((row) => row.code), ['MANIFEST_BUNDLE_FILE_MISSING']);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('materialized repository bundle requires a semantic runner and never claims complete evidence', async (t) => {
  try { await access(governedRoot); } catch { t.skip('configured manifest bundle is not available'); return; }
  const dir = await mkdtemp(join(tmpdir(), 'cf-manifest-bundle-'));
  try {
    const materialized = spawnSync(process.execPath, ['acceptance/materialize-manifest-bundle.mjs',
      `--source-root=${governedRoot}`, `--output-root=${dir}`], { cwd: process.cwd(), encoding: 'utf8' });
    assert.equal(materialized.status, 0, materialized.stderr);
    const output = join(dir, 'validation.json');
    const validation = run(['--bundle-root', dir, '--run-negative-fixtures', '--output', output]);
    assert.equal(validation.status, 1);
    const evidence = await outputOf(output);
    assert.equal(evidence.evidenceComplete, false);
    assert.deepEqual(evidence.errors.map((row) => row.code), ['SEMANTIC_FIXTURE_RUNNER_REQUIRED']);
    assert.match(evidence.errors[0].detail, /--semantic-runner/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
