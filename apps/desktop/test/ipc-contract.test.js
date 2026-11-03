const assert = require('node:assert/strict');
const { readdirSync, readFileSync, statSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.resolve(__dirname, '..');
function sourceFiles(dir) {
  return readdirSync(dir).flatMap(name => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? sourceFiles(full) : [full];
  }).filter(file => /\.(ts|tsx|js)$/.test(file));
}

test('renderer owns no network primitive, bearer, generic store, or Firebase seam', () => {
  const renderer = sourceFiles(path.join(root, 'src/renderer')).map(file => readFileSync(file, 'utf8')).join('\n');
  assert.doesNotMatch(renderer, /\bfetch\s*\(/);
  assert.doesNotMatch(renderer, /Authorization|Bearer|accessToken|electronAPI|firebase|firestore/i);
  assert.doesNotMatch(renderer, /equipos-updated|pisos-updated|["']labs["']|["']aulas["']/);
});

test('preload exposes only the closed controlFallas bridge', () => {
  const preload = readFileSync(path.join(root, 'src/main/preload.ts'), 'utf8');
  assert.equal((preload.match(/contextBridge\.exposeInMainWorld/g) || []).length, 1);
  assert.match(preload, /exposeInMainWorld\('controlFallas'/);
  assert.match(preload, /onInvalidation/);
  assert.match(preload, /onRealtimeStatus/);
  assert.match(preload, /onSessionRevoked/);
});

test('la lista cerrada de operaciones incluye la configuración del servidor', () => {
  const preload = readFileSync(path.join(root, 'src/main/preload.ts'), 'utf8');
  const [, operationsLiteral] = preload.match(/const operations = new Set\((\[[^\]]*\])\)/) || [];
  assert.ok(operationsLiteral, 'no se encontró la lista cerrada de operaciones en preload.ts');
  const operations = JSON.parse(operationsLiteral.replace(/'/g, '"'));
  for (const operationId of ['config.server.get', 'config.server.check', 'config.server.set']) {
    assert.ok(operations.includes(operationId), `falta ${operationId} en la lista cerrada`);
  }
  const main = readFileSync(path.join(root, 'src/main/main.ts'), 'utf8');
  for (const operationId of operations) {
    assert.match(main, new RegExp(`operationId === '${operationId.replace(/\./g, '\\.')}'|'${operationId.replace(/\./g, '\\.')}':`), `${operationId} no está implementado en main.ts`);
  }
});

// Ticket "solicitud-escritorio": no agrega una operación nueva al puente (la
// creación de una solicitud reutiliza 'ticket.create', que ya es POST
// /api/tickets con `tipo` variable). Esta prueba generaliza el contrato: toda
// llamada a invoke(...) en el renderer -- la use quien la use -- tiene que
// nombrar una operación que preload.ts ya declaró en su lista cerrada, así
// que una operación inventada o mal escrita se detecta sola.
test('toda llamada a invoke() en el renderer usa una operación de la lista cerrada', () => {
  const preload = readFileSync(path.join(root, 'src/main/preload.ts'), 'utf8');
  const [, operationsLiteral] = preload.match(/const operations = new Set\((\[[^\]]*\])\)/) || [];
  assert.ok(operationsLiteral, 'no se encontró la lista cerrada de operaciones en preload.ts');
  const operations = new Set(JSON.parse(operationsLiteral.replace(/'/g, '"')));

  const renderer = sourceFiles(path.join(root, 'src/renderer'));
  for (const file of renderer) {
    const content = readFileSync(file, 'utf8');
    for (const match of content.matchAll(/\binvoke\(\s*['"]([a-zA-Z0-9_.]+)['"]/g)) {
      assert.ok(operations.has(match[1]), `${file} invoca '${match[1]}', que no está en la lista cerrada de preload.ts`);
    }
  }
});

// Revision fria (ticket "solicitud-escritorio", hallazgo 3): validateInput
// para 'ticket.create' no solo exige que el body sea un objeto, delega la
// forma interna a validateTicketCreateBody (que sí se puede probar
// directamente, ver ticket-create-validation.test.js, porque vive fuera de
// main.ts y no depende de Electron).
test("validateInput de 'ticket.create' valida la forma interna del body, no solo que sea un objeto", () => {
  const main = readFileSync(path.join(root, 'src/main/main.ts'), 'utf8');
  assert.match(main, /import \{ validateTicketCreateBody \} from '\.\/ticketCreateValidation'/);
  const start = main.indexOf("operationId === 'ticket.create'");
  assert.ok(start >= 0, "no se encontró la rama de 'ticket.create' en validateInput");
  const end = main.indexOf('} else if (keys.length !== 0)', start);
  const block = main.slice(start, end);
  assert.match(block, /validateTicketCreateBody\(input\.body\)/);
});

test('main owns encrypted session and Socket lifecycle', () => {
  const main = readFileSync(path.join(root, 'src/main/main.ts'), 'utf8');
  assert.match(main, /safeStorage\.encryptString/);
  assert.match(main, /io\(urlOverride \?\? apiBase\(\)/);
  assert.match(main, /realtimeSeenEventIds/);
  assert.match(main, /gapDetected/);
  assert.match(main, /REST_ONLY/);
  assert.doesNotMatch(main, /ipcMain\.handle\(['"]store:/);
});
