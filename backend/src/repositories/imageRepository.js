import crypto from 'node:crypto';
import { query } from '../config/db.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const imageRepository = {
  /**
   * Inserts a new observation image record.
   *
   * @param {import('pg').PoolClient} client
   * @param {object} params
   * @param {string|number} params.observationId
   * @param {string} params.storageKey
   * @param {string} params.sanitizedFilename
   * @param {string} params.mimeType
   * @param {number} params.byteSize
   * @param {string} params.sha256Hash
   * @param {number|null} [params.width]
   * @param {number|null} [params.height]
   * @returns {Promise<object>} Inserted image record
   */
  async createImage(client, {
    observationId,
    storageKey,
    sanitizedFilename,
    mimeType,
    byteSize,
    sha256Hash,
    width = null,
    height = null,
    publicId = crypto.randomUUID()
  }) {
    const sql = `
      INSERT INTO observation_images (
        observation_id,
        storage_key,
        sanitized_filename,
        mime_type,
        byte_size,
        sha256_hash,
        width,
        height,
        public_id
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      RETURNING *;
    `;
    const res = await client.query(sql, [
      observationId,
      storageKey,
      sanitizedFilename,
      mimeType,
      byteSize,
      sha256Hash,
      width,
      height,
      publicId
    ]);
    return res.rows[0];
  },

  /**
   * Appends a new classification record for an image.
   *
   * @param {import('pg').PoolClient} client
   * @param {object} params
   * @param {string|number} params.imageId
   * @param {number} [params.seq=1]
   * @param {string} params.modelName
   * @param {string} params.modelVersion
   * @param {string} params.status
   * @param {string|null} [params.predictedClass]
   * @param {object} [params.classScores={}]
   * @param {string|null} [params.decision]
   * @param {number|null} [params.entropy]
   * @param {number|null} [params.latencyMs]
   * @param {string|null} [params.errorMessage]
   * @returns {Promise<object>} Inserted classification record
   */
  async createClassification(client, {
    imageId,
    seq = 1,
    modelName = 'none',
    modelVersion = '0.0.0',
    status = 'queued',
    predictedClass = null,
    classScores = {},
    decision = null,
    entropy = null,
    latencyMs = null,
    errorMessage = null
  }) {
    const sql = `
      INSERT INTO image_classifications (
        image_id,
        seq,
        model_name,
        model_version,
        status,
        predicted_class,
        class_scores,
        decision,
        entropy,
        latency_ms,
        error_message
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
      RETURNING *;
    `;
    const res = await client.query(sql, [
      imageId,
      seq,
      modelName,
      modelVersion,
      status,
      predictedClass,
      JSON.stringify(classScores),
      decision,
      entropy,
      latencyMs,
      errorMessage
    ]);
    return res.rows[0];
  },

  /**
   * Checks for an existing active image with identical SHA-256 for the given observation.
   *
   * @param {string|number} observationId
   * @param {string} sha256Hash
   * @param {import('pg').PoolClient} [client]
   * @returns {Promise<object|null>}
   */
  async findImageBySha256(observationId, sha256Hash, client) {
    const sql = `
      SELECT oi.*, c.status AS classification_status, c.predicted_class, c.decision
      FROM observation_images oi
      LEFT JOIN image_latest_classification c ON c.image_id = oi.id
      WHERE oi.observation_id = $1 AND oi.sha256_hash = $2 AND oi.deleted_at IS NULL
      LIMIT 1;
    `;
    const q = client ? client.query.bind(client) : query;
    const res = await q(sql, [observationId, sha256Hash]);
    return res.rows[0] || null;
  },

  /**
   * Retrieves all active images attached to an observation with latest classification.
   *
   * @param {string|number} observationId
   * @param {import('pg').PoolClient} [client]
   * @returns {Promise<Array<object>>}
   */
  async findImagesByObservationId(observationId, client) {
    const sql = `
      SELECT 
        oi.id,
        oi.public_id,
        oi.observation_id,
        oi.storage_key,
        oi.sanitized_filename,
        oi.mime_type,
        oi.byte_size,
        oi.sha256_hash,
        oi.width,
        oi.height,
        oi.uploaded_at,
        c.status AS classification_status,
        c.predicted_class,
        c.decision,
        c.entropy,
        c.model_name,
        c.model_version
      FROM observation_images oi
      INNER JOIN observations o ON o.id = oi.observation_id
      LEFT JOIN image_latest_classification c ON c.image_id = oi.id
      WHERE oi.observation_id = $1 AND oi.deleted_at IS NULL AND o.redacted_at IS NULL
      ORDER BY oi.id ASC;
    `;
    const q = client ? client.query.bind(client) : query;
    const res = await q(sql, [observationId]);
    return res.rows;
  },

  /**
   * Retrieves a single active image record by opaque public UUID,
   * enforcing parent observation existence and non-redaction.
   *
   * @param {string} publicId
   * @param {import('pg').PoolClient} [client]
   * @returns {Promise<object|null>}
   */
  async findImageByPublicId(publicId, client) {
    if (!publicId || typeof publicId !== 'string' || !UUID_REGEX.test(publicId)) {
      return null;
    }
    const sql = `
      SELECT 
        oi.id,
        oi.public_id,
        oi.observation_id,
        oi.storage_key,
        oi.sanitized_filename,
        oi.mime_type,
        oi.byte_size,
        oi.sha256_hash,
        oi.width,
        oi.height,
        oi.uploaded_at,
        c.status AS classification_status,
        c.predicted_class,
        c.decision,
        c.entropy,
        c.model_name,
        c.model_version
      FROM observation_images oi
      INNER JOIN observations o ON o.id = oi.observation_id
      LEFT JOIN image_latest_classification c ON c.image_id = oi.id
      WHERE oi.public_id = $1 AND oi.deleted_at IS NULL AND o.redacted_at IS NULL
      LIMIT 1;
    `;
    const q = client ? client.query.bind(client) : query;
    const res = await q(sql, [publicId]);
    return res.rows[0] || null;
  },

  /**
   * Retrieves a single image record by internal primary key ID (internal use only).
   *
   * @param {string|number} imageId
   * @param {import('pg').PoolClient} [client]
   * @returns {Promise<object|null>}
   */
  async findImageById(imageId, client) {
    const sql = `
      SELECT 
        oi.id,
        oi.public_id,
        oi.observation_id,
        oi.storage_key,
        oi.sanitized_filename,
        oi.mime_type,
        oi.byte_size,
        oi.sha256_hash,
        oi.width,
        oi.height,
        oi.uploaded_at,
        c.status AS classification_status,
        c.predicted_class,
        c.decision,
        c.entropy,
        c.model_name,
        c.model_version
      FROM observation_images oi
      INNER JOIN observations o ON o.id = oi.observation_id
      LEFT JOIN image_latest_classification c ON c.image_id = oi.id
      WHERE oi.id = $1 AND oi.deleted_at IS NULL AND o.redacted_at IS NULL
      LIMIT 1;
    `;
    const q = client ? client.query.bind(client) : query;
    const res = await q(sql, [imageId]);
    return res.rows[0] || null;
  }
};

