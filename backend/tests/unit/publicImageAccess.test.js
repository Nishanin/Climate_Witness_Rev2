import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import request from 'supertest';

import { createApp } from '../../src/app.js';
import { imageRepository } from '../../src/repositories/imageRepository.js';
import { observationRepository } from '../../src/repositories/observationRepository.js';
import { imageUploadService } from '../../src/services/imageUploadService.js';
import { ObservationService } from '../../src/services/observationService.js';
import { AppError } from '../../src/middleware/errorHandler.js';

const UUID_V4_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

describe('Phase 4D-B — Public Sanitized Image Access & Redaction Security', () => {
  const app = createApp();
  let origFindByPublicId;
  let origFindImagesByObsId;
  let origObsFindById;
  let origGetSanitized;

  beforeEach(() => {
    origFindByPublicId = imageRepository.findImageByPublicId;
    origFindImagesByObsId = imageRepository.findImagesByObservationId;
    origObsFindById = observationRepository.findById;
    origGetSanitized = imageUploadService.getSanitizedImage;
  });

  afterEach(() => {
    imageRepository.findImageByPublicId = origFindByPublicId;
    imageRepository.findImagesByObservationId = origFindImagesByObsId;
    observationRepository.findById = origObsFindById;
    imageUploadService.getSanitizedImage = origGetSanitized;
  });

  it('rejects sequential integer IDs on GET /api/v1/images/:imageId/sanitized with non-disclosing 404', async () => {
    const res = await request(app).get('/api/v1/images/15/sanitized').expect(404);
    assert.equal(res.body.error.code, 'NOT_FOUND');
    assert.equal(res.body.error.message, 'Image not found');
  });

  it('returns consistent non-disclosing 404 for unknown, deleted, and redacted public UUIDs', async () => {
    const unknownUuid = crypto.randomUUID();
    const redactedUuid = crypto.randomUUID();

    imageRepository.findImageByPublicId = async (pubId) => {
      assert.ok(UUID_V4_RE.test(pubId));
      return null; // Simulates SQL WHERE oi.public_id = $1 AND oi.deleted_at IS NULL AND o.redacted_at IS NULL
    };

    const resUnknown = await request(app).get(`/api/v1/images/${unknownUuid}/sanitized`).expect(404);
    const resRedacted = await request(app).get(`/api/v1/images/${redactedUuid}/sanitized`).expect(404);

    assert.equal(resUnknown.body.error.code, 'NOT_FOUND');
    assert.equal(resUnknown.body.error.message, 'Image not found');
    assert.deepEqual(resRedacted.body.error.message, resUnknown.body.error.message);
  });

  it('findImageByPublicId returns null without hitting DB for non-UUID inputs', async () => {
    const res = await imageRepository.findImageByPublicId('123');
    assert.equal(res, null);
  });

  it('listObservationImages returns 404 when parent observation is redacted', async () => {
    observationRepository.findById = async () => ({
      id: '55',
      redactedAt: '2026-11-29T12:00:00.000Z'
    });

    await assert.rejects(
      () => imageUploadService.listObservationImages('55'),
      (err) => err instanceof AppError && err.statusCode === 404 && err.code === 'NOT_FOUND'
    );
  });

  it('listObservationImages exposes opaque public_id and sanitizedUrl without sequential ID or storage_key', async () => {
    const pubId = crypto.randomUUID();
    observationRepository.findById = async () => ({
      id: '55',
      redactedAt: null
    });
    imageRepository.findImagesByObservationId = async () => [
      {
        id: 999,
        public_id: pubId,
        observation_id: 55,
        storage_key: 'internal-secret-key.png',
        mime_type: 'image/png',
        byte_size: 1234,
        sha256_hash: 'a'.repeat(64),
        width: 100,
        height: 100,
        uploaded_at: '2026-11-29T12:00:00.000Z',
        classification_status: 'completed',
        predicted_class: 'flood',
        decision: 'accepted',
        entropy: 0.4,
        model_name: 'mobilenet_v3_large_augmented',
        model_version: '2.0.0'
      }
    ];

    const res = await request(app).get('/api/v1/observations/55/images').expect(200);
    assert.equal(res.body.data.length, 1);
    const img = res.body.data[0];
    assert.equal(img.id, pubId);
    assert.match(img.id, UUID_V4_RE);
    assert.equal(img.sanitizedUrl, `/api/v1/images/${pubId}/sanitized`);
    assert.equal(img.storageKey, undefined);
    assert.equal(img.storage_key, undefined);
    assert.notEqual(img.id, '999');
  });

  it('observationRepository.mapRowToObservation maps embedded images to opaque public_id', () => {
    const pubId = crypto.randomUUID();
    const mapped = observationRepository.mapRowToObservation({
      id: 55,
      source_id: 1,
      study_area_id: 1,
      data_origin: 'live',
      observation_type: 'flood_report',
      reported_severity: 'high',
      observed_at: '2026-11-29T12:00:00.000Z',
      received_at: '2026-11-29T12:00:00.000Z',
      available_at: '2026-11-29T12:00:00.000Z',
      latitude: 18.52,
      longitude: 73.85,
      location_method: 'gps',
      images: [
        {
          id: 999,
          public_id: pubId,
          observation_id: 55,
          mime_type: 'image/png',
          byte_size: 500,
          sha256_hash: 'b'.repeat(64),
          classification_status: 'completed',
          predicted_class: 'flood',
          decision: 'accepted'
        }
      ]
    });

    assert.equal(mapped.images.length, 1);
    assert.equal(mapped.images[0].id, pubId);
    assert.equal(mapped.images[0].sanitizedUrl, `/api/v1/images/${pubId}/sanitized`);
    assert.notEqual(mapped.images[0].id, '999');
  });

  it('does not expose original upload routes publicly', async () => {
    const pubId = crypto.randomUUID();
    const res = await request(app).get(`/api/v1/images/${pubId}/original`).expect(404);
    assert.equal(res.body.error.code, 'NOT_FOUND');
  });

  it('fails closed when embedded image lacks a valid public_id UUID (no integer ID fallback)', () => {
    assert.throws(
      () => observationRepository.mapRowToObservation({
        id: 55,
        source_id: 1,
        study_area_id: 1,
        spatial_unit_id: 1,
        data_origin: 'live',
        observation_type: 'flood_report',
        reported_severity: 'high',
        observed_at: '2026-11-29T12:00:00.000Z',
        received_at: '2026-11-29T12:00:00.000Z',
        available_at: '2026-11-29T12:00:00.000Z',
        latitude: 18.52,
        longitude: 73.85,
        location_method: 'gps',
        images: [
          {
            id: 999,
            observation_id: 55,
            mime_type: 'image/png',
            byte_size: 500,
            sha256_hash: 'b'.repeat(64)
          }
        ]
      }),
      (err) => err instanceof AppError && err.statusCode === 500 && err.code === 'INTERNAL_ERROR' && !err.message.includes('999')
    );
  });

  it('fails closed in listObservationImages when a DB row lacks public_id', async () => {
    observationRepository.findById = async () => ({ id: '55', redactedAt: null });
    imageRepository.findImagesByObservationId = async () => ([
      {
        id: 999,
        observation_id: 55,
        mime_type: 'image/png',
        byte_size: 500,
        sha256_hash: 'b'.repeat(64)
      }
    ]);

    await assert.rejects(
      () => imageUploadService.listObservationImages('55'),
      (err) => err instanceof AppError && err.statusCode === 500 && err.code === 'INTERNAL_ERROR' && !err.message.includes('999')
    );
  });

  it('returns non-disclosing 404 in ObservationService.getObservation for redacted observations', async () => {
    const svc = new ObservationService({
      observationRepository: {
        findById: async () => ({
          id: '55',
          redactedAt: '2026-11-29T12:30:00.000Z',
          images: []
        })
      },
      studyAreaRepository: {}
    });

    await assert.rejects(
      () => svc.getObservation('55'),
      (err) => err instanceof AppError && err.statusCode === 404 && err.code === 'NOT_FOUND'
    );
  });

  it('returns non-disclosing 404 when backing sanitized image file is missing on disk', async () => {
    const pubId = crypto.randomUUID();
    imageRepository.findImageByPublicId = async () => ({
      id: 99,
      public_id: pubId,
      observation_id: 55,
      storage_key: 'nonexistent-missing-file.jpg',
      sanitized_filename: 'missing.jpg',
      mime_type: 'image/jpeg'
    });

    await assert.rejects(
      () => imageUploadService.getSanitizedImage(pubId),
      (err) => err instanceof AppError && err.statusCode === 404 && err.code === 'NOT_FOUND' && err.message === 'Image not found'
    );
  });
});
