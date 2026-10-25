const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const { validateServerUrl, PRESET_SERVERS } = require('../src/main/serverUrl.ts');

test('acepta los servidores predefinidos', () => {
  for (const preset of PRESET_SERVERS) {
    const result = validateServerUrl(preset.url);
    assert.equal(result.ok, true, `${preset.url} debería ser válida`);
    assert.equal(result.url, preset.url);
  }
});

test('acepta http en localhost y en IPs privadas de LAN, normalizando la barra final', () => {
  for (const input of [
    'http://localhost:3000',
    'http://localhost:3000/',
    'http://127.0.0.1:3000',
    'http://10.0.0.5',
    'http://172.16.0.1:8080',
    'http://172.31.255.255',
    'http://192.168.1.50:3000',
  ]) {
    const result = validateServerUrl(input);
    assert.equal(result.ok, true, `${input} debería ser válida`);
    assert.equal(result.url.endsWith('/'), false);
  }
});

test('rechaza http fuera de localhost o LAN, exigiendo https', () => {
  for (const input of ['http://control-fallas.dev', 'http://example.com', 'http://172.32.0.1', 'http://8.8.8.8']) {
    const result = validateServerUrl(input);
    assert.equal(result.ok, false, `${input} no debería ser válida`);
    assert.equal(result.error, 'HTTPS_REQUIRED');
  }
});

test('rechaza protocolos distintos de http y https', () => {
  for (const input of ['javascript:alert(1)', 'file:///etc/passwd', 'ftp://host.com']) {
    const result = validateServerUrl(input);
    assert.equal(result.ok, false, `${input} no debería ser válida`);
    assert.equal(result.error, 'PROTOCOL_NOT_ALLOWED');
  }
});

test('rechaza credenciales, rutas y fragmentos en la URL', () => {
  assert.equal(validateServerUrl('https://usuario:clave@control-fallas.dev').error, 'CREDENTIALS_NOT_ALLOWED');
  assert.equal(validateServerUrl('https://control-fallas.dev/ruta').error, 'PATH_NOT_ALLOWED');
  assert.equal(validateServerUrl('https://control-fallas.dev/#seccion').error, 'FRAGMENT_NOT_ALLOWED');
});

test('rechaza entradas vacías o que no parsean como URL', () => {
  assert.equal(validateServerUrl('').error, 'INVALID_URL');
  assert.equal(validateServerUrl('no-es-una-url').error, 'INVALID_URL');
});

test('config.server.set limpia la sesión, el branding y desconecta el realtime', () => {
  const main = readFileSync(path.join(__dirname, '..', 'src', 'main', 'main.ts'), 'utf8');
  const start = main.indexOf("operationId === 'config.server.set'");
  assert.ok(start >= 0, 'no se encontró el handler de config.server.set');
  const end = main.indexOf("operationId === 'realtime.applied'", start);
  const block = main.slice(start, end);
  assert.match(block, /clearSession\(\)/);
  assert.match(block, /brandingSnapshot/);
  assert.match(block, /realtimeSocket\?\.disconnect\(\)/);
  assert.match(block, /session-revoked/);
});

test('config.server.check nunca manda cabeceras de autorización ni el token de sesión', () => {
  const main = readFileSync(path.join(__dirname, '..', 'src', 'main', 'main.ts'), 'utf8');
  const start = main.indexOf("operationId === 'config.server.check'");
  assert.ok(start >= 0, 'no se encontró el handler de config.server.check');
  const end = main.indexOf("operationId === 'config.server.set'", start);
  const block = main.slice(start, end);
  assert.doesNotMatch(block, /authorization/i);
  assert.doesNotMatch(block, /accessToken/);
  assert.doesNotMatch(block, /session\(\)/);
});
