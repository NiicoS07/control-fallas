import assert from 'node:assert/strict';
import test from 'node:test';

import { estimateLowContrastRatio, hasLowContrast, hexToRgb } from '../src/app/platform/_lib/logo-contrast';

function rgbaBuffer(pixels: Array<[number, number, number, number]>): Uint8ClampedArray {
  const buffer = new Uint8ClampedArray(pixels.length * 4);
  pixels.forEach(([r, g, b, a], i) => {
    buffer[i * 4] = r;
    buffer[i * 4 + 1] = g;
    buffer[i * 4 + 2] = b;
    buffer[i * 4 + 3] = a;
  });
  return buffer;
}

test('hexToRgb parsea el hex a componentes RGB', () => {
  assert.deepEqual(hexToRgb('#DC2626'), { r: 0xdc, g: 0x26, b: 0x26 });
  assert.deepEqual(hexToRgb('#ffffff'), { r: 255, g: 255, b: 255 });
});

test('a favor: logo del mismo color que el principal (INACAP: cuadrado rojo sobre navbar rojo)', () => {
  const pixels = rgbaBuffer([
    [220, 38, 38, 255],
    [220, 38, 38, 255],
    [220, 38, 38, 255],
    [220, 38, 38, 255],
  ]);
  const ratio = estimateLowContrastRatio(pixels, '#DC2626');
  assert.equal(ratio, 1);
  assert.equal(hasLowContrast(ratio), true);
});

test('en contra: logo blanco sobre un principal oscuro tiene alto contraste', () => {
  const pixels = rgbaBuffer([
    [255, 255, 255, 255],
    [255, 255, 255, 255],
    [255, 255, 255, 255],
    [255, 255, 255, 255],
  ]);
  const ratio = estimateLowContrastRatio(pixels, '#0f172a');
  assert.equal(ratio, 0);
  assert.equal(hasLowContrast(ratio), false);
});

test('los píxeles transparentes no cuentan para la proporción', () => {
  const pixels = rgbaBuffer([
    [220, 38, 38, 0], // transparente: no cuenta
    [220, 38, 38, 0],
    [255, 255, 255, 255], // único píxel opaco, lejos del principal
  ]);
  const ratio = estimateLowContrastRatio(pixels, '#DC2626');
  assert.equal(ratio, 0);
});

test('logo totalmente transparente devuelve 0 (sin aviso)', () => {
  const pixels = rgbaBuffer([
    [220, 38, 38, 0],
    [220, 38, 38, 0],
  ]);
  assert.equal(estimateLowContrastRatio(pixels, '#DC2626'), 0);
});

test('buffer vacío devuelve 0', () => {
  assert.equal(estimateLowContrastRatio(new Uint8ClampedArray(0), '#DC2626'), 0);
});

test('mezcla de píxeles cercanos y lejanos: la proporción refleja solo los opacos', () => {
  const pixels = rgbaBuffer([
    [220, 38, 38, 255], // cercano al principal
    [230, 40, 40, 255], // cercano al principal
    [10, 200, 10, 255], // lejos del principal
    [220, 38, 38, 0], // transparente, no cuenta
  ]);
  // 2 de 3 píxeles opacos están cerca del principal.
  const ratio = estimateLowContrastRatio(pixels, '#DC2626');
  assert.ok(Math.abs(ratio - 2 / 3) < 1e-9);
  assert.equal(hasLowContrast(ratio), true);
});
