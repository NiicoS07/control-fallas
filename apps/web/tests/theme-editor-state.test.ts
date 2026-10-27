import assert from 'node:assert/strict';
import test from 'node:test';

import type { BrandColors, TenantTheme } from '@control-fallas/shared';
import { generateThemePreset, validateTenantTheme } from '@control-fallas/shared';
import {
  applyThemePreset,
  groupContrastWarning,
  isGroupCustomized,
  isGroupInverted,
  matchingPreset,
  normalizeThemeForPublish,
  resetThemeGroup,
  setGroupInvert,
  setThemeField,
} from '../src/app/platform/_lib/theme-editor';

const BRAND: BrandColors = {
  primaryColor: '#1D3A6B',
  accentColor: '#2F5FB8',
  secondaryColor: '#1D3A6B',
};

test('isGroupCustomized: sin tema, todos los grupos están "por defecto"', () => {
  assert.equal(isGroupCustomized(null, 'navbar'), false);
  assert.equal(isGroupCustomized(null, 'footer'), false);
});

test('setThemeField: fija un campo sin tocar los demás campos del mismo grupo', () => {
  const theme = setThemeField(null, 'navbar', 'bg', '#D0161B');
  assert.equal(isGroupCustomized(theme, 'navbar'), true);
  assert.equal(theme.navbar?.bg, '#D0161B');
  assert.equal(theme.navbar?.text, undefined);
  assert.equal(isGroupCustomized(theme, 'footer'), false);
});

test('setThemeField: fijar un segundo campo conserva el primero', () => {
  let theme = setThemeField(null, 'navbar', 'bg', '#D0161B');
  theme = setThemeField(theme, 'navbar', 'active', '#FDE68A');
  assert.equal(theme.navbar?.bg, '#D0161B');
  assert.equal(theme.navbar?.active, '#FDE68A');
});

test('setThemeField: fijar un campo de un grupo no afecta a otro grupo ya personalizado', () => {
  let theme = setThemeField(null, 'navbar', 'bg', '#D0161B');
  theme = setThemeField(theme, 'footer', 'bg', '#111827');
  assert.equal(theme.navbar?.bg, '#D0161B');
  assert.equal(theme.footer?.bg, '#111827');
});

test('resetThemeGroup: borra solo el grupo pedido, el resto queda igual', () => {
  let theme: TenantTheme | null = setThemeField(null, 'navbar', 'bg', '#D0161B');
  theme = setThemeField(theme, 'footer', 'bg', '#111827');
  const reseteado = resetThemeGroup(theme, 'navbar');
  assert.equal(isGroupCustomized(reseteado, 'navbar'), false);
  assert.equal(isGroupCustomized(reseteado, 'footer'), true);
  assert.equal(reseteado?.footer?.bg, '#111827');
});

test('resetThemeGroup sobre un tema null no falla (ya está en default)', () => {
  assert.equal(resetThemeGroup(null, 'navbar'), null);
});

test('normalizeThemeForPublish: un tema sin ningún grupo personalizado se envía como null', () => {
  const theme = resetThemeGroup(setThemeField(null, 'navbar', 'bg', '#D0161B'), 'navbar');
  assert.equal(normalizeThemeForPublish(theme), null);
});

test('normalizeThemeForPublish: con algo personalizado, se envía tal cual', () => {
  const theme = setThemeField(null, 'navbar', 'bg', '#D0161B');
  assert.deepEqual(normalizeThemeForPublish(theme), theme);
});

test('normalizeThemeForPublish: null se mantiene null', () => {
  assert.equal(normalizeThemeForPublish(null), null);
});

test('applyThemePreset: rellena los grupos del tema listo y sigue siendo válido', () => {
  const preset = generateThemePreset('barra-oscura', BRAND);
  const theme = applyThemePreset(null, preset);
  const result = validateTenantTheme(theme);
  assert.equal(result.ok, true);
  assert.equal(isGroupCustomized(theme, 'navbar'), true);
  assert.equal(isGroupCustomized(theme, 'footer'), true);
});

test('applyThemePreset: después se puede retocar un campo individual sin perder el resto del tema listo', () => {
  const preset = generateThemePreset('barra-oscura', BRAND);
  let theme: TenantTheme | null = applyThemePreset(null, preset);
  theme = setThemeField(theme, 'navbar', 'active', '#FDE68A');
  assert.equal(theme.navbar?.active, '#FDE68A');
  // El resto del grupo navbar del preset no se pierde.
  assert.equal(theme.navbar?.bg, preset.navbar?.bg);
  assert.equal(theme.footer?.bg, preset.footer?.bg);
});

test('groupContrastWarning: sin personalizar, los valores por defecto no generan aviso', () => {
  assert.equal(groupContrastWarning(BRAND, null, 'navbar', 'light'), null);
  assert.equal(groupContrastWarning(BRAND, null, 'footer', 'light'), null);
  assert.equal(groupContrastWarning(BRAND, null, 'buttonPrimary', 'dark'), null);
  assert.equal(groupContrastWarning(BRAND, null, 'buttonSecondary', 'light'), null);
});

test('groupContrastWarning: un navbar con texto y fondo casi iguales genera un aviso', () => {
  let theme: TenantTheme | null = setThemeField(null, 'navbar', 'bg', '#D0D0D0');
  theme = setThemeField(theme, 'navbar', 'text', '#CFCFCF');
  const warning = groupContrastWarning(BRAND, theme, 'navbar', 'light');
  assert.ok(warning);
  assert.ok(warning.ratio < warning.min);
});

test('groupContrastWarning: un botón secundario con texto muy claro sobre la página clara genera un aviso', () => {
  let theme: TenantTheme | null = setThemeField(null, 'buttonSecondary', 'text', '#F5F5F5');
  theme = setThemeField(theme, 'buttonSecondary', 'border', '#F5F5F5');
  const warning = groupContrastWarning(BRAND, theme, 'buttonSecondary', 'light');
  assert.ok(warning);
});

test('matchingPreset: sin tema, ningún preset está activo', () => {
  assert.equal(matchingPreset(null, BRAND), null);
});

test('matchingPreset: justo después de elegir un tema listo, ese preset queda activo', () => {
  for (const preset of ['institucional', 'barra-oscura', 'alto-contraste'] as const) {
    const theme = applyThemePreset(null, generateThemePreset(preset, BRAND));
    assert.equal(matchingPreset(theme, BRAND), preset);
  }
});

test('matchingPreset: retocar un campo después de elegir un tema lo deja sin preset activo', () => {
  const theme = setThemeField(applyThemePreset(null, generateThemePreset('barra-oscura', BRAND)), 'navbar', 'active', '#FDE68A');
  assert.equal(matchingPreset(theme, BRAND), null);
});

test('matchingPreset: una personalización en un grupo que el preset no fija también lo deja sin preset activo', () => {
  // "Institucional" no define footer: tener un footer personalizado encima
  // significa que el tema completo ya no es exactamente lo que produciría
  // elegir "Institucional" desde cero.
  const theme = setThemeField(applyThemePreset(null, generateThemePreset('institucional', BRAND)), 'footer', 'bg', '#111827');
  assert.equal(matchingPreset(theme, BRAND), null);
});

test('setGroupInvert: enciende el interruptor sin tocar los colores del grupo', () => {
  let theme: TenantTheme | null = setThemeField(null, 'buttonPrimary', 'bg', '#D0161B');
  theme = setGroupInvert(theme, 'buttonPrimary', true);
  assert.equal(isGroupInverted(theme, 'buttonPrimary'), true);
  assert.equal(theme.buttonPrimary?.bg, '#D0161B');
  assert.equal(isGroupCustomized(theme, 'buttonPrimary'), true);
});

test('setGroupInvert: apagarlo sin ningún color personalizado deja el grupo en "por defecto"', () => {
  let theme: TenantTheme | null = setGroupInvert(null, 'buttonSecondary', true);
  assert.equal(isGroupCustomized(theme, 'buttonSecondary'), true);
  theme = setGroupInvert(theme, 'buttonSecondary', false);
  assert.equal(isGroupInverted(theme, 'buttonSecondary'), false);
  assert.equal(isGroupCustomized(theme, 'buttonSecondary'), false);
  assert.equal(normalizeThemeForPublish(theme), null);
});

test('setGroupInvert: apagarlo con colores ya personalizados los conserva', () => {
  let theme: TenantTheme | null = setThemeField(null, 'buttonSecondary', 'border', '#111827');
  theme = setGroupInvert(theme, 'buttonSecondary', true);
  theme = setGroupInvert(theme, 'buttonSecondary', false);
  assert.equal(isGroupInverted(theme, 'buttonSecondary'), false);
  assert.equal(theme.buttonSecondary?.border, '#111827');
  assert.equal(isGroupCustomized(theme, 'buttonSecondary'), true);
});

test('groupContrastWarning: botón principal invertido se mide contra la página real, no contra el fondo (ya es transparente)', () => {
  let theme: TenantTheme | null = setThemeField(null, 'buttonPrimary', 'bg', '#F5F5F5');
  theme = setGroupInvert(theme, 'buttonPrimary', true);
  // Texto claro (igual al "fondo" invertido) sobre la página clara: avisa.
  const warning = groupContrastWarning(BRAND, theme, 'buttonPrimary', 'light');
  assert.ok(warning);
});

test('matchingPreset: invertir un botón deja de coincidir con el preset aunque los colores sean iguales', () => {
  const theme = setGroupInvert(applyThemePreset(null, generateThemePreset('institucional', BRAND)), 'buttonPrimary', true);
  assert.equal(matchingPreset(theme, BRAND), null);
});

test('matchingPreset: no depende del orden de las claves', () => {
  const preset = generateThemePreset('barra-oscura', BRAND);
  // Mismos valores, claves en otro orden (footer antes que navbar).
  const reordenado: TenantTheme = {
    schemaVersion: 1,
    footer: preset.footer,
    buttonSecondary: preset.buttonSecondary,
    navbar: preset.navbar,
    buttonPrimary: preset.buttonPrimary,
  };
  assert.equal(matchingPreset(reordenado, BRAND), 'barra-oscura');
});
