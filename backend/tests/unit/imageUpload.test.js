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

    beforeEach(() => {
      originalFindById = observationRepository.findById;
      originalFindImageBySha256 = imageRepository.findImageBySha256;
      originalCreateImage = imageRepository.createImage;
      originalCreateClassification = imageRepository.createClassification;
    });

    afterEach(() => {
      observationRepository.findById = originalFindById;
      imageRepository.findImageBySha256 = originalFindImageBySha256;
      imageRepository.createImage = originalCreateImage;
      imageRepository.createClassification = originalCreateClassification;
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
        const mockClient = {};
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
        const mockClient = {};
        return callback(mockClient);
      };

      imageRepository.createImage = async (client, data) => ({
        id: 777,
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

      assert.equal(res.id, '777');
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
});
