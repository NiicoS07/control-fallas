import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, cpSync, readFileSync, rmSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import test from 'node:test';

const root = path.resolve(__dirname, '../../..');
const migration = '20261109010000_credential_per_laboratory';

test('Postgres migration preserves ambiguous credentials and historical tickets, derives every PC, and rolls back', { skip: !process.env.CREDENTIAL_TEST_CONTAINER }, () => {
  const container = process.env.CREDENTIAL_TEST_CONTAINER!;
  assert.match(container, /^credential-lab-test-/);
  assert.equal(execFileSync('docker', ['inspect', '--format', '{{ index .Config.Labels "credential-lab-ephemeral" }}', container], { encoding: 'utf8' }).trim(), 'true');
  const database = `credential_migration_${randomUUID().replace(/-/g, '')}`;
  const directory = mkdtempSync(path.join(tmpdir(), 'credential-migration-'));
  const sql = (statement: string, db = database) => execFileSync('docker', ['exec', '-i', container, 'psql', '-U', 'postgres', '-d', db, '-v', 'ON_ERROR_STOP=1', '-At'], { input: statement, encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 });
  sql(`CREATE DATABASE "${database}"`, 'postgres');
  try {
    cpSync(path.join(root, 'prisma/schema.prisma'), path.join(directory, 'schema.prisma'));
    for (const name of readdirSync(path.join(root, 'prisma/migrations'))) {
      if (name === migration) continue;
      cpSync(path.join(root, 'prisma/migrations', name), path.join(directory, 'migrations', name), { recursive: true });
    }
    const url = new URL(process.env.DATABASE_URL!); url.pathname = `/${database}`;
    execFileSync(path.join(root, 'node_modules/.bin/prisma'), ['migrate', 'deploy', '--schema', path.join(directory, 'schema.prisma')], { env: { ...process.env, DATABASE_URL: url.toString() }, stdio: 'pipe' });
    sql(`
      INSERT INTO "Tenant" (id,slug,nombre,"updatedAt") VALUES ('foreign','foreign','Foreign',now());
      INSERT INTO "Laboratorio" (id,nombre,"tenantId","updatedAt")
        SELECT n,'Lab '||n,CASE WHEN n=6 THEN 'foreign' ELSE 'tenant_default' END,now() FROM generate_series(1,6) n;
      INSERT INTO "Aula" (id,nombre,"updatedAt") VALUES (1,'Legacy classroom',now());
      INSERT INTO "TipoEquipo" (id,nombre,"updatedAt") VALUES (1,'PC',now());
      INSERT INTO "CredencialDocente" (id,username,"passwordHash",activo,"createdAt","updatedAt") VALUES
        ('single','single','hash',true,'2020-01-01',now()), ('none','none','hash',true,'2020-01-01',now()),
        ('multi','multi','hash',true,'2020-01-01',now()), ('winner','winner','hash',true,'2020-01-01',now()),
        ('loser','loser','hash',true,'2021-01-01',now()), ('inactive','inactive','hash',false,'2010-01-01',now()),
        ('mixed','mixed','hash',true,'2020-01-01',now()), ('classroom','classroom','hash',true,'2020-01-01',now());
      INSERT INTO "Equipo" (id,"tipoId","laboratorioId","credencialDocenteId","updatedAt") VALUES
        (101,1,1,'single',now()), (102,1,1,NULL,now()), (103,1,2,'multi',now()), (104,1,3,'multi',now()),
        (105,1,4,'winner',now()), (106,1,4,'loser',now()), (107,1,4,'inactive',now()),
        (108,1,5,'mixed',now()), (109,1,NULL,'mixed',now());
      INSERT INTO "Equipo" (id,"tipoId","aulaId","credencialDocenteId","updatedAt") VALUES (110,1,1,'classroom',now());
      INSERT INTO "Ticket" (id,titulo,"reportadoPor","updatedAt","fechaActualizacion") VALUES (100,'Historical','loser',now(),now());
    `);
    sql(readFileSync(path.join(root, 'prisma/migrations', migration, 'migration.sql'), 'utf8'));
    const credentials = JSON.parse(sql(`SELECT json_agg(c ORDER BY id) FROM (SELECT id,"laboratorioId",activo,"revisionAsignacion","authEpoch" FROM "CredencialDocente") c`).trim());
    const byId = new Map<string, any>(credentials.map((c: any) => [c.id, c]));
    assert.equal(credentials.length, 8);
    assert.equal(byId.get('single').laboratorioId, 1);
    assert.equal(byId.get('winner').laboratorioId, 4);
    for (const id of ['none', 'multi', 'loser', 'inactive', 'mixed', 'classroom']) assert.equal(byId.get(id).laboratorioId, null);
    assert.equal(byId.get('none').revisionAsignacion, 'SIN_EQUIPOS');
    assert.equal(byId.get('multi').revisionAsignacion, 'VARIOS_LABORATORIOS');
    assert.equal(byId.get('loser').revisionAsignacion, 'LABORATORIO_CON_OTRA_CREDENCIAL');
    assert.equal(byId.get('mixed').revisionAsignacion, 'SIN_LABORATORIO');
    assert.equal(byId.get('inactive').activo, false);
    assert.equal(byId.get('loser').activo, true);
    assert.ok(credentials.every((c: any) => c.authEpoch === 1));
    assert.equal(sql(`SELECT "reportadoPor" FROM "Ticket" WHERE id=100`).trim(), 'loser');
    assert.equal(sql(`SELECT "credencialDocenteId" FROM "Equipo" WHERE id=102`).trim(), 'single');
    sql(`INSERT INTO "Equipo" (id,"tipoId","laboratorioId","updatedAt") VALUES (111,1,1,now())`);
    assert.equal(sql(`SELECT "credencialDocenteId" FROM "Equipo" WHERE id=111`).trim(), 'single');
    // No direct write can create an owner contradicting the lab.
    sql(`UPDATE "Equipo" SET "credencialDocenteId"='loser' WHERE id=111`);
    assert.equal(sql(`SELECT "credencialDocenteId" FROM "Equipo" WHERE id=111`).trim(), 'single');
    // A post-deploy move must not restore access to a different laboratory.
    sql(`UPDATE "Equipo" SET "laboratorioId"=2 WHERE id=101`);
    // New credential identities and passwords survive rollback as well.
    sql(`INSERT INTO "CredencialDocente" (id,username,"passwordHash","laboratorioId","updatedAt") VALUES ('new','new','new-hash',5,now())`);
    sql(readFileSync(path.join(root, 'prisma/rollback', `${migration}.sql`), 'utf8'));
    assert.equal(sql(`SELECT count(*) FROM "Equipo" e JOIN credential_lab_migration_equipment b USING(id) WHERE e."laboratorioId" IS NOT DISTINCT FROM b."laboratorioId" AND e."aulaId" IS NOT DISTINCT FROM b."aulaId" AND e."credencialDocenteId" IS DISTINCT FROM b."credencialDocenteId"`).trim(), '0');
    assert.equal(sql(`SELECT "reportadoPor" FROM "Ticket" WHERE id=100`).trim(), 'loser');
    assert.equal(sql(`SELECT count(*) FROM "CredencialDocente" WHERE "authEpoch"=2`).trim(), '8');
    assert.equal(sql(`SELECT count(*) FROM "Equipo" WHERE id=111 AND "credencialDocenteId" IS NULL`).trim(), '1');
    assert.equal(sql(`SELECT count(*) FROM "Equipo" WHERE id=101 AND "laboratorioId"=2 AND "credencialDocenteId" IS NULL`).trim(), '1');
    assert.equal(sql(`SELECT "passwordHash" FROM "CredencialDocente" WHERE id='new'`).trim(), 'new-hash');
  } finally {
    rmSync(directory, { recursive: true, force: true });
    sql(`DROP DATABASE "${database}" WITH (FORCE)`, 'postgres');
  }
});

test('Prisma deploy → rollback → reapply → rollback preserves revocation history and repeated rollback is a no-op', { skip: !process.env.CREDENTIAL_TEST_CONTAINER }, () => {
  const container = process.env.CREDENTIAL_TEST_CONTAINER!;
  assert.match(container, /^credential-lab-test-/);
  assert.equal(execFileSync('docker', ['inspect', '--format', '{{ index .Config.Labels "credential-lab-ephemeral" }}', container], { encoding: 'utf8' }).trim(), 'true');
  const database = `credential_cycle_${randomUUID().replace(/-/g, '')}`;
  const directory = mkdtempSync(path.join(tmpdir(), 'credential-cycle-'));
  const runSql = (statement: string, db = database) => {
    const result = spawnSync('docker', ['exec', '-i', container, 'psql', '-X', '-U', 'postgres', '-d', db, '-v', 'ON_ERROR_STOP=1', '-At'], { input: statement, encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 });
    assert.equal(result.status, 0, result.stderr);
    return result;
  };
  const sql = (statement: string) => runSql(statement).stdout.trim();
  const url = new URL(process.env.DATABASE_URL!); url.pathname = `/${database}`;
  const deploy = (schema: string) => execFileSync(path.join(root, 'node_modules/.bin/prisma'), ['migrate', 'deploy', '--schema', schema], { env: { ...process.env, DATABASE_URL: url.toString() }, stdio: 'pipe', encoding: 'utf8' });
  const rollback = readFileSync(path.join(root, 'prisma/rollback', `${migration}.sql`), 'utf8');
  const epochs = () => sql(`SELECT json_agg(c ORDER BY id) FROM (SELECT id,"authEpoch" FROM "CredencialDocente") c`);
  const revocations = () => JSON.parse(sql(`SELECT json_agg(c ORDER BY "controlId") FROM (SELECT "controlId","principalId","authEpoch" FROM principal_revocations) c`)) as Array<{ controlId: string; principalId: string; authEpoch: number }>;
  runSql(`CREATE DATABASE "${database}"`, 'postgres');
  try {
    cpSync(path.join(root, 'prisma/schema.prisma'), path.join(directory, 'schema.prisma'));
    for (const name of readdirSync(path.join(root, 'prisma/migrations'))) {
      if (name !== migration) cpSync(path.join(root, 'prisma/migrations', name), path.join(directory, 'migrations', name), { recursive: true });
    }
    deploy(path.join(directory, 'schema.prisma'));
    sql(`
      INSERT INTO "Laboratorio" (id,nombre,"updatedAt") SELECT n,'Lab '||n,now() FROM generate_series(1,7) n;
      INSERT INTO "TipoEquipo" (id,nombre,"updatedAt") VALUES (1,'PC',now());
      INSERT INTO "Aula" (id,nombre,"updatedAt") VALUES (1,'Legacy classroom',now());
      INSERT INTO "CredencialDocente" (id,username,"passwordHash",activo,"createdAt","updatedAt") VALUES
        ('single','single','h',true,'2020-01-01',now()), ('none','none','h',true,'2020-01-01',now()),
        ('multi','multi','h',true,'2020-01-01',now()),
        ('tie-a','tie-a','h',true,'2020-01-01',now()), ('tie-b','tie-b','h',true,'2020-01-01',now()),
        ('inactive-old','inactive-old','h',false,'2000-01-01',now()), ('active-new','active-new','h',true,'2024-01-01',now()),
        ('unplaced','unplaced','h',true,'2020-01-01',now()), ('mixed','mixed','h',true,'2020-01-01',now()),
        ('inactive-only','inactive-only','h',false,'2020-01-01',now()), ('classroom','classroom','h',true,'2020-01-01',now());
      INSERT INTO "Equipo" (id,"tipoId","laboratorioId","credencialDocenteId","updatedAt") VALUES
        (1,1,1,'single',now()), (2,1,1,NULL,now()), (3,1,2,'multi',now()), (4,1,3,'multi',now()),
        (5,1,4,'tie-b',now()), (6,1,4,'tie-a',now()), (7,1,5,'inactive-old',now()), (8,1,5,'active-new',now()),
        (9,1,NULL,'unplaced',now()), (10,1,6,'mixed',now()), (11,1,NULL,'mixed',now()), (12,1,7,'inactive-only',now());
      INSERT INTO "Equipo" (id,"tipoId","aulaId","credencialDocenteId","updatedAt") VALUES (13,1,1,'classroom',now());
      INSERT INTO "Ticket" (id,titulo,"reportadoPor","updatedAt","fechaActualizacion") VALUES (1,'Historical','tie-b',now(),now());
    `);
    const originalOwners = sql(`SELECT json_agg(e ORDER BY id) FROM (SELECT id,"credencialDocenteId" FROM "Equipo") e`);
    const assertMigrated = (epoch: number) => {
      const rows = JSON.parse(sql(`SELECT json_agg(c ORDER BY id) FROM (SELECT id,"laboratorioId","revisionAsignacion",activo,"authEpoch" FROM "CredencialDocente") c`)) as any[];
      const byId = new Map(rows.map(c => [c.id, c]));
      assert.equal(rows.length, 11);
      for (const [id, lab] of [['single', 1], ['tie-a', 4], ['active-new', 5], ['inactive-only', 7]] as const) assert.equal(byId.get(id).laboratorioId, lab);
      for (const id of ['none', 'multi', 'tie-b', 'inactive-old', 'unplaced', 'mixed', 'classroom']) assert.equal(byId.get(id).laboratorioId, null);
      assert.equal(byId.get('none').revisionAsignacion, 'SIN_EQUIPOS');
      assert.equal(byId.get('multi').revisionAsignacion, 'VARIOS_LABORATORIOS');
      for (const id of ['unplaced', 'mixed', 'classroom']) assert.equal(byId.get(id).revisionAsignacion, 'SIN_LABORATORIO');
      for (const id of ['tie-b', 'inactive-old']) assert.equal(byId.get(id).revisionAsignacion, 'LABORATORIO_CON_OTRA_CREDENCIAL');
      assert.equal(byId.get('inactive-only').activo, false);
      assert.equal(byId.get('inactive-old').activo, false);
      assert.ok(rows.every(c => c.authEpoch === epoch));
      assert.equal(sql(`SELECT "credencialDocenteId" FROM "Equipo" WHERE id=2`), 'single');
      assert.equal(sql(`SELECT count(*) FROM _prisma_migrations WHERE migration_name='${migration}' AND finished_at IS NOT NULL AND rolled_back_at IS NULL`), '1');
      assert.equal(sql(`SELECT count(*) FROM _prisma_migrations WHERE finished_at IS NULL AND rolled_back_at IS NULL`), '0');
    };
    const assertRolledBack = (epoch: number) => {
      assert.equal(sql(`SELECT json_agg(e ORDER BY id) FROM (SELECT id,"credencialDocenteId" FROM "Equipo") e`), originalOwners);
      assert.equal(sql(`SELECT count(*) FROM "CredencialDocente" WHERE "authEpoch"=${epoch}`), '11');
      assert.equal(sql(`SELECT "reportadoPor" FROM "Ticket" WHERE id=1`), 'tie-b');
    };
    const assertRepeatedRollback = () => {
      const beforeEpochs = epochs(); const beforeRevocations = revocations();
      const repeated = runSql(rollback);
      assert.match(repeated.stderr, /ya revertida.*no se modificaron datos ni revocaciones/);
      assert.equal(epochs(), beforeEpochs);
      assert.deepEqual(revocations(), beforeRevocations);
    };

    deploy(path.join(root, 'prisma/schema.prisma'));
    assertMigrated(1);
    const firstRevocations = revocations();
    assert.equal(firstRevocations.length, 11);
    // Reproduce the worker's behavior: processed rows are retained forever.
    sql(`UPDATE principal_revocations SET status='PROCESSED',"processedAt"=now()`);
    runSql(rollback);
    assertRolledBack(2);
    assert.equal(revocations().length, 22);
    assertRepeatedRollback();

    // Exact runbook preparation: archive both backups and the successful
    // Prisma record, then delete only that completed active migration record.
    sql(`BEGIN;
      LOCK TABLE _prisma_migrations IN ACCESS EXCLUSIVE MODE;
      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = '"CredencialDocente"'::regclass
          AND attname IN ('laboratorioId','revisionAsignacion') AND NOT attisdropped) THEN
          RAISE EXCEPTION 'Ejecute y verifique el rollback antes de preparar la reaplicacion';
        END IF;
        IF EXISTS (SELECT 1 FROM _prisma_migrations WHERE finished_at IS NULL AND rolled_back_at IS NULL) THEN
          RAISE EXCEPTION 'Hay un intento fallido pendiente: inspeccionelo y resuelvalo primero';
        END IF;
        IF (SELECT count(*) FROM _prisma_migrations WHERE migration_name='${migration}'
          AND finished_at IS NOT NULL AND rolled_back_at IS NULL) <> 1 THEN
          RAISE EXCEPTION 'Se esperaba exactamente una migracion exitosa activa para archivar';
        END IF;
      END $$;
      CREATE SCHEMA credential_lab_rollback_cycle_1;
      ALTER TABLE credential_lab_migration_credentials SET SCHEMA credential_lab_rollback_cycle_1;
      ALTER TABLE credential_lab_migration_equipment SET SCHEMA credential_lab_rollback_cycle_1;
      CREATE TABLE credential_lab_rollback_cycle_1.prisma_migration_record AS
        SELECT * FROM _prisma_migrations WHERE migration_name='${migration}' AND finished_at IS NOT NULL AND rolled_back_at IS NULL;
      DELETE FROM _prisma_migrations WHERE id IN (SELECT id FROM credential_lab_rollback_cycle_1.prisma_migration_record);
      COMMIT;`);
    assert.equal(sql(`SELECT count(*) FROM credential_lab_rollback_cycle_1.prisma_migration_record`), '1');
    deploy(path.join(root, 'prisma/schema.prisma'));
    assertMigrated(3);
    assert.equal(revocations().length, 33);
    // migrate deploy itself remains idempotent and does not re-revoke.
    deploy(path.join(root, 'prisma/schema.prisma'));
    assert.equal(revocations().length, 33);
    runSql(rollback);
    assertRolledBack(4);
    const history = revocations();
    assert.equal(history.length, 44);
    assert.equal(new Set(history.map(r => r.controlId)).size, 44);
    assert.ok(firstRevocations.every(r => history.some(later => later.controlId === r.controlId)));
    for (const id of ['single', 'none', 'multi', 'unplaced', 'mixed', 'tie-a', 'tie-b', 'inactive-old', 'active-new', 'inactive-only', 'classroom']) {
      assert.deepEqual(history.filter(r => r.principalId === id).map(r => r.authEpoch).sort(), [1, 2, 3, 4]);
    }
    assert.equal(sql(`SELECT count(*) FROM principal_revocations WHERE status='PROCESSED'`), '11');
    assertRepeatedRollback();
  } finally {
    rmSync(directory, { recursive: true, force: true });
    runSql(`DROP DATABASE "${database}" WITH (FORCE)`, 'postgres');
  }
});
