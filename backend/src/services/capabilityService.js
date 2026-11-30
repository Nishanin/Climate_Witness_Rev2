import crypto from 'node:crypto';
import { query as defaultQuery, withTransaction as defaultWithTransaction } from '../config/db.js';
import { storageRepository as defaultStorageRepository } from '../repositories/storageRepository.js';
import { AppError } from '../middleware/errorHandler.js';

export class CapabilityService {
  /**
   * @param {object} [deps]
   * @param {Function} [deps.query] Custom query runner
   * @param {Function} [deps.withTransaction] Custom transaction runner
   * @param {object} [deps.storageRepository] Custom storage repo
   */
  constructor(deps = {}) {
    this._query = deps.query || defaultQuery;
    this._withTransaction = deps.withTransaction || defaultWithTransaction;
    this._storageRepository = deps.storageRepository || defaultStorageRepository;
  }

  /**
   * Issues a cryptographically secure OAC capability token.
   *
   * @param {object} params
   * @param {string|number} params.observationId
   * @param {string} params.reporterRef
   * @param {string} params.storageKey
   * @param {number} [params.leaseSeconds=900]
   * @param {string} [params.idempotencyKey=null]
   * @param {import('pg').PoolClient} [client]
   * @returns {Promise<object>} Capability descriptor with raw token
   */
  async issueCapability(
    {
      observationId,
      reporterRef,
      storageKey,
      leaseSeconds = 900,
      idempotencyKey = null
    },
    client = null
  ) {
    if (!observationId) {
      throw new AppError('VALIDATION_ERROR', 'observationId is required to issue capability', 400);
    }
    if (!reporterRef) {
      throw new AppError('UNAUTHORIZED', 'reporterRef is required to issue capability', 401);
    }
    if (!storageKey) {
      throw new AppError('VALIDATION_ERROR', 'storageKey is required to issue capability', 400);
    }

    if (client !== null && client !== undefined) {
      if (typeof client !== 'object' || typeof client.query !== 'function') {
        throw new AppError(
          'INVALID_TRANSACTION_CLIENT',
          'Supplied database client must be a valid transaction client with a query function',
          500
        );
      }
    } else {
      return this._withTransaction(async (txClient) => {
        return this.issueCapability(
          {
            observationId,
            reporterRef,
            storageKey,
            leaseSeconds,
            idempotencyKey
          },
          txClient
        );
      });
    }

    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const capabilityId = crypto.randomUUID();

    const exec = client.query.bind(client);

    // 1. REDACTION FENCING & SERIALIZATION: Lock parent observation FOR NO KEY UPDATE
    const obsLockSql = `
      SELECT id, reporter_ref, redacted_at
      FROM observations
      WHERE id = $1
      FOR NO KEY UPDATE;
    `;
    const obsRes = await exec(obsLockSql, [observationId]);
    if (!obsRes || !obsRes.rows || obsRes.rows.length === 0) {
      throw new AppError(
        'OBSERVATION_NOT_FOUND',
        `Observation ${observationId} not found. Capability issuance rejected.`,
        404
      );
    }
    const obsRow = obsRes.rows[0];
    if (obsRow && obsRow.redacted_at !== null && obsRow.redacted_at !== undefined) {
      throw new AppError(
        'OBSERVATION_ALREADY_REDACTED',
        `Observation ${observationId} has been redacted. Capability issuance rejected.`,
        409
      );
    }

    const sql = `
      INSERT INTO oac_capabilities (
        id,
        observation_id,
        storage_key,
        reporter_ref,
        token_hash,
        status,
        expires_at,
        created_at,
        idempotency_key
      ) VALUES (
        $1, $2, $3, $4, $5, 'issued',
        clock_timestamp() + make_interval(secs => $6),
        clock_timestamp(),
        $7
      )
      RETURNING *;
    `;

    const res = await exec(sql, [
      capabilityId,
      observationId,
      storageKey,
      reporterRef,
      tokenHash,
      leaseSeconds,
      idempotencyKey
    ]);

    const row = res.rows[0];

    return {
      capabilityId,
      token: rawToken, // Returned once to caller; never stored in plaintext
      storageKey,
      observationId: String(observationId),
      expiresAt: row.expires_at,
      status: row.status
    };
  }

  /**
   * Validates an incoming capability token against persisted hash, scope, and database clock expiry.
   *
   * @param {object} params
   * @param {string} [params.capabilityId]
   * @param {string} params.rawToken
   * @param {string|number} [params.observationId]
   * @param {string} [params.reporterRef]
   * @param {string} [params.storageKey]
   * @param {import('pg').PoolClient} [client]
   * @returns {Promise<object>} Validated capability record
   */
  async validateCapability(
    {
      capabilityId = null,
      rawToken,
      observationId = null,
      reporterRef = null,
      storageKey = null
    },
    client = null
  ) {
    if (!rawToken || typeof rawToken !== 'string') {
      throw new AppError('INVALID_CAPABILITY_TOKEN', 'rawToken must be a non-empty string', 400);
    }

    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const exec = (client && typeof client.query === 'function') ? client.query.bind(client) : this._query;

    let sql;
    let params;

    // Use database clock_timestamp() for trusted expiry check
    if (capabilityId) {
      sql = `
        SELECT *, (expires_at <= clock_timestamp()) AS is_db_expired 
        FROM oac_capabilities 
        WHERE id = $1 
        LIMIT 1;
      `;
      params = [capabilityId];
    } else {
      sql = `
        SELECT *, (expires_at <= clock_timestamp()) AS is_db_expired 
        FROM oac_capabilities 
        WHERE token_hash = $1 
        LIMIT 1;
      `;
      params = [tokenHash];
    }

    const res = await exec(sql, params);
    if (res.rows.length === 0) {
      throw new AppError('CAPABILITY_NOT_FOUND', 'Attachment capability not found', 404);
    }

    const row = res.rows[0];

    // Constant-time token hash verification
    const expectedBuf = Buffer.from(row.token_hash, 'hex');
    const actualBuf = Buffer.from(tokenHash, 'hex');
    if (expectedBuf.length !== actualBuf.length || !crypto.timingSafeEqual(expectedBuf, actualBuf)) {
      throw new AppError('CAPABILITY_TOKEN_MISMATCH', 'Attachment capability token is invalid', 401);
    }

    // Status verification
    if (row.status === 'consumed') {
      throw new AppError('CAPABILITY_ALREADY_CONSUMED', 'Capability has already been consumed', 409);
    }
    if (row.status === 'revoked') {
      throw new AppError('CAPABILITY_REVOKED', 'Capability was revoked due to observation redaction', 409);
    }
    if (row.status !== 'issued') {
      throw new AppError('CAPABILITY_INACTIVE', `Capability is ${row.status}`, 403);
    }

    // Expiry check using DB clock result or fallback
    if (row.is_db_expired || new Date(row.expires_at) <= new Date()) {
      throw new AppError('CAPABILITY_EXPIRED', 'Attachment capability has expired', 410);
    }

    // Scope: Observation binding
    if (observationId !== null && observationId !== undefined && String(row.observation_id) !== String(observationId)) {
      throw new AppError('CAPABILITY_OBSERVATION_MISMATCH', 'Capability is not bound to this observation', 403);
    }

    // Scope: Reporter session binding
    if (reporterRef && row.reporter_ref !== reporterRef) {
      throw new AppError('CAPABILITY_REPORTER_MISMATCH', 'Capability was issued to a different reporter session', 403);
    }

    // Scope: Mandatory Storage key binding (fail-closed if record is corrupt)
    if (!row.storage_key || typeof row.storage_key !== 'string' || row.storage_key.trim() === '') {
      throw new AppError('CAPABILITY_STORAGE_KEY_CORRUPT', 'Capability record is missing mandatory storage_key', 500);
    }

    // Authoritative storage key is derived strictly from server-side capability record.
    // Client-provided storageKey is treated strictly as an untrusted assertion.
    if (storageKey !== null && storageKey !== undefined) {
      if (typeof storageKey !== 'string' || storageKey.trim() === '') {
        throw new AppError('CAPABILITY_STORAGE_KEY_REQUIRED', 'storageKey assertion if provided must be a non-empty string', 400);
      }
      if (row.storage_key !== storageKey) {
        throw new AppError('CAPABILITY_STORAGE_MISMATCH', 'Capability is not bound to this storage key', 403);
      }
    }

    return row;
  }

  /**
   * Consumes a capability atomically, transitioning it from issued to consumed.
   * Supports idempotent replay if already consumed with matching idempotency key.
   *
   * @param {object} params
   * @param {string} [params.capabilityId]
   * @param {string} params.rawToken
   * @param {string|number} [params.observationId]
   * @param {string} [params.reporterRef]
   * @param {string} [params.storageKey]
   * @param {string} [params.idempotencyKey]
   * @param {import('pg').PoolClient} [client]
   * @returns {Promise<object>} Consumed capability record
   */
  async consumeCapability(
    {
      capabilityId = null,
      rawToken,
      observationId = null,
      reporterRef = null,
      storageKey = null,
      idempotencyKey = null
    },
    client = null
  ) {
    const exec = (client && typeof client.query === 'function') ? client.query.bind(client) : this._query;

    let verified;
    try {
      verified = await this.validateCapability(
        { capabilityId, rawToken, observationId, reporterRef, storageKey },
        client
      );
    } catch (valErr) {
      // Check for idempotent replay if capability was already consumed
      if (valErr.code === 'CAPABILITY_ALREADY_CONSUMED') {
        const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
        const checkSql = capabilityId
          ? `SELECT * FROM oac_capabilities WHERE id = $1 LIMIT 1;`
          : `SELECT * FROM oac_capabilities WHERE token_hash = $1 LIMIT 1;`;
        const checkRes = await exec(checkSql, capabilityId ? [capabilityId] : [tokenHash]);
        const existing = checkRes.rows[0];

        if (existing && existing.status === 'consumed') {
          // Idempotent replay MUST also verify storage_key match
          if (storageKey && existing.storage_key !== storageKey) {
            throw new AppError('CAPABILITY_STORAGE_MISMATCH', 'Replayed capability storage key does not match original capability binding', 403);
          }

          // Idempotent replay valid if observation matches and (idempotencyKey matches or reporterRef matches)
          const obsMatches = !observationId || String(existing.observation_id) === String(observationId);
          const keyMatches = idempotencyKey && existing.idempotency_key === idempotencyKey;
          const reporterMatches = reporterRef && existing.reporter_ref === reporterRef;

          if (obsMatches && (keyMatches || reporterMatches)) {
            return { ...existing, idempotentReplay: true };
          }
        }
      }
      throw valErr;
    }

    // Atomic conditional status transition
    const sql = `
      UPDATE oac_capabilities
      SET status = 'consumed',
          consumed_at = clock_timestamp(),
          replay_count = replay_count + 1
      WHERE id = $1 AND status = 'issued'
      RETURNING *;
    `;

    const res = await exec(sql, [verified.id]);
    if (res.rows.length === 0) {
      throw new AppError(
        'CAPABILITY_CONSUME_CONFLICT',
        'Capability could not be consumed (concurrent consumption attempt)',
        409
      );
    }

    return res.rows[0];
  }

  /**
   * Reconciles an attachment inside a transaction with parent observation redaction fencing.
   *
   * @param {object} params
   * @param {string|number} params.observationId
   * @param {string} [params.capabilityId]
   * @param {string} params.rawToken
   * @param {string} [params.reporterRef]
   * @param {string} [params.storageKey]
   * @param {string} [params.idempotencyKey]
   * @param {object} [params.attachmentMetadata]
   * @returns {Promise<object>}
   */
  async reconcileAttachment({
    observationId,
    capabilityId = null,
    rawToken,
    reporterRef = null,
    storageKey = null,
    idempotencyKey = null,
    attachmentMetadata = {}
  }) {
    return this._withTransaction(async (client) => {
      const exec = async (sql, params) => {
        if (client && typeof client.query === 'function') {
          return client.query(sql, params);
        }
        return { rows: [] };
      };

      if (storageKey !== null && storageKey !== undefined && (typeof storageKey !== 'string' || storageKey.trim() === '')) {
        throw new AppError('CAPABILITY_STORAGE_KEY_REQUIRED', 'storageKey assertion if provided must be a non-empty string', 400);
      }

      // 1. REDACTION FENCING: Acquire FOR NO KEY UPDATE on parent observation
      const obsLockSql = `
        SELECT id, reporter_ref, redacted_at
        FROM observations
        WHERE id = $1
        FOR NO KEY UPDATE;
      `;
      const obsRes = await exec(obsLockSql, [observationId]);
      if (obsRes.rows.length > 0) {
        const obsRow = obsRes.rows[0];
        if (obsRow.redacted_at !== null) {
          throw new AppError(
            'OBSERVATION_ALREADY_REDACTED',
            `Observation ${observationId} has been redacted. Reconciliation rejected.`,
            409
          );
        }
      }

      // 2. Consume capability atomically
      const consumed = await this.consumeCapability(
        { capabilityId, rawToken, observationId, reporterRef, storageKey, idempotencyKey },
        client
      );

      // 3. Promote storage record to available (skip if idempotent replay)
      if (!consumed.idempotentReplay) {
        await this._storageRepository.promoteToAvailable(
          { storageKey: consumed.storage_key },
          client
        );
      }

      return {
        reconciled: true,
        observationId: String(observationId),
        storageKey: consumed.storage_key,
        status: 'available',
        consumedAt: consumed.consumed_at || new Date().toISOString(),
        idempotentReplay: Boolean(consumed.idempotentReplay)
      };
    });
  }
}

export const capabilityService = new CapabilityService();
export default capabilityService;
