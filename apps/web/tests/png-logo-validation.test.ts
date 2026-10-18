import assert from 'node:assert/strict';
import { crc32 } from 'node:zlib';
import test from 'node:test';

import { parsePngStructure } from '../src/lib/platform/png-validator';
import { solidColorPng1x1 } from '../../../packages/realtime-server/src/branding-seed-assets';

/** Reescribe el CRC32 del primer chunk (IHDR) tras mutar sus bytes, para aislar la validacion bajo prueba del chequeo de CRC. */
function withFixedIhdrCrc(png: Uint8Array): Uint8Array {
  const fixed = new Uint8Array(png);
  const length = new DataView(fixed.buffer).getUint32(8, false);
  const crcInput = fixed.subarray(8 + 4, 8 + 8 + length); // type (4) + data
  const crc = crc32(crcInput) >>> 0;
  new DataView(fixed.buffer).setUint32(8 + 8 + length, crc, false);
  return fixed;
}

test('parsePngStructure: acepta un PNG real valido y lee IHDR', () => {
  const png = solidColorPng1x1(10, 20, 30);
  const info = parsePngStructure(png);
  assert.ok(info);
  assert.equal(info?.width, 1);
  assert.equal(info?.height, 1);
  assert.equal(info?.colorType, 2); // truecolor
  assert.equal(info?.bitDepth, 8);
});

test('parsePngStructure: rechaza una firma falsa (otro formato o basura)', () => {
  assert.equal(parsePngStructure(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])), null);
  assert.equal(parsePngStructure(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>')), null);
});

test('parsePngStructure: rechaza un chunk truncado', () => {
  const png = solidColorPng1x1(1, 2, 3);
  const truncated = png.slice(0, png.length - 5);
  assert.equal(parsePngStructure(truncated), null);
});

test('parsePngStructure: rechaza un CRC de chunk corrupto', () => {
  const png = solidColorPng1x1(1, 2, 3);
  const corrupted = new Uint8Array(png);
  // Último byte del CRC del IHDR (offset 8 + 8 + 13 + 3) — cambiarlo invalida el CRC sin tocar los datos.
  const crcByteOffset = 8 + 8 + 13 + 3;
  corrupted[crcByteOffset] = corrupted[crcByteOffset] ^ 0xff;
  assert.equal(parsePngStructure(corrupted), null);
});

test('parsePngStructure: rechaza bytes basura con la firma correcta pero sin chunks validos', () => {
  const garbage = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...Array(40).fill(0)]);
  assert.equal(parsePngStructure(garbage), null);
});

test('parsePngStructure: rechaza bytes colgando despues de IEND', () => {
  const png = solidColorPng1x1(1, 2, 3);
  const withTrailingGarbage = new Uint8Array([...png, 0, 0, 0, 0]);
  assert.equal(parsePngStructure(withTrailingGarbage), null);
});

test('parsePngStructure: rechaza un bitDepth invalido para el colorType declarado, aun con CRC correcto', () => {
  const png = solidColorPng1x1(1, 2, 3);
  const mutated = new Uint8Array(png);
  // IHDR.bitDepth es el byte en offset 8 (firma) + 8 (cabecera de chunk) + 8 (width+height).
  mutated[8 + 8 + 8] = 3; // bitDepth=3 no existe para ningun colorType.
  const corrected = withFixedIhdrCrc(mutated);
  assert.equal(parsePngStructure(corrected), null);
});
