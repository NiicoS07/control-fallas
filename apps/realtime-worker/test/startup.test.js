const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const test = require('node:test');
const { io } = require('socket.io-client');
const { createServer } = require('node:net');

async function freePort() {
  const server = createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return port;
}

test('production refuses to start without NEXTAUTH_SECRET and explains the launch command', async () => {
  const child = spawn(process.execPath, ['src/index.js'], { env: { ...process.env, NODE_ENV: 'production', NEXTAUTH_SECRET: '', CF_INTERNAL_EVENT_KEYS: '' } });
  let stderr = '';
  child.stderr.on('data', chunk => { stderr += chunk; });
  const [exit] = await once(child, 'exit');
  assert.equal(exit, 1);
  assert.match(stderr, /Falta NEXTAUTH_SECRET/);
  assert.match(stderr, /set -a; \. ..\/web\/\.env.local; set \+a; WS_PORT=3002 npm run dev/);
});

test('test-mode missing secret uses SERVER_MISCONFIGURED and warns about disabled dispatch', async () => {
  const port = await freePort();
  const child = spawn(process.execPath, ['src/index.js'], { env: { ...process.env, NODE_ENV: 'test', WS_PORT: String(port), NEXTAUTH_SECRET: '', CF_INTERNAL_EVENT_KEYS: '' } });
  let stderr = '';
  child.stderr.on('data', chunk => { stderr += chunk; });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('worker not listening')), 5000);
    child.stdout.on('data', chunk => { if (String(chunk).includes('listening')) { clearTimeout(timer); resolve(); } });
  });
  const socket = io(`http://127.0.0.1:${port}`, { transports: ['websocket'], reconnection: false, auth: { token: 'must-not-be-logged' } });
  try {
    const [error] = await once(socket, 'connect_error');
    assert.equal(error.data.code, 'SERVER_MISCONFIGURED');
    assert.match(stderr, /WARNING: falta CF_INTERNAL_EVENT_KEYS/);
    assert.match(stderr, /handshake rejected/);
    assert.ok(!stderr.includes('must-not-be-logged'));
    for (let i = 0; i < 4; i++) {
      const retry = io(`http://127.0.0.1:${port}`, { transports: ['websocket'], reconnection: false });
      try {
        const [error] = await once(retry, 'connect_error');
        assert.equal(error.data.code, 'SERVER_MISCONFIGURED');
      } finally { retry.close(); }
    }
    assert.equal((stderr.match(/handshake rejected/g) || []).length, 1, 'repeated handshakes must not flood warning logs');
  } finally {
    socket.close();
    const exited = once(child, 'close'); child.kill('SIGTERM'); await exited;
  }
  assert.match(stderr, /4 rechazos adicionales en los últimos 30 s/);
});
