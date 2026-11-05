/**
 * CLIMORA — Milestone 4: Hazard Repository Contract
 *
 * Implements read queries and transactional persistence contracts for:
 *   - hazard_assessments
 *   - hazard_evidence_links
 *
 * Adheres strictly to database schema constraints in database/001_core_revised.sql
 * and database/002_integrity_and_roles.sql.
 * Enforces fail-closed guards to prevent unauthorized writes to protected databases.
 */

import { BaseRepository } from './baseRepository.js';

export class HazardRepository extends BaseRepository {
  constructor(deps = {}) {
    super(deps);
    this._customQuery = deps.query || (deps.db && typeof deps.db.query === 'function' ? deps.db.query.bind(deps.db) : null);
  }

  async query(sql, params = []) {
    if (this._customQuery) {
      return this._customQuery(sql, params);
    }
    return super.query(sql, params);
  }

  /**
   * Retrieves hazard assessments for a study area with optional filters.
   *
   * @param {object} options
   * @param {string | number} options.studyAreaId
   * @param {string | number} [options.spatialUnitId]
   * @param {string} [options.state]
   * @param {number} [options.limit=100]
   * @param {number} [options.offset=0]
   * @returns {Promise<Array<object>>}
   */
  async findAssessments({ studyAreaId, spatialUnitId, state, limit = 100, offset = 0 } = {}) {
    let sql = `
      SELECT
        ha.id,
        ha.study_area_id,
        ha.spatial_unit_id,
        ha.hazard_type,
        ha.valid_at,
        ha.window_start,
        ha.evidence_cutoff_at,
        ha.computed_at,
        ha.method,
        ha.method_version,
        ha.config_hash,
        ha.state,
        ha.evidence_support_score,
        ha.score_kind,
        ha.input_manifest,
        su.cell_key,
        su.cell_size_m,
        ST_AsGeoJSON(su.geom)::json AS geometry
      FROM hazard_assessments ha
      JOIN spatial_units su ON su.id = ha.spatial_unit_id
      WHERE ha.study_area_id = $1
    `;
    const params = [studyAreaId];

    if (spatialUnitId) {
      params.push(spatialUnitId);
      sql += ` AND ha.spatial_unit_id = $${params.length}`;
    }

    if (state) {
      params.push(state);
      sql += ` AND ha.state = $${params.length}`;
    }

    params.push(limit, offset);
    sql += ` ORDER BY ha.valid_at DESC, ha.id DESC LIMIT $${params.length - 1} OFFSET $${params.length}`;

    const res = await this.query(sql, params);
    return res.rows.map(this.mapRowToAssessment);
  }

  /**
   * Finds a single assessment by ID with its linked evidence.
   *
   * @param {string | number} id
   * @returns {Promise<object | null>}
   */
  async findAssessmentById(id) {
    const sql = `
      SELECT
        ha.id,
        ha.study_area_id,
        ha.spatial_unit_id,
        ha.hazard_type,
        ha.valid_at,
        ha.window_start,
        ha.evidence_cutoff_at,
        ha.computed_at,
        ha.method,
        ha.method_version,
        ha.config_hash,
        ha.state,
        ha.evidence_support_score,
        ha.score_kind,
        ha.input_manifest,
        su.cell_key,
        su.cell_size_m,
        ST_AsGeoJSON(su.geom)::json AS geometry
      FROM hazard_assessments ha
      JOIN spatial_units su ON su.id = ha.spatial_unit_id
      WHERE ha.id = $1
      LIMIT 1
    `;

    const res = await this.query(sql, [id]);
    if (res.rows.length === 0) return null;

    const assessment = this.mapRowToAssessment(res.rows[0]);
    assessment.evidenceLinks = await this.findEvidenceLinks(id);
    return assessment;
  }

  /**
   * Retrieves linked evidence for an assessment.
   *
   * @param {string | number} hazardAssessmentId
   * @returns {Promise<Array<object>>}
   */
  async findEvidenceLinks(hazardAssessmentId) {
    const sql = `
      SELECT
        id,
        hazard_assessment_id,
        observation_id,
        evidence_assessment_id,
        measurement_id,
        role,
        reason_code,
        independence_group,
        contribution
      FROM hazard_evidence_links
      WHERE hazard_assessment_id = $1
      ORDER BY id ASC
    `;

    const res = await this.query(sql, [hazardAssessmentId]);
    return res.rows.map((row) => ({
      id: String(row.id),
      hazardAssessmentId: String(row.hazard_assessment_id),
      observationId: row.observation_id ? String(row.observation_id) : null,
      evidenceAssessmentId: row.evidence_assessment_id ? String(row.evidence_assessment_id) : null,
      measurementId: row.measurement_id ? String(row.measurement_id) : null,
      role: row.role,
      reasonCode: row.reason_code,
      independenceGroup: row.independence_group,
      contribution: row.contribution !== null ? parseFloat(row.contribution) : null
    }));
  }

  /**
   * Inserts an assessment record inside an active database transaction.
   *
   * @param {import('pg').PoolClient} client Active transaction client
   * @param {object} data Assessment data
   * @returns {Promise<object>}
   */
  async insertAssessment(client, data) {
    const sql = `
      INSERT INTO hazard_assessments (
        study_area_id,
        spatial_unit_id,
        hazard_type,
        valid_at,
        window_start,
        evidence_cutoff_at,
        computed_at,
        method,
        method_version,
        config_hash,
        state,
        evidence_support_score,
        score_kind,
        input_manifest
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::jsonb
      )
      RETURNING
        id, study_area_id, spatial_unit_id, hazard_type, valid_at,
        window_start, evidence_cutoff_at, computed_at, method,
        method_version, config_hash, state, evidence_support_score,
        score_kind, input_manifest
    `;

    const params = [
      data.studyAreaId,
      data.spatialUnitId,
      data.hazardType || 'urban_flooding',
      data.validAt,
      data.windowStart,
      data.evidenceCutoffAt,
      data.computedAt || new Date().toISOString(),
      data.method,
      data.methodVersion,
      data.configHash,
      data.state,
      data.evidenceSupportScore,
      data.scoreKind,
      JSON.stringify(data.inputManifest || {})
    ];

    const res = await client.query(sql, params);
    return this.mapRowToAssessment(res.rows[0]);
  }

  /**
   * Inserts evidence links inside an active database transaction.
   *
   * @param {import('pg').PoolClient} client
   * @param {string | number} hazardAssessmentId
   * @param {Array<object>} links
   * @returns {Promise<number>} Number of inserted links
   */
  async insertEvidenceLinks(client, hazardAssessmentId, links = []) {
    if (!links || links.length === 0) return 0;

    let inserted = 0;
    for (const link of links) {
      const sql = `
        INSERT INTO hazard_evidence_links (
          hazard_assessment_id,
          observation_id,
          evidence_assessment_id,
          measurement_id,
          role,
          reason_code,
          independence_group,
          contribution
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      `;

      const params = [
        hazardAssessmentId,
        link.observationId || null,
        link.evidenceAssessmentId || null,
        link.measurementId || null,
        link.role,
        link.reasonCode,
        link.independenceGroup || null,
        link.contribution ?? null
      ];

      await client.query(sql, params);
      inserted += 1;
    }

    return inserted;
  }

  mapRowToAssessment(row) {
    return {
      id: String(row.id),
      studyAreaId: String(row.study_area_id),
      spatialUnitId: String(row.spatial_unit_id),
      cellKey: row.cell_key || null,
      cellSizeM: row.cell_size_m || 500,
      geometry: row.geometry || null,
      hazardType: row.hazard_type,
      validAt: new Date(row.valid_at).toISOString(),
      windowStart: new Date(row.window_start).toISOString(),
      evidenceCutoffAt: new Date(row.evidence_cutoff_at).toISOString(),
      computedAt: new Date(row.computed_at).toISOString(),
      method: row.method,
      methodVersion: row.method_version,
      configHash: row.config_hash,
      state: row.state,
      evidenceSupportScore: row.evidence_support_score !== null ? parseFloat(row.evidence_support_score) : null,
      scoreKind: row.score_kind,
      inputManifest: typeof row.input_manifest === 'string' ? JSON.parse(row.input_manifest) : row.input_manifest
    };
  }
}

export const hazardRepository = new HazardRepository();
export default hazardRepository;
