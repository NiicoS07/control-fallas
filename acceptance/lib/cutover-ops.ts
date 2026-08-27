import { readFile } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { PrismaClient } from '@prisma/client';

export const CUTOVER_LOCK_KEY = 0x43464d4947524154n;

type DbClient = PrismaClient | Prisma.TransactionClient;

export type EnvironmentIdentity = {
  environment_name: string;
  database_fingerprint: string;
  reset_generation: number;
  recovery_required: boolean;
};

export async function observedDatabaseFingerprint(client: DbClient): Promise<string> {
  const [row] = await client.$queryRaw<Array<{ database: string; user_name: string; server_address: string; server_port: number }>>`
    SELECT current_database() AS database,
           current_user AS user_name,
           COALESCE(inet_server_addr()::text, 'local-socket') AS server_address,
           COALESCE(inet_server_port(), 0) AS server_port
  `;
  return createHash('sha256')
    .update(`${row.server_address}:${row.server_port}/${row.database}?user=${row.user_name}`)
    .digest('hex');
}

export async function publicSchemaSignature(client: DbClient): Promise<string> {
  const rows = await client.$queryRaw<Array<{ object_type: string; object_name: string }>>`
    SELECT c.relkind::text AS object_type, c.relname AS object_name
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
    ORDER BY c.relkind, c.relname
  `;
  return createHash('sha256').update(JSON.stringify(rows)).digest('hex');
}

export async function bootstrapOps(client: PrismaClient, sqlPath: string): Promise<void> {
  const before = await publicSchemaSignature(client);
  const source = await readFile(sqlPath, 'utf8');
  const statements = source.split(/^-- cf-statement\s*$/m).slice(1).map((value) => value.trim()).filter(Boolean);
  if (statements.length < 6) throw new Error('OPS_BOOTSTRAP_STATEMENTS_INCOMPLETE');
  for (const statement of statements) await client.$executeRawUnsafe(statement);
  const after = await publicSchemaSignature(client);
  if (before !== after) throw new Error('OPS_BOOTSTRAP_TOUCHED_PUBLIC');
}

export async function loadIdentity(client: DbClient): Promise<EnvironmentIdentity> {
  const rows = await client.$queryRaw<EnvironmentIdentity[]>`
    SELECT environment_name, database_fingerprint, reset_generation, recovery_required
    FROM ops.environment_identity
    WHERE singleton = TRUE
  `;
  if (rows.length !== 1) throw new Error('ENVIRONMENT_IDENTITY_NOT_PROVISIONED');
  return rows[0];
}

export async function withCutoverLock<T>(client: PrismaClient, action: (lockClient: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  return client.$transaction(async (lockClient) => {
    const [{ acquired }] = await lockClient.$queryRaw<Array<{ acquired: boolean }>>`
      SELECT pg_try_advisory_lock(${CUTOVER_LOCK_KEY}) AS acquired
    `;
    if (!acquired) throw new Error('CUTOVER_LOCK_UNAVAILABLE');

    let actionError: unknown;
    let value: T | undefined;
    try {
      value = await action(lockClient);
    } catch (error) {
      actionError = error;
    }

    let unlockError: unknown;
    try {
      const [{ unlocked }] = await lockClient.$queryRaw<Array<{ unlocked: boolean }>>`
        SELECT pg_advisory_unlock(${CUTOVER_LOCK_KEY}) AS unlocked
      `;
      if (!unlocked) unlockError = new Error('CUTOVER_UNLOCK_FAILED');
    } catch (error) {
      unlockError = error;
    }

    if (actionError && unlockError) throw new AggregateError([actionError, unlockError], 'CUTOVER_ACTION_AND_UNLOCK_FAILED');
    if (unlockError) throw unlockError;
    if (actionError) throw actionError;
    return value as T;
  }, { maxWait: 10_000, timeout: 45 * 60_000 });
}

export async function assertLockHeld(lockClient: Prisma.TransactionClient): Promise<void> {
  const [row] = await lockClient.$queryRaw<Array<{ held: bigint }>>`
    SELECT count(*) AS held
    FROM pg_locks
    WHERE locktype = 'advisory'
      AND pid = pg_backend_pid()
      AND granted = TRUE
  `;
  if (Number(row?.held) < 1) throw new Error('CUTOVER_LOCK_LOST');
}

export async function resetPublicSchema(client: PrismaClient): Promise<void> {
  // Deliberately separate protocol messages: PostgreSQL extended-query mode
  // rejects multiple commands in one prepared statement.
  await client.$executeRawUnsafe('DROP SCHEMA public CASCADE');
  await client.$executeRawUnsafe('CREATE SCHEMA public');
  await client.$executeRawUnsafe('GRANT ALL ON SCHEMA public TO CURRENT_USER');
  await client.$executeRawUnsafe('GRANT USAGE ON SCHEMA public TO PUBLIC');
}

export async function authorizeOrReplacePermit(
  client: PrismaClient,
  identity: EnvironmentIdentity,
  generation: number,
  issuedBy: string,
  ttlMinutes: number,
): Promise<{ permitId: string; replacedExpired: boolean }> {
  try {
    return await client.$transaction(async (tx) => {
    const existing = await tx.$queryRaw<Array<{
      permit_id: string; issued_by: string; issued_at: Date; expires_at: Date; consumed_at: Date | null;
    }>>`
      SELECT permit_id, issued_by, issued_at, expires_at, consumed_at
      FROM ops.reset_permits
      WHERE environment_name = ${identity.environment_name}
        AND database_fingerprint = ${identity.database_fingerprint}
        AND reset_generation = ${generation}
      FOR UPDATE
    `;
    const permitId = randomUUID();
    if (!existing.length) {
      await tx.$executeRaw`
        INSERT INTO ops.reset_permits
          (permit_id, environment_name, database_fingerprint, reset_generation, issued_by, expires_at)
        VALUES
          (${permitId}::uuid, ${identity.environment_name}, ${identity.database_fingerprint}, ${generation}, ${issuedBy}, now() + (${ttlMinutes}::text || ' minutes')::interval)
      `;
      return { permitId, replacedExpired: false };
    }

    const previous = existing[0];
    if (previous.consumed_at) throw new Error('PERMIT_ALREADY_CONSUMED');
    if (previous.expires_at.getTime() > Date.now()) throw new Error('PERMIT_ALREADY_ACTIVE');
    await tx.$executeRaw`
      INSERT INTO ops.reset_permit_audit
        (audit_id, permit_id, environment_name, database_fingerprint, reset_generation, action,
         previous_issued_by, previous_issued_at, previous_expires_at, replacement_issued_by)
      VALUES
        (${randomUUID()}::uuid, ${previous.permit_id}::uuid, ${identity.environment_name}, ${identity.database_fingerprint},
         ${generation}, 'EXPIRED_REPLACED', ${previous.issued_by}, ${previous.issued_at}, ${previous.expires_at}, ${issuedBy})
    `;
    await tx.$executeRaw`
      UPDATE ops.reset_permits
      SET permit_id = ${permitId}::uuid, issued_by = ${issuedBy}, issued_at = now(),
          expires_at = now() + (${ttlMinutes}::text || ' minutes')::interval, consumed_at = NULL, consumed_by_run_id = NULL
      WHERE permit_id = ${previous.permit_id}::uuid
    `;
    return { permitId, replacedExpired: true };
    });
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002') {
      throw new Error('PERMIT_ALREADY_ACTIVE');
    }
    throw error;
  }
}

export function startHeartbeat(
  runId: string,
  lockClient: Prisma.TransactionClient,
  update: () => Promise<void>,
  intervalMs = 2_000,
): { stop: () => Promise<void> } {
  let stopped = false;
  let failure: unknown;
  let pending = Promise.resolve();
  const pulse = () => {
    pending = pending.then(async () => {
      if (stopped || failure) return;
      try {
        await assertLockHeld(lockClient);
        await update();
      } catch (error) {
        failure = error;
      }
    });
  };
  pulse();
  const timer = setInterval(pulse, intervalMs);
  timer.unref();
  return {
    async stop() {
      stopped = true;
      clearInterval(timer);
      await pending;
      if (failure) throw new Error(`CUTOVER_HEARTBEAT_FAILED:${runId}`, { cause: failure });
    },
  };
}
