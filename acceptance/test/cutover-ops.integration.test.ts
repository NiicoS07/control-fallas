import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import test from 'node:test';
import { PrismaClient } from '@prisma/client';
import {
  CUTOVER_LOCK_KEY, authorizeOrReplacePermit, bootstrapOps, observedDatabaseFingerprint,
  publicSchemaSignature, resetPublicSchema, startHeartbeat, withCutoverLock,
} from '../lib/cutover-ops';

const prisma = new PrismaClient();
const bootstrapPath = resolve('acceptance/ops-bootstrap.sql');

async function run(command: string, args: string[], env: NodeJS.ProcessEnv = {}): Promise<{ code: number; output: string }> {
  return new Promise((resolvePromise, reject) => {
    let output = '';
    const child = spawn(command, args, { cwd: process.cwd(), env: { ...process.env, ...env } });
    child.stdout.on('data', (chunk) => { output += chunk; });
    child.stderr.on('data', (chunk) => { output += chunk; });
    child.once('error', reject);
    child.once('exit', (code) => resolvePromise({ code: code ?? 1, output }));
  });
}

async function provisionIdentity() {
  const fingerprint = await observedDatabaseFingerprint(prisma);
  await prisma.$executeRawUnsafe('TRUNCATE ops.cutover_runs, ops.reset_permit_audit, ops.reset_permits');
  await prisma.$executeRaw`DELETE FROM ops.environment_identity`;
  await prisma.$executeRaw`
    INSERT INTO ops.environment_identity (singleton, environment_name, database_fingerprint, reset_generation)
    VALUES (TRUE, 'ephemeral', ${fingerprint}, 0)
  `;
  return fingerprint;
}

test('bootstrap ops is idempotent and never changes public', async () => {
  await prisma.$executeRawUnsafe('CREATE TABLE public.bootstrap_sentinel(id integer primary key)');
  const before = await publicSchemaSignature(prisma);
  await bootstrapOps(prisma, bootstrapPath);
  await bootstrapOps(prisma, bootstrapPath);
  assert.equal(await publicSchemaSignature(prisma), before);
  const rows = await prisma.$queryRaw<Array<{ count: bigint }>>`
    SELECT count(*) AS count FROM information_schema.tables WHERE table_schema = 'ops'
  `;
  assert.equal(Number(rows[0].count), 4);
});

test('advisory lock is released after every pre-reset failure', async () => {
  for (const code of ['IDENTITY', 'RECOVERY', 'GENERATION', 'CONFIRMATION', 'PERMIT']) {
    await assert.rejects(withCutoverLock(prisma, async () => { throw new Error(code); }), new RegExp(code));
    const contender = new PrismaClient();
    try {
      const [{ acquired }] = await contender.$queryRaw<Array<{ acquired: boolean }>>`
        SELECT pg_try_advisory_lock(${CUTOVER_LOCK_KEY}) AS acquired
      `;
      assert.equal(acquired, true, code);
      const [{ unlocked }] = await contender.$queryRaw<Array<{ unlocked: boolean }>>`
        SELECT pg_advisory_unlock(${CUTOVER_LOCK_KEY}) AS unlocked
      `;
      assert.equal(unlocked, true, code);
    } finally { await contender.$disconnect(); }
  }
});

test('heartbeat advances while the lock-owning phase is alive', async () => {
  await bootstrapOps(prisma, bootstrapPath);
  const fingerprint = await provisionIdentity();
  const permit = await authorizeOrReplacePermit(prisma, { environment_name: 'ephemeral', database_fingerprint: fingerprint, reset_generation: 0, recovery_required: false }, 1, 'test', 1);
  const runId = '10000000-0000-4000-8000-000000000001';
  await prisma.$executeRaw`
    INSERT INTO ops.cutover_runs (run_id, permit_id, environment_name, database_fingerprint, reset_generation, phase, status)
    VALUES (${runId}::uuid, ${permit.permitId}::uuid, 'ephemeral', ${fingerprint}, 1, 'test', 'RUNNING')
  `;
  const before = await prisma.$queryRaw<Array<{ heartbeat_at: Date }>>`SELECT heartbeat_at FROM ops.cutover_runs WHERE run_id=${runId}::uuid`;
  await withCutoverLock(prisma, async (lockClient) => {
    const heartbeat = startHeartbeat(runId, lockClient, async () => {
      await prisma.$executeRaw`UPDATE ops.cutover_runs SET heartbeat_at=now() WHERE run_id=${runId}::uuid`;
    }, 50);
    await new Promise((resolve) => setTimeout(resolve, 180));
    await heartbeat.stop();
  });
  const after = await prisma.$queryRaw<Array<{ heartbeat_at: Date }>>`SELECT heartbeat_at FROM ops.cutover_runs WHERE run_id=${runId}::uuid`;
  assert(after[0].heartbeat_at > before[0].heartbeat_at);
});

test('expired permits are replaced once with append-only audit and concurrent active permit is rejected', async () => {
  await bootstrapOps(prisma, bootstrapPath);
  const fingerprint = await provisionIdentity();
  const identity = { environment_name: 'ephemeral', database_fingerprint: fingerprint, reset_generation: 0, recovery_required: false };
  const concurrent = await Promise.allSettled([
    authorizeOrReplacePermit(prisma, identity, 1, 'first', 1),
    authorizeOrReplacePermit(prisma, identity, 1, 'competitor', 1),
  ]);
  assert.equal(concurrent.filter((result) => result.status === 'fulfilled').length, 1);
  assert.equal(concurrent.filter((result) => result.status === 'rejected').length, 1);
  const first = (concurrent.find((result) => result.status === 'fulfilled')).value;
  await prisma.$executeRaw`
    UPDATE ops.reset_permits
    SET issued_at=now()-interval '2 minutes', expires_at=now()-interval '1 second'
    WHERE permit_id=${first.permitId}::uuid
  `;
  const replacement = await authorizeOrReplacePermit(prisma, identity, 1, 'second', 1);
  assert.equal(replacement.replacedExpired, true);
  assert.notEqual(replacement.permitId, first.permitId);
  const [{ count }] = await prisma.$queryRaw<Array<{ count: bigint }>>`SELECT count(*) AS count FROM ops.reset_permit_audit`;
  assert.equal(Number(count), 1);
  await assert.rejects(authorizeOrReplacePermit(prisma, identity, 1, 'third', 1), /PERMIT_ALREADY_ACTIVE/);
});

test('separate reset statements recreate public with grants, preserve ops, and migrations deploy', async () => {
  await bootstrapOps(prisma, bootstrapPath);
  await prisma.$executeRawUnsafe('CREATE TABLE IF NOT EXISTS public.reset_sentinel(id integer)');
  await resetPublicSchema(prisma);
  const [row] = await prisma.$queryRaw<Array<{ sentinel: string | null; can_create: boolean; public_usage: boolean }>>`
    SELECT to_regclass('public.reset_sentinel')::text AS sentinel,
           has_schema_privilege(current_user, 'public', 'CREATE') AS can_create,
           has_schema_privilege('public', 'public', 'USAGE') AS public_usage
  `;
  assert.equal(row.sentinel, null);
  assert.equal(row.can_create, true);
  assert.equal(row.public_usage, true);
  const [{ ops_exists }] = await prisma.$queryRaw<Array<{ ops_exists: boolean }>>`SELECT to_regnamespace('ops') IS NOT NULL AS ops_exists`;
  assert.equal(ops_exists, true);
  const migrated = await run('npm', ['exec', '--', 'prisma', 'migrate', 'deploy', '--schema=prisma/schema.prisma']);
  assert.equal(migrated.code, 0, migrated.output);
});

test('a failure immediately after reset is journaled as RECOVERY_REQUIRED', async () => {
  await bootstrapOps(prisma, bootstrapPath);
  const fingerprint = await provisionIdentity();
  await authorizeOrReplacePermit(prisma, { environment_name: 'ephemeral', database_fingerprint: fingerprint, reset_generation: 0, recovery_required: false }, 1, 'failure-test', 1);
  const confirmation = `RESET:ephemeral:${fingerprint}:1`;
  const result = await run('npx', ['tsx', 'acceptance/cf-migrate.ts', 'execute', '--generation=1', '--allow-destructive'], {
    CF_ENVIRONMENT_NAME: 'ephemeral', CF_EXPECTED_DB_FINGERPRINT: fingerprint, CF_RESET_CONFIRMATION: confirmation,
    CF_ALLOW_TEST_HOOKS: '1', CF_CUTOVER_TEST_FAIL_AFTER_RESET: '1', CF_HEARTBEAT_INTERVAL_MS: '50',
  });
  assert.notEqual(result.code, 0);
  assert.match(result.output, /TEST_FAILURE_AFTER_RESET/);
  const [identity] = await prisma.$queryRaw<Array<{ recovery_required: boolean }>>`SELECT recovery_required FROM ops.environment_identity WHERE singleton=TRUE`;
  assert.equal(identity.recovery_required, true);
  const [runRow] = await prisma.$queryRaw<Array<{ status: string; phase: string }>>`SELECT status, phase FROM ops.cutover_runs ORDER BY started_at DESC LIMIT 1`;
  assert.deepEqual(runRow, { status: 'RECOVERY_REQUIRED', phase: 'recovery_required' });
});

test.after(async () => prisma.$disconnect());
