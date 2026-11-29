import { query } from '../config/db.js';

export class SessionRepository {
  /**
   * Inserts a newly issued anonymous reporter session record.
   *
   * @param {object} params
   * @param {string} params.tokenHash SHA-256 digest of raw session token
   * @param {string} params.reporterRef Pseudonymous reporter reference
   * @param {string} params.csrfTokenHash SHA-256 digest of CSRF token
   * @param {Date} params.expiresAt Expiration timestamp
   * @returns {Promise<object>}
   */
  async createSession({ tokenHash, reporterRef, csrfTokenHash, expiresAt }) {
    const sql = `
      INSERT INTO reporter_sessions (
        token_hash,
        reporter_ref,
        csrf_token_hash,
        expires_at
      ) VALUES ($1, $2, $3, $4)
      RETURNING id, token_hash, reporter_ref, csrf_token_hash, created_at, expires_at, revoked_at, last_used_at;
    `;
    const res = await query(sql, [tokenHash, reporterRef, csrfTokenHash, expiresAt]);
    return res.rows[0];
  }

  /**
   * Retrieves an active, non-expired, non-revoked session by token hash.
   *
   * @param {string} tokenHash
   * @returns {Promise<object | null>}
   */
  async findActiveSession(tokenHash) {
    if (!tokenHash) return null;
    const sql = `
      SELECT id, token_hash, reporter_ref, csrf_token_hash, created_at, expires_at, revoked_at, last_used_at
      FROM reporter_sessions
      WHERE token_hash = $1
        AND expires_at > NOW()
        AND revoked_at IS NULL
      LIMIT 1;
    `;
    const res = await query(sql, [tokenHash]);
    return res.rows[0] || null;
  }

  /**
   * Revokes an active session by setting revoked_at = NOW().
   *
   * @param {string} tokenHash
   * @returns {Promise<boolean>}
   */
  async revokeSession(tokenHash) {
    if (!tokenHash) return false;
    const sql = `
      UPDATE reporter_sessions
      SET revoked_at = NOW()
      WHERE token_hash = $1 AND revoked_at IS NULL
      RETURNING id, revoked_at;
    `;
    const res = await query(sql, [tokenHash]);
    return res.rows.length > 0;
  }

  /**
   * Updates last_used_at timestamp on the session record.
   *
   * @param {string | number} id
   * @returns {Promise<void>}
   */
  async touchSession(id) {
    if (!id) return;
    const sql = `
      UPDATE reporter_sessions
      SET last_used_at = NOW()
      WHERE id = $1;
    `;
    try {
      await query(sql, [id]);
    } catch {
      // Non-blocking best-effort update
    }
  }
}

export const sessionRepository = new SessionRepository();
export default sessionRepository;
