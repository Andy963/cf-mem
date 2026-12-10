from __future__ import annotations

import sqlite3
import unittest
from pathlib import Path


MIGRATIONS = Path(__file__).resolve().parents[1] / "migrations"


class SegmentNudgeAndSizeMigrationTests(unittest.TestCase):
    def test_full_migration_chain_backfills_byte_size_and_uses_all_indexes(self) -> None:
        connection = sqlite3.connect(":memory:")
        self.addCleanup(connection.close)

        all_migrations = sorted(MIGRATIONS.glob("*.sql"))
        pre_0025 = [path for path in all_migrations if path.name < "0025_"]
        self.assertGreater(len(pre_0025), 0)

        for path in pre_0025:
            connection.executescript(path.read_text(encoding="utf-8"))

        text = "中文测试hello"
        metadata = '{"kind":"user","user_id":"owner-1"}'
        connection.execute(
            "INSERT INTO memory_segments (id, project_id, text, content_hash, metadata_json, created_at, updated_at, deletion_state) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            ("seg-1", "project-1", text, "hash-1", metadata, 10, 20, "active"),
        )
        # Clear outbox from initial insert so we can assert migration 0025 does not re-trigger it.
        connection.execute("DELETE FROM memory_segment_vector_jobs")

        connection.executescript((MIGRATIONS / "0025_segment_nudge_and_size.sql").read_text(encoding="utf-8"))

        expected_bytes = len(text.encode("utf-8")) + len(metadata.encode("utf-8"))
        row = connection.execute("SELECT byte_size FROM memory_segments WHERE id = 'seg-1'").fetchone()
        self.assertEqual(row, (expected_bytes,))

        outbox_count = connection.execute("SELECT COUNT(*) FROM memory_segment_vector_jobs").fetchone()
        self.assertEqual(outbox_count, (0,))

        nudge_plan = " ".join(
            str(entry[-1])
            for entry in connection.execute(
                """
                EXPLAIN QUERY PLAN
                SELECT id, project_id FROM memory_segments
                WHERE deletion_state = 'active'
                  AND extracted_at IS NULL
                  AND extract_failed_count < 3
                  AND created_at <= 100
                  AND CASE WHEN json_valid(metadata_json) = 1 THEN json_extract(metadata_json, '$.kind') END = 'user'
                ORDER BY created_at ASC
                LIMIT 48
                """
            ).fetchall()
        )
        self.assertIn("idx_memory_segments_nudge", nudge_plan)

        overview_plan = " ".join(
            str(entry[-1])
            for entry in connection.execute(
                """
                EXPLAIN QUERY PLAN
                SELECT
                  project_id,
                  SUM(CASE WHEN deletion_state = 'active' THEN 1 ELSE 0 END),
                  SUM(CASE WHEN deletion_state = 'pending_delete' THEN 1 ELSE 0 END),
                  COALESCE(SUM(CASE WHEN deletion_state = 'active' THEN byte_size ELSE 0 END), 0),
                  MAX(updated_at)
                FROM memory_segments
                GROUP BY project_id
                """
            ).fetchall()
        )
        self.assertIn("COVERING INDEX idx_memory_segments_project_state_bytes", overview_plan)

        quota_plan = " ".join(
            str(entry[-1])
            for entry in connection.execute(
                """
                EXPLAIN QUERY PLAN
                SELECT COALESCE(SUM(byte_size), 0) AS logical_bytes
                FROM memory_segments
                WHERE project_id = 'project-1' AND deletion_state = 'active'
                """
            ).fetchall()
        )
        self.assertIn("COVERING INDEX idx_memory_segments_project_state_bytes", quota_plan)

        orphan_plan = " ".join(
            str(entry[-1])
            for entry in connection.execute(
                """
                EXPLAIN QUERY PLAN
                SELECT s.id, s.project_id
                FROM memory_segments AS s
                WHERE s.deletion_state = 'pending_delete'
                  AND s.project_id IS NOT NULL
                  AND NOT EXISTS (
                    SELECT 1
                    FROM memory_deletion_jobs AS j
                    WHERE j.project_id = s.project_id
                      AND j.resource_type = 'segment'
                      AND j.resource_id = s.id
                  )
                ORDER BY s.updated_at ASC
                LIMIT 100
                """
            ).fetchall()
        )
        self.assertIn("COVERING INDEX idx_memory_segments_pending_delete", orphan_plan)

    def test_nudge_partial_index_handles_malformed_json_safely_in_isolation(self) -> None:
        connection = sqlite3.connect(":memory:")
        self.addCleanup(connection.close)
        for name in (
            "0001_init.sql",
            "0002_project_isolation.sql",
            "0004_memory_retention.sql",
            "0014_segment_extraction_tracking.sql",
            "0023_segment_vector_reconciliation.sql",
            "0025_segment_nudge_and_size.sql",
        ):
            connection.executescript((MIGRATIONS / name).read_text(encoding="utf-8"))

        connection.execute(
            "INSERT INTO memory_segments (id, project_id, text, content_hash, metadata_json, created_at, updated_at, deletion_state, byte_size) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            ("seg-bad-json", "project-1", "x", "hash-2", "{malformed", 15, 25, "active", 11),
        )
        count = connection.execute("SELECT COUNT(*) FROM memory_segments WHERE id = 'seg-bad-json'").fetchone()
        self.assertEqual(count, (1,))


if __name__ == "__main__":
    unittest.main()
