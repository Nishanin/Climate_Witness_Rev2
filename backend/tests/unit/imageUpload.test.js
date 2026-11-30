import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

import {
  detectMimeType,
  extractDimensions,
  hasExifMetadata,
  stripExifMetadata,
  sanitizeFilename,
  MAX_FILE_SIZE
} from '../../src/utils/imageInspector.js';

import {
  createValidPngBuffer,
  createValidJpegBuffer,
  createJpegWithExifBuffer,
  createValidWebPBuffer,
  createSvgBuffer,
  createExeBuffer,
  createElfBuffer,
  createCorruptJpegBuffer,
  createOversizedBuffer
} from '../fixtures/imageFixtures.js';

import { imageUploadService, getUploadDirectory } from '../../src/services/imageUploadService.js';
import { observationRepository } from '../../src/repositories/observationRepository.js';
import { imageRepository } from '../../src/repositories/imageRepository.js';
import { storageRepository } from '../../src/repositories/storageRepository.js';
import {
  imageClassificationService,
  normalizeClassificationResult
} from '../../src/services/imageClassificationService.js';
import { deriveReporterRef } from '../../src/services/observationService.js';

describe('Image Upload Pipeline — Unit Tests', () => {

  describe('1. Magic Byte Validation & MIME Detection', () => {
    it('should correctly detect valid JPEG magic bytes', () => {
      const buf = createValidJpegBuffer();
      assert.equal(detectMimeType(buf), 'image/jpeg');
    });

    it('should correctly detect valid PNG magic bytes', () => {
      const buf = createValidPngBuffer();
      assert.equal(detectMimeType(buf), 'image/png');
    });

    it('should correctly detect valid WebP magic bytes', () => {
      const buf = createValidWebPBuffer();
      assert.equal(detectMimeType(buf), 'image/webp');
    });

    it('should reject SVG files with null MIME type', () => {
      const buf = createSvgBuffer();
      assert.equal(detectMimeType(buf), null);
    });

    it('should reject Windows PE executables with null MIME type', () => {
      const buf = createExeBuffer();
      assert.equal(detectMimeType(buf), null);
    });

    it('should reject Linux ELF executables with null MIME type', () => {
      const buf = createElfBuffer();
      assert.equal(detectMimeType(buf), null);
    });

    it('should reject random text or empty buffers', () => {
      assert.equal(detectMimeType(Buffer.from('hello world')), null);
      assert.equal(detectMimeType(Buffer.alloc(0)), null);
      assert.equal(detectMimeType(null), null);
    });
  });

  describe('2. Dimension Extraction & Integrity', () => {
    it('should extract correct dimensions from a PNG buffer', () => {
      const buf = createValidPngBuffer(320, 240);
      const dims = extractDimensions(buf, 'image/png');
      assert.equal(dims.width, 320);
      assert.equal(dims.height, 240);
    });

    it('should extract correct dimensions from a JPEG buffer', () => {
      const buf = createValidJpegBuffer(640, 480);
      const dims = extractDimensions(buf, 'image/jpeg');
      assert.equal(dims.width, 640);
      assert.equal(dims.height, 480);
    });

    it('should extract correct dimensions from a WebP buffer', () => {
      const buf = createValidWebPBuffer(800, 600);
      const dims = extractDimensions(buf, 'image/webp');
      assert.equal(dims.width, 800);
      assert.equal(dims.height, 600);
    });

    it('should throw an error on corrupt or truncated JPEG buffers', () => {
      const buf = createCorruptJpegBuffer();
      assert.throws(
        () => extractDimensions(buf, 'image/jpeg'),
        /No valid Start of Frame|Truncated/
      );
    });

    it('should throw an error on truncated PNG buffers', () => {
      const buf = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      assert.throws(
        () => extractDimensions(buf, 'image/png'),
        /Image buffer is too short|Truncated/
      );
    });
  });

  describe('3. EXIF Metadata Detection & Sanitization', () => {
    it('should detect EXIF metadata in JPEG containing APP1 marker', () => {
      const bufWithExif = createJpegWithExifBuffer(100, 100);
      assert.equal(hasExifMetadata(bufWithExif, 'image/jpeg'), true);

      const bufWithoutExif = createValidJpegBuffer(100, 100);
      assert.equal(hasExifMetadata(bufWithoutExif, 'image/jpeg'), false);
    });

    it('should strip EXIF APP1 metadata from JPEG while preserving image integrity', () => {
      const bufWithExif = createJpegWithExifBuffer(100, 100);
      const stripped = stripExifMetadata(bufWithExif, 'image/jpeg');

      assert.equal(hasExifMetadata(stripped, 'image/jpeg'), false);
      assert.ok(stripped.length < bufWithExif.length, 'Stripped buffer must be smaller');

      // Still decodable and dimensions intact
      const dims = extractDimensions(stripped, 'image/jpeg');
      assert.equal(dims.width, 100);
      assert.equal(dims.height, 100);
    });

    it('should strip eXIf, tEXt, zTXt, and iTXt metadata chunks from PNG while preserving valid PNG structure', () => {
      const basePng = createValidPngBuffer(40, 30);
      const makePngChunk = (type, payload) => {
        const buf = Buffer.alloc(12 + payload.length);
        buf.writeUInt32BE(payload.length, 0);
        buf.write(type, 4, 4, 'ascii');
        payload.copy(buf, 8);
        buf.writeUInt32BE(0x12345678, 8 + payload.length);
        return buf;
      };

      const pngBeforeIend = basePng.subarray(0, basePng.length - 12);
      const iendChunk = basePng.subarray(basePng.length - 12);
      const exifChunk = makePngChunk('eXIf', Buffer.from('II*\0GPS_SECRET'));
      const textChunk = makePngChunk('tEXt', Buffer.from('Author\0SecretReporter'));
      const ztxtChunk = makePngChunk('zTXt', Buffer.from('RawProfile\0\0compressed'));
      const itxtChunk = makePngChunk('iTXt', Buffer.from('XML:com.adobe.xmp\0\0\0\0\0<xmp/>'));

      const pngWithMeta = Buffer.concat([pngBeforeIend, exifChunk, textChunk, ztxtChunk, itxtChunk, iendChunk]);
      assert.equal(hasExifMetadata(pngWithMeta, 'image/png'), true);

      const stripped = stripExifMetadata(pngWithMeta, 'image/png');
      assert.equal(hasExifMetadata(stripped, 'image/png'), false);
      assert.equal(stripped.includes(Buffer.from('GPS_SECRET')), false);
      assert.equal(stripped.includes(Buffer.from('SecretReporter')), false);
      assert.equal(detectMimeType(stripped), 'image/png');
      const dims = extractDimensions(stripped, 'image/png');
      assert.equal(dims.width, 40);
      assert.equal(dims.height, 30);
    });

    it('should reject malformed or truncated PNG chunks during sanitization', () => {
      const basePng = createValidPngBuffer(10, 10);
      const truncated = basePng.subarray(0, basePng.length - 5);
      assert.throws(() => stripExifMetadata(truncated, 'image/png'), /Malformed|Truncated/i);
    });

    it('should reject a PNG ending at a valid chunk boundary when IEND is missing', () => {
      const basePng = createValidPngBuffer(10, 10);
      const withoutIend = basePng.subarray(0, basePng.length - 12);
      assert.throws(() => stripExifMetadata(withoutIend, 'image/png'), /missing IEND/i);
    });

    it('should strip EXIF and XMP chunks from WebP, clear VP8X flags, and preserve valid RIFF structure', () => {
      const makeRiffChunk = (fourCC, payload) => {
        const pad = payload.length & 1;
        const out = Buffer.alloc(8 + payload.length + pad);
        out.write(fourCC, 0, 4, 'ascii');
        out.writeUInt32LE(payload.length, 4);
        payload.copy(out, 8);
        return out;
      };

      const vp8xPayload = Buffer.alloc(10);
      vp8xPayload[0] = 0x08 | 0x04 | 0x01; // EXIF (0x08) + XMP (0x04) + ICCP (0x01)
      vp8xPayload.writeUIntLE(64 - 1, 4, 3);
      vp8xPayload.writeUIntLE(48 - 1, 7, 3);

      const vp8xChunk = makeRiffChunk('VP8X', vp8xPayload);
      const vp8Chunk = makeRiffChunk('VP8 ', Buffer.from([0x30, 0x01, 0x00, 0x9d, 0x01, 0x2a, 0x40, 0x00, 0x30, 0x00]));
      // Odd-length EXIF chunk to exercise RIFF 1-byte padding
      const exifChunk = makeRiffChunk('EXIF', Buffer.from('Exif\0\0SECRET_GPS_COORD'));
      const xmpChunk = makeRiffChunk('XMP ', Buffer.from('<x:xmpmeta>SECRET_XMP</x:xmpmeta>'));

      const body = Buffer.concat([vp8xChunk, vp8Chunk, exifChunk, xmpChunk]);
      const header = Buffer.alloc(12);
      header.write('RIFF', 0, 4, 'ascii');
      header.writeUInt32LE(4 + body.length, 4);
      header.write('WEBP', 8, 4, 'ascii');
      const webpWithMeta = Buffer.concat([header, body]);

      assert.equal(hasExifMetadata(webpWithMeta, 'image/webp'), true);

      const stripped = stripExifMetadata(webpWithMeta, 'image/webp');
      assert.equal(hasExifMetadata(stripped, 'image/webp'), false);
      assert.equal(stripped.includes(Buffer.from('SECRET_GPS_COORD')), false);
      assert.equal(stripped.includes(Buffer.from('SECRET_XMP')), false);
      assert.equal(stripped.readUInt32LE(4), stripped.length - 8);
      // VP8X flags should clear EXIF (0x08) and XMP (0x04) while preserving unrelated bit 0x01
      assert.equal(stripped[20], 0x01);
      assert.equal(detectMimeType(stripped), 'image/webp');
      const dims = extractDimensions(stripped, 'image/webp');
      assert.equal(dims.width, 64);
      assert.equal(dims.height, 48);
    });

    it('should reject malformed or truncated WebP RIFF structures during sanitization', () => {
      const validWebp = createValidWebPBuffer(20, 20);
      const truncated = validWebp.subarray(0, validWebp.length - 4);
      assert.throws(() => stripExifMetadata(truncated, 'image/webp'), /Malformed|Truncated/i);
    });
  });

  describe('4. Filename Sanitization & Path Traversal Prevention', () => {
    it('should sanitize Unix path traversal attempts', () => {
      const sanitized = sanitizeFilename('../../../etc/passwd', 'image/jpeg');
      assert.equal(sanitized, 'passwd.jpg');
      assert.match(sanitized, /^[a-zA-Z0-9_\-\.]{1,128}$/);
    });

    it('should sanitize Windows path traversal and backslashes', () => {
      const sanitized = sanitizeFilename('C:\\Windows\\System32\\cmd.exe.png', 'image/png');
      assert.equal(sanitized, 'cmd.exe.png');
    });

    it('should replace special characters and collapse spaces/underscores', () => {
      const sanitized = sanitizeFilename('my flood report (photo 1)!@#.webp', 'image/webp');
      assert.equal(sanitized, 'my_flood_report_photo_1.webp');
    });

    it('should assign a default safe filename when given an empty or invalid name', () => {
      const sanitized = sanitizeFilename('', 'image/jpeg');
      assert.match(sanitized, /^upload_\d+\.jpg$/);
    });
  });

  describe('5. Upload Service Business Logic & Security Guards', () => {
    const testSessionId = 'a1b2c3d4-e5f6-7890-abcd-ef1234567890';
    const unauthorizedSessionId = '00000000-0000-0000-0000-000000000000';
    const testReporterRef = deriveReporterRef(testSessionId);

    const mockObservation = {
      id: '123',
      reporter_ref: testReporterRef,
      observation_type: 'flood_report',
      study_area_id: '1'
    };

    let originalFindById;
    let originalFindImageBySha256;
    let originalCreateImage;
    let originalCreateClassification;
    let originalCreateReservation;
    let originalPromoteToAvailable;
    let originalUpdateStatusConditional;
    let originalClassifyImage;

    beforeEach(() => {
      originalFindById = observationRepository.findById;
      originalFindImageBySha256 = imageRepository.findImageBySha256;
      originalCreateImage = imageRepository.createImage;
      originalCreateClassification = imageRepository.createClassification;
      originalCreateReservation = storageRepository.createReservation;
      originalPromoteToAvailable = storageRepository.promoteToAvailable;
      storageRepository.createReservation = async (data) => ({ id: '1', ...data, status: 'reserved' });
      originalUpdateStatusConditional = storageRepository.updateStatusConditional;
      storageRepository.updateStatusConditional = async () => ({ rowCount: 1 });
      storageRepository.promoteToAvailable = async ({ storageKey }) => ({ storageKey, status: 'available' });
      originalClassifyImage = imageClassificationService.classifyImage;
      imageClassificationService.classifyImage = async () => ({ status: 'queued', predicted_class: null, decision: null });
    });

    afterEach(() => {
      observationRepository.findById = originalFindById;
      imageRepository.findImageBySha256 = originalFindImageBySha256;
      imageRepository.createImage = originalCreateImage;
      imageRepository.createClassification = originalCreateClassification;
      storageRepository.createReservation = originalCreateReservation;
      storageRepository.promoteToAvailable = originalPromoteToAvailable;
      storageRepository.updateStatusConditional = originalUpdateStatusConditional;
      imageClassificationService.classifyImage = originalClassifyImage;
    });

    it('should reject upload when X-Session-ID header is missing', async () => {
      await assert.rejects(
        () => imageUploadService.uploadObservationImage({
          observationId: '123',
          sessionId: null,
          buffer: createValidPngBuffer(),
          rawFilename: 'test.png'
        }),
        (err) => {
          assert.equal(err.code, 'VALIDATION_ERROR');
          assert.equal(err.statusCode, 400);
          return true;
        }
      );
    });

    it('should return 404 when observation does not exist', async () => {
      observationRepository.findById = async () => null;

      await assert.rejects(
        () => imageUploadService.uploadObservationImage({
          observationId: '999999',
          sessionId: testSessionId,
          buffer: createValidPngBuffer(),
          rawFilename: 'test.png'
        }),
        (err) => {
          assert.equal(err.code, 'NOT_FOUND');
          assert.equal(err.statusCode, 404);
          return true;
        }
      );
    });

    it('should return non-disclosing 404 for redacted observation before storage operations begin', async () => {
      let storageCalled = false;
      observationRepository.findById = async () => ({
        ...mockObservation,
        redactedAt: '2026-11-29T12:00:00.000Z'
      });
      storageRepository.createReservation = async () => {
        storageCalled = true;
        return {};
      };

      await assert.rejects(
        () => imageUploadService.uploadObservationImage({
          observationId: '123',
          sessionId: testSessionId,
          buffer: createValidPngBuffer(),
          rawFilename: 'redacted_test.png'
        }),
        (err) => {
          assert.equal(err.code, 'NOT_FOUND');
          assert.equal(err.statusCode, 404);
          assert.equal(err.message, 'Observation 123 not found');
          return true;
        }
      );
      assert.equal(storageCalled, false, 'Storage reservation must not run for redacted observations');
    });

    it('should return 403 when session ID does not match observation reporter_ref', async () => {
      observationRepository.findById = async () => mockObservation;

      await assert.rejects(
        () => imageUploadService.uploadObservationImage({
          observationId: '123',
          sessionId: unauthorizedSessionId,
          buffer: createValidPngBuffer(),
          rawFilename: 'test.png'
        }),
        (err) => {
          assert.equal(err.code, 'UNAUTHORIZED_OBSERVATION_UPLOAD');
          assert.equal(err.statusCode, 403);
          return true;
        }
      );
    });

    it('should reject empty buffers with 400 EMPTY_FILE', async () => {
      observationRepository.findById = async () => mockObservation;

      await assert.rejects(
        () => imageUploadService.uploadObservationImage({
          observationId: '123',
          sessionId: testSessionId,
          buffer: Buffer.alloc(0),
          rawFilename: 'empty.png'
        }),
        (err) => {
          assert.equal(err.code, 'EMPTY_FILE');
          assert.equal(err.statusCode, 400);
          return true;
        }
      );
    });

    it('should reject oversized buffers with 413 FILE_TOO_LARGE', async () => {
      observationRepository.findById = async () => mockObservation;

      await assert.rejects(
        () => imageUploadService.uploadObservationImage({
          observationId: '123',
          sessionId: testSessionId,
          buffer: createOversizedBuffer(),
          rawFilename: 'oversized.png'
        }),
        (err) => {
          assert.equal(err.code, 'FILE_TOO_LARGE');
          assert.equal(err.statusCode, 413);
          return true;
        }
      );
    });

    it('should reject non-image payloads (e.g. SVG or Executables) with 400 INVALID_IMAGE_TYPE', async () => {
      observationRepository.findById = async () => mockObservation;

      await assert.rejects(
        () => imageUploadService.uploadObservationImage({
          observationId: '123',
          sessionId: testSessionId,
          buffer: createSvgBuffer(),
          rawFilename: 'icon.svg'
        }),
        (err) => {
          assert.equal(err.code, 'INVALID_IMAGE_TYPE');
          assert.equal(err.statusCode, 400);
          return true;
        }
      );

      await assert.rejects(
        () => imageUploadService.uploadObservationImage({
          observationId: '123',
          sessionId: testSessionId,
          buffer: createExeBuffer(),
          rawFilename: 'setup.exe'
        }),
        (err) => {
          assert.equal(err.code, 'INVALID_IMAGE_TYPE');
          assert.equal(err.statusCode, 400);
          return true;
        }
      );
    });

    it('should reject duplicate SHA-256 uploads for the same observation with 409 DUPLICATE_IMAGE', async () => {
      observationRepository.findById = async () => mockObservation;
      imageRepository.findImageBySha256 = async () => ({ id: '10', sha256_hash: 'dummy' });

      await assert.rejects(
        () => imageUploadService.uploadObservationImage({
          observationId: '123',
          sessionId: testSessionId,
          buffer: createValidPngBuffer(),
          rawFilename: 'duplicate.png'
        }),
        (err) => {
          assert.equal(err.code, 'DUPLICATE_IMAGE');
          assert.equal(err.statusCode, 409);
          return true;
        }
      );
    });

    it('should safely clean up orphaned files if database persistence fails', async () => {
      observationRepository.findById = async () => mockObservation;
      imageRepository.findImageBySha256 = async () => null;

      const mockWithTransaction = async (callback) => {
        const mockClient = { query: async () => ({ rows: [] }) };
        return callback(mockClient);
      };

      // Mock database insertion failure
      imageRepository.createImage = async () => {
        throw new Error('Database transaction abort simulated');
      };

      const uploadDir = getUploadDirectory();
      const filesBefore = fs.readdirSync(uploadDir);

      await assert.rejects(
        () => imageUploadService.uploadObservationImage({
          observationId: '123',
          sessionId: testSessionId,
          buffer: createValidPngBuffer(),
          rawFilename: 'test_orphan.png',
          _withTransaction: mockWithTransaction
        }),
        /Database transaction abort simulated/
      );

      const filesAfter = fs.readdirSync(uploadDir);
      assert.deepEqual(filesAfter, filesBefore, 'No orphaned file should remain on disk after DB failure');
    });

    it('should succeed on valid image upload and return sanitized metadata without leaking filesystem paths', async () => {
      observationRepository.findById = async () => mockObservation;
      imageRepository.findImageBySha256 = async () => null;

      const mockWithTransaction = async (callback) => {
        const mockClient = { query: async () => ({ rows: [] }) };
        return callback(mockClient);
      };

      imageRepository.createImage = async (client, data) => ({
        id: 777,
        public_id: data.publicId || '11111111-2222-4333-8444-555555555555',
        observation_id: data.observationId,
        storage_key: data.storageKey,
        sanitized_filename: data.sanitizedFilename,
        mime_type: data.mimeType,
        byte_size: data.byteSize,
        sha256_hash: data.sha256Hash,
        width: data.width,
        height: data.height,
        uploaded_at: '2026-11-03T01:30:00.000Z'
      });

      imageRepository.createClassification = async (client, data) => ({
        id: 888,
        image_id: data.imageId,
        status: data.status,
        predicted_class: data.predictedClass,
        decision: data.decision
      });

      const res = await imageUploadService.uploadObservationImage({
        observationId: '123',
        sessionId: testSessionId,
        buffer: createValidPngBuffer(100, 100),
        rawFilename: 'street_flooding.png',
        _withTransaction: mockWithTransaction
      });

      assert.equal(res.id, '11111111-2222-4333-8444-555555555555');
      assert.equal(res.observationId, '123');
      assert.equal(res.mimeType, 'image/png');
      assert.equal(res.width, 100);
      assert.equal(res.height, 100);
      assert.equal(res.classification.status, 'queued');
      assert.equal(res.classification.predictedClass, null);

      // Verify no storage key or filesystem path is leaked in response
      assert.equal(res.storageKey, undefined);
      assert.equal(res.storage_key, undefined);
      assert.equal(res.filePath, undefined);
      assert.equal(res.targetFilePath, undefined);
    });
  });

  describe('6. Classification Contract Normalization & Constraint Safety', () => {
    const PERMITTED_PREDICTED_CLASSES = new Set(['flood', 'water_accumulation', 'no_flood', 'uncertain']);
    const PERMITTED_DECISIONS = new Set(['accepted', 'needs_review']);
    const PERMITTED_STATUSES = new Set(['queued', 'processing', 'completed', 'needs_review', 'failed', 'cancel_requested']);
    const testSessionId = crypto.randomUUID();
    const mockObservation = {
      id: '123',
      reporterRef: deriveReporterRef(testSessionId),
      redactedAt: null
    };

    let origFindById;
    let origFindSha;
    let origCreateImage;
    let origCreateClass;
    let origCreateRes;
    let origUpdateStatus;
    let origPromote;

    beforeEach(() => {
      origFindById = observationRepository.findById;
      origFindSha = imageRepository.findImageBySha256;
      origCreateImage = imageRepository.createImage;
      origCreateClass = imageRepository.createClassification;
      origCreateRes = storageRepository.createReservation;
      origUpdateStatus = storageRepository.updateStatusConditional;
      origPromote = storageRepository.promoteToAvailable;

      observationRepository.findById = async () => mockObservation;
      imageRepository.findImageBySha256 = async () => null;
      storageRepository.createReservation = async () => ({});
      storageRepository.updateStatusConditional = async () => ({});
      storageRepository.promoteToAvailable = async () => ({});
      imageRepository.createImage = async (_client, data) => ({
        id: 901,
        public_id: data.publicId || '22222222-3333-4444-8555-666666666666',
        observation_id: data.observationId,
        storage_key: data.storageKey,
        sanitized_filename: data.sanitizedFilename,
        mime_type: data.mimeType,
        byte_size: data.byteSize,
        sha256_hash: data.sha256Hash,
        width: data.width,
        height: data.height,
        uploaded_at: '2026-11-29T10:00:00.000Z'
      });
    });

    afterEach(() => {
      observationRepository.findById = origFindById;
      imageRepository.findImageBySha256 = origFindSha;
      imageRepository.createImage = origCreateImage;
      imageRepository.createClassification = origCreateClass;
      storageRepository.createReservation = origCreateRes;
      storageRepository.updateStatusConditional = origUpdateStatus;
      storageRepository.promoteToAvailable = origPromote;
    });

    it('1. maps flood_detected + flooded to accepted + flood', () => {
      const normalized = normalizeClassificationResult({
        status: 'completed',
        predicted_class: 'flooded',
        decision: 'flood_detected',
        confidence: 0.91
      });
      assert.equal(normalized.status, 'completed');
      assert.equal(normalized.predicted_class, 'flood');
      assert.equal(normalized.decision, 'accepted');
    });

    it('2. maps no_flood_detected + non_flooded to accepted + no_flood', () => {
      const normalized = normalizeClassificationResult({
        status: 'completed',
        predicted_class: 'non_flooded',
        decision: 'no_flood_detected',
        confidence: 0.88
      });
      assert.equal(normalized.status, 'completed');
      assert.equal(normalized.predicted_class, 'no_flood');
      assert.equal(normalized.decision, 'accepted');
    });

    it('3. maps uncertain decision to needs_review while normalizing predicted_class', () => {
      const normalized = normalizeClassificationResult({
        status: 'completed',
        predicted_class: 'flooded',
        decision: 'uncertain',
        confidence: 0.55
      });
      assert.equal(normalized.status, 'completed');
      assert.equal(normalized.predicted_class, 'flood');
      assert.equal(normalized.decision, 'needs_review');
    });

    it('4. explicitly rejects unexpected predicted_class rather than misclassifying', () => {
      assert.throws(
        () => normalizeClassificationResult({
          status: 'completed',
          predicted_class: 'landslide',
          decision: 'flood_detected'
        }),
        /Unexpected classification predicted_class: landslide/
      );
    });

    it('5. explicitly rejects unexpected decision rather than misclassifying', () => {
      assert.throws(
        () => normalizeClassificationResult({
          status: 'completed',
          predicted_class: 'flooded',
          decision: 'rejected_by_model'
        }),
        /Unexpected classification decision: rejected_by_model/
      );
    });

    it('6. preserves queued classification when ML is unavailable', () => {
      const normalized = normalizeClassificationResult({
        status: 'queued',
        predicted_class: null,
        decision: null
      });
      assert.equal(normalized.status, 'queued');
      assert.equal(normalized.predicted_class, null);
      assert.equal(normalized.decision, null);
    });

    it('7. uploadObservationImage only passes permitted normalized values to imageRepository.createClassification', async () => {
      const inserted = [];
      imageRepository.createClassification = async (_client, data) => {
        inserted.push(data);
        return {
          id: 902,
          image_id: data.imageId,
          status: data.status,
          predicted_class: data.predictedClass,
          decision: data.decision,
          entropy: data.entropy,
          model_name: data.modelName,
          model_version: data.modelVersion
        };
      };

      const mockWithTransaction = async (cb) => cb({ query: async () => ({ rows: [] }) });

      const cases = [
        { status: 'completed', predicted_class: 'flooded', decision: 'flood_detected', confidence: 0.9 },
        { status: 'completed', predicted_class: 'non_flooded', decision: 'no_flood_detected', confidence: 0.85 },
        { status: 'completed', predicted_class: 'uncertain', decision: 'uncertain', confidence: 0.5 },
        { status: 'completed', predicted_class: 'unknown_class', decision: 'flood_detected' },
        { status: 'queued', predicted_class: null, decision: null }
      ];

      for (const mockOut of cases) {
        await imageUploadService.uploadObservationImage({
          observationId: '123',
          sessionId: testSessionId,
          buffer: createValidPngBuffer(64, 64),
          rawFilename: 'case.png',
          _withTransaction: mockWithTransaction,
          _classificationService: { classifyImage: async () => mockOut }
        });
      }

      assert.equal(inserted.length, cases.length);
      for (const row of inserted) {
        assert.ok(PERMITTED_STATUSES.has(row.status), `Disallowed status: ${row.status}`);
        if (row.predictedClass !== null) {
          assert.ok(PERMITTED_PREDICTED_CLASSES.has(row.predictedClass), `Disallowed predictedClass: ${row.predictedClass}`);
        }
        if (row.decision !== null) {
          assert.ok(PERMITTED_DECISIONS.has(row.decision), `Disallowed decision: ${row.decision}`);
        }
      }
      assert.equal(inserted[0].predictedClass, 'flood');
      assert.equal(inserted[0].decision, 'accepted');
      assert.equal(inserted[1].predictedClass, 'no_flood');
      assert.equal(inserted[1].decision, 'accepted');
      assert.equal(inserted[2].predictedClass, 'uncertain');
      assert.equal(inserted[2].decision, 'needs_review');
      assert.equal(inserted[3].status, 'failed');
      assert.equal(inserted[3].predictedClass, null);
      assert.equal(inserted[3].decision, null);
      assert.match(inserted[3].errorMessage, /Unexpected classification predicted_class/);
      assert.equal(inserted[4].status, 'queued');
    });
  });
});
