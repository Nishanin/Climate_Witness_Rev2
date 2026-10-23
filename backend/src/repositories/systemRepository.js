import { BaseRepository } from './baseRepository.js';

/**
 * System repository for health, readiness, and spatial capability inspection.
 */
export class SystemRepository extends BaseRepository {
  /**
   * Pings database and returns basic runtime identity.
   *
   * @returns {Promise<{ database: string; user: string; serverTime: string }>}
   */
  async ping() {
    const res = await this.query('SELECT current_database(), current_user, now() AS server_time');
    const row = res.rows[0];
    return {
      database: row.current_database,
      user: row.current_user,
      serverTime: row.server_time.toISOString()
    };
  }

  /**
   * Fetches PostGIS version string.
   *
   * @returns {Promise<string | null>}
   */
  async getPostgisVersion() {
    try {
      const res = await this.query('SELECT postgis_version()');
      return res.rows[0]?.postgis_version || null;
    } catch {
      return null;
    }
  }

  /**
   * Retrieves configured study area count and active study area name.
   *
   * @returns {Promise<{ count: number; activeName: string | null }>}
   */
  async getStudyAreaStatus() {
    const res = await this.query(
      'SELECT name, active FROM study_areas WHERE active = true ORDER BY id ASC LIMIT 1'
    );
    return {
      count: res.rowCount,
      activeName: res.rows[0]?.name || null
    };
  }
}

export const systemRepository = new SystemRepository();
export default systemRepository;
