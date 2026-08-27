import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { PrismaClient, type Prisma } from '@prisma/client';
import {
  authorizeOrReplacePermit,
  bootstrapOps,
  loadIdentity,
  observedDatabaseFingerprint,
  resetPublicSchema,
  startHeartbeat,
  withCutoverLock,
} from './lib/cutover-ops';

const prisma = new PrismaClient();
const EXPECTED_CONFIRMATION_PREFIX = 'RESET';

type Identity = {
  environment_name: string;
  database_fingerprint: string;
  reset_generation: number;
  recovery_required: boolean;
};

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`MISSING_ENV:${name}`);
  return value;
}

function parseGeneration(): number {
  const flag = process.argv.find((value) => value.startsWith('--generation='));
  const generation = Number(flag?.slice('--generation='.length));
  if (!Number.isSafeInteger(generation) || generation <= 0) throw new Error('INVALID_RESET_GENERATION');
  return generation;
}

function redactDatabaseUrl(value: string): string {
  try {
    const url = new URL(value);
    url.username = url.username ? '***' : '';
    url.password = url.password ? '***' : '';
    return url.toString();
  } catch {
    return '<invalid DATABASE_URL>';
  }
}

async function assertIdentity(client: Prisma.TransactionClient | PrismaClient): Promise<Identity> {
  const expectedEnvironment = required('CF_ENVIRONMENT_NAME');
  const expectedFingerprint = required('CF_EXPECTED_DB_FINGERPRINT').toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(expectedFingerprint)) throw new Error('INVALID_EXPECTED_DB_FINGERPRINT');
  const [identity, observedFingerprint] = await Promise.all([loadIdentity(client), observedDatabaseFingerprint(client)]);
  if (identity.environment_name !== expectedEnvironment) throw new Error('ENVIRONMENT_NAME_MISMATCH');
  if (identity.database_fingerprint !== expectedFingerprint) throw new Error('EXTERNAL_FINGERPRINT_MISMATCH');
  if (observedFingerprint !== expectedFingerprint) throw new Error('OBSERVED_FINGERPRINT_MISMATCH');
  return identity;
}

async function fingerprint(): Promise<void> {
  process.stdout.write(`${JSON.stringify({ databaseFingerprint: await observedDatabaseFingerprint(prisma) })}\n`);
}

async function bootstrap(): Promise<void> {
  await bootstrapOps(prisma, resolve('acceptance/ops-bootstrap.sql'));
  process.stdout.write(`${JSON.stringify({ status: 'bootstrapped', publicSchemaUnchanged: true })}\n`);
}

async function run(command: string, args: string[]): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const child = spawn(command, args, { cwd: process.cwd(), env: process.env, stdio: 'inherit', shell: false });
    child.once('error', reject);
    child.once('exit', (code, signal) => code === 0 ? resolve() : reject(new Error(`COMMAND_FAILED:${command}:${code ?? signal}`)));
  });
}

async function inspect(): Promise<void> {
  const identity = await assertIdentity(prisma);
  process.stdout.write(`${JSON.stringify({
    status: identity.recovery_required ? 'recovery_required' : 'ready',
    environment: identity.environment_name,
    resetGeneration: identity.reset_generation,
    databaseUrl: redactDatabaseUrl(required('DATABASE_URL')),
  })}\n`);
  if (identity.recovery_required) process.exitCode = 2;
}

async function authorize(): Promise<void> {
  const identity = await assertIdentity(prisma);
  if (identity.recovery_required) throw new Error('RECOVERY_REQUIRED');
  const generation = parseGeneration();
  if (generation !== identity.reset_generation + 1) throw new Error('RESET_GENERATION_NOT_NEXT');
  const issuedBy = required('CF_RESET_ISSUED_BY');
  const ttlMinutes = Number(process.env.CF_RESET_PERMIT_TTL_MINUTES || 15);
  if (!Number.isFinite(ttlMinutes) || ttlMinutes <= 0 || ttlMinutes > 60) throw new Error('INVALID_PERMIT_TTL');
  const permit = await authorizeOrReplacePermit(prisma, identity, generation, issuedBy, ttlMinutes);
  process.stdout.write(`${JSON.stringify({ status: 'authorized', ...permit, generation, expiresInMinutes: ttlMinutes })}\n`);
}

async function updateRun(runId: string, phase: string, status = 'RUNNING', lastError?: string): Promise<void> {
  await prisma.$executeRaw`
    UPDATE ops.cutover_runs
    SET phase = ${phase}, status = ${status}, heartbeat_at = now(),
        completed_at = CASE WHEN ${status} = 'RUNNING' THEN NULL ELSE now() END,
        last_error = ${lastError ?? null}
    WHERE run_id = ${runId}::uuid
  `;
}

async function pulseRun(runId: string): Promise<void> {
  const updated = await prisma.$executeRaw`
    UPDATE ops.cutover_runs SET heartbeat_at = now() WHERE run_id = ${runId}::uuid AND status = 'RUNNING'
  `;
  if (updated !== 1) throw new Error('CUTOVER_HEARTBEAT_RUN_MISSING');
}

async function assertPostSeed(): Promise<void> {
  const rows = await prisma.$queryRaw<Array<{ tenant_count: bigint; catalog_shape_count: bigint }>>`
    WITH acceptance_tenants AS (
      SELECT id FROM "Tenant" WHERE id IN ('tenant_acceptance_alpha', 'tenant_acceptance_beta') AND activo = TRUE
    ), shapes AS (
      SELECT t.id,
        (SELECT count(*) FROM "TipoEquipo" x WHERE x."tenantId" = t.id) AS equipment_types,
        (SELECT count(*) FROM "Marca" x WHERE x."tenantId" = t.id) AS brands,
        (SELECT count(*) FROM "Modelo" x WHERE x."tenantId" = t.id) AS models,
        (SELECT count(*) FROM "TipoFalla" x WHERE x."tenantId" = t.id) AS failure_types
      FROM acceptance_tenants t
    )
    SELECT (SELECT count(*) FROM acceptance_tenants) AS tenant_count,
           (SELECT count(DISTINCT ROW(equipment_types, brands, models, failure_types)) FROM shapes) AS catalog_shape_count
  `;
  if (Number(rows[0]?.tenant_count) !== 2 || Number(rows[0]?.catalog_shape_count) !== 1) {
    throw new Error('POST_SEED_TENANT_INVARIANT_FAILED');
  }
}

async function execute(): Promise<void> {
  if (!process.argv.includes('--allow-destructive')) throw new Error('DESTRUCTIVE_FLAG_REQUIRED');
  const generation = parseGeneration();
  const runId = randomUUID();

  await withCutoverLock(prisma, async (lockClient) => {
    const identity = await assertIdentity(lockClient);
    if (identity.recovery_required) throw new Error('RECOVERY_REQUIRED');
    if (generation !== identity.reset_generation + 1) throw new Error('RESET_GENERATION_NOT_NEXT');
    const expectedConfirmation = `${EXPECTED_CONFIRMATION_PREFIX}:${identity.environment_name}:${identity.database_fingerprint}:${generation}`;
    if (required('CF_RESET_CONFIRMATION') !== expectedConfirmation) throw new Error('RESET_CONFIRMATION_MISMATCH');

    // Consume and commit the permit before touching public. The advisory lock is
    // held by lockClient's dedicated session while this short transaction uses
    // a second connection, so the authorization survives a later process crash.
    await prisma.$transaction(async (permitClient) => {
      const permits = await permitClient.$queryRaw<Array<{ permit_id: string }>>`
        SELECT permit_id
        FROM ops.reset_permits
        WHERE environment_name = ${identity.environment_name}
          AND database_fingerprint = ${identity.database_fingerprint}
          AND reset_generation = ${generation}
          AND consumed_at IS NULL
          AND expires_at > now()
        FOR UPDATE
      `;
      if (permits.length !== 1) throw new Error('VALID_ONE_SHOT_PERMIT_REQUIRED');
      const selectedPermitId = permits[0].permit_id;
      await permitClient.$executeRaw`
        UPDATE ops.reset_permits SET consumed_at = now(), consumed_by_run_id = ${runId}::uuid
        WHERE permit_id = ${selectedPermitId}::uuid
      `;
      await permitClient.$executeRaw`
        INSERT INTO ops.cutover_runs
          (run_id, permit_id, environment_name, database_fingerprint, reset_generation, phase, status)
        VALUES
          (${runId}::uuid, ${selectedPermitId}::uuid, ${identity.environment_name}, ${identity.database_fingerprint}, ${generation}, 'permit_consumed', 'RUNNING')
      `;
      return selectedPermitId;
    });

    let heartbeat: ReturnType<typeof startHeartbeat> | undefined;
    try {
      const heartbeatIntervalMs = Number(process.env.CF_HEARTBEAT_INTERVAL_MS || 2_000);
      if (!Number.isFinite(heartbeatIntervalMs) || heartbeatIntervalMs < 50 || heartbeatIntervalMs > 30_000) {
        throw new Error('INVALID_HEARTBEAT_INTERVAL');
      }
      heartbeat = startHeartbeat(runId, lockClient, () => pulseRun(runId), heartbeatIntervalMs);
      await updateRun(runId, 'reset_public_schema');
      await resetPublicSchema(prisma);
      if (process.env.CF_ALLOW_TEST_HOOKS === '1' && process.env.CF_CUTOVER_TEST_FAIL_AFTER_RESET === '1') {
        const [{ database }] = await prisma.$queryRaw<Array<{ database: string }>>`SELECT current_database() AS database`;
        if (!database.startsWith('cf_ephemeral_')) throw new Error('TEST_HOOK_REQUIRES_EPHEMERAL_DATABASE');
        throw new Error('TEST_FAILURE_AFTER_RESET');
      }
      await updateRun(runId, 'migrate');
      await run('npm', ['exec', '--', 'prisma', 'migrate', 'deploy', '--schema=prisma/schema.prisma']);
      await updateRun(runId, 'seed_default');
      await run('npm', ['run', 'seed']);
      await updateRun(runId, 'seed_acceptance');
      await run('npm', ['run', 'seed:acceptance']);
      await assertPostSeed();
      await lockClient.$queryRaw`SELECT 1`;
      await prisma.$executeRaw`
        UPDATE ops.environment_identity
        SET reset_generation = ${generation}, recovery_required = FALSE, updated_at = now()
        WHERE singleton = TRUE
      `;
      await updateRun(runId, 'complete', 'SUCCEEDED');
    } catch (error) {
      const message = error instanceof Error ? error.message.slice(0, 1000) : 'UNKNOWN_CUTOVER_ERROR';
      await prisma.$executeRaw`UPDATE ops.environment_identity SET recovery_required = TRUE, updated_at = now() WHERE singleton = TRUE`;
      await updateRun(runId, 'recovery_required', 'RECOVERY_REQUIRED', message);
      throw error;
    } finally {
      await heartbeat?.stop();
    }
  });
}

async function main() {
  const command = process.argv[2];
  if (command === 'fingerprint') return fingerprint();
  if (command === 'bootstrap-ops') return bootstrap();
  if (command === 'inspect') return inspect();
  if (command === 'authorize') return authorize();
  if (command === 'execute') return execute();
  throw new Error('USAGE: cf-migrate <fingerprint|bootstrap-ops|inspect|authorize|execute> [--generation=N] [--allow-destructive]');
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
