import type { D1Database } from "@cloudflare/workers-types";
import { exportJWK, generateKeyPair, SignJWT, type CryptoKey, type JWK } from "jose";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { handleAdminRequest } from "../src/admin";
import type { Env } from "../src/env";
import { markSegmentsExtractionFailed } from "../src/memory/nudge";

const ACCESS_TEAM_DOMAIN = "https://pipeline-health-test.cloudflareaccess.com";
const ACCESS_AUDIENCE = "pipeline-health-test-audience";

let privateKey: CryptoKey;
let publicJwk: JWK;

beforeAll(async () => {
  const keyPair = await generateKeyPair("RS256");
  privateKey = keyPair.privateKey;
  publicJwk = await exportJWK(keyPair.publicKey);
  publicJwk.kid = "pipeline-health-key";
  publicJwk.alg = "RS256";
  publicJwk.use = "sig";
});

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ keys: [publicJwk] }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  })));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function createToken(): Promise<string> {
  return new SignJWT({ email: "admin@example.com" })
    .setProtectedHeader({ alg: "RS256", kid: publicJwk.kid })
    .setIssuer(ACCESS_TEAM_DOMAIN)
    .setAudience(ACCESS_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime("5m")
    .sign(privateKey);
}

describe("markSegmentsExtractionFailed", () => {
  it("deduplicates ids and updates extract_failed_count in 50-id IN batches", async () => {
    const calls: Array<{ sql: string; values: unknown[] }> = [];
    const db = {
      prepare(sql: string) {
        return {
          bind(...values: unknown[]) {
            return {
              async run() {
                calls.push({ sql, values });
                return { meta: { changes: values.length - 1 } };
              },
            };
          },
        };
      },
    } as unknown as D1Database;

    const ids = Array.from({ length: 60 }, (_, index) => `seg_${index}`);
    await markSegmentsExtractionFailed({ DB: db } as Env, "cf-mem", [...ids, "seg_0", "seg_1", ""]);

    expect(calls).toHaveLength(2);
    expect(calls[0]?.sql).toContain("WHERE project_id = ? AND id IN (");
    expect(calls[0]?.values).toHaveLength(51);
    expect(calls[0]?.values[0]).toBe("cf-mem");
    expect(calls[1]?.values).toHaveLength(11);
    expect(calls[1]?.values[0]).toBe("cf-mem");
  });
});

describe("GET /admin/api/overview pipeline health", () => {
  it("returns breaker, extraction job, vector job, and deletion job telemetry", async () => {
    const now = Date.now();
    const db = {
      prepare(sql: string) {
        return {
          async first() {
            if (sql.includes("FROM llm_breaker_state")) {
              return {
                consecutive_failures: 4,
                open_until_at: now + 60_000,
                last_error: "config_http_400",
                updated_at: now - 1_000,
              };
            }
            if (sql.includes("FROM profile_extraction_jobs WHERE status IN")) {
              return { last_error: "extractor_http_400:model_not_found", updated_at: now - 500 };
            }
            if (sql.includes("FROM memory_claim_vector_jobs")) return { cnt: 3 };
            if (sql.includes("FROM memory_segment_vector_jobs")) return { cnt: 2 };
            if (sql.includes("FROM memory_deletion_jobs")) return { cnt: 1 };
            return null;
          },
          async all() {
            if (sql.includes("FROM memory_claims") && sql.includes("GROUP BY project_id")) {
              return {
                results: [
                  { project_id: "ads", claims_total: 7, claims_active: 6, newest_update_at: now - 2_000 },
                  { project_id: "cf-mem", claims_total: 3, claims_active: 2, newest_update_at: now },
                ],
              };
            }
            if (sql.includes("FROM memory_segments") && sql.includes("GROUP BY project_id")) {
              return {
                results: [
                  { project_id: "ads", segments_total: 15, segments_pending_deletion: 1, storage_bytes: 3072, newest_update_at: now - 1_000 },
                  { project_id: "cf-mem", segments_total: 5, segments_pending_deletion: 0, storage_bytes: 1024, newest_update_at: now - 3_000 },
                ],
              };
            }
            if (sql.includes("FROM profile_extraction_jobs GROUP BY status")) {
              return {
                results: [
                  { status: "pending", cnt: 2 },
                  { status: "failed", cnt: 3 },
                  { status: "dead", cnt: 15 },
                  { status: "completed", cnt: 40 },
                ],
              };
            }
            return { results: [] };
          },
        };
      },
    } as unknown as D1Database;

    const token = await createToken();
    const response = await handleAdminRequest(
      new Request("https://cf-mem.test/admin/api/overview", {
        headers: {
          "Cf-Access-Jwt-Assertion": token,
          "Cf-Access-Authenticated-User-Email": "admin@example.com",
        },
      }),
      {
        DB: db,
        ADMIN_ALLOWED_EMAIL: "admin@example.com",
        ADMIN_ACCESS_TEAM_DOMAIN: ACCESS_TEAM_DOMAIN,
        ADMIN_ACCESS_AUD: ACCESS_AUDIENCE,
      } as Env,
    );

    expect(response.status).toBe(200);
    const body = await response.json() as {
      ok: boolean;
      summary: {
        claims_total: number;
        claims_active: number;
        segments_total: number;
        segments_pending_deletion: number;
        storage_bytes: number;
        projects_total: number;
        newest_update_at: number | null;
      };
      projects: Array<{ project_id: string; claims_total: number; segments_total: number; storage_bytes: number; newest_update_at: number | null }>;
      pipeline: {
        llm_breaker: { is_open: boolean; consecutive_failures: number; last_error: string | null };
        extraction_jobs: { pending: number; failed: number; dead: number; completed: number; latest_failure_error: string | null };
        vector_jobs: { claim_pending_or_failed: number; segment_pending_or_failed: number };
        deletion_jobs: { pending_or_failed: number };
      };
    };
    expect(body.ok).toBe(true);
    expect(body.summary).toEqual({
      claims_total: 10,
      claims_active: 8,
      segments_total: 20,
      segments_pending_deletion: 1,
      storage_bytes: 4096,
      projects_total: 2,
      newest_update_at: now,
    });
    expect(body.projects.map((project) => project.project_id)).toEqual(["cf-mem", "ads"]);
    expect(body.pipeline.llm_breaker.is_open).toBe(true);
    expect(body.pipeline.llm_breaker.consecutive_failures).toBe(4);
    expect(body.pipeline.llm_breaker.last_error).toBe("config_http_400");
    expect(body.pipeline.extraction_jobs).toMatchObject({
      pending: 2,
      processing: 0,
      failed: 3,
      dead: 15,
      completed: 40,
      latest_failure_error: "extractor_http_400:model_not_found",
    });
    expect(body.pipeline.vector_jobs).toEqual({
      claim_pending_or_failed: 3,
      segment_pending_or_failed: 2,
    });
    expect(body.pipeline.deletion_jobs).toEqual({ pending_or_failed: 1 });
  });

  it("falls back to zeroed pipeline metrics when optional tables are not yet migrated", async () => {
    const db = {
      prepare(sql: string) {
        return {
          async first() {
            throw new Error("D1_ERROR: no such table: llm_breaker_state");
          },
          async all() {
            if (sql.includes("FROM memory_claims") && sql.includes("GROUP BY project_id")) {
              return { results: [{ project_id: "cf-mem", claims_total: 1, claims_active: 1, newest_update_at: null }] };
            }
            if (sql.includes("FROM memory_segments") && sql.includes("GROUP BY project_id")) {
              return { results: [] };
            }
            if (sql.includes("FROM profile_extraction_jobs")) {
              throw new Error("D1_ERROR: no such table: profile_extraction_jobs");
            }
            return { results: [] };
          },
        };
      },
    } as unknown as D1Database;

    const token = await createToken();
    const response = await handleAdminRequest(
      new Request("https://cf-mem.test/admin/api/overview", {
        headers: {
          "Cf-Access-Jwt-Assertion": token,
          "Cf-Access-Authenticated-User-Email": "admin@example.com",
        },
      }),
      {
        DB: db,
        ADMIN_ALLOWED_EMAIL: "admin@example.com",
        ADMIN_ACCESS_TEAM_DOMAIN: ACCESS_TEAM_DOMAIN,
        ADMIN_ACCESS_AUD: ACCESS_AUDIENCE,
      } as Env,
    );

    expect(response.status).toBe(200);
    const body = await response.json() as { pipeline: { llm_breaker: { is_open: boolean }; extraction_jobs: { dead: number } } };
    expect(body.pipeline.llm_breaker.is_open).toBe(false);
    expect(body.pipeline.extraction_jobs.dead).toBe(0);
  });
});
