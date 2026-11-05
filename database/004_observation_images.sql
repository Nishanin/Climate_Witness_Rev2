-- Climate Witness — Migration 004: Observation Image Storage & Classification History
-- Strictly additive; preserves append-only invariants of observations and structural assessments.
-- Targets ONLY the authorized test database (climate_witness_test_3a) during testing.

BEGIN;

-- ============================================================================
-- 1. OBSERVATION IMAGES TABLE
-- ============================================================================
CREATE TABLE IF NOT EXISTS observation_images (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  observation_id BIGINT NOT NULL REFERENCES observations(id) ON DELETE RESTRICT,
  storage_key TEXT NOT NULL UNIQUE,
  sanitized_filename TEXT NOT NULL,
  mime_type TEXT NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp')),
  byte_size INTEGER NOT NULL CHECK (byte_size > 0 AND byte_size <= 5242880), -- Max 5 MiB
  sha256_hash TEXT NOT NULL CHECK (sha256_hash ~ '^[a-f0-9]{64}$'),
  width INTEGER CHECK (width IS NULL OR (width > 0 AND width <= 10000)),
  height INTEGER CHECK (height IS NULL OR (height > 0 AND height <= 10000)),
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ,
  CHECK (storage_key ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|jpeg|png|webp)$'),
  CHECK (sanitized_filename ~ '^[a-zA-Z0-9_\-\.]{1,128}$')
);

CREATE INDEX IF NOT EXISTS obs_images_obs_id_idx ON observation_images(observation_id);
CREATE INDEX IF NOT EXISTS obs_images_sha256_idx ON observation_images(sha256_hash);
CREATE UNIQUE INDEX IF NOT EXISTS obs_images_obs_sha256_uidx ON observation_images(observation_id, sha256_hash) WHERE deleted_at IS NULL;

-- Trigger to guard observation_images: reject DELETE and forbid mutation of all columns except deleted_at (soft deletion)
CREATE OR REPLACE FUNCTION observation_images_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'observation_images is append-only; use soft deletion (deleted_at)';
  END IF;
  IF (to_jsonb(NEW) - 'deleted_at') IS DISTINCT FROM (to_jsonb(OLD) - 'deleted_at') THEN
    RAISE EXCEPTION 'observation_images is append-only; only deleted_at may be modified';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS observation_images_guard_t ON observation_images;
CREATE TRIGGER observation_images_guard_t
  BEFORE UPDATE OR DELETE ON observation_images
  FOR EACH ROW EXECUTE FUNCTION observation_images_guard();


-- ============================================================================
-- 2. IMAGE CLASSIFICATIONS TABLE
-- ============================================================================
CREATE TABLE IF NOT EXISTS image_classifications (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  image_id BIGINT NOT NULL REFERENCES observation_images(id) ON DELETE RESTRICT,
  seq INTEGER NOT NULL CHECK (seq >= 1),
  model_name TEXT NOT NULL CHECK (length(model_name) <= 100),
  model_version TEXT NOT NULL CHECK (length(model_version) <= 50),
  status TEXT NOT NULL CHECK (status IN ('queued', 'processing', 'completed', 'needs_review', 'failed')),
  predicted_class TEXT CHECK (predicted_class IN ('flood', 'water_accumulation', 'no_flood', 'uncertain')),
  class_scores JSONB NOT NULL DEFAULT '{}'::jsonb,
  decision TEXT CHECK (decision IN ('accepted', 'needs_review')),
  entropy REAL CHECK (entropy IS NULL OR (entropy >= 0 AND entropy <= 10.0)),
  latency_ms INTEGER CHECK (latency_ms IS NULL OR latency_ms >= 0),
  error_message TEXT CHECK (error_message IS NULL OR length(error_message) <= 500),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (image_id, seq),
  CHECK (status NOT IN ('completed', 'needs_review') OR predicted_class IS NOT NULL),
  CHECK (status NOT IN ('completed', 'needs_review') OR decision IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS img_class_image_id_idx ON image_classifications(image_id, seq DESC);

-- Trigger to guard image_classifications: immutable history, forbid any UPDATE or DELETE
DROP TRIGGER IF EXISTS image_classifications_guard_t ON image_classifications;
CREATE TRIGGER image_classifications_guard_t
  BEFORE UPDATE OR DELETE ON image_classifications
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();


-- ============================================================================
-- 3. VIEWS
-- ============================================================================
CREATE OR REPLACE VIEW image_latest_classification AS
  SELECT DISTINCT ON (image_id) *
  FROM image_classifications
  ORDER BY image_id, seq DESC;


-- ============================================================================
-- 4. ROLES AND PRIVILEGES
-- ============================================================================
GRANT SELECT, INSERT ON observation_images TO cw_app;
GRANT SELECT, INSERT ON image_classifications TO cw_app;
GRANT SELECT ON image_latest_classification TO cw_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO cw_app;

COMMIT;

