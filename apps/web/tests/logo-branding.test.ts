import assert from 'node:assert/strict';
import test from 'node:test';

import {
  isValidLogoPadding,
  isValidLogoRadiusPercent,
  isValidLogoSizeDesktop,
  isValidLogoSizeWeb,
  LOGO_PADDING_DEFAULT,
  LOGO_RADIUS_PERCENT_DEFAULT,
  LOGO_SIZE_DESKTOP_DEFAULT,
  LOGO_SIZE_WEB_DEFAULT,
  logoRadiusPx,
} from '@control-fallas/shared';

// Defaults reproducen exactamente el aspecto actual (ticket branding-logo-botones):
// padding 6px (p-1.5), redondeo 30% -> 12px (rounded-xl), alto web 32px (h-8).
test('defaults: reproducen exactamente el aspecto actual en la web', () => {
  assert.equal(LOGO_PADDING_DEFAULT, 6);
  assert.equal(LOGO_RADIUS_PERCENT_DEFAULT, 30);
  assert.equal(logoRadiusPx(LOGO_RADIUS_PERCENT_DEFAULT), 12);
  assert.equal(LOGO_SIZE_WEB_DEFAULT, 32);
});

test('default de escritorio: baja de los 72px fijos de siempre a algo razonable (no 72)', () => {
  assert.notEqual(LOGO_SIZE_DESKTOP_DEFAULT, 72);
  assert.ok(LOGO_SIZE_DESKTOP_DEFAULT > 0 && LOGO_SIZE_DESKTOP_DEFAULT < 72);
});

test('logoRadiusPx: 0% es sin redondeo, 100% es el máximo (totalmente redondeado)', () => {
  assert.equal(logoRadiusPx(0), 0);
  assert.ok(logoRadiusPx(100) > logoRadiusPx(50));
  assert.ok(logoRadiusPx(50) > logoRadiusPx(0));
});

test('isValidLogoPadding: rango 0-32, enteros', () => {
  assert.equal(isValidLogoPadding(0), true);
  assert.equal(isValidLogoPadding(32), true);
  assert.equal(isValidLogoPadding(16), true);
  assert.equal(isValidLogoPadding(-1), false);
  assert.equal(isValidLogoPadding(33), false);
  assert.equal(isValidLogoPadding(1.5), false);
  assert.equal(isValidLogoPadding('6'), false);
  assert.equal(isValidLogoPadding(null), false);
});

test('isValidLogoRadiusPercent: rango 0-100, enteros', () => {
  assert.equal(isValidLogoRadiusPercent(0), true);
  assert.equal(isValidLogoRadiusPercent(100), true);
  assert.equal(isValidLogoRadiusPercent(-1), false);
  assert.equal(isValidLogoRadiusPercent(101), false);
  assert.equal(isValidLogoRadiusPercent(50.5), false);
});

test('isValidLogoSizeWeb: rango 16-96, enteros', () => {
  assert.equal(isValidLogoSizeWeb(16), true);
  assert.equal(isValidLogoSizeWeb(96), true);
  assert.equal(isValidLogoSizeWeb(15), false);
  assert.equal(isValidLogoSizeWeb(97), false);
});

test('isValidLogoSizeDesktop: rango 16-120, enteros (tope mayor que el de la web)', () => {
  assert.equal(isValidLogoSizeDesktop(16), true);
  assert.equal(isValidLogoSizeDesktop(120), true);
  assert.equal(isValidLogoSizeDesktop(121), false);
  assert.equal(isValidLogoSizeDesktop(97), true, 'el tope de escritorio es mayor que el de la web');
});
