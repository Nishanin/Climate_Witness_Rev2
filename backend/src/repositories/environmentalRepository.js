import { BaseRepository } from './baseRepository.js';

export class EnvironmentalRepository extends BaseRepository {
  /**
   * Queries environmental measurements with optional temporal, spatial, and replay filters.
   *
   * @param {object} options
   * @param {string} [options.variable='rain_rate']
   * @param {string} [options.from] ISO timestamp
   * @param {string} [options.to] ISO timestamp
   * @param {string} [options.asOf] ISO timestamp (historical replay cutoff on available_at)
   * @param {number[]} [options.bbox] [minLon, minLat, maxLon, maxLat]
   * @param {number} [options.limit=50]
   * @param {number} [options.offset=0]
   * @returns {Promise<Array<object>>}
   */
  async findMeasurements({
    variable = 'rain_rate',
    origin,
    from,
    to,
    asOf,
    bbox,
    limit = 50,
    offset = 0
  } = {}) {
    let sql = `
      SELECT
        em.id,
        em.source_id,
        ds.name AS source_name,
        ds.provider,
        em.data_origin,
        em.variable,
        em.value,
        em.unit,
        em.valid_start,
        em.valid_end,
        em.available_at,
        em.coverage_kind,
        em.product_version,
        em.natural_key,
        em.quality,
        em.created_at,
        ST_AsGeoJSON(em.coverage)::json AS coverage_geojson
      FROM environmental_measurements em
      JOIN data_sources ds ON ds.id = em.source_id
      WHERE em.variable = $1
    `;
    const params = [variable];

    if (origin && origin !== 'all') {
      params.push(origin);
      sql += ` AND em.data_origin = $${params.length}`;
    }

    if (from) {
      params.push(from);
      sql += ` AND em.valid_start >= $${params.length}`;
    }

    if (to) {
      params.push(to);
      sql += ` AND em.valid_end <= $${params.length}`;
    }

    // Historical replay availability cutoff: exclude measurements published after asOf
    if (asOf) {
      params.push(asOf);
      sql += ` AND em.available_at <= $${params.length}`;
    }

    if (bbox && bbox.length === 4) {
      params.push(bbox[0], bbox[1], bbox[2], bbox[3]);
      const pIdx = params.length - 3;
      sql += ` AND ST_Intersects(em.coverage, ST_SetSRID(ST_MakeEnvelope($${pIdx}, $${pIdx + 1}, $${pIdx + 2}, $${pIdx + 3}), 4326))`;
    }

    params.push(limit, offset);
    sql += ` ORDER BY em.valid_start DESC, em.id DESC LIMIT $${params.length - 1} OFFSET $${params.length}`;

    const res = await this.query(sql, params);
    return res.rows.map(this.mapRowToMeasurement);
  }

  /**
   * Counts measurements matching the specified criteria.
   *
   * @param {object} options
   * @returns {Promise<number>}
   */
  async countMeasurements({ variable = 'rain_rate', origin, from, to, asOf, bbox } = {}) {
    let sql = `
      SELECT COUNT(*) AS total
      FROM environmental_measurements em
      JOIN data_sources ds ON ds.id = em.source_id
      WHERE em.variable = $1
    `;
    const params = [variable];

    if (origin && origin !== 'all') {
      params.push(origin);
      sql += ` AND em.data_origin = $${params.length}`;
    }

    if (from) {
      params.push(from);
      sql += ` AND em.valid_start >= $${params.length}`;
    }

    if (to) {
      params.push(to);
      sql += ` AND em.valid_end <= $${params.length}`;
    }

    if (asOf) {
      params.push(asOf);
      sql += ` AND em.available_at <= $${params.length}`;
    }

    if (bbox && bbox.length === 4) {
      params.push(bbox[0], bbox[1], bbox[2], bbox[3]);
      const pIdx = params.length - 3;
      sql += ` AND ST_Intersects(em.coverage, ST_SetSRID(ST_MakeEnvelope($${pIdx}, $${pIdx + 1}, $${pIdx + 2}, $${pIdx + 3}), 4326))`;
    }

    const res = await this.query(sql, params);
    return parseInt(res.rows[0]?.total || '0', 10);
  }

  mapRowToMeasurement(row) {
    return {
      id: String(row.id),
      sourceId: String(row.source_id),
      sourceName: row.source_name,
      provider: row.provider,
      dataOrigin: row.data_origin,
      variable: row.variable,
      value: Number(row.value),
      unit: row.unit,
      validStart: row.valid_start ? new Date(row.valid_start).toISOString() : null,
      validEnd: row.valid_end ? new Date(row.valid_end).toISOString() : null,
      availableAt: row.available_at ? new Date(row.available_at).toISOString() : null,
      coverageKind: row.coverage_kind,
      productVersion: row.product_version,
      naturalKey: row.natural_key,
      quality: row.quality || {},
      coverage: row.coverage_geojson,
      createdAt: row.created_at ? new Date(row.created_at).toISOString() : null
    };
  }
}

export const environmentalRepository = new EnvironmentalRepository();
export default environmentalRepository;
