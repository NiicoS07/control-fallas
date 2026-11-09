import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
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
