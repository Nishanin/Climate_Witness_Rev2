/**
 * Test fixtures generator for image upload tests.
 * Generates synthetic, valid, minimal JPEG, PNG, and WebP buffers,
 * as well as malformed, executable, SVG, and oversized payloads.
 */

// Minimal 1x1 valid PNG (67 bytes)
export function createValidPngBuffer(width = 1, height = 1) {
  const header = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(25);
  ihdr.writeUInt32BE(13, 0); // length
  ihdr.write('IHDR', 4, 4, 'ascii'); // type
  ihdr.writeUInt32BE(width, 8); // width
  ihdr.writeUInt32BE(height, 12); // height
  ihdr.writeUInt8(8, 16); // bit depth
  ihdr.writeUInt8(2, 17); // color type (RGB)
  ihdr.writeUInt8(0, 18); // compression
  ihdr.writeUInt8(0, 19); // filter
  ihdr.writeUInt8(0, 20); // interlace
  ihdr.writeUInt32BE(0x907753de, 21); // dummy CRC

  const idat = Buffer.from([
    0x00, 0x00, 0x00, 0x0a, // length 10
    0x49, 0x44, 0x41, 0x54, // IDAT
    0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00, 0x05, 0x00, 0x01, // zlib
    0x0d, 0x0a, 0x2d, 0xb4  // CRC
  ]);

  const iend = Buffer.from([
    0x00, 0x00, 0x00, 0x00, // length 0
    0x49, 0x45, 0x4e, 0x44, // IEND
    0xae, 0x42, 0x60, 0x82  // CRC
  ]);

  return Buffer.concat([header, ihdr, idat, iend]);
}

// Minimal valid JPEG with configurable width and height
export function createValidJpegBuffer(width = 10, height = 10) {
  const soi = Buffer.from([0xff, 0xd8]);
  // SOF0: length (11), precision (8), height (2 bytes), width (2 bytes), 1 component
  const sof0 = Buffer.alloc(13);
  sof0[0] = 0xff;
  sof0[1] = 0xc0;
  sof0.writeUInt16BE(11, 2); // length
  sof0.writeUInt8(8, 4);     // precision
  sof0.writeUInt16BE(height, 5); // height
  sof0.writeUInt16BE(width, 7);  // width
  sof0.writeUInt8(1, 9);     // components: 1
  sof0.writeUInt8(1, 10);    // comp id
  sof0.writeUInt8(0x11, 11); // sampling factor
  sof0.writeUInt8(0, 12);    // quant table

  const sos = Buffer.from([
    0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00,
    0x7f, // dummy scan data
    0xff, 0xd9 // EOI
  ]);

  return Buffer.concat([soi, sof0, sos]);
}

// JPEG with EXIF APP1 metadata segment
export function createJpegWithExifBuffer(width = 10, height = 10) {
  const soi = Buffer.from([0xff, 0xd8]);

  // APP1 EXIF segment: length (16), 'Exif\0\0' + dummy GPS/camera metadata
  const exifData = Buffer.from('Exif\0\0II*\0\x08\0\0\0GPS_LAT_LON_SECRET');
  const app1 = Buffer.alloc(4 + exifData.length);
  app1[0] = 0xff;
  app1[1] = 0xe1;
  app1.writeUInt16BE(2 + exifData.length, 2);
  exifData.copy(app1, 4);

  const sof0 = Buffer.alloc(13);
  sof0[0] = 0xff;
  sof0[1] = 0xc0;
  sof0.writeUInt16BE(11, 2);
  sof0.writeUInt8(8, 4);
  sof0.writeUInt16BE(height, 5);
  sof0.writeUInt16BE(width, 7);
  sof0.writeUInt8(1, 9);
  sof0.writeUInt8(1, 10);
  sof0.writeUInt8(0x11, 11);
  sof0.writeUInt8(0, 12);

  const sos = Buffer.from([
    0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00,
    0x7f,
    0xff, 0xd9
  ]);

  return Buffer.concat([soi, app1, sof0, sos]);
}

// Minimal valid WebP (VP8X format)
export function createValidWebPBuffer(width = 10, height = 10) {
  const riffHeader = Buffer.alloc(12);
  riffHeader.write('RIFF', 0, 4, 'ascii');
  riffHeader.writeUInt32LE(26, 4); // file size - 8
  riffHeader.write('WEBP', 8, 4, 'ascii');

  const vp8xChunk = Buffer.alloc(18);
  vp8xChunk.write('VP8X', 0, 4, 'ascii');
  vp8xChunk.writeUInt32LE(10, 4); // chunk size
  vp8xChunk.writeUInt8(0, 8);     // flags
  vp8xChunk.writeUInt8(0, 9);
  vp8xChunk.writeUInt8(0, 10);
  vp8xChunk.writeUInt8(0, 11);
  // width - 1 (24-bit)
  vp8xChunk.writeUIntLE(width - 1, 12, 3);
  // height - 1 (24-bit)
  vp8xChunk.writeUIntLE(height - 1, 15, 3);

  return Buffer.concat([riffHeader, vp8xChunk]);
}

// SVG content (must be rejected)
export function createSvgBuffer() {
  return Buffer.from(
    '<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><circle cx="50" cy="50" r="40"/></svg>',
    'utf8'
  );
}

// Windows PE Executable (must be rejected)
export function createExeBuffer() {
  const buf = Buffer.alloc(128);
  buf.write('MZ', 0, 2, 'ascii'); // MZ header
  buf.write('This program cannot be run in DOS mode.', 16, 'ascii');
  return buf;
}

// Linux ELF Executable (must be rejected)
export function createElfBuffer() {
  return Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0x02, 0x01, 0x01, 0x00]);
}

// Truncated / corrupt JPEG (starts with SOI then comments/junk without SOF marker)
export function createCorruptJpegBuffer() {
  const soi = Buffer.from([0xff, 0xd8]);
  // APP0 segment with dummy data
  const app0 = Buffer.from([0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00]);
  // EOI immediately without any SOF
  const eoi = Buffer.from([0xff, 0xd9]);
  return Buffer.concat([soi, app0, eoi]);
}

// Oversized buffer (> 5 MiB)
export function createOversizedBuffer() {
  return Buffer.alloc(5 * 1024 * 1024 + 1024, 0x41);
}
