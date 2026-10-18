// Postgres efímero en un contenedor Docker propio y descartable, con nombre
// y base de datos aleatorios. Nunca usa `control-fallas-postgres` (ese
// nombre es de un contenedor persistente de otro flujo, no de esta prueba).
import { execFile, execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';

function exec(command, args) {
  return new Promise((resolve, reject) => execFile(command, args, { encoding: 'utf8', timeout: 20_000 }, (error, stdout, stderr) =>
    error ? reject(new Error(`${error.message}\n${stderr}`)) : resolve(stdout.trim())));
}

export async function startEphemeralPostgres() {
  const name = `cf-load-rnf10-${randomUUID().slice(0, 8)}`;
  const database = `cf_load_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
  const containerId = await exec('docker', ['run', '--detach', '--rm', '--name', name, '--publish', '127.0.0.1::5432',
    '--env', 'POSTGRES_PASSWORD=postgres', '--env', `POSTGRES_DB=${database}`, 'postgres:16-alpine']);
  const port = await exec('docker', ['inspect', '--format', '{{(index (index .NetworkSettings.Ports "5432/tcp") 0).HostPort}}', containerId]);

  for (let attempt = 0; attempt < 60; attempt++) {
    try {
      execFileSync('docker', ['exec', containerId, 'pg_isready', '-U', 'postgres', '-d', database], { stdio: 'ignore', timeout: 5_000 });
      break;
    } catch {
      if (attempt === 59) throw new Error('EPHEMERAL_POSTGRES_NOT_READY');
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }

  const databaseUrl = `postgresql://postgres:postgres@127.0.0.1:${port}/${database}`;
  return {
    containerId,
    name,
    databaseUrl,
    async stop() {
      try { execFileSync('docker', ['rm', '--force', containerId], { stdio: 'ignore', timeout: 20_000 }); } catch { /* ya no existe, o el daemon no respondió a tiempo */ }
    },
  };
}
