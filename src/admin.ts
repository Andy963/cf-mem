import type { Env } from "./env";
import type { StoredClaimRow } from "./db/d1";
import { getEmbeddingModel } from "./ai/embedding";
import { tryResolveExtractorLlmConfig } from "./ai/llm";
import { getRerankModel } from "./ai/rerank";
import { jsonResponse, parseJson, textResponse } from "./api/http";
import { CLAIM_CATEGORIES, type ClaimCategory } from "./memory/claims";
import {
  DEFAULT_EXTRACTOR_INSTRUCTIONS,
  DEFAULT_VERIFIER_INSTRUCTIONS,
  loadPromptConfig,
  profileJobsPerTick,
  savePromptConfig,
  runExtractionTest,
} from "./memory/profile";
import { rawMemoryRetentionDays } from "./memory/retention";
import { DASHBOARD_HTML } from "./admin/ui";
import { reconcileClaimVectorNow } from "./memory/claim-reconciliation";
import { cleanupOrphanSegmentVectors } from "./memory/segment-reconciliation";
import { adminAccessConfigured, verifyAdminAccess, type AdminIdentity } from "./admin-access";
import { readBoolEnv } from "./utils";

interface OverviewRow {
  claims_total: number;
  claims_active: number;
  segments_total: number;
  segments_pending_deletion: number;
  storage_bytes: number;
  projects_total: number;
  newest_update_at: number | null;
}

interface ProjectRow {
  project_id: string;
  claims_total: number;
  segments_total: number;
  storage_bytes: number;
  newest_update_at: number | null;
}

interface BreakerStateRow {
  consecutive_failures: number;
  open_until_at: number | null;
  last_error: string | null;
  updated_at: number | null;
}

interface StatusCountRow {
  status: string;
  cnt: number;
}

interface LatestJobFailureRow {
  last_error: string | null;
  updated_at: number | null;
}

interface CountRow {
  cnt: number;
}

export interface PipelineHealth {
  llm_breaker: {
    consecutive_failures: number;
    open_until_at: number | null;
    is_open: boolean;
    last_error: string | null;
    updated_at: number | null;
  };
  extraction_jobs: {
    pending: number;
    processing: number;
    failed: number;
    dead: number;
    completed: number;
    latest_failure_error: string | null;
    latest_failure_at: number | null;
  };
  vector_jobs: {
    claim_pending_or_failed: number;
    segment_pending_or_failed: number;
  };
  deletion_jobs: {
    pending_or_failed: number;
  };
}

export interface AdminRuntimeConfig {
  extractor_configured: boolean;
  extractor_model: string | null;
  extractor_api_base: string | null;
  extractor_protocol: string;
  embedding_model: string;
  rerank_model: string;
  rerank_default_enabled: boolean;
  profile_jobs_per_tick: number;
  raw_memory_retention_days: number;
}

const CLAIM_STATUSES = ["active", "superseded", "retracted", "proposed"] as const;
const CLAIM_TYPES = ["preference", "instruction", "decision", "profile"] as const;
const CLAIM_PAGE_SIZE = 25;

interface AdminClaimRow {
  id: string;
  project_id: string;
  scope_kind: string;
  scope_id: string;
  category: string;
  type: string;
  subject: string;
  memory_key: string;
  value_json: string;
  canonical_text: string;
  status: string;
  provenance: string;
  confidence: number;
  applicability: string;
  workspace_id: string | null;
  use_count: number;
  last_used_at: number | null;
  created_at: number;
  updated_at: number;
  sources: string;
  tags: string;
}

interface ClaimEvidenceRow {
  segment_id: string;
  relation: string;
  created_at: number;
  text: string | null;
  metadata_json: string | null;
  deletion_state: string | null;
  source_app: string | null;
}

interface ClaimAuditRow {
  action: string;
  actor_email: string;
  reason: string | null;
  created_at: number;
}

type MutableAdminClaimRow = StoredClaimRow & { mutation_token: string | null };

interface ClaimListFilters {
  page: number;
  projectId: string | null;
  category: ClaimCategory | null;
  status: (typeof CLAIM_STATUSES)[number] | null;
  type: (typeof CLAIM_TYPES)[number] | null;
  search: string | null;
}

function requireSameOrigin(request: Request): void {
  const origin = request.headers.get("Origin");
  if (!origin || origin !== new URL(request.url).origin) throw new Error("Cross-origin admin writes are not allowed");
}

function optionalReason(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string" || value.trim().length > 1_000) throw new Error("reason must be at most 1000 characters");
  return value.trim() || null;
}

function claimAuditSnapshot(claim: StoredClaimRow): Record<string, unknown> {
  return {
    canonical_text: claim.canonical_text,
    value_json: claim.value_json,
    status: claim.status,
    valid_until: claim.valid_until,
    updated_at: claim.updated_at,
  };
}

function claimAuditStatement(
  env: Env,
  claim: Pick<StoredClaimRow, "id" | "project_id">,
  actorEmail: string,
  action: "edit" | "retract" | "tag_add" | "tag_remove" | "delete",
  reason: string | null,
  before: unknown,
  after: unknown,
  mutationAt: number,
  mutationToken: string,
): D1PreparedStatement {
  return env.DB.prepare(
    `INSERT INTO memory_claim_audit_log (id, project_id, claim_id, action, actor_email, reason, before_json, after_json, created_at)
     SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?
     WHERE EXISTS (
       SELECT 1 FROM memory_claims WHERE id = ? AND project_id = ? AND mutation_token = ?
     )`,
  ).bind(
    `claim_audit_${crypto.randomUUID()}`,
    claim.project_id,
    claim.id,
    action,
    actorEmail,
    reason,
    JSON.stringify(before),
    JSON.stringify(after),
    mutationAt,
    claim.id,
    claim.project_id,
    mutationToken,
  );
}

function claimMutationGuardStatement(
  env: Env,
  claim: Pick<MutableAdminClaimRow, "id" | "project_id" | "mutation_token">,
  mutationAt: number,
  mutationToken: string,
): D1PreparedStatement {
  return env.DB.prepare(
    "UPDATE memory_claims SET mutation_token = ?, updated_at = ? WHERE id = ? AND project_id = ? AND mutation_token IS ?",
  ).bind(mutationToken, mutationAt, claim.id, claim.project_id, claim.mutation_token);
}

async function findAdminClaim(env: Env, claimId: string): Promise<MutableAdminClaimRow | null> {
  return env.DB.prepare(
    `SELECT id, project_id, scope_kind, scope_id, category, type, subject, memory_key, value_json, canonical_text, status, provenance, confidence, valid_from, valid_until, superseded_by, applicability, workspace_id, use_count, last_used_at, created_at, updated_at, mutation_token
     FROM memory_claims WHERE id = ?`,
  ).bind(claimId).first<MutableAdminClaimRow>();
}

async function requireAdminClaim(env: Env, claimId: string): Promise<MutableAdminClaimRow> {
  const claim = await findAdminClaim(env, claimId);
  if (!claim) throw new Error("Claim not found");
  return claim;
}

async function updateAdminClaim(env: Env, actorEmail: string, claimId: string, body: unknown): Promise<void> {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("Request body must be an object");
  const input = body as Record<string, unknown>;
  const canonicalText = input.canonical_text;
  if (typeof canonicalText !== "string" || !canonicalText.trim() || canonicalText.trim().length > 4_000) {
    throw new Error("canonical_text must be 1 to 4000 characters");
  }
  if (input.value === undefined) throw new Error("value is required");
  let valueJson: string;
  try {
    valueJson = JSON.stringify(input.value);
    if (valueJson === undefined) throw new Error();
    JSON.parse(valueJson);
  } catch {
    throw new Error("value must be JSON-serializable");
  }
  const reason = optionalReason(input.reason);
  const claim = await requireAdminClaim(env, claimId);
  const before = claimAuditSnapshot(claim);
  const mutationAt = Date.now();
  const mutationToken = crypto.randomUUID();
  const normalizedText = canonicalText.trim();
  if (claim.canonical_text === normalizedText && claim.value_json === valueJson) return;
  const after = { ...before, canonical_text: normalizedText, value_json: valueJson, updated_at: mutationAt };
  const results = await env.DB.batch([
    claimMutationGuardStatement(env, claim, mutationAt, mutationToken),
    env.DB.prepare("UPDATE memory_claims SET canonical_text = ?, value_json = ? WHERE id = ? AND project_id = ? AND mutation_token = ?")
      .bind(normalizedText, valueJson, claim.id, claim.project_id, mutationToken),
    claimAuditStatement(env, claim, actorEmail, "edit", reason, before, after, mutationAt, mutationToken),
  ]);
  if (results[0].meta.changes === 0) return;
  await reconcileClaimVectorNow(env, claim.project_id, claim.id);
}

async function retractAdminClaim(env: Env, actorEmail: string, claimId: string, body: unknown): Promise<void> {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("Request body must be an object");
  const reason = optionalReason((body as Record<string, unknown>).reason);
  const claim = await requireAdminClaim(env, claimId);
  if (claim.status === "retracted") return;
  const before = claimAuditSnapshot(claim);
  const mutationAt = Date.now();
  const mutationToken = crypto.randomUUID();
  const after = { ...before, status: "retracted", valid_until: claim.valid_until ?? mutationAt, updated_at: mutationAt };
  const results = await env.DB.batch([
    claimMutationGuardStatement(env, claim, mutationAt, mutationToken),
    env.DB.prepare("UPDATE memory_claims SET status = 'retracted', valid_until = COALESCE(valid_until, ?) WHERE id = ? AND project_id = ? AND mutation_token = ?")
      .bind(mutationAt, claim.id, claim.project_id, mutationToken),
    claimAuditStatement(env, claim, actorEmail, "retract", reason, before, after, mutationAt, mutationToken),
  ]);
  if (results[0].meta.changes === 0) return;
  await reconcileClaimVectorNow(env, claim.project_id, claim.id);
}

async function deleteAdminClaim(env: Env, actorEmail: string, claimId: string, body: unknown): Promise<void> {
  const reason = body && typeof body === "object" && !Array.isArray(body)
    ? optionalReason((body as Record<string, unknown>).reason)
    : null;
  const claim = await findAdminClaim(env, claimId);
  if (!claim) return;
  const before = claimAuditSnapshot(claim);
  const mutationAt = Date.now();
  const mutationToken = crypto.randomUUID();
  const results = await env.DB.batch([
    claimMutationGuardStatement(env, claim, mutationAt, mutationToken),
    env.DB.prepare(`DELETE FROM memory_claim_tags
                    WHERE project_id = ? AND claim_id = ?
                      AND EXISTS (SELECT 1 FROM memory_claims WHERE id = ? AND project_id = ? AND mutation_token = ?)`)
      .bind(claim.project_id, claim.id, claim.id, claim.project_id, mutationToken),
    env.DB.prepare(`DELETE FROM memory_evidence
                    WHERE project_id = ? AND claim_id = ?
                      AND EXISTS (SELECT 1 FROM memory_claims WHERE id = ? AND project_id = ? AND mutation_token = ?)`)
      .bind(claim.project_id, claim.id, claim.id, claim.project_id, mutationToken),
    claimAuditStatement(env, claim, actorEmail, "delete", reason, before, null, mutationAt, mutationToken),
    env.DB.prepare(`DELETE FROM memory_claims
                    WHERE project_id = ? AND id = ?
                      AND EXISTS (SELECT 1 FROM memory_claims WHERE id = ? AND project_id = ? AND mutation_token = ?)`)
      .bind(claim.project_id, claim.id, claim.id, claim.project_id, mutationToken),
  ]);
  if (results[0].meta.changes === 0) return;
  await reconcileClaimVectorNow(env, claim.project_id, claim.id);
}

async function mutateAdminTag(env: Env, actorEmail: string, claimId: string, tag: string, add: boolean, body: unknown): Promise<void> {
  if (!/^[a-z0-9][a-z0-9_-]{0,31}$/.test(tag)) throw new Error("tag must use lowercase letters, numbers, hyphens, or underscores");
  const reason = body && typeof body === "object" && !Array.isArray(body) ? optionalReason((body as Record<string, unknown>).reason) : null;
  const claim = await requireAdminClaim(env, claimId);
  const existing = await env.DB.prepare("SELECT tag FROM memory_claim_tags WHERE project_id = ? AND claim_id = ? AND tag = ?")
    .bind(claim.project_id, claim.id, tag).first<{ tag: string }>();
  if (add && !existing) {
    const mutationAt = Date.now();
    const mutationToken = crypto.randomUUID();
    const results = await env.DB.batch([
      claimMutationGuardStatement(env, claim, mutationAt, mutationToken),
      env.DB.prepare(`INSERT INTO memory_claim_tags (project_id, claim_id, tag, created_at)
                      SELECT ?, ?, ?, ?
                      WHERE EXISTS (SELECT 1 FROM memory_claims WHERE id = ? AND project_id = ? AND mutation_token = ?)`)
        .bind(claim.project_id, claim.id, tag, mutationAt, claim.id, claim.project_id, mutationToken),
      claimAuditStatement(env, claim, actorEmail, "tag_add", reason, null, { tag }, mutationAt, mutationToken),
    ]);
    if (results[0].meta.changes === 0) return;
  }
  if (!add && existing) {
    const mutationAt = Date.now();
    const mutationToken = crypto.randomUUID();
    const results = await env.DB.batch([
      claimMutationGuardStatement(env, claim, mutationAt, mutationToken),
      env.DB.prepare(`DELETE FROM memory_claim_tags
                      WHERE project_id = ? AND claim_id = ? AND tag = ?
                        AND EXISTS (SELECT 1 FROM memory_claims WHERE id = ? AND project_id = ? AND mutation_token = ?)`)
        .bind(claim.project_id, claim.id, tag, claim.id, claim.project_id, mutationToken),
      claimAuditStatement(env, claim, actorEmail, "tag_remove", reason, { tag }, null, mutationAt, mutationToken),
    ]);
    if (results[0].meta.changes === 0) return;
  }
}

async function queryFirstOptional<T>(statement: D1PreparedStatement): Promise<T | null> {
  try {
    return await statement.first<T>();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/no such table/i.test(message)) return null;
    throw error;
  }
}

async function queryAllOptional<T>(statement: D1PreparedStatement): Promise<T[]> {
  try {
    const result = await statement.all<T>();
    return result.results;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/no such table/i.test(message)) return [];
    throw error;
  }
}

async function getPipelineHealth(env: Env): Promise<PipelineHealth> {
  const now = Date.now();
  const [breaker, extractionCounts, latestFailure, claimVectorJobs, segmentVectorJobs, deletionJobs] = await Promise.all([
    queryFirstOptional<BreakerStateRow>(
      env.DB.prepare("SELECT consecutive_failures, open_until_at, last_error, updated_at FROM llm_breaker_state WHERE id = 1"),
    ),
    queryAllOptional<StatusCountRow>(
      env.DB.prepare("SELECT status, COUNT(*) AS cnt FROM profile_extraction_jobs GROUP BY status"),
    ),
    queryFirstOptional<LatestJobFailureRow>(
      env.DB.prepare(
        "SELECT last_error, updated_at FROM profile_extraction_jobs WHERE status IN ('failed', 'dead') AND last_error IS NOT NULL ORDER BY updated_at DESC LIMIT 1",
      ),
    ),
    queryFirstOptional<CountRow>(
      env.DB.prepare("SELECT COUNT(*) AS cnt FROM memory_claim_vector_jobs WHERE status IN ('pending', 'failed')"),
    ),
    queryFirstOptional<CountRow>(
      env.DB.prepare("SELECT COUNT(*) AS cnt FROM memory_segment_vector_jobs WHERE status IN ('pending', 'failed')"),
    ),
    queryFirstOptional<CountRow>(
      env.DB.prepare("SELECT COUNT(*) AS cnt FROM memory_deletion_jobs WHERE status IN ('pending', 'failed')"),
    ),
  ]);

  const countsByStatus = new Map(extractionCounts.map((row) => [row.status, Number(row.cnt ?? 0)]));
  const openUntilAt = breaker?.open_until_at ?? null;
  return {
    llm_breaker: {
      consecutive_failures: Number(breaker?.consecutive_failures ?? 0),
      open_until_at: openUntilAt,
      is_open: openUntilAt !== null && openUntilAt > now,
      last_error: breaker?.last_error ?? null,
      updated_at: breaker?.updated_at ?? null,
    },
    extraction_jobs: {
      pending: countsByStatus.get("pending") ?? 0,
      processing: countsByStatus.get("processing") ?? 0,
      failed: countsByStatus.get("failed") ?? 0,
      dead: countsByStatus.get("dead") ?? 0,
      completed: countsByStatus.get("completed") ?? 0,
      latest_failure_error: latestFailure?.last_error ?? null,
      latest_failure_at: latestFailure?.updated_at ?? null,
    },
    vector_jobs: {
      claim_pending_or_failed: Number(claimVectorJobs?.cnt ?? 0),
      segment_pending_or_failed: Number(segmentVectorJobs?.cnt ?? 0),
    },
    deletion_jobs: {
      pending_or_failed: Number(deletionJobs?.cnt ?? 0),
    },
  };
}

interface ClaimProjectAggregateRow {
  project_id: string | null;
  claims_total: number;
  claims_active: number;
  newest_update_at: number | null;
}

interface SegmentProjectAggregateRow {
  project_id: string | null;
  segments_total: number;
  segments_pending_deletion: number;
  storage_bytes: number;
  newest_update_at: number | null;
}

function sanitizeApiBase(raw: string | undefined): { value: string | null; valid: boolean } {
  const trimmed = raw?.trim();
  if (!trimmed) return { value: null, valid: false };
  try {
    const parsed = new URL(trimmed);
    if ((parsed.protocol !== "http:" && parsed.protocol !== "https:") || !parsed.hostname) {
      return { value: "configured (invalid URL)", valid: false };
    }
    const pathname = parsed.pathname.replace(/\/+$/, "");
    return { value: pathname ? `${parsed.origin}${pathname}` : parsed.origin, valid: true };
  } catch {
    return { value: "configured (invalid URL)", valid: false };
  }
}

function getRuntimeConfig(env: Env): AdminRuntimeConfig {
  const extractorModel = env.EXTRACTOR_LLM_MODEL?.trim() || null;
  const apiBase = sanitizeApiBase(env.EXTRACTOR_LLM_API_BASE);
  const extractorConfigured = Boolean(apiBase.valid && tryResolveExtractorLlmConfig(env));
  return {
    extractor_configured: extractorConfigured,
    extractor_model: extractorModel,
    extractor_api_base: apiBase.value,
    extractor_protocol: env.PROFILE_EXTRACTOR_PROTOCOL?.trim() || "chat_completions",
    embedding_model: getEmbeddingModel(env),
    rerank_model: getRerankModel(env),
    rerank_default_enabled: readBoolEnv(env.RERANK_DEFAULT_ENABLED, false),
    profile_jobs_per_tick: profileJobsPerTick(env),
    raw_memory_retention_days: rawMemoryRetentionDays(env),
  };
}

function maxTimestamp(left: number | null, right: number | null): number | null {
  if (left === null) return right;
  if (right === null) return left;
  return Math.max(left, right);
}

async function getOverview(env: Env): Promise<{ summary: OverviewRow; projects: ProjectRow[]; pipeline: PipelineHealth; runtime: AdminRuntimeConfig }> {
  const [claimGroups, segmentGroups, pipeline] = await Promise.all([
    env.DB.prepare(
      `SELECT
         project_id,
         COUNT(*) AS claims_total,
         SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) AS claims_active,
         MAX(updated_at) AS newest_update_at
       FROM memory_claims
       GROUP BY project_id`,
    ).all<ClaimProjectAggregateRow>(),
    env.DB.prepare(
      `SELECT
         project_id,
         SUM(CASE WHEN deletion_state = 'active' THEN 1 ELSE 0 END) AS segments_total,
         SUM(CASE WHEN deletion_state = 'pending_delete' THEN 1 ELSE 0 END) AS segments_pending_deletion,
         COALESCE(SUM(CASE WHEN deletion_state = 'active' THEN byte_size ELSE 0 END), 0) AS storage_bytes,
         MAX(updated_at) AS newest_update_at
       FROM memory_segments
       GROUP BY project_id`,
    ).all<SegmentProjectAggregateRow>(),
    getPipelineHealth(env),
  ]);

  const projectsById = new Map<string, ProjectRow>();
  let claimsTotal = 0;
  let claimsActive = 0;
  let segmentsTotal = 0;
  let segmentsPendingDeletion = 0;
  let storageBytes = 0;
  let newestUpdateAt: number | null = null;

  for (const row of claimGroups.results) {
    const total = Number(row.claims_total ?? 0);
    const active = Number(row.claims_active ?? 0);
    const updatedAt = row.newest_update_at === null || row.newest_update_at === undefined ? null : Number(row.newest_update_at);
    claimsTotal += total;
    claimsActive += active;
    newestUpdateAt = maxTimestamp(newestUpdateAt, updatedAt);
    if (!row.project_id) continue;
    projectsById.set(row.project_id, {
      project_id: row.project_id,
      claims_total: total,
      segments_total: 0,
      storage_bytes: 0,
      newest_update_at: updatedAt,
    });
  }

  for (const row of segmentGroups.results) {
    const segTotal = Number(row.segments_total ?? 0);
    const pendingDel = Number(row.segments_pending_deletion ?? 0);
    const bytes = Number(row.storage_bytes ?? 0);
    const updatedAt = row.newest_update_at === null || row.newest_update_at === undefined ? null : Number(row.newest_update_at);
    segmentsTotal += segTotal;
    segmentsPendingDeletion += pendingDel;
    storageBytes += bytes;
    newestUpdateAt = maxTimestamp(newestUpdateAt, updatedAt);
    if (!row.project_id) continue;
    const existing = projectsById.get(row.project_id);
    if (existing) {
      existing.segments_total = segTotal;
      existing.storage_bytes = bytes;
      existing.newest_update_at = maxTimestamp(existing.newest_update_at, updatedAt);
    } else {
      projectsById.set(row.project_id, {
        project_id: row.project_id,
        claims_total: 0,
        segments_total: segTotal,
        storage_bytes: bytes,
        newest_update_at: updatedAt,
      });
    }
  }

  const projects = [...projectsById.values()]
    .sort((left, right) => {
      if (left.newest_update_at === right.newest_update_at) {
        return left.project_id.localeCompare(right.project_id);
      }
      if (left.newest_update_at === null) return 1;
      if (right.newest_update_at === null) return -1;
      return right.newest_update_at - left.newest_update_at;
    })
    .slice(0, 50);

  return {
    summary: {
      claims_total: claimsTotal,
      claims_active: claimsActive,
      segments_total: segmentsTotal,
      segments_pending_deletion: segmentsPendingDeletion,
      storage_bytes: storageBytes,
      projects_total: projectsById.size,
      newest_update_at: newestUpdateAt,
    },
    projects,
    pipeline,
    runtime: getRuntimeConfig(env),
  };
}

function parseClaimListFilters(url: URL): ClaimListFilters {
  const parseChoice = <T extends readonly string[]>(name: string, choices: T): T[number] | null => {
    const value = url.searchParams.get(name)?.trim();
    if (!value) return null;
    if (!choices.includes(value)) throw new Error(`${name} is invalid`);
    return value as T[number];
  };
  const rawPage = url.searchParams.get("page");
  const page = rawPage === null ? 1 : Number(rawPage);
  if (!Number.isInteger(page) || page < 1 || page > 10_000) throw new Error("page must be a positive integer");

  const projectId = url.searchParams.get("project_id")?.trim() || null;
  if (projectId && projectId.length > 128) throw new Error("project_id is too long");
  const search = url.searchParams.get("q")?.trim() || null;
  if (search && search.length > 200) throw new Error("q is too long");

  return {
    page,
    projectId,
    category: parseChoice("category", CLAIM_CATEGORIES),
    status: parseChoice("status", CLAIM_STATUSES),
    type: parseChoice("type", CLAIM_TYPES),
    search,
  };
}

function claimWhere(filters: ClaimListFilters): { where: string; bindings: Array<string | number> } {
  const where = ["1 = 1"];
  const bindings: Array<string | number> = [];
  if (filters.projectId) {
    where.push("project_id = ?");
    bindings.push(filters.projectId);
  }
  if (filters.category) {
    where.push("category = ?");
    bindings.push(filters.category);
  }
  if (filters.status) {
    where.push("status = ?");
    bindings.push(filters.status);
  }
  if (filters.type) {
    where.push("type = ?");
    bindings.push(filters.type);
  }
  if (filters.search) {
    where.push("(canonical_text LIKE ? COLLATE NOCASE OR subject LIKE ? COLLATE NOCASE OR memory_key LIKE ? COLLATE NOCASE)");
    const query = `%${filters.search}%`;
    bindings.push(query, query, query);
  }
  return { where: where.join(" AND "), bindings };
}

async function listAdminClaims(env: Env, filters: ClaimListFilters): Promise<{ page: number; page_size: number; total: number; claims: AdminClaimRow[] }> {
  const { where, bindings } = claimWhere(filters);
  const [count, claims] = await Promise.all([
    env.DB.prepare(`SELECT COUNT(*) AS total FROM memory_claims WHERE ${where}`).bind(...bindings).first<{ total: number }>(),
    env.DB.prepare(
      `SELECT id, project_id, scope_kind, scope_id, category, type, subject, memory_key, value_json, canonical_text, status, provenance, confidence, applicability, workspace_id, use_count, last_used_at, created_at, updated_at,
       COALESCE((SELECT GROUP_CONCAT(DISTINCT json_extract(s.metadata_json, '$.source_app')) FROM memory_evidence AS e JOIN memory_segments AS s ON s.id = e.segment_id AND s.project_id = e.project_id WHERE e.claim_id = memory_claims.id AND json_extract(s.metadata_json, '$.source_app') IS NOT NULL), '') AS sources,
       COALESCE((SELECT GROUP_CONCAT(tag) FROM memory_claim_tags WHERE claim_id = memory_claims.id), '') AS tags
       FROM memory_claims
       WHERE ${where}
       ORDER BY updated_at DESC
       LIMIT ? OFFSET ?`,
    ).bind(...bindings, CLAIM_PAGE_SIZE, (filters.page - 1) * CLAIM_PAGE_SIZE).all<AdminClaimRow>(),
  ]);
  return { page: filters.page, page_size: CLAIM_PAGE_SIZE, total: count?.total ?? 0, claims: claims.results };
}

async function getAdminClaimDetail(env: Env, claimId: string): Promise<{ claim: AdminClaimRow; evidence: ClaimEvidenceRow[]; tags: string[]; audit: ClaimAuditRow[] } | null> {
  const claim = await env.DB.prepare(
    `SELECT id, project_id, scope_kind, scope_id, category, type, subject, memory_key, value_json, canonical_text, status, provenance, confidence, applicability, workspace_id, use_count, last_used_at, created_at, updated_at,
     COALESCE((SELECT GROUP_CONCAT(DISTINCT json_extract(s.metadata_json, '$.source_app')) FROM memory_evidence AS e JOIN memory_segments AS s ON s.id = e.segment_id AND s.project_id = e.project_id WHERE e.claim_id = memory_claims.id AND json_extract(s.metadata_json, '$.source_app') IS NOT NULL), '') AS sources,
     COALESCE((SELECT GROUP_CONCAT(tag) FROM memory_claim_tags WHERE claim_id = memory_claims.id), '') AS tags
     FROM memory_claims WHERE id = ?`,
  ).bind(claimId).first<AdminClaimRow>();
  if (!claim) return null;

  const [evidence, tags, audit] = await Promise.all([
    env.DB.prepare(
    `SELECT e.segment_id, e.relation, e.created_at, s.text, s.metadata_json, s.deletion_state, json_extract(s.metadata_json, '$.source_app') AS source_app
     FROM memory_evidence AS e
     LEFT JOIN memory_segments AS s ON s.id = e.segment_id AND s.project_id = e.project_id
     WHERE e.claim_id = ? AND e.project_id = ?
     ORDER BY e.created_at DESC`,
    ).bind(claimId, claim.project_id).all<ClaimEvidenceRow>(),
    env.DB.prepare("SELECT tag FROM memory_claim_tags WHERE project_id = ? AND claim_id = ? ORDER BY tag ASC").bind(claim.project_id, claimId).all<{ tag: string }>(),
    env.DB.prepare("SELECT action, actor_email, reason, created_at FROM memory_claim_audit_log WHERE project_id = ? AND claim_id = ? ORDER BY created_at DESC LIMIT 50").bind(claim.project_id, claimId).all<ClaimAuditRow>(),
  ]);
  return { claim, evidence: evidence.results, tags: tags.results.map((row) => row.tag), audit: audit.results };
}

function dashboardResponse(): Response {
  return new Response(DASHBOARD_HTML, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Content-Security-Policy": "default-src 'self'; connect-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export async function handleAdminRequest(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const method = request.method.toUpperCase();
  if (!adminAccessConfigured(env)) {
    return jsonResponse(env, { error: { message: "Admin dashboard is not configured" } }, { status: 503 });
  }
  const admin = await verifyAdminAccess(request, env) as AdminIdentity;
  if (!admin) return jsonResponse(env, { error: { message: "Forbidden" } }, { status: 403 });

  if (method === "GET" && (url.pathname === "/admin" || url.pathname === "/admin/")) {
    return dashboardResponse();
  }
  if (method === "GET" && url.pathname === "/admin/api/overview") {
    try {
      return jsonResponse(env, { ok: true, ...(await getOverview(env)) }, { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
      console.error(`[admin] overview failed: ${error instanceof Error ? error.message : String(error)}`);
      return jsonResponse(env, { error: { message: "Unable to load dashboard data" } }, { status: 502 });
    }
  }
  if (method === "GET" && url.pathname === "/admin/api/claims") {
    try {
      return jsonResponse(env, { ok: true, ...(await listAdminClaims(env, parseClaimListFilters(url))) }, { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to load claims";
      const status = ["page must be a positive integer", "project_id is too long", "q is too long", "category is invalid", "status is invalid", "type is invalid"].includes(message) ? 400 : 502;
      if (status === 502) console.error(`[admin] claims failed: ${message}`);
      return jsonResponse(env, { error: { message } }, { status });
    }
  }
  const detailMatch = url.pathname.match(/^\/admin\/api\/claims\/([^/]+)(?:\/(retract|tags)(?:\/([^/]+))?)?$/);
  if (detailMatch && method !== "GET") {
    let claimId: string;
    try {
      claimId = decodeURIComponent(detailMatch[1]);
    } catch {
      return jsonResponse(env, { error: { message: "Invalid claim id" } }, { status: 400 });
    }
    if (!claimId) return jsonResponse(env, { error: { message: "Invalid claim id" } }, { status: 400 });
    try {
      requireSameOrigin(request);
      const body = await parseJson(request);
      if (method === "PUT" && !detailMatch[2]) await updateAdminClaim(env, admin.email, claimId, body);
      else if (method === "DELETE" && !detailMatch[2]) {
        await deleteAdminClaim(env, admin.email, claimId, body);
        return jsonResponse(env, { ok: true, deleted: true }, { headers: { "Cache-Control": "no-store" } });
      }
      else if (method === "POST" && detailMatch[2] === "retract") await retractAdminClaim(env, admin.email, claimId, body);
      else if (method === "POST" && detailMatch[2] === "tags") {
        const tag = body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>).tag : null;
        if (typeof tag !== "string") {
          throw new Error("tag is required");
        }
        await mutateAdminTag(env, admin.email, claimId, tag, true, body);
      } else if (method === "DELETE" && detailMatch[2] === "tags" && detailMatch[3]) {
        let tag: string;
        try {
          tag = decodeURIComponent(detailMatch[3]);
        } catch {
          throw new Error("Invalid tag");
        }
        await mutateAdminTag(env, admin.email, claimId, tag, false, body);
      } else return textResponse(env, "Method Not Allowed", { status: 405 });
      const detail = await getAdminClaimDetail(env, claimId);
      return detail ? jsonResponse(env, { ok: true, ...detail }) : jsonResponse(env, { error: { message: "Claim not found" } }, { status: 404 });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to update claim";
      const status = message === "Claim not found" ? 404 : 400;
      if (status === 400) console.warn(`[admin] claim update rejected: ${message}`);
      return jsonResponse(env, { error: { message } }, { status });
    }
  }
  if (method === "POST" && url.pathname === "/admin/api/vector/orphans/cleanup") {
    try {
      requireSameOrigin(request);
      const body = await parseJson(request);
      const input = body && typeof body === "object" && !Array.isArray(body) ? body as Record<string, unknown> : {};
      const result = await cleanupOrphanSegmentVectors(env, input.ids, input.apply === true);
      return jsonResponse(env, { ok: true, ...result }, { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Vector cleanup failed";
      return jsonResponse(env, { error: { message } }, { status: 400 });
    }
  }
  if (method === "GET" && url.pathname.startsWith("/admin/api/claims/")) {
    let claimId: string;
    try {
      claimId = decodeURIComponent(url.pathname.slice("/admin/api/claims/".length));
    } catch {
      return jsonResponse(env, { error: { message: "Invalid claim id" } }, { status: 400 });
    }
    if (!claimId || claimId.includes("/")) {
      return jsonResponse(env, { error: { message: "Invalid claim id" } }, { status: 400 });
    }
    try {
      const detail = await getAdminClaimDetail(env, claimId);
      return detail
        ? jsonResponse(env, { ok: true, ...detail }, { headers: { "Cache-Control": "no-store" } })
        : jsonResponse(env, { error: { message: "Claim not found" } }, { status: 404 });
    } catch (error) {
      console.error(`[admin] claim detail failed: ${error instanceof Error ? error.message : String(error)}`);
      return jsonResponse(env, { error: { message: "Unable to load claim" } }, { status: 502 });
    }
  }
  if (method === "GET" && url.pathname === "/admin/api/prompts") {
    try {
      const config = await loadPromptConfig(env);
      return jsonResponse(env, {
        ok: true,
        extractor_instructions: config.extractorInstructions,
        verifier_instructions: config.verifierInstructions,
        is_custom: config.isCustom,
        default_extractor_instructions: DEFAULT_EXTRACTOR_INSTRUCTIONS,
        default_verifier_instructions: DEFAULT_VERIFIER_INSTRUCTIONS,
      }, { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
      console.error(`[admin] prompts load failed: ${error instanceof Error ? error.message : String(error)}`);
      return jsonResponse(env, { error: { message: "Unable to load prompt configuration" } }, { status: 502 });
    }
  }
  if (method === "PUT" && url.pathname === "/admin/api/prompts") {
    try {
      requireSameOrigin(request);
      const body = await parseJson(request) as Record<string, unknown>;
      const extractor = typeof body.extractor_instructions === "string" ? body.extractor_instructions.trim() : "";
      const verifier = typeof body.verifier_instructions === "string" ? body.verifier_instructions.trim() : "";
      if (!extractor) throw new Error("extractor_instructions must not be empty");
      if (!verifier) throw new Error("verifier_instructions must not be empty");
      if (extractor.length > 20_000) throw new Error("extractor_instructions is too long (max 20000 characters)");
      if (verifier.length > 20_000) throw new Error("verifier_instructions is too long (max 20000 characters)");
      await savePromptConfig(env, extractor, verifier, admin.email);
      return jsonResponse(env, { ok: true });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to save prompt configuration";
      return jsonResponse(env, { error: { message } }, { status: 400 });
    }
  }
  if (method === "POST" && url.pathname === "/admin/api/prompts/test") {
    try {
      requireSameOrigin(request);
      const body = await parseJson(request) as Record<string, unknown>;
      const evidenceText = typeof body.evidence_text === "string" ? body.evidence_text.trim() : "";
      if (!evidenceText) throw new Error("evidence_text must not be empty");
      if (evidenceText.length > 8_000) throw new Error("evidence_text is too long (max 8000 characters)");
      const customExtractor = typeof body.extractor_instructions === "string" ? body.extractor_instructions : undefined;
      const customVerifier = typeof body.verifier_instructions === "string" ? body.verifier_instructions : undefined;
      const result = await runExtractionTest(env, evidenceText, customExtractor, customVerifier);
      return jsonResponse(env, { ok: true, ...result }, { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Extraction test failed";
      console.error(`[admin] extraction test failed: ${message}`);
      return jsonResponse(env, { error: { message } }, { status: 502 });
    }
  }
  if (method !== "GET") return textResponse(env, "Method Not Allowed", { status: 405 });
  return textResponse(env, "Not Found", { status: 404 });
}
