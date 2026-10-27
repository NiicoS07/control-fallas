const assert = require('node:assert/strict');
const test = require('node:test');

const { deriveSnapshotTheme } = require('../src/main/brandingSnapshotTheme.ts');

test('snapshot sin theme (formato de antes de este ticket) deriva el color real de la institución, no el azul genérico de fallback', () => {
  const snapshotViejo = { primaryColor: '#D0161B', accentColor: '#9B1016', logoFondoActivo: false };
  const theme = deriveSnapshotTheme(snapshotViejo);
  assert.ok(theme, 'debería derivar un tema en vez de devolver null');
  assert.equal(theme.navbar.bg, '#D0161B');
  assert.equal(theme.buttonPrimary.bg, '#D0161B');
  assert.equal(theme.buttonPrimary.hoverBg, '#9B1016');
  // El fallback fijo de global.css (azul genérico): el bug reportado hacía
  // que el encabezado cayera aquí en vez del color real de la institución.
  assert.notEqual(theme.navbar.bg.toLowerCase(), '#2563eb');
});

test('snapshot sin accentColor (aún más viejo) usa primaryColor para ambos', () => {
  const theme = deriveSnapshotTheme({ primaryColor: '#0F766E' });
  assert.equal(theme.navbar.bg, '#0F766E');
  assert.equal(theme.navbar.active, '#0F766E');
  assert.equal(theme.buttonPrimary.hoverBg, '#0F766E');
});

test('snapshot que ya trae theme (formato de este ticket) lo devuelve tal cual, sin re-derivar', () => {
  const temaPersonalizado = {
    navbar: { bg: '#0F766E', text: '#FFFFFF', active: '#FDE68A' },
    footer: { bg: '#111827', text: '#D9F99D', link: '#D9F99D' },
    buttonPrimary: { bg: '#0F766E', text: '#FFFFFF', hoverBg: '#0D9488' },
    buttonSecondary: { border: '#0F766E', text: '#0F766E' },
  };
  const snapshot = { primaryColor: '#D0161B', theme: temaPersonalizado };
  assert.deepEqual(deriveSnapshotTheme(snapshot), temaPersonalizado);
});

test('snapshot null o sin primaryColor (nunca hubo fetch exitoso) no deriva nada', () => {
  assert.equal(deriveSnapshotTheme(null), null);
  assert.equal(deriveSnapshotTheme(undefined), null);
  assert.equal(deriveSnapshotTheme({}), null);
});
