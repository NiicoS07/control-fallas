import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { PrismaClient, RolUsuario, UserAccountState } from '@prisma/client';
import bcrypt from 'bcryptjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const runtime = process.env.CF_TEST_CONTAINER_RUNTIME ?? 'docker';
if (!['docker', 'podman'].includes(runtime)) throw new Error('Runtime de contenedores no permitido.');

function run(command: string, args: string[], environment = process.env, timeout = 120_000): Promise<{ status: number; output: string }> {
  return new Promise((resolve, reject) => {
    execFile(command, args, { cwd: root, env: environment, timeout, maxBuffer: 4 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (error && (typeof error.code !== 'number' || error.killed)) {
        reject(new Error(`No se pudo completar ${path.basename(command)}; diagnóstico sensible omitido.`));
        return;
      }
      resolve({ status: typeof error?.code === 'number' ? error.code : 0, output: stdout + stderr });
    });
  });
}

// El test crea su propio contenedor; no acepta DATABASE_URL del entorno.
test('seed y reconciliación protegidos en PostgreSQL efímero', { timeout: 180_000 }, async t => {
  const suffix = randomUUID().replaceAll('-', '').slice(0, 12);
  const containerName = `cf-script-safety-${suffix}`;
  const databaseName = `cf_demo_scripts_${suffix}`;
  const postgresPassword = randomBytes(24).toString('hex');
  const adminPassword = `Admin-${randomBytes(18).toString('hex')}9!`;
  const nextPassword = `Next-${randomBytes(18).toString('hex')}8!`;
  const demoPassword = `Demo-${randomBytes(18).toString('hex')}7!`;
  let prisma: PrismaClient | undefined;

  try {
    const started = await run(runtime, [
      'run', '--detach', '--rm', '--name', containerName,
      '--publish', '127.0.0.1::5432',
      '--env', `POSTGRES_PASSWORD=${postgresPassword}`,
      '--env', `POSTGRES_DB=${databaseName}`, 'docker.io/library/postgres:16-alpine',
    ]);
    assert.equal(started.status, 0, 'No se pudo iniciar el contenedor efímero.');
    const mapped = await run(runtime, ['port', containerName, '5432/tcp']);
    const port = mapped.output.trim().match(/^127\.0\.0\.1:(\d+)$/)?.[1];
    assert.ok(port, 'El contenedor debe publicar un puerto solo en loopback.');
    assert.notEqual(port, '5433');
    const databaseUrl = `postgresql://postgres:${postgresPassword}@127.0.0.1:${port}/${databaseName}`;
    const environment = { ...process.env, DATABASE_URL: databaseUrl, NODE_ENV: 'development', CF_ENVIRONMENT_NAME: 'development' };
    for (const key of ['ADMIN_PASSWORD', 'DEMO_PASSWORD', 'ALLOW_DEMO_RECONCILIATION', 'SUPERADMIN_EMAIL']) delete environment[key];

    let ready = false;
    for (let attempt = 0; attempt < 60; attempt++) {
      if ((await run(runtime, ['exec', containerName, 'pg_isready', '-U', 'postgres', '-d', databaseName])).status === 0) {
        ready = true;
        break;
      }
      await new Promise(resolve => setTimeout(resolve, 250));
    }
    assert.ok(ready, 'PostgreSQL efímero no quedó disponible.');
    const migrated = await run(path.join(root, 'node_modules/.bin/prisma'), ['migrate', 'deploy', '--schema', 'prisma/schema.prisma'], environment);
    assert.equal(migrated.status, 0, 'Falló migrate deploy sobre el contenedor efímero.');
    prisma = new PrismaClient({ datasourceUrl: databaseUrl });
    const db = prisma;
    const tsx = path.join(root, 'node_modules/.bin/tsx');

    async function snapshot(): Promise<string> {
      const tables = await db.$queryRaw<Array<{ tablename: string }>>`SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename`;
      const state = [];
      for (const { tablename } of tables) {
        const quoted = '"' + tablename.replaceAll('"', '""') + '"';
        state.push(await db.$queryRawUnsafe(`SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text), '[]'::jsonb) AS rows FROM ${quoted} t`));
      }
      return createHash('sha256').update(JSON.stringify(state)).digest('hex');
    }

    async function script(name: string, overrides: Record<string, string | undefined>) {
      const env: NodeJS.ProcessEnv = { ...environment, ...overrides };
      for (const key of Object.keys(env)) if (env[key] === undefined) delete env[key];
      const result = await run(tsx, [`prisma/${name}.ts`], env);
      for (const secret of [postgresPassword, adminPassword, nextPassword, demoPassword, databaseUrl]) {
        assert.equal(result.output.includes(secret), false, 'El script expuso un secreto en su salida.');
      }
      return result;
    }

    await t.test('seed sin contraseña, vacía o débil falla sin escribir', async () => {
      for (const value of [undefined, '', '   ', 'weak']) {
        const before = await snapshot();
        const result = await script('seed', { ADMIN_PASSWORD: value });
        assert.notEqual(result.status, 0);
        assert.ok(result.output.includes('ADMIN_PASSWORD'));
        assert.equal(await snapshot(), before);
      }
    });

    await t.test('seed válido crea la credencial sin imprimir la contraseña', async () => {
      const result = await script('seed', { ADMIN_PASSWORD: adminPassword, ADMIN_EMAIL: 'bootstrap@example.test' });
      assert.equal(result.status, 0, 'El seed válido debe completar la creación.');
      const user = await db.usuario.findUniqueOrThrow({ where: { email: 'bootstrap@example.test' }, include: { authCredential: true } });
      assert.equal(user.rol, RolUsuario.ADMIN);
      assert.ok(user.authCredential?.passwordHash);
      assert.equal(await bcrypt.compare(adminPassword, user.authCredential.passwordHash), true);
    });

    await t.test('seed repetido conserva íntegra la credencial del administrador existente', async () => {
      const before = await db.authCredential.findMany({ orderBy: { userId: 'asc' } });
      const result = await script('seed', { ADMIN_PASSWORD: nextPassword, ADMIN_EMAIL: 'another@example.test' });
      assert.equal(result.status, 0);
      assert.deepEqual(await db.authCredential.findMany({ orderBy: { userId: 'asc' } }), before);
      assert.equal(await db.usuario.count({ where: { email: 'another@example.test' } }), 0);
      const state = await snapshot();
      assert.notEqual((await script('seed', { ADMIN_PASSWORD: undefined })).status, 0);
      assert.equal(await snapshot(), state);
    });

    const allowed = { DEMO_PASSWORD: demoPassword, ALLOW_DEMO_RECONCILIATION: '1' };
    await t.test('demo rechaza habilitación incompleta o entorno no local sin provisionar ni modificar datos', async () => {
      for (const overrides of [
        { DEMO_PASSWORD: demoPassword },
        { ...allowed, ALLOW_DEMO_RECONCILIATION: undefined },
        { ...allowed, NODE_ENV: 'production' },
        { ...allowed, NODE_ENV: 'test' },
        { ...allowed, CF_ENVIRONMENT_NAME: 'staging' },
        { ...allowed, CF_ENVIRONMENT_NAME: undefined },
        { ...allowed, DEMO_PASSWORD: undefined },
        { ...allowed, DEMO_PASSWORD: '' },
        { ...allowed, DEMO_PASSWORD: 'weak' },
      ]) {
        const state = await snapshot();
        assert.notEqual((await script('reconcile-demo-users', overrides)).status, 0);
        assert.equal(await snapshot(), state);
      }
      assert.equal(await db.tenant.count({ where: { slug: 'duoc' } }), 0);
    });

    await t.test('una colisión con SUPERADMIN se rechaza antes de crear DUOC', async () => {
      const user = await db.usuario.create({ data: {
        tenantId: null, email: 'admin@inacap.example.test', rol: RolUsuario.SUPERADMIN,
        nombre: 'Platform', rut: `collision-${suffix}`, telefono: '900000000',
      } });
      const before = await snapshot();
      const result = await script('reconcile-demo-users', allowed);
      assert.notEqual(result.status, 0);
      assert.ok(result.output.includes('identidad de plataforma'));
      assert.equal(await snapshot(), before);
      await db.usuario.delete({ where: { id: user.id } });
    });

    await t.test('demo válido configura solo las instituciones demo y preserva plataforma y otros tenants', async () => {
      const hash = await bcrypt.hash(nextPassword, 12);
      const platform = await db.usuario.create({ data: {
        tenantId: null, email: 'platform@example.test', rol: RolUsuario.SUPERADMIN,
        nombre: 'Platform', rut: `platform-${suffix}`, telefono: '900000000', emailVerificado: true,
        accountState: UserAccountState.INVITED, authEpoch: 9,
        authCredential: { create: { passwordHash: hash } },
        sessions: { create: { sessionToken: randomUUID(), expires: new Date(Date.now() + 60_000) } },
      }, include: { authCredential: true, sessions: true } });
      const otherTenant = await db.tenant.create({ data: { slug: `other-${suffix}`, nombre: 'Other' } });
      const other = await db.usuario.create({ data: {
        tenantId: otherTenant.id, email: 'other@example.test', rol: RolUsuario.ADMIN,
        nombre: 'Other', rut: `other-${suffix}`, telefono: '900000000', emailVerificado: true,
        authCredential: { create: { passwordHash: hash } },
      }, include: { authCredential: true } });
      assert.equal((await script('reconcile-demo-users', allowed)).status, 0);
      assert.deepEqual(await db.usuario.findUniqueOrThrow({ where: { id: platform.id }, include: { authCredential: true, sessions: true } }), platform);
      assert.deepEqual(await db.usuario.findUniqueOrThrow({ where: { id: other.id }, include: { authCredential: true } }), other);
      assert.equal(await db.usuario.count({ where: { rol: RolUsuario.SUPERADMIN } }), 1);
      for (const email of ['admin@inacap.example.test', 'soporte01@inacap.example.test', 'admin@duoc.example.test', 'soporte01@duoc.example.test']) {
        const user = await db.usuario.findUniqueOrThrow({ where: { email }, include: { authCredential: true } });
        assert.equal(user.accountState, UserAccountState.ACTIVE);
        assert.ok(user.tenantId);
        assert.equal(await bcrypt.compare(demoPassword, user.authCredential!.passwordHash!), true);
      }
    });
  } finally {
    await prisma?.$disconnect();
    const removed = await run(runtime, ['rm', '--force', containerName]);
    assert.equal(removed.status, 0, 'No se pudo eliminar el contenedor de pruebas.');
    assert.notEqual((await run(runtime, ['inspect', containerName])).status, 0);
  }
});
