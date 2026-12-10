CREATE TABLE memory_claim_audit_log_v3 (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  claim_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('edit', 'retract', 'tag_add', 'tag_remove', 'delete', 'approve')),
  actor_email TEXT NOT NULL,
  reason TEXT,
  before_json TEXT,
  after_json TEXT,
  created_at INTEGER NOT NULL
);

INSERT INTO memory_claim_audit_log_v3 (id, project_id, claim_id, action, actor_email, reason, before_json, after_json, created_at)
SELECT id, project_id, claim_id, action, actor_email, reason, before_json, after_json, created_at
FROM memory_claim_audit_log;

DROP TABLE memory_claim_audit_log;

ALTER TABLE memory_claim_audit_log_v3 RENAME TO memory_claim_audit_log;

CREATE INDEX idx_memory_claim_audit_claim
  ON memory_claim_audit_log (project_id, claim_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_profile_extraction_jobs_updated
  ON profile_extraction_jobs (updated_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_profile_extraction_jobs_status_updated
  ON profile_extraction_jobs (status, updated_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_profile_extraction_jobs_project_updated
  ON profile_extraction_jobs (project_id, updated_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_profile_extraction_jobs_project_status_updated
  ON profile_extraction_jobs (project_id, status, updated_at DESC, id DESC);
