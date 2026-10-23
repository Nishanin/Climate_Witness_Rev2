-- Climate Witness — Migration 002: Referential Integrity Hardening & Least-Privilege Role
-- Applies on top of 001_core_revised.sql.
-- Enforces:
-- 1. Study-area consistency: hazard_assessments & observations spatial units must match declared study_area_id.
-- 2. Evidence-link consistency: hazard_evidence_links must pin an evidence_assessment that evaluates the linked observation.
-- 3. Fail-closed spatial assignment: observations outside configured spatial units are rejected (trigger + NOT NULL).
-- 4. Dedicated application role: cw_app with least-privilege DML; strictly preserves append-only invariants.

BEGIN;

-- ============================================================================
-- 1. STUDY-AREA CONSISTENCY
-- ============================================================================
-- Ensure spatial_units has a composite unique key on (study_area_id, id).
-- This enables composite foreign keys from dependent tables to guarantee that
-- any referenced spatial unit strictly belongs to the referenced study area.

ALTER TABLE spatial_units
  DROP CONSTRAINT IF EXISTS spatial_units_study_area_id_id_uk CASCADE;

ALTER TABLE spatial_units
  ADD CONSTRAINT spatial_units_study_area_id_id_uk UNIQUE (study_area_id, id);

-- Enforce on hazard_assessments: (study_area_id, spatial_unit_id) -> spatial_units(study_area_id, id)
ALTER TABLE hazard_assessments
  DROP CONSTRAINT IF EXISTS hazard_assessments_study_area_spatial_unit_fk CASCADE;

ALTER TABLE hazard_assessments
  ADD CONSTRAINT hazard_assessments_study_area_spatial_unit_fk
  FOREIGN KEY (study_area_id, spatial_unit_id)
  REFERENCES spatial_units(study_area_id, id)
  ON DELETE RESTRICT;

-- Enforce on observations: (study_area_id, spatial_unit_id) -> spatial_units(study_area_id, id)
ALTER TABLE observations
  DROP CONSTRAINT IF EXISTS observations_study_area_spatial_unit_fk CASCADE;

ALTER TABLE observations
  ADD CONSTRAINT observations_study_area_spatial_unit_fk
  FOREIGN KEY (study_area_id, spatial_unit_id)
  REFERENCES spatial_units(study_area_id, id)
  ON DELETE RESTRICT;


-- ============================================================================
-- 2. EVIDENCE-LINK CONSISTENCY
-- ============================================================================
-- Ensure evidence_assessments has a composite unique key on (observation_id, id).
-- Then hazard_evidence_links can enforce that when linking an observation and
-- an evidence_assessment, the assessment actually belongs to that exact observation.

ALTER TABLE evidence_assessments
  DROP CONSTRAINT IF EXISTS evidence_assessments_observation_id_id_uk CASCADE;

ALTER TABLE evidence_assessments
  ADD CONSTRAINT evidence_assessments_observation_id_id_uk UNIQUE (observation_id, id);

ALTER TABLE hazard_evidence_links
  DROP CONSTRAINT IF EXISTS hazard_evidence_links_obs_evidence_assessment_fk CASCADE;

ALTER TABLE hazard_evidence_links
  ADD CONSTRAINT hazard_evidence_links_obs_evidence_assessment_fk
  FOREIGN KEY (observation_id, evidence_assessment_id)
  REFERENCES evidence_assessments(observation_id, id)
  ON DELETE RESTRICT;


-- ============================================================================
-- 3. FAIL-CLOSED SPATIAL ASSIGNMENT
-- ============================================================================
-- Update observations_before_insert() trigger function to:
-- (a) Validate that the point is covered by the study area boundary.
-- (b) Assign the matching spatial unit (deterministic on cell edges).
-- (c) FAIL-CLOSED: if the coordinates fall inside the study area but NOT inside
--     any configured spatial unit, abort immediately with check_violation.

CREATE OR REPLACE FUNCTION observations_before_insert() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- 1. Study area boundary containment check
  IF NOT EXISTS (SELECT 1 FROM study_areas s
                 WHERE s.id = NEW.study_area_id AND ST_Covers(s.boundary::geography, NEW.location)) THEN
    RAISE EXCEPTION 'location outside study area %', NEW.study_area_id USING ERRCODE = 'check_violation';
  END IF;

  -- 2. Live available_at default
  IF NEW.available_at IS NULL AND NEW.data_origin = 'live' THEN
    NEW.available_at := NEW.received_at;           -- live rows only; fixtures/historical MUST set it explicitly
  END IF;

  -- 3. Match spatial unit (lowest id determinism on shared edges)
  SELECT u.id INTO NEW.spatial_unit_id FROM spatial_units u
   WHERE u.study_area_id = NEW.study_area_id AND ST_Covers(u.geom, NEW.location::geometry)
   ORDER BY u.id LIMIT 1;

  -- 4. Fail-closed: do not silently accept unassigned grid locations
  IF NEW.spatial_unit_id IS NULL THEN
    RAISE EXCEPTION 'location within study area % does not fall inside any configured spatial unit', NEW.study_area_id
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END $$;

-- Enforce NOT NULL at table column level as defense-in-depth
ALTER TABLE observations
  ALTER COLUMN spatial_unit_id SET NOT NULL;


-- ============================================================================
-- 4. LEAST-PRIVILEGE APPLICATION ROLE (cw_app)
-- ============================================================================
-- Create dedicated application role without administrative privileges
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cw_app') THEN
    CREATE ROLE cw_app WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
END $$;

-- Schema usage
GRANT USAGE ON SCHEMA public TO cw_app;

-- Reference data (read-only for app)
GRANT SELECT ON study_areas TO cw_app;
GRANT SELECT ON spatial_units TO cw_app;
GRANT SELECT, INSERT ON data_sources TO cw_app;

-- Observations: SELECT, INSERT, and restricted column-level UPDATE for redaction only
-- Note: DELETE is NOT granted. UPDATE is only permitted on description, properties, redacted_at.
GRANT SELECT, INSERT ON observations TO cw_app;
GRANT UPDATE (description, properties, redacted_at) ON observations TO cw_app;

-- Evidence assessments: append-only (SELECT, INSERT). No UPDATE, no DELETE.
GRANT SELECT, INSERT ON evidence_assessments TO cw_app;

-- Environmental measurements: append-only (SELECT, INSERT). No UPDATE, no DELETE.
GRANT SELECT, INSERT ON environmental_measurements TO cw_app;

-- Ingestion runs: operational state tracking (SELECT, INSERT, UPDATE). No DELETE.
GRANT SELECT, INSERT, UPDATE ON ingestion_runs TO cw_app;

-- Hazard assessments & links: append-only (SELECT, INSERT). No UPDATE, no DELETE.
GRANT SELECT, INSERT ON hazard_assessments TO cw_app;
GRANT SELECT, INSERT ON hazard_evidence_links TO cw_app;

-- Replay & Evaluation
GRANT SELECT ON replay_events TO cw_app;
GRANT SELECT ON reference_labels TO cw_app;
GRANT SELECT, INSERT, UPDATE ON evaluation_runs TO cw_app;
GRANT SELECT, INSERT ON evaluation_metrics TO cw_app;

-- Views, sequences, and functions
GRANT SELECT ON observation_latest_assessment TO cw_app;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO cw_app;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO cw_app;

COMMIT;
