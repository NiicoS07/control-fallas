#!/usr/bin/env node
import { access, readFile } from 'node:fs/promises';

const allowLocal = process.argv.includes('--allow-local');
const requiredEnvironment = [
  'DATABASE_URL', 'CF_ENVIRONMENT_NAME', 'CF_EXPECTED_DB_FINGERPRINT',
  'NEXTAUTH_URL', 'NEXTAUTH_SECRET', 'AUTH_TOKEN_HMAC_SECRET',
  'AUTH_MAIL_ENCRYPTION_KEY', 'NEXT_PUBLIC_WS_URL', 'CF_INTERNAL_EVENT_KEYS',
  'PUSH_DEVICE_ENCRYPTION_KEY', 'PUSH_DEVICE_DEDUPE_KEY',
];
const errors = [];

for (const name of requiredEnvironment) if (!process.env[name]?.trim()) errors.push(`MISSING_ENV:${name}`);

function requirePublicUrl(name, protocols) {
  try {
    const url = new URL(process.env[name]);
    if (!protocols.includes(url.protocol)) errors.push(`INVALID_PROTOCOL:${name}:${url.protocol}`);
    if (!allowLocal && /^(localhost|127\.0\.0\.1|::1|next|postgres|realtime-worker)$/.test(url.hostname)) {
      errors.push(`NON_PUBLIC_TARGET:${name}`);
    }
  } catch {
    errors.push(`INVALID_URL:${name}`);
  }
}

if (process.env.NEXTAUTH_URL) requirePublicUrl('NEXTAUTH_URL', ['https:']);
if (process.env.NEXT_PUBLIC_WS_URL) requirePublicUrl('NEXT_PUBLIC_WS_URL', ['wss:']);
if (process.env.NEXTAUTH_URL && process.env.NEXT_PUBLIC_WS_URL) {
  const httpsHost = new URL(process.env.NEXTAUTH_URL).host;
  const wssHost = new URL(process.env.NEXT_PUBLIC_WS_URL).host;
  if (httpsHost !== wssHost) errors.push('PUBLIC_ORIGIN_HOST_MISMATCH');
}

for (const path of [
  'prisma/migrations/20260826110000_acceptance_cutover_guards/migration.sql',
  'acceptance/cf-migrate.ts', 'acceptance/lib/cutover-ops.ts', 'acceptance/ops-bootstrap.sql',
  'acceptance/Dockerfile.migrate', 'acceptance/cf-migrate-entrypoint.sh',
  'acceptance/validate-realtime-manifest.mjs', 'acceptance/materialize-manifest-bundle.mjs',
  'acceptance/smoke-public.mjs', 'acceptance/cross-tenant-smoke.mjs',
  'docs/realtime-cold-cutover-runbook.md',
]) {
  try { await access(path); } catch { errors.push(`MISSING_FILE:${path}`); }
}

try {
  const compose = await readFile('docker-compose.yml', 'utf8');
  for (const token of ['cf_postgres', 'cf_next', 'cf_realtime_worker', 'cf_nginx', '/socket.io/', 'NEXT_PUBLIC_WS_URL']) {
    if (!compose.includes(token) && !(token === '/socket.io/')) errors.push(`COMPOSE_CONTRACT_MISSING:${token}`);
  }
  const nginx = await readFile('nginx/nginx.conf', 'utf8');
  for (const token of ['location /socket.io/', 'location /ws/health', 'proxy_set_header Upgrade']) {
    if (!nginx.includes(token)) errors.push(`NGINX_CONTRACT_MISSING:${token}`);
  }
  if (/location \/internal\//.test(nginx)) errors.push('NGINX_EXPOSES_INTERNAL_EVENTS');
} catch (error) {
  errors.push(`CONFIG_READ_FAILED:${error.message}`);
}

const result = { status: errors.length ? 'fail' : 'pass', allowLocal, checkedAt: new Date().toISOString(), errors };
process.stdout.write(`${JSON.stringify(result)}\n`);
if (errors.length) process.exitCode = 1;
