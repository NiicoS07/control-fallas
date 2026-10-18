import { crc32, inflateSync } from 'zlib';

/**
 * Structural PNG validator for the browser-rasterized logo variant
 * (ticket: variante PNG del branding). No image-decoding dependency is added
 * to the server: this walks the chunk structure (signature, IHDR, CRC32 per
 * chunk, IDAT present, IEND terminates the file exactly) the same way
 * `svg-sanitizer.ts` validates SVG structurally instead of rendering it. It
 * is not a full pixel decoder (it never produces pixels), but it does run
 * the IDAT bytes through `zlib.inflateSync` with a bounded `maxOutputLength`
 * derived from IHDR's own width/height/bitDepth/colorType — this is what
 * catches a decompression bomb (a tiny file whose IDAT expands to hundreds
 * of MB once something like jsPDF's PNG decoder inflates it with no cap of
 * its own) and garbage that isn't a valid deflate stream at all, without
 * ever materializing more than the legitimate PNG's own raw size.
 */

export type PngInfo = {
  width: number;
  height: number;
  bitDepth: number;
  colorType: number;
};

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

// PNG spec: valid bit depths per color type (0=grayscale, 2=truecolor, 3=indexed,
// 4=grayscale+alpha, 6=truecolor+alpha; 1 and 5 don't exist).
const VALID_BIT_DEPTHS_BY_COLOR_TYPE: Record<number, number[]> = {
  0: [1, 2, 4, 8, 16],
  2: [8, 16],
  3: [1, 2, 4, 8],
  4: [8, 16],
  6: [8, 16],
};

const CHANNELS_BY_COLOR_TYPE: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

// Chunks de APNG (animación): un logo es una imagen fija, nunca una animación,
// y el canvas del navegador nunca los produce — rechazarlos cierra una
// variante válida-pero-innecesaria en vez de dejarla pasar sin motivo.
const APNG_CHUNK_TYPES = new Set(['acTL', 'fcTL', 'fdAT']);

/** Tamaño exacto (en bytes) de los scanlines sin comprimir que un PNG no entrelazado de estas dimensiones debe decodificar. */
function expectedRawSize(width: number, height: number, bitDepth: number, colorType: number): number {
  const channels = CHANNELS_BY_COLOR_TYPE[colorType];
  const bitsPerPixel = channels * bitDepth;
  const bytesPerScanline = Math.ceil((width * bitsPerPixel) / 8);
  return (1 + bytesPerScanline) * height; // +1: byte de filtro por scanline.
}

export function parsePngStructure(bytes: Uint8Array): PngInfo | null {
  // Signature + smallest possible IHDR chunk (8+12+13) + smallest IEND chunk (12).
  if (bytes.length < 8 + 25 + 12) return null;
  for (let i = 0; i < PNG_SIGNATURE.length; i++) {
    if (bytes[i] !== PNG_SIGNATURE[i]) return null;
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 8;
  let info: PngInfo | null = null;
  let sawIend = false;
  let isFirstChunk = true;
  const idatParts: Uint8Array[] = [];

  while (offset + 8 <= bytes.length) {
    const length = view.getUint32(offset, false);
    const type = String.fromCharCode(bytes[offset + 4], bytes[offset + 5], bytes[offset + 6], bytes[offset + 7]);
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    const crcEnd = dataEnd + 4;
    if (crcEnd > bytes.length) return null; // truncated chunk

    const declaredCrc = view.getUint32(dataEnd, false);
    const actualCrc = crc32(bytes.subarray(offset + 4, dataEnd)) >>> 0;
    if (declaredCrc !== actualCrc) return null;

    if (isFirstChunk) {
      if (type !== 'IHDR' || length !== 13) return null;
      const width = view.getUint32(dataStart, false);
      const height = view.getUint32(dataStart + 4, false);
      const bitDepth = bytes[dataStart + 8];
      const colorType = bytes[dataStart + 9];
      const compressionMethod = bytes[dataStart + 10];
      const filterMethod = bytes[dataStart + 11];
      const interlaceMethod = bytes[dataStart + 12];
      if (width === 0 || height === 0) return null;
      if (compressionMethod !== 0 || filterMethod !== 0) return null;
      // El canvas del navegador nunca produce PNG entrelazado (Adam7); exigir
      // "sin entrelazar" también simplifica expectedRawSize (no tiene que
      // reproducir la subdivisión en 7 pasadas de Adam7).
      if (interlaceMethod !== 0) return null;
      const validDepths = VALID_BIT_DEPTHS_BY_COLOR_TYPE[colorType];
      if (!validDepths || !validDepths.includes(bitDepth)) return null;
      info = { width, height, bitDepth, colorType };
      isFirstChunk = false;
    } else if (APNG_CHUNK_TYPES.has(type)) {
      return null;
    } else if (type === 'IDAT') {
      idatParts.push(bytes.subarray(dataStart, dataEnd));
    } else if (type === 'IEND') {
      if (length !== 0) return null;
      sawIend = true;
      offset = crcEnd;
      break;
    }

    offset = crcEnd;
  }

  if (!info || idatParts.length === 0 || !sawIend) return null;
  if (offset !== bytes.length) return null; // trailing bytes after IEND

  // Bomba de descompresión: un IDAT comprimido pequeño que infla a mucho más
  // de lo que estas dimensiones permiten. `maxOutputLength` acota la memoria
  // que `inflateSync` puede llegar a usar, y el chequeo de igualdad exacta de
  // abajo rechaza tanto basura que no es deflate como un deflate válido que
  // produce menos (o más, dentro del margen) bytes de los que corresponde.
  const expectedSize = expectedRawSize(info.width, info.height, info.bitDepth, info.colorType);
  const margin = Math.max(16, Math.ceil(expectedSize * 0.01));
  let inflated: Buffer;
  try {
    inflated = inflateSync(Buffer.concat(idatParts.map((part) => Buffer.from(part))), { maxOutputLength: expectedSize + margin });
  } catch {
    return null;
  }
  if (inflated.length !== expectedSize) return null;

  return info;
}
