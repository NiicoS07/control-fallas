import { crc32 } from 'zlib';

/**
 * Structural PNG validator for the browser-rasterized logo variant
 * (ticket: variante PNG del branding). No image-decoding dependency is added
 * to the server: this walks the chunk structure (signature, IHDR, CRC32 per
 * chunk, IDAT present, IEND terminates the file exactly) the same way
 * `svg-sanitizer.ts` validates SVG structurally instead of rendering it.
 * It is not a full pixel decoder, but it rejects truncated/corrupt/malformed
 * files and anything that isn't actually PNG — enough to safely store and
 * later feed to jsPDF's `addImage` and `<img>` in emails.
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

export function parsePngStructure(bytes: Uint8Array): PngInfo | null {
  // Signature + smallest possible IHDR chunk (8+12+13) + smallest IEND chunk (12).
  if (bytes.length < 8 + 25 + 12) return null;
  for (let i = 0; i < PNG_SIGNATURE.length; i++) {
    if (bytes[i] !== PNG_SIGNATURE[i]) return null;
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 8;
  let info: PngInfo | null = null;
  let sawIdat = false;
  let sawIend = false;
  let isFirstChunk = true;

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
      if (interlaceMethod !== 0 && interlaceMethod !== 1) return null;
      const validDepths = VALID_BIT_DEPTHS_BY_COLOR_TYPE[colorType];
      if (!validDepths || !validDepths.includes(bitDepth)) return null;
      info = { width, height, bitDepth, colorType };
      isFirstChunk = false;
    } else if (type === 'IDAT') {
      sawIdat = true;
    } else if (type === 'IEND') {
      if (length !== 0) return null;
      sawIend = true;
      offset = crcEnd;
      break;
    }

    offset = crcEnd;
  }

  if (!info || !sawIdat || !sawIend) return null;
  if (offset !== bytes.length) return null; // trailing bytes after IEND

  return info;
}
