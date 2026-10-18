// Mide la latencia de entrega realtime: desde que una mutación HTTP (crear
// un comentario con una credencial de escritorio) responde, hasta que un
// socket autenticado la recibe como `domain.event` en el worker.
//
// Conecta 50 sockets (los 40 usuarios web soporte/admin + las 10 credenciales
// de escritorio del seed), igual que la mezcla del ticket, y dispara
// mutaciones periódicas con una de las credenciales de escritorio mientras
// dura la corrida. No reusa las conexiones de k6 (k6 no habla Socket.IO):
// corre en paralelo, como un observador independiente, mientras k6 genera la
// carga HTTP de fondo.
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { io } from 'socket.io-client';

import { loginWeb, loginDesktop, mintSocketToken } from './lib/auth.mjs';

const BASE_URL = process.env.BASE_URL || 'http://127.0.0.1:3000';
const WS_URL = process.env.WS_URL || 'http://127.0.0.1:3001';
const CREDENTIALS_FILE = process.env.CREDENTIALS_FILE;
const DURATION_MS = Number(process.env.DURATION_MS || 300000);
const MUTATION_INTERVAL_MS = Number(process.env.MUTATION_INTERVAL_MS || 3000);
const OUTPUT_FILE = process.env.OUTPUT_FILE;

const data = JSON.parse(await (await import('node:fs/promises')).readFile(CREDENTIALS_FILE, 'utf8'));

const pendientes = new Map(); // ticketId -> { t0 }
const latencias = [];
let eventosRecibidos = 0;

function onFrame(buffer) {
  let frame;
  try {
    const text = typeof buffer === 'string' ? buffer : Buffer.from(buffer).toString('utf8');
    frame = JSON.parse(text);
  } catch {
    return;
  }
  eventosRecibidos++;
  if (frame.type !== 'TicketChanged' || !frame.aggregate) return;
  const ticketId = Number(frame.aggregate.id);
  const pendiente = pendientes.get(ticketId);
  if (pendiente) {
    latencias.push(Date.now() - pendiente.t0);
    pendientes.delete(ticketId);
  }
}

async function connectWebSocket(user) {
  const cookie = await loginWeb(BASE_URL, user.email, data.password);
  const token = await mintSocketToken(BASE_URL, cookie);
  return connectWithToken(token, `web:${user.email}`);
}

function connectWithToken(token, label) {
  return new Promise((resolve, reject) => {
    const socket = io(WS_URL, { path: '/socket.io/', auth: { token }, transports: ['websocket'], reconnection: false, timeout: 10000 });
    socket.on('connect', () => resolve(socket));
    socket.on('connect_error', (err) => reject(new Error(`SOCKET_CONNECT_FAILED ${label}: ${err.message}`)));
    socket.on('domain.event', onFrame);
  });
}

async function dispararMutacion(desktopToken, ticketId) {
  const t0 = Date.now();
  pendientes.set(ticketId, { t0 });
  const res = await fetch(`${BASE_URL}/api/tickets/${ticketId}/comentarios`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${desktopToken}`, 'idempotency-key': randomUUID() },
    body: JSON.stringify({ mensaje: `Latencia realtime ${randomUUID()}` }),
  });
  console.log(`[realtime-latency] mutacion ticket=${ticketId} status=${res.status}`);
  if (!res.ok) pendientes.delete(ticketId);
}

function percentile(arr, p) {
  if (arr.length === 0) return null;
  const sorted = [...arr].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
}

async function main() {
  console.log(`[realtime-latency] conectando ${data.webUsers.length} sockets web + ${data.desktopCredentials.length} de escritorio...`);
  const sockets = [];
  const errores = [];

  for (const user of data.webUsers) {
    try { sockets.push(await connectWebSocket(user)); } catch (e) { errores.push(String(e.message || e)); }
  }
  const tokenPorUsername = new Map();
  for (const username of data.desktopCredentials) {
    try {
      const token = await loginDesktop(BASE_URL, username, data.password);
      tokenPorUsername.set(username, token);
      sockets.push(await connectWithToken(token, `desktop:${username}`));
    } catch (e) { errores.push(String(e.message || e)); }
  }
  console.log(`[realtime-latency] ${sockets.length} sockets conectados, ${errores.length} fallos de conexión`);

  // `authorize()` (TICKET_COMMENT) solo deja comentar a admin, al soporte
  // asignado o a la credencial que reportó el ticket: cada ticket abierto del
  // seed trae la credencial "dueña" exacta (ver prisma/load-test-seed.ts), así
  // que la mutación tiene que usar esa credencial y no una cualquiera.
  const ticketsAbiertos = (data.ticketsAbiertos || []).filter((t) => tokenPorUsername.has(t.username));
  let cursor = 0;
  const timer = setInterval(() => {
    if (!ticketsAbiertos.length) return;
    const { id: ticketId, username } = ticketsAbiertos[cursor % ticketsAbiertos.length];
    cursor++;
    dispararMutacion(tokenPorUsername.get(username), ticketId).catch((e) => errores.push(String(e.message || e)));
  }, MUTATION_INTERVAL_MS);

  await new Promise((resolve) => setTimeout(resolve, DURATION_MS));
  clearInterval(timer);
  await new Promise((resolve) => setTimeout(resolve, 5000)); // drena entregas en vuelo
  for (const socket of sockets) socket.close();

  const resultado = {
    socketsConectados: sockets.length,
    erroresConexion: errores.slice(0, 20),
    eventosRecibidos,
    mutacionesSinRespuestaATiempo: pendientes.size,
    muestras: latencias.length,
    latenciaMs: {
      p50: percentile(latencias, 0.5),
      p95: percentile(latencias, 0.95),
      p99: percentile(latencias, 0.99),
      max: latencias.length ? Math.max(...latencias) : null,
    },
  };
  console.log('[realtime-latency]', JSON.stringify(resultado, null, 2));
  if (OUTPUT_FILE) writeFileSync(OUTPUT_FILE, JSON.stringify(resultado, null, 2));
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
