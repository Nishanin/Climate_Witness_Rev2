-- Run after 001_core_revised.sql on an EMPTY database:  psql -v ON_ERROR_STOP=1 -f schema_tests.sql
-- Every case prints PASS or aborts with FAIL. These are the M-series tests from the review (migration/constraint level).
\set ON_ERROR_STOP on
SET client_min_messages = notice;

CREATE FUNCTION pg_temp.expect_fail(label text, stmt text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE failed boolean := false;
BEGIN
  BEGIN EXECUTE stmt; EXCEPTION WHEN OTHERS THEN failed := true; END;
  IF NOT failed THEN RAISE EXCEPTION 'FAIL: % (statement unexpectedly succeeded)', label; END IF;
  RAISE NOTICE 'PASS: %', label;
END $$;
CREATE FUNCTION pg_temp.expect_eq(label text, got bigint, want bigint) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF got IS DISTINCT FROM want THEN RAISE EXCEPTION 'FAIL: % (got %, want %)', label, got, want; END IF;
  RAISE NOTICE 'PASS: %', label;
END $$;

-- fixtures: ~10 km square near Pune (illustrative boundary, NOT the real study area), 2x2 grid
INSERT INTO study_areas(name, boundary) VALUES ('fixture-area',
  ST_Multi(ST_GeomFromText('POLYGON((73.80 18.40,73.90 18.40,73.90 18.50,73.80 18.50,73.80 18.40))',4326)));
INSERT INTO spatial_units(study_area_id, cell_key, cell_size_m, geom)
SELECT 1, 'c'||x||y, 5500, ST_MakeEnvelope(73.80+x*0.05, 18.40+y*0.05, 73.85+x*0.05, 18.45+y*0.05, 4326)
FROM generate_series(0,1) x, generate_series(0,1) y;
INSERT INTO data_sources(name, source_type, data_origin) VALUES ('web-form','citizen','live');
INSERT INTO data_sources(name, source_type, data_origin) VALUES ('fixture-reports','manual','fixture');

-- 1. data_sources: duplicate with default provider rejected (was allowed with NULL provider)
SELECT pg_temp.expect_fail('duplicate data_source rejected',
  $$INSERT INTO data_sources(name, source_type, data_origin) VALUES ('web-form','citizen','live')$$);

-- valid live insert (available_at filled by trigger)
INSERT INTO observations(source_id,study_area_id,data_origin,observation_type,observed_at,location,location_method,
                         reporter_ref,idempotency_key,request_hash)
VALUES (1,1,'live','flood_report',NOW()-INTERVAL '1 minute',ST_GeogFromText('POINT(73.85 18.45)'),'gps','r1','k1','h1');
SELECT pg_temp.expect_eq('live row: available_at = received_at',
  (SELECT count(*) FROM observations WHERE available_at = received_at), 1);
SELECT pg_temp.expect_eq('spatial_unit assigned by trigger', (SELECT count(*) FROM observations WHERE spatial_unit_id IS NOT NULL), 1);

-- 2. idempotency: same (source, reporter, key) rejected; different reporter allowed
SELECT pg_temp.expect_fail('same key same reporter rejected',
  $$INSERT INTO observations(source_id,study_area_id,data_origin,observation_type,observed_at,location,location_method,reporter_ref,idempotency_key,request_hash)
    VALUES (1,1,'live','flood_report',NOW(),ST_GeogFromText('POINT(73.85 18.45)'),'gps','r1','k1','h1')$$);
INSERT INTO observations(source_id,study_area_id,data_origin,observation_type,observed_at,location,location_method,reporter_ref,idempotency_key,request_hash)
VALUES (1,1,'live','flood_report',NOW(),ST_GeogFromText('POINT(73.85 18.45)'),'gps','r2','k1','h9');
SELECT pg_temp.expect_eq('same key, different reporter allowed', (SELECT count(*) FROM observations), 2);
SELECT pg_temp.expect_fail('row with no dedupe key rejected',
  $$INSERT INTO observations(source_id,study_area_id,data_origin,observation_type,observed_at,location,location_method)
    VALUES (1,1,'live','flood_report',NOW(),ST_GeogFromText('POINT(73.85 18.45)'),'gps')$$);

-- 3. spatial validity
SELECT pg_temp.expect_fail('out-of-area point rejected',
  $$INSERT INTO observations(source_id,study_area_id,data_origin,observation_type,observed_at,location,location_method,idempotency_key,request_hash)
    VALUES (1,1,'live','flood_report',NOW(),ST_GeogFromText('POINT(-0.12 51.5)'),'gps','oa','h')$$);
SELECT pg_temp.expect_fail('swapped lon/lat rejected',
  $$INSERT INTO observations(source_id,study_area_id,data_origin,observation_type,observed_at,location,location_method,idempotency_key,request_hash)
    VALUES (1,1,'live','flood_report',NOW(),ST_GeogFromText('POINT(18.45 73.85)'),'gps','swap','h')$$);
SELECT pg_temp.expect_fail('lat=95 (coerced by PostGIS) rejected',
  $$INSERT INTO observations(source_id,study_area_id,data_origin,observation_type,observed_at,location,location_method,idempotency_key,request_hash)
    VALUES (1,1,'live','flood_report',NOW(),ST_GeogFromText('POINT(73.85 95)'),'gps','lat95','h')$$);
SELECT pg_temp.expect_fail('boundary: self-intersecting polygon rejected',
  $$INSERT INTO study_areas(name,boundary) VALUES ('bowtie', ST_Multi(ST_GeomFromText('POLYGON((0 0,1 1,1 0,0 1,0 0))',4326)))$$);
SELECT pg_temp.expect_fail('boundary: world-sized polygon rejected',
  $$INSERT INTO study_areas(name,boundary) VALUES ('world', ST_Multi(ST_GeomFromText('POLYGON((-179 -80,179 -80,179 80,-179 80,-179 -80))',4326)))$$);

-- 4. time validity
SELECT pg_temp.expect_fail('observed_at in 2099 rejected',
  $$INSERT INTO observations(source_id,study_area_id,data_origin,observation_type,observed_at,location,location_method,idempotency_key,request_hash)
    VALUES (1,1,'live','flood_report','2099-01-01Z',ST_GeogFromText('POINT(73.85 18.45)'),'gps','fut','h')$$);

-- 5. replay: historical fixture must carry explicit available_at; as-of query then works
SELECT pg_temp.expect_fail('historical row without available_at rejected',
  $$INSERT INTO observations(source_id,study_area_id,data_origin,observation_type,observed_at,location,location_method,external_record_id)
    VALUES (2,1,'fixture','flood_report','2019-09-25T14:00Z',ST_GeogFromText('POINT(73.85 18.45)'),'fixture','e0')$$);
INSERT INTO observations(source_id,study_area_id,data_origin,observation_type,observed_at,available_at,location,location_method,external_record_id)
VALUES (2,1,'fixture','flood_report','2019-09-25T14:00Z','2019-09-25T14:10Z',ST_GeogFromText('POINT(73.85 18.45)'),'fixture','e1'),
       (2,1,'fixture','flood_report','2019-09-25T14:05Z','2019-09-25T19:00Z',ST_GeogFromText('POINT(73.86 18.45)'),'fixture','e2');
SELECT pg_temp.expect_eq('as-of 14:30 sees only the report available by then',
  (SELECT count(*) FROM observations WHERE data_origin='fixture' AND available_at <= '2019-09-25T14:30Z'), 1);

-- 6. immutability
SELECT pg_temp.expect_fail('observation DELETE rejected', $$DELETE FROM observations WHERE id = 1$$);
SELECT pg_temp.expect_fail('observation location UPDATE rejected',
  $$UPDATE observations SET location = ST_GeogFromText('POINT(73.81 18.41)') WHERE id = 1$$);
UPDATE observations SET description = NULL, redacted_at = NOW() WHERE id = 1;   -- redaction path allowed
SELECT pg_temp.expect_eq('redaction allowed', (SELECT count(*) FROM observations WHERE redacted_at IS NOT NULL), 1);

-- 7. evidence assessments: append-only, versioned, duplicate flag orthogonal to validity
INSERT INTO evidence_assessments(observation_id,seq,policy_version,evidence_cutoff_at,validity_status,flags,reason_codes)
VALUES (1,1,'0.1.0',NOW(),'passed_structural_checks','{}','{}'),
       (1,2,'0.1.1',NOW(),'passed_structural_checks','{suspected_duplicate}','{NEAR_DUP_150M_10MIN}');
SELECT pg_temp.expect_eq('latest assessment view returns seq 2',
  (SELECT seq FROM observation_latest_assessment WHERE observation_id = 1), 2);
SELECT pg_temp.expect_fail('assessment UPDATE rejected', $$UPDATE evidence_assessments SET reason_codes='{}' WHERE id = 1$$);
SELECT pg_temp.expect_fail('assessment DELETE rejected', $$DELETE FROM evidence_assessments WHERE id = 1$$);
SELECT pg_temp.expect_fail('self-duplicate rejected',
  $$INSERT INTO evidence_assessments(observation_id,seq,policy_version,evidence_cutoff_at,validity_status,duplicate_of_observation_id)
    VALUES (1,3,'0.1.2',NOW(),'rejected',1)$$);
SELECT pg_temp.expect_fail('stale is not a stored validity status',
  $$INSERT INTO evidence_assessments(observation_id,seq,policy_version,evidence_cutoff_at,validity_status)
    VALUES (1,4,'0.1.3',NOW(),'stale')$$);

-- 8. environmental measurements: interval mandatory, availability >= interval end, natural-key idempotency
INSERT INTO data_sources(name, source_type, data_origin, provider, nominal_latency) VALUES ('imerg-early','satellite','historical','NASA','4 hours');
INSERT INTO environmental_measurements(source_id,data_origin,variable,value,unit,valid_start,valid_end,available_at,coverage,coverage_kind,product_version,natural_key)
VALUES ((SELECT id FROM data_sources WHERE name='imerg-early'),'historical','rain_rate',12.5,'mm/h','2019-09-25T14:00Z','2019-09-25T14:30Z','2019-09-25T18:30Z',
        ST_MakeEnvelope(73.75,18.35,73.85,18.45,4326),'grid_cell','IMERG-V07B-Early','imerg-early|rain_rate|cell:18.40_73.80|2019-09-25T14:00Z/14:30Z');
SELECT pg_temp.expect_fail('duplicate natural_key rejected',
  $$INSERT INTO environmental_measurements(source_id,data_origin,variable,value,unit,valid_start,valid_end,available_at,coverage,coverage_kind,product_version,natural_key)
    VALUES ((SELECT id FROM data_sources WHERE name='imerg-early'),'historical','rain_rate',12.5,'mm/h','2019-09-25T14:00Z','2019-09-25T14:30Z','2019-09-25T18:30Z',
            ST_MakeEnvelope(73.75,18.35,73.85,18.45,4326),'grid_cell','IMERG-V07B-Early','imerg-early|rain_rate|cell:18.40_73.80|2019-09-25T14:00Z/14:30Z')$$);
SELECT pg_temp.expect_fail('available_at before valid_end rejected',
  $$INSERT INTO environmental_measurements(source_id,data_origin,variable,value,unit,valid_start,valid_end,available_at,coverage,coverage_kind,product_version,natural_key)
    VALUES ((SELECT id FROM data_sources WHERE name='imerg-early'),'historical','rain_rate',1,'mm/h','2019-09-25T15:00Z','2019-09-25T15:30Z','2019-09-25T15:00Z',
            ST_MakeEnvelope(73.75,18.35,73.85,18.45,4326),'grid_cell','IMERG-V07B-Early','k2')$$);
SELECT pg_temp.expect_fail('negative rainfall rejected',
  $$INSERT INTO environmental_measurements(source_id,data_origin,variable,value,unit,valid_start,valid_end,available_at,coverage,coverage_kind,product_version,natural_key)
    VALUES ((SELECT id FROM data_sources WHERE name='imerg-early'),'historical','rain_rate',-1,'mm/h','2019-09-25T15:00Z','2019-09-25T15:30Z','2019-09-25T20:00Z',
            ST_MakeEnvelope(73.75,18.35,73.85,18.45,4326),'grid_cell','IMERG-V07B-Early','k3')$$);

-- 9. ingestion runs: one running per source; hazard link must pin exactly one evidence kind
INSERT INTO ingestion_runs(source_id,status) VALUES ((SELECT id FROM data_sources WHERE name='imerg-early'),'running');
SELECT pg_temp.expect_fail('second concurrent running run rejected', $$INSERT INTO ingestion_runs(source_id,status) VALUES ((SELECT id FROM data_sources WHERE name='imerg-early'),'running')$$);

INSERT INTO hazard_assessments(study_area_id,spatial_unit_id,hazard_type,valid_at,window_start,evidence_cutoff_at,method,method_version,config_hash,state,input_manifest)
VALUES (1,1,'urban_flooding','2019-09-25T14:30Z','2019-09-25T13:30Z','2019-09-25T14:30Z','B2_qc_fusion','0.1.0','cfg1','insufficient_evidence','{}');
SELECT pg_temp.expect_fail('hazard link with both kinds rejected',
  $$INSERT INTO hazard_evidence_links(hazard_assessment_id,observation_id,evidence_assessment_id,measurement_id,role,reason_code)
    VALUES (1,1,1,1,'supporting','X')$$);
INSERT INTO hazard_evidence_links(hazard_assessment_id,measurement_id,role,reason_code) VALUES (1,1,'contextual','COARSE_RAIN_CONTEXT');
SELECT pg_temp.expect_fail('hazard score without score_kind rejected',
  $$INSERT INTO hazard_assessments(study_area_id,spatial_unit_id,hazard_type,valid_at,window_start,evidence_cutoff_at,method,method_version,config_hash,state,evidence_support_score,input_manifest)
    VALUES (1,2,'urban_flooding','2019-09-25T14:30Z','2019-09-25T13:30Z','2019-09-25T14:30Z','B0_env_baseline','0.1.0','cfg1','weak_support',0.4,'{}')$$);
SELECT pg_temp.expect_fail('hazard state confirmed_by_reference not storable',
  $$INSERT INTO hazard_assessments(study_area_id,spatial_unit_id,hazard_type,valid_at,window_start,evidence_cutoff_at,method,method_version,config_hash,state,input_manifest)
    VALUES (1,2,'urban_flooding','2019-09-25T14:30Z','2019-09-25T13:30Z','2019-09-25T14:30Z','B2_qc_fusion','0.1.0','cfg2','confirmed_by_reference','{}')$$);

SELECT 'ALL SCHEMA TESTS PASSED' AS result;
