require('dotenv').config();
const { createServer } = require('http');
const { createHmac, createHash, randomUUID, timingSafeEqual } = require('crypto');
const { Server } = require('socket.io');
const { PrismaClient } = require('@prisma/client');
const { decode } = require('next-auth/jwt');

const prisma = new PrismaClient();
const port = Number(process.env.WS_PORT || 3001);
const leaseMs = 15_000;
const nonceTtlMs = 10 * 60_000;
const maxBody = 256 * 1024;
const realtimeMode = process.env.REALTIME_MODE === 'rest_only' ? 'rest_only' : 'socket';
const configVersion = Number(process.env.REALTIME_CONFIG_VERSION || 1);
const effectiveAt = process.env.REALTIME_EFFECTIVE_AT || new Date().toISOString();
const keys = Object.fromEntries((process.env.CF_INTERNAL_EVENT_KEYS || '').split(',').filter(Boolean).map(v => {
  const [id, secret] = v.split(':'); return [id, secret];
}));
const socketsByPrincipal = new Map();
let ready = false;
let currentConfig;
let metrics = { accepted: 0, rejected: 0, emitted: 0, retries: 0, revocations: 0 };

const hash = value => createHash('sha256').update(value).digest('hex');
const room = (tenantId, scope, resourceId) => resourceId ? `tenant:${tenantId}:${scope}:${resourceId}` : `tenant:${tenantId}:${scope}`;
const allowed = new Set(['tickets', 'map', 'ticket', 'equipment', 'lab', 'classroom', 'floor']);
const resourceScopes = new Set(['ticket', 'equipment', 'lab', 'classroom', 'floor']);

function json(res, status, value) { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(value)); }
function reject(res, status, code) { metrics.rejected++; return json(res, status, { error: code }); }
function rawBody(req) { return new Promise((resolve, reject) => { const chunks=[]; let n=0; req.on('data', c => { n += c.length; if (n > maxBody) reject(Object.assign(new Error('too large'), { status: 413 })); else chunks.push(c); }); req.on('end', () => resolve(Buffer.concat(chunks))); req.on('error', reject); }); }
function hmac(timestamp, nonce, bodyHash, secret) { return createHmac('sha256', secret).update(`POST\n/internal/events\n${timestamp}\n${nonce}\n${bodyHash}`).digest('hex'); }
function equal(a, b) { try { return timingSafeEqual(Buffer.from(a), Buffer.from(b)); } catch { return false; } }

async function authenticate(socket, next) {
  try {
    const bearer = socket.handshake.auth?.token || socket.handshake.headers.authorization?.replace(/^Bearer\s+/i, '');
    if (!bearer || !process.env.NEXTAUTH_SECRET) return next(Object.assign(new Error('AUTH_REQUIRED'), { data: { code: 'AUTH_REQUIRED' } }));
    const token = await decode({ token: bearer, secret: process.env.NEXTAUTH_SECRET });
    const id = token?.id || token?.sub; const sessionId = token?.sessionId || token?.jti;
    if (!id || !sessionId || !['USER', 'DESKTOP_CREDENTIAL'].includes(token?.principalKind)) throw new Error('AUTH_REQUIRED');
    const user = token.principalKind === 'USER'
      ? await prisma.usuario.findUnique({ where: { id: String(id) }, select: { id:true, tenantId:true, rol:true, activo:true, authEpoch:true, emailVerificado:true } })
      : await prisma.credencialDocente.findUnique({ where: { id: String(id) }, select: { id:true, tenantId:true, activo:true, authEpoch:true } });
    const revoked = await prisma.sessionRevocation.findUnique({ where: { sessionId: String(sessionId) } });
    if (!user?.activo || (token.principalKind === 'USER' && !user.emailVerificado)) throw new Error('PRINCIPAL_INACTIVE');
    if (!user.tenantId || user.authEpoch !== token.authEpoch || revoked) throw new Error('AUTH_REVOKED');
    socket.data.principal = { id:user.id, tenantId:user.tenantId, role:user.rol, kind:token.principalKind, authEpoch:user.authEpoch, sessionId:String(sessionId) };
    next();
  } catch (error) { next(Object.assign(new Error(error.message || 'AUTH_REQUIRED'), { data: { code: error.message || 'AUTH_REQUIRED' } })); }
}

async function resourceExists(tenantId, scope, id) {
  if (!resourceScopes.has(scope)) return true;
  const models = { ticket:'ticket', equipment:'equipo', lab:'laboratorio', classroom:'aula', floor:'piso' };
  const model = prisma[models[scope]];
  if (!model) return false;
  const numeric = /^(equipment|lab|classroom|floor)$/.test(scope);
  if (numeric && !/^\d+$/.test(id)) return false;
  return !!await model.findFirst({ where: { id:numeric ? Number(id) : id, tenantId }, select: { id:true } });
}

const httpServer = createServer(async (req, res) => {
  if (req.url === '/livez') return json(res, 200, { status:'ok' });
  if (req.url === '/readyz' || req.url === '/ws/health') return json(res, ready ? 200 : 503, { status: ready ? 'ready' : 'not_ready', contractVersion: 1, checkedAt: new Date().toISOString() });
  if (req.method === 'GET' && req.url === '/realtime/config') return json(res, 200, { schemaVersion:1, configVersion:currentConfig?.configVersion ?? configVersion, mode:currentConfig?.mode ?? realtimeMode, effectiveAt:(currentConfig?.effectiveAt ?? effectiveAt).toISOString?.() ?? effectiveAt, serverTime:new Date().toISOString(), maxAgeSeconds:300, pollSeconds:30 });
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

const io = new Server(httpServer, { path:'/socket.io/', cors:{ origin: process.env.NEXTAUTH_URL || false, credentials:true }, transports:['websocket','polling'], maxHttpBufferSize:64*1024 });
io.use(authenticate);
io.on('connection', socket => {
  const p=socket.data.principal; const automatic=[p.role==='ADMIN' ? room(p.tenantId,'role','admin') : p.role==='SOPORTE_TECNICO' ? room(p.tenantId,'role','support') : null, room(p.tenantId,p.kind==='USER'?'user':'credential',p.id)].filter(Boolean); socket.join(automatic);
  const principalKey=`${p.tenantId}:${p.kind}:${p.id}`; if (!socketsByPrincipal.has(principalKey)) socketsByPrincipal.set(principalKey,new Set()); socketsByPrincipal.get(principalKey).add(socket);
  socket.on('scope.subscribe', async (message, ack=()=>{}) => { try { if (!message || message.schemaVersion!==1 || !allowed.has(message.scopeType) || (resourceScopes.has(message.scopeType) !== Boolean(message.resourceId))) return ack({schemaVersion:1,requestId:message?.requestId,accepted:false,required:false,queryKeys:[],reason:'BAD_REQUEST'}); if (message.resourceId && !await resourceExists(p.tenantId,message.scopeType,String(message.resourceId))) return ack({schemaVersion:1,requestId:message.requestId,accepted:false,required:false,queryKeys:[],reason:'NOT_FOUND'}); const canonicalScope=room(p.tenantId,message.scopeType,message.resourceId); socket.join(canonicalScope); ack({schemaVersion:1,requestId:message.requestId,accepted:true,canonicalScope,required:false,queryKeys:[]}); } catch { ack({schemaVersion:1,requestId:message?.requestId,accepted:false,required:false,queryKeys:[],reason:'BAD_REQUEST'}); } });
  socket.on('scope.unsubscribe',(m,ack=()=>{}) => { const prefix=`tenant:${p.tenantId}:`; if (!m || m.schemaVersion!==1 || typeof m.canonicalScope!=='string' || !m.canonicalScope.startsWith(prefix)) return ack({schemaVersion:1,requestId:m?.requestId,accepted:false,reason:'BAD_REQUEST'}); socket.leave(m.canonicalScope); ack({schemaVersion:1,requestId:m.requestId,accepted:true}); });
  socket.on('disconnect',()=>{ const set=socketsByPrincipal.get(principalKey); set?.delete(socket); if (!set?.size) socketsByPrincipal.delete(principalKey); });
});

async function emitBatch() { if (currentConfig?.mode === 'rest_only' && currentConfig.effectiveAt <= new Date()) return; const owner=randomUUID(); const rows=await prisma.$queryRawUnsafe(`WITH c AS (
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
  LIMIT 25 FOR UPDATE OF current SKIP LOCKED
) UPDATE socket_acceptances s SET status='PROCESSING', attempts=attempts+1, "leaseOwner"=$1, "leaseExpiresAt"=now()+interval '15 seconds' FROM c WHERE s.id=c.id RETURNING s.*`, owner); for (const row of rows) { try { if (hash(row.eventFrameBytes)!==row.eventFrameSha256) throw new Error('FRAME_HASH_MISMATCH'); io.to(row.destinationKey).emit('domain.event', Buffer.from(row.eventFrameBytes)); await prisma.socketAcceptance.updateMany({where:{id:row.id,leaseOwner:owner,status:'PROCESSING'},data:{status:'EMITTED',emittedAt:new Date(),leaseOwner:null,leaseExpiresAt:null}}); metrics.emitted++; } catch(e) { metrics.retries++; await prisma.socketAcceptance.updateMany({where:{id:row.id,leaseOwner:owner},data:{status:'RECEIVED',lastError:String(e.message),leaseOwner:null,leaseExpiresAt:null}}); } } }
async function revoke() { const owner=randomUUID(); for (const table of ['sessionRevocation','principalRevocation']) { const rows=await prisma[table].findMany({where:{OR:[{status:'PENDING'},{status:'PROCESSING',leaseExpiresAt:{lt:new Date()}}]},take:25}); for(const r of rows){ await prisma[table].update({where:{controlId:r.controlId},data:{status:'PROCESSING',attempts:{increment:1},leaseOwner:owner,leaseExpiresAt:new Date(Date.now()+leaseMs)}}); const key=`${r.tenantId}:${r.principalKind}:${r.principalId}`; for(const socket of socketsByPrincipal.get(key)||[]){ const ackedAt=await new Promise(resolve=>socket.timeout(2000).emit('session.revoked',{schemaVersion:1,controlId:r.controlId,authEpoch:r.authEpoch,reason:r.reason},error=>resolve(error?null:new Date()))); socket.disconnect(true); await prisma.socketRevocationResult.upsert({where:{controlId_sessionId:{controlId:r.controlId,sessionId:socket.data.principal.sessionId}},create:{controlId:r.controlId,sessionId:socket.data.principal.sessionId,ackedAt,disconnectedAt:new Date()},update:{ackedAt,disconnectedAt:new Date()}}); } await prisma[table].update({where:{controlId:r.controlId},data:{status:'PROCESSED',processedAt:new Date(),leaseOwner:null,leaseExpiresAt:null}}); metrics.revocations++; } } }
async function tick(){ try { await prisma.$queryRaw`SELECT 1`; currentConfig=await prisma.realtimeConfig.upsert({where:{id:'default'},create:{id:'default',configVersion,mode:realtimeMode,effectiveAt:new Date(effectiveAt)},update:{}}); ready=true; await emitBatch(); await revoke(); await prisma.socketNonce.deleteMany({where:{expiresAt:{lt:new Date()}}}); } catch (error) { ready=false; console.error('realtime loop unavailable', error?.code || error?.message || 'UNKNOWN'); } }
const tickTimer=setInterval(tick, 1000); tickTimer.unref(); tick();
httpServer.listen(port,()=>console.log(`realtime worker listening on ${port}`));
process.on('SIGTERM',async()=>{ clearInterval(tickTimer); io.close(); await prisma.$disconnect(); httpServer.close(()=>process.exit(0)); setTimeout(()=>process.exit(0),1_000).unref(); });
