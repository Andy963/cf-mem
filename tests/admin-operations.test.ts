import type { D1Database } from "@cloudflare/workers-types";
import { exportJWK, generateKeyPair, SignJWT, type CryptoKey, type JWK } from "jose";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { handleAdminRequest } from "../src/admin";
import type { StoredClaimRow } from "../src/db/d1";
import type { Env } from "../src/env";

const ACCESS_TEAM_DOMAIN = "https://ops-test.cloudflareaccess.com";
const ACCESS_AUDIENCE = "ops-test-audience";

let privateKey: CryptoKey;
let publicJwk: JWK;

interface JobRecord {
  id: string;
  project_id: string;
  source_app: string;
  workspace_id: string | null;
  status: "pending" | "processing" | "completed" | "failed" | "dead";
  attempt_count: number;
  last_error: string | null;
  next_attempt_at: number;
  lease_token: string | null;
  lease_expires_at: number | null;
  created_at: number;
  updated_at: number;
  evidence_segment_id: string;
  evidence_segment_ids_json: string | null;
}

type ClaimRecord = StoredClaimRow & { mutation_token: string | null };

interface AuditRecord {
  action: string;
  actor_email: string;
  reason: string | null;
  before_json: string;
  after_json: string;
}

class OpsDatabase {
  jobs: JobRecord[];
  claims: ClaimRecord[];
  audits: AuditRecord[] = [];
  vectorJobs: Array<{ project_id: string; claim_id: string; revision: number; lease_token: string | null }> = [];
  breaker = {
    consecutive_failures: 4,
    open_until_at: Date.now() + 300_000,
    last_error: "config_http_400",
    updated_at: 100,
  };
  missingJobsTable = false;
  failBreakerReset = false;
  injectApproveUniqueError = false;
  simulateConcurrentClaimChange = false;

  constructor(options: { jobs?: JobRecord[]; claims?: ClaimRecord[] } = {}) {
    this.jobs = options.jobs ?? [];
    this.claims = options.claims ?? [];
  }

  prepare(sql: string) {
    const values: unknown[] = [];
    const db = this;
    const statement = {
      sql,
      values,
      bind(...nextValues: unknown[]) {
        values.push(...nextValues);
        return this;
      },
      async first<T>() {
        if (sql.includes("FROM profile_extraction_jobs")) {
          if (db.missingJobsTable) throw new Error("D1_ERROR: no such table: profile_extraction_jobs");
          if (sql.includes("SELECT COUNT(*) AS total")) {
            return { total: db.filterJobs(sql, values).length } as T;
          }
          if (sql.includes("WHERE id = ?")) {
            const job = db.jobs.find((row) => row.id === values[0]);
            return (job ? { id: job.id, status: job.status } : null) as T;
          }
        }
        if (sql.includes("FROM llm_breaker_state")) {
          return { ...db.breaker } as T;
        }
        if (sql.includes("FROM memory_claim_vector_jobs")) {
          const [projectId, claimId, leaseToken] = values;
          const vj = db.vectorJobs.find(
            (row) => row.project_id === projectId && row.claim_id === claimId && row.lease_token === leaseToken,
          );
          return (vj
            ? {
              ...vj,
              operation: "upsert",
              claim_updated_at: 100,
              status: "processing",
              attempt_count: 0,
              last_error: null,
              next_attempt_at: 0,
              lease_expires_at: Date.now() + 60_000,
              created_at: 100,
              updated_at: 100,
            }
            : null) as T;
        }
        if (sql.includes("FROM memory_claims")) {
          if (sql.includes("AND status = 'active'") && sql.includes("AND id != ?")) {
            const [projectId, scopeKind, scopeId, category, type, subject, memoryKey, workspaceId, selfId] = values;
            const conflict = db.claims.find(
              (claim) => claim.project_id === projectId
                && claim.scope_kind === scopeKind
                && claim.scope_id === scopeId
                && claim.category === category
                && claim.type === type
                && claim.subject === subject
                && claim.memory_key === memoryKey
                && (claim.workspace_id ?? "") === (workspaceId ?? "")
                && claim.status === "active"
                && claim.id !== selfId,
            );
            return (conflict ? { id: conflict.id } : null) as T;
          }
          const claim = sql.includes("WHERE project_id = ? AND id = ?")
            ? db.claims.find((row) => row.project_id === values[0] && row.id === values[1])
            : db.claims.find((row) => row.id === values[0]);
          return (claim ? { ...claim, sources: "", tags: "" } : null) as T;
        }
        return null;
      },
      async all<T>() {
        if (sql.includes("FROM profile_extraction_jobs")) {
          if (db.missingJobsTable) throw new Error("D1_ERROR: no such table: profile_extraction_jobs");
          if (sql.includes("LIMIT ? OFFSET ?")) {
            const limit = Number(values[values.length - 2]);
            const offset = Number(values[values.length - 1]);
            const filtered = db.filterJobs(sql, values.slice(0, -2));
            return { results: filtered.slice(offset, offset + limit) as T[] };
          }
          if (sql.includes("SELECT id FROM profile_extraction_jobs")) {
            const limit = Number(values[values.length - 1]);
            const filtered = db.filterJobs(sql, values.slice(0, -1));
            return { results: filtered.slice(0, limit).map((row) => ({ id: row.id })) as T[] };
          }
        }
        return { results: [] as T[] };
      },
      async run() {
        if (sql.includes("UPDATE memory_claim_vector_jobs")) {
          const [leaseToken, , , projectId, claimId] = values;
          const vj = db.vectorJobs.find((row) => row.project_id === projectId && row.claim_id === claimId);
          if (!vj) return { meta: { changes: 0 } };
          vj.lease_token = String(leaseToken);
          return { meta: { changes: 1 } };
        }
        if (sql.includes("DELETE FROM memory_claim_vector_jobs")) {
          const [projectId, claimId] = values;
          const beforeLen = db.vectorJobs.length;
          db.vectorJobs = db.vectorJobs.filter((row) => !(row.project_id === projectId && row.claim_id === claimId));
          return { meta: { changes: beforeLen - db.vectorJobs.length } };
        }
        if (sql.includes("INSERT INTO llm_breaker_state")) {
          if (db.failBreakerReset) throw new Error("D1_ERROR: database unavailable");
          const now = Number(values[0]);
          db.breaker = {
            consecutive_failures: 0,
            open_until_at: null,
            last_error: null,
            updated_at: Math.max(db.breaker.updated_at + 1, now),
          };
          return { meta: { changes: 1 } };
        }
        if (sql.includes("UPDATE profile_extraction_jobs") && sql.includes("WHERE id = ?")) {
          const [nextAttemptAt, updatedAt, jobId] = values;
          const job = db.jobs.find((row) => row.id === jobId && (row.status === "failed" || row.status === "dead"));
          if (!job) return { meta: { changes: 0 } };
          job.status = "pending";
          job.attempt_count = 0;
          job.last_error = null;
          job.lease_token = null;
          job.lease_expires_at = null;
          job.next_attempt_at = Number(nextAttemptAt);
          job.updated_at = Number(updatedAt);
          return { meta: { changes: 1 } };
        }
        if (sql.includes("UPDATE profile_extraction_jobs") && sql.includes("WHERE id IN (")) {
          const [nextAttemptAt, updatedAt, ...ids] = values;
          const allowedStatuses = sql.includes("status IN ('dead', 'failed')") ? ["dead", "failed"] : ["dead"];
          let changes = 0;
          for (const id of ids) {
            const job = db.jobs.find((row) => row.id === id && allowedStatuses.includes(row.status));
            if (!job) continue;
            job.status = "pending";
            job.attempt_count = 0;
            job.last_error = null;
            job.lease_token = null;
            job.lease_expires_at = null;
            job.next_attempt_at = Number(nextAttemptAt);
            job.updated_at = Number(updatedAt);
            changes += 1;
          }
          return { meta: { changes } };
        }
        return { meta: { changes: 0 } };
      },
    };
    return statement;
  }

  async batch(statements: Array<{ sql: string; values: unknown[] }>) {
    if (this.injectApproveUniqueError) {
      throw new Error("D1_ERROR: UNIQUE constraint failed: memory_claims.project_id");
    }
    if (this.simulateConcurrentClaimChange) {
      return statements.map(() => ({ success: true, meta: { changes: 0 } }));
    }
    const guard = statements[0];
    const [nextToken, nextUpdatedAt, claimId, projectId, expectedToken] = guard.values;
    const claim = this.claims.find(
      (row) => row.id === claimId
        && row.project_id === projectId
        && row.mutation_token === (expectedToken ?? null)
        && (!guard.sql.includes("status = 'proposed'") || row.status === "proposed"),
    );
    if (!claim) {
      return statements.map(() => ({ success: true, meta: { changes: 0 } }));
    }
    claim.mutation_token = String(nextToken);
    claim.updated_at = Number(nextUpdatedAt);
    const updateStmt = statements[1];
    if (updateStmt?.sql.includes("SET status = 'active', provenance = 'user_confirmed'")) {
      claim.status = "active";
      claim.provenance = "user_confirmed";
      this.vectorJobs.push({ project_id: claim.project_id, claim_id: claim.id, revision: 1, lease_token: null });
    }
    const auditStmt = statements[2];
    if (auditStmt?.sql.includes("INSERT INTO memory_claim_audit_log")) {
      this.audits.push({
        action: String(auditStmt.values[3]),
        actor_email: String(auditStmt.values[4]),
        reason: auditStmt.values[5] as string | null,
        before_json: String(auditStmt.values[6]),
        after_json: String(auditStmt.values[7]),
      });
    }
    return statements.map(() => ({ success: true, meta: { changes: 1 } }));
  }

  private filterJobs(sql: string, bindings: unknown[]): JobRecord[] {
    let idx = 0;
    let projectId: string | null = null;
    let status: string | null = null;
    let since: number | null = null;
    if (sql.includes("project_id = ?")) projectId = String(bindings[idx++]);
    if (sql.includes("status = ?")) status = String(bindings[idx++]);
    if (sql.includes("updated_at >= ?")) since = Number(bindings[idx++]);

    return this.jobs
      .filter((row) => {
        if (projectId && row.project_id !== projectId) return false;
        if (status && row.status !== status) return false;
        if (sql.includes("status = 'dead'") && row.status !== "dead") return false;
        if (sql.includes("status IN ('dead', 'failed')") && row.status !== "dead" && row.status !== "failed") return false;
        if (since !== null && row.updated_at < since) return false;
        return true;
      })
      .sort((a, b) => (b.updated_at - a.updated_at) || b.id.localeCompare(a.id));
  }
}

function makeJob(overrides: Partial<JobRecord> = {}): JobRecord {
  return {
    id: "job_1",
    project_id: "cf-mem",
    source_app: "codex",
    workspace_id: "repo-cf-mem",
    status: "dead",
    attempt_count: 8,
    last_error: "extractor_http_400:model_not_found",
    next_attempt_at: 1000,
    lease_token: "lease-1",
    lease_expires_at: 2000,
    created_at: 1000,
    updated_at: 2000,
    evidence_segment_id: "seg_1",
    evidence_segment_ids_json: JSON.stringify(["seg_1", "seg_2", "seg_3"]),
    ...overrides,
  };
}

function makeClaim(overrides: Partial<ClaimRecord> = {}): ClaimRecord {
  return {
    id: "claim_proposed_1",
    project_id: "cf-mem",
    scope_kind: "project",
    scope_id: "cf-mem",
    category: "rule",
    type: "instruction",
    subject: "Branching",
    memory_key: "git.branch",
    value_json: JSON.stringify("dev"),
    canonical_text: "Always develop on dev.",
    status: "proposed",
    provenance: "derived",
    confidence: 0.85,
    valid_from: null,
    valid_until: null,
    superseded_by: null,
    applicability: "workspace",
    workspace_id: "repo-cf-mem",
    use_count: 0,
    last_used_at: null,
    created_at: 100,
    updated_at: 100,
    mutation_token: null,
    ...overrides,
  };
}

beforeAll(async () => {
  const keyPair = await generateKeyPair("RS256");
  privateKey = keyPair.privateKey;
  publicJwk = await exportJWK(keyPair.publicKey);
  publicJwk.kid = "ops-test-key";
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

async function adminRequest(
  db: OpsDatabase,
  method: string,
  path: string,
  options: { body?: unknown; origin?: string | null; omitJwt?: boolean; envOverrides?: Partial<Env> } = {},
): Promise<Response> {
  const token = await new SignJWT({ email: "admin@example.com" })
    .setProtectedHeader({ alg: "RS256", kid: publicJwk.kid })
    .setIssuer(ACCESS_TEAM_DOMAIN)
    .setAudience(ACCESS_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime("5m")
    .sign(privateKey);

  const headers = new Headers();
  if (!options.omitJwt) {
    headers.set("Cf-Access-Jwt-Assertion", token);
    headers.set("Cf-Access-Authenticated-User-Email", "admin@example.com");
  }
  if (method !== "GET" && options.origin !== null) {
    headers.set("Origin", options.origin ?? "https://cf-mem.test");
  }
  if (options.body !== undefined) {
    headers.set("Content-Type", "application/json");
  }
  return handleAdminRequest(
    new Request(`https://cf-mem.test${path}`, {
      method,
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    }),
    {
      DB: db as unknown as D1Database,
      SEGMENTS_INDEX: {} as Env["SEGMENTS_INDEX"],
      ADMIN_ALLOWED_EMAIL: "admin@example.com",
      ADMIN_ACCESS_TEAM_DOMAIN: ACCESS_TEAM_DOMAIN,
      ADMIN_ACCESS_AUD: ACCESS_AUDIENCE,
      ...options.envOverrides,
    } as Env,
  );
}

describe("Admin Operations APIs", () => {
  it("lists, filters, and paginates extraction jobs with evidence counts", async () => {
    const db = new OpsDatabase({
      jobs: [
        makeJob({ id: "job_1", project_id: "cf-mem", status: "dead", updated_at: 3000, evidence_segment_ids_json: JSON.stringify(["s1", "s2"]) }),
        makeJob({ id: "job_2", project_id: "ads", status: "failed", updated_at: 2000, evidence_segment_ids_json: "not-json" }),
        makeJob({ id: "job_3", project_id: "cf-mem", status: "completed", updated_at: 1000, last_error: null, evidence_segment_ids_json: null }),
      ],
    });

    const allRes = await adminRequest(db, "GET", "/admin/api/jobs");
    expect(allRes.status).toBe(200);
    expect(allRes.headers.get("Cache-Control")).toBe("no-store");
    const allBody = await allRes.json() as { ok: boolean; total: number; jobs: Array<{ id: string; evidence_count: number }> };
    expect(allBody.ok).toBe(true);
    expect(allBody.total).toBe(3);
    expect(allBody.jobs.map((job) => [job.id, job.evidence_count])).toEqual([
      ["job_1", 2],
      ["job_2", 1],
      ["job_3", 1],
    ]);

    const filteredRes = await adminRequest(db, "GET", "/admin/api/jobs?status=dead&project_id=cf-mem");
    const filteredBody = await filteredRes.json() as { total: number; jobs: Array<{ id: string }> };
    expect(filteredBody.total).toBe(1);
    expect(filteredBody.jobs[0]?.id).toBe("job_1");

    const badStatus = await adminRequest(db, "GET", "/admin/api/jobs?status=unknown");
    expect(badStatus.status).toBe(400);
    const badPage = await adminRequest(db, "GET", "/admin/api/jobs?page=0");
    expect(badPage.status).toBe(400);

    db.missingJobsTable = true;
    const preMigration = await adminRequest(db, "GET", "/admin/api/jobs");
    expect(preMigration.status).toBe(200);
    expect(await preMigration.json()).toEqual({ ok: true, page: 1, page_size: 25, total: 0, jobs: [] });
  });

  it("retries a single failed or dead job and rejects non-retryable states or bad origins", async () => {
    const db = new OpsDatabase({
      jobs: [
        makeJob({ id: "job_dead", status: "dead", attempt_count: 8, last_error: "boom" }),
        makeJob({ id: "job_done", status: "completed", attempt_count: 1, last_error: null }),
      ],
    });

    const crossOrigin = await adminRequest(db, "POST", "/admin/api/jobs/job_dead/retry", { origin: "https://evil.test" });
    expect(crossOrigin.status).toBe(403);

    const noAuth = await adminRequest(db, "POST", "/admin/api/jobs/job_dead/retry", { omitJwt: true });
    expect(noAuth.status).toBe(403);

    const badEncoding = await adminRequest(db, "POST", "/admin/api/jobs/%E0%A4%A/retry");
    expect(badEncoding.status).toBe(400);

    const missing = await adminRequest(db, "POST", "/admin/api/jobs/missing/retry");
    expect(missing.status).toBe(404);

    const completed = await adminRequest(db, "POST", "/admin/api/jobs/job_done/retry");
    expect(completed.status).toBe(409);

    const okRes = await adminRequest(db, "POST", "/admin/api/jobs/job_dead/retry");
    expect(okRes.status).toBe(200);
    expect(await okRes.json()).toEqual({ ok: true, id: "job_dead", status: "pending" });
    expect(db.jobs[0]).toMatchObject({
      status: "pending",
      attempt_count: 0,
      last_error: null,
      lease_token: null,
      lease_expires_at: null,
    });
  });

  it("enforces bounds and filters on bounded batch retry-dead", async () => {
    const db = new OpsDatabase({
      jobs: [
        makeJob({ id: "dead_1", project_id: "cf-mem", status: "dead", updated_at: 3000 }),
        makeJob({ id: "dead_2", project_id: "cf-mem", status: "dead", updated_at: 2000 }),
        makeJob({ id: "failed_1", project_id: "cf-mem", status: "failed", updated_at: 2500 }),
        makeJob({ id: "dead_other", project_id: "ads", status: "dead", updated_at: 4000 }),
        makeJob({ id: "proc_1", project_id: "cf-mem", status: "processing", updated_at: 5000 }),
      ],
    });

    expect((await adminRequest(db, "POST", "/admin/api/jobs/retry-dead", { body: { limit: 0 } })).status).toBe(400);
    expect((await adminRequest(db, "POST", "/admin/api/jobs/retry-dead", { body: { limit: 51 } })).status).toBe(400);
    expect((await adminRequest(db, "POST", "/admin/api/jobs/retry-dead", { body: { limit: 1.5 } })).status).toBe(400);
    expect((await adminRequest(db, "POST", "/admin/api/jobs/retry-dead", { body: { since: -1 } })).status).toBe(400);
    expect((await adminRequest(db, "POST", "/admin/api/jobs/retry-dead", { body: { include_failed: "yes" } })).status).toBe(400);
    expect((await adminRequest(db, "POST", "/admin/api/jobs/retry-dead", { body: {}, origin: "https://evil.test" })).status).toBe(403);

    // Retry only 1 dead job in cf-mem with updated_at >= 2500 (selects dead_1 only).
    const firstBatch = await adminRequest(db, "POST", "/admin/api/jobs/retry-dead", {
      body: { limit: 1, project_id: "cf-mem", since: 2500, include_failed: false },
    });
    expect(firstBatch.status).toBe(200);
    expect(await firstBatch.json()).toEqual({ ok: true, retried: 1 });
    expect(db.jobs.find((job) => job.id === "dead_1")?.status).toBe("pending");
    expect(db.jobs.find((job) => job.id === "dead_2")?.status).toBe("dead");
    expect(db.jobs.find((job) => job.id === "failed_1")?.status).toBe("failed");
    expect(db.jobs.find((job) => job.id === "dead_other")?.status).toBe("dead");

    // Retry remaining dead + failed in cf-mem; processing and other project remain untouched.
    const secondBatch = await adminRequest(db, "POST", "/admin/api/jobs/retry-dead", {
      body: { limit: 10, project_id: "cf-mem", include_failed: true },
    });
    expect(secondBatch.status).toBe(200);
    expect(await secondBatch.json()).toEqual({ ok: true, retried: 2 });
    expect(db.jobs.find((job) => job.id === "dead_2")?.status).toBe("pending");
    expect(db.jobs.find((job) => job.id === "failed_1")?.status).toBe("pending");
    expect(db.jobs.find((job) => job.id === "proc_1")?.status).toBe("processing");
    expect(db.jobs.find((job) => job.id === "dead_other")?.status).toBe("dead");
  });

  it("resets LLM breaker state with CSRF protection and surfaces D1 errors", async () => {
    const db = new OpsDatabase();

    const csrf = await adminRequest(db, "POST", "/admin/api/breaker/reset", { origin: "https://evil.test" });
    expect(csrf.status).toBe(403);

    const res = await adminRequest(db, "POST", "/admin/api/breaker/reset");
    expect(res.status).toBe(200);
    const body = await res.json() as { ok: boolean; llm_breaker: { is_open: boolean; consecutive_failures: number; last_error: string | null } };
    expect(body.ok).toBe(true);
    expect(body.llm_breaker.is_open).toBe(false);
    expect(body.llm_breaker.consecutive_failures).toBe(0);
    expect(body.llm_breaker.last_error).toBeNull();

    db.failBreakerReset = true;
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const failed = await adminRequest(db, "POST", "/admin/api/breaker/reset");
    expect(failed.status).toBe(502);
  });

  it("approves proposed claims atomically, records audit, and rejects non-proposed or conflicting claims", async () => {
    const upsertMock = vi.fn(async () => undefined);
    const aiRunMock = vi.fn(async () => ({ data: [[0.1, 0.2]] }));
    const db = new OpsDatabase({
      claims: [
        makeClaim({ id: "claim_proposed_1", status: "proposed", provenance: "derived" }),
        makeClaim({ id: "claim_active_other", subject: "Other", memory_key: "other.key", status: "active" }),
      ],
    });

    const csrf = await adminRequest(db, "POST", "/admin/api/claims/claim_proposed_1/approve", { body: {}, origin: "https://evil.test" });
    expect(csrf.status).toBe(403);

    const extraPath = await adminRequest(db, "POST", "/admin/api/claims/claim_proposed_1/approve/extra", { body: {} });
    expect(extraPath.status).toBe(405);

    const nonProposed = await adminRequest(db, "POST", "/admin/api/claims/claim_active_other/approve", { body: {} });
    expect(nonProposed.status).toBe(409);

    const okRes = await adminRequest(db, "POST", "/admin/api/claims/claim_proposed_1/approve", {
      body: { reason: "Verified rule" },
      envOverrides: {
        AI: { run: aiRunMock } as unknown as Env["AI"],
        CLAIMS_INDEX: { upsert: upsertMock, query: vi.fn() },
      },
    });
    expect(okRes.status).toBe(200);
    const body = await okRes.json() as { ok: boolean; claim: { status: string; provenance: string } };
    expect(body.ok).toBe(true);
    expect(body.claim.status).toBe("active");
    expect(body.claim.provenance).toBe("user_confirmed");
    expect(db.audits).toHaveLength(1);
    expect(db.audits[0]).toMatchObject({
      action: "approve",
      actor_email: "admin@example.com",
      reason: "Verified rule",
    });
    expect(upsertMock).toHaveBeenCalledOnce();

    // Active identity collision pre-check returns 409.
    db.claims.push(makeClaim({ id: "claim_proposed_dup", status: "proposed" }));
    const conflictRes = await adminRequest(db, "POST", "/admin/api/claims/claim_proposed_dup/approve", { body: {} });
    expect(conflictRes.status).toBe(409);

    // Concurrent UNIQUE constraint error during batch also maps to 409.
    const raceDb = new OpsDatabase({ claims: [makeClaim({ id: "claim_race", status: "proposed" })] });
    raceDb.injectApproveUniqueError = true;
    const raceRes = await adminRequest(raceDb, "POST", "/admin/api/claims/claim_race/approve", { body: {} });
    expect(raceRes.status).toBe(409);

    // Optimistic lock loss during approve returns 409 with zero audit or vector side effects.
    const staleDb = new OpsDatabase({ claims: [makeClaim({ id: "claim_stale", status: "proposed" })] });
    staleDb.simulateConcurrentClaimChange = true;
    const staleUpsert = vi.fn(async () => undefined);
    const staleRes = await adminRequest(staleDb, "POST", "/admin/api/claims/claim_stale/approve", {
      body: { reason: "Concurrent race" },
      envOverrides: {
        AI: { run: aiRunMock } as unknown as Env["AI"],
        CLAIMS_INDEX: { upsert: staleUpsert, query: vi.fn() },
      },
    });
    expect(staleRes.status).toBe(409);
    expect(staleDb.audits).toHaveLength(0);
    expect(staleUpsert).not.toHaveBeenCalled();
  });

  it("enforces consistent 403 CSRF errors across pre-existing admin write routes", async () => {
    const db = new OpsDatabase();
    const cleanup = await adminRequest(db, "POST", "/admin/api/vector/orphans/cleanup", { body: { ids: [] }, origin: "https://evil.test" });
    const promptsSave = await adminRequest(db, "PUT", "/admin/api/prompts", {
      body: { extractor_instructions: "a", verifier_instructions: "b" },
      origin: "https://evil.test",
    });
    const promptsTest = await adminRequest(db, "POST", "/admin/api/prompts/test", {
      body: { evidence_text: "hello" },
      origin: "https://evil.test",
    });
    expect(cleanup.status).toBe(403);
    expect(promptsSave.status).toBe(403);
    expect(promptsTest.status).toBe(403);
  });
});
