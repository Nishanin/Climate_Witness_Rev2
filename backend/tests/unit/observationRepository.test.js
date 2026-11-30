import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ObservationRepository } from '../../src/repositories/observationRepository.js';
import { normalizeCitizenObservation } from '../../src/services/hazard/evidenceNormalizer.js';
import { aggregateEvidenceBySpatialUnit } from '../../src/services/hazard/spatialAggregator.js';

describe('ObservationRepository Historical Image Evidence Retrieval Tests', () => {
  const baseReferenceTime = new Date('2026-11-06T12:00:00.000Z');

  const createMockDbRow = (overrides = {}) => ({
    id: 101,
    source_id: 1,
    study_area_id: 1,
    spatial_unit_id: 'unit-pune-01',
    data_origin: 'live',
    observation_type: 'flood_report',
    description: 'Road submerged under water near Deccan Gymkhana',
    reported_severity: 'high',
    observed_at: new Date('2026-11-06T11:00:00.000Z'),
    received_at: new Date('2026-11-06T11:05:00.000Z'),
    available_at: new Date('2026-11-06T11:05:00.000Z'),
    latitude: '18.52043',
    longitude: '73.85674',
    location_accuracy_m: '10.5',
    location_method: 'gps',
    assessment_status: 'passed_structural_checks',
    assessment_version: '1.0.0',
    assessment_flags: [],
    assessment_reason_codes: ['VALID_PAYLOAD'],
    assessment_quality_score: '1.0',
    assessment_assessed_at: new Date('2026-11-06T11:05:01.000Z'),
    images: [],
    reporter_ref: 'witness-alpha',
    request_hash: 'abc123hash',
    idempotency_key: 'e3b0c442-98fc-1c14-9afb-4c7c59d31051',
    redacted_at: null,
    ...overrides
  });

  // Scenario 1: Observation with no images returns images: []
  it('Scenario 1: Observation with no images returns images: []', async () => {
    let capturedSql = '';
    const mockRepo = new ObservationRepository({
      query: async (sql) => {
        capturedSql = sql;
        if (sql.includes('COUNT(*)')) {
          return { rows: [{ total: '1' }] };
        }
        return { rows: [createMockDbRow({ images: [] })] };
      }
    });

    const result = await mockRepo.findObservations();
    assert.equal(result.items.length, 1);
    const obs = result.items[0];
    assert.ok(Array.isArray(obs.images), 'images must be an array');
    assert.equal(obs.images.length, 0);
    assert.deepEqual(obs.images, []);
  });

  // Scenario 2: Observation with single classified image returns properly structured image and classification
  it('Scenario 2: Observation with single classified image returns properly structured image and classification', async () => {
    const rawImage = {
      id: 501,
      public_id: '50105010-5010-4010-8010-501050105010',
      observation_id: 101,
      storage_key: 'b9a8f7e6-1234-5678-9abc-def012345678.jpg',
      sanitized_filename: 'flood_junction.jpg',
      mime_type: 'image/jpeg',
      byte_size: 204800,
      sha256_hash: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
      width: 1920,
      height: 1080,
      uploaded_at: '2026-11-06T11:06:00.000Z',
      classification_status: 'completed',
      predicted_class: 'flood',
      decision: 'accepted',
      entropy: 0.125,
      model_name: 'mobilenetv3_small_flood',
      model_version: 'v1.0.0'
    };

    const mockRepo = new ObservationRepository({
      query: async (sql) => {
        if (sql.includes('COUNT(*)')) return { rows: [{ total: '1' }] };
        return { rows: [createMockDbRow({ images: [rawImage] })] };
      }
    });

    const result = await mockRepo.findObservations();
    const obs = result.items[0];
    assert.equal(obs.images.length, 1);

    const img = obs.images[0];
    assert.equal(img.id, '50105010-5010-4010-8010-501050105010');
    assert.equal(img.observationId, '101');
    assert.strictEqual(img.storageKey, undefined, 'storageKey must not be exposed in public model');
    assert.strictEqual(img.sanitizedFilename, undefined, 'sanitizedFilename must not be exposed in public model');
    assert.equal(img.mimeType, 'image/jpeg');
    assert.equal(img.byteSize, 204800);
    assert.equal(img.sha256, 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    assert.equal(img.width, 1920);
    assert.equal(img.height, 1080);
    assert.equal(img.uploadedAt, '2026-11-06T11:06:00.000Z');

    assert.deepEqual(img.classification, {
      status: 'completed',
      predictedClass: 'flood',
      decision: 'accepted',
      entropy: 0.125,
      modelName: 'mobilenetv3_small_flood',
      modelVersion: 'v1.0.0'
    });
  });

  // Scenario 3: Observation with multiple images returns all images sorted deterministically without duplicating observation records
  it('Scenario 3: Observation with multiple images returns all images sorted deterministically without duplicating observation records', async () => {
    const imagesData = [
      {
        id: 10,
        public_id: '10101010-1010-4010-8010-101010101010',
        observation_id: 101,
        storage_key: 'img-10.jpg',
        sanitized_filename: 'img10.jpg',
        mime_type: 'image/jpeg',
        byte_size: 150000,
        sha256_hash: '1111111111111111111111111111111111111111111111111111111111111111',
        width: 800,
        height: 600,
        uploaded_at: '2026-11-06T11:06:00.000Z',
        classification_status: 'completed',
        predicted_class: 'flood',
        decision: 'accepted',
        entropy: 0.15,
        model_name: 'mobilenetv3_small_flood',
        model_version: 'v1.0.0'
      },
      {
        id: 20,
        public_id: '20202020-2020-4020-8020-202020202020',
        observation_id: 101,
        storage_key: 'img-20.jpg',
        sanitized_filename: 'img20.jpg',
        mime_type: 'image/jpeg',
        byte_size: 180000,
        sha256_hash: '2222222222222222222222222222222222222222222222222222222222222222',
        width: 1024,
        height: 768,
        uploaded_at: '2026-11-06T11:07:00.000Z',
        classification_status: 'completed',
        predicted_class: 'water_accumulation',
        decision: 'accepted',
        entropy: 0.22,
        model_name: 'mobilenetv3_small_flood',
        model_version: 'v1.0.0'
      }
    ];

    let executedSql = '';
    const mockRepo = new ObservationRepository({
      query: async (sql) => {
        executedSql = sql;
        if (sql.includes('COUNT(*)')) return { rows: [{ total: '1' }] };
        return { rows: [createMockDbRow({ images: imagesData })] };
      }
    });

    const result = await mockRepo.findObservations();
    assert.equal(result.items.length, 1, 'Cardinality must be exactly 1 observation (no row duplication)');
    assert.equal(result.items[0].images.length, 2);
    assert.equal(result.items[0].images[0].id, '10101010-1010-4010-8010-101010101010');
    assert.equal(result.items[0].images[1].id, '20202020-2020-4020-8020-202020202020');

    // Verify SQL subquery contains ORDER BY oi.id ASC
    assert.ok(executedSql.includes('ORDER BY oi.id ASC'), 'Subquery must order images deterministically by oi.id ASC');
  });

  // Scenario 4: Soft-deleted images (deleted_at IS NOT NULL) are omitted
  it('Scenario 4: Soft-deleted images (deleted_at IS NOT NULL) are omitted from SQL subquery', async () => {
    let capturedSql = '';
    const mockRepo = new ObservationRepository({
      query: async (sql) => {
        capturedSql = sql;
        if (sql.includes('COUNT(*)')) return { rows: [{ total: '0' }] };
        return { rows: [] };
      }
    });

    await mockRepo.findObservations();
    assert.ok(
      capturedSql.includes('WHERE oi.observation_id = o.id AND oi.deleted_at IS NULL'),
      'SQL must filter active images with oi.deleted_at IS NULL'
    );
  });

  // Scenario 5: Observation with unclassified image (status: queued) returns classification with null predictedClass
  it('Scenario 5: Observation with unclassified image (status: queued) returns classification with null predictedClass', async () => {
    const unclassifiedImage = {
      id: 601,
      public_id: '60106010-6010-4010-8010-601060106010',
      observation_id: 101,
      storage_key: 'queued-photo.jpg',
      sanitized_filename: 'queued_photo.jpg',
      mime_type: 'image/jpeg',
      byte_size: 120000,
      sha256_hash: '3333333333333333333333333333333333333333333333333333333333333333',
      width: null,
      height: null,
      uploaded_at: '2026-11-06T11:50:00.000Z',
      classification_status: null, // No classification record yet
      predicted_class: null,
      decision: null,
      entropy: null,
      model_name: null,
      model_version: null
    };

    const mockRepo = new ObservationRepository({
      query: async (sql) => {
        if (sql.includes('COUNT(*)')) return { rows: [{ total: '1' }] };
        return { rows: [createMockDbRow({ images: [unclassifiedImage] })] };
      }
    });

    const result = await mockRepo.findObservations();
    const obs = result.items[0];
    assert.equal(obs.images.length, 1);
    assert.equal(obs.images[0].classification.status, 'queued');
    assert.equal(obs.images[0].classification.predictedClass, null);
    assert.equal(obs.images[0].classification.decision, null);
    assert.equal(obs.images[0].classification.entropy, null);
  });

  // Scenario 6: Historical replay (asOf) filter works correctly alongside image aggregation
  it('Scenario 6: Historical replay (asOf) filter works correctly alongside image aggregation', async () => {
    let capturedSql = '';
    let capturedParams = [];
    const asOfTime = '2026-11-06T10:30:00.000Z';

    const mockRepo = new ObservationRepository({
      query: async (sql, params) => {
        capturedSql = sql;
        capturedParams = params;
        if (sql.includes('COUNT(*)')) return { rows: [{ total: '0' }] };
        return { rows: [] };
      }
    });

    await mockRepo.findObservations({ asOf: asOfTime });
    assert.ok(capturedSql.includes('o.available_at <= $1'), 'SQL must enforce asOf replay filter on available_at');
    assert.equal(capturedParams[0], asOfTime);
    assert.ok(capturedSql.includes('json_agg'), 'SQL must retain image aggregation subquery');
    assert.ok(capturedSql.includes('observation_images oi'), 'SQL must reference observation_images table');
  });

  // Scenario 7: Bounding-box and temporal filters work correctly with image aggregation
  it('Scenario 7: Bounding-box and temporal filters work correctly with image aggregation', async () => {
    let capturedSql = '';
    let capturedParams = [];
    const bbox = [73.80, 18.50, 73.90, 18.60];
    const fromTime = '2026-11-06T08:00:00.000Z';
    const toTime = '2026-11-06T12:00:00.000Z';

    const mockRepo = new ObservationRepository({
      query: async (sql, params) => {
        capturedSql = sql;
        capturedParams = params;
        if (sql.includes('COUNT(*)')) return { rows: [{ total: '0' }] };
        return { rows: [] };
      }
    });

    await mockRepo.findObservations({ bbox, from: fromTime, to: toTime });
    assert.ok(capturedSql.includes('o.observed_at >= $1'), 'SQL must include from filter');
    assert.ok(capturedSql.includes('o.observed_at <= $2'), 'SQL must include to filter');
    assert.ok(capturedSql.includes('ST_Intersects'), 'SQL must include bbox ST_Intersects filter');
    assert.deepEqual(capturedParams.slice(0, 2), [fromTime, toTime]);
    assert.deepEqual(capturedParams.slice(2, 6), bbox);
  });

  // Scenario 8: Cursor pagination preserves row counts and nextCursor integrity when observations have multiple images
  it('Scenario 8: Cursor pagination preserves row counts and nextCursor integrity when observations have multiple images', async () => {
    const row1 = createMockDbRow({
      id: 201,
      available_at: new Date('2026-11-06T11:30:00.000Z'),
      images: [
        { id: 1, public_id: '01010101-0101-4010-8010-010101010101', storage_key: 'img1.jpg', classification_status: 'completed', predicted_class: 'flood' },
        { id: 2, public_id: '02020202-0202-4020-8020-020202020202', storage_key: 'img2.jpg', classification_status: 'completed', predicted_class: 'flood' }
      ]
    });
    const row2 = createMockDbRow({
      id: 202,
      available_at: new Date('2026-11-06T11:20:00.000Z'),
      images: [
        { id: 3, public_id: '03030303-0303-4030-8030-030303030303', storage_key: 'img3.jpg', classification_status: 'completed', predicted_class: 'no_flood' }
      ]
    });
    const row3 = createMockDbRow({
      id: 203,
      available_at: new Date('2026-11-06T11:10:00.000Z'),
      images: []
    });

    const mockRepo = new ObservationRepository({
      query: async (sql) => {
        if (sql.includes('COUNT(*)')) return { rows: [{ total: '5' }] };
        // Limit is 2; repository fetches limit + 1 = 3 rows to check hasMore
        return { rows: [row1, row2, row3] };
      }
    });

    const result = await mockRepo.findObservations({ limit: 2 });
    assert.equal(result.items.length, 2, 'Must slice items to requested limit of 2');
    assert.equal(result.hasMore, true);
    assert.ok(result.nextCursor, 'nextCursor must be generated');

    const decoded = mockRepo.decodeCursor(result.nextCursor);
    assert.ok(decoded);
    assert.equal(decoded.id, '202');
    assert.equal(new Date(decoded.availableAt).toISOString(), '2026-11-06T11:20:00.000Z');
  });

  // Scenario 9: Downstream evidenceNormalizer receives obs.images and produces correct imageEvidence
  it('Scenario 9: Downstream evidenceNormalizer receives obs.images and produces correct imageEvidence', async () => {
    const rawImage = {
      id: 701,
      public_id: '70107010-7010-4010-8010-701070107010',
      observation_id: 301,
      storage_key: 'flood-verified.jpg',
      sanitized_filename: 'flood_verified.jpg',
      mime_type: 'image/jpeg',
      byte_size: 300000,
      sha256_hash: '4444444444444444444444444444444444444444444444444444444444444444',
      width: 1280,
      height: 720,
      uploaded_at: '2026-11-06T11:15:00.000Z',
      classification_status: 'completed',
      predicted_class: 'flood',
      decision: 'accepted',
      entropy: 0.18,
      model_name: 'mobilenetv3_small_flood',
      model_version: 'v1.0.0'
    };

    const mockRepo = new ObservationRepository({
      query: async (sql) => {
        if (sql.includes('COUNT(*)')) return { rows: [{ total: '1' }] };
        return { rows: [createMockDbRow({ id: 301, images: [rawImage] })] };
      }
    });

    const { items } = await mockRepo.findObservations();
    const repoObs = items[0];

    const normalized = normalizeCitizenObservation(repoObs, baseReferenceTime);
    assert.ok(normalized.imageEvidence, 'imageEvidence must not be null');
    assert.equal(normalized.imageEvidence.imageId, '70107010-7010-4010-8010-701070107010');
    assert.equal(normalized.imageEvidence.predictedClass, 'flood');
    assert.equal(normalized.imageEvidence.isAmbiguous, false);
    assert.equal(normalized.imageEvidence.status, 'completed');
    assert.equal(normalized.role, 'supporting');
    assert.ok(normalized.contribution > 0.8, 'Visual confirmation should elevate contribution factor');
  });

  // Scenario 10: Hazard assessment pipeline reflects image evidence (floodImageCount, roleFactor, role: contradicting)
  it('Scenario 10: Hazard assessment pipeline reflects image evidence (floodImageCount, roleFactor, contradicting role)', async () => {
    const spatialUnits = [
      { id: 'unit-1', cellKey: 'cell-1', geometry: {} },
      { id: 'unit-2', cellKey: 'cell-2', geometry: {} }
    ];

    // 10A. Positive flood image elevates floodImageCount in spatialAggregator
    const floodImg = {
      id: 801,
      public_id: '80108010-8010-4010-8010-801080108010',
      observation_id: 401,
      storage_key: 'flood.jpg',
      sanitized_filename: 'flood.jpg',
      mime_type: 'image/jpeg',
      byte_size: 250000,
      sha256_hash: '5555555555555555555555555555555555555555555555555555555555555555',
      width: 1000,
      height: 800,
      uploaded_at: '2026-11-06T11:20:00.000Z',
      classification_status: 'completed',
      predicted_class: 'flood',
      decision: 'accepted',
      entropy: 0.10,
      model_name: 'mobilenetv3_small_flood',
      model_version: 'v1.0.0'
    };

    const mockRepoFlood = new ObservationRepository({
      query: async () => ({ rows: [createMockDbRow({ id: 401, spatial_unit_id: 'unit-1', images: [floodImg] })] })
    });
    const { items: floodItems } = await mockRepoFlood.findObservations();
    const normFlood = normalizeCitizenObservation(floodItems[0], baseReferenceTime);

    const aggMapFlood = aggregateEvidenceBySpatialUnit([normFlood], spatialUnits);
    assert.equal(aggMapFlood.get('unit-1').floodImageCount, 1, 'floodImageCount must be incremented for positive flood image');
    assert.equal(aggMapFlood.get('unit-1').hasContradictingImage, false);

    // 10B. Contradicting no_flood image discounts evidence and tags contradicting image
    const dryImg = {
      id: 802,
      public_id: '80208020-8020-4020-8020-802080208020',
      observation_id: 402,
      storage_key: 'dry.jpg',
      sanitized_filename: 'dry.jpg',
      mime_type: 'image/jpeg',
      byte_size: 250000,
      sha256_hash: '6666666666666666666666666666666666666666666666666666666666666666',
      width: 1000,
      height: 800,
      uploaded_at: '2026-11-06T11:25:00.000Z',
      classification_status: 'completed',
      predicted_class: 'no_flood',
      decision: 'accepted',
      entropy: 0.05,
      model_name: 'mobilenetv3_small_flood',
      model_version: 'v1.0.0'
    };

    const mockRepoDry = new ObservationRepository({
      query: async () => ({ rows: [createMockDbRow({ id: 402, spatial_unit_id: 'unit-2', images: [dryImg] })] })
    });
    const { items: dryItems } = await mockRepoDry.findObservations();
    const normDry = normalizeCitizenObservation(dryItems[0], baseReferenceTime);

    assert.equal(normDry.role, 'contradicting', 'Image contradicting flood claim must set role to contradicting');
    assert.equal(normDry.reasonCode, 'IMAGE_CONTRADICTS_FLOOD_REPORT');
    assert.ok(normDry.contribution < 0, 'Contradicting visual evidence must produce negative contribution');

    const aggMapDry = aggregateEvidenceBySpatialUnit([normDry], spatialUnits);
    assert.equal(aggMapDry.get('unit-2').floodImageCount, 0);
    assert.equal(aggMapDry.get('unit-2').hasContradictingImage, true, 'hasContradictingImage must be true');
  });

  // Additional check: findById and findObservationById consistency
  it('findById and findObservationById retrieve observation with image evidence', async () => {
    const rawImage = {
      id: 999,
      public_id: '99909990-9990-4090-8090-999099909990',
      observation_id: 101,
      storage_key: 'single-obs.jpg',
      sanitized_filename: 'single_obs.jpg',
      mime_type: 'image/jpeg',
      byte_size: 150000,
      sha256_hash: '7777777777777777777777777777777777777777777777777777777777777777',
      width: 800,
      height: 600,
      uploaded_at: '2026-11-06T11:00:00.000Z',
      classification_status: 'completed',
      predicted_class: 'flood',
      decision: 'accepted',
      entropy: 0.11,
      model_name: 'mobilenetv3_small_flood',
      model_version: 'v1.0.0'
    };

    const mockRepo = new ObservationRepository({
      query: async () => ({ rows: [createMockDbRow({ id: 101, images: [rawImage] })] })
    });

    const obsA = await mockRepo.findById(101);
    assert.ok(obsA);
    assert.equal(obsA.images.length, 1);
    assert.equal(obsA.images[0].classification.predictedClass, 'flood');

    const obsB = await mockRepo.findObservationById(101);
    assert.ok(obsB);
    assert.equal(obsB.images.length, 1);
    assert.equal(obsB.images[0].classification.predictedClass, 'flood');
  });
  // Scenario 10: Security Audit — Public observation and image models strictly omit internal storage metadata
  it('Scenario 10: Security Audit — Public observation and image models strictly omit internal storage metadata', async () => {
    const rawImage = {
      id: 999,
      public_id: '99909990-9990-4090-8090-999099909990',
      observation_id: 101,
      storage_key: 'confidential_s3_key_abc123.jpg',
      sanitized_filename: 'user_uploaded_image_original.jpg',
      mime_type: 'image/jpeg',
      byte_size: 1048576,
      sha256_hash: 'abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789',
      width: 1920,
      height: 1080,
      uploaded_at: '2026-11-06T12:00:00.000Z',
      classification_status: 'completed',
      predicted_class: 'flooded',
      decision: 'flood_detected',
      entropy: 0.05,
      model_name: 'mobilenet_v3_large_augmented',
      model_version: '2.0.0'
    };

    const mockRepo = new ObservationRepository({
      query: async (sql) => {
        if (sql.includes('COUNT(*)')) return { rows: [{ total: '1' }] };
        return { rows: [createMockDbRow({ id: 101, images: [rawImage] })] };
      }
    });

    // 1. Direct mapImage
    const mapped = mockRepo.mapImage(rawImage, 101);
    assert.strictEqual(mapped.storageKey, undefined, 'mapImage must not expose storageKey');
    assert.strictEqual(mapped.sanitizedFilename, undefined, 'mapImage must not expose sanitizedFilename');
    assert.strictEqual(mapped.storage_key, undefined, 'mapImage must not expose storage_key');
    assert.strictEqual(mapped.sanitized_filename, undefined, 'mapImage must not expose sanitized_filename');
    assert.equal(mapped.id, '99909990-9990-4090-8090-999099909990');
    assert.equal(mapped.mimeType, 'image/jpeg');
    assert.equal(mapped.byteSize, 1048576);
    assert.equal(mapped.sha256, 'abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789');
    assert.equal(mapped.width, 1920);
    assert.equal(mapped.height, 1080);
    assert.equal(mapped.uploadedAt, '2026-11-06T12:00:00.000Z');
    assert.equal(mapped.classification.status, 'completed');
    assert.equal(mapped.classification.predictedClass, 'flooded');

    // 2. findById
    const detail = await mockRepo.findById(101);
    const detailImg = detail.images[0];
    assert.strictEqual(detailImg.storageKey, undefined, 'findById images must not expose storageKey');
    assert.strictEqual(detailImg.sanitizedFilename, undefined, 'findById images must not expose sanitizedFilename');

    // 3. findObservations (list query)
    const list = await mockRepo.findObservations();
    const listImg = list.items[0].images[0];
    assert.strictEqual(listImg.storageKey, undefined, 'list images must not expose storageKey');
    assert.strictEqual(listImg.sanitizedFilename, undefined, 'list images must not expose sanitizedFilename');
  });
});
