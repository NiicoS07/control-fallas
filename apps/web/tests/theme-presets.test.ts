import assert from 'node:assert/strict';
import test from 'node:test';

import {
  contrastRatio,
  generateThemePreset,
  PAGE_BACKGROUND_LIGHT,
  readableTextOn,
  relativeLuminance,
  resolveTheme,
  validateTenantTheme,
  type BrandColors,
} from '@control-fallas/shared';

const INACAP: BrandColors = {
  primaryColor: '#D0161B',
  accentColor: '#9B1016',
  secondaryColor: '#1F2937',
};

const OTRA_INSTITUCION: BrandColors = {
  primaryColor: '#0E7490',
  accentColor: '#155E75',
  secondaryColor: '#334155',
};

for (const preset of ['institucional', 'barra-oscura', 'alto-contraste'] as const) {
  test(`tema listo "${preset}": el resultado es un TenantTheme válido`, () => {
    const theme = generateThemePreset(preset, INACAP);
    const result = validateTenantTheme(theme);
    assert.equal(result.ok, true, result.ok ? undefined : result.error);
  });

  test(`tema listo "${preset}": se genera a partir de los colores de la institución, no es fijo`, () => {
    const a = generateThemePreset(preset, INACAP);
    const b = generateThemePreset(preset, OTRA_INSTITUCION);
    assert.notDeepEqual(a, b);
  });
}

test('tema listo "institucional": reproduce exactamente el comportamiento actual (sin tema)', () => {
  const theme = generateThemePreset('institucional', INACAP);
  const resolved = resolveTheme(INACAP, theme);
  const derivadoSinTema = resolveTheme(INACAP, null);
  assert.deepEqual(resolved.light.navbar, derivadoSinTema.light.navbar);
  assert.deepEqual(resolved.light.buttonPrimary, derivadoSinTema.light.buttonPrimary);
  assert.deepEqual(resolved.light.buttonSecondary, derivadoSinTema.light.buttonSecondary);
});

test('tema listo "barra oscura": navbar y footer quedan oscuros, pero los botones mantienen el color principal vivo', () => {
  const theme = generateThemePreset('barra-oscura', INACAP);
  const resolved = resolveTheme(INACAP, theme).light;
  assert.ok(relativeLuminance(resolved.navbar.bg) < relativeLuminance(INACAP.primaryColor));
  assert.ok(relativeLuminance(resolved.footer.bg) < relativeLuminance(INACAP.primaryColor));
  // El footer queda un poco más oscuro todavía que el navbar, como ya hace
  // hoy el modo oscuro con el footer.
  assert.ok(relativeLuminance(resolved.footer.bg) < relativeLuminance(resolved.navbar.bg));
  assert.equal(resolved.buttonPrimary.bg, INACAP.primaryColor);
});

test('tema listo "alto contraste": navbar, footer y botón principal alcanzan AAA (7:1) contra su propio texto', () => {
  const theme = generateThemePreset('alto-contraste', INACAP);
  const resolved = resolveTheme(INACAP, theme).light;
  assert.ok(contrastRatio(resolved.navbar.bg, resolved.navbar.text) >= 7);
  assert.ok(contrastRatio(resolved.footer.bg, resolved.footer.text) >= 7);
  assert.ok(contrastRatio(resolved.buttonPrimary.bg, resolved.buttonPrimary.text) >= 7);
});

test('tema listo "alto contraste": el botón secundario alcanza AAA (7:1) contra la página real (no contra blanco puro)', () => {
  const theme = generateThemePreset('alto-contraste', INACAP);
  const resolved = resolveTheme(INACAP, theme).light;
  assert.ok(contrastRatio(resolved.buttonSecondary.text, PAGE_BACKGROUND_LIGHT) >= 7);
});

// Hallazgo #1 (medio) de la revisión: medir contra blanco puro dejaba pasar
// colores secundarios claros que no llegaban a 7:1 contra la página real
// (#F8FAFC, levemente más oscura que blanco). Estos casos extremos son los
// que reprodujo la revisión.
for (const secondaryColor of ['#FFFFFF', '#FEFEFE', '#FFF3E0', '#000000']) {
  test(`tema listo "alto contraste": secondaryColor ${secondaryColor} también alcanza 7:1 contra la página real`, () => {
    const brand: BrandColors = { primaryColor: '#D0161B', accentColor: '#9B1016', secondaryColor };
    const theme = generateThemePreset('alto-contraste', brand);
    const resolved = resolveTheme(brand, theme).light;
    assert.ok(
      contrastRatio(resolved.buttonSecondary.text, PAGE_BACKGROUND_LIGHT) >= 7,
      `contraste insuficiente para secondaryColor=${secondaryColor}: ${contrastRatio(resolved.buttonSecondary.text, PAGE_BACKGROUND_LIGHT)}`,
    );
  });
}

test('tema listo "alto contraste": con una institución cuyo color principal ya es casi negro, no distorsiona el matiz (no hace falta oscurecer más)', () => {
  const brand: BrandColors = { primaryColor: '#0A0A0A', accentColor: '#1A1A1A', secondaryColor: '#111111' };
  const theme = generateThemePreset('alto-contraste', brand);
  assert.equal(theme.navbar?.bg, brand.primaryColor);
});

test('temas listos: cada tema sigue permitiendo retocar un campo individual sin perder el resto del grupo', () => {
  const theme = generateThemePreset('barra-oscura', INACAP);
  const retocado = { ...theme, navbar: { ...theme.navbar, active: '#FDE68A' } };
  const result = validateTenantTheme(retocado);
  assert.equal(result.ok, true);
  const resolved = resolveTheme(INACAP, result.ok ? result.value : null).light;
  assert.equal(resolved.navbar.active, '#FDE68A');
  assert.equal(resolved.navbar.bg, theme.navbar?.bg);
});

test('temas listos: el texto derivado siempre es blanco o negro (readableTextOn)', () => {
  for (const preset of ['barra-oscura', 'alto-contraste'] as const) {
    const theme = generateThemePreset(preset, INACAP);
    assert.ok(theme.navbar?.text === '#FFFFFF' || theme.navbar?.text === '#000000');
    assert.equal(theme.navbar?.text, readableTextOn(theme.navbar!.bg!));
  }
});

// Fixup de la revisión de branding-logo-botones: ningún tema listo fija
// `invert` (son sobre todo relleno, el aspecto de hoy). Si el superadmin
// elige un tema listo y DESPUÉS invierte un botón desde el editor, el hover
// sigue garantizado >= 4.5:1 — resolveTheme lo calcula igual sin importar de
// dónde vengan los colores (de un preset o escritos a mano).
for (const preset of ['institucional', 'barra-oscura', 'alto-contraste'] as const) {
  test(`tema listo "${preset}" + botones invertidos después desde el editor: el hover sigue garantizado >= 4.5:1`, () => {
    const base = generateThemePreset(preset, INACAP);
    const invertido = {
      ...base,
      buttonPrimary: { ...base.buttonPrimary, invert: true },
      buttonSecondary: { ...base.buttonSecondary, invert: true },
    };
    const resolved = resolveTheme(INACAP, invertido);
    assert.ok(contrastRatio(resolved.light.buttonPrimary.text, resolved.light.buttonPrimary.hoverBg) >= 4.5);
    assert.ok(contrastRatio(resolved.dark.buttonPrimary.text, resolved.dark.buttonPrimary.hoverBg) >= 4.5);
    assert.ok(contrastRatio(resolved.light.buttonSecondary.text, resolved.light.buttonSecondary.hoverBg) >= 4.5);
    assert.ok(contrastRatio(resolved.dark.buttonSecondary.text, resolved.dark.buttonSecondary.hoverBg) >= 4.5);
  });
}
