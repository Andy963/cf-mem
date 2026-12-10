import { handleEmbeddingRequest, isEmbeddingPath } from "./api/embedding";
import { handleAdminRequest } from "./admin";
import { handleMemoryRequest } from "./api/memory";
import { handleWebRequest, isWebPath } from "./api/web";
import { RequestAuthError, resolveProjectScope } from "./auth";
import { corsHeaders, isAuthorized, jsonResponse, textResponse, unauthorizedResponse } from "./api/http";
import type { Env } from "./env";
import { runRetentionSweep } from "./memory/retention";
import { flushReadyEvidenceGroups, processProfileJobs } from "./memory/profile";
import { runNudgeExtractionScan } from "./memory/nudge";
import { runClaimVectorReconciliation } from "./memory/claim-reconciliation";
import { runSegmentVectorReconciliation } from "./memory/segment-reconciliation";

// Each job runs up to three sequential extractor calls with a 60s timeout each,
// so two jobs by default stays safely within the waitUntil budget while allowing
// operators to raise throughput up to MAX_PROFILE_JOBS_PER_TICK during recovery.
const DEFAULT_PROFILE_JOBS_PER_TICK = 2;
const MAX_PROFILE_JOBS_PER_TICK = 10;

export function profileJobsPerTick(env: Pick<Env, "PROFILE_JOBS_PER_TICK">): number {
  const parsed = Number(env.PROFILE_JOBS_PER_TICK);
  if (!Number.isInteger(parsed) || parsed < 1) return DEFAULT_PROFILE_JOBS_PER_TICK;
  return Math.min(parsed, MAX_PROFILE_JOBS_PER_TICK);
}

async function validateRequestProjectId(request: Request, projectId: string): Promise<void> {
  if (request.method.toUpperCase() === "GET") return;
  const contentType = request.headers.get("content-type") || "";
  if (!contentType.toLowerCase().includes("application/json")) return;
  let body: unknown;
  try {
    body = await request.clone().json();
  } catch {
    return;
  }
  if (body && typeof body === "object" && !Array.isArray(body)) {
    const value = (body as Record<string, unknown>).project_id;
    if (value !== undefined && value !== projectId) {
      throw new RequestAuthError(400, "project_id does not match X-Project-Id");
    }
  }
}

function getRequiredApiToken(env: Pick<Env, "API_TOKEN">): string | null {
  const token = env.API_TOKEN?.trim();
  return token ? token : null;
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const method = request.method.toUpperCase();
    const url = new URL(request.url);

    if (method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(env) });
    }

    if (url.pathname === "/admin" || url.pathname === "/admin/" || url.pathname.startsWith("/admin/api/")) {
      return await handleAdminRequest(request, env);
    }

    if (isEmbeddingPath(url.pathname) || isWebPath(url.pathname)) {
      const apiToken = getRequiredApiToken(env);
      if (!apiToken) {
        return jsonResponse(env, { error: { message: "API_TOKEN is required" } }, { status: 500 });
      }
      if (!(await isAuthorized(request, apiToken))) {
        return unauthorizedResponse(env, "cf-mem");
      }

      return isWebPath(url.pathname)
        ? await handleWebRequest(request, env)
        : await handleEmbeddingRequest(request, env);
    }

    if (url.pathname.startsWith("/memory/")) {
      try {
        const projectScope = await resolveProjectScope(request, env);
        await validateRequestProjectId(request, projectScope.projectId);
        return await handleMemoryRequest(request, env, projectScope, ctx);
      } catch (error) {
        if (error instanceof RequestAuthError) {
          if (error.status === 401) {
            return unauthorizedResponse(env, "cf-mem-memory");
          }

          if (error.status < 500) {
            return jsonResponse(env, { error: { message: error.message } }, { status: error.status });
          }

          // Server-side auth errors describe the deployment's secrets, so the
          // detail goes to the log and the caller gets a generic message.
          console.error(`[auth] ${error.message}`);
          return jsonResponse(env, { error: { message: "Memory authentication is misconfigured" } }, { status: error.status });
        }

        throw error;
      }
    }

    if (method !== "GET" && method !== "POST") {
      return textResponse(env, "Method Not Allowed", { status: 405 });
    }

    return textResponse(env, "Not Found", { status: 404 });
  },
  async scheduled(_event: ScheduledEvent, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(
      // Flush runs before processing so evidence that just became ready can be
      // picked up in the same tick rather than waiting a full cron interval.
      // Nudge scan first: unextracted segments become extraction jobs so
      // the same flush/process cycle handles them this tick.
      runNudgeExtractionScan(env).catch((error) => {
        console.error(`[cron] nudge scan failed: ${error instanceof Error ? error.message : String(error)}`);
      }).then(() => flushReadyEvidenceGroups(env))
        .catch((error) => {
          console.error(`[cron] evidence_flush failed: ${error instanceof Error ? error.message : String(error)}`);
        })
        .then(() => runRetentionSweep(env).catch((error) => {
          console.error(`[cron] retention_sweep failed: ${error instanceof Error ? error.message : String(error)}`);
        }))
        .then(() => Promise.allSettled([
          processProfileJobs(env, profileJobsPerTick(env)),
          runClaimVectorReconciliation(env),
          runSegmentVectorReconciliation(env),
        ]))
        .then((results) => {
          for (const [index, result] of results.entries()) {
            if (result.status === "rejected") {
              const task = ["profile_jobs", "claim_vector_reconciliation", "segment_vector_reconciliation"][index] ?? "scheduled_task";
              console.error(`[cron] ${task} failed: ${result.reason instanceof Error ? result.reason.message : String(result.reason)}`);
            }
          }
        }),
    );
  },
};
