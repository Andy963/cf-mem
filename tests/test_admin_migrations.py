from __future__ import annotations

import sqlite3
import unittest
from pathlib import Path


MIGRATIONS = Path(__file__).resolve().parents[1] / "migrations"


class AdminAuditMigrationTests(unittest.TestCase):
    def test_delete_audit_migration_preserves_existing_history(self) -> None:
        connection = sqlite3.connect(":memory:")
        self.addCleanup(connection.close)
        connection.executescript(
            (MIGRATIONS / "0003_durable_memory.sql").read_text(encoding="utf-8")
        )
        connection.executescript(
            (MIGRATIONS / "0011_admin_claim_management.sql").read_text(encoding="utf-8")
        )
        connection.execute(
            """
            INSERT INTO memory_claim_audit_log (
              id, project_id, claim_id, action, actor_email, reason, before_json, after_json, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                "audit-edit",
                "project-1",
                "claim-1",
                "edit",
                "admin@example.com",
                None,
                None,
                None,
                1,
            ),
        )

        connection.executescript(
            (MIGRATIONS / "0022_admin_claim_delete_audit.sql").read_text(encoding="utf-8")
        )
        connection.execute(
            """
            INSERT INTO memory_claim_audit_log (
              id, project_id, claim_id, action, actor_email, reason, before_json, after_json, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                "audit-delete",
                "project-1",
                "claim-1",
                "delete",
                "admin@example.com",
                "cleanup",
                "{}",
                None,
                2,
            ),
        )

        rows = connection.execute(
            """
            SELECT action FROM memory_claim_audit_log
            WHERE project_id = ? AND claim_id = ?
            ORDER BY created_at
            """,
            ("project-1", "claim-1"),
        ).fetchall()
        self.assertEqual(rows, [("edit",), ("delete",)])
        mutation_token = connection.execute(
            "SELECT mutation_token FROM memory_claims LIMIT 1"
        ).fetchone()
        self.assertIsNone(mutation_token)

    def test_approve_audit_and_jobs_indexes_over_full_migration_chain(self) -> None:
        connection = sqlite3.connect(":memory:")
        self.addCleanup(connection.close)

        migration_files = sorted(MIGRATIONS.glob("*.sql"))
        migration_names = [path.name for path in migration_files]
        self.assertIn("0026_admin_claim_approve_audit.sql", migration_names)

        for path in migration_files:
            if path.name == "0026_admin_claim_approve_audit.sql":
                connection.execute(
                    """
                    INSERT INTO memory_claim_audit_log (
                      id, project_id, claim_id, action, actor_email, reason, before_json, after_json, created_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    ("audit-edit", "project-1", "claim-1", "edit", "admin@example.com", None, "{}", "{}", 1),
                )
                connection.execute(
                    """
                    INSERT INTO memory_claim_audit_log (
                      id, project_id, claim_id, action, actor_email, reason, before_json, after_json, created_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    ("audit-delete", "project-1", "claim-1", "delete", "admin@example.com", "cleanup", "{}", None, 2),
                )
            connection.executescript(path.read_text(encoding="utf-8"))

        connection.execute(
            """
            INSERT INTO memory_claim_audit_log (
              id, project_id, claim_id, action, actor_email, reason, before_json, after_json, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            ("audit-approve", "project-1", "claim-1", "approve", "admin@example.com", "verified", "{}", "{}", 3),
        )
        with self.assertRaises(sqlite3.IntegrityError):
            connection.execute(
                """
                INSERT INTO memory_claim_audit_log (
                  id, project_id, claim_id, action, actor_email, reason, before_json, after_json, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                ("audit-bad", "project-1", "claim-1", "bogus", "admin@example.com", None, None, None, 4),
            )

        rows = connection.execute(
            """
            SELECT action FROM memory_claim_audit_log
            WHERE project_id = ? AND claim_id = ?
            ORDER BY created_at
            """,
            ("project-1", "claim-1"),
        ).fetchall()
        self.assertEqual(rows, [("edit",), ("delete",), ("approve",)])

        plan_all = " ".join(
            row[3]
            for row in connection.execute(
                "EXPLAIN QUERY PLAN SELECT id FROM profile_extraction_jobs ORDER BY updated_at DESC, id DESC LIMIT 25"
            ).fetchall()
        )
        self.assertIn("idx_profile_extraction_jobs_updated", plan_all)

        plan_status = " ".join(
            row[3]
            for row in connection.execute(
                "EXPLAIN QUERY PLAN SELECT id FROM profile_extraction_jobs WHERE status = 'dead' ORDER BY updated_at DESC, id DESC LIMIT 20"
            ).fetchall()
        )
        self.assertIn("idx_profile_extraction_jobs_status_updated", plan_status)

        plan_project = " ".join(
            row[3]
            for row in connection.execute(
                "EXPLAIN QUERY PLAN SELECT id FROM profile_extraction_jobs WHERE project_id = 'project-1' ORDER BY updated_at DESC, id DESC LIMIT 25"
            ).fetchall()
        )
        self.assertIn("idx_profile_extraction_jobs_project_updated", plan_project)

        plan_project_status_count = " ".join(
            row[3]
            for row in connection.execute(
                "EXPLAIN QUERY PLAN SELECT COUNT(*) FROM profile_extraction_jobs WHERE project_id = 'project-1' AND status = 'dead'"
            ).fetchall()
        )
        self.assertIn("idx_profile_extraction_jobs_project_status_updated", plan_project_status_count)

        plan_project_status_list = " ".join(
            row[3]
            for row in connection.execute(
                "EXPLAIN QUERY PLAN SELECT id FROM profile_extraction_jobs WHERE project_id = 'project-1' AND status = 'dead' AND updated_at >= 100 ORDER BY updated_at DESC, id DESC LIMIT 20"
            ).fetchall()
        )
        self.assertIn("idx_profile_extraction_jobs_project_status_updated", plan_project_status_list)


if __name__ == "__main__":
    unittest.main()
