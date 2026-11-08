const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const { describirErrorLogin } = require('../src/renderer/lib/loginErrors.ts');
const root = path.resolve(__dirname, '..');

test('login: credenciales incorrectas muestra un mensaje neutral sin filtrar AUTH_REQUIRED', () => {
  const message = describirErrorLogin({ code: 'AUTH_REQUIRED', status: 401, apiMessage: 'Credenciales incorrectas' });
  assert.equal(message, 'Usuario o contraseña incorrectos');
  assert.doesNotMatch(message, /AUTH_REQUIRED|BAD_REQUEST/);
});

test('login: BAD_REQUEST y otros 400 muestran mensajes claros sin exponer códigos', () => {
  assert.equal(describirErrorLogin({ code: 'BAD_REQUEST', status: 400 }), 'Por favor, completa todos los campos');
  const otherBadRequest = describirErrorLogin({ code: 'INVALID_INPUT', status: 400 });
  assert.equal(otherBadRequest, 'Revisa los datos ingresados e inténtalo nuevamente');
  assert.doesNotMatch(otherBadRequest, /INVALID_INPUT|BAD_REQUEST/);
});

test('login: errores de transporte muestran un mensaje genérico de conexión', () => {
  for (const error of [{ code: 'SERVER_UNAVAILABLE' }]) {
    assert.equal(describirErrorLogin(error), 'No se pudo conectar con el servidor');
  }
});

test('main clasifica errores de fetch y timeout como SERVER_UNAVAILABLE', () => {
  const main = readFileSync(path.join(root, 'src/main/main.ts'), 'utf8');
  assert.match(main, /err\?\.name === 'AbortError'/);
  assert.match(main, /fetch failed\|network\|socket/);
  assert.match(main, /isTransportFailure \? 'SERVER_UNAVAILABLE'/);
});

test('LoginScreen usa el mapeador en vez del mensaje/código crudo de la excepción', () => {
  const screen = readFileSync(path.join(root, 'src/renderer/screens/LoginScreen.tsx'), 'utf8');
  assert.match(screen, /setError\(describirErrorLogin\(err\)\)/);
  assert.doesNotMatch(screen, /setError\(err\.message/);
});

test('login conserva mensajes de suspensión y revocación que entrega la API', () => {
  assert.equal(describirErrorLogin({ code: 'TENANT_SUSPENDED', apiMessage: 'Institución no disponible temporalmente' }), 'Institución no disponible temporalmente');
  assert.equal(describirErrorLogin({ code: 'AUTH_REVOKED', status: 401, apiMessage: 'La sesión fue revocada' }), 'La sesión fue revocada');
  assert.equal(describirErrorLogin({ code: 'SESSION_REVOKED', apiMessage: 'La sesión fue revocada' }), 'La sesión fue revocada');
});
