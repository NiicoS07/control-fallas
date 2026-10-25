const assert = require('node:assert/strict');
const http = require('node:http');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const { fetchNoRedirect, isRedirectResponse, RedirectNotAllowedError } = require('../src/main/serverHealth.ts');
const { validateServerUrl } = require('../src/main/serverUrl.ts');

function listen(server) {
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
}

function close(server) {
  return new Promise(resolve => server.close(resolve));
}

// Reproduce el hallazgo de la revisión: un servidor "público" que pasó la
// validación de host responde /api/health con un 302 hacia un servicio
// interno (loopback). fetchNoRedirect no debe seguir ese redirect.
test('fetchNoRedirect no sigue un 302 hacia un servicio interno (repro del hallazgo crítico)', async () => {
  let internalHits = 0;
  const internal = http.createServer((_req, res) => {
    internalHits += 1;
    res.writeHead(200, { 'content-type': 'text/plain' });
    res.end('INTERNAL-SECRET-OK');
  });
  const internalPort = await listen(internal);

  const pub = http.createServer((_req, res) => {
    res.writeHead(302, { Location: `http://127.0.0.1:${internalPort}/secret` });
    res.end();
  });
  const pubPort = await listen(pub);

  try {
    await assert.rejects(
      () => fetchNoRedirect(`http://127.0.0.1:${pubPort}/api/health`),
      RedirectNotAllowedError,
    );
    assert.equal(internalHits, 0, 'el servicio interno nunca debería recibir la petición redirigida');
  } finally {
    await close(internal);
    await close(pub);
  }
});

test('fetchNoRedirect deja pasar una respuesta normal (sin redirect)', async () => {
  const healthy = http.createServer((_req, res) => { res.writeHead(200); res.end('ok'); });
  const port = await listen(healthy);
  try {
    const response = await fetchNoRedirect(`http://127.0.0.1:${port}/api/health`);
    assert.equal(response.status, 200);
    assert.equal(await response.text(), 'ok');
  } finally {
    await close(healthy);
  }
});

test('isRedirectResponse reconoce cualquier 3xx y la respuesta opaca de los navegadores', () => {
  assert.equal(isRedirectResponse({ status: 301 }), true);
  assert.equal(isRedirectResponse({ status: 302 }), true);
  assert.equal(isRedirectResponse({ status: 307 }), true);
  assert.equal(isRedirectResponse({ status: 399 }), true);
  assert.equal(isRedirectResponse({ status: 0, type: 'opaqueredirect' }), true);
  assert.equal(isRedirectResponse({ status: 200 }), false);
  assert.equal(isRedirectResponse({ status: 404 }), false);
});

// config.server.check compone validateServerUrl + fetchNoRedirect igual que
// main.ts; lo reproducimos aquí tal cual para probarlo sin Electron.
async function checkServerHealth(input, timeoutMs = 5000) {
  const validation = validateServerUrl(input);
  if (!validation.ok) return { status: 'error', error: validation.error };
  const startedAt = Date.now();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchNoRedirect(`${validation.url}/api/health`, { signal: controller.signal });
    if (!response.ok) return { status: 'error', error: 'UNHEALTHY' };
    return { status: 'ok', latencyMs: Date.now() - startedAt };
  } catch (error) {
    if (error instanceof RedirectNotAllowedError) return { status: 'error', error: 'REDIRECTED' };
    return { status: 'error', error: error?.name === 'AbortError' ? 'TIMEOUT' : 'UNREACHABLE' };
  } finally {
    clearTimeout(timeout);
  }
}

test('config.server.check (recompuesto) reporta REDIRECTED en vez de seguir el 302, y nunca llega al destino interno', async () => {
  let internalHits = 0;
  const internal = http.createServer((_req, res) => { internalHits += 1; res.writeHead(200); res.end('INTERNAL-SECRET-OK'); });
  const internalPort = await listen(internal);

  const pub = http.createServer((_req, res) => {
    res.writeHead(302, { Location: `http://127.0.0.1:${internalPort}/secret` });
    res.end();
  });
  const pubPort = await listen(pub);

  try {
    const result = await checkServerHealth(`http://127.0.0.1:${pubPort}`);
    assert.deepEqual(result, { status: 'error', error: 'REDIRECTED' });
    assert.equal(internalHits, 0);
  } finally {
    await close(internal);
    await close(pub);
  }
});

test('config.server.check en main.ts usa fetchNoRedirect y reporta REDIRECTED en un 3xx', () => {
  const main = readFileSync(path.join(__dirname, '..', 'src', 'main', 'main.ts'), 'utf8');
  const start = main.indexOf("operationId === 'config.server.check'");
  const end = main.indexOf("operationId === 'config.server.set'", start);
  const block = main.slice(start, end);
  assert.match(block, /fetchNoRedirect/);
  assert.match(block, /RedirectNotAllowedError/);
  assert.match(block, /REDIRECTED/);
});
