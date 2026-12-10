import type { D1Database } from "@cloudflare/workers-types";
import { describe, expect, it, vi } from "vitest";
import { upsertSegments } from "../src/db/d1";
import type { Env, VectorizeIndex } from "../src/env";
import { profileJobsPerTick } from "../src/index";
import { runRetentionSweep } from "../src/memory/retention";

describe("upsertSegments byte_size calculation", () => {
  it("persists UTF-8 byte length of text plus metadata_json", async () => {
    const boundStatements: Array<{ sql: string; values: unknown[] }> = [];
    const db = {
      prepare(sql: string) {
        return {
          bind(...values: unknown[]) {
            return { sql, values };
          },
        };
      },
      async batch(statements: Array<{ sql: string; values: unknown[] }>) {
        boundStatements.push(...statements);
        return statements.map(() => ({ success: true, meta: { changes: 1 } }));
      },
    } as unknown as D1Database;

    const text = "中文记忆abc";
    const metadataJson = '{"kind":"user"}';
    await upsertSegments(db, [{
      item: { text },
      id: "project:cf-mem:seg_1",
      text,
      contentHash: "hash-1",
      metadataJson,
      projectId: "cf-mem",
      namespace: "project:cf-mem",
      sessionId: null,
      tape: null,
      vectorOperationToken: "tok-1",
    }], 1000, 2000);

    const insertSegment = boundStatements.find((statement) => statement.sql.includes("INSERT INTO memory_segments"));
    expect(insertSegment).toBeDefined();
    expect(insertSegment?.sql).toContain("byte_size");
    const expectedBytes = new TextEncoder().encode(text).length + new TextEncoder().encode(metadataJson).length;
    expect(insertSegment?.values[insertSegment.values.length - 1]).toBe(expectedBytes);
  });
});

describe("runRetentionSweep orphaned pending_delete healing", () => {
  it("re-queues pending_delete segments missing deletion jobs and deletes them", async () => {
    const segments = new Map<string, { id: string; project_id: string; deletion_state: string }>([
      ["project:personal:pe_orphan", { id: "project:personal:pe_orphan", project_id: "personal", deletion_state: "pending_delete" }],
    ]);
    const deletionJobs = new Map<string, { id: string; project_id: string; resource_type: "segment" | "claim"; resource_id: string; status: string }>();
    const deleteByIds = vi.fn(async () => undefined);

    const makeExec = (sql: string, values: unknown[]) => ({
      sql,
      values,
      async all<T>() {
        if (sql.includes("FROM memory_segments AS s") && sql.includes("deletion_state = 'pending_delete'")) {
          const results = [...segments.values()].filter((segment) =>
            segment.deletion_state === "pending_delete"
            && ![...deletionJobs.values()].some((job) => job.project_id === segment.project_id && job.resource_id === segment.id),
          );
          return { results: results as T[] };
        }
        if (sql.includes("FROM memory_deletion_jobs")) {
          return { results: [...deletionJobs.values()] as T[] };
        }
        return { results: [] as T[] };
      },
      async first<T>() {
        return null as T | null;
      },
      async run() {
        if (sql.includes("INSERT OR IGNORE INTO memory_deletion_jobs")) {
          const [id, projectId, resourceId, , , guardProjectId, guardSegmentId] = values;
          const row = segments.get(String(guardSegmentId));
          if (!row || row.project_id !== String(guardProjectId) || row.deletion_state !== "pending_delete") {
            return { meta: { changes: 0 } };
          }
          deletionJobs.set(String(id), {
            id: String(id),
            project_id: String(projectId),
            resource_type: "segment",
            resource_id: String(resourceId),
            status: "pending",
          });
          return { meta: { changes: 1 } };
        }
        if (sql.includes("DELETE FROM memory_segments")) {
          const [, id] = values;
          const existed = segments.delete(String(id));
          return { meta: { changes: existed ? 1 : 0 } };
        }
        if (sql.includes("DELETE FROM memory_deletion_jobs")) {
          const [id] = values;
          deletionJobs.delete(String(id));
          return { meta: { changes: 1 } };
        }
        return { meta: { changes: 0 } };
      },
    });

    const db = {
      prepare(sql: string) {
        return {
          ...makeExec(sql, []),
          bind(...values: unknown[]) {
            return makeExec(sql, values);
          },
        };
      },
      async batch(statements: Array<{ run: () => Promise<{ meta: { changes: number } }> }>) {
        const results = [];
        for (const statement of statements) results.push(await statement.run());
        return results;
      },
    } as unknown as D1Database;

    const env = {
      DB: db,
      SEGMENTS_INDEX: { upsert: vi.fn(), query: vi.fn(), deleteByIds } as unknown as VectorizeIndex,
    } as Env;

    const result = await runRetentionSweep(env);
    expect(result).toEqual({ queued: 1, deleted: 1, failed: 0 });
    expect(deleteByIds).toHaveBeenCalledWith(["project:personal:pe_orphan"]);
    expect(segments.size).toBe(0);
    expect(deletionJobs.size).toBe(0);
  });
});

describe("profileJobsPerTick", () => {
  it("defaults to 2, honors valid overrides, clamps to 10, and rejects invalid values", () => {
    expect(profileJobsPerTick({})).toBe(2);
    expect(profileJobsPerTick({ PROFILE_JOBS_PER_TICK: "6" })).toBe(6);
    expect(profileJobsPerTick({ PROFILE_JOBS_PER_TICK: "50" })).toBe(10);
    expect(profileJobsPerTick({ PROFILE_JOBS_PER_TICK: "0" })).toBe(2);
    expect(profileJobsPerTick({ PROFILE_JOBS_PER_TICK: "-3" })).toBe(2);
    expect(profileJobsPerTick({ PROFILE_JOBS_PER_TICK: "2.5" })).toBe(2);
    expect(profileJobsPerTick({ PROFILE_JOBS_PER_TICK: "invalid" })).toBe(2);
  });
});
