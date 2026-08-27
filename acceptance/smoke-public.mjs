#!/usr/bin/env node
import { io } from 'socket.io-client';

const baseUrl = new URL(process.env.ACCEPT_BASE_URL || '');
const websocketUrl = new URL(process.env.ACCEPT_WS_URL || '');
if (baseUrl.protocol !== 'https:' || websocketUrl.protocol !== 'wss:') throw new Error('HTTPS_WSS_REQUIRED');
if (baseUrl.host !== websocketUrl.host) throw new Error('PUBLIC_ORIGIN_HOST_MISMATCH');

const timeoutMs = Number(process.env.ACCEPT_SMOKE_TIMEOUT_MS || 10_000);
const checks = [];

async function get(path, validate) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(new URL(path, baseUrl), { signal: controller.signal, redirect: 'error' });
    const body = await response.json().catch(() => null);
    if (!response.ok || !validate(body)) throw new Error(`${path}:${response.status}`);
    checks.push({ target: path, status: response.status });
  } finally { clearTimeout(timer); }
}

await get('/api/health', (body) => body && typeof body.status === 'string');
await get('/ws/health', (body) => body?.status === 'ready' && Number.isInteger(body.contractVersion));
await get('/realtime/config', (body) => body?.schemaVersion === 1 && ['socket', 'rest_only'].includes(body.mode));

const token = process.env.ACCEPT_SOCKET_TOKEN;
if (!token) throw new Error('MISSING_ENV:ACCEPT_SOCKET_TOKEN');
await new Promise((resolve, reject) => {
  const socket = io(websocketUrl.origin, {
    path: '/socket.io/', transports: ['websocket'], auth: { token }, timeout: timeoutMs, reconnection: false,
  });
  const timer = setTimeout(() => { socket.close(); reject(new Error('WSS_CONNECT_TIMEOUT')); }, timeoutMs);
  socket.once('connect', () => { clearTimeout(timer); checks.push({ target: '/socket.io/', status: 101 }); socket.close(); resolve(); });
  socket.once('connect_error', (error) => { clearTimeout(timer); socket.close(); reject(error); });
});

process.stdout.write(`${JSON.stringify({ status: 'pass', checkedAt: new Date().toISOString(), checks })}\n`);
