#!/usr/bin/env node
import { execFile, execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';

const name = `cf-cutover-test-${randomUUID().slice(0, 8)}`;
const database = `cf_ephemeral_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
let containerId;

function exec(command, args) {
  return new Promise((resolve, reject) => execFile(command, args, { encoding: 'utf8' }, (error, stdout) => error ? reject(error) : resolve(stdout.trim())));
}

try {
  containerId = await exec('docker', ['run', '--detach', '--rm', '--name', name, '--publish', '127.0.0.1::5432',
    '--env', 'POSTGRES_PASSWORD=postgres', '--env', `POSTGRES_DB=${database}`, 'postgres:16-alpine']);
  const port = await exec('docker', ['inspect', '--format', '{{(index (index .NetworkSettings.Ports "5432/tcp") 0).HostPort}}', containerId]);
  for (let attempt = 0; attempt < 60; attempt++) {
    try {
      execFileSync('docker', ['exec', containerId, 'pg_isready', '-U', 'postgres', '-d', database], { stdio: 'ignore' });
      break;
    } catch {
      if (attempt === 59) throw new Error('EPHEMERAL_POSTGRES_NOT_READY');
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
  const child = spawn('npx', ['tsx', '--test', '--test-concurrency=1', 'acceptance/test/cutover-ops.integration.test.ts'], {
    cwd: process.cwd(), stdio: 'inherit', env: { ...process.env, DATABASE_URL: `postgresql://postgres:postgres@127.0.0.1:${port}/${database}` },
  });
  const exitCode = await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code) => resolve(code ?? 1));
  });
  if (exitCode !== 0) process.exitCode = exitCode;
} finally {
  if (containerId) {
    try { execFileSync('docker', ['rm', '--force', containerId], { stdio: 'ignore' }); } catch {}
  }
}
