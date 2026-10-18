#!/usr/bin/env node
// Orquestador de punta a punta de la prueba de carga RNF09/RNF10/RNF14:
// Postgres efímero -> migrate -> seed de volumen -> next build + next start
// (producción) -> realtime-worker -> k6 (sostenida y pico) + latencia
// realtime en paralelo -> informe -> apaga todo. Un solo comando
// (`npm run load:test`), sin dejar nada vivo al terminar.
//
// LOAD_TEST_SMOKE=1 corre un perfil minúsculo (segundos, pocos datos) para
// validar que todo el cableado funciona antes de la corrida real.
import { spawn, execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync, createWriteStream } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { ensureK6 } from './lib/ensure-k6.mjs';
import { startEphemeralPostgres } from './lib/ephemeral-postgres.mjs';
import { ProcessMonitor, dockerStats } from './lib/proc-stats.mjs';
import { summarizeK6Jsonl } from './lib/summarize-k6.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const LOAD_DIR = path.join(ROOT, 'acceptance/load');
const OUT_DIR = path.join(LOAD_DIR, '.out');
const LOG_DIR = path.join(OUT_DIR, 'logs');
mkdirSync(LOG_DIR, { recursive: true });

const SMOKE = process.env.LOAD_TEST_SMOKE === '1';
const BASE_URL = 'http://127.0.0.1:3000';
const WS_URL = 'http://127.0.0.1:3001';

// Duraciones totales por fase: deben coincidir con los `stages` de
// acceptance/load/k6/scenarios.js (navegacion), para que realtime-latency.mjs
// corra exactamente mientras dura cada fase de k6.
const PHASE_DURATION_MS = { smoke: 20_000, sostenida: 390_000, pico: 100_000 };

function secret() { return randomBytes(32).toString('base64'); }

function runToCompletion(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], ...opts });
    let out = '', err = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', reject);
    child.on('exit', (code) => (code === 0 ? resolve({ code, out, err }) : reject(new Error(`${cmd} ${args.join(' ')} exit=${code}\n${err.slice(-4000)}`))));
  });
}

function runCapturingExit(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], ...opts });
    let out = '', err = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', reject);
    child.on('exit', (code) => resolve({ code, out, err }));
  });
}

function spawnServer(cmd, args, opts, logFile) {
  // `detached: true` pone al hijo como líder de su propio grupo de procesos:
  // `next start` no exec-ea el server, lo bifurca en un `next-server` hijo
  // que sobrevive un SIGTERM al wrapper (se confirmó: quedó corriendo y con
  // el puerto 3000 tomado tras "detener" el proceso). stopChild() manda la
  // señal al grupo completo (`-pid`) para alcanzar también a ese hijo.
  const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], detached: true, ...opts });
  const logStream = createWriteStream(logFile);
  child.stdout.pipe(logStream);
  child.stderr.pipe(logStream);
  return child;
}

async function waitHttp(url, timeoutMs) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch { /* todavía no levanta */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`TIMEOUT esperando ${url}`);
}

function killGroup(pid, signal) {
  try { process.kill(-pid, signal); } catch { /* el grupo ya no existe */ }
  try { process.kill(pid, signal); } catch { /* el proceso ya no existe */ }
}

async function stopChild(child) {
  if (!child || child.exitCode !== null) return;
  const pid = child.pid;
  killGroup(pid, 'SIGTERM');
  await new Promise((resolve) => {
    const timer = setTimeout(() => { killGroup(pid, 'SIGKILL'); resolve(); }, 8000);
    child.once('exit', () => { clearTimeout(timer); resolve(); });
  });
  // `next start` deja vivo el `next-server` que bifurcó aunque el wrapper ya
  // haya salido; un SIGKILL de cierre al grupo completo cubre ese caso.
  killGroup(pid, 'SIGKILL');
}

async function runPhase(phase, k6Path, baseEnv, credentialsPath) {
  const durationMs = PHASE_DURATION_MS[phase];
  const realtimeOut = path.join(OUT_DIR, `realtime-${phase}.json`);
  const realtime = spawn('node', [path.join(LOAD_DIR, 'realtime-latency.mjs')], {
    cwd: ROOT,
    env: {
      ...process.env, BASE_URL, WS_URL, CREDENTIALS_FILE: credentialsPath,
      DURATION_MS: String(durationMs), MUTATION_INTERVAL_MS: '3000', OUTPUT_FILE: realtimeOut,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const realtimeLog = createWriteStream(path.join(LOG_DIR, `realtime-${phase}.log`));
  realtime.stdout.pipe(realtimeLog);
  realtime.stderr.pipe(realtimeLog);

  const k6RawPath = path.join(OUT_DIR, `k6-${phase}-raw.jsonl`);
  const k6SummaryPath = path.join(OUT_DIR, `k6-${phase}-summary.json`);
  const k6Args = [
    'run',
    `--out`, `json=${k6RawPath}`,
    `--summary-export=${k6SummaryPath}`,
    '-e', `PROFILE=${phase}`,
    '-e', `BASE_URL=${BASE_URL}`,
    '-e', `CREDENTIALS_FILE=${credentialsPath}`,
    path.join(LOAD_DIR, 'k6/scenarios.js'),
  ];
  const k6Result = await runCapturingExit(k6Path, k6Args, { cwd: ROOT, env: baseEnv });
  writeFileSync(path.join(LOG_DIR, `k6-${phase}.log`), `${k6Result.out}\n${k6Result.err}`);

  const realtimeExit = await new Promise((resolve) => realtime.once('exit', (code) => resolve(code)));

  let httpSummary = null;
  try { httpSummary = await summarizeK6Jsonl(k6RawPath); } catch (e) { httpSummary = { error: String(e) }; }

  let realtimeLatency;
  try {
    const { readFileSync } = await import('node:fs');
    realtimeLatency = JSON.parse(readFileSync(realtimeOut, 'utf8'));
  } catch (e) { realtimeLatency = { error: String(e) }; }

  return {
    k6ExitCode: k6Result.code,
    realtimeExitCode: realtimeExit,
    http: httpSummary,
    realtimeLatencyMs: realtimeLatency,
  };
}

async function main() {
  const report = { startedAt: new Date().toISOString(), smoke: SMOKE, machine: {}, phases: {} };
  report.machine.loadavgInicio = os.loadavg();
  report.machine.cpuCount = os.cpus().length;
  report.machine.totalMemGb = Math.round(os.totalmem() / 1024 / 1024 / 1024);
  try {
    report.machine.dockerPsInicio = execFileSync('docker', ['ps', '--format', '{{.Names}}\t{{.Image}}\t{{.Status}}'], { encoding: 'utf8', timeout: 10_000 });
  } catch (e) { report.machine.dockerPsInicio = `error: ${e.message}`; }

  let k6Path = null;
  try { k6Path = await ensureK6(path.join(LOAD_DIR, '.bin')); } catch (e) { report.k6DownloadError = String(e); }

  const pg = await startEphemeralPostgres();
  report.postgres = { container: pg.name };

  const NEXTAUTH_SECRET = secret();
  const baseEnv = {
    ...process.env,
    DATABASE_URL: pg.databaseUrl,
    NODE_ENV: 'production',
    PORT: '3000',
    NEXTAUTH_URL: BASE_URL,
    NEXTAUTH_SECRET,
    AUTH_TOKEN_HMAC_SECRET: secret(),
    AUTH_MAIL_ENCRYPTION_KEY: secret(),
    NEXT_PUBLIC_REALTIME_PROVIDER: 'socket',
    NEXT_PUBLIC_WS_URL: WS_URL,
    RESEND_API_KEY: 're_dummy_load_test',
    EMAIL_FROM: 'noreply@loadtest.local',
    GMAIL_USER: 'loadtest@example.com',
    GMAIL_APP_PASSWORD: 'dummy-app-password',
  };

  let webChild = null, workerChild = null, webMonitor = null, workerMonitor = null;
  // Red de seguridad: si alguien interrumpe la corrida (Ctrl+C / SIGTERM), se
  // intenta igual apagar los procesos y el contenedor antes de salir. El
  // camino normal (sin interrupción) limpia en el `finally` de abajo.
  const onSignal = async () => {
    try { await stopChild(webChild); } catch { /* ya no corre */ }
    try { await stopChild(workerChild); } catch { /* ya no corre */ }
    try { await pg.stop(); } catch { /* ya no corre */ }
    process.exit(130);
  };
  process.on('SIGINT', onSignal);
  process.on('SIGTERM', onSignal);
  try {
    if (!k6Path) throw new Error('K6_UNAVAILABLE: no se pudo descargar k6 y no hay fallback con autocannon implementado en esta corrida');

    console.log('[run] prisma migrate deploy...');
    await runToCompletion(path.join(ROOT, 'node_modules/.bin/prisma'), ['migrate', 'deploy', '--schema=prisma/schema.prisma'], { cwd: ROOT, env: baseEnv });

    console.log('[run] seed de volumen...');
    const seedEnv = { ...baseEnv };
    if (SMOKE) {
      Object.assign(seedEnv, {
        LOAD_TEST_LABS: '3', LOAD_TEST_EQUIPOS: '30', LOAD_TEST_TICKETS_HISTORICOS: '20',
        LOAD_TEST_TICKETS_ABIERTOS: '5', LOAD_TEST_ADMINS: '2', LOAD_TEST_SOPORTE: '3', LOAD_TEST_DESKTOP: '2',
      });
    }
    const seedResult = await runToCompletion(path.join(ROOT, 'node_modules/.bin/tsx'), ['prisma/load-test-seed.ts'], { cwd: ROOT, env: seedEnv });
    const seedLine = seedResult.out.trim().split('\n').filter(Boolean).pop();
    const credentials = JSON.parse(seedLine);
    const credentialsPath = path.join(OUT_DIR, 'credentials.json');
    writeFileSync(credentialsPath, JSON.stringify(credentials, null, 2));
    report.seed = credentials.counts;

    console.log('[run] next build (produccion)...');
    await runToCompletion(path.join(ROOT, 'node_modules/.bin/next'), ['build'], { cwd: path.join(ROOT, 'apps/web'), env: baseEnv });

    console.log('[run] next start...');
    webChild = spawnServer(path.join(ROOT, 'node_modules/.bin/next'), ['start', '-p', '3000'], { cwd: path.join(ROOT, 'apps/web'), env: baseEnv }, path.join(LOG_DIR, 'web.log'));
    await waitHttp(`${BASE_URL}/api/health`, 60_000);

    console.log('[run] realtime-worker...');
    // El worker se autollama por HTTP (HMAC) de outbox -> /internal/events
    // -> socket_acceptances -> emit; sin esta llave el tick queda
    // deshabilitado ("dispatch loop disabled") y nunca se entrega nada por
    // socket, aunque los sockets conecten bien.
    const workerEnv = { ...baseEnv, WS_PORT: '3001', CF_INTERNAL_EVENT_KEYS: `loadtest:${secret()}` };
    workerChild = spawnServer('node', ['src/index.js'], { cwd: path.join(ROOT, 'apps/realtime-worker'), env: workerEnv }, path.join(LOG_DIR, 'worker.log'));
    await waitHttp(`${WS_URL}/livez`, 30_000);

    webMonitor = new ProcessMonitor(webChild.pid, 'web').start(2000);
    workerMonitor = new ProcessMonitor(workerChild.pid, 'worker').start(2000);

    if (process.env.LOAD_TEST_DEBUG_PAUSE_MS) {
      console.log(`[run] DEBUG pausa de ${process.env.LOAD_TEST_DEBUG_PAUSE_MS}ms antes de las fases (credentials en ${path.join(OUT_DIR, 'credentials.json')})`);
      await new Promise((r) => setTimeout(r, Number(process.env.LOAD_TEST_DEBUG_PAUSE_MS)));
    }

    const phases = SMOKE ? ['smoke'] : ['sostenida', 'pico'];
    for (const phase of phases) {
      console.log(`[run] fase ${phase} (duracion ${PHASE_DURATION_MS[phase] / 1000}s)...`);
      report.phases[phase] = await runPhase(phase, k6Path, baseEnv, credentialsPath);
      if (phase !== phases[phases.length - 1]) await new Promise((r) => setTimeout(r, 10_000));
    }

    report.postgresDockerStats = dockerStats(pg.containerId);
    report.webProcess = webMonitor.stop();
    report.workerProcess = workerMonitor.stop();
    report.machine.loadavgFin = os.loadavg();
    try {
      report.machine.dockerPsFin = execFileSync('docker', ['ps', '--format', '{{.Names}}\t{{.Image}}\t{{.Status}}'], { encoding: 'utf8', timeout: 10_000 });
    } catch (e) { report.machine.dockerPsFin = `error: ${e.message}`; }
  } finally {
    if (webMonitor) webMonitor.stop();
    if (workerMonitor) workerMonitor.stop();
    await stopChild(webChild);
    await stopChild(workerChild);
    await pg.stop();
  }

  report.finishedAt = new Date().toISOString();
  writeFileSync(path.join(OUT_DIR, 'report.json'), JSON.stringify(report, null, 2));
  console.log(`[run] listo. Informe crudo en ${path.join(OUT_DIR, 'report.json')}`);
}

main().catch((error) => {
  console.error('[run] FALLO:', error);
  process.exitCode = 1;
});
