import assert from 'node:assert/strict';
import { crc32, deflateSync } from 'node:zlib';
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

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const typeBytes = new TextEncoder().encode(type);
  const length = new Uint8Array(4);
  new DataView(length.buffer).setUint32(0, data.length, false);
  const crcInput = new Uint8Array([...typeBytes, ...data]);
  const crc = new Uint8Array(4);
  new DataView(crc.buffer).setUint32(0, crc32(crcInput) >>> 0, false);
  return new Uint8Array([...length, ...typeBytes, ...data, ...crc]);
}

/** Construye un PNG a medida: IHDR con las dimensiones/colorType/interlace que se pidan, mas chunks arbitrarios antes de IEND — para probar casos que un PNG real (encodeado normal) nunca produciria. */
function buildPng(opts: {
  width: number; height: number; bitDepth?: number; colorType?: number; interlace?: number;
  extraChunks?: Array<{ type: string; data: Uint8Array }>;
  idat?: Uint8Array;
}): Uint8Array {
  const ihdr = new Uint8Array(13);
  const ihdrView = new DataView(ihdr.buffer);
  ihdrView.setUint32(0, opts.width, false);
  ihdrView.setUint32(4, opts.height, false);
  ihdr[8] = opts.bitDepth ?? 8;
  ihdr[9] = opts.colorType ?? 2;
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = opts.interlace ?? 0;

  const chunks: Uint8Array[] = [pngChunk('IHDR', ihdr)];
  for (const extra of opts.extraChunks ?? []) chunks.push(pngChunk(extra.type, extra.data));
  chunks.push(pngChunk('IDAT', opts.idat ?? new Uint8Array()));
  chunks.push(pngChunk('IEND', new Uint8Array()));
  return new Uint8Array(Buffer.concat([Buffer.from(PNG_SIGNATURE), ...chunks.map((c) => Buffer.from(c))]));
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

// --- Hallazgos de la revision fria ---

test('parsePngStructure: rechaza una bomba de descompresion — IDAT chico que infla a mucho mas de lo que IHDR permite', () => {
  // IHDR declara 4x4 truecolor (deberia inflar a exactamente (1+4*3)*4 = 52 bytes),
  // pero el IDAT real comprime 5.000.000 de bytes — cabe comodo bajo MAX_LOGO_BYTES (512KB)
  // en disco, y jsPDF/fast-png inflarian esos 5MB enteros sin limite propio.
  const bigRaw = Buffer.alloc(5_000_000, 0);
  const bombIdat = new Uint8Array(deflateSync(bigRaw, { level: 9 }));
  const bomb = buildPng({ width: 4, height: 4, idat: bombIdat });
  assert.ok(bomb.length < 512 * 1024, 'la bomba debe caber bajo el limite de bytes del archivo');
  assert.equal(parsePngStructure(bomb), null);
});

test('parsePngStructure: rechaza un IDAT que no es un stream deflate valido, aunque su CRC32 sea correcto', () => {
  // El CRC32 solo protege contra corrupcion en transito: se calcula sobre los
  // bytes que sean, sin saber si forman un deflate valido. pngChunk() siempre
  // calcula el CRC real sobre la basura, asi que esto nunca se rechaza por CRC.
  const garbageIdat = new TextEncoder().encode('esto no es un stream deflate, son puros bytes de texto');
  const garbage = buildPng({ width: 1, height: 1, idat: garbageIdat });
  assert.equal(parsePngStructure(garbage), null);
});

test('parsePngStructure: rechaza PNG entrelazado (Adam7) — el canvas del navegador nunca produce uno', () => {
  const raw = Buffer.from([0, 9, 9, 9]); // 1x1 truecolor valido, sin entrelazar
  const idat = new Uint8Array(deflateSync(raw));
  const interlaced = buildPng({ width: 1, height: 1, interlace: 1, idat });
  assert.equal(parsePngStructure(interlaced), null);
});

test('parsePngStructure: rechaza un valor de interlaceMethod invalido (ni 0 ni 1)', () => {
  const raw = Buffer.from([0, 9, 9, 9]);
  const idat = new Uint8Array(deflateSync(raw));
  const bogusInterlace = buildPng({ width: 1, height: 1, interlace: 7, idat });
  assert.equal(parsePngStructure(bogusInterlace), null);
});

test('parsePngStructure: rechaza chunks de APNG (acTL/fcTL/fdAT) — un logo es una imagen fija', () => {
  const raw = Buffer.from([0, 1, 2, 3]);
  const idat = new Uint8Array(deflateSync(raw));
  for (const apngType of ['acTL', 'fcTL', 'fdAT']) {
    const withApngChunk = buildPng({ width: 1, height: 1, idat, extraChunks: [{ type: apngType, data: new Uint8Array(8) }] });
    assert.equal(parsePngStructure(withApngChunk), null, `debe rechazar el chunk ${apngType}`);
  }
});

test('parsePngStructure: acepta un PNG real valido construido a mano con buildPng (control positivo)', () => {
  const raw = Buffer.from([0, 9, 9, 9]); // filtro none + un pixel RGB
  const idat = new Uint8Array(deflateSync(raw));
  const png = buildPng({ width: 1, height: 1, idat });
  const info = parsePngStructure(png);
  assert.ok(info);
  assert.equal(info?.width, 1);
  assert.equal(info?.height, 1);
});
