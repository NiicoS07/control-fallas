import assert from 'node:assert/strict';
import test from 'node:test';

import {
  adjustColorForDarkMode,
  contrastRatio,
  readableTextOn,
  relativeLuminance,
  resolveTheme,
  validateTenantTheme,
  type BrandColors,
} from '@control-fallas/shared';

// Marca por defecto de la app (ver apps/web/src/lib/branding/defaults.ts),
// usada hoy por toda institución sin personalización.
const DEFAULT_BRAND: BrandColors = {
  primaryColor: '#1D3A6B',
  accentColor: '#2F5FB8',
  secondaryColor: '#1D3A6B',
};

test('contraste: blanco y negro son los extremos (21:1)', () => {
  assert.ok(Math.abs(contrastRatio('#FFFFFF', '#000000') - 21) < 0.01);
  assert.equal(contrastRatio('#1D3A6B', '#1D3A6B'), 1);
});

test('contraste: readableTextOn elige blanco sobre un fondo oscuro y negro sobre uno claro', () => {
  assert.equal(readableTextOn('#1D3A6B'), '#FFFFFF');
  assert.equal(readableTextOn('#FDE68A'), '#000000');
});

test('modo oscuro: un color de marca típico (medio/oscuro) no cambia', () => {
  assert.equal(adjustColorForDarkMode(DEFAULT_BRAND.primaryColor), DEFAULT_BRAND.primaryColor);
  assert.equal(adjustColorForDarkMode(DEFAULT_BRAND.accentColor), DEFAULT_BRAND.accentColor);
});

test('modo oscuro: un fondo muy claro se oscurece y uno casi negro se aclara', () => {
  assert.notEqual(adjustColorForDarkMode('#FDE68A'), '#FDE68A');
  assert.notEqual(adjustColorForDarkMode('#010101'), '#010101');
  assert.ok(relativeLuminance(adjustColorForDarkMode('#FDE68A')) < relativeLuminance('#FDE68A'));
  assert.ok(relativeLuminance(adjustColorForDarkMode('#010101')) > relativeLuminance('#010101'));
});

test('validación: tema null limpia la personalización', () => {
  const result = validateTenantTheme(null);
  assert.equal(result.ok, true);
  assert.equal(result.ok && result.value, null);
});

test('validación: un tema completo y válido se acepta y normaliza a mayúsculas', () => {
  const result = validateTenantTheme({
    navbar: { bg: '#d0161b', text: '#ffffff', active: '#fde68a' },
    footer: { bg: '#111827', text: '#e5e7eb', link: '#e5e7eb' },
    buttonPrimary: { bg: '#d0161b', text: '#ffffff', hoverBg: '#9b1016' },
    buttonSecondary: { border: '#d0161b', text: '#d0161b' },
  });
  assert.equal(result.ok, true);
  if (result.ok && result.value) {
    assert.equal(result.value.navbar?.bg, '#D0161B');
    assert.equal(result.value.schemaVersion, 1);
  }
});

test('validación: rechaza una clave de grupo desconocida', () => {
  const result = validateTenantTheme({ navbar: { bg: '#FFFFFF', unknownField: '#FFFFFF' } });
  assert.equal(result.ok, false);
});

test('validación: rechaza una clave de nivel superior desconocida', () => {
  const result = validateTenantTheme({ pagina: { bg: '#FFFFFF' } });
  assert.equal(result.ok, false);
});

test('validación: rechaza schemaVersion distinta de 1', () => {
  const result = validateTenantTheme({ schemaVersion: 2, navbar: { bg: '#FFFFFF' } });
  assert.equal(result.ok, false);
});

test('validación: rechaza intentos de inyección de CSS en vez de un hex', () => {
  const intentosInyeccion = [
    'red; } body { display:none; } .x {',
    'url(javascript:alert(1))',
    '#FFF',
    '#GGGGGG',
    'rgb(0,0,0)',
    '#ffffff; background:url(x)',
    '<script>alert(1)</script>',
  ];
  for (const valorMalicioso of intentosInyeccion) {
    const result = validateTenantTheme({ navbar: { bg: valorMalicioso } });
    assert.equal(result.ok, false, `debería rechazar: ${valorMalicioso}`);
  }
});

test('validación: rechaza valores que no son string (number, bool, object, array, null)', () => {
  for (const valor of [123, true, {}, [], null]) {
    const result = validateTenantTheme({ navbar: { bg: valor } });
    assert.equal(result.ok, false);
  }
});

test('validación: rechaza un grupo que no es un objeto', () => {
  assert.equal(validateTenantTheme({ navbar: 'rojo' }).ok, false);
  assert.equal(validateTenantTheme({ navbar: ['#FFFFFF'] }).ok, false);
  assert.equal(validateTenantTheme({ navbar: null }).ok, false);
});

test('validación: rechaza el tema raíz si no es objeto ni null', () => {
  assert.equal(validateTenantTheme('no-es-un-objeto').ok, false);
  assert.equal(validateTenantTheme(42).ok, false);
  assert.equal(validateTenantTheme([]).ok, false);
});

test('validación: __proto__ como clave de nivel superior se rechaza (no es una clave conocida)', () => {
  const malicioso = JSON.parse('{"__proto__": {"polluted": true}}');
  const result = validateTenantTheme(malicioso);
  assert.equal(result.ok, false);
});

test('resolveTheme por defecto: sin tema, reproduce exactamente los valores actuales de la web', () => {
  const resolved = resolveTheme(DEFAULT_BRAND, null);
  assert.equal(resolved.light.navbar.bg, DEFAULT_BRAND.primaryColor);
  assert.equal(resolved.light.navbar.text, '#FFFFFF');
  assert.equal(resolved.light.navbar.active, DEFAULT_BRAND.accentColor);

  // Footer: hoy es bg-zinc-800 / text-gray-300, fijo, sin relación con la marca.
  assert.equal(resolved.light.footer.bg, '#27272A');
  assert.equal(resolved.light.footer.text, '#D1D5DB');
  assert.equal(resolved.light.footer.link, '#D1D5DB');

  assert.equal(resolved.light.buttonPrimary.bg, DEFAULT_BRAND.primaryColor);
  assert.equal(resolved.light.buttonPrimary.text, '#FFFFFF');
  assert.equal(resolved.light.buttonPrimary.hoverBg, DEFAULT_BRAND.accentColor);

  assert.equal(resolved.light.buttonSecondary.border, DEFAULT_BRAND.secondaryColor);
  assert.equal(resolved.light.buttonSecondary.text, DEFAULT_BRAND.secondaryColor);
});

test('resolveTheme por defecto: sin tema, el modo oscuro de navbar y botón principal no cambia (igual que hoy)', () => {
  const resolved = resolveTheme(DEFAULT_BRAND, null);
  assert.deepEqual(resolved.dark.navbar, resolved.light.navbar);
  assert.deepEqual(resolved.dark.buttonPrimary, resolved.light.buttonPrimary);
});

test('resolveTheme por defecto: sin tema, el botón secundario se aclara en oscuro (igual que el .dark .btn-secondary de hoy)', () => {
  const resolved = resolveTheme(DEFAULT_BRAND, null);
  // color-mix(in srgb, secondaryColor 55%, white) para #1D3A6B.
  assert.equal(resolved.dark.buttonSecondary.border, '#8393AE');
  assert.equal(resolved.dark.buttonSecondary.text, '#8393AE');
  assert.notDeepEqual(resolved.dark.buttonSecondary, resolved.light.buttonSecondary);
});

test('resolveTheme por defecto: sin tema, el footer en oscuro pasa a zinc-900 (igual que hoy)', () => {
  const resolved = resolveTheme(DEFAULT_BRAND, null);
  assert.equal(resolved.dark.footer.bg, '#18181B');
  assert.equal(resolved.dark.footer.text, '#D1D5DB');
});

test('resolveTheme con theme undefined se comporta igual que con theme null', () => {
  const conUndefined = resolveTheme(DEFAULT_BRAND, undefined);
  const conNull = resolveTheme(DEFAULT_BRAND, null);
  assert.deepEqual(conUndefined, conNull);
});

test('resolveTheme parcial: personalizar solo un token no afecta a los demás del mismo grupo', () => {
  const resolved = resolveTheme(DEFAULT_BRAND, { schemaVersion: 1, navbar: { bg: '#D0161B' } });
  assert.equal(resolved.light.navbar.bg, '#D0161B');
  // El texto sigue derivándose por contraste, ahora contra el nuevo fondo.
  assert.equal(resolved.light.navbar.text, readableTextOn('#D0161B'));
  // El ítem activo no se tocó: sigue derivado del acento.
  assert.equal(resolved.light.navbar.active, DEFAULT_BRAND.accentColor);
  // Footer y botones, sin personalizar, siguen en sus valores por defecto.
  assert.equal(resolved.light.footer.bg, '#27272A');
  assert.equal(resolved.light.buttonPrimary.bg, DEFAULT_BRAND.primaryColor);
});

test('resolveTheme completo: los 4 grupos personalizados devuelven exactamente lo publicado en claro', () => {
  const resolved = resolveTheme(DEFAULT_BRAND, {
    schemaVersion: 1,
    navbar: { bg: '#D0161B', text: '#FFFFFF', active: '#FDE68A' },
    footer: { bg: '#111827', text: '#E5E7EB', link: '#E5E7EB' },
    buttonPrimary: { bg: '#D0161B', text: '#FFFFFF', hoverBg: '#9B1016' },
    buttonSecondary: { border: '#D0161B', text: '#D0161B' },
  });
  assert.deepEqual(resolved.light, {
    navbar: { bg: '#D0161B', text: '#FFFFFF', active: '#FDE68A' },
    footer: { bg: '#111827', text: '#E5E7EB', link: '#E5E7EB' },
    buttonPrimary: { bg: '#D0161B', text: '#FFFFFF', hoverBg: '#9B1016' },
    buttonSecondary: { border: '#D0161B', text: '#D0161B' },
  });
});

test('resolveTheme modo oscuro: un navbar personalizado con un fondo muy claro se oscurece en modo oscuro', () => {
  const resolved = resolveTheme(DEFAULT_BRAND, { schemaVersion: 1, navbar: { bg: '#FDE68A' } });
  assert.notEqual(resolved.dark.navbar.bg, resolved.light.navbar.bg);
  assert.ok(relativeLuminance(resolved.dark.navbar.bg) < relativeLuminance(resolved.light.navbar.bg));
});

test('resolveTheme modo oscuro: un footer personalizado se oscurece más en modo oscuro', () => {
  const resolved = resolveTheme(DEFAULT_BRAND, { schemaVersion: 1, footer: { bg: '#334155' } });
  assert.notEqual(resolved.dark.footer.bg, resolved.light.footer.bg);
  assert.ok(relativeLuminance(resolved.dark.footer.bg) < relativeLuminance(resolved.light.footer.bg));
});

test('resolveTheme: una institución sin fila de branding personalizado (theme null) sigue funcionando con solo sus 3 colores', () => {
  const resolved = resolveTheme({ primaryColor: '#000000', accentColor: '#333333', secondaryColor: '#666666' }, null);
  assert.equal(resolved.light.navbar.bg, '#000000');
  assert.ok(resolved.light.navbar.text === '#FFFFFF' || resolved.light.navbar.text === '#000000');
});
