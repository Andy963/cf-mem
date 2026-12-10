-- Store UTF-8 byte size of text + metadata_json so quota checks and admin
-- overview aggregations read a compact covering index instead of scanning
-- every segment's large text/metadata blobs. Updating only byte_size does not
-- fire memory_segment_vector_jobs_after_update.
ALTER TABLE memory_segments ADD COLUMN byte_size INTEGER NOT NULL DEFAULT 0;

UPDATE memory_segments
SET byte_size = LENGTH(CAST(text AS BLOB)) + LENGTH(CAST(metadata_json AS BLOB));

-- Partial index matching runNudgeExtractionScan in src/memory/nudge.ts.
-- Wrapping json_extract inside CASE WHEN json_valid(...) prevents SQLite from
-- rejecting inserts whose metadata_json is malformed.
CREATE INDEX IF NOT EXISTS idx_memory_segments_nudge
  ON memory_segments (created_at)
  WHERE deletion_state = 'active'
    AND extracted_at IS NULL
    AND extract_failed_count < 3
    AND CASE WHEN json_valid(metadata_json) = 1 THEN json_extract(metadata_json, '$.kind') END = 'user';

-- Covering index for per-project storage quota checks and admin overview
-- segment aggregations.
CREATE INDEX IF NOT EXISTS idx_memory_segments_project_state_bytes
  ON memory_segments (project_id, deletion_state, byte_size, updated_at);

-- Partial covering index for orphaned pending_delete recovery so steady-state
-- retention ticks read zero rows instead of scanning idx_memory_segments_updated_at.
CREATE INDEX IF NOT EXISTS idx_memory_segments_pending_delete
  ON memory_segments (updated_at, project_id, id)
  WHERE deletion_state = 'pending_delete';
