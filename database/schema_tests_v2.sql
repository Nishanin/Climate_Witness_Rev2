-- Climate Witness — Regression & Hardening Test Suite (schema_tests_v2.sql)
-- Validates Migration 002:
-- 1. Study-area consistency on hazard_assessments (cross-study-area rejection)
-- 2. Evidence-link consistency on hazard_evidence_links (cross-observation rejection)
-- 3. Fail-closed spatial assignment (void within study area rejected)
-- 4. Role restrictions for cw_app (prohibited DDL, DELETEs, and non-redaction UPDATEs)
-- 5. Legitimate application operations permitted for cw_app

\set ON_ERROR_STOP on
SET client_min_messages = notice;

CREATE OR REPLACE FUNCTION pg_temp.expect_fail(label text, stmt text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE failed boolean := false;
BEGIN
  BEGIN EXECUTE stmt; EXCEPTION WHEN OTHERS THEN failed := true; END;
  IF NOT failed THEN RAISE EXCEPTION 'FAIL: % (statement unexpectedly succeeded)', label; END IF;
  RAISE NOTICE 'PASS: %', label;
END $$;

CREATE OR REPLACE FUNCTION pg_temp.expect_eq(label text, got bigint, want bigint) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF got IS DISTINCT FROM want THEN RAISE EXCEPTION 'FAIL: % (got %, want %)', label, got, want; END IF;
  RAISE NOTICE 'PASS: %', label;
END $$;

-- ============================================================================
-- SETUP FIXTURES FOR HARDENING TESTS
-- ============================================================================

-- Create two distinct study areas to test cross-table isolation
INSERT INTO study_areas(name, boundary) VALUES
  ('study-area-alpha', ST_Multi(ST_GeomFromText('POLYGON((73.80 18.40, 73.85 18.40, 73.85 18.45, 73.80 18.45, 73.80 18.40))', 4326))),
  ('study-area-beta',  ST_Multi(ST_GeomFromText('POLYGON((73.85 18.45, 73.90 18.45, 73.90 18.50, 73.85 18.50, 73.85 18.45))', 4326)));

-- Spatial units:
-- Cell in Alpha (study_area_id resolved dynamically)
INSERT INTO spatial_units(study_area_id, cell_key, cell_size_m, geom)
VALUES
  ((SELECT id FROM study_areas WHERE name = 'study-area-alpha'), 'alpha-cell-1', 5000, ST_MakeEnvelope(73.80, 18.40, 73.85, 18.45, 4326)),
  ((SELECT id FROM study_areas WHERE name = 'study-area-beta'),  'beta-cell-1',  5000, ST_MakeEnvelope(73.85, 18.45, 73.90, 18.50, 4326));

-- Data sources
INSERT INTO data_sources(name, source_type, data_origin) VALUES
  ('hardening-source-live', 'citizen', 'live'),
  ('hardening-source-fixture', 'manual', 'fixture');


-- ============================================================================
-- 1. STUDY-AREA CONSISTENCY TESTS
-- ============================================================================

-- A hazard assessment combining Study Area Alpha with a spatial unit from Study Area Beta MUST FAIL
SELECT pg_temp.expect_fail('hazard assessment with mismatched study_area_id and spatial_unit_id rejected',
  $$INSERT INTO hazard_assessments(study_area_id, spatial_unit_id, hazard_type, valid_at, window_start, evidence_cutoff_at, method, method_version, config_hash, state, input_manifest)
    VALUES ((SELECT id FROM study_areas WHERE name = 'study-area-alpha'),
            (SELECT id FROM spatial_units WHERE cell_key = 'beta-cell-1'),
            'urban_flooding', '2026-10-21T10:00:00Z', '2026-10-21T09:00:00Z', '2026-10-21T10:00:00Z', 'B0_env_baseline', '0.1.0', 'cfg_mismatch', 'insufficient_evidence', '{}')$$);

-- Valid hazard assessment matching study area Alpha with spatial unit Alpha MUST SUCCEED
INSERT INTO hazard_assessments(study_area_id, spatial_unit_id, hazard_type, valid_at, window_start, evidence_cutoff_at, method, method_version, config_hash, state, input_manifest)
VALUES ((SELECT id FROM study_areas WHERE name = 'study-area-alpha'),
        (SELECT id FROM spatial_units WHERE cell_key = 'alpha-cell-1'),
        'urban_flooding', '2026-10-21T10:00:00Z', '2026-10-21T09:00:00Z', '2026-10-21T10:00:00Z', 'B0_env_baseline', '0.1.0', 'cfg_match', 'insufficient_evidence', '{}');

SELECT pg_temp.expect_eq('valid matching hazard assessment created',
  (SELECT count(*) FROM hazard_assessments WHERE config_hash = 'cfg_match'), 1);


-- ============================================================================
-- 2. EVIDENCE-LINK CONSISTENCY TESTS
-- ============================================================================

-- Create two observations in study area Alpha
INSERT INTO observations(source_id, study_area_id, data_origin, observation_type, observed_at, location, location_method, reporter_ref, idempotency_key, request_hash)
VALUES
  ((SELECT id FROM data_sources WHERE name = 'hardening-source-live'),
   (SELECT id FROM study_areas WHERE name = 'study-area-alpha'),
   'live', 'flood_report', NOW() - INTERVAL '2 minutes', ST_GeogFromText('POINT(73.82 18.42)'), 'gps', 'rep_A', 'k_obs1', 'hash_obs1'),
  ((SELECT id FROM data_sources WHERE name = 'hardening-source-live'),
   (SELECT id FROM study_areas WHERE name = 'study-area-alpha'),
   'live', 'flood_report', NOW() - INTERVAL '1 minute',  ST_GeogFromText('POINT(73.83 18.43)'), 'gps', 'rep_B', 'k_obs2', 'hash_obs2');

-- Create assessment 1 evaluating observation 1
INSERT INTO evidence_assessments(observation_id, seq, policy_version, evidence_cutoff_at, validity_status)
VALUES ((SELECT id FROM observations WHERE idempotency_key = 'k_obs1'), 1, '0.1.0', NOW(), 'passed_structural_checks');

-- Create assessment 2 evaluating observation 2
INSERT INTO evidence_assessments(observation_id, seq, policy_version, evidence_cutoff_at, validity_status)
VALUES ((SELECT id FROM observations WHERE idempotency_key = 'k_obs2'), 1, '0.1.0', NOW(), 'passed_structural_checks');

-- Attempt to link Observation 1 with Assessment 2 (which belongs to Observation 2) MUST FAIL
SELECT pg_temp.expect_fail('hazard evidence link with cross-observation assessment rejected',
  $$INSERT INTO hazard_evidence_links(hazard_assessment_id, observation_id, evidence_assessment_id, role, reason_code)
    VALUES ((SELECT id FROM hazard_assessments WHERE config_hash = 'cfg_match'),
            (SELECT id FROM observations WHERE idempotency_key = 'k_obs1'),
            (SELECT id FROM evidence_assessments WHERE observation_id = (SELECT id FROM observations WHERE idempotency_key = 'k_obs2')),
            'supporting', 'TEST_CROSS_OBS_LINK')$$);

-- Valid link: Observation 1 with Assessment 1 (belongs to Observation 1) MUST SUCCEED
INSERT INTO hazard_evidence_links(hazard_assessment_id, observation_id, evidence_assessment_id, role, reason_code)
VALUES ((SELECT id FROM hazard_assessments WHERE config_hash = 'cfg_match'),
        (SELECT id FROM observations WHERE idempotency_key = 'k_obs1'),
        (SELECT id FROM evidence_assessments WHERE observation_id = (SELECT id FROM observations WHERE idempotency_key = 'k_obs1')),
        'supporting', 'VALID_OBS1_LINK');

SELECT pg_temp.expect_eq('valid consistent evidence link created',
  (SELECT count(*) FROM hazard_evidence_links WHERE reason_code = 'VALID_OBS1_LINK'), 1);


-- ============================================================================
-- 3. FAIL-CLOSED SPATIAL ASSIGNMENT TESTS
-- ============================================================================

-- Create a study area with an intentional uncovered void
-- Study area Gamma is 10 km x 10 km: [73.70 18.30 to 73.80 18.40]
INSERT INTO study_areas(name, boundary) VALUES
  ('study-area-gamma', ST_Multi(ST_GeomFromText('POLYGON((73.70 18.30, 73.80 18.30, 73.80 18.40, 73.70 18.40, 73.70 18.30))', 4326)));

-- Configure spatial units for ONLY the western half: [73.70 18.30 to 73.75 18.40]
-- The eastern half [73.75 18.30 to 73.80 18.40] is within the study area but has NO spatial units
INSERT INTO spatial_units(study_area_id, cell_key, cell_size_m, geom)
VALUES ((SELECT id FROM study_areas WHERE name = 'study-area-gamma'), 'gamma-cell-west', 5000, ST_MakeEnvelope(73.70, 18.30, 73.75, 18.40, 4326));

-- Submitting a point inside Gamma's UNCOVERED eastern half (POINT(73.78 18.35)) MUST BE REJECTED (Fail-closed)
SELECT pg_temp.expect_fail('observation inside study area but outside configured spatial units rejected',
  $$INSERT INTO observations(source_id, study_area_id, data_origin, observation_type, observed_at, location, location_method, reporter_ref, idempotency_key, request_hash)
    VALUES ((SELECT id FROM data_sources WHERE name = 'hardening-source-live'),
            (SELECT id FROM study_areas WHERE name = 'study-area-gamma'),
            'live', 'flood_report', NOW(), ST_GeogFromText('POINT(73.78 18.35)'), 'gps', 'rep_gap', 'k_gap', 'hash_gap')$$);

-- Submitting a point inside Gamma's COVERED western half (POINT(73.72 18.35)) MUST SUCCEED
INSERT INTO observations(source_id, study_area_id, data_origin, observation_type, observed_at, location, location_method, reporter_ref, idempotency_key, request_hash)
VALUES ((SELECT id FROM data_sources WHERE name = 'hardening-source-live'),
        (SELECT id FROM study_areas WHERE name = 'study-area-gamma'),
        'live', 'flood_report', NOW(), ST_GeogFromText('POINT(73.72 18.35)'), 'gps', 'rep_cov', 'k_cov', 'hash_cov');

SELECT pg_temp.expect_eq('valid observation in covered cell assigned correctly',
  (SELECT count(*) FROM observations WHERE idempotency_key = 'k_cov'), 1);


-- ============================================================================
-- 4. LEAST-PRIVILEGE APPLICATION ROLE (cw_app) RESTRICTION TESTS
-- ============================================================================

-- Switch role to cw_app to test security boundaries
SET ROLE cw_app;

-- 4.1 Prohibited DELETE operations on evidence & assessments
SELECT pg_temp.expect_fail('cw_app: DELETE observations rejected',
  $$DELETE FROM observations WHERE idempotency_key = 'k_obs1'$$);

SELECT pg_temp.expect_fail('cw_app: DELETE evidence_assessments rejected',
  $$DELETE FROM evidence_assessments WHERE id = (SELECT min(id) FROM evidence_assessments)$$);

SELECT pg_temp.expect_fail('cw_app: DELETE hazard_assessments rejected',
  $$DELETE FROM hazard_assessments WHERE config_hash = 'cfg_match'$$);

SELECT pg_temp.expect_fail('cw_app: DELETE hazard_evidence_links rejected',
  $$DELETE FROM hazard_evidence_links WHERE reason_code = 'VALID_OBS1_LINK'$$);

-- 4.2 Prohibited non-redaction UPDATE operations
SELECT pg_temp.expect_fail('cw_app: UPDATE observations location rejected',
  $$UPDATE observations SET location = ST_GeogFromText('POINT(73.81 18.41)') WHERE idempotency_key = 'k_obs1'$$);

SELECT pg_temp.expect_fail('cw_app: UPDATE observations observed_at rejected',
  $$UPDATE observations SET observed_at = NOW() WHERE idempotency_key = 'k_obs1'$$);

SELECT pg_temp.expect_fail('cw_app: UPDATE evidence_assessments rejected',
  $$UPDATE evidence_assessments SET policy_version = '9.9.9' WHERE id = (SELECT min(id) FROM evidence_assessments)$$);

SELECT pg_temp.expect_fail('cw_app: UPDATE hazard_assessments rejected',
  $$UPDATE hazard_assessments SET state = 'corroborated' WHERE config_hash = 'cfg_match'$$);

SELECT pg_temp.expect_fail('cw_app: UPDATE hazard_evidence_links rejected',
  $$UPDATE hazard_evidence_links SET reason_code = 'HACKED' WHERE reason_code = 'VALID_OBS1_LINK'$$);

-- 4.3 Prohibited DDL operations
SELECT pg_temp.expect_fail('cw_app: DROP TABLE rejected',
  $$DROP TABLE study_areas$$);

SELECT pg_temp.expect_fail('cw_app: ALTER TABLE rejected',
  $$ALTER TABLE observations ADD COLUMN hack text$$);


-- ============================================================================
-- 5. LEGITIMATE APPLICATION OPERATIONS PERMITTED FOR cw_app
-- ============================================================================

-- 5.1 SELECT reference data
SELECT pg_temp.expect_eq('cw_app: SELECT study_areas permitted',
  (SELECT count(*) FROM study_areas WHERE name IN ('study-area-alpha', 'study-area-beta', 'study-area-gamma')), 3);

SELECT pg_temp.expect_eq('cw_app: SELECT spatial_units permitted',
  (SELECT count(*) FROM spatial_units WHERE cell_key IN ('alpha-cell-1', 'beta-cell-1', 'gamma-cell-west')), 3);

-- 5.2 INSERT new observation as cw_app
INSERT INTO observations(source_id, study_area_id, data_origin, observation_type, observed_at, location, location_method, reporter_ref, idempotency_key, request_hash)
VALUES ((SELECT id FROM data_sources WHERE name = 'hardening-source-live'),
        (SELECT id FROM study_areas WHERE name = 'study-area-alpha'),
        'live', 'flood_report', NOW() - INTERVAL '30 seconds', ST_GeogFromText('POINT(73.84 18.44)'), 'gps', 'rep_app', 'k_app_1', 'hash_app_1');

SELECT pg_temp.expect_eq('cw_app: INSERT observation permitted',
  (SELECT count(*) FROM observations WHERE idempotency_key = 'k_app_1'), 1);

-- 5.3 Allowed redaction UPDATE on observations (description, properties, redacted_at)
UPDATE observations
   SET description = 'Redacted for privacy',
       redacted_at = NOW()
 WHERE idempotency_key = 'k_app_1';

SELECT pg_temp.expect_eq('cw_app: redaction UPDATE permitted',
  (SELECT count(*) FROM observations WHERE idempotency_key = 'k_app_1' AND redacted_at IS NOT NULL), 1);

-- 5.4 INSERT new evidence assessment as cw_app
INSERT INTO evidence_assessments(observation_id, seq, policy_version, evidence_cutoff_at, validity_status, flags)
VALUES ((SELECT id FROM observations WHERE idempotency_key = 'k_app_1'), 1, '0.1.0', NOW(), 'passed_structural_checks', '{}');

SELECT pg_temp.expect_eq('cw_app: INSERT evidence_assessment permitted',
  (SELECT count(*) FROM evidence_assessments WHERE observation_id = (SELECT id FROM observations WHERE idempotency_key = 'k_app_1')), 1);

-- 5.5 INSERT new environmental measurement as cw_app
INSERT INTO environmental_measurements(source_id, data_origin, variable, value, unit, valid_start, valid_end, available_at, coverage, coverage_kind, product_version, natural_key)
VALUES ((SELECT id FROM data_sources WHERE name = 'hardening-source-live'),
        'live', 'rain_rate', 18.5, 'mm/h', NOW() - INTERVAL '1 hour', NOW() - INTERVAL '30 minutes', NOW() - INTERVAL '20 minutes',
        ST_MakeEnvelope(73.80, 18.40, 73.85, 18.45, 4326), 'grid_cell', 'IMERG-V07B-Early', 'live_imerg_cell_1');

SELECT pg_temp.expect_eq('cw_app: INSERT environmental_measurement permitted',
  (SELECT count(*) FROM environmental_measurements WHERE natural_key = 'live_imerg_cell_1'), 1);

-- 5.6 INSERT and UPDATE ingestion_runs as cw_app
INSERT INTO ingestion_runs(source_id, status) VALUES ((SELECT id FROM data_sources WHERE name = 'hardening-source-live'), 'running');

UPDATE ingestion_runs SET status = 'succeeded', records_inserted = 1
 WHERE source_id = (SELECT id FROM data_sources WHERE name = 'hardening-source-live') AND status = 'running';

SELECT pg_temp.expect_eq('cw_app: operational UPDATE ingestion_runs permitted',
  (SELECT count(*) FROM ingestion_runs WHERE status = 'succeeded' AND source_id = (SELECT id FROM data_sources WHERE name = 'hardening-source-live')), 1);

-- Reset role back to administrative connection
RESET ROLE;

SELECT 'ALL SCHEMA V2 HARDENING TESTS PASSED' AS result;
