import path from 'node:path';

/**
 * Image inspector and metadata sanitizer for Climate Witness.
 * Provides pure-JS magic-byte validation, dimension parsing, and EXIF stripping
 * for JPEG, PNG, and WebP formats.
 */

export const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5 MiB
export const MAX_DIMENSION = 10000; // 10,000 pixels

/**
 * Validates magic bytes from buffer and returns detected MIME type.
 *
 * @param {Buffer} buffer
 * @returns {'image/jpeg' | 'image/png' | 'image/webp' | null}
 */
export function detectMimeType(buffer) {
  if (!buffer || buffer.length < 12) {
    return null;
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png';
  }

  // WebP: RIFF ... WEBP
  if (
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return 'image/webp';
  }

  return null;
}

/**
 * Parses dimensions (width and height) from buffer based on MIME type.
 * Throws an Error if the image format is malformed or truncated.
 *
 * @param {Buffer} buffer
 * @param {'image/jpeg' | 'image/png' | 'image/webp'} mimeType
 * @returns {{ width: number, height: number }}
 */
export function extractDimensions(buffer, mimeType) {
  if (!buffer || buffer.length < 16) {
    throw new Error('Image buffer is too short to parse dimensions');
  }

  if (mimeType === 'image/png') {
    // PNG dimensions are at offset 16-24 (IHDR chunk)
    if (buffer.length < 24) {
      throw new Error('Truncated PNG buffer');
    }
    const width = buffer.readUInt32BE(16);
    const height = buffer.readUInt32BE(20);
    if (width <= 0 || height <= 0 || width > MAX_DIMENSION || height > MAX_DIMENSION) {
      throw new Error(`Invalid PNG dimensions: ${width}x${height}`);
    }
    return { width, height };
  }

  if (mimeType === 'image/jpeg') {
    // Traverse JPEG markers to find SOF0..SOF15 (excluding DHT, JPG, etc.)
    let offset = 2; // skip 0xFF 0xD8
    while (offset < buffer.length - 8) {
      if (buffer[offset] !== 0xff) {
        throw new Error('Malformed JPEG marker stream');
      }
      while (buffer[offset] === 0xff) {
        offset++;
      }
      const marker = buffer[offset];
      offset++;

      // Standalone markers without length: SOI (D8), EOI (D9), TEM (01), RST0-7 (D0-D7)
      if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        continue;
      }

      if (offset + 2 > buffer.length) {
        throw new Error('Truncated JPEG segment length');
      }
      const segmentLength = buffer.readUInt16BE(offset);

      // Start of Frame markers: SOF0 (C0), SOF1 (C1), SOF2 (C2), SOF3 (C3), SOF5-7, SOF9-11, SOF13-15
      const isSof =
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf);

      if (isSof) {
        if (offset + 7 > buffer.length) {
          throw new Error('Truncated JPEG SOF segment');
        }
        // SOF format: length (2), precision (1), height (2), width (2)
        const height = buffer.readUInt16BE(offset + 3);
        const width = buffer.readUInt16BE(offset + 5);
        if (width <= 0 || height <= 0 || width > MAX_DIMENSION || height > MAX_DIMENSION) {
          throw new Error(`Invalid JPEG dimensions: ${width}x${height}`);
        }
        return { width, height };
      }

      offset += segmentLength;
    }
    throw new Error('No valid Start of Frame (SOF) marker found in JPEG');
  }

  if (mimeType === 'image/webp') {
    // Check VP8, VP8L, or VP8X chunk header at offset 12
    if (buffer.length < 30) {
      throw new Error('Truncated WebP header');
    }
    const chunkType = buffer.toString('ascii', 12, 16);

    if (chunkType === 'VP8 ') {
      // Lossy VP8: frame header starts at 23; keyframe code 0x9d 0x01 0x2a at 23..25
      const width = buffer.readUInt16LE(26) & 0x3fff;
      const height = buffer.readUInt16LE(28) & 0x3fff;
      if (width <= 0 || height <= 0 || width > MAX_DIMENSION || height > MAX_DIMENSION) {
        throw new Error(`Invalid WebP VP8 dimensions: ${width}x${height}`);
      }
      return { width, height };
    }

    if (chunkType === 'VP8L') {
      // Lossless VP8L: signature byte 0x2f at offset 20
      if (buffer[20] !== 0x2f) {
        throw new Error('Malformed WebP VP8L signature');
      }
      const b1 = buffer[21];
      const b2 = buffer[22];
      const b3 = buffer[23];
      const b4 = buffer[24];
      const width = 1 + (((b2 & 0x3f) << 8) | b1);
      const height = 1 + (((b4 & 0x0f) << 10) | (b3 << 2) | ((b2 & 0xc0) >> 6));
      return { width, height };
    }

    if (chunkType === 'VP8X') {
      // Extended WebP: 24-bit width - 1 at 24..26, 24-bit height - 1 at 27..29
      const width = 1 + buffer.readUIntLE(24, 3);
      const height = 1 + buffer.readUIntLE(27, 3);
      if (width <= 0 || height <= 0 || width > MAX_DIMENSION || height > MAX_DIMENSION) {
        throw new Error(`Invalid WebP VP8X dimensions: ${width}x${height}`);
      }
      return { width, height };
    }

    throw new Error(`Unsupported WebP chunk type: ${chunkType}`);
  }

  throw new Error(`Unsupported MIME type: ${mimeType}`);
}

/**
 * Detects whether EXIF metadata is present in an image buffer.
 *
 * @param {Buffer} buffer
 * @param {'image/jpeg' | 'image/png' | 'image/webp'} mimeType
 * @returns {boolean}
 */
export function hasExifMetadata(buffer, mimeType) {
  if (!buffer || buffer.length < 16) return false;

  if (mimeType === 'image/jpeg') {
    let offset = 2;
    while (offset < buffer.length - 4) {
      if (buffer[offset] !== 0xff) break;
      while (buffer[offset] === 0xff) offset++;
      const marker = buffer[offset++];
      if (marker === 0xd9 || marker === 0xda) break; // EOI or SOS
      if (offset + 2 > buffer.length) break;
      const len = buffer.readUInt16BE(offset);

      // APP1 marker (0xE1) is typically EXIF
      if (marker === 0xe1) {
        if (offset + 6 <= buffer.length) {
          const header = buffer.toString('ascii', offset + 2, offset + 6);
          if (header === 'Exif') return true;
        }
      }
      offset += len;
    }
    return false;
  }

  if (mimeType === 'image/png') {
    // Check for eXIf, tEXt, zTXt, iTXt chunks
    let offset = 8;
    while (offset < buffer.length - 8) {
      const length = buffer.readUInt32BE(offset);
      const type = buffer.toString('ascii', offset + 4, offset + 8);
      if (type === 'eXIf' || type === 'tEXt' || type === 'zTXt' || type === 'iTXt') {
        return true;
      }
      offset += 8 + length + 4; // length + type + data + crc
    }
    return false;
  }

  if (mimeType === 'image/webp') {
    if (buffer.length < 12 || buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WEBP') {
      return false;
    }
    const riffSize = buffer.readUInt32LE(4);
    const limit = Math.min(buffer.length, 8 + riffSize);
    let offset = 12;
    while (offset + 8 <= limit) {
      const fourCC = buffer.toString('ascii', offset, offset + 4);
      const chunkSize = buffer.readUInt32LE(offset + 4);
      const payloadEnd = offset + 8 + chunkSize;
      if (payloadEnd > limit) break;
      if (fourCC === 'EXIF' || fourCC === 'XMP ') {
        return true;
      }
      if (fourCC === 'VP8X' && chunkSize >= 10) {
        const flags = buffer[offset + 8];
        // Bit 3 (0x08) = EXIF, Bit 2 (0x04) = XMP
        if ((flags & 0x0c) !== 0) return true;
      }
      offset = payloadEnd + (chunkSize & 1);
    }
    return false;
  }

  return false;
}

/**
 * Strips EXIF metadata from JPEG or PNG buffer, producing a sanitized derivative.
 * Returns a new Buffer without sensitive metadata.
 *
 * @param {Buffer} buffer
 * @param {'image/jpeg' | 'image/png' | 'image/webp'} mimeType
 * @returns {Buffer} Sanitized buffer
 */
export function stripExifMetadata(buffer, mimeType) {
  if (!buffer || buffer.length < 16) return buffer;

  if (mimeType === 'image/jpeg') {
    const chunks = [buffer.subarray(0, 2)]; // 0xFF, 0xD8 (SOI)
    let offset = 2;

    while (offset < buffer.length) {
      if (buffer[offset] !== 0xff) {
        // Trailing image data (Entropy-coded scan)
        chunks.push(buffer.subarray(offset));
        break;
      }
      while (buffer[offset] === 0xff && offset < buffer.length) {
        offset++;
      }
      if (offset >= buffer.length) break;

      const marker = buffer[offset++];
      if (marker === 0xd9) {
        // EOI
        chunks.push(Buffer.from([0xff, 0xd9]));
        break;
      }
      if (marker === 0xda) {
        // SOS (Start of Scan): include SOS marker and the rest of the stream
        const markerStart = offset - 2;
        chunks.push(buffer.subarray(markerStart));
        break;
      }

      if (offset + 2 > buffer.length) break;
      const len = buffer.readUInt16BE(offset);
      const segmentEnd = offset + len;

      // APP1 marker (0xE1): EXIF. Omit from sanitized chunks!
      const isExifApp1 = marker === 0xe1 && offset + 6 <= buffer.length &&
        buffer.toString('ascii', offset + 2, offset + 6) === 'Exif';

      if (!isExifApp1) {
        chunks.push(buffer.subarray(offset - 2, segmentEnd));
      }

      offset = segmentEnd;
    }

    return Buffer.concat(chunks);
  }

  if (mimeType === 'image/png') {
    const pngMagic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    if (!buffer.subarray(0, 8).equals(pngMagic)) {
      throw new Error('Malformed PNG header');
    }
    const chunks = [buffer.subarray(0, 8)]; // PNG magic bytes
    let offset = 8;
    let hasIend = false;

    while (offset < buffer.length) {
      if (offset + 8 > buffer.length) {
        throw new Error('Malformed PNG chunk header');
      }
      const length = buffer.readUInt32BE(offset);
      const type = buffer.toString('ascii', offset + 4, offset + 8);
      const totalChunkSize = 8 + length + 4;

      if (length > 0x7fffffff || offset + totalChunkSize > buffer.length) {
        throw new Error(`Malformed or truncated PNG chunk: ${type}`);
      }

      if (type === 'IEND' && length !== 0) {
        throw new Error('Malformed PNG IEND chunk');
      }

      // Filter out metadata chunks
      const isMetadata = type === 'eXIf' || type === 'tEXt' || type === 'zTXt' || type === 'iTXt';
      if (!isMetadata) {
        chunks.push(buffer.subarray(offset, offset + totalChunkSize));
      }

      offset += totalChunkSize;
      if (type === 'IEND') {
        hasIend = true;
        break;
      }
    }

    if (!hasIend) {
      throw new Error('Malformed PNG: missing IEND chunk');
    }

    return Buffer.concat(chunks);
  }

  if (mimeType === 'image/webp') {
    if (buffer.length < 12 || buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WEBP') {
      throw new Error('Malformed WebP RIFF header');
    }
    const declaredRiffSize = buffer.readUInt32LE(4);
    if (declaredRiffSize < 4 || 8 + declaredRiffSize > buffer.length) {
      throw new Error('Malformed WebP RIFF size');
    }

    const riffLimit = 8 + declaredRiffSize;
    const outputChunks = [];
    let offset = 12;

    while (offset < riffLimit) {
      if (offset + 8 > riffLimit) {
        throw new Error('Truncated WebP chunk header');
      }
      const fourCC = buffer.toString('ascii', offset, offset + 4);
      const chunkSize = buffer.readUInt32LE(offset + 4);
      const payloadStart = offset + 8;
      const payloadEnd = payloadStart + chunkSize;

      if (payloadEnd > riffLimit) {
        throw new Error(`Truncated WebP chunk payload: ${fourCC}`);
      }

      const paddedEnd = payloadEnd + (chunkSize & 1);
      if (paddedEnd > buffer.length) {
        throw new Error(`Truncated WebP chunk padding: ${fourCC}`);
      }

      if (fourCC !== 'EXIF' && fourCC !== 'XMP ') {
        const chunkHeader = Buffer.alloc(8);
        chunkHeader.write(fourCC, 0, 4, 'ascii');
        chunkHeader.writeUInt32LE(chunkSize, 4);

        const payload = Buffer.from(buffer.subarray(payloadStart, payloadEnd));
        if (fourCC === 'VP8X') {
          if (payload.length < 10) {
            throw new Error('Malformed WebP VP8X chunk');
          }
          // Clear EXIF (bit 3 = 0x08) and XMP (bit 2 = 0x04) feature flags
          payload[0] &= ~(0x08 | 0x04);
        }

        outputChunks.push(chunkHeader, payload);
        if ((chunkSize & 1) === 1) {
          outputChunks.push(Buffer.from([0x00]));
        }
      }

      offset = paddedEnd;
    }

    if (outputChunks.length === 0) {
      throw new Error('WebP image contains no valid image chunks');
    }

    const body = Buffer.concat(outputChunks);
    const header = Buffer.alloc(12);
    header.write('RIFF', 0, 4, 'ascii');
    header.writeUInt32LE(4 + body.length, 4);
    header.write('WEBP', 8, 4, 'ascii');

    return Buffer.concat([header, body]);
  }

  throw new Error(`Unsupported MIME type for metadata stripping: ${mimeType}`);
}

/**
 * Sanitizes a client-provided filename into a safe, constrained basename.
 * Strips directory components, path traversals, and non-alphanumeric characters.
 *
 * @param {string} rawFilename
 * @param {'image/jpeg' | 'image/png' | 'image/webp'} mimeType
 * @returns {string} Sanitized filename matching ^[a-zA-Z0-9_\-\.]{1,128}$
 */
export function sanitizeFilename(rawFilename, mimeType) {
  const fallbackExt = mimeType === 'image/jpeg' ? 'jpg' : mimeType === 'image/png' ? 'png' : 'webp';

  if (!rawFilename || typeof rawFilename !== 'string') {
    return `upload_${Date.now()}.${fallbackExt}`;
  }

  // Normalize both forward slashes and backslashes to handle any client OS
  const normalized = rawFilename.replace(/\\/g, '/');
  const base = path.posix.basename(normalized).trim();

  // Strip existing extension to sanitize name separately
  const parsed = path.posix.parse(base);
  let nameWithoutExt = parsed.name;

  // Replace any character not in [a-zA-Z0-9._-] with underscore
  let clean = nameWithoutExt.replace(/[^a-zA-Z0-9._-]/g, '_');

  // Collapse consecutive underscores
  clean = clean.replace(/_+/g, '_');

  // Remove leading/trailing dots, dashes and underscores
  clean = clean.replace(/^[_.-]+|[_.-]+$/g, '');

  if (!clean || clean.length === 0) {
    clean = `upload_${Date.now()}`;
  }

  // Truncate to maximum 100 characters before extension
  if (clean.length > 100) {
    clean = clean.substring(0, 100).replace(/^[_.-]+|[_.-]+$/g, '');
  }

  return `${clean}.${fallbackExt}`;
}
