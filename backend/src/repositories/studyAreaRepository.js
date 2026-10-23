import { BaseRepository } from './baseRepository.js';

export class StudyAreaRepository extends BaseRepository {
  /**
   * Finds all study areas.
   *
   * @param {object} [options]
   * @param {boolean} [options.activeOnly=false]
   * @returns {Promise<Array<object>>}
   */
  async findAll({ activeOnly = false } = {}) {
    let sql = `
      SELECT
        id,
        name,
        timezone,
        active,
        configuration,
        created_at,
        ST_Area(boundary::geography) / 1e6 AS area_sq_km,
        ST_AsText(ST_Envelope(boundary)) AS bbox_wkt,
        ST_AsGeoJSON(boundary)::json AS geojson
      FROM study_areas
    `;

    const params = [];
    if (activeOnly) {
      sql += ' WHERE active = TRUE';
    }
    sql += ' ORDER BY id ASC';

    const res = await this.query(sql, params);
    return res.rows.map(this.mapRowToStudyArea);
  }

  /**
   * Finds a single study area by ID or name.
   *
   * @param {string} idOrName
   * @returns {Promise<object | null>}
   */
  async findByIdOrName(idOrName) {
    const isNumeric = /^\d+$/.test(idOrName);
    const sql = `
      SELECT
        id,
        name,
        timezone,
        active,
        configuration,
        created_at,
        ST_Area(boundary::geography) / 1e6 AS area_sq_km,
        ST_AsText(ST_Envelope(boundary)) AS bbox_wkt,
        ST_AsGeoJSON(boundary)::json AS geojson
      FROM study_areas
      WHERE ${isNumeric ? 'id = $1' : 'name = $1'}
      LIMIT 1
    `;

    const res = await this.query(sql, [idOrName]);
    if (res.rows.length === 0) return null;
    return this.mapRowToStudyArea(res.rows[0]);
  }

  /**
   * Retrieves spatial units belonging to a specific study area with bounded pagination and optional bbox filter.
   *
   * @param {string} studyAreaId
   * @param {object} options
   * @param {number} [options.limit=100]
   * @param {number} [options.offset=0]
   * @param {number[]} [options.bbox] [minLon, minLat, maxLon, maxLat]
   * @returns {Promise<Array<object>>}
   */
  async findSpatialUnits(studyAreaId, { limit = 100, offset = 0, bbox } = {}) {
    let sql = `
      SELECT
        id,
        study_area_id,
        cell_key,
        cell_size_m,
        ST_AsGeoJSON(geom)::json AS geojson
      FROM spatial_units
      WHERE study_area_id = $1
    `;
    const params = [studyAreaId];

    if (bbox && bbox.length === 4) {
      params.push(bbox[0], bbox[1], bbox[2], bbox[3]);
      sql += ` AND ST_Intersects(geom, ST_SetSRID(ST_MakeEnvelope($2, $3, $4, $5), 4326))`;
    }

    params.push(limit, offset);
    sql += ` ORDER BY id ASC LIMIT $${params.length - 1} OFFSET $${params.length}`;

    const res = await this.query(sql, params);
    return res.rows.map((row) => ({
      id: String(row.id),
      studyAreaId: String(row.study_area_id),
      cellKey: row.cell_key,
      cellSizeM: row.cell_size_m,
      geometry: row.geojson
    }));
  }

  /**
   * Counts total spatial units matching criteria for pagination.
   *
   * @param {string} studyAreaId
   * @param {object} [options]
   * @param {number[]} [options.bbox]
   * @returns {Promise<number>}
   */
  async countSpatialUnits(studyAreaId, { bbox } = {}) {
    let sql = `SELECT COUNT(*) AS total FROM spatial_units WHERE study_area_id = $1`;
    const params = [studyAreaId];

    if (bbox && bbox.length === 4) {
      params.push(bbox[0], bbox[1], bbox[2], bbox[3]);
      sql += ` AND ST_Intersects(geom, ST_SetSRID(ST_MakeEnvelope($2, $3, $4, $5), 4326))`;
    }

    const res = await this.query(sql, params);
    return parseInt(res.rows[0]?.total || '0', 10);
  }

  mapRowToStudyArea(row) {
    return {
      id: String(row.id),
      name: row.name,
      timezone: row.timezone,
      active: row.active,
      configuration: row.configuration,
      areaSqKm: parseFloat(row.area_sq_km),
      bboxWkt: row.bbox_wkt,
      geometry: row.geojson,
      createdAt: row.created_at ? new Date(row.created_at).toISOString() : null
    };
  }
}

export const studyAreaRepository = new StudyAreaRepository();
export default studyAreaRepository;
