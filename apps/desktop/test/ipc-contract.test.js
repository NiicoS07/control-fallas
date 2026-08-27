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

test('main owns encrypted session and Socket lifecycle', () => {
  const main = readFileSync(path.join(root, 'src/main/main.ts'), 'utf8');
  assert.match(main, /safeStorage\.encryptString/);
  assert.match(main, /io\(apiBase\(\)/);
  assert.match(main, /realtimeSeenEventIds/);
  assert.match(main, /gapDetected/);
  assert.match(main, /REST_ONLY/);
  assert.doesNotMatch(main, /ipcMain\.handle\(['"]store:/);
});
