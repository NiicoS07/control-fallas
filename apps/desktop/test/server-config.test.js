const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const { validateServerUrl, PRESET_SERVERS, resolveServerUrl } = require('../src/main/serverUrl.ts');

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

test('acepta http en el loopback IPv6 ([::1]), igual que en 127.0.0.1', () => {
  for (const input of ['http://[::1]', 'http://[::1]:3000', 'http://[0:0:0:0:0:0:0:1]']) {
    const result = validateServerUrl(input);
    assert.equal(result.ok, true, `${input} debería ser válida`);
  }
});

test('acepta http en direcciones IPv6 privadas: único local (fc00::/7) y link-local (fe80::/10)', () => {
  for (const input of ['http://[fc00::1]', 'http://[fd12:3456::1]', 'http://[fe80::1]', 'http://[fe80::1]:3000', 'http://[febf::1]']) {
    const result = validateServerUrl(input);
    assert.equal(result.ok, true, `${input} debería ser válida`);
  }
});

test('rechaza http en IPv6 fuera de los rangos privados (exige https)', () => {
  for (const input of ['http://[2001:db8::1]', 'http://[fec0::1]']) {
    const result = validateServerUrl(input);
    assert.equal(result.ok, false, `${input} no debería ser válida`);
    assert.equal(result.error, 'HTTPS_REQUIRED');
  }
});

test('rechaza 0.0.0.0 y :: (hosts "sin destino") con cualquier protocolo', () => {
  for (const input of ['http://0.0.0.0', 'https://0.0.0.0', 'http://[::]', 'https://[::]', 'http://[0:0:0:0:0:0:0:0]']) {
    const result = validateServerUrl(input);
    assert.equal(result.ok, false, `${input} no debería ser válida`);
    assert.equal(result.error, 'HOST_NOT_ALLOWED');
  }
});

test('resolveServerUrl: lo guardado por el usuario gana sobre el .env y sobre el valor por defecto', () => {
  const result = resolveServerUrl({ saved: 'http://localhost:3000', envUrl: 'https://control-fallas.dev', packaged: false });
  assert.deepEqual(result, { url: 'http://localhost:3000', source: 'saved' });
});

test('resolveServerUrl: sin URL guardada, el .env gana sobre el valor por defecto (caso real: .env apunta a producción)', () => {
  const result = resolveServerUrl({ saved: undefined, envUrl: 'https://control-fallas.dev', packaged: false });
  assert.deepEqual(result, { url: 'https://control-fallas.dev', source: 'env' });
});

test('resolveServerUrl: sin URL guardada ni .env, usa el valor por defecto según si está empaquetada', () => {
  assert.deepEqual(resolveServerUrl({ saved: undefined, envUrl: undefined, packaged: false }), { url: 'http://localhost:3000', source: 'default' });
  assert.deepEqual(resolveServerUrl({ saved: undefined, envUrl: undefined, packaged: true }), { url: 'https://control-fallas.dev', source: 'default' });
});

test('resolveServerUrl: "Restablecer" (sin URL guardada) vuelve al .env cuando existe, no al valor por defecto', () => {
  const result = resolveServerUrl({ saved: null, envUrl: 'https://control-fallas.dev', packaged: false });
  assert.equal(result.source, 'env');
  assert.equal(result.url, 'https://control-fallas.dev');
});

test('resolveServerUrl normaliza la barra final tanto en lo guardado como en el .env', () => {
  assert.equal(resolveServerUrl({ saved: 'http://localhost:3000/', envUrl: null, packaged: false }).url, 'http://localhost:3000');
  assert.equal(resolveServerUrl({ saved: null, envUrl: 'https://control-fallas.dev/', packaged: false }).url, 'https://control-fallas.dev');
});

test("config.server.get y config.server.set exponen 'source' (no un simple isDefault)", () => {
  const main = readFileSync(path.join(__dirname, '..', 'src', 'main', 'main.ts'), 'utf8');
  assert.match(main, /serverConfigSnapshot[\s\S]{0,200}source:\s*resolved\.source/);
  assert.doesNotMatch(main, /isDefault/);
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

test('ninguna petición hacia el servidor configurado usa fetch directo: todas pasan por fetchNoRedirect', () => {
  const main = readFileSync(path.join(__dirname, '..', 'src', 'main', 'main.ts'), 'utf8');
  // No debería quedar ningún `fetch(` suelto: todo pasa por fetchNoRedirect(...).
  assert.doesNotMatch(main, /\bfetch\(/);
  assert.match(main, /fetchNoRedirect\(`\$\{base\}\/api\/public\/institutions/); // refreshBranding
  assert.match(main, /fetchNoRedirect\(`\$\{base\}\/api\/auth\/renew/); // refreshLifecycle (renovación)
  assert.match(main, /fetchNoRedirect\(`\$\{base\}\$\{REALTIME_CONFIG_PATH\}/); // refreshLifecycle (config)
  assert.match(main, /fetchNoRedirect\(`\$\{base\}\$\{operation\.path\(input\)\}`/); // dispatcher genérico
  assert.match(main, /fetchNoRedirect\(`\$\{validation\.url\}\/api\/health`/); // config.server.check
});

test('config.server.set incrementa la época ANTES de limpiar sesión/branding/socket', () => {
  const main = readFileSync(path.join(__dirname, '..', 'src', 'main', 'main.ts'), 'utf8');
  const start = main.indexOf("operationId === 'config.server.set'");
  const end = main.indexOf("operationId === 'realtime.applied'", start);
  const block = main.slice(start, end);
  const epochIndex = block.indexOf('serverEpoch.next()');
  const clearIndex = block.indexOf('clearSession()');
  assert.ok(epochIndex >= 0, 'no se encontró serverEpoch.next() en config.server.set');
  assert.ok(clearIndex >= 0, 'no se encontró clearSession() en config.server.set');
  assert.ok(epochIndex < clearIndex, 'serverEpoch.next() debe llamarse antes de clearSession()');
});

test('refreshLifecycle y refreshBranding descartan su resultado si la época cambió mientras esperaban la red', () => {
  const main = readFileSync(path.join(__dirname, '..', 'src', 'main', 'main.ts'), 'utf8');
  const lifecycleStart = main.indexOf('async function refreshLifecycle');
  const lifecycleEnd = main.indexOf('ipcMain.handle', lifecycleStart);
  const lifecycleBlock = main.slice(lifecycleStart, lifecycleEnd);
  assert.match(lifecycleBlock, /serverEpoch\.current\(\)/);
  assert.match(lifecycleBlock, /serverEpoch\.isStale\(epoch\)/);

  const brandingStart = main.indexOf('async function refreshBranding');
  const brandingEnd = main.indexOf('async function refreshLifecycle', brandingStart);
  const brandingBlock = main.slice(brandingStart, brandingEnd);
  assert.match(brandingBlock, /serverEpoch\.current\(\)/);
  assert.match(brandingBlock, /serverEpoch\.isStale\(epoch\)/);
});

test('el dispatcher renueva el token vencido antes de pedir y reintenta una vez ante un 401', () => {
  const main = readFileSync(path.join(__dirname, '..', 'src', 'main', 'main.ts'), 'utf8');
  const start = main.indexOf('async function handleInvoke');
  const end = main.indexOf("if (operationId === 'auth.desktopLogin')", start);
  const block = main.slice(start, end);
  const renewBefore = block.indexOf('needsRenew(current');
  const firstSend = block.indexOf('await send(headers)');
  assert.ok(renewBefore > -1 && firstSend > renewBefore, 'renueva antes del primer envío');
  assert.match(block, /response\.status === 401/);
  assert.equal((block.match(/renewSessionOnce\(/g) || []).length, 2);
});
