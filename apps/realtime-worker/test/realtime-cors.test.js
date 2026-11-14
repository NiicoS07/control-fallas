const assert = require('node:assert/strict');
const test = require('node:test');
const { createServer } = require('node:http');
const cors = require('cors');
const { realtimeCorsOptions } = require('../src/realtime-cors');

test('la política admite Next y los orígenes adicionales explícitos, sin comodines', () => {
  const options = realtimeCorsOptions({
    NEXTAUTH_URL: 'http://192.168.1.5:3000',
    CF_REALTIME_ALLOWED_ORIGINS: 'http://192.168.1.5:3011,http://192.168.1.5:3000',
  });
  assert.deepEqual(options.origin, ['http://192.168.1.5:3000', 'http://192.168.1.5:3011']);
  assert.equal(options.credentials, true);
  assert.deepEqual(realtimeCorsOptions({}).origin, []);
});

test('GET /realtime/config entrega CORS a cada origen autorizado y no a otros', async () => {
  const middleware = cors(realtimeCorsOptions({
    NEXTAUTH_URL: 'http://192.168.1.5:3000',
    CF_REALTIME_ALLOWED_ORIGINS: 'http://192.168.1.5:3011',
  }));
  const server = createServer((req, res) => middleware(req, res, () => {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ mode: 'socket' }));
  }));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const address = `http://127.0.0.1:${server.address().port}/realtime/config`;
    for (const origin of ['http://192.168.1.5:3000', 'http://192.168.1.5:3011']) {
      const response = await fetch(address, { headers: { Origin: origin } });
      assert.equal(response.headers.get('access-control-allow-origin'), origin);
      assert.equal(response.headers.get('access-control-allow-credentials'), 'true');
      assert.match(response.headers.get('vary'), /Origin/);
      assert.equal((await response.json()).mode, 'socket');
    }
    const rejected = await fetch(address, { headers: { Origin: 'https://untrusted.example' } });
    assert.equal(rejected.headers.get('access-control-allow-origin'), null);
    const preflight = await fetch(address, {
      method: 'OPTIONS',
      headers: { Origin: 'http://192.168.1.5:3011', 'Access-Control-Request-Method': 'GET' },
    });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('access-control-allow-origin'), 'http://192.168.1.5:3011');
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});
