const assert = require('node:assert/strict');
const { createHmac, createHash, randomBytes } = require('node:crypto');
const { once } = require('node:events');
const { spawn } = require('node:child_process');
const test = require('node:test');
const { PrismaClient, RolUsuario } = require('@prisma/client');
const { encode } = require('next-auth/jwt');
const { io } = require('socket.io-client');

const prisma = new PrismaClient();
const secret = 'ticket-4-integration-secret';
const authSecret = 'ticket-4-nextauth-secret';
const port = 42_000 + (process.pid % 10_000);
const base = `http://127.0.0.1:${port}`;
let worker;

const sha = value => createHash('sha256').update(value).digest('hex');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const within = (promise, ms, label) => Promise.race([promise, sleep(ms).then(() => { throw new Error(label); })]);
let nextConfigVersion = Math.floor(Date.now()/1000);

async function token(user, sessionId = `session-${user.id}`) {
  return encode({ secret: authSecret, token: { id: user.id, sub: user.id, tenantId: user.tenantId, tenantAccessEpoch: 0, authEpoch: user.authEpoch, sessionId, jti: sessionId, principalKind: 'USER' } });
}
async function makeUser(tenant, suffix) {
  return prisma.usuario.create({ data: { tenantId: tenant.id, email: `${suffix}@example.test`, rut: `r-${suffix}`, rol: RolUsuario.ADMIN, nombre: suffix, telefono: '1', emailVerificado: true, accountState: 'ACTIVE' } });
}
async function connect(accessToken) {
  const socket = io(base, { path: '/socket.io/', transports: ['websocket'], auth: { token: accessToken }, reconnection: false });
  await once(socket, 'connect'); return socket;
}
function subscribe(socket, message) { return new Promise(resolve => socket.emit('scope.subscribe', message, resolve)); }
function unsubscribe(socket, message) { return new Promise(resolve => socket.emit('scope.unsubscribe', message, resolve)); }
function request(method, path, body, headers = {}) { return fetch(`${base}${path}`, { method, headers, body }); }
async function sendEnvelope(envelope) {
  const body=Buffer.from(JSON.stringify(envelope)); const timestamp=String(Math.floor(Date.now()/1000)); const nonce=randomBytes(16).toString('hex'); const digest=sha(body); const signature=createHmac('sha256',secret).update(`POST\n/internal/events\n${timestamp}\n${nonce}\n${digest}`).digest('hex');
  return request('POST','/internal/events',body,{'content-type':'application/json','x-cf-key-id':'test','x-cf-timestamp':timestamp,'x-cf-nonce':nonce,'x-cf-content-sha256':digest,'x-cf-signature':signature});
}
function envelopeFor(tenantId, eventId, version, orderingKey = 'TICKET:1') {
  const frame=Buffer.from(JSON.stringify({schemaVersion:1,eventId,type:'TicketChanged',aggregate:{type:'TICKET',id:'1',version},changeKinds:['UPDATED'],queryKeys:[`tenant:${tenantId}:tickets:list`],occurredAt:new Date().toISOString()}));
  return {frame,envelope:{schemaVersion:1,eventId,destinationKey:`tenant:${tenantId}:tickets`,orderingKey,eventFrameBase64:frame.toString('base64'),eventFrameSha256:sha(frame)}};
}
async function setConfig(mode, effectiveAt, version = ++nextConfigVersion) {
  await prisma.realtimeConfig.upsert({where:{id:'default'},create:{id:'default',configVersion:version,mode,effectiveAt},update:{configVersion:version,mode,effectiveAt}});
  await sleep(1_100);
}

test.before(async () => {
  await prisma.realtimeConfig.upsert({where:{id:'default'},create:{id:'default',configVersion:1,mode:'socket',effectiveAt:new Date(0)},update:{configVersion:1,mode:'socket',effectiveAt:new Date(0)}});
  worker = spawn(process.execPath, ['src/index.js'], { cwd: process.cwd(), env: { ...process.env, WS_PORT: String(port), NEXTAUTH_SECRET: authSecret, CF_INTERNAL_EVENT_KEYS: `test:${secret}`, NEXTAUTH_URL: base }, stdio: 'pipe' });
  worker.stderr.on('data',chunk=>process.stderr.write(chunk));
  for (let attempt = 0; attempt < 30; attempt++) { try { if ((await fetch(`${base}/livez`)).ok) return; } catch {} await sleep(200); }
  throw new Error(`worker did not start: ${await new Response(worker.stderr).text()}`);
});
test.after(async () => { if(worker && !worker.killed){ const exited=once(worker,'exit'); worker.kill('SIGTERM'); await within(exited,3_000,'worker did not stop'); } await prisma.$disconnect(); });

test('HMAC ingestion persists immutable bytes, is idempotent, and emits the same EventFrame', async () => {
  const suffix = `${Date.now()}-ledger`; const tenant = await prisma.tenant.create({ data: { status: 'ACTIVE', slug: `ws-${suffix}`, nombre: 'WS' } }); const user = await makeUser(tenant, suffix); const socket = await connect(await token(user));
  const ack = await subscribe(socket, { schemaVersion: 1, requestId: 'sub-1', scopeType: 'tickets' }); assert.equal(ack.accepted, true);
  const frame = Buffer.from(JSON.stringify({ schemaVersion:1,eventId:`event-${suffix}`,type:'TicketChanged',aggregate:{type:'TICKET',id:'1',version:1},changeKinds:['UPDATED'],queryKeys:[`tenant:${tenant.id}:tickets:list`],occurredAt:new Date().toISOString() }));
  const envelope={ schemaVersion:1,eventId:`event-${suffix}`,destinationKey:`tenant:${tenant.id}:tickets`,orderingKey:'TICKET:1',eventFrameBase64:frame.toString('base64'),eventFrameSha256:sha(frame) }; const received = once(socket, 'domain.event'); assert.equal((await sendEnvelope(envelope)).status,202);
  const [emitted] = await within(received, 3_000, 'domain event was not emitted'); assert.deepEqual(Buffer.from(emitted), frame);
  assert.equal((await sendEnvelope(envelope)).status,200);
  const acceptance=await prisma.socketAcceptance.findUniqueOrThrow({where:{eventId_destinationKey:{eventId:`event-${suffix}`,destinationKey:`tenant:${tenant.id}:tickets`}}}); assert.deepEqual(Buffer.from(acceptance.eventFrameBytes),frame); assert.equal(acceptance.status,'EMITTED'); socket.close();
});

test('scope.unsubscribe leaves the room: the socket stops receiving frames for that scope', async () => {
  const suffix = `${Date.now()}-unsub`; const tenant = await prisma.tenant.create({ data: { status: 'ACTIVE', slug: `ws-${suffix}`, nombre: 'Unsub' } }); const user = await makeUser(tenant, suffix); const socket = await connect(await token(user));
  const ack = await subscribe(socket, { schemaVersion: 1, requestId: 'sub-unsub', scopeType: 'tickets' }); assert.equal(ack.accepted, true); assert.equal(ack.canonicalScope, `tenant:${tenant.id}:tickets`);
  const before = envelopeFor(tenant.id, `before-${suffix}`, 1); const receivedBefore = once(socket, 'domain.event'); assert.equal((await sendEnvelope(before.envelope)).status, 202); await within(receivedBefore, 3_000, 'subscribed socket did not receive its frame before unsubscribing');
  const unsubAck = await unsubscribe(socket, { schemaVersion: 1, requestId: 'unsub-1', canonicalScope: ack.canonicalScope }); assert.equal(unsubAck.accepted, true);
  let receivedAfter = false; socket.once('domain.event', () => { receivedAfter = true; });
  const after = envelopeFor(tenant.id, `after-${suffix}`, 2); assert.equal((await sendEnvelope(after.envelope)).status, 202);
  await sleep(500); assert.equal(receivedAfter, false); socket.close();
});

test('scope.unsubscribe on a scope never joined is idempotent (treated as a local success)', async () => {
  const suffix = `${Date.now()}-unsub-noop`; const tenant = await prisma.tenant.create({ data: { status: 'ACTIVE', slug: `ws-${suffix}`, nombre: 'UnsubNoop' } }); const user = await makeUser(tenant, suffix); const socket = await connect(await token(user));
  const ack = await unsubscribe(socket, { schemaVersion: 1, requestId: 'unsub-noop', canonicalScope: `tenant:${tenant.id}:tickets` }); assert.equal(ack.accepted, true); socket.close();
});

test('scope.unsubscribe rejects a canonicalScope outside the caller\'s own tenant', async () => {
  const suffix = `${Date.now()}-unsub-cross`; const [a, b] = await Promise.all(['a', 'b'].map(name => prisma.tenant.create({ data: { status: 'ACTIVE', slug: `ws-uc-${name}-${suffix}`, nombre: name } }))); const userA = await makeUser(a, `a-${suffix}`); const socketA = await connect(await token(userA));
  const ack = await unsubscribe(socketA, { schemaVersion: 1, requestId: 'cross', canonicalScope: `tenant:${b.id}:tickets` }); assert.equal(ack.accepted, false); assert.equal(ack.reason, 'BAD_REQUEST'); socketA.close();
});

test('a principal cannot subscribe or receive a room from another tenant', async () => {
  const suffix = `${Date.now()}-isolation`; const [a,b] = await Promise.all(['a','b'].map(name => prisma.tenant.create({data:{ status: 'ACTIVE',slug:`ws-${name}-${suffix}`,nombre:name}}))); const [userA,userB]=await Promise.all([makeUser(a,`a-${suffix}`),makeUser(b,`b-${suffix}`)]); const [socketA,socketB]=await Promise.all([connect(await token(userA)),connect(await token(userB))]);
  const ack=await subscribe(socketA,{schemaVersion:1,requestId:'bad',scopeType:'tickets',resourceId:b.id}); assert.equal(ack.accepted,false); assert.equal(ack.reason,'BAD_REQUEST');
  const accepted=await subscribe(socketB,{schemaVersion:1,requestId:'b',scopeType:'tickets'}); assert.equal(accepted.accepted,true); const receivedB=once(socketB,'domain.event'); let receivedA=false; socketA.once('domain.event',()=>{receivedA=true;}); const frame={schemaVersion:1,eventId:`isolation-${suffix}`,type:'TicketChanged',aggregate:{type:'TICKET',id:'1',version:1},changeKinds:[],queryKeys:[],occurredAt:new Date().toISOString()}; assert.equal((await sendEnvelope({schemaVersion:1,eventId:frame.eventId,destinationKey:`tenant:${b.id}:tickets`,orderingKey:'TICKET:1',eventFrameBase64:Buffer.from(JSON.stringify(frame)).toString('base64'),eventFrameSha256:sha(Buffer.from(JSON.stringify(frame)))})).status,202); await within(receivedB,3_000,'tenant B did not receive its frame'); await sleep(250); assert.equal(receivedA,false); socketA.close(); socketB.close();
});

test('revocation records the ack and disconnects the matching session', async () => {
  const suffix=`${Date.now()}-revoke`; const tenant=await prisma.tenant.create({data:{ status: 'ACTIVE',slug:`ws-${suffix}`,nombre:'Revoke'}}); const user=await makeUser(tenant,suffix); const socket=await connect(await token(user));
  socket.on('session.revoked',(_frame,ack)=>ack()); const disconnected=once(socket,'disconnect');
  const revocation=await prisma.sessionRevocation.create({data:{sessionId:`session-${user.id}`,principalKind:'USER',principalId:user.id,tenantId:tenant.id,authEpoch:user.authEpoch,reason:'LOGOUT'}});
  await within(disconnected,4_000,'revoked socket was not disconnected');
  let result, processed;
  // The result upsert precedes completion of the background fan-out. Observe
  // both committed states instead of racing its final PROCESSED write.
  for (let i = 0; i < 30; i++) {
    result = await prisma.socketRevocationResult.findUnique({where:{controlId_sessionId:{controlId:revocation.controlId,sessionId:`session-${user.id}`}}});
    processed = await prisma.sessionRevocation.findUniqueOrThrow({where:{controlId:revocation.controlId}});
    if (result && processed.status === 'PROCESSED') break;
    await sleep(100);
  }
  assert.ok(result?.ackedAt); assert.ok(result?.disconnectedAt);
  assert.equal(processed.status, 'PROCESSED');
});

test('a tenant revocation disconnects every socket for that tenant and none from another tenant', async () => {
  const suffix=`${Date.now()}-tenant-revoke`;
  const [tenantA,tenantB]=await Promise.all(['a','b'].map(name=>prisma.tenant.create({data:{status:'ACTIVE',slug:`ws-tr-${name}-${suffix}`,nombre:name}})));
  const [userA1,userA2,userB]=await Promise.all([makeUser(tenantA,`a1-${suffix}`),makeUser(tenantA,`a2-${suffix}`),makeUser(tenantB,`b-${suffix}`)]);
  const [socketA1,socketA2,socketB]=await Promise.all([connect(await token(userA1)),connect(await token(userA2)),connect(await token(userB))]);
  let revokedPayload; socketA1.on('session.revoked',(frame,ack)=>{revokedPayload=frame; ack();}); socketA2.on('session.revoked',(_frame,ack)=>ack());
  const disconnectedA1=once(socketA1,'disconnect'); const disconnectedA2=once(socketA2,'disconnect');
  let disconnectedB=false; socketB.once('disconnect',()=>{disconnectedB=true;});
  const revocation=await prisma.tenantRevocation.create({data:{tenantId:tenantA.id,accessEpoch:1,reason:'TENANT_SUSPENDED'}});
  await within(disconnectedA1,4_000,'tenant A socket 1 was not disconnected'); await within(disconnectedA2,4_000,'tenant A socket 2 was not disconnected');
  await sleep(500); assert.equal(disconnectedB,false); socketB.close();
  assert.equal(revokedPayload.reason,'TENANT_SUSPENDED'); assert.equal(revokedPayload.tenantAccessEpoch,1); assert.equal(revokedPayload.schemaVersion,1);
  let result; for(let i=0;i<30 && !result;i++){ result=await prisma.socketRevocationResult.findUnique({where:{controlId_sessionId:{controlId:revocation.controlId,sessionId:`session-${userA1.id}`}}}); if(!result) await sleep(100); } assert.ok(result?.ackedAt); assert.ok(result?.disconnectedAt);
  assert.equal((await prisma.tenantRevocation.findUniqueOrThrow({where:{controlId:revocation.controlId}})).status,'PROCESSED');
});

test('worker processes a tenant revocation exactly once even if inserted while claimed by a stale lease', async () => {
  const suffix=`${Date.now()}-tenant-idempotent`; const tenant=await prisma.tenant.create({data:{status:'ACTIVE',slug:`ws-tri-${suffix}`,nombre:'Idem'}}); const user=await makeUser(tenant,suffix); const socket=await connect(await token(user));
  socket.on('session.revoked',(_frame,ack)=>ack()); const disconnected=once(socket,'disconnect');
  const revocation=await prisma.tenantRevocation.create({data:{tenantId:tenant.id,accessEpoch:1,reason:'TENANT_SUSPENDED',status:'PROCESSING',leaseOwner:'crashed-worker',leaseExpiresAt:new Date(Date.now()-1_000)}});
  await within(disconnected,4_000,'revoked socket was not disconnected');
  await sleep(1_500);
  const results=await prisma.socketRevocationResult.findMany({where:{controlId:revocation.controlId}});
  assert.equal(results.length,1);
  assert.equal((await prisma.tenantRevocation.findUniqueOrThrow({where:{controlId:revocation.controlId}})).status,'PROCESSED');
});

test('socket handshake rejects a suspended tenant and a stale tenant access epoch at connect time (not just after connecting)', async () => {
  const suffix = `${Date.now()}-handshake-stale`;
  const tenant = await prisma.tenant.create({ data: { status: 'ACTIVE', slug: `ws-hs-${suffix}`, nombre: 'Handshake' } });
  const user = await makeUser(tenant, suffix);

  // Baseline: a fresh token (epoch 0, tenant ACTIVE) connects fine.
  const okSocket = await connect(await token(user));
  okSocket.close();

  // Suspend the tenant (bump accessEpoch, flip status) the same way ticket 2's
  // command does, then attempt a brand-new connection with a token minted
  // for the old epoch/ACTIVE status: the handshake itself must reject it,
  // proving this is a handshake-layer check independent of any already
  // connected socket or of tenant-revocation journal processing.
  await prisma.tenant.update({ where: { id: tenant.id }, data: { status: 'SUSPENDED', accessEpoch: { increment: 1 } } });
  const staleEpochToken = await token(user); // still carries tenantAccessEpoch: 0
  const rejectedSuspended = io(base, { path: '/socket.io/', transports: ['websocket'], auth: { token: staleEpochToken }, reconnection: false });
  const [suspendedError] = await within(once(rejectedSuspended, 'connect_error'), 3_000, 'suspended tenant handshake was not rejected');
  assert.equal(suspendedError.data?.code, 'TENANT_SUSPENDED');
  rejectedSuspended.close();

  // Reactivate: status is ACTIVE again but accessEpoch stayed bumped, so the
  // same stale-epoch token must still be rejected (reactivation must not
  // revive tokens minted before the suspension).
  await prisma.tenant.update({ where: { id: tenant.id }, data: { status: 'ACTIVE' } });
  const rejectedStaleEpoch = io(base, { path: '/socket.io/', transports: ['websocket'], auth: { token: staleEpochToken }, reconnection: false });
  const [staleEpochError] = await within(once(rejectedStaleEpoch, 'connect_error'), 3_000, 'stale-epoch handshake was not rejected after reactivation');
  assert.equal(staleEpochError.data?.code, 'TENANT_ACCESS_STALE');
  rejectedStaleEpoch.close();
});

test('rest_only respects effectiveAt and resumes when durable config switches to socket', async () => {
  const suffix=`${Date.now()}-config`; const tenant=await prisma.tenant.create({data:{ status: 'ACTIVE',slug:`ws-${suffix}`,nombre:'Config'}}); const user=await makeUser(tenant,suffix); const socket=await connect(await token(user)); await subscribe(socket,{schemaVersion:1,requestId:'config-sub',scopeType:'tickets'});
  await setConfig('rest_only',new Date(Date.now()+3_000)); const future=envelopeFor(tenant.id,`future-${suffix}`,1); const beforeEffectiveAt=within(once(socket,'domain.event'),3_000,'future effectiveAt blocked dispatch'); assert.equal((await sendEnvelope(future.envelope)).status,202); await beforeEffectiveAt;
  await sleep(3_100); const paused=envelopeFor(tenant.id,`paused-${suffix}`,2); let received=false; socket.once('domain.event',()=>{received=true;}); assert.equal((await sendEnvelope(paused.envelope)).status,202); await sleep(1_200); assert.equal(received,false); assert.equal((await prisma.socketAcceptance.findUniqueOrThrow({where:{eventId_destinationKey:{eventId:paused.envelope.eventId,destinationKey:paused.envelope.destinationKey}}})).status,'RECEIVED');
  const resumed=once(socket,'domain.event'); await setConfig('socket',new Date()); await within(resumed,3_000,'socket mode did not resume backlog'); socket.close();
});

test('expired processing leases recover and FIFO holds per destination and ordering key', async () => {
  const suffix=`${Date.now()}-fifo`; const tenant=await prisma.tenant.create({data:{ status: 'ACTIVE',slug:`ws-${suffix}`,nombre:'FIFO'}}); const user=await makeUser(tenant,suffix); const socket=await connect(await token(user)); await subscribe(socket,{schemaVersion:1,requestId:'fifo-sub',scopeType:'tickets'}); await setConfig('rest_only',new Date(0));
  const first=envelopeFor(tenant.id,`first-${suffix}`,1,'TICKET:fifo'); const second=envelopeFor(tenant.id,`second-${suffix}`,2,'TICKET:fifo'); assert.equal((await sendEnvelope(first.envelope)).status,202); await sleep(20); assert.equal((await sendEnvelope(second.envelope)).status,202);
  await prisma.socketAcceptance.update({where:{eventId_destinationKey:{eventId:first.envelope.eventId,destinationKey:first.envelope.destinationKey}},data:{status:'PROCESSING',attempts:1,leaseOwner:'crashed-worker',leaseExpiresAt:new Date(Date.now()-1_000)}});
  const versions=[]; socket.on('domain.event',bytes=>versions.push(JSON.parse(Buffer.from(bytes)).aggregate.version)); await setConfig('socket',new Date());
  for(let i=0;i<40 && versions.length<2;i++) await sleep(100); assert.deepEqual(versions,[1,2]);
  const rows=await prisma.socketAcceptance.findMany({where:{eventId:{in:[first.envelope.eventId,second.envelope.eventId]}},orderBy:{receivedAt:'asc'}}); assert.deepEqual(rows.map(row=>row.status),['EMITTED','EMITTED']); assert.ok(rows[0].attempts>=2); socket.close();
});


test('RENEW drops S1 without a logout event, keeps S2 usable and records the disconnect', async () => {
  const suffix = `${Date.now()}-renew-race`;
  const tenant = await prisma.tenant.create({ data: { status: 'ACTIVE', slug: `ws-${suffix}`, nombre: 'Renew' } });
  const user = await makeUser(tenant, suffix);
  const s1 = `old-${user.id}`, s2 = `new-${user.id}`;
  const oldSocket = await connect(await token(user, s1));
  const freshSocket = await connect(await token(user, s2));
  try {
    const revocations = [];
    oldSocket.on('session.revoked', (payload, ack) => { revocations.push(payload.reason); ack?.(); });
    const disconnected = once(oldSocket, 'disconnect');
    const row = await prisma.sessionRevocation.create({ data: {
      sessionId: s1, principalKind: 'USER', principalId: user.id, tenantId: tenant.id, authEpoch: user.authEpoch, reason: 'RENEW',
    } });
    await within(disconnected, 4_000, 'old session was not disconnected');
    assert.deepEqual(revocations, [], 'renewal must never instruct a client to log out');
    assert.equal(freshSocket.connected, true);
    assert.equal((await subscribe(freshSocket, { schemaVersion: 1, requestId: 's2', scopeType: 'tickets' })).accepted, true);
    const received = once(freshSocket, 'domain.event');
    await sendEnvelope(envelopeFor(tenant.id, `renew-${suffix}`, 1).envelope);
    await within(received, 4_000, 'S2 is not usable');
    let result;
    for (let i = 0; i < 30 && !result; i++) {
      result = await prisma.socketRevocationResult.findUnique({ where: { controlId_sessionId: { controlId: row.controlId, sessionId: s1 } } });
      if (!result) await sleep(100);
    }
    assert.ok(result?.disconnectedAt);
    assert.equal(result.ackedAt, null, 'no event was emitted, so no ack can be recorded');
    const rejected = io(base, { transports: ['websocket'], auth: { token: await token(user, s1) }, reconnection: false });
    try {
      const [error] = await within(once(rejected, 'connect_error'), 3_000, 'S1 must remain revoked');
      assert.equal(error.data.code, 'AUTH_REVOKED');
    } finally { rejected.close(); }
  } finally { oldSocket.close(); freshSocket.close(); }
});

test('principal PASSWORD_CHANGED still revokes all sessions and records acknowledgements', async () => {
  const suffix = `${Date.now()}-password`;
  const tenant = await prisma.tenant.create({ data: { status: 'ACTIVE', slug: `ws-${suffix}`, nombre: 'Password' } });
  const user = await makeUser(tenant, suffix);
  const sockets = await Promise.all(['one', 'two'].map(id => token(user, `${id}-${user.id}`).then(connect)));
  try {
    const reasons = [];
    for (const socket of sockets) socket.on('session.revoked', (frame, ack) => { reasons.push(frame.reason); ack(); });
    const disconnected = sockets.map(socket => once(socket, 'disconnect'));
    await prisma.usuario.update({ where: { id: user.id }, data: { authEpoch: { increment: 1 } } });
    const row = await prisma.principalRevocation.create({ data: { tenantId: tenant.id, principalKind: 'USER', principalId: user.id, authEpoch: user.authEpoch + 1, reason: 'PASSWORD_CHANGED' } });
    await within(Promise.all(disconnected), 5_000, 'password change must disconnect every session');
    assert.deepEqual(reasons, ['PASSWORD_CHANGED', 'PASSWORD_CHANGED']);
    let results = [];
    for (let i = 0; i < 30; i++) {
      results = await prisma.socketRevocationResult.findMany({ where: { controlId: row.controlId } });
      if (results.length === 2) break;
      await sleep(100);
    }
    assert.equal(results.length, 2); assert.ok(results.every(row => row.ackedAt && row.disconnectedAt));
  } finally { for (const socket of sockets) socket.close(); }
});
