import { BaseRepository } from './baseRepository.js';
import { AppError } from '../middleware/errorHandler.js';
import { env } from '../config/env.js';

const IMAGE_UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function buildImagesSelectSql(oacStorageEnabled) {
  if (!oacStorageEnabled) {
    return `'[]'::json AS images`;
  }
  return `(
          SELECT COALESCE(
            json_agg(
              json_build_object(
                'id', oi.public_id,
                'public_id', oi.public_id,
                'observation_id', oi.observation_id,
                'mime_type', oi.mime_type,
                'byte_size', oi.byte_size,
                'sha256_hash', oi.sha256_hash,
                'width', oi.width,
                'height', oi.height,
                'uploaded_at', oi.uploaded_at,
                'classification_status', c.status,
                'predicted_class', c.predicted_class,
                'decision', c.decision,
                'entropy', c.entropy,
                'model_name', c.model_name,
                'model_version', c.model_version
              ) ORDER BY oi.id ASC
            ),
            '[]'::json
          )
          FROM observation_images oi
          LEFT JOIN image_latest_classification c ON c.image_id = oi.id
          WHERE oi.observation_id = o.id AND oi.deleted_at IS NULL AND o.redacted_at IS NULL
        ) AS images`;
}

/**
 * Authoritative Canonical Citizen Data Source Descriptor.
 * Matches database schema in database/001_core_revised.sql.
 */
export const CANONICAL_CITIZEN_SOURCE = {
  name: 'Citizen_Witness_Web',
  sourceType: 'citizen',
  dataOrigin: 'live',
  provider: 'CLIMORA Web Reporter',
  license: 'CC-BY-4.0 / Public Citizen Evidence',
  attribution: 'CLIMORA Citizen Witness Reporting System',
  termsUrl: 'https://climora.org/terms',
  expectedInterval: null,
  staleAfter: '01:00:00',
  nominalLatency: '00:00:00',
  metadata: {
    description: 'Authenticated web form citizen ground flood observations',
    intake_protocol: 'HTTP REST /api/v1/observations',
    evidence_tier: 'unverified_citizen_ground_evidence',
    ground_truth_claim: false
  }
};

/**
 * ObservationRepository manages persistence and queries for citizen ground observations
 * and their associated evidence assessments under least-privilege cw_app role.
 */
export class ObservationRepository extends BaseRepository {
  constructor(deps = {}) {
    super(deps);
    this._oacStorageEnabled = deps.oacStorageEnabled ?? env.IMAGE_UPLOADS_ENABLED;
    /** @type {((sql: string, params?: any[]) => Promise<any>) | null} */
    this._customQuery = deps.query || (deps.db && typeof deps.db.query === 'function' ? deps.db.query.bind(deps.db) : null);
    this._customTransaction = deps.withTransaction || deps.transaction || (deps.db && typeof deps.db.transaction === 'function' ? deps.db.transaction.bind(deps.db) : null);
    /** @type {string | null} */
    this._cachedCitizenSourceId = null;
    /** @type {Promise<string> | null} */
    this._citizenSourceResolutionPromise = null;

    this.mapRowToObservation = this.mapRowToObservation.bind(this);
    this.mapImage = this.mapImage.bind(this);
  }

  /**
   * Override base query to allow dependency injection for unit testing.
   *
   * @param {string} sql
   * @param {any[]} [params]
   * @returns {Promise<import('pg').QueryResult>}
   */
  async query(sql, params = []) {
    if (this._customQuery) {
      return this._customQuery(sql, params);
    }
    return super.query(sql, params);
  }

  /**
   * Executes a callback within a managed transaction (custom executor or pool).
   *
   * @template T
   * @param {(client: import('pg').PoolClient) => Promise<T>} callback
   * @returns {Promise<T>}
   */
  async _withTransaction(callback) {
    if (this._customTransaction) {
      return this._customTransaction(callback);
    }
    if (this._customQuery) {
      return callback({ query: this._customQuery });
    }
    return this.transaction(callback);
  }

  /**
   * Resets the memoized citizen source cache (used for testing and cache isolation).
   */
  resetCitizenSourceCache() {
    this._cachedCitizenSourceId = null;
    this._citizenSourceResolutionPromise = null;
  }
  /**
   * Encodes composite pagination cursor (available_at, id) into base64.
   *
   * @param {Date | string} availableAt
   * @param {string | number} id
   * @returns {string}
   */
  encodeCursor(availableAt, id) {
    const isoString = availableAt instanceof Date ? availableAt.toISOString() : new Date(availableAt).toISOString();
    return Buffer.from(`${isoString}|${id}`, 'utf8').toString('base64');
  }

  /**
   * Decodes composite pagination cursor into { availableAt, id }.
   *
   * @param {string} cursor
   * @returns {{ availableAt: string; id: string } | null}
   */
  decodeCursor(cursor) {
    if (!cursor || typeof cursor !== 'string') return null;
    try {
      const decoded = Buffer.from(cursor, 'base64').toString('utf8');
      const delimiterIndex = decoded.indexOf('|');
      if (delimiterIndex === -1) return null;
      const availableAt = decoded.slice(0, delimiterIndex);
      const id = decoded.slice(delimiterIndex + 1);
      if (!availableAt || !id || isNaN(new Date(availableAt).getTime())) return null;
      return { availableAt, id };
    } catch {
      return null;
    }
  }

  /**
   * Ensures the canonical citizen data source is registered in data_sources.
   * Repeatable and strictly idempotent (does not overwrite unrelated metadata).
   * In-process memoization caches the resolved ID to eliminate repeated DB queries on hot path.
   * Concurrency-safe: in-flight resolution deduplicates simultaneous initial requests.
   * Failure-safe: errors are not cached.
   *
   * @param {import('pg').PoolClient | import('pg').Pool} [executor]
   * @returns {Promise<string>} sourceId
   */
  async getOrCreateCitizenSource(executor = null) {
    // 1. Check in-process cache (explicit check ensures valid falsy IDs like '0' or 0 are recognized)
    if (this._cachedCitizenSourceId !== null && this._cachedCitizenSourceId !== undefined) {
      return this._cachedCitizenSourceId;
    }

    // 2. If resolution is in-flight, await the ongoing promise to prevent duplicate queries
    if (this._citizenSourceResolutionPromise) {
      return await this._citizenSourceResolutionPromise;
    }

    // 3. Initiate resolution and cache the promise while resolving
    this._citizenSourceResolutionPromise = (async () => {
      try {
        const sourceId = await this._resolveCitizenSource(executor);
        this._cachedCitizenSourceId = sourceId;
        return sourceId;
      } finally {
        this._citizenSourceResolutionPromise = null;
      }
    })();

    return await this._citizenSourceResolutionPromise;
  }

  /**
   * Internal database resolution for canonical citizen source.
   *
   * @private
   * @param {import('pg').PoolClient | import('pg').Pool} [executor]
   * @returns {Promise<string>}
   */
  async _resolveCitizenSource(executor = null) {
    const queryFn = executor ? executor.query.bind(executor) : this.query.bind(this);

    // 1. Check if already exists
    const findSql = `
      SELECT id FROM data_sources
      WHERE name = $1 AND source_type = $2 AND provider = $3 AND data_origin = $4
      LIMIT 1;
    `;
    const findRes = await queryFn(findSql, [
      CANONICAL_CITIZEN_SOURCE.name,
      CANONICAL_CITIZEN_SOURCE.sourceType,
      CANONICAL_CITIZEN_SOURCE.provider,
      CANONICAL_CITIZEN_SOURCE.dataOrigin
    ]);

    if (findRes.rows.length > 0) {
      return String(findRes.rows[0].id);
    }

    // 2. Insert with conflict safety
    const insertSql = `
      INSERT INTO data_sources (
        name, source_type, data_origin, provider,
        license, attribution, terms_url,
        expected_interval, stale_after, nominal_latency,
        metadata
      ) VALUES (
        $1, $2, $3, $4,
        $5, $6, $7,
        $8::interval, $9::interval, $10::interval,
        $11::jsonb
      )
      ON CONFLICT (name, source_type, provider, data_origin)
      DO NOTHING
      RETURNING id;
    `;

    const insertRes = await queryFn(insertSql, [
      CANONICAL_CITIZEN_SOURCE.name,
      CANONICAL_CITIZEN_SOURCE.sourceType,
      CANONICAL_CITIZEN_SOURCE.dataOrigin,
      CANONICAL_CITIZEN_SOURCE.provider,
      CANONICAL_CITIZEN_SOURCE.license,
      CANONICAL_CITIZEN_SOURCE.attribution,
      CANONICAL_CITIZEN_SOURCE.termsUrl,
      CANONICAL_CITIZEN_SOURCE.expectedInterval,
      CANONICAL_CITIZEN_SOURCE.staleAfter,
      CANONICAL_CITIZEN_SOURCE.nominalLatency,
      JSON.stringify(CANONICAL_CITIZEN_SOURCE.metadata)
    ]);

    if (insertRes.rows.length > 0) {
      return String(insertRes.rows[0].id);
    }

    // Handled concurrent race or existing record
    const recheckRes = await queryFn(findSql, [
      CANONICAL_CITIZEN_SOURCE.name,
      CANONICAL_CITIZEN_SOURCE.sourceType,
      CANONICAL_CITIZEN_SOURCE.provider,
      CANONICAL_CITIZEN_SOURCE.dataOrigin
    ]);

    if (recheckRes.rows.length === 0) {
      throw new Error('Failed to resolve or insert canonical citizen data source');
    }

    return String(recheckRes.rows[0].id);
  }

  /**
   * Finds an observation matching an idempotency key scoped to source and reporter reference.
   *
   * @param {string} sourceId
   * @param {string} reporterRef
   * @param {string} idempotencyKey
   * @param {import('pg').PoolClient} [executor]
   * @returns {Promise<object | null>}
   */
  async findByIdempotency(sourceId, reporterRef, idempotencyKey, executor = null) {
    const queryFn = executor ? executor.query.bind(executor) : this.query.bind(this);
    const sql = `
      SELECT
        o.id,
        o.source_id,
        o.study_area_id,
        o.spatial_unit_id,
        o.data_origin,
        o.observation_type,
        o.description,
        o.reported_severity,
        o.observed_at,
        o.received_at,
        o.available_at,
        ST_Y(o.location::geometry) AS latitude,
        ST_X(o.location::geometry) AS longitude,
        o.location_accuracy_m,
        o.location_method,
        o.reporter_ref,
        o.request_hash,
        o.idempotency_key,
        o.redacted_at,
        ea.validity_status AS assessment_status,
        ea.policy_version AS assessment_version,
        ea.flags AS assessment_flags,
        ea.reason_codes AS assessment_reason_codes,
        ea.quality_score AS assessment_quality_score,
        ea.assessed_at AS assessment_assessed_at
      FROM observations o
      LEFT JOIN observation_latest_assessment ea ON ea.observation_id = o.id
      WHERE o.source_id = $1 AND o.reporter_ref = $2 AND o.idempotency_key = $3
      LIMIT 1;
    `;

    const res = await queryFn(sql, [sourceId, reporterRef, idempotencyKey]);
    if (res.rows.length === 0) return null;
    return this.mapRowToObservation(res.rows[0]);
  }

  /**
   * Inserts an observation inside an active database transaction.
   * Note: The PostGIS trigger observations_before_insert validates study_area boundary
   * and assigns spatial_unit_id deterministically.
   *
   * @param {import('pg').PoolClient} client Active transaction client
   * @param {object} data
   * @returns {Promise<object>}
   */
  async createObservation(client, data) {
    const sql = `
      INSERT INTO observations (
        source_id,
        study_area_id,
        data_origin,
        observation_type,
        description,
        reported_severity,
        observed_at,
        received_at,
        available_at,
        location,
        location_accuracy_m,
        location_method,
        reporter_ref,
        request_hash,
        idempotency_key
      ) VALUES (
        $1, $2, 'live', $3, $4, $5, $6, $7, $8,
        ST_SetSRID(ST_Point($9, $10), 4326)::geography,
        $11, $12, $13, $14, $15
      )
      RETURNING
        id, source_id, study_area_id, spatial_unit_id, data_origin,
        observation_type, description, reported_severity,
        observed_at, received_at, available_at,
        ST_Y(location::geometry) AS latitude,
        ST_X(location::geometry) AS longitude,
        location_accuracy_m, location_method,
        reporter_ref, request_hash, idempotency_key;
    `;

    const params = [
      data.sourceId,
      data.studyAreaId,
      data.observationType,
      data.description || null,
      data.reportedSeverity || 'unknown',
      data.observedAt,
      data.receivedAt || new Date().toISOString(),
      data.availableAt || data.receivedAt || new Date().toISOString(),
      data.location.longitude, // PostGIS ST_Point takes (longitude, latitude)
      data.location.latitude,
      data.location.accuracyM ?? null,
      data.location.method,
      data.reporterRef,
      data.requestHash,
      data.idempotencyKey
    ];

    const res = await client.query(sql, params);
    return this.mapRowToObservation(res.rows[0]);
  }

  /**
   * Inserts an evidence assessment record inside an active database transaction.
   *
   * @param {import('pg').PoolClient} client Active transaction client
   * @param {object} data
   * @returns {Promise<object>}
   */
  async createAssessment(client, data) {
    const sql = `
      INSERT INTO evidence_assessments (
        observation_id,
        seq,
        policy_version,
        assessed_at,
        evidence_cutoff_at,
        validity_status,
        flags,
        checks,
        reason_codes,
        quality_score
      ) VALUES (
        $1, 1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9
      )
      RETURNING
        id, observation_id, seq, policy_version, assessed_at,
        evidence_cutoff_at, validity_status, flags, checks,
        reason_codes, quality_score;
    `;

    const params = [
      data.observationId,
      data.policyVersion || '0.1.0',
      data.assessedAt || new Date().toISOString(),
      data.evidenceCutoffAt || new Date().toISOString(),
      data.validityStatus,
      data.flags || [],
      JSON.stringify(data.checks || {}),
      data.reasonCodes || [],
      data.qualityScore ?? null
    ];

    const res = await client.query(sql, params);
    const row = res.rows[0];
    return {
      id: String(row.id),
      observationId: String(row.observation_id),
      seq: row.seq,
      policyVersion: row.policy_version,
      assessedAt: row.assessed_at.toISOString(),
      evidenceCutoffAt: row.evidence_cutoff_at.toISOString(),
      validityStatus: row.validity_status,
      flags: row.flags,
      checks: row.checks,
      reasonCodes: row.reason_codes,
      qualityScore: row.quality_score !== null ? parseFloat(row.quality_score) : null
    };
  }

  /**
   * Retrieves an observation by its primary ID.
   *
   * @param {string | number} id
   * @returns {Promise<object | null>}
   */
  async findById(id) {
    const sql = `
      SELECT
        o.id,
        o.source_id,
        o.study_area_id,
        o.spatial_unit_id,
        o.data_origin,
        o.observation_type,
        o.description,
        o.reported_severity,
        o.observed_at,
        o.received_at,
        o.available_at,
        ST_Y(o.location::geometry) AS latitude,
        ST_X(o.location::geometry) AS longitude,
        o.location_accuracy_m,
        o.location_method,
        o.reporter_ref,
        o.request_hash,
        o.idempotency_key,
        o.redacted_at,
        ea.validity_status AS assessment_status,
        ea.policy_version AS assessment_version,
        ea.flags AS assessment_flags,
        ea.reason_codes AS assessment_reason_codes,
        ea.quality_score AS assessment_quality_score,
        ea.assessed_at AS assessment_assessed_at,
        ${buildImagesSelectSql(this._oacStorageEnabled)}
      FROM observations o
      LEFT JOIN observation_latest_assessment ea ON ea.observation_id = o.id
      WHERE o.id = $1
      LIMIT 1;
    `;

    const res = await this.query(sql, [id]);
    if (res.rows.length === 0) return null;
    return this.mapRowToObservation(res.rows[0]);
  }

  /**
   * Alias for findById for interface compatibility.
   *
   * @param {string | number} id
   * @returns {Promise<object | null>}
   */
  async findObservationById(id) {
    return this.findById(id);
  }

  /**
   * Queries observations with asOf replay filter, bbox spatial filter, and cursor-based pagination.
   *
   * @param {object} options
   * @param {string} [options.asOf] ISO timestamp (historical replay cutoff on available_at)
   * @param {number[]} [options.bbox] [minLon, minLat, maxLon, maxLat]
   * @param {string} [options.from] ISO timestamp (observed_at filter)
   * @param {string} [options.to] ISO timestamp (observed_at filter)
   * @param {number} [options.limit=50]
   * @param {string} [options.cursor] Base64 composite cursor (available_at, id)
   * @returns {Promise<{ items: Array<object>; total: number; hasMore: boolean; nextCursor: string | null }>}
   */
  async findObservations({
    asOf,
    bbox,
    from,
    to,
    limit = 50,
    cursor
  } = {}) {
    let whereClauses = ['o.redacted_at IS NULL'];
    const params = [];

    // Historical replay cutoff
    if (asOf) {
      params.push(asOf);
      whereClauses.push(`o.available_at <= $${params.length}`);
    }

    // Observed event window
    if (from) {
      params.push(from);
      whereClauses.push(`o.observed_at >= $${params.length}`);
    }
    if (to) {
      params.push(to);
      whereClauses.push(`o.observed_at <= $${params.length}`);
    }

    // Bounding box filter
    if (bbox && bbox.length === 4) {
      params.push(bbox[0], bbox[1], bbox[2], bbox[3]);
      whereClauses.push(
        `ST_Intersects(o.location::geometry, ST_SetSRID(ST_MakeEnvelope($${params.length - 3}, $${params.length - 2}, $${params.length - 1}, $${params.length}), 4326))`
      );
    }

    // Total count for current filter (excluding cursor)
    const countSql = `
      SELECT COUNT(*) AS total
      FROM observations o
      WHERE ${whereClauses.join(' AND ')};
    `;
    const countRes = await this.query(countSql, params);
    const total = parseInt(countRes.rows[0]?.total || 0, 10);

    // Apply composite cursor if provided: (available_at, id) < (cursorAvailableAt, cursorId)
    const decodedCursor = this.decodeCursor(cursor);
    if (decodedCursor) {
      params.push(decodedCursor.availableAt, decodedCursor.id);
      whereClauses.push(
        `(o.available_at < $${params.length - 1} OR (o.available_at = $${params.length - 1} AND o.id < $${params.length}))`
      );
    }

    // Bounded fetch: limit + 1 to check hasMore
    params.push(limit + 1);
    const selectSql = `
      SELECT
        o.id,
        o.source_id,
        o.study_area_id,
        o.spatial_unit_id,
        o.data_origin,
        o.observation_type,
        o.description,
        o.reported_severity,
        o.observed_at,
        o.received_at,
        o.available_at,
        ST_Y(o.location::geometry) AS latitude,
        ST_X(o.location::geometry) AS longitude,
        o.location_accuracy_m,
        o.location_method,
        ea.validity_status AS assessment_status,
        ea.policy_version AS assessment_version,
        ea.flags AS assessment_flags,
        ea.reason_codes AS assessment_reason_codes,
        ea.quality_score AS assessment_quality_score,
        ea.assessed_at AS assessment_assessed_at,
        ${buildImagesSelectSql(this._oacStorageEnabled)}
      FROM observations o
      LEFT JOIN observation_latest_assessment ea ON ea.observation_id = o.id
      WHERE ${whereClauses.join(' AND ')}
      ORDER BY o.available_at DESC, o.id DESC
      LIMIT $${params.length};
    `;

    const res = await this.query(selectSql, params);
    const rows = res.rows;
    const hasMore = rows.length > limit;
    const itemRows = hasMore ? rows.slice(0, limit) : rows;

    const items = itemRows.map(this.mapRowToObservation);
    const lastItem = items[items.length - 1];
    const nextCursor = hasMore && lastItem ? this.encodeCursor(lastItem.availableAt, lastItem.id) : null;

    return {
      items,
      total,
      hasMore,
      nextCursor
    };
  }

  /**
   * Updates observation description in compliance with append-only trigger observations_guard_t.
   *
   * @param {string | number} id Observation ID
   * @param {{ description?: string | null }} data Updated fields
   * @param {string} [reporterRef] Pseudonymous reporter reference from caller session
   * @param {boolean} [isAdmin=false] Whether caller has administrative authority
   * @returns {Promise<{ found: boolean; authorized: boolean; observation: object | null }>}
   */
  async updateObservation(id, data, reporterRef, isAdmin = false) {
    const checkSql = `
      SELECT id, reporter_ref, redacted_at
      FROM observations
      WHERE id = $1
      LIMIT 1;
    `;
    const checkRes = await this.query(checkSql, [id]);
    if (checkRes.rows.length === 0) {
      return { found: false, authorized: false, observation: null };
    }

    const row = checkRes.rows[0];
    if (row.redacted_at !== null) {
      return { found: false, authorized: false, observation: null };
    }

    const isOwner = Boolean(reporterRef && row.reporter_ref && row.reporter_ref === reporterRef);
    if (!isAdmin && !isOwner) {
      return { found: true, authorized: false, observation: null };
    }

    const updateSql = `
      UPDATE observations
      SET description = $2
      WHERE id = $1 AND redacted_at IS NULL
      RETURNING
        id, source_id, study_area_id, spatial_unit_id, data_origin,
        observation_type, description, reported_severity, observed_at,
        received_at, available_at, ST_Y(location::geometry) AS latitude,
        ST_X(location::geometry) AS longitude, location_accuracy_m,
        location_method, reporter_ref, request_hash, idempotency_key, redacted_at;
    `;
    const updateRes = await this.query(updateSql, [id, data.description !== undefined ? data.description : null]);
    return {
      found: true,
      authorized: true,
      observation: this.mapRowToObservation(updateRes.rows[0])
    };
  }

  /**
   * Performs soft-deletion by setting redacted_at = NOW().
   * Strictly complies with append-only database trigger observations_guard_t.
   *
   * @param {string | number} id Observation ID
   * @param {string} [reporterRef] Pseudonymous reporter reference from caller session
   * @param {boolean} [isAdmin=false] Whether caller has administrative authority
   * @returns {Promise<{ found: boolean; authorized: boolean; redacted: boolean; alreadyRedacted?: boolean; id: string }>}
   */
  async redactObservation(id, reporterRef, isAdmin = false) {
    return this._withTransaction(async (client) => {
      const exec = async (sql, params) => {
        if (client && typeof client.query === 'function') {
          return client.query(sql, params);
        }
        return this.query(sql, params);
      };

      // 1. Lock observation record FOR NO KEY UPDATE to serialize concurrent operations
      const checkSql = `
        SELECT id, reporter_ref, redacted_at
        FROM observations
        WHERE id = $1
        FOR NO KEY UPDATE;
      `;
      const checkRes = await exec(checkSql, [id]);
      if (checkRes.rows.length === 0) {
        return { found: false, authorized: false, redacted: false, id: String(id) };
      }

      const row = checkRes.rows[0];
      if (row.redacted_at !== null) {
        return { found: true, authorized: true, redacted: true, alreadyRedacted: true, id: String(id) };
      }

      const isOwner = Boolean(reporterRef && row.reporter_ref && row.reporter_ref === reporterRef);
      if (!isAdmin && !isOwner) {
        return { found: true, authorized: false, redacted: false, id: String(id) };
      }

      // 2. Soft-delete target observation
      const updateObsSql = `
        UPDATE observations
        SET redacted_at = NOW()
        WHERE id = $1 AND redacted_at IS NULL
        RETURNING id, redacted_at;
      `;
      const updateRes = await exec(updateObsSql, [id]);

      if (this._oacStorageEnabled) {
        // 3. Cascade revoke active OAC capabilities (Canonical Lock Order: observations -> capabilities)
        const revokeCapsSql = `
          UPDATE oac_capabilities
          SET status = 'revoked',
              revoked_at = clock_timestamp()
          WHERE observation_id = $1 AND status = 'issued';
        `;
        await exec(revokeCapsSql, [id]);

        // 4. Cascade transition storage records to delete_pending (Canonical Lock Order: capabilities -> storage_records)
        // Preserves existing committed_at for records that achieved 'available'; retains committed_at as NULL
        // for uncommitted records (reserved, staged, validated, promoting) to ensure semantic integrity.
        const updateStorageSql = `
          UPDATE storage_records
          SET status = 'delete_pending',
              updated_at = clock_timestamp()
          WHERE observation_id = $1
            AND status IN ('available', 'reconciliation_required', 'promoting', 'reserved', 'staged', 'validated');
        `;
        await exec(updateStorageSql, [id]);

        // 5. Cascade soft-delete observation images (Canonical Lock Order: storage_records -> observation_images)
        const updateImagesSql = `
          UPDATE observation_images
          SET deleted_at = NOW()
          WHERE observation_id = $1 AND deleted_at IS NULL;
        `;
        await exec(updateImagesSql, [id]);

        // 6. Cascade cancel in-flight classifications (Canonical Lock Order: observation_images -> image_classifications)
        const cancelClassSql = `
          UPDATE image_classifications
          SET status = 'cancel_requested'
          WHERE image_id IN (
            SELECT id FROM observation_images WHERE observation_id = $1
          ) AND status IN ('queued', 'processing');
        `;
        await exec(cancelClassSql, [id]);
      }

      return {
        found: true,
        authorized: true,
        redacted: updateRes.rows.length > 0,
        id: String(id)
      };
    });
  }

  /**
   * Maps an image row or object to an ImageDomainModel.
   *
   * @param {object} img Raw image row/object from DB json_agg or repository
   * @param {string | number} [fallbackObservationId] Observation ID if not embedded in img
   * @returns {object | null}
   */
  mapImage(img, fallbackObservationId) {
    if (!img) return null;
    const cls = img.classification || {};
    const status = cls.status || img.classification_status || 'queued';
    const predictedClass = cls.predictedClass ?? img.predicted_class ?? null;
    const decision = cls.decision ?? img.decision ?? null;
    const rawEntropy = cls.entropy ?? img.entropy;
    const entropy = rawEntropy !== null && rawEntropy !== undefined ? Number(rawEntropy) : null;
    const modelName = cls.modelName ?? img.model_name ?? null;
    const modelVersion = cls.modelVersion ?? img.model_version ?? null;

    if (typeof img.public_id !== 'string' || !IMAGE_UUID_REGEX.test(img.public_id)) {
      console.error('[ImageSecurity] Missing or invalid public_id on embedded observation image', {
        observationId: fallbackObservationId || img.observation_id || null
      });
      throw new AppError('INTERNAL_ERROR', 'Image public identifier unavailable', 500);
    }
    const publicId = img.public_id;
    return {
      id: publicId,
      observationId: String(img.observation_id || img.observationId || fallbackObservationId || ''),
      sanitizedUrl: `/api/v1/images/${publicId}/sanitized`,
      mimeType: img.mime_type || img.mimeType || null,
      byteSize: img.byte_size !== undefined && img.byte_size !== null
        ? Number(img.byte_size)
        : (img.byteSize !== undefined && img.byteSize !== null ? Number(img.byteSize) : 0),
      sha256: img.sha256_hash || img.sha256 || null,
      width: img.width !== undefined && img.width !== null ? Number(img.width) : null,
      height: img.height !== undefined && img.height !== null ? Number(img.height) : null,
      uploadedAt: img.uploaded_at instanceof Date
        ? img.uploaded_at.toISOString()
        : (img.uploadedAt instanceof Date ? img.uploadedAt.toISOString() : (img.uploaded_at || img.uploadedAt || null)),
      classification: {
        status,
        predictedClass,
        decision,
        entropy,
        modelName,
        modelVersion,
        ...(cls.confidence !== undefined || img.confidence !== undefined
          ? { confidence: cls.confidence ?? img.confidence ?? null }
          : {})
      }
    };
  }

  /**
   * Maps a database row to a canonical observation domain model.
   *
   * @param {object} row
   * @returns {object}
   */
  mapRowToObservation(row) {
    if (!row) return null;

    let rawImages = row.images;
    if (typeof rawImages === 'string') {
      try {
        rawImages = JSON.parse(rawImages);
      } catch {
        rawImages = [];
      }
    }
    const images = Array.isArray(rawImages)
      ? rawImages.map((img) => this.mapImage(img, row.id)).filter(Boolean)
      : [];

    return {
      id: String(row.id),
      sourceId: String(row.source_id),
      studyAreaId: String(row.study_area_id),
      spatialUnitId: row.spatial_unit_id ? String(row.spatial_unit_id) : null,
      dataOrigin: row.data_origin,
      observationType: row.observation_type,
      description: row.description,
      reportedSeverity: row.reported_severity,
      observedAt: row.observed_at instanceof Date ? row.observed_at.toISOString() : row.observed_at,
      receivedAt: row.received_at instanceof Date ? row.received_at.toISOString() : row.received_at,
      availableAt: row.available_at instanceof Date ? row.available_at.toISOString() : row.available_at,
      location: {
        latitude: parseFloat(row.latitude),
        longitude: parseFloat(row.longitude),
        accuracyM: row.location_accuracy_m !== null && row.location_accuracy_m !== undefined
          ? parseFloat(row.location_accuracy_m)
          : null,
        method: row.location_method
      },
      assessment: row.assessment_status
        ? {
            validityStatus: row.assessment_status,
            policyVersion: row.assessment_version,
            flags: row.assessment_flags || [],
            reasonCodes: row.assessment_reason_codes || [],
            qualityScore: row.assessment_quality_score !== null && row.assessment_quality_score !== undefined
              ? parseFloat(row.assessment_quality_score)
              : null,
            assessedAt: row.assessment_assessed_at instanceof Date
              ? row.assessment_assessed_at.toISOString()
              : row.assessment_assessed_at
          }
        : null,
      images,
      // Metadata fields for internal checks
      reporterRef: row.reporter_ref,
      requestHash: row.request_hash,
      idempotencyKey: row.idempotency_key,
      redactedAt: row.redacted_at ? (row.redacted_at instanceof Date ? row.redacted_at.toISOString() : row.redacted_at) : null
    };
  }
}

export const observationRepository = new ObservationRepository();

/**
 * Module-level helper to reset citizen source cache on the singleton repository.
 */
export function resetCitizenSourceCache() {
  observationRepository.resetCitizenSourceCache();
}

export default observationRepository;

