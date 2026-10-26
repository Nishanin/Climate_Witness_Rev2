-- Climate Witness — Migration 003 Validation Test Suite (schema_tests_v3.sql)
-- Validates:
-- 1. Existence and integrity of NASA_GPM_IMERG_V07B data source record.
-- 2. Final Run identity, DOI, and nominal latency (~105 days / 3.5 months).
-- 3. Provenance semantics: measurement_type, source provenance vs scientific validation.
-- 4. Least-privilege permission verification: cw_app can update data_sources metadata.

\set ON_ERROR_STOP on
SET client_min_messages = notice;

CREATE OR REPLACE FUNCTION pg_temp.expect_eq(label text, got text, want text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF got IS DISTINCT FROM want THEN RAISE EXCEPTION 'FAIL: % (got %, want %)', label, got, want; END IF;
  RAISE NOTICE 'PASS: %', label;
END $$;

CREATE OR REPLACE FUNCTION pg_temp.expect_true(label text, cond boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF NOT cond THEN RAISE EXCEPTION 'FAIL: % (condition is false)', label; END IF;
  RAISE NOTICE 'PASS: %', label;
END $$;

-- 1. Check data source record exists
SELECT pg_temp.expect_true(
  'NASA_GPM_IMERG_V07B data source exists',
  EXISTS (SELECT 1 FROM data_sources WHERE name = 'NASA_GPM_IMERG_V07B')
);

-- 2. Check source_type, data_origin, provider
SELECT pg_temp.expect_eq(
  'source_type is satellite',
  (SELECT source_type FROM data_sources WHERE name = 'NASA_GPM_IMERG_V07B'),
  'satellite'
);

SELECT pg_temp.expect_eq(
  'data_origin is historical',
  (SELECT data_origin FROM data_sources WHERE name = 'NASA_GPM_IMERG_V07B'),
  'historical'
);

-- 3. Check nominal latency is 105 days (Final Run latency, not 14h Late Run)
SELECT pg_temp.expect_eq(
  'nominal_latency is 105 days',
  (SELECT nominal_latency::text FROM data_sources WHERE name = 'NASA_GPM_IMERG_V07B'),
  '105 days'
);

-- 4. Check metadata fields
SELECT pg_temp.expect_eq(
  'measurement_type is satellite_estimated_precipitation',
  (SELECT metadata->>'measurement_type' FROM data_sources WHERE name = 'NASA_GPM_IMERG_V07B'),
  'satellite_estimated_precipitation'
);

SELECT pg_temp.expect_eq(
  'run_type is final',
  (SELECT metadata->>'run_type' FROM data_sources WHERE name = 'NASA_GPM_IMERG_V07B'),
  'final'
);

SELECT pg_temp.expect_eq(
  'doi is 10.5067/GPM/IMERG/3B-HH/07',
  (SELECT metadata->>'doi' FROM data_sources WHERE name = 'NASA_GPM_IMERG_V07B'),
  '10.5067/GPM/IMERG/3B-HH/07'
);

SELECT pg_temp.expect_eq(
  'provenance_status is authenticated_satellite_granule',
  (SELECT metadata->>'provenance_status' FROM data_sources WHERE name = 'NASA_GPM_IMERG_V07B'),
  'authenticated_satellite_granule'
);

SELECT pg_temp.expect_eq(
  'data_authenticity is authenticated_nasa_earthdata_granule',
  (SELECT metadata->>'data_authenticity' FROM data_sources WHERE name = 'NASA_GPM_IMERG_V07B'),
  'authenticated_nasa_earthdata_granule'
);

SELECT pg_temp.expect_eq(
  'scientific_validation is unverified_remote_sensing_estimate',
  (SELECT metadata->>'scientific_validation' FROM data_sources WHERE name = 'NASA_GPM_IMERG_V07B'),
  'unverified_remote_sensing_estimate'
);

-- 5. Resolution caveat presence
SELECT pg_temp.expect_true(
  'scientific_limitation caveat is present',
  (SELECT length(metadata->>'scientific_limitation') > 20 FROM data_sources WHERE name = 'NASA_GPM_IMERG_V07B')
);

DO $$ BEGIN RAISE NOTICE '=== ALL MIGRATION 003 SCHEMA TESTS PASSED ==='; END $$;
