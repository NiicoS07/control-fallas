require('dotenv').config();
if (!process.env.NEXTAUTH_SECRET && process.env.NODE_ENV !== 'test') {
  console.error('[realtime] Falta NEXTAUTH_SECRET / NEXTAUTH_SECRET is required. Desde apps/realtime-worker: set -a; . ../web/.env.local; set +a; WS_PORT=3002 npm run dev');
  process.exit(1);
}
if (!process.env.CF_INTERNAL_EVENT_KEYS) {
  console.warn('[realtime] WARNING: falta CF_INTERNAL_EVENT_KEYS; el despacho de eventos está deshabilitado. Cargue el entorno de apps/web/.env.local antes de iniciar el worker.');
}
const { createServer } = require('http');
const { createHmac, createHash, randomUUID, timingSafeEqual } = require('crypto');
const { Server } = require('socket.io');
const cors = require('cors');
const { realtimeCorsOptions } = require('./realtime-cors');
const corsOptions = realtimeCorsOptions();
const configCors = cors(corsOptions);
const { PrismaClient } = require('@prisma/client');
const { decode } = require('next-auth/jwt');
const { decryptPushToken, hasFcmCredentials, sendFcmDataOnly } = require('./fcm');
const { createHandshakeRejectionLogger } = require('./handshake-logger');
const handshakeRejections = createHandshakeRejectionLogger();

const prisma = new PrismaClient();
const port = Number(process.env.WS_PORT || 3002);
const leaseMs = 15_000;
const nonceTtlMs = 10 * 60_000;
const maxBody = 256 * 1024;
const realtimeMode = process.env.REALTIME_MODE === 'rest_only' ? 'rest_only' : 'socket';
const configVersion = Number(process.env.REALTIME_CONFIG_VERSION || 1);
const effectiveAt = process.env.REALTIME_EFFECTIVE_AT || new Date().toISOString();
const keys = Object.fromEntries((process.env.CF_INTERNAL_EVENT_KEYS || '').split(',').filter(Boolean).map(v => {
  const [id, secret] = v.split(':'); return [id, secret];
}));
const dispatchKeyId = Object.keys(keys)[0] || null;
const dispatchSecret = dispatchKeyId ? keys[dispatchKeyId] : null;
const dispatchUrl = process.env.CF_INTERNAL_EVENTS_URL || `http://localhost:${port}/internal/events`;
const dispatchLeaseMs = 15_000;
const dispatchBatchSize = 25;
const socketsByPrincipal = new Map();
const socketsByTenant = new Map();
let ready = false;
let currentConfig;
let dispatchWarned = false;
let metrics = { accepted: 0, rejected: 0, emitted: 0, retries: 0, revocations: 0, tenantRevocations: 0, dispatched: 0, dispatchRetries: 0, dispatchDeadLetter: 0, backlog: {} };

const hash = value => createHash('sha256').update(value).digest('hex');
const room = (tenantId, scope, resourceId) => resourceId ? `tenant:${tenantId}:${scope}:${resourceId}` : `tenant:${tenantId}:${scope}`;
const allowed = new Set(['tickets', 'map', 'ticket', 'equipment', 'lab', 'classroom', 'floor']);
const resourceScopes = new Set(['ticket', 'equipment', 'lab', 'classroom', 'floor']);

function json(res, status, value) { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(value)); }
function reject(res, status, code) { metrics.rejected++; return json(res, status, { error: code }); }
function rawBody(req) { return new Promise((resolve, reject) => { const chunks=[]; let n=0; req.on('data', c => { n += c.length; if (n > maxBody) reject(Object.assign(new Error('too large'), { status: 413 })); else chunks.push(c); }); req.on('end', () => resolve(Buffer.concat(chunks))); req.on('error', reject); }); }
function hmac(timestamp, nonce, bodyHash, secret) { return createHmac('sha256', secret).update(`POST\n/internal/events\n${timestamp}\n${nonce}\n${bodyHash}`).digest('hex'); }
function equal(a, b) { try { return timingSafeEqual(Buffer.from(a), Buffer.from(b)); } catch { return false; } }

function rejectHandshake(next, code, context = {}, reason = code) {
  handshakeRejections.log(code, context, reason);
  return next(Object.assign(new Error(code), { data: { code } }));
}

async function authenticate(socket, next) {
  let context = {};
  try {
    if (!process.env.NEXTAUTH_SECRET) return rejectHandshake(next, 'SERVER_MISCONFIGURED');
    const bearer = socket.handshake.auth?.token || socket.handshake.headers.authorization?.replace(/^Bearer\s+/i, '');
    if (!bearer) return rejectHandshake(next, 'AUTH_REQUIRED', {}, 'TOKEN_MISSING');
    let token;
    try { token = await decode({ token: bearer, secret: process.env.NEXTAUTH_SECRET }); }
    catch (error) { return rejectHandshake(next, error?.code === 'ERR_JWT_EXPIRED' ? 'AUTH_EXPIRED' : 'AUTH_REVOKED', {}, 'TOKEN_INVALID_OR_EXPIRED'); }
    const id = token?.id || token?.sub; const sessionId = token?.sessionId || token?.jti;
    if (!id || !sessionId || !['USER', 'DESKTOP_CREDENTIAL'].includes(token?.principalKind)) return rejectHandshake(next, 'AUTH_REVOKED', {}, 'CONTRACT_UNSUPPORTED');
    context = { kind: token.principalKind, id, sessionId };
    const user = token.principalKind === 'USER'
      ? await prisma.usuario.findUnique({ where: { id: String(id) }, select: { id:true, tenantId:true, rol:true, accountState:true, authEpoch:true, emailVerificado:true } })
      : await prisma.credencialDocente.findUnique({ where: { id: String(id) }, select: { id:true, tenantId:true, activo:true, authEpoch:true } });
    const revoked = await prisma.sessionRevocation.findUnique({ where: { sessionId: String(sessionId) } });
    const active = token.principalKind === 'USER' ? user?.accountState === 'ACTIVE' : user?.activo;
    if (!active || (token.principalKind === 'USER' && !user.emailVerificado)) return rejectHandshake(next, 'PRINCIPAL_INACTIVE', context);
    if (revoked) return rejectHandshake(next, 'AUTH_REVOKED', context, 'SESSION_REVOKED');
    if (!user.tenantId || user.authEpoch !== token.authEpoch) return rejectHandshake(next, 'AUTH_REVOKED', context, 'AUTH_EPOCH_STALE');
    const tenant = await prisma.tenant.findUnique({ where: { id: user.tenantId }, select: { status:true, accessEpoch:true } });
    const tokenTenantAccessEpoch = typeof token.tenantAccessEpoch === 'number' ? token.tenantAccessEpoch : null;
    if (!tenant || tenant.status !== 'ACTIVE') return rejectHandshake(next, 'TENANT_SUSPENDED', context);
    if (tenant.accessEpoch !== tokenTenantAccessEpoch) return rejectHandshake(next, 'TENANT_ACCESS_STALE', context);
    socket.data.principal = { id:user.id, tenantId:user.tenantId, role:user.rol, kind:token.principalKind, authEpoch:user.authEpoch, sessionId:String(sessionId) };
    next();
  } catch { rejectHandshake(next, 'DEPENDENCY_UNAVAILABLE', context); }
}

async function resourceExists(tenantId, scope, id) {
  if (!resourceScopes.has(scope)) return true;
  const models = { ticket:'ticket', equipment:'equipo', lab:'laboratorio', classroom:'aula', floor:'piso' };
  const model = prisma[models[scope]];
  if (!model) return false;
  const numeric = /^(ticket|equipment|lab|classroom|floor)$/.test(scope);
  if (numeric && !/^\d+$/.test(id)) return false;
  return !!await model.findFirst({ where: { id:numeric ? Number(id) : id, tenantId }, select: { id:true } });
}

// Hand-ported from `TICKET_VIEW` in apps/web/src/lib/auth/authorize.ts (same
// predicate, same case order) because apps/realtime-worker has no TS/tsx
// runtime to import it directly -- the same constraint documented above for
// claimDeliveries/dispatchOutbox. `scope.subscribe` on `ticket:{id}` used to
// only check tenant membership (ticket 1 of this fix): any authenticated
// principal of the tenant could join any ticket's room regardless of
// assignment/estado/reportadoPor. Keep this in lockstep with authorize.ts;
// apps/realtime-worker/test/ticket-view-authorization.integration.test.js
// pins the same case matrix as apps/web/tests/auth-contract.test.ts to catch
// drift.
function canViewTicket(principal, ticket) {
  if (principal.kind === 'USER' && principal.role === 'ADMIN') return true;
  if (principal.kind === 'USER' && principal.role === 'SOPORTE_TECNICO') {
    if (ticket.mantencionProgramada) return true;
    if (ticket.asignadoA === principal.id) return true;
    if (!ticket.asignadoA && ticket.estado === 'PENDIENTE') return true;
    return ticket.estado === 'CERRADO' || ticket.estado === 'CANCELADO';
  }
  if (principal.kind === 'DESKTOP_CREDENTIAL') return ticket.reportadoPor === principal.id;
  return false;
}

async function ticketForScopeAuth(tenantId, id) {
  if (!/^\d+$/.test(id)) return null;
  return prisma.ticket.findFirst({ where: { id: Number(id), tenantId }, select: { asignadoA:true, estado:true, reportadoPor:true, mantencionProgramada:true } });
}

// Desktop scopes are resource-specific. Global map/ticket rooms expose other
// laboratories; own tickets still arrive through the automatic identity room.
async function credentialCanSubscribe(principal, scope, resourceId) {
  const credential = await prisma.credencialDocente.findFirst({
    where: { id: principal.id, tenantId: principal.tenantId, activo: true, authEpoch: principal.authEpoch },
    select: { laboratorioId: true },
  });
  if (!credential || credential.laboratorioId == null) return false;
  if (scope === 'lab') return String(credential.laboratorioId) === String(resourceId);
  if (scope === 'equipment') return !!await prisma.equipo.findFirst({
    where: { tenantId: principal.tenantId, id: Number(resourceId), laboratorioId: credential.laboratorioId }, select: { id: true },
  });
  return false;
}

// A moved equipment or reassigned credential must not keep an already joined
// resource room. Recheck the database before emitting its next frame.
async function pruneCredentialSubscribers(destination) {
  const match = /^tenant:[^:]+:(equipment|lab|classroom|floor):(.+)$/.exec(destination);
  if (!match) return;
  for (const id of [...(io.sockets.adapter.rooms.get(destination) || [])]) {
    const socket = io.sockets.sockets.get(id);
    const p = socket?.data.principal;
    if (p?.kind === 'DESKTOP_CREDENTIAL' && !await credentialCanSubscribe(p, match[1], match[2])) socket.leave(destination);
  }
}

const httpServer = createServer(async (req, res) => {
  if (req.url === '/livez') return json(res, 200, { status:'ok' });
  if (req.url === '/readyz' || req.url === '/ws/health') return json(res, ready ? 200 : 503, { status: ready ? 'ready' : 'not_ready', contractVersion: 1, checkedAt: new Date().toISOString() });
  if (req.url === '/realtime/config') return configCors(req, res, () => {
    if (req.method !== 'GET') return reject(res, 404, 'NOT_FOUND');
    return json(res, 200, {
      schemaVersion: 1,
      configVersion: currentConfig?.configVersion ?? configVersion,
      mode: currentConfig?.mode ?? realtimeMode,
      effectiveAt: (currentConfig?.effectiveAt ?? effectiveAt).toISOString?.() ?? effectiveAt,
      serverTime: new Date().toISOString(),
      maxAgeSeconds: 300,
      pollSeconds: 30,
    });
  });
  if (req.url === '/metrics') return json(res, 200, metrics);
  if (req.method !== 'POST' || req.url !== '/internal/events') return reject(res, 404, 'NOT_FOUND');
  try {
    const body = await rawBody(req); const keyId=req.headers['x-cf-key-id']; const timestamp=String(req.headers['x-cf-timestamp']||''); const nonce=String(req.headers['x-cf-nonce']||''); const signature=String(req.headers['x-cf-signature']||'');
    const bodyHash=hash(body); if (req.headers['x-cf-content-sha256'] !== bodyHash) return reject(res, 409, 'REQUEST_HASH_MISMATCH');
    if (!keys[keyId] || !/^[a-f0-9]{32}$/i.test(nonce) || Math.abs(Date.now()/1000 - Number(timestamp)) > 60 || !equal(signature, hmac(timestamp, nonce, bodyHash, keys[keyId]))) return reject(res, 401, 'AUTH_FAILED');
    try { await prisma.socketNonce.create({ data:{ nonce, expiresAt:new Date(Date.now()+nonceTtlMs) } }); } catch { return reject(res, 401, 'REPLAY'); }
    let envelope; try { envelope=JSON.parse(body); } catch { return reject(res,400,'BAD_SCHEMA'); }
    const frame=Buffer.from(envelope.eventFrameBase64 || '', 'base64'); let parsed;
    try { parsed=JSON.parse(frame); } catch { return reject(res,400,'BAD_SCHEMA'); }
    if (envelope.schemaVersion!==1 || parsed.schemaVersion!==1 || parsed.eventId!==envelope.eventId || hash(frame)!==envelope.eventFrameSha256 || !/^tenant:[A-Za-z0-9_-]+:/.test(envelope.destinationKey||'') || !envelope.orderingKey) return reject(res,409,'EVENT_BODY_MISMATCH');
    const existing=await prisma.socketAcceptance.findUnique({ where:{ eventId_destinationKey:{ eventId:envelope.eventId,destinationKey:envelope.destinationKey } } });
    if (existing) { if (existing.requestBodySha256!==bodyHash || existing.eventFrameSha256!==envelope.eventFrameSha256 || existing.orderingKey!==envelope.orderingKey) return reject(res,409,'EVENT_BODY_MISMATCH'); return json(res,200,{status:'duplicate'}); }
    await prisma.socketAcceptance.create({ data:{ eventId:envelope.eventId,destinationKey:envelope.destinationKey,orderingKey:envelope.orderingKey,schemaVersion:1,requestBodyBytes:body,requestBodySha256:bodyHash,eventFrameBytes:frame,eventFrameSha256:envelope.eventFrameSha256 } });
    metrics.accepted++; return json(res,202,{status:'accepted'});
  } catch (e) { return reject(res, e.status || 503, e.status===413?'PAYLOAD_TOO_LARGE':'DEPENDENCY_UNAVAILABLE'); }
});

const io = new Server(httpServer, {
  path: '/socket.io/',
  cors: corsOptions,
  transports: ['websocket', 'polling'],
  maxHttpBufferSize: 64 * 1024,
});
io.use(authenticate);
io.on('connection', socket => {
  const p=socket.data.principal; const automatic=[p.role==='ADMIN' ? room(p.tenantId,'role','admin') : p.role==='SOPORTE_TECNICO' ? room(p.tenantId,'role','support') : null, room(p.tenantId,p.kind==='USER'?'user':'credential',p.id)].filter(Boolean); socket.join(automatic);
  const principalKey=`${p.tenantId}:${p.kind}:${p.id}`; if (!socketsByPrincipal.has(principalKey)) socketsByPrincipal.set(principalKey,new Set()); socketsByPrincipal.get(principalKey).add(socket);
  if (!socketsByTenant.has(p.tenantId)) socketsByTenant.set(p.tenantId,new Set()); socketsByTenant.get(p.tenantId).add(socket);
  socket.on('scope.subscribe', async (message, ack=()=>{}) => {
    try {
      if (!message || message.schemaVersion!==1 || !allowed.has(message.scopeType) || (resourceScopes.has(message.scopeType) !== Boolean(message.resourceId))) {
        return ack({schemaVersion:1,requestId:message?.requestId,accepted:false,required:false,queryKeys:[],reason:'BAD_REQUEST'});
      }
      if (message.resourceId) {
        if (message.scopeType === 'ticket') {
          const ticket = await ticketForScopeAuth(p.tenantId, String(message.resourceId));
          if (!ticket) return ack({schemaVersion:1,requestId:message.requestId,accepted:false,required:false,queryKeys:[],reason:'NOT_FOUND'});
          if (!canViewTicket(p, ticket)) return ack({schemaVersion:1,requestId:message.requestId,accepted:false,required:false,queryKeys:[],reason:'FORBIDDEN'});
        } else if (!await resourceExists(p.tenantId, message.scopeType, String(message.resourceId))) {
          return ack({schemaVersion:1,requestId:message.requestId,accepted:false,required:false,queryKeys:[],reason:'NOT_FOUND'});
        }
      }
      if (p.kind === 'DESKTOP_CREDENTIAL' && message.scopeType !== 'ticket' &&
          !await credentialCanSubscribe(p, message.scopeType, message.resourceId)) {
        return ack({schemaVersion:1,requestId:message.requestId,accepted:false,required:false,queryKeys:[],reason:'FORBIDDEN'});
      }
      const canonicalScope=room(p.tenantId,message.scopeType,message.resourceId);
      socket.join(canonicalScope);
      ack({schemaVersion:1,requestId:message.requestId,accepted:true,canonicalScope,required:false,queryKeys:[]});
    } catch { ack({schemaVersion:1,requestId:message?.requestId,accepted:false,required:false,queryKeys:[],reason:'BAD_REQUEST'}); }
  });
  socket.on('scope.unsubscribe',(m,ack=()=>{}) => { const prefix=`tenant:${p.tenantId}:`; if (!m || m.schemaVersion!==1 || typeof m.canonicalScope!=='string' || !m.canonicalScope.startsWith(prefix)) return ack({schemaVersion:1,requestId:m?.requestId,accepted:false,reason:'BAD_REQUEST'}); socket.leave(m.canonicalScope); ack({schemaVersion:1,requestId:m.requestId,accepted:true}); });
  socket.on('disconnect',()=>{ const set=socketsByPrincipal.get(principalKey); set?.delete(socket); if (!set?.size) socketsByPrincipal.delete(principalKey); const tenantSet=socketsByTenant.get(p.tenantId); tenantSet?.delete(socket); if (!tenantSet?.size) socketsByTenant.delete(p.tenantId); });
});

async function emitBatch(batchSize = 25) { if (currentConfig?.mode === 'rest_only' && currentConfig.effectiveAt <= new Date()) return 0; const owner=randomUUID(); const rows=await prisma.$queryRawUnsafe(`WITH c AS (
  SELECT current.id
  FROM socket_acceptances current
  WHERE (current.status='RECEIVED' OR (current.status='PROCESSING' AND current."leaseExpiresAt" < now()))
    AND NOT EXISTS (
      SELECT 1 FROM socket_acceptances earlier
      WHERE earlier."destinationKey" = current."destinationKey"
        AND earlier."orderingKey" = current."orderingKey"
        AND earlier.status <> 'EMITTED'
        AND (earlier."receivedAt", earlier.id) < (current."receivedAt", current.id)
    )
  ORDER BY current."receivedAt", current.id
  LIMIT $2 FOR UPDATE OF current SKIP LOCKED
) UPDATE socket_acceptances s SET status='PROCESSING', attempts=attempts+1, "leaseOwner"=$1, "leaseExpiresAt"=now()+interval '15 seconds' FROM c WHERE s.id=c.id RETURNING s.*`, owner, batchSize);
  const outcomes = await Promise.allSettled(rows.map(async row => {
    try {
      if (hash(row.eventFrameBytes) !== row.eventFrameSha256) throw new Error('FRAME_HASH_MISMATCH');
      await pruneCredentialSubscribers(row.destinationKey);
      io.to(row.destinationKey).emit('domain.event', Buffer.from(row.eventFrameBytes));
      await prisma.socketAcceptance.updateMany({
        where: { id: row.id, leaseOwner: owner, status: 'PROCESSING' },
        data: { status: 'EMITTED', emittedAt: new Date(), leaseOwner: null, leaseExpiresAt: null },
      });
      metrics.emitted++;
    } catch (e) {
      metrics.retries++;
      await prisma.socketAcceptance.updateMany({
        where: { id: row.id, leaseOwner: owner },
        data: { status: 'RECEIVED', lastError: String(e.message), leaseOwner: null, leaseExpiresAt: null },
      });
    }
  }));
  // A failed reset must not release the tick guard while another claimed
  // row is still writing. Keep every sibling inside the tick/shutdown scope.
  const failed = outcomes.find(result => result.status === 'rejected');
  if (failed) throw failed.reason;
  return rows.length;
}

// `sessionRevocation` is scoped to exactly one sessionId (e.g. issued every
// time /api/auth/renew rotates a session) — only the socket still holding
// that specific stale sessionId should be dropped. Matching by principal
// alone (as `principalRevocation` correctly does for account-wide events
// like deactivation) killed every socket for the user on every renewal,
// including the one already reconnected under the brand-new session.
// Candidates are advisory: only the atomic PENDING/expired-lease transition
// owns the fan-out. Completion must still belong to that same lease owner.
function revocationCandidates(now = new Date()) {
  return { OR: [{ status: 'PENDING' }, { status: 'PROCESSING', leaseExpiresAt: { lt: now } }] };
}
async function claimRevocation(table, controlId, owner) {
  const now = new Date();
  const claimed = await prisma[table].updateMany({
    where: { controlId, ...revocationCandidates(now) },
    data: { status: 'PROCESSING', attempts: { increment: 1 }, leaseOwner: owner, leaseExpiresAt: new Date(now.getTime() + leaseMs) },
  });
  return claimed.count === 1;
}
async function completeRevocation(table, controlId, owner) {
  const completed = await prisma[table].updateMany({
    where: { controlId, status: 'PROCESSING', leaseOwner: owner },
    data: { status: 'PROCESSED', processedAt: new Date(), leaseOwner: null, leaseExpiresAt: null },
  });
  return completed.count === 1;
}
// Acks are background work, not part of either polling or the main tick.
// Every socket starts the same 2 s acknowledgement window concurrently.
const activeRevocations = new Map();
const revocationHeartbeats = new Set();
let revocationPollInFlight = null;
function startRevocation(table, r, owner) {
  const key = `${table}:${r.controlId}`;
  let renewing = false;
  const heartbeat = setInterval(async () => {
    if (renewing) return;
    renewing = true;
    try {
      await prisma[table].updateMany({
        where: { controlId: r.controlId, status: 'PROCESSING', leaseOwner: owner },
        data: { leaseExpiresAt: new Date(Date.now() + leaseMs) },
      });
    } catch (error) { console.error('revocation lease renewal failed', error?.code || error?.message || 'UNKNOWN'); }
    finally { renewing = false; }
  }, leaseMs / 3);
  heartbeat.unref();
  revocationHeartbeats.add(heartbeat);
  const task = Promise.resolve().then(async () => {
    const tenant = table === 'tenantRevocation';
    const principalKey = `${r.tenantId}:${r.principalKind}:${r.principalId}`;
    const targets = tenant ? [...(socketsByTenant.get(r.tenantId) || [])]
      : [...(socketsByPrincipal.get(principalKey) || [])].filter(socket => table !== 'sessionRevocation' || socket.data.principal.sessionId === r.sessionId);
    const results = await Promise.allSettled(targets.map(async socket => {
      const p = socket.data.principal;
      const ackedAt = table === 'sessionRevocation' && r.reason === 'RENEW' ? null : await new Promise(resolve => socket.timeout(2000).emit('session.revoked', {
        schemaVersion: 1, controlId: r.controlId, authEpoch: tenant ? p.authEpoch : r.authEpoch,
        reason: r.reason, ...(tenant ? { tenantAccessEpoch: r.accessEpoch } : {}),
      }, error => resolve(error ? null : new Date())));
      socket.disconnect(true);
      await prisma.socketRevocationResult.upsert({
        where: { controlId_sessionId: { controlId: r.controlId, sessionId: p.sessionId } },
        create: { controlId: r.controlId, sessionId: p.sessionId, ackedAt, disconnectedAt: new Date() },
        update: { ackedAt, disconnectedAt: new Date() },
      });
    }));
    const failed = results.find(result => result.status === 'rejected');
    if (failed) throw failed.reason;
    if (await completeRevocation(table, r.controlId, owner)) {
      if (tenant) {
        metrics.tenantRevocations++;
        metrics.tenantRevocationLagMs = Date.now() - new Date(r.createdAt).getTime();
        if (r.attempts > 0) metrics.tenantRevocationRetries = (metrics.tenantRevocationRetries || 0) + 1;
      } else metrics.revocations++;
    }
  }).catch(error => {
    // Keep the lease for crash-style recovery. A failing task never poisons
    // the poller and cannot mark another owner's claim PROCESSED.
    console.error('revocation fan-out failed', error?.code || error?.message || 'UNKNOWN');
  }).finally(() => { clearInterval(heartbeat); revocationHeartbeats.delete(heartbeat); activeRevocations.delete(key); });
  activeRevocations.set(key, task);
  return task;
}
async function scanRevocations(table) {
  const owner = randomUUID();
  const rows = await prisma[table].findMany({ where: revocationCandidates(), orderBy: [{ createdAt: 'asc' }, { controlId: 'asc' }], take: 25 });
  const tasks = [];
  for (const r of rows) {
    if (activeRevocations.has(`${table}:${r.controlId}`)) continue;
    if (!await claimRevocation(table, r.controlId, owner)) continue;
    tasks.push(startRevocation(table, r, owner));
  }
  return { tasks };
}
async function revoke({ wait = true } = {}) {
  const tasks = [];
  for (const table of ['sessionRevocation', 'principalRevocation']) tasks.push(...(await scanRevocations(table)).tasks);
  if (wait) await Promise.all(tasks);
}
async function revokeTenants({ wait = true } = {}) {
  const { tasks } = await scanRevocations('tenantRevocation');
  if (wait) await Promise.all(tasks);
}
function pollRevocations() {
  if (closing) return Promise.resolve();
  if (revocationPollInFlight) return revocationPollInFlight;
  revocationPollInFlight = (async () => {
    try { await revoke({ wait: false }); await revokeTenants({ wait: false }); }
    catch (error) { ready = false; console.error('revocation poll unavailable', error?.code || error?.message || 'UNKNOWN'); }
    finally { revocationPollInFlight = null; }
  })();
  return revocationPollInFlight;
}

// Outbox -> POST /internal/events bridge (ticket 10): claims materialized
// EventDelivery rows (written by mutation producers, ticket 3) the same way
// claimNextDeliveries in packages/realtime-server does, then signs and calls
// this same process's own /internal/events endpoint over HTTP so the ledger
// (SocketAcceptance, HMAC, nonce replay guard) stays the single trust
// boundary — no in-process shortcut around it. Lives inside this process
// (rather than a separate dispatcher) because apps/realtime-worker has no TS/tsx
// runtime to import packages/realtime-server's compiled helpers, and the
// existing emitBatch() above already hand-ports its sibling claim query the
// same way for the same reason.
function backoffWithJitter(attempts, baseMs, maxMs) { const exp=Math.min(maxMs, baseMs * 2 ** attempts); return Math.floor(exp / 2 + Math.random() * (exp / 2)); }
async function claimDeliveries(sink, owner, leaseMs2, batchSize) {
  await prisma.eventDelivery.updateMany({ where:{ status:{in:['PENDING','PROCESSING']}, expiresAt:{lte:new Date()}, sink }, data:{ status:'FAILED', lastError:'DELIVERY_EXPIRED', leaseOwner:null, leaseExpiresAt:null } });
  return prisma.$queryRawUnsafe(`WITH candidate AS (
    SELECT ed.id
    FROM "EventDelivery" ed
    JOIN "DomainEvent" de ON de."eventId" = ed."eventId"
    WHERE (ed.status = 'PENDING' OR (ed.status = 'PROCESSING' AND ed."leaseExpiresAt" < now()))
      AND ed."availableAt" <= now()
      AND (ed."expiresAt" IS NULL OR ed."expiresAt" > now())
      AND ed.sink = $1::"DeliverySink"
      AND NOT EXISTS (
        SELECT 1 FROM "EventDelivery" ed2 JOIN "DomainEvent" de2 ON de2."eventId" = ed2."eventId"
        WHERE ed2.sink = ed.sink AND ed2."destinationKey" = ed."destinationKey" AND ed2."orderingKey" = ed."orderingKey"
          AND ed2.status IN ('PENDING','PROCESSING') AND de2."aggregateVersion" < de."aggregateVersion" AND ed2.id <> ed.id
      )
      AND NOT EXISTS (
        SELECT 1 FROM "EventDelivery" ed3
        WHERE ed3.sink = ed.sink AND ed3."destinationKey" = ed."destinationKey" AND ed3."orderingKey" = ed."orderingKey"
          AND ed3.status = 'DEAD_LETTER' AND ed3.id <> ed.id
      )
    ORDER BY de."aggregateVersion" ASC, ed."createdAt" ASC
    LIMIT $2
    FOR UPDATE OF ed SKIP LOCKED
  )
  UPDATE "EventDelivery" ed
  SET status='PROCESSING', "leaseOwner"=$3, "leaseExpiresAt"=now() + ($4::text || ' milliseconds')::interval, attempts = ed.attempts + 1, "updatedAt"=now()
  FROM candidate WHERE ed.id = candidate.id
  RETURNING ed.id, ed."eventId", ed."tenantId", ed.sink, ed."destinationKey", ed."orderingKey", ed.attempts;`, sink, batchSize, owner, leaseMs2);
}
async function markDeliveryFailed(deliveryId, leaseOwner, error, { maxAttempts = 8, backoffBaseMs = 1_000, backoffMaxMs = 5 * 60_000 } = {}) {
  const current = await prisma.eventDelivery.findUnique({ where:{ id:deliveryId } });
  if (!current || current.leaseOwner !== leaseOwner || current.status !== 'PROCESSING') return 'NOT_OWNED';
  if (current.attempts >= maxAttempts) { await prisma.eventDelivery.updateMany({ where:{id:deliveryId,leaseOwner,status:'PROCESSING'}, data:{status:'DEAD_LETTER',lastError:error,leaseOwner:null,leaseExpiresAt:null} }); return 'DEAD_LETTER'; }
  const delayMs = backoffWithJitter(current.attempts, backoffBaseMs, backoffMaxMs);
  await prisma.eventDelivery.updateMany({ where:{id:deliveryId,leaseOwner,status:'PROCESSING'}, data:{status:'PENDING',lastError:error,leaseOwner:null,leaseExpiresAt:null,availableAt:new Date(Date.now()+delayMs)} });
  return 'RETRY_SCHEDULED';
}
// DomainEvent is an immutable ledger. Retain a bounded prepared batch when a
// slow read spends this tick's budget, so the next tick can send it without
// repeating the same slow read forever. No delivery lease is held in memory.
const preparedEvents = new Map();
const preparedEventLimit = 200;
function rememberEvent(eventId, event) {
  preparedEvents.set(eventId, event);
  while (preparedEvents.size > preparedEventLimit) preparedEvents.delete(preparedEvents.keys().next().value);
}
async function releaseUnsentDeliveries(rows, owner) {
  if (!rows.length) return;
  const released = await prisma.eventDelivery.updateMany({
    where: { id: { in: rows.map(row => row.id) }, status: 'PROCESSING', leaseOwner: owner },
    data: { status: 'PENDING', attempts: { decrement: 1 }, availableAt: new Date(), leaseOwner: null, leaseExpiresAt: null },
  });
  metrics.dispatchDeferred = (metrics.dispatchDeferred || 0) + released.count;
}
async function dispatchOutbox(sink, deadline = Infinity, batchSize = dispatchBatchSize) {
  if (!dispatchKeyId) { if (!dispatchWarned) { dispatchWarned = true; console.error('dispatch loop disabled: CF_INTERNAL_EVENT_KEYS not configured'); } return 0; }
  if (closing || performance.now() >= deadline) return 0;
  const owner = randomUUID();
  const rows = await claimDeliveries(sink, owner, dispatchLeaseMs, batchSize);
  const unsent = new Map(rows.map(row => [row.id, row]));
  let sent = 0;
  try {
    if (closing || performance.now() >= deadline) return 0;
    const events = new Map(rows.filter(row => preparedEvents.has(row.eventId)).map(row => [row.eventId, preparedEvents.get(row.eventId)]));
    const missing = [...new Set(rows.filter(row => !events.has(row.eventId)).map(row => row.eventId))];
    if (missing.length) {
      const loaded = await prisma.domainEvent.findMany({ where: { eventId: { in: missing } }, select: { eventId: true, type: true, aggregateType: true, aggregateId: true, aggregateVersion: true, changeKinds: true, queryKeys: true, occurredAt: true } });
      const found = new Map(loaded.map(event => [event.eventId, event]));
      for (const eventId of missing) {
        const event = found.get(eventId) || null;
        events.set(eventId, event);
        rememberEvent(eventId, event);
      }
    }
    // Budget exhaustion is scheduling, not a delivery failure. Leave prepared
    // immutable data cached and refund claims that never reached HTTP.
    if (closing || performance.now() >= deadline) return 0;
    const groups = new Map();
    for (const row of rows) {
      const key = JSON.stringify([row.destinationKey, row.orderingKey]);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(row);
    }
    const queues = [...groups.values()];
    let next = 0;
    const outcomes = await Promise.allSettled(Array.from({ length: Math.min(8, queues.length) }, async () => {
      while (next < queues.length) {
        const group = queues[next++];
        for (const row of group) {
          // Do not start a request at the edge of the budget. Once started,
          // HTTP has its normal 5 s failure timeout, never a 1 ms budget abort.
          if (closing || deadline - performance.now() < 25) break;
          try {
            const event = events.get(row.eventId);
            if (!event) {
              unsent.delete(row.id);
              await markDeliveryFailed(row.id, owner, 'DOMAIN_EVENT_MISSING', { maxAttempts: 0 });
              preparedEvents.delete(row.eventId);
              metrics.dispatchDeadLetter++;
              continue;
            }
            const frame = { schemaVersion:1, eventId:event.eventId, type:event.type, aggregate:{ type:event.aggregateType, id:event.aggregateId, version:event.aggregateVersion }, changeKinds:event.changeKinds, queryKeys:event.queryKeys, occurredAt:event.occurredAt.toISOString() };
            const frameBytes = Buffer.from(JSON.stringify(frame));
            const envelope = { schemaVersion:1, eventId:row.eventId, destinationKey:row.destinationKey, orderingKey:row.orderingKey, eventFrameBase64:frameBytes.toString('base64'), eventFrameSha256:hash(frameBytes) };
            const body = Buffer.from(JSON.stringify(envelope));
            const bodyHash = hash(body);
            const timestamp = String(Math.floor(Date.now() / 1000));
            const nonce = randomUUID().replace(/-/g, '');
            const signature = hmac(timestamp, nonce, bodyHash, dispatchSecret);
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 5_000);
            let response;
            unsent.delete(row.id);
            sent++;
            try {
              response = await fetch(dispatchUrl, { method:'POST', headers:{ 'content-type':'application/json', 'x-cf-key-id':dispatchKeyId, 'x-cf-timestamp':timestamp, 'x-cf-nonce':nonce, 'x-cf-content-sha256':bodyHash, 'x-cf-signature':signature }, body, signal:controller.signal });
            } finally { clearTimeout(timer); }
            if (response.status === 202 || response.status === 200) {
              const marked = await prisma.eventDelivery.updateMany({ where:{id:row.id,leaseOwner:owner,status:'PROCESSING'}, data:{status:'DELIVERED',deliveredAt:new Date(),leaseOwner:null,leaseExpiresAt:null} });
              if (marked.count === 1) metrics.dispatched++;
              preparedEvents.delete(row.eventId);
            } else if ([400,401,409,413].includes(response.status)) {
              await markDeliveryFailed(row.id, owner, `HTTP_${response.status}`, { maxAttempts: 0 });
              preparedEvents.delete(row.eventId);
              metrics.dispatchDeadLetter++;
            } else {
              await markDeliveryFailed(row.id, owner, `HTTP_${response.status}`, {});
              metrics.dispatchRetries++;
            }
          } catch (error) {
            unsent.delete(row.id);
            await markDeliveryFailed(row.id, owner, String(error?.message || 'DISPATCH_ERROR'), {});
            metrics.dispatchRetries++;
          }
        }
      }
    }));
    const failed = outcomes.find(result => result.status === 'rejected');
    if (failed) throw failed.reason;
  } catch (error) {
    // Genuine dependency failures retain the existing retry/backoff policy.
    for (const row of unsent.values()) await markDeliveryFailed(row.id, owner, String(error?.message || 'DISPATCH_ERROR'), {});
    metrics.dispatchRetries += unsent.size;
    unsent.clear();
  } finally { await releaseUnsentDeliveries([...unsent.values()], owner); }
  return sent;
}

// Eight batches preserve normal throughput. The budget stops new claims and
// HTTP starts; an already started request/emission finishes cooperatively.
const drainPasses = 8;
const drainBudgetMs = 600;
async function drainSocketQueue() {
  const deadline = performance.now() + drainBudgetMs;
  for (let pass = 0; pass < drainPasses; pass++) {
    if (closing || performance.now() >= deadline) return;
    const dispatched = await dispatchOutbox('SOCKET', deadline);
    if (closing) return;
    const emitted = await emitBatch();
    if (!dispatched && !emitted) return;
  }
}
async function expireFcmDelivery(id, owner, error) {
  await prisma.eventDelivery.updateMany({
    where: { id, leaseOwner: owner, status: 'PROCESSING' },
    data: { status: 'FAILED', expiresAt: new Date(), lastError: error, leaseOwner: null, leaseExpiresAt: null },
  });
}
async function dispatchFcm() {
  const owner = randomUUID();
  const rows = await claimDeliveries('FCM', owner, dispatchLeaseMs, dispatchBatchSize);
  for (const row of rows) {
    try {
      // Re-read the complete delivery graph after the claim. This is the last
      // authorization boundary before a provider accepts an irreversible push.
      const delivery = await prisma.eventDelivery.findUnique({
        where: { id: row.id },
        include: {
          event: { select: { eventId: true, tenantId: true } },
          pushDevice: { include: { expectedUser: { select: { tenantId: true, accountState: true, rol: true, authEpoch: true } } } },
        },
      });
      const device = delivery?.pushDevice;
      const user = device?.expectedUser;
      // Re-checked at send time (not just at delivery-creation time), same as
      // every other eligibility field here: a tenant suspended after the
      // EventDelivery row was written must not still receive the push.
      const tenant = user?.tenantId
        ? await prisma.tenant.findUnique({ where: { id: user.tenantId }, select: { status: true } })
        : null;
      if (
        !delivery?.event || !device || !user ||
        delivery.tenantId !== delivery.event.tenantId ||
        device.tenantId !== delivery.tenantId || user.tenantId !== delivery.tenantId ||
        device.state !== 'ACTIVE' || device.leaseExpiresAt <= new Date() ||
        device.expectedUserId !== delivery.pushExpectedUserId ||
        device.generation !== delivery.pushRegistrationGeneration ||
        user.authEpoch !== delivery.pushAuthEpoch || user.accountState !== 'ACTIVE' || user.rol !== 'SOPORTE_TECNICO' ||
        tenant?.status !== 'ACTIVE'
      ) {
        await expireFcmDelivery(row.id, owner, 'FCM_ELIGIBILITY_CHANGED');
        continue;
      }
      await sendFcmDataOnly({
        token: decryptPushToken(device.tokenCiphertext), tenantId: delivery.tenantId,
        eventId: delivery.event.eventId, installationId: device.installationId, generation: device.generation,
      });
      const marked = await prisma.eventDelivery.updateMany({
        where: { id: row.id, leaseOwner: owner, status: 'PROCESSING' },
        data: { status: 'DELIVERED', deliveredAt: new Date(), leaseOwner: null, leaseExpiresAt: null },
      });
      if (marked.count === 1) metrics.dispatched++;
    } catch (error) {
      await markDeliveryFailed(row.id, owner, String(error?.message || 'FCM_SEND_FAILED'), {});
      metrics.dispatchRetries++;
    }
  }
}
async function refreshBacklogMetrics() {
  const rows = await prisma.eventDelivery.groupBy({ by:['sink','status'], _count:{ _all:true } });
  const backlog = {};
  for (const r of rows) { backlog[r.sink] = backlog[r.sink] || {}; backlog[r.sink][r.status] = r._count._all; }
  metrics.backlog = backlog;
}
async function runTick(){ try { await prisma.$queryRaw`SELECT 1`; currentConfig=await prisma.realtimeConfig.upsert({where:{id:'default'},create:{id:'default',configVersion,mode:realtimeMode,effectiveAt:new Date(effectiveAt)},update:{}}); ready=!closing; await pollRevocations(); await drainSocketQueue(); const fcmBacklog=await prisma.eventDelivery.count({where:{sink:'FCM',status:{in:['PENDING','PROCESSING']}}}); if(fcmBacklog>0&&!hasFcmCredentials()) throw new Error('FCM_CREDENTIALS_MISSING'); await dispatchFcm(); await refreshBacklogMetrics(); await prisma.socketNonce.deleteMany({where:{expiresAt:{lt:new Date()}}}); } catch (error) { ready=false; console.error('realtime loop unavailable', error?.code || error?.message || 'UNKNOWN'); } }
// Keep the 1 s cadence; missed ticks are discarded, never queued. A chained
// timeout would add 1 s after every slow tick and hide overload instead.
let tickInFlight = null;
let closing = false;
let closePromise;
let lastSkipLogAt = -Infinity;
metrics.ticksSkipped = 0;
function tick() {
  if (closing) return Promise.resolve();
  if (tickInFlight) {
    metrics.ticksSkipped++;
    if (Date.now() - lastSkipLogAt >= 30_000) {
      lastSkipLogAt = Date.now();
      console.warn('[realtime] tick skipped: previous tick still running', { ticksSkipped: metrics.ticksSkipped });
    }
    return Promise.resolve();
  }
  tickInFlight = (async () => {
    try { await runTick(); }
    finally { tickInFlight = null; if (closing) ready = false; }
  })();
  return tickInFlight;
}
// Control discovery keeps its own single-flight cadence even if data/FCM is slow.
const revocationTimer = setInterval(pollRevocations, 1000);
revocationTimer.unref();
const tickTimer = setInterval(tick, 1000);
tickTimer.unref();
tick();
httpServer.listen(port, () => console.log(`realtime worker listening on ${port}`));
const configuredShutdownMs = Number(process.env.CF_WORKER_SHUTDOWN_TIMEOUT_MS || 30_000);
const shutdownTimeoutMs = Number.isFinite(configuredShutdownMs) && configuredShutdownMs > 0 ? configuredShutdownMs : 30_000;
function close() {
  if (closePromise) return closePromise;
  closing = true;
  ready = false;
  clearInterval(tickTimer);
  clearInterval(revocationTimer);
  handshakeRejections.close();
  let timer;
  closePromise = (async () => {
    try {
      await Promise.race([
        (async () => {
          // Keep HTTP alive until active signed self-POSTs and fan-outs finish.
          await Promise.all([tickInFlight, revocationPollInFlight]);
          await Promise.all([...activeRevocations.values()]);
          await new Promise(resolve => io.close(resolve));
          await prisma.$disconnect();
        })(),
        new Promise(resolve => {
          timer = setTimeout(() => {
            console.error(`[realtime] shutdown deadline exceeded (${shutdownTimeoutMs} ms); forcing exit with active work`);
            for (const heartbeat of revocationHeartbeats) clearInterval(heartbeat);
            revocationHeartbeats.clear();
            io.close();
            httpServer.closeAllConnections?.();
            // Never await a stuck driver while stopping node --watch. Unfinished
            // claims remain leased for recovery by the next process.
            Promise.resolve(prisma.$disconnect()).catch(() => {});
            process.exit(1);
            resolve();
          }, shutdownTimeoutMs);
        }),
      ]);
    } finally { clearTimeout(timer); }
  })();
  return closePromise;
}
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => {
  close().catch(error => { console.error('realtime shutdown failed', error?.code || error?.message || 'UNKNOWN'); process.exitCode = 1; });
});
