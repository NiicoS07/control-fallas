CREATE SCHEMA IF NOT EXISTS ops;

CREATE TABLE IF NOT EXISTS ops.environment_identity (
  singleton BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (singleton),
  environment_name TEXT NOT NULL,
  database_fingerprint TEXT NOT NULL CHECK (database_fingerprint ~ '^[a-f0-9]{64}$'),
  reset_generation INTEGER NOT NULL DEFAULT 0 CHECK (reset_generation >= 0),
  recovery_required BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ops.reset_permits (
  permit_id UUID PRIMARY KEY,
  environment_name TEXT NOT NULL,
  database_fingerprint TEXT NOT NULL CHECK (database_fingerprint ~ '^[a-f0-9]{64}$'),
  reset_generation INTEGER NOT NULL CHECK (reset_generation > 0),
  issued_by TEXT NOT NULL,
  issued_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  consumed_by_run_id UUID,
  UNIQUE (environment_name, database_fingerprint, reset_generation),
  CHECK (expires_at > issued_at)
);

CREATE TABLE IF NOT EXISTS ops.reset_permit_audit (
  audit_id UUID PRIMARY KEY,
  permit_id UUID NOT NULL,
  environment_name TEXT NOT NULL,
  database_fingerprint TEXT NOT NULL,
  reset_generation INTEGER NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('EXPIRED_REPLACED')),
  previous_issued_by TEXT NOT NULL,
  previous_issued_at TIMESTAMPTZ NOT NULL,
  previous_expires_at TIMESTAMPTZ NOT NULL,
  replacement_issued_by TEXT NOT NULL,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ops.cutover_runs (
  run_id UUID PRIMARY KEY,
  permit_id UUID NOT NULL REFERENCES ops.reset_permits(permit_id),
  environment_name TEXT NOT NULL,
  database_fingerprint TEXT NOT NULL,
  reset_generation INTEGER NOT NULL,
  phase TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('RUNNING', 'SUCCEEDED', 'RECOVERY_REQUIRED')),
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  heartbeat_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ,
  last_error TEXT
);

CREATE INDEX IF NOT EXISTS reset_permits_active_idx
  ON ops.reset_permits (environment_name, database_fingerprint, reset_generation)
  WHERE consumed_at IS NULL;

COMMENT ON TABLE ops.environment_identity IS
  'Out-of-public destructive cutover identity. Provisioned by a DBA after independently verifying the target.';
COMMENT ON TABLE ops.reset_permits IS
  'Durable, expiring, one-shot authorizations for exactly one reset generation.';
COMMENT ON TABLE ops.reset_permit_audit IS
  'Append-only audit of explicit replacement for expired, unconsumed permits.';
COMMENT ON TABLE ops.cutover_runs IS
  'Fail-forward journal for destructive cold cutover execution.';
