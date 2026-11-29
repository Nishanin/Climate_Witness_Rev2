-- ============================================================================
-- CLIMORA Database Migration 005: Secure Anonymous Reporter Sessions
-- Target: PostgreSQL 14+ / PostGIS
-- Grants least privilege access to application role cw_app
-- ============================================================================

-- 1. Anonymous reporter sessions table
CREATE TABLE IF NOT EXISTS reporter_sessions (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  token_hash TEXT NOT NULL,
  reporter_ref TEXT NOT NULL,
  csrf_token_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  last_used_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_reporter_sessions_token_hash UNIQUE (token_hash),
  CONSTRAINT chk_reporter_sessions_expiry CHECK (expires_at > created_at)
);

-- Fast lookup index for active, non-revoked sessions
CREATE INDEX IF NOT EXISTS idx_reporter_sessions_active
  ON reporter_sessions (token_hash)
  WHERE revoked_at IS NULL;

-- Fast index for reporter reference lookups
CREATE INDEX IF NOT EXISTS idx_reporter_sessions_reporter_ref
  ON reporter_sessions (reporter_ref);

-- 2. Multi-instance shared rate limits table
CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT PRIMARY KEY,
  points INT NOT NULL DEFAULT 1,
  expire_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_rate_limits_expire
  ON rate_limits (expire_at);

-- 3. Least-privilege permissions for application user cw_app
GRANT SELECT, INSERT ON reporter_sessions TO cw_app;
GRANT UPDATE (last_used_at, revoked_at) ON reporter_sessions TO cw_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON rate_limits TO cw_app;
