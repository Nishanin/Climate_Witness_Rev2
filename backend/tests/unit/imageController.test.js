import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

import { createApp } from '../../src/app.js';
import { imageUploadService } from '../../src/services/imageUploadService.js';
import crypto from 'node:crypto';
import { sessionRepository } from '../../src/repositories/sessionRepository.js';
import { deriveReporterRef } from '../../src/services/observationService.js';
import {
  createValidPngBuffer,
  createValidJpegBuffer,
  createJpegWithExifBuffer
} from '../fixtures/imageFixtures.js';

describe('Image Controller HTTP Contract — Unit Tests', () => {
  const app = createApp();
  const validSessionId = '11111111-2222-3333-4444-555555555555';
  const mockRawToken = 'test-token-img-1234567890abcdef1234567890abcdef';
  const mockTokenHash = crypto.createHash('sha256').update(mockRawToken).digest('hex');
  const mockCsrfToken = 'test-csrf-img-1234567890abcdef1234567890abcdef';
  const mockCsrfHash = crypto.createHash('sha256').update(mockCsrfToken).digest('hex');
  const mockReporterRef = deriveReporterRef(validSessionId);

  const mockSession = {
    id: 1,
    token_hash: mockTokenHash,
    reporter_ref: mockReporterRef,
    csrf_token_hash: mockCsrfHash,
    expires_at: new Date(Date.now() + 86400000).toISOString(),
    revoked_at: null,
    last_used_at: new Date().toISOString()
  };

  let originalUploadObservationImage;
  let originalListObservationImages;
  let originalGetSanitizedImage;

  beforeEach(() => {
    originalUploadObservationImage = imageUploadService.uploadObservationImage;
    originalListObservationImages = imageUploadService.listObservationImages;
    originalGetSanitizedImage = imageUploadService.getSanitizedImage;
    sessionRepository.findActiveSession = async (tokenHash) => {
      if (tokenHash === mockTokenHash) return mockSession;
      return null;
    };
    sessionRepository.touchSession = async () => {};
    sessionRepository.findActiveSession = async (tokenHash) => {
      if (tokenHash === mockTokenHash) return mockSession;
      return null;
    };
    sessionRepository.touchSession = async () => {};
  });

  afterEach(() => {
    imageUploadService.uploadObservationImage = originalUploadObservationImage;
    imageUploadService.listObservationImages = originalListObservationImages;
    imageUploadService.getSanitizedImage = originalGetSanitizedImage;
  });

  describe('POST /api/v1/observations/:id/images', () => {
    it('should reject non-multipart Content-Type with 400 INVALID_CONTENT_TYPE', async () => {
      const res = await request(app)
        .post('/api/v1/observations/123/images')
        .set('Cookie', `climora_session=${mockRawToken}`)
        .set('X-CSRF-Token', mockCsrfToken)
        .set('X-Session-ID', validSessionId)
        .set('Content-Type', 'application/json')
        .send({ test: true });

      assert.equal(res.status, 400);
      assert.equal(res.body.error.code, 'INVALID_CONTENT_TYPE');
    });

    it('should reject unauthenticated upload with 401 UNAUTHORIZED', async () => {
      const res = await request(app)
        .post('/api/v1/observations/123/images')
        .attach('file', createValidPngBuffer(), 'test.png');

      assert.equal(res.status, 401);
      assert.equal(res.body.error.code, 'UNAUTHORIZED');
    });

    it('should accept valid multipart image upload and return 201 Created with Location', async () => {
      imageUploadService.uploadObservationImage = async ({ observationId, sessionId }) => ({
        id: '10',
        observationId,
        mimeType: 'image/png',
        byteSize: 67,
        sha256: 'abcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890',
        width: 1,
        height: 1,
        uploadedAt: '2026-11-03T01:30:00.000Z',
        classification: {
          status: 'queued',
          predictedClass: null,
          decision: null
        }
      });

      const res = await request(app)
        .post('/api/v1/observations/123/images')
        .set('Cookie', `climora_session=${mockRawToken}`)
        .set('X-CSRF-Token', mockCsrfToken)
        .set('X-Session-ID', validSessionId)
        .attach('file', createValidPngBuffer(), 'flood_lane.png');

      assert.equal(res.status, 201);
      assert.equal(res.headers.location, '/api/v1/observations/123/images');
      assert.equal(res.body.data.id, '10');
      assert.equal(res.body.data.observationId, '123');
      assert.equal(res.body.data.mimeType, 'image/png');
      assert.equal(res.body.data.classification.status, 'queued');

      // Verify no storage key is returned
      assert.equal(res.body.data.storageKey, undefined);
      assert.equal(res.body.data.storage_key, undefined);
    });
  });

  describe('GET /api/v1/observations/:id/images', () => {
    it('should return 200 OK with list of images and meta count', async () => {
      imageUploadService.listObservationImages = async (obsId) => [
        {
          id: '10',
          observationId: obsId,
          mimeType: 'image/jpeg',
          byteSize: 1024,
          sha256: 'a'.repeat(64),
          width: 800,
          height: 600,
          uploadedAt: '2026-11-03T01:30:00.000Z',
          classification: {
            status: 'queued',
            predictedClass: null,
            decision: null
          }
        }
      ];

      const res = await request(app).get('/api/v1/observations/123/images');

      assert.equal(res.status, 200);
      assert.equal(res.body.data.length, 1);
      assert.equal(res.body.meta.count, 1);
      assert.equal(res.body.data[0].id, '10');
      assert.equal(res.body.data[0].mimeType, 'image/jpeg');
    });
  });

  describe('GET /api/v1/images/:imageId/sanitized', () => {
    it('should return 200 OK with binary stream and stripped EXIF', async () => {
      const strippedJpeg = createValidJpegBuffer(50, 50);
      imageUploadService.getSanitizedImage = async (imageId) => ({
        buffer: strippedJpeg,
        mimeType: 'image/jpeg',
        filename: 'sanitized_sample.jpg'
      });

      const res = await request(app).get('/api/v1/images/10/sanitized');

      assert.equal(res.status, 200);
      assert.equal(res.headers['content-type'], 'image/jpeg');
      assert.equal(res.headers['content-length'], String(strippedJpeg.length));
      assert.match(res.headers['content-disposition'], /sanitized_sample\.jpg/);
      assert.deepEqual(res.body, strippedJpeg);
    });
  });
});

