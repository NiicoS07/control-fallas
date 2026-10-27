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

test('snapshot que ya trae theme en el formato completo (post-fixup) lo devuelve tal cual, sin re-derivar', () => {
  const temaPersonalizado = {
    navbar: { bg: '#0F766E', text: '#FFFFFF', active: '#FDE68A' },
    footer: { bg: '#111827', text: '#D9F99D', link: '#D9F99D' },
    buttonPrimary: { bg: '#0F766E', text: '#FFFFFF', hoverBg: '#0D9488', border: 'transparent', invert: false },
    buttonSecondary: { border: '#0F766E', text: '#0F766E', bg: 'transparent', hoverBg: '#0D9488', invert: false },
  };
  const snapshot = { primaryColor: '#D0161B', theme: temaPersonalizado };
  assert.deepEqual(deriveSnapshotTheme(snapshot), temaPersonalizado);
});

test('snapshot que ya trae theme pero invertido se conserva tal cual (los campos nuevos no se pisan si ya están)', () => {
  const temaInvertido = {
    navbar: { bg: '#0F766E', text: '#FFFFFF', active: '#FDE68A' },
    footer: { bg: '#111827', text: '#D9F99D', link: '#D9F99D' },
    buttonPrimary: { bg: 'transparent', text: '#0F766E', hoverBg: '#CFFAFE', border: '#0F766E', invert: true },
    buttonSecondary: { border: '#0F766E', text: '#FFFFFF', bg: '#0F766E', hoverBg: '#0B5C54', invert: true },
  };
  const snapshot = { primaryColor: '#D0161B', theme: temaInvertido };
  assert.deepEqual(deriveSnapshotTheme(snapshot), temaInvertido);
});

// Fixup de la revisión de branding-logo-botones (hallazgo #2): un snapshot
// cacheado de ANTES de este ticket trae theme.buttonPrimary/buttonSecondary
// sin border/bg/hoverBg/invert. deriveSnapshotTheme debe completarlos con
// defaults explícitos, igual que ya hace refreshBranding() con los 4 campos
// del logo — nunca devolver esos campos en `undefined` al renderer.
test('snapshot con theme del formato de antes de branding-logo-botones (sin border/bg/invert en los botones) se completa con los defaults de "no invertido"', () => {
  const temaViejo = {
    navbar: { bg: '#0F766E', text: '#FFFFFF', active: '#FDE68A' },
    footer: { bg: '#111827', text: '#D9F99D', link: '#D9F99D' },
    buttonPrimary: { bg: '#0F766E', text: '#FFFFFF', hoverBg: '#0D9488' },
    buttonSecondary: { border: '#0F766E', text: '#0F766E' },
  };
  const snapshot = { primaryColor: '#D0161B', theme: temaViejo };
  const theme = deriveSnapshotTheme(snapshot);
  assert.equal(theme.buttonPrimary.border, 'transparent');
  assert.equal(theme.buttonPrimary.invert, false);
  // Los campos que sí traía el snapshot viejo se conservan tal cual.
  assert.equal(theme.buttonPrimary.bg, '#0F766E');
  assert.equal(theme.buttonPrimary.hoverBg, '#0D9488');
  assert.equal(theme.buttonSecondary.bg, 'transparent');
  assert.equal(theme.buttonSecondary.invert, false);
  // hoverBg (nuevo del fixup) cae al mismo color que el borde, como un tinte neutro de partida.
  assert.equal(theme.buttonSecondary.hoverBg, '#0F766E');
  assert.equal(theme.buttonSecondary.border, '#0F766E');
  assert.equal(theme.buttonSecondary.text, '#0F766E');
});

test('snapshot con theme del formato tema-editor pero sin buttonSecondary.border (caso extremo) no revienta: hoverBg cae a transparent', () => {
  const snapshot = { primaryColor: '#D0161B', theme: { buttonSecondary: { text: '#0F766E' } } };
  const theme = deriveSnapshotTheme(snapshot);
  assert.equal(theme.buttonSecondary.hoverBg, 'transparent');
});

test('snapshot null o sin primaryColor (nunca hubo fetch exitoso) no deriva nada', () => {
  assert.equal(deriveSnapshotTheme(null), null);
  assert.equal(deriveSnapshotTheme(undefined), null);
  assert.equal(deriveSnapshotTheme({}), null);
});
