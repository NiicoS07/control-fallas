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
  assert.deepEqual(resolved.light.navbar, { bg: '#D0161B', text: '#FFFFFF', active: '#FDE68A' });
  assert.deepEqual(resolved.light.footer, { bg: '#111827', text: '#E5E7EB', link: '#E5E7EB' });
  // hoverBg del botón principal sin invertir sigue siendo el valor publicado
  // tal cual (no cambia de significado — ver fixup de hover de la revisión).
  assert.deepEqual(resolved.light.buttonPrimary, { bg: '#D0161B', text: '#FFFFFF', hoverBg: '#9B1016', border: 'transparent', invert: false });
  // buttonSecondary.hoverBg es nuevo (fixup de la revisión): se verifica por
  // contraste en los tests de hover de más abajo, no con un hex fijo acá.
  assert.equal(resolved.light.buttonSecondary.border, '#D0161B');
  assert.equal(resolved.light.buttonSecondary.text, '#D0161B');
  assert.equal(resolved.light.buttonSecondary.bg, 'transparent');
  assert.equal(resolved.light.buttonSecondary.invert, false);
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

// Hallazgo (bajo) de la revisión de la parte 1 (resolve.ts:103): un
// footer.text/footer.link personalizado sin footer.bg no se reajustaba al
// fondo oscuro por defecto. Los 4 tests siguientes cubren el fix.

test('resolveTheme footer: texto personalizado sin bg se respeta en ambos modos cuando los fondos por defecto son cercanos (caso real del hallazgo)', () => {
  const resolved = resolveTheme(DEFAULT_BRAND, { schemaVersion: 1, footer: { text: '#9CA3AF' } });
  // Los fondos por defecto (#27272A claro, #18181B oscuro) son ambos oscuros
  // y cercanos: el texto elegido contra uno pasa también contra el otro, así
  // que la elección explícita no se pisa en ningún modo.
  assert.equal(resolved.light.footer.text, '#9CA3AF');
  assert.equal(resolved.dark.footer.text, '#9CA3AF');
});

test('resolveTheme footer: texto personalizado sin bg se readapta solo en el modo donde deja de contrastar', () => {
  // #4B5563 contrasta 6.1:1 contra el bg claro personalizado (#E5E7EB) pero
  // cae a 4.34:1 (bajo el mínimo 4.5) contra el oscuro derivado automático.
  const resolved = resolveTheme(DEFAULT_BRAND, {
    schemaVersion: 1,
    footer: { bg: '#E5E7EB', text: '#4B5563' },
  });
  assert.equal(resolved.light.footer.text, '#4B5563', 'en claro se respeta: ahí sí contrasta');
  assert.notEqual(resolved.dark.footer.text, '#4B5563', 'en oscuro se readapta: ahí dejaba de contrastar');
  assert.ok(contrastRatio(resolved.dark.footer.text, resolved.dark.footer.bg) >= 4.5);
});

test('resolveTheme footer: link sigue la misma regla que el texto (se respeta salvo que falle el contraste en ese modo)', () => {
  const resolved = resolveTheme(DEFAULT_BRAND, {
    schemaVersion: 1,
    footer: { bg: '#E5E7EB', link: '#4B5563' },
  });
  assert.equal(resolved.light.footer.link, '#4B5563');
  assert.notEqual(resolved.dark.footer.link, '#4B5563');
  assert.ok(contrastRatio(resolved.dark.footer.link, resolved.dark.footer.bg) >= 4.5);
});

test('resolveTheme footer: bg personalizado sin texto deriva el texto por contraste contra el fondo real (no el gris fijo de siempre)', () => {
  const resolved = resolveTheme(DEFAULT_BRAND, { schemaVersion: 1, footer: { bg: '#F9FAFB' } });
  // Con un fondo casi blanco, el gris fijo FOOTER_DEFAULT_TEXT (#D1D5DB) sería
  // ilegible; debe derivarse negro/blanco por contraste, igual que el navbar.
  assert.equal(resolved.light.footer.text, readableTextOn('#F9FAFB'));
  assert.notEqual(resolved.light.footer.text, '#D1D5DB');
});

// Botones invertibles (ticket branding-logo-botones): "Invertir" cambia de
// relleno a contorno reusando los mismos colores. Apagado (por defecto),
// todo queda exactamente igual que antes de este ticket.

test('resolveTheme: invert apagado (u omitido) en los botones reproduce exactamente el relleno/contorno de siempre', () => {
  const sinInvert = resolveTheme(DEFAULT_BRAND, null);
  const conInvertFalse = resolveTheme(DEFAULT_BRAND, {
    schemaVersion: 1,
    buttonPrimary: { invert: false },
    buttonSecondary: { invert: false },
  });
  assert.deepEqual(conInvertFalse, sinInvert);
  assert.equal(sinInvert.light.buttonPrimary.invert, false);
  assert.equal(sinInvert.light.buttonPrimary.border, 'transparent');
  assert.equal(sinInvert.light.buttonSecondary.invert, false);
  assert.equal(sinInvert.light.buttonSecondary.bg, 'transparent');
});

test('resolveTheme: botón principal invertido pasa de relleno a contorno con los mismos colores', () => {
  const resolved = resolveTheme(DEFAULT_BRAND, { schemaVersion: 1, buttonPrimary: { invert: true } });
  assert.equal(resolved.light.buttonPrimary.invert, true);
  assert.equal(resolved.light.buttonPrimary.bg, 'transparent');
  assert.equal(resolved.light.buttonPrimary.border, DEFAULT_BRAND.primaryColor);
  assert.equal(resolved.light.buttonPrimary.text, DEFAULT_BRAND.primaryColor);
  // hoverBg SÍ cambia de significado al invertir (fixup de la revisión): ya
  // no es el acento sólido tal cual (eso dejaba el texto de marca sobre un
  // fondo de la misma familia, ~1.85:1 — ver los tests de hover más abajo),
  // sino un tinte del acento garantizado >= 4.5:1 contra el texto.
  assert.notEqual(resolved.light.buttonPrimary.hoverBg, DEFAULT_BRAND.accentColor);
  assert.notEqual(resolved.light.buttonPrimary.hoverBg, 'transparent');
});

test('resolveTheme: botón principal invertido respeta un texto propio en vez del color de relleno', () => {
  const resolved = resolveTheme(DEFAULT_BRAND, {
    schemaVersion: 1,
    buttonPrimary: { invert: true, text: '#112233' },
  });
  assert.equal(resolved.light.buttonPrimary.text, '#112233');
  assert.equal(resolved.light.buttonPrimary.border, DEFAULT_BRAND.primaryColor);
});

test('resolveTheme: botón principal invertido también se resuelve en modo oscuro (ajusta el color de marca igual que sin invertir)', () => {
  const resolved = resolveTheme(DEFAULT_BRAND, { schemaVersion: 1, buttonPrimary: { bg: '#FDE68A', invert: true } });
  assert.equal(resolved.dark.buttonPrimary.invert, true);
  assert.equal(resolved.dark.buttonPrimary.bg, 'transparent');
  assert.notEqual(resolved.dark.buttonPrimary.border, resolved.light.buttonPrimary.border);
  assert.ok(relativeLuminance(resolved.dark.buttonPrimary.border as string) < relativeLuminance(resolved.light.buttonPrimary.border as string));
});

test('resolveTheme: botón secundario invertido pasa de contorno a relleno con el mismo color', () => {
  const resolved = resolveTheme(DEFAULT_BRAND, { schemaVersion: 1, buttonSecondary: { invert: true } });
  assert.equal(resolved.light.buttonSecondary.invert, true);
  assert.equal(resolved.light.buttonSecondary.bg, DEFAULT_BRAND.secondaryColor);
  assert.equal(resolved.light.buttonSecondary.border, DEFAULT_BRAND.secondaryColor);
  // Sin texto propio, se deriva por contraste contra el nuevo fondo (ya no
  // puede quedar en el mismo tono que el fondo: sería ilegible).
  assert.equal(resolved.light.buttonSecondary.text, readableTextOn(DEFAULT_BRAND.secondaryColor));
});

test('resolveTheme: botón secundario invertido respeta un texto propio', () => {
  const resolved = resolveTheme(DEFAULT_BRAND, {
    schemaVersion: 1,
    buttonSecondary: { invert: true, text: '#FDE68A' },
  });
  assert.equal(resolved.light.buttonSecondary.text, '#FDE68A');
  assert.equal(resolved.light.buttonSecondary.bg, DEFAULT_BRAND.secondaryColor);
});

test('resolveTheme: botón secundario invertido también se resuelve en modo oscuro', () => {
  const resolved = resolveTheme(DEFAULT_BRAND, { schemaVersion: 1, buttonSecondary: { invert: true } });
  assert.equal(resolved.dark.buttonSecondary.invert, true);
  assert.notEqual(resolved.dark.buttonSecondary.bg, resolved.light.buttonSecondary.bg);
  assert.equal(resolved.dark.buttonSecondary.bg, resolved.dark.buttonSecondary.border);
});

// Fixup de la revisión (hallazgo #1, alto): el hover de un botón invertido
// quedaba en ~1.85:1 de contraste (principal) o prácticamente invisible
// (secundario) con los colores por defecto de la app. `hoverBg` ahora se
// resuelve en `resolveTheme` con una garantía matemática de >= 4.5:1 contra
// el texto (ver `hoverBackgroundFor` en resolve.ts) — se verifica acá con
// varios colores de marca, incluidos los extremos (blanco, negro) y el
// default real de la app, en claro y en oscuro, invertido y sin invertir.

const MIN_CONTRAST = 4.5;

const HOVER_TEST_BRANDS: Array<[string, BrandColors]> = [
  ['por defecto de la app', DEFAULT_BRAND],
  ['INACAP (rojo)', { primaryColor: '#D0161B', accentColor: '#9B1016', secondaryColor: '#1F2937' }],
  ['blanco', { primaryColor: '#FFFFFF', accentColor: '#EEEEEE', secondaryColor: '#FFFFFF' }],
  ['negro', { primaryColor: '#000000', accentColor: '#111111', secondaryColor: '#000000' }],
  ['gris medio (peor caso teórico: contraste parejo contra blanco y negro)', { primaryColor: '#777777', accentColor: '#888888', secondaryColor: '#777777' }],
];

for (const [label, brand] of HOVER_TEST_BRANDS) {
  test(`resolveTheme hover: botón principal invertido alcanza >= 4.5:1 en hover, claro y oscuro (marca ${label})`, () => {
    const resolved = resolveTheme(brand, { schemaVersion: 1, buttonPrimary: { invert: true } });
    const lightRatio = contrastRatio(resolved.light.buttonPrimary.text, resolved.light.buttonPrimary.hoverBg);
    const darkRatio = contrastRatio(resolved.dark.buttonPrimary.text, resolved.dark.buttonPrimary.hoverBg);
    assert.ok(lightRatio >= MIN_CONTRAST, `claro: ${lightRatio}:1 (marca ${label})`);
    assert.ok(darkRatio >= MIN_CONTRAST, `oscuro: ${darkRatio}:1 (marca ${label})`);
    // El hover nunca es el literal 'transparent' (ver hallazgo: el bug
    // original era precisamente que el fondo real en hover no era el que
    // CSS asumía).
    assert.notEqual(resolved.light.buttonPrimary.hoverBg, 'transparent');
  });

  test(`resolveTheme hover: botón secundario invertido (relleno) alcanza >= 4.5:1 en hover, claro y oscuro (marca ${label})`, () => {
    const resolved = resolveTheme(brand, { schemaVersion: 1, buttonSecondary: { invert: true } });
    const lightRatio = contrastRatio(resolved.light.buttonSecondary.text, resolved.light.buttonSecondary.hoverBg);
    const darkRatio = contrastRatio(resolved.dark.buttonSecondary.text, resolved.dark.buttonSecondary.hoverBg);
    assert.ok(lightRatio >= MIN_CONTRAST, `claro: ${lightRatio}:1 (marca ${label})`);
    assert.ok(darkRatio >= MIN_CONTRAST, `oscuro: ${darkRatio}:1 (marca ${label})`);
  });

  test(`resolveTheme hover: botón secundario sin invertir (contorno, hoy) también alcanza >= 4.5:1 en hover (marca ${label})`, () => {
    const resolved = resolveTheme(brand, null);
    const lightRatio = contrastRatio(resolved.light.buttonSecondary.text, resolved.light.buttonSecondary.hoverBg);
    const darkRatio = contrastRatio(resolved.dark.buttonSecondary.text, resolved.dark.buttonSecondary.hoverBg);
    assert.ok(lightRatio >= MIN_CONTRAST, `claro: ${lightRatio}:1 (marca ${label})`);
    assert.ok(darkRatio >= MIN_CONTRAST, `oscuro: ${darkRatio}:1 (marca ${label})`);
  });
}

test('resolveTheme hover: botón principal sin invertir no cambia de significado (sigue siendo el acento, igual que antes del fixup)', () => {
  const resolved = resolveTheme(DEFAULT_BRAND, null);
  assert.equal(resolved.light.buttonPrimary.hoverBg, DEFAULT_BRAND.accentColor);
  assert.equal(resolved.dark.buttonPrimary.hoverBg, DEFAULT_BRAND.accentColor);
});

test('resolveTheme hover: el texto propio del botón invertido se sigue respetando y el hover igual garantiza contraste contra ese texto', () => {
  const resolved = resolveTheme(DEFAULT_BRAND, {
    schemaVersion: 1,
    buttonPrimary: { invert: true, text: '#FDE68A' },
    buttonSecondary: { invert: true, text: '#FDE68A' },
  });
  assert.equal(resolved.light.buttonPrimary.text, '#FDE68A');
  assert.ok(contrastRatio('#FDE68A', resolved.light.buttonPrimary.hoverBg) >= MIN_CONTRAST);
  assert.equal(resolved.light.buttonSecondary.text, '#FDE68A');
  assert.ok(contrastRatio('#FDE68A', resolved.light.buttonSecondary.hoverBg) >= MIN_CONTRAST);
});
