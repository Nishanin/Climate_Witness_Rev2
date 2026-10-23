-- Climate Witness — REVISED core schema (review output, PostgreSQL 16 + PostGIS 3.4)
-- Replaces DATABASE_DESIGN.md §4 / migrations 001-005 for the MVP. Forecast and media tables are
-- intentionally NOT included (cut from MVP). Not yet in production, so this is a rewrite of 001, not an ALTER.
-- Changes vs the proposal are tagged  -- [CHG: reason]
BEGIN;
CREATE EXTENSION IF NOT EXISTS postgis;

-- ---------------------------------------------------------------- reference data
CREATE TABLE study_areas (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  boundary GEOMETRY(MULTIPOLYGON,4326) NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  active BOOLEAN NOT NULL DEFAULT TRUE,
  configuration JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (NOT ST_IsEmpty(boundary)),
  CHECK (ST_IsValid(boundary)),
  -- [CHG: a world-sized polygon passed the original checks]
  CHECK (ST_Area(boundary::geography) BETWEEN 1e6 AND 2e9)   -- 1 km2 .. 2000 km2
);
CREATE INDEX study_areas_boundary_gix ON study_areas USING GIST(boundary);

-- [CHG: the hazard spatial unit was undecided; everything downstream depends on it]
CREATE TABLE spatial_units (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  study_area_id BIGINT NOT NULL REFERENCES study_areas(id) ON DELETE RESTRICT,
  cell_key TEXT NOT NULL,
  cell_size_m INTEGER NOT NULL CHECK (cell_size_m > 0),
  geom GEOMETRY(POLYGON,4326) NOT NULL,
  UNIQUE (study_area_id, cell_key)
);
CREATE INDEX spatial_units_geom_gix ON spatial_units USING GIST(geom);

CREATE TABLE data_sources (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name TEXT NOT NULL,
  source_type TEXT NOT NULL CHECK (source_type IN
    ('citizen','sensor','weather_api','satellite','official','historical','manual')),
  -- [CHG: frontend needs live/historical/simulated labels; DB had nowhere to store it]
  data_origin TEXT NOT NULL CHECK (data_origin IN ('live','historical','synthetic','fixture')),
  provider TEXT NOT NULL DEFAULT 'none',          -- [CHG: NULL provider let duplicate sources through]
  license TEXT, attribution TEXT, terms_url TEXT, -- [CHG: described in prose, missing from SQL]
  expected_interval INTERVAL,                     -- [CHG: needed to derive healthy/stale/not_configured]
  stale_after INTERVAL,
  nominal_latency INTERVAL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (name, source_type, provider, data_origin)
);

-- ---------------------------------------------------------------- observations (ground reports)
CREATE TABLE observations (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  source_id BIGINT NOT NULL REFERENCES data_sources(id) ON DELETE RESTRICT,      -- [CHG: NOT NULL]
  study_area_id BIGINT NOT NULL REFERENCES study_areas(id) ON DELETE RESTRICT,   -- [CHG: NOT NULL]
  spatial_unit_id BIGINT REFERENCES spatial_units(id) ON DELETE RESTRICT,        -- set by trigger
  data_origin TEXT NOT NULL CHECK (data_origin IN ('live','historical','synthetic','fixture')),
  -- [CHG: rainfall lives in environmental_measurements only; image_evidence belongs to media (cut)]
  observation_type TEXT NOT NULL CHECK (observation_type IN
    ('flood_report','water_level','road_condition','other')),
  description TEXT CHECK (description IS NULL OR length(description) <= 2000),
  reported_severity TEXT CHECK (reported_severity IN ('unknown','low','moderate','high','critical')),
  observed_at TIMESTAMPTZ NOT NULL,                -- event time (client-claimed for citizens)
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),  -- platform receipt time
  -- [CHG: replay cutoff. received_at DEFAULT NOW() made a 2019 fixture "arrive" today, so
  --  as-of replay returned 0 rows. available_at is when the platform could have known it.]
  available_at TIMESTAMPTZ NOT NULL,
  location GEOGRAPHY(POINT,4326) NOT NULL,
  location_accuracy_m REAL CHECK (location_accuracy_m IS NULL OR location_accuracy_m >= 0), -- [CHG: UI shows it]
  location_method TEXT NOT NULL CHECK (location_method IN ('gps','pin_drop','geocoded','fixture')),
  reporter_ref TEXT,          -- [CHG: pseudonymous HMAC of session/device token; needed for independence + idempotency scope]
  properties JSONB NOT NULL DEFAULT '{}'::jsonb,
  external_record_id TEXT,
  request_hash TEXT,          -- [CHG: sha256 of canonical normalized payload; enables same-key/different-payload => 409]
  idempotency_key TEXT,
  redacted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (observed_at <= received_at + INTERVAL '5 minutes'),               -- [CHG: 2099 was accepted]
  CHECK (observed_at <= available_at + INTERVAL '5 minutes'),
  -- [CHG: every row must carry at least one de-duplication key; NULLs bypassed both UNIQUEs]
  CHECK (idempotency_key IS NOT NULL OR external_record_id IS NOT NULL),
  CHECK (idempotency_key IS NULL OR request_hash IS NOT NULL)
);
CREATE INDEX observations_location_gix ON observations USING GIST(location);
CREATE INDEX observations_observed_idx ON observations(observed_at DESC, id DESC);
CREATE INDEX observations_available_idx ON observations(available_at, id);   -- as-of / change-feed cursor
CREATE INDEX observations_unit_time_idx ON observations(spatial_unit_id, observed_at DESC);
CREATE UNIQUE INDEX observations_external_uidx
  ON observations(source_id, external_record_id) WHERE external_record_id IS NOT NULL;
CREATE UNIQUE INDEX observations_idem_uidx
  ON observations(source_id, COALESCE(reporter_ref,''), idempotency_key) WHERE idempotency_key IS NOT NULL;

-- Defense in depth: validators can miss. PostGIS COERCES lat=95 to 90 with a NOTICE instead of failing,
-- and a lon/lat swap is a perfectly valid point, so only a containment check catches both.
CREATE FUNCTION observations_before_insert() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM study_areas s
                 WHERE s.id = NEW.study_area_id AND ST_Covers(s.boundary::geography, NEW.location)) THEN
    RAISE EXCEPTION 'location outside study area %', NEW.study_area_id USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.available_at IS NULL AND NEW.data_origin = 'live' THEN
    NEW.available_at := NEW.received_at;           -- live rows only; fixtures/historical MUST set it explicitly
  END IF;
  SELECT u.id INTO NEW.spatial_unit_id FROM spatial_units u
   WHERE u.study_area_id = NEW.study_area_id AND ST_Covers(u.geom, NEW.location::geometry)
   ORDER BY u.id LIMIT 1;                           -- deterministic on cell edges
  RETURN NEW;
END $$;
CREATE TRIGGER observations_bi BEFORE INSERT ON observations
  FOR EACH ROW EXECUTE FUNCTION observations_before_insert();

-- Immutable except redaction. [CHG: the proposal says "immutable" but UPDATE/DELETE both succeeded]
CREATE FUNCTION observations_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'observations are append-only; use redaction'; END IF;
  IF (to_jsonb(NEW) - 'description' - 'properties' - 'redacted_at')
     IS DISTINCT FROM (to_jsonb(OLD) - 'description' - 'properties' - 'redacted_at') THEN
    RAISE EXCEPTION 'observations are append-only; only description/properties/redacted_at may change (redaction)';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER observations_guard_t BEFORE UPDATE OR DELETE ON observations
  FOR EACH ROW EXECUTE FUNCTION observations_guard();

-- ---------------------------------------------------------------- environmental data
CREATE TABLE environmental_measurements (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  source_id BIGINT NOT NULL REFERENCES data_sources(id) ON DELETE RESTRICT,
  data_origin TEXT NOT NULL CHECK (data_origin IN ('live','historical','synthetic','fixture')),
  variable TEXT NOT NULL CHECK (variable IN ('rain_rate','rain_accum','water_level')),
  value DOUBLE PRECISION NOT NULL CHECK (variable = 'water_level' OR value >= 0),
  unit TEXT NOT NULL,
  valid_start TIMESTAMPTZ NOT NULL,
  valid_end TIMESTAMPTZ NOT NULL,                    -- accumulation interval is mandatory, not optional
  available_at TIMESTAMPTZ NOT NULL,                 -- provider publication time (or valid_end + nominal latency for archives)
  coverage GEOMETRY(GEOMETRY,4326) NOT NULL,         -- gauge point, grid-cell polygon, or area
  coverage_kind TEXT NOT NULL CHECK (coverage_kind IN ('point','grid_cell','area')),
  product_version TEXT NOT NULL,                     -- e.g. 'IMERG-V07B-Early' vs '-Final': different available_at
  natural_key TEXT NOT NULL,                         -- deterministic: product|variable|coverage id|valid_start/valid_end
  quality JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (valid_end > valid_start),
  CHECK (available_at >= valid_end),                 -- cannot be published before the interval ends
  UNIQUE (source_id, natural_key)
);
CREATE INDEX envm_var_time_idx ON environmental_measurements(variable, valid_end DESC);
CREATE INDEX envm_avail_idx ON environmental_measurements(available_at);
CREATE INDEX envm_coverage_gix ON environmental_measurements USING GIST(coverage);

CREATE TABLE ingestion_runs (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  source_id BIGINT NOT NULL REFERENCES data_sources(id) ON DELETE RESTRICT,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  heartbeat_at TIMESTAMPTZ,                          -- [CHG: crashed runs stayed 'running' forever]
  finished_at TIMESTAMPTZ,
  status TEXT NOT NULL CHECK (status IN ('running','succeeded','partial','failed','abandoned')),
  requested_from TIMESTAMPTZ,
  requested_to TIMESTAMPTZ,
  requested_area GEOMETRY(GEOMETRY,4326),            -- [CHG: prose lists "window/area", SQL had window only]
  records_fetched INTEGER NOT NULL DEFAULT 0 CHECK (records_fetched >= 0),
  records_inserted INTEGER NOT NULL DEFAULT 0 CHECK (records_inserted >= 0),
  records_skipped INTEGER NOT NULL DEFAULT 0 CHECK (records_skipped >= 0),
  error_code TEXT,
  error_message TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  CHECK (requested_to IS NULL OR requested_from IS NULL OR requested_to >= requested_from),
  CHECK (finished_at IS NULL OR finished_at >= started_at)
);
CREATE INDEX ingestion_runs_source_started_idx ON ingestion_runs(source_id, started_at DESC);
-- [CHG: "prevent overlap" (BACKEND §8) had no DB enforcement]
CREATE UNIQUE INDEX ingestion_runs_one_running_per_source ON ingestion_runs(source_id) WHERE status = 'running';

-- ---------------------------------------------------------------- evidence assessments (moved up from 004)
-- [CHG: P0 API returns assessmentStatus; the table cannot be three migrations later]
CREATE TABLE evidence_assessments (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  observation_id BIGINT NOT NULL REFERENCES observations(id) ON DELETE RESTRICT,
  seq INTEGER NOT NULL CHECK (seq >= 1),            -- row sequence ("append new versions")
  policy_version TEXT NOT NULL,                      -- rule-set version (API's "assessmentVersion": "0.1.0")
  assessed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  evidence_cutoff_at TIMESTAMPTZ NOT NULL,           -- what the checks could see
  -- [CHG: 'stale' removed (freshness is relative to each hazard computation, ASSESSMENT §3);
  --  'suspected_duplicate' moved to flags: validity and duplication are orthogonal]
  validity_status TEXT NOT NULL CHECK (validity_status IN ('passed_structural_checks','needs_review','rejected')),
  flags TEXT[] NOT NULL DEFAULT '{}',
  duplicate_of_observation_id BIGINT REFERENCES observations(id) ON DELETE RESTRICT,
  checks JSONB NOT NULL DEFAULT '{}'::jsonb,
  reason_codes TEXT[] NOT NULL DEFAULT '{}',
  quality_score REAL CHECK (quality_score IS NULL OR quality_score BETWEEN 0 AND 1),
  UNIQUE (observation_id, seq),
  UNIQUE (observation_id, policy_version, evidence_cutoff_at),
  CHECK (duplicate_of_observation_id IS NULL OR duplicate_of_observation_id <> observation_id)
);
CREATE VIEW observation_latest_assessment AS
  SELECT DISTINCT ON (observation_id) * FROM evidence_assessments ORDER BY observation_id, seq DESC;

-- ---------------------------------------------------------------- hazard assessments
CREATE TABLE hazard_assessments (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  study_area_id BIGINT NOT NULL REFERENCES study_areas(id) ON DELETE RESTRICT,
  spatial_unit_id BIGINT NOT NULL REFERENCES spatial_units(id) ON DELETE RESTRICT,
  hazard_type TEXT NOT NULL CHECK (hazard_type = 'urban_flooding'),
  valid_at TIMESTAMPTZ NOT NULL,
  window_start TIMESTAMPTZ NOT NULL,
  evidence_cutoff_at TIMESTAMPTZ NOT NULL,           -- as-of time for replay; = computed_at for live
  computed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  method TEXT NOT NULL CHECK (method IN ('B0_env_baseline','B1_raw_reports','B2_qc_fusion')),
  method_version TEXT NOT NULL,
  config_hash TEXT NOT NULL,                         -- thresholds/windows frozen per version
  -- [CHG: 'possible/likely' read as calibrated probabilities; 'confirmed_by_reference' belongs to evaluation only]
  state TEXT NOT NULL CHECK (state IN
    ('insufficient_evidence','no_evidence_of_hazard','weak_support','corroborated')),
  evidence_support_score REAL CHECK (evidence_support_score IS NULL OR evidence_support_score BETWEEN 0 AND 1),
  score_kind TEXT NOT NULL DEFAULT 'none'
    CHECK (score_kind IN ('none','uncalibrated_heuristic','calibrated_probability')),
  input_manifest JSONB NOT NULL,                     -- cutoff + evidence ids + code/policy versions: enough to re-run
  CHECK (window_start < valid_at),
  CHECK (score_kind <> 'none' OR evidence_support_score IS NULL),
  UNIQUE (spatial_unit_id, method, method_version, config_hash, valid_at, evidence_cutoff_at)
);
CREATE INDEX hazard_unit_time_idx ON hazard_assessments(spatial_unit_id, valid_at DESC);

-- [CHG: links could only point at observations, but "contextual" evidence is environmental
--  measurements; and a link must pin the exact evidence_assessment version that was used]
CREATE TABLE hazard_evidence_links (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  hazard_assessment_id BIGINT NOT NULL REFERENCES hazard_assessments(id) ON DELETE RESTRICT,
  observation_id BIGINT REFERENCES observations(id) ON DELETE RESTRICT,
  evidence_assessment_id BIGINT REFERENCES evidence_assessments(id) ON DELETE RESTRICT,
  measurement_id BIGINT REFERENCES environmental_measurements(id) ON DELETE RESTRICT,
  role TEXT NOT NULL CHECK (role IN ('supporting','contradicting','contextual','excluded')),
  reason_code TEXT NOT NULL,                         -- e.g. EXCLUDED_STALE_AT_VALID_TIME, DUPLICATE_OF_GROUP
  independence_group TEXT,
  contribution REAL,
  CHECK ((observation_id IS NOT NULL AND evidence_assessment_id IS NOT NULL AND measurement_id IS NULL)
      OR (measurement_id IS NOT NULL AND observation_id IS NULL AND evidence_assessment_id IS NULL))
);
CREATE UNIQUE INDEX hel_obs_uidx  ON hazard_evidence_links(hazard_assessment_id, observation_id)  WHERE observation_id IS NOT NULL;
CREATE UNIQUE INDEX hel_meas_uidx ON hazard_evidence_links(hazard_assessment_id, measurement_id) WHERE measurement_id IS NOT NULL;

-- Append-only guard for derived history
CREATE FUNCTION forbid_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION '% is append-only', TG_TABLE_NAME; END $$;
CREATE TRIGGER ea_guard  BEFORE UPDATE OR DELETE ON evidence_assessments  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER ha_guard  BEFORE UPDATE OR DELETE ON hazard_assessments    FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER hel_guard BEFORE UPDATE OR DELETE ON hazard_evidence_links FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

-- ---------------------------------------------------------------- replay + evaluation (conditional on label feasibility)
CREATE TABLE replay_events (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  study_area_id BIGINT NOT NULL REFERENCES study_areas(id) ON DELETE RESTRICT,
  name TEXT NOT NULL UNIQUE,
  -- [CHG: Pune episodes differ in mechanism; a rain-driven baseline is the wrong model for dam-release floods]
  mechanism TEXT NOT NULL CHECK (mechanism IN ('pluvial','fluvial','dam_release','mixed','unknown')),
  window_start TIMESTAMPTZ NOT NULL,
  window_end TIMESTAMPTZ NOT NULL,
  split TEXT NOT NULL CHECK (split IN ('dev','test')),   -- frozen before any test-event result is viewed
  notes JSONB NOT NULL DEFAULT '{}'::jsonb,
  CHECK (window_end > window_start)
);

CREATE TABLE reference_labels (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  replay_event_id BIGINT NOT NULL REFERENCES replay_events(id) ON DELETE RESTRICT,
  source_id BIGINT NOT NULL REFERENCES data_sources(id) ON DELETE RESTRICT,
  -- Positive-unlabeled reality: absence of a report is NOT a negative. Only 'not_flooded' with positive evidence counts.
  label_kind TEXT NOT NULL CHECK (label_kind IN ('flooded','not_flooded')),
  geom GEOMETRY(GEOMETRY,4326) NOT NULL,
  valid_start TIMESTAMPTZ NOT NULL,
  valid_end TIMESTAMPTZ NOT NULL,
  spatial_uncertainty_m REAL CHECK (spatial_uncertainty_m IS NULL OR spatial_uncertainty_m >= 0),
  independent_of_inputs BOOLEAN NOT NULL,            -- scorer only uses TRUE; guards report-as-label circularity
  provenance_url TEXT,
  CHECK (valid_end >= valid_start)
);
CREATE INDEX reference_labels_geom_gix ON reference_labels USING GIST(geom);

CREATE TABLE evaluation_runs (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  replay_event_id BIGINT NOT NULL REFERENCES replay_events(id) ON DELETE RESTRICT,
  method TEXT NOT NULL CHECK (method IN ('B0_env_baseline','B1_raw_reports','B2_qc_fusion')),
  method_version TEXT NOT NULL,
  config_hash TEXT NOT NULL,
  code_git_sha TEXT NOT NULL,
  data_snapshot JSONB NOT NULL,                      -- product versions, label set hash, row-count fingerprints
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at TIMESTAMPTZ,
  UNIQUE (replay_event_id, method, method_version, config_hash, code_git_sha)
);
CREATE TABLE evaluation_metrics (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  evaluation_run_id BIGINT NOT NULL REFERENCES evaluation_runs(id) ON DELETE RESTRICT,
  metric TEXT NOT NULL,
  value DOUBLE PRECISION,
  n_units INTEGER NOT NULL CHECK (n_units >= 0),
  n_positive INTEGER NOT NULL CHECK (n_positive >= 0),
  ci_low DOUBLE PRECISION, ci_high DOUBLE PRECISION,
  notes TEXT,
  UNIQUE (evaluation_run_id, metric)
);
COMMIT;
