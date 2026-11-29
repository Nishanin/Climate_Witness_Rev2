import { query } from '../config/db.js';

export class RateLimitRepository {
  /**
   * Consumes a point in the shared PostgreSQL rate limit bucket for the given key.
   * Atomic across all backend server instances.
   *
   * @param {string} key
   * @param {number} maxPoints Maximum allowed points within the window
   * @param {number} windowSeconds Window duration in seconds
   * @returns {Promise<{ allowed: boolean; points: number; remaining: number; resetAt: Date }>}
   */
  async consume(key, maxPoints, windowSeconds) {
    const sql = `
      INSERT INTO rate_limits (key, points, expire_at)
      VALUES ($1, 1, NOW() + ($2 || ' seconds')::interval)
      ON CONFLICT (key) DO UPDATE
      SET points = CASE
        WHEN rate_limits.expire_at <= NOW() THEN 1
        ELSE rate_limits.points + 1
      END,
      expire_at = CASE
        WHEN rate_limits.expire_at <= NOW() THEN NOW() + ($2 || ' seconds')::interval
        ELSE rate_limits.expire_at
      END
      RETURNING points, expire_at;
    `;

    try {
      const res = await query(sql, [key, windowSeconds]);
      const row = res.rows[0];
      const points = row.points;
      const resetAt = new Date(row.expire_at);
      const allowed = points <= maxPoints;
      const remaining = Math.max(0, maxPoints - points);

      return { allowed, points, remaining, resetAt };
    } catch (err) {
      // In case database is temporarily unavailable during rate limit check, fail open or log error
      console.warn(`[RATE_LIMIT_WARNING] Could not check rate limit for key "${key}":`, err.message);
      return { allowed: true, points: 1, remaining: maxPoints - 1, resetAt: new Date(Date.now() + windowSeconds * 1000) };
    }
  }
}

export const rateLimitRepository = new RateLimitRepository();
export default rateLimitRepository;
