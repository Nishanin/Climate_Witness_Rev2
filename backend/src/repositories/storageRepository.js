import { BaseRepository } from './baseRepository.js';
import { AppError } from '../middleware/errorHandler.js';

/**
 * StorageRepository manages persistence, state transitions, lease acquisition,
 * and orphan tracking for physical file assets registered in storage_records.
 */
export class StorageRepository extends BaseRepository {
  /**
   * @param {object} [deps]
   * @param {Function} [deps.query] Custom query executor for testing
   * @param {object} [deps.db] Database pool or client interface
   */
  constructor(deps = {}) {
    super(deps);
    /** @type {((sql: string, params?: any[]) => Promise<any>) | null} */
    this._customQuery = deps.query || (deps.db && typeof deps.db.query === 'function' ? deps.db.query.bind(deps.db) : null);
    this.mapRowToRecord = this.mapRowToRecord.bind(this);
    this.mapRowToOrphan = this.mapRowToOrphan.bind(this);
  }

  /**
   * Executes a parameterized query using custom executor or pool.
   *
   * @param {string} sql
   * @param {any[]} [params]
   * @param {import('pg').PoolClient} [client]
   * @returns {Promise<import('pg').QueryResult>}
   */
  async _exec(sql, params = [], client = null) {
    if (client && typeof client.query === 'function') {
      return client.query(sql, params);
    }
    if (this._customQuery) {
      return this._customQuery(sql, params);
    }
    return this.query(sql, params);
  }

  /**
   * Creates a new storage reservation record.
   *
   * @param {object} params
   * @param {string} params.storageKey UUID-based storage key
   * @param {string} params.sha256Hash 64-char hex SHA-256 hash
   * @param {number} params.byteSize Byte length of file
   * @param {string} params.mimeType Supported MIME type
   * @param {number|string} [params.observationId] Associated observation ID
   * @param {string} [params.reporterRef] Pseudonymous reporter reference
   * @param {number} [params.leaseSeconds=900] Reservation lease in seconds (default 15m)
   * @param {import('pg').PoolClient} [client]
   * @returns {Promise<object>} Created storage record
   */
  async createReservation(
    {
      storageKey,
      sha256Hash,
      byteSize,
      mimeType,
      observationId = null,
      reporterRef = null,
      leaseSeconds = 900
    },
    client = null
  ) {
    const sql = `
      INSERT INTO storage_records (
        storage_key,
        sha256_hash,
        byte_size,
        mime_type,
        status,
        observation_id,
        reporter_ref,
        fencing_token,
        lease_expires_at,
        created_at,
        updated_at
      ) VALUES (
        $1, $2, $3, $4, 'reserved', $5, $6, 0,
        clock_timestamp() + make_interval(secs => $7),
        clock_timestamp(), clock_timestamp()
      )
      RETURNING *;
    `;

    const res = await this._exec(
      sql,
      [storageKey, sha256Hash, byteSize, mimeType, observationId, reporterRef, leaseSeconds],
      client
    );
    return this.mapRowToRecord(res.rows[0]);
  }

  /**
   * Retrieves a storage record by its primary key ID.
   *
   * @param {number|string} id
   * @param {import('pg').PoolClient} [client]
   * @returns {Promise<object|null>}
   */
  async findById(id, client = null) {
    const sql = `SELECT * FROM storage_records WHERE id = $1 LIMIT 1;`;
    const res = await this._exec(sql, [id], client);
    return res.rows.length > 0 ? this.mapRowToRecord(res.rows[0]) : null;
  }

  /**
   * Retrieves a storage record by its unique storage key.
   *
   * @param {string} storageKey
   * @param {import('pg').PoolClient} [client]
   * @returns {Promise<object|null>}
   */
  async findByStorageKey(storageKey, client = null) {
    const sql = `SELECT * FROM storage_records WHERE storage_key = $1 LIMIT 1;`;
    const res = await this._exec(sql, [storageKey], client);
    return res.rows.length > 0 ? this.mapRowToRecord(res.rows[0]) : null;
  }

  /**
   * Retrieves a storage record by observation ID and storage key.
   *
   * @param {number|string} observationId
   * @param {string} storageKey
   * @param {import('pg').PoolClient} [client]
   * @returns {Promise<object|null>}
   */
  async findByObservationAndKey(observationId, storageKey, client = null) {
    const sql = `
      SELECT * FROM storage_records 
      WHERE observation_id = $1 AND storage_key = $2 
      LIMIT 1;
    `;
    const res = await this._exec(sql, [observationId, storageKey], client);
    return res.rows.length > 0 ? this.mapRowToRecord(res.rows[0]) : null;
  }

  /**
   * Retrieves storage records by lifecycle status with pagination.
   *
   * @param {string} status
   * @param {object} [pagination]
   * @param {number} [pagination.limit=50]
   * @param {number} [pagination.offset=0]
   * @param {import('pg').PoolClient} [client]
   * @returns {Promise<Array<object>>}
   */
  async findByStatus(status, { limit = 50, offset = 0 } = {}, client = null) {
    const sql = `
      SELECT * FROM storage_records 
      WHERE status = $1 
      ORDER BY id ASC 
      LIMIT $2 OFFSET $3;
    `;
    const res = await this._exec(sql, [status, limit, offset], client);
    return res.rows.map(this.mapRowToRecord);
  }

  /**
   * Retrieves expired uncommitted reservations eligible for cleanup.
   *
   * @param {number} [limit=50]
   * @param {import('pg').PoolClient} [client]
   * @returns {Promise<Array<object>>}
   */
  async findExpiredReservations(limit = 50, client = null) {
    const sql = `
      SELECT * FROM storage_records 
      WHERE status = 'reserved' 
        AND lease_expires_at < clock_timestamp() 
      ORDER BY id ASC 
      LIMIT $1;
    `;
    const res = await this._exec(sql, [limit], client);
    return res.rows.map(this.mapRowToRecord);
  }

  /**
   * Retrieves records flagged as requiring manual or operator reconciliation.
   *
   * @param {number} [limit=50]
   * @param {import('pg').PoolClient} [client]
   * @returns {Promise<Array<object>>}
   */
  async findReconciliationRequired(limit = 50, client = null) {
    const sql = `
      SELECT * FROM storage_records 
      WHERE status = 'reconciliation_required' 
      ORDER BY id ASC 
      LIMIT $1;
    `;
    const res = await this._exec(sql, [limit], client);
    return res.rows.map(this.mapRowToRecord);
  }

  /**
   * Performs an atomic, conditional lifecycle transition.
   * Fails closed with 409 Conflict if the record is not in the expected status.
   *
   * @param {object} params
   * @param {string} params.storageKey
   * @param {string|string[]} params.expectedStatus
   * @param {string} params.newStatus
   * @param {object} [params.extraFields]
   * @param {import('pg').PoolClient} [client]
   * @returns {Promise<object>} Updated storage record
   */
  async updateStatusConditional(
    { storageKey, expectedStatus, newStatus, extraFields = {} },
    client = null
  ) {
    const expectedList = Array.isArray(expectedStatus) ? expectedStatus : [expectedStatus];
    const placeholders = expectedList.map((_, i) => `$${i + 3}`).join(', ');

    const setClauses = ['status = $1', 'updated_at = clock_timestamp()'];
    const params = [newStatus, storageKey, ...expectedList];
    let paramIndex = params.length + 1;

    if (extraFields.lastError !== undefined) {
      setClauses.push(`last_error = $${paramIndex++}`);
      params.push(extraFields.lastError);
    }

    if (extraFields.recoveryAttemptCount !== undefined) {
      setClauses.push(`recovery_attempt_count = $${paramIndex++}`);
      params.push(extraFields.recoveryAttemptCount);
    }

    const sql = `
      UPDATE storage_records 
      SET ${setClauses.join(', ')} 
      WHERE storage_key = $2 AND status IN (${placeholders})
      RETURNING *;
    `;

    const res = await this._exec(sql, params, client);
    if (res.rows.length === 0) {
      throw new AppError(
        'CONCURRENT_STATE_CONFLICT',
        `Failed to transition storage record '${storageKey}' to '${newStatus}'. Expected status [${expectedList.join(', ')}] was not satisfied.`,
        409
      );
    }

    return this.mapRowToRecord(res.rows[0]);
  }

  /**
   * Promotes a staged/reserved storage record to AVAILABLE upon successful observation attachment.
   *
   * @param {object} params
   * @param {string} params.storageKey
   * @param {import('pg').PoolClient} [client]
   * @returns {Promise<object>}
   */
  async promoteToAvailable({ storageKey }, client = null) {
    const sql = `
      UPDATE storage_records 
      SET status = 'available',
          committed_at = clock_timestamp(),
          lease_expires_at = NULL,
          updated_at = clock_timestamp()
      WHERE storage_key = $1 
        AND status IN ('reserved', 'staged', 'validated', 'promoting')
      RETURNING *;
    `;

    const res = await this._exec(sql, [storageKey], client);
    if (res.rows.length === 0) {
      throw new AppError(
        'PROMOTION_CONFLICT',
        `Cannot promote storage record '${storageKey}' to available. Record not in promotable state.`,
        409
      );
    }
    return this.mapRowToRecord(res.rows[0]);
  }

  /**
   * Renews an active storage lease conditionally using fencing token.
   *
   * @param {object} params
   * @param {string} params.storageKey
   * @param {number|string} params.expectedFencingToken
   * @param {number} [params.leaseSeconds=300]
   * @param {import('pg').PoolClient} [client]
   * @returns {Promise<object|null>}
   */
  async renewLease({ storageKey, expectedFencingToken, leaseSeconds = 300 }, client = null) {
    const sql = `
      UPDATE storage_records 
      SET lease_expires_at = clock_timestamp() + make_interval(secs => $1),
          updated_at = clock_timestamp()
      WHERE storage_key = $2 AND fencing_token = $3
      RETURNING *;
    `;
    const res = await this._exec(sql, [leaseSeconds, storageKey, expectedFencingToken], client);
    return res.rows.length > 0 ? this.mapRowToRecord(res.rows[0]) : null;
  }

  /**
   * Atomically claims an eligible record for deletion quarantine.
   * Increments fencing token to prevent stale workers from executing delayed operations.
   *
   * @param {object} params
   * @param {number|string} params.id Record ID
   * @param {number|string} params.expectedFencingToken Current fencing token
   * @param {string} params.claimId Unique UUID for this deletion claim
   * @param {string} params.quarantinePath Destination quarantine path
   * @param {number} [params.leaseSeconds=300] Deletion lease duration
   * @param {import('pg').PoolClient} [client]
   * @returns {Promise<object|null>}
   */
  async claimDeletion(
    { id, expectedFencingToken, claimId, quarantinePath, leaseSeconds = 300 },
    client = null
  ) {
    const sql = `
      UPDATE storage_records 
      SET status = 'deletion_claimed',
          fencing_token = fencing_token + 1,
          claim_id = $1,
          quarantine_path = $2,
          lease_expires_at = clock_timestamp() + make_interval(secs => $3),
          deletion_started_at = clock_timestamp(),
          updated_at = clock_timestamp()
      WHERE id = $4 AND fencing_token = $5
      RETURNING *;
    `;
    const res = await this._exec(
      sql,
      [claimId, quarantinePath, leaseSeconds, id, expectedFencingToken],
      client
    );
    return res.rows.length > 0 ? this.mapRowToRecord(res.rows[0]) : null;
  }

  /**
   * Durably catalogs an isolated orphan file in storage_orphans.
   *
   * @param {object} params
   * @param {string} params.originalFilename
   * @param {string} params.isolatedPath
   * @param {string} params.sha256Hash
   * @param {number} params.byteSize
   * @param {number} [params.retentionDays=30]
   * @param {string|null} [params.notes=null]
   * @param {import('pg').PoolClient} [client]
   * @returns {Promise<object>} Created orphan record
   */
  async recordOrphan(
    { originalFilename, isolatedPath, sha256Hash, byteSize, retentionDays = 30, notes = null },
    client = null
  ) {
    const sql = `
      INSERT INTO storage_orphans (
        original_filename,
        isolated_path,
        sha256_hash,
        byte_size,
        status,
        retention_until,
        notes,
        discovered_at,
        last_audit_at
      ) VALUES (
        $1, $2, $3, $4, 'isolated',
        clock_timestamp() + make_interval(days => $5),
        $6, clock_timestamp(), clock_timestamp()
      )
      RETURNING *;
    `;
    const res = await this._exec(
      sql,
      [originalFilename, isolatedPath, sha256Hash, byteSize, retentionDays, notes],
      client
    );
    return this.mapRowToOrphan(res.rows[0]);
  }

  /**
   * Retrieves an orphan record by its UUID.
   *
   * @param {string} orphanUuid
   * @param {import('pg').PoolClient} [client]
   * @returns {Promise<object|null>}
   */
  async findOrphanByUuid(orphanUuid, client = null) {
    const sql = `SELECT * FROM storage_orphans WHERE orphan_uuid = $1 LIMIT 1;`;
    const res = await this._exec(sql, [orphanUuid], client);
    return res.rows.length > 0 ? this.mapRowToOrphan(res.rows[0]) : null;
  }

  /**
   * Retrieves purge-eligible orphans whose 30-day retention has expired.
   *
   * @param {number} [limit=50]
   * @param {import('pg').PoolClient} [client]
   * @returns {Promise<Array<object>>}
   */
  async findPurgeEligibleOrphans(limit = 50, client = null) {
    const sql = `
      SELECT * FROM storage_orphans 
      WHERE status = 'purge_eligible' 
        AND retention_until < clock_timestamp() 
      ORDER BY id ASC 
      LIMIT $1;
    `;
    const res = await this._exec(sql, [limit], client);
    return res.rows.map(this.mapRowToOrphan);
  }

  /**
   * Maps a raw storage_records row to a domain model.
   *
   * @param {object} row
   * @returns {object}
   */
  mapRowToRecord(row) {
    if (!row) return null;
    return {
      id: String(row.id),
      storageKey: row.storage_key,
      sha256Hash: row.sha256_hash,
      byteSize: Number(row.byte_size),
      mimeType: row.mime_type,
      status: row.status,
      observationId: row.observation_id ? String(row.observation_id) : null,
      reporterRef: row.reporter_ref || null,
      fencingToken: Number(row.fencing_token),
      claimId: row.claim_id || null,
      quarantinePath: row.quarantine_path || null,
      leaseExpiresAt: row.lease_expires_at ? new Date(row.lease_expires_at).toISOString() : null,
      createdAt: row.created_at ? new Date(row.created_at).toISOString() : null,
      updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
      committedAt: row.committed_at ? new Date(row.committed_at).toISOString() : null,
      deletionStartedAt: row.deletion_started_at ? new Date(row.deletion_started_at).toISOString() : null,
      deletionCompletedAt: row.deletion_completed_at ? new Date(row.deletion_completed_at).toISOString() : null,
      recoveryAttemptCount: Number(row.recovery_attempt_count || 0),
      lastError: row.last_error || null
    };
  }

  /**
   * Maps a raw storage_orphans row to an orphan domain model.
   *
   * @param {object} row
   * @returns {object}
   */
  mapRowToOrphan(row) {
    if (!row) return null;
    return {
      id: String(row.id),
      orphanUuid: row.orphan_uuid,
      originalFilename: row.original_filename,
      isolatedPath: row.isolated_path,
      sha256Hash: row.sha256_hash,
      byteSize: Number(row.byte_size),
      status: row.status,
      discoveredAt: row.discovered_at ? new Date(row.discovered_at).toISOString() : null,
      retentionUntil: row.retention_until ? new Date(row.retention_until).toISOString() : null,
      reconciledStorageKey: row.reconciled_storage_key || null,
      lastAuditAt: row.last_audit_at ? new Date(row.last_audit_at).toISOString() : null,
      notes: row.notes || null
    };
  }
}

export const storageRepository = new StorageRepository();
export default storageRepository;

