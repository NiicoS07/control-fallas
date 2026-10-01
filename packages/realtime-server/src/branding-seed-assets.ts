import { deflateSync, crc32 } from 'zlib';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function chunk(type: string, data: Buffer): Buffer {
  const typeBuffer = Buffer.from(type, 'ascii');
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuffer, data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(crcInput) >>> 0, 0);
  return Buffer.concat([length, typeBuffer, data, crc]);
}

/**
 * Builds a minimal valid 1x1 opaque RGB PNG for a solid color, entirely
 * in-process — seed data for branding logos must come from a controlled
 * bootstrap step, never a runtime filesystem read.
 */
export function solidColorPng1x1(r: number, g: number, b: number): Uint8Array<ArrayBuffer> {
  const ihdrData = Buffer.alloc(13);
  ihdrData.writeUInt32BE(1, 0); // width
  ihdrData.writeUInt32BE(1, 4); // height
  ihdrData[8] = 8; // bit depth
  ihdrData[9] = 2; // color type: truecolor
  ihdrData[10] = 0; // compression
  ihdrData[11] = 0; // filter
  ihdrData[12] = 0; // interlace

  const raw = Buffer.from([0, r, g, b]); // filter byte 0 + one RGB pixel
  const idatData = deflateSync(raw);

  const png = Buffer.concat([
    PNG_SIGNATURE,
    chunk('IHDR', ihdrData),
    chunk('IDAT', idatData),
    chunk('IEND', Buffer.alloc(0)),
  ]);

  // Prisma's `Bytes` fields are typed as Uint8Array<ArrayBuffer>; Buffer's
  // backing ArrayBufferLike (which also covers SharedArrayBuffer) doesn't
  // satisfy that, so copy into a plain Uint8Array with its own ArrayBuffer.
  return new Uint8Array(png);
}
