import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Window } from "happy-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DASHBOARD_HTML } from "../src/admin/ui";

function inlineScript(): string {
  const match = DASHBOARD_HTML.match(/<script>([\s\S]*)<\/script>/);
  if (!match) throw new Error("Admin dashboard script is missing");
  return match[1];
}

describe("Admin dashboard information architecture", () => {
  it("separates overview, claims, extraction prompts, and operations into accessible views", () => {
    expect(DASHBOARD_HTML).toContain('role="tablist" aria-label="Admin sections"');
    expect(DASHBOARD_HTML).toContain('data-view="overview"');
    expect(DASHBOARD_HTML).toContain('data-view="claims"');
    expect(DASHBOARD_HTML).toContain('data-view="prompts"');
    expect(DASHBOARD_HTML).toContain('data-view="operations"');
    expect(DASHBOARD_HTML).toContain('id="overview-view" role="tabpanel"');
    expect(DASHBOARD_HTML).toContain('id="claims-view" role="tabpanel"');
    expect(DASHBOARD_HTML).toContain('id="prompts-view" role="tabpanel"');
    expect(DASHBOARD_HTML).toContain('id="operations-view" role="tabpanel"');
    expect(DASHBOARD_HTML).toContain("ArrowLeft");
    expect(DASHBOARD_HTML).toContain("ArrowRight");
  });

  it("renders scannable desktop columns and a narrow-screen card view", () => {
    for (const heading of ["Claim", "Classification", "Evidence", "Status", "Usage", "Updated", "Actions"]) {
      expect(DASHBOARD_HTML).toContain(`<th>${heading}</th>`);
    }
    expect(DASHBOARD_HTML).toContain('class="claim-cards" id="claim-cards"');
    expect(DASHBOARD_HTML).toContain("@media (max-width: 720px)");
    expect(DASHBOARD_HTML).toContain(".claims-table-wrap { display: none; }");
    expect(DASHBOARD_HTML).toContain(".claim-cards { display: block; }");
    expect(DASHBOARD_HTML).not.toContain("min-width: 620px");
  });

  it("connects project usage to a visible claim filter", () => {
    expect(DASHBOARD_HTML).toContain("view-project-claims");
    expect(DASHBOARD_HTML).toContain('id="active-filters" aria-live="polite"');
    expect(DASHBOARD_HTML).toContain("Showing all claims");
    expect(DASHBOARD_HTML).toContain("Active filters:");
    expect(DASHBOARD_HTML).toContain('action.dataset.projectId = project.project_id');
  });

  it("groups claim details and normalizes stored enum values for display", () => {
    expect(DASHBOARD_HTML).toContain('createDetailSection("Summary", "detail-summary")');
    expect(DASHBOARD_HTML).toContain('createDetailSection("Classification", "detail-classification")');
    expect(DASHBOARD_HTML).toContain('createDetailSection("Evidence", "detail-evidence")');
    expect(DASHBOARD_HTML).toContain('createDetailSection("Activity", "detail-activity")');
    expect(DASHBOARD_HTML).toContain('domain_fact: "Domain fact"');
    expect(DASHBOARD_HTML).toContain('user_profile: "User profile"');
    expect(DASHBOARD_HTML).toContain('pending_delete: "Pending deletion"');
  });

  it("separates routine and destructive actions while retaining confirmation", () => {
    expect(DASHBOARD_HTML).toContain('divider.className = "action-divider"');
    expect(DASHBOARD_HTML).toContain('class="destructive-actions"');
    expect(DASHBOARD_HTML).toContain('remove.className = "op-button danger delete-claim"');
    expect(DASHBOARD_HTML).toContain('edit.setAttribute("aria-label", "Edit claim " + claim.subject)');
    expect(DASHBOARD_HTML).toContain('remove.setAttribute("aria-label", "Delete claim " + claim.subject)');
    expect(DASHBOARD_HTML).toContain("permanently?");
    expect(DASHBOARD_HTML).toContain("Retract this claim? It will stop being used for retrieval.");
  });

  it("keeps the mobile detail drawer and inline action panel scrollable", () => {
    expect(DASHBOARD_HTML).toContain("dialog:not([open]) { display: none; }");
    expect(DASHBOARD_HTML).toContain("dialog[open] { display: flex; flex-direction: column; }");
    expect(DASHBOARD_HTML).toContain(".claim-action-panel { flex: 0 1 auto; min-height: 0; max-height: 65dvh; overflow-y: auto;");
    expect(DASHBOARD_HTML).toContain(".inline-form .field-error, .field-error");
    expect(DASHBOARD_HTML).toContain("#claim-detail { flex: 1 1 auto; min-height: 0;");
    expect(DASHBOARD_HTML).toContain("overflow-y: auto; padding: 18px;");
  });

  it("preserves claim, prompt, filter, pagination, tag, and operations workflows", () => {
    for (const path of [
      "/admin/api/overview",
      "/admin/api/claims?",
      "/admin/api/jobs?",
      "/admin/api/jobs/retry-dead",
      "/admin/api/breaker/reset",
      "/admin/api/prompts",
      "/admin/api/prompts/test",
      '"/tags/"',
      '"/retract"',
      '"/approve"',
    ]) {
      expect(DASHBOARD_HTML).toContain(path);
    }
    expect(DASHBOARD_HTML).toContain('id="claim-query"');
    expect(DASHBOARD_HTML).toContain('id="claim-project"');
    expect(DASHBOARD_HTML).toContain('id="previous-page"');
    expect(DASHBOARD_HTML).toContain('id="next-page"');
    expect(DASHBOARD_HTML).toContain('id="save-prompts"');
    expect(DASHBOARD_HTML).toContain('id="reset-prompts"');
    expect(DASHBOARD_HTML).toContain('id="run-test"');
  });

  it("emits syntactically valid inline JavaScript without blocking browser dialogs", () => {
    const script = inlineScript();
    expect(() => new Function(script)).not.toThrow();
    expect(script).not.toMatch(/(?:(?<![\w.])|\b(?:window|globalThis)\.)(prompt|confirm|alert)\s*\(/);
  });

  const chromePath = process.env.CHROME_BIN || ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"].find(existsSync);
  it.skipIf(!chromePath)("keeps a closed claim dialog hidden in Chromium", () => {
    const directory = mkdtempSync(join(tmpdir(), "cf-mem-admin-ui-"));
    const file = join(directory, "dashboard.html");
    const userDataDir = join(directory, "profile");
    try {
      const measurement = `<script>setTimeout(() => { document.body.dataset.closedDialogDisplay = getComputedStyle(document.getElementById("claim-dialog")).display; }, 50);</script>`;
      writeFileSync(file, DASHBOARD_HTML.replace(/<script>[\s\S]*<\/script>/, measurement));
      const output = execFileSync(chromePath as string, [
        "--headless",
        "--no-sandbox",
        "--disable-gpu",
        "--disable-dev-shm-usage",
        "--disable-extensions",
        "--no-first-run",
        `--user-data-dir=${userDataDir}`,
        "--virtual-time-budget=500",
        "--dump-dom",
        `file://${file}`
      ], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
        timeout: 20_000,
        killSignal: "SIGKILL",
      });

      expect(output).toContain('data-closed-dialog-display="none"');
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  }, 25_000);
});

const sampleClaim = {
  id: "claim-1",
  project_id: "cf-mem",
  canonical_text: "Validated dashboard claim.",
  subject: "Dashboard validation",
  memory_key: "admin.dashboard.validation",
  tags: "admin,ui",
  category: "domain_fact",
  type: "decision",
  scope_kind: "project",
  applicability: "workspace",
  workspace_id: "repo-cf-mem",
  sources: "codex,github",
  status: "active",
  confidence: 0.95,
  use_count: 3,
  last_used_at: 1787548800000,
  updated_at: 1787635200000
};

const dashboardWindows: Window[] = [];

afterEach(() => {
  for (const window of dashboardWindows.splice(0)) window.happyDOM.abort();
  vi.restoreAllMocks();
});

async function createDashboard(options?: { url?: string; overviewOverride?: Record<string, unknown>; promptTestResult?: Record<string, unknown> }): Promise<{
  window: Window;
  fetchMock: ReturnType<typeof vi.fn>;
  promptMock: ReturnType<typeof vi.fn>;
  confirmMock: ReturnType<typeof vi.fn>;
  alertMock: ReturnType<typeof vi.fn>;
}> {
  const window = new Window({ url: options?.url ?? "https://cf-mem.test/admin" });
  dashboardWindows.push(window);
  const promptMock = vi.fn().mockReturnValue(null);
  const confirmMock = vi.fn().mockReturnValue(true);
  const alertMock = vi.fn();
  const detailPayload = (overrides: Record<string, unknown> = {}) => ({
    ok: true,
    claim: {
      ...sampleClaim,
      scope_id: "cf-mem",
      value_json: JSON.stringify({ validated: true }),
      provenance: "user_confirmed",
      ...overrides
    },
    evidence: [{ segment_id: "seg-1", relation: "supports", deletion_state: "active", text: "Evidence" }],
    tags: ["admin", "ui"],
    audit: [{ action: "edit", actor_email: "admin@example.com", reason: "Reviewed", created_at: 1787548800000 }]
  });
  const fetchMock = vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    const json = (value: unknown) => new Response(JSON.stringify(value), {
      status: 200,
      headers: { "Content-Type": "application/json" }
    });
    if (url === "/admin/api/claims/claim-1" && init?.method === "DELETE") return json({ ok: true, deleted: true });
    if (url === "/admin/api/claims/claim-1/retract" && init?.method === "POST") {
      return json(detailPayload({ status: "retracted" }));
    }
    if (url === "/admin/api/claims/claim-1/tags" && init?.method === "POST") {
      const body = JSON.parse(String(init.body || "{}")) as { tag?: string };
      return json({ ...detailPayload(), tags: ["admin", "ui", ...(body.tag ? [body.tag] : [])] });
    }
    if (url.startsWith("/admin/api/claims/claim-1/tags/") && init?.method === "DELETE") {
      return json({ ...detailPayload(), tags: ["ui"] });
    }
    if (url === "/admin/api/claims/claim-1" && init?.method === "PUT") {
      const body = JSON.parse(String(init.body || "{}")) as { canonical_text?: string; value?: unknown };
      return json(detailPayload({
        canonical_text: body.canonical_text ?? sampleClaim.canonical_text,
        value_json: JSON.stringify(body.value ?? { validated: true })
      }));
    }
    if (url === "/admin/api/claims/claim-1") {
      return json(detailPayload());
    }
    if (url.startsWith("/admin/api/overview")) {
      return json({
        summary: {
          claims_total: 1,
          claims_active: 1,
          segments_total: 1,
          segments_pending_deletion: 0,
          storage_bytes: 1024,
          projects_total: 1,
          newest_update_at: 1787635200000
        },
        projects: [{
          project_id: "cf-mem",
          claims_total: 1,
          segments_total: 1,
          storage_bytes: 1024,
          newest_update_at: 1787635200000
        }],
        runtime: {
          extractor_configured: true,
          extractor_model: "gpt-6-luna",
          extractor_api_base: "https://llm.example.test/v1",
          extractor_protocol: "chat_completions",
          embedding_model: "@cf/baai/bge-m3",
          rerank_model: "@cf/baai/bge-reranker-base",
          rerank_default_enabled: false,
          profile_jobs_per_tick: 2,
          raw_memory_retention_days: 90
        },
        ...(options?.overviewOverride ?? {})
      });
    }
    if (url.startsWith("/admin/api/claims?")) return json({ page: 1, page_size: 25, total: 1, claims: [sampleClaim] });
    if (url === "/admin/api/prompts/test" && init?.method === "POST") {
      return json(options?.promptTestResult ?? {
        ok: true,
        candidates: [{
          operation: "create",
          category: "rule",
          type: "instruction",
          candidate_kind: "instruction",
          explicit: true,
          applicability: "workspace",
          scope_id: "cf-mem",
          subject: "Branch workflow",
          memory_key: "git.branch.dev",
          canonical_text: "Always develop on dev branch.",
          confidence: 0.92
        }],
        verdicts: [{ candidate_index: 0, verdict: "accept", reason: "Explicit rule" }],
        rawExtractor: '{"claims":[]}',
        rawVerifier: '{"verdicts":[]}'
      });
    }
    if (url.startsWith("/admin/api/prompts")) {
      return json({
        extractor_instructions: "Extract",
        verifier_instructions: "Verify",
        is_custom: false,
        default_extractor_instructions: "Extract",
        default_verifier_instructions: "Verify"
      });
    }
    return json({ ok: true });
  });
  Object.assign(window, {
    fetch: fetchMock,
    prompt: promptMock,
    confirm: confirmMock,
    alert: alertMock
  });
  const html = DASHBOARD_HTML.replace(/<script>[\s\S]*<\/script>/, "");
  window.document.open();
  window.document.write(html);
  window.document.close();
  window.eval(inlineScript());
  await new Promise((resolve) => setTimeout(resolve, 10));
  return { window, fetchMock, promptMock, confirmMock, alertMock };
}

describe("Admin dashboard interactions", () => {
  it("moves focus to Claims when project usage opens the filtered view", async () => {
    const { window } = await createDashboard();
    await vi.waitFor(() => {
      expect(window.document.querySelector('#claim-project option[value="cf-mem"]')).not.toBeNull();
    });
    const projectAction = window.document.querySelector<HTMLButtonElement>(".view-project-claims");
    expect(projectAction).not.toBeNull();

    projectAction?.click();
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(window.document.querySelector<HTMLElement>("#overview-view")?.hidden).toBe(true);
    expect(window.document.querySelector<HTMLElement>("#claims-view")?.hidden).toBe(false);
    expect(window.document.activeElement?.id).toBe("tab-claims");
    expect(window.document.querySelector<HTMLSelectElement>("#claim-project")?.value).toBe("cf-mem");
  });

  it("supports keyboard tab navigation and synchronized panel visibility", async () => {
    const { window } = await createDashboard();
    const overviewTab = window.document.querySelector<HTMLButtonElement>("#tab-overview");
    overviewTab?.focus();
    overviewTab?.dispatchEvent(new window.KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));

    expect(window.document.activeElement?.id).toBe("tab-claims");
    expect(window.document.querySelector<HTMLElement>("#claims-view")?.hidden).toBe(false);
    expect(window.document.querySelector<HTMLElement>("#overview-view")?.hidden).toBe(true);
  });

  it("routes desktop and mobile edit actions through the inline validated claim editor", async () => {
    const { window, fetchMock, promptMock } = await createDashboard();
    const desktopEdit = window.document.querySelector<HTMLButtonElement>("#claim-rows .edit-claim");
    const mobileEdit = window.document.querySelector<HTMLButtonElement>("#claim-cards .edit-claim");

    expect(desktopEdit?.getAttribute("aria-label")).toBe("Edit claim Dashboard validation");
    expect(mobileEdit?.getAttribute("aria-label")).toBe("Edit claim Dashboard validation");
    expect(window.document.querySelector("#claim-rows .project-pill")?.textContent).toBe("cf-mem");
    expect(window.document.querySelector("#claim-rows")?.textContent).toContain("workspace: repo-cf-mem");
    expect(window.document.querySelector("#claim-rows")?.textContent).toContain("Workspace");

    desktopEdit?.click();
    await vi.waitFor(() => {
      expect(window.document.querySelector("#claim-edit-form")).not.toBeNull();
    });

    const valueInput = window.document.querySelector<HTMLTextAreaElement>("#edit-value-json");
    const textInput = window.document.querySelector<HTMLTextAreaElement>("#edit-canonical-text");
    const reasonInput = window.document.querySelector<HTMLInputElement>("#edit-reason");
    expect(textInput?.value).toBe(sampleClaim.canonical_text);

    // Invalid JSON is rejected inline without issuing a PUT request.
    valueInput!.value = "{bad json";
    window.document.querySelector<HTMLFormElement>("#claim-edit-form")?.dispatchEvent(new window.Event("submit", { cancelable: true, bubbles: true }));
    expect(window.document.querySelector("#edit-form-error")?.hidden).toBe(false);
    expect(fetchMock.mock.calls.some(([, options]) => options?.method === "PUT")).toBe(false);

    // Valid JSON submits cleanly without native browser prompts.
    textInput!.value = "Updated claim text";
    valueInput!.value = '{"validated": false}';
    reasonInput!.value = "Clarified wording";
    window.document.querySelector<HTMLFormElement>("#claim-edit-form")?.dispatchEvent(new window.Event("submit", { cancelable: true, bubbles: true }));
    await vi.waitFor(() => {
      expect(fetchMock.mock.calls.some(([url, options]) => String(url) === "/admin/api/claims/claim-1" && options?.method === "PUT")).toBe(true);
    });
    expect(promptMock).not.toHaveBeenCalled();

    window.document.querySelector<HTMLButtonElement>("#close-dialog")?.click();
    await vi.waitFor(() => {
      expect(window.document.querySelector<HTMLButtonElement>("#claim-cards .edit-claim")).not.toBeNull();
    });
    window.document.querySelector<HTMLButtonElement>("#claim-cards .edit-claim")?.click();
    await vi.waitFor(() => {
      expect(window.document.querySelector("#claim-edit-form")).not.toBeNull();
    });
  });

  it("opens grouped claim details, confirms deletion inline, and never reloads a deleted claim", async () => {
    const { window, fetchMock, confirmMock } = await createDashboard();
    const openButton = window.document.querySelector<HTMLButtonElement>("#claim-rows .open-claim");
    openButton?.click();
    await vi.waitFor(() => {
      expect(window.document.querySelectorAll(".detail-section h3").length).toBe(4);
    });

    expect(window.document.querySelector<HTMLDialogElement>("#claim-dialog")?.open).toBe(true);
    expect([...window.document.querySelectorAll(".detail-section h3")].map((heading) => heading.textContent)).toEqual([
      "Summary",
      "Classification",
      "Evidence",
      "Activity"
    ]);
    window.document.querySelector<HTMLButtonElement>("#close-dialog")?.click();
    expect(window.document.querySelector<HTMLDialogElement>("#claim-dialog")?.open).toBe(false);

    window.document.querySelector<HTMLButtonElement>("#claim-rows .delete-claim")?.click();
    await vi.waitFor(() => {
      expect(window.document.querySelector("#claim-delete-form")).not.toBeNull();
    });
    const detailFetchesBeforeDelete = fetchMock.mock.calls.filter(([url, options]) => String(url) === "/admin/api/claims/claim-1" && !options?.method).length;

    window.document.querySelector<HTMLFormElement>("#claim-delete-form")?.dispatchEvent(new window.Event("submit", { cancelable: true, bubbles: true }));
    await vi.waitFor(() => {
      expect(fetchMock.mock.calls.some(([url, options]) => String(url) === "/admin/api/claims/claim-1" && options?.method === "DELETE")).toBe(true);
    });
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(confirmMock).not.toHaveBeenCalled();
    expect(window.document.querySelector<HTMLDialogElement>("#claim-dialog")?.open).toBe(false);
    const detailFetchesAfterDelete = fetchMock.mock.calls.filter(([url, options]) => String(url) === "/admin/api/claims/claim-1" && !options?.method).length;
    expect(detailFetchesAfterDelete).toBe(detailFetchesBeforeDelete);
  });

  it("auto-applies select filters, supports removable filter chips, and syncs URL state", async () => {
    const { window, fetchMock } = await createDashboard({
      url: "https://cf-mem.test/admin?view=claims&project_id=cf-mem&status=active&page=2"
    });
    expect(window.document.querySelector<HTMLElement>("#claims-view")?.hidden).toBe(false);
    expect(window.document.querySelector<HTMLSelectElement>("#claim-project")?.value).toBe("cf-mem");
    expect(window.document.querySelector<HTMLSelectElement>("#claim-status")?.value).toBe("active");
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes("page=2") && String(url).includes("project_id=cf-mem") && String(url).includes("status=active"))).toBe(true);

    const categorySelect = window.document.querySelector<HTMLSelectElement>("#claim-category")!;
    categorySelect.value = "rule";
    categorySelect.dispatchEvent(new window.Event("change", { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(window.location.search).toContain("category=rule");
    const removeCategoryChip = window.document.querySelector<HTMLButtonElement>('.remove-filter[data-filter-key="category"]');
    expect(removeCategoryChip).not.toBeNull();
    removeCategoryChip?.click();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(categorySelect.value).toBe("");
    expect(window.location.search).not.toContain("category=");

    window.document.querySelector<HTMLButtonElement>("#clear-filters")?.click();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(window.document.querySelector<HTMLSelectElement>("#claim-project")?.value).toBe("");
    expect(window.document.querySelector<HTMLSelectElement>("#claim-status")?.value).toBe("");
  });

  it("renders runtime config, flags consecutive breaker failures as Attention needed, and shows rich prompt test metadata", async () => {
    const { window, alertMock, confirmMock } = await createDashboard({
      overviewOverride: {
        pipeline: {
          llm_breaker: {
            consecutive_failures: 2,
            open_until_at: null,
            is_open: false,
            last_error: "extractor_http_502",
            updated_at: 1787635200000
          },
          extraction_jobs: {
            pending: 0,
            processing: 0,
            failed: 0,
            dead: 0,
            completed: 10,
            latest_failure_error: null,
            latest_failure_at: null
          },
          vector_jobs: { claim_pending_or_failed: 0, segment_pending_or_failed: 0 },
          deletion_jobs: { pending_or_failed: 0 }
        }
      }
    });

    expect(window.document.getElementById("pipeline-summary")?.textContent).toBe("Attention needed");
    expect(window.document.getElementById("pipeline-summary")?.className).toContain("warning");
    expect(window.document.getElementById("runtime-status")?.textContent).toBe("Extractor configured");
    expect(window.document.getElementById("runtime-grid")?.textContent).toContain("gpt-6-luna");
    expect(window.document.getElementById("runtime-grid")?.textContent).toContain("https://llm.example.test/v1");

    const extractorInput = window.document.querySelector<HTMLTextAreaElement>("#extractor-prompt")!;
    extractorInput.value = "Updated extractor instructions";
    extractorInput.dispatchEvent(new window.Event("input", { bubbles: true }));
    expect(window.document.getElementById("prompt-status")?.textContent).toContain("Unsaved changes");
    expect(window.document.getElementById("extractor-count")?.textContent).toContain("30 / 20,000");

    window.document.querySelector<HTMLButtonElement>("#reset-prompts")?.click();
    expect(window.document.getElementById("reset-prompts-confirm")?.hidden).toBe(false);
    window.document.querySelector<HTMLButtonElement>("#confirm-reset-prompts")?.click();
    expect(extractorInput.value).toBe("Extract");
    expect(confirmMock).not.toHaveBeenCalled();

    window.document.querySelector<HTMLTextAreaElement>("#test-evidence")!.value = "Always develop on dev branch.";
    window.document.querySelector<HTMLButtonElement>("#run-test")?.click();
    await vi.waitFor(() => {
      expect(window.document.querySelector(".test-candidate")).not.toBeNull();
    });
    const candidateText = window.document.querySelector(".test-candidate")?.textContent ?? "";
    expect(candidateText).toContain("Create");
    expect(candidateText).toContain("Rule");
    expect(candidateText).toContain("Workspace");
    expect(candidateText).toContain("Scope: cf-mem");
    expect(candidateText).toContain("Confidence 92%");
    expect(alertMock).not.toHaveBeenCalled();
  });

  it("supports inline tag add/remove and retract drawers inside the claim dialog", async () => {
    const { window, fetchMock } = await createDashboard();
    window.document.querySelector<HTMLButtonElement>("#claim-rows .open-claim")?.click();
    await vi.waitFor(() => {
      expect(window.document.querySelectorAll(".detail-section h3").length).toBe(4);
    });

    // Add tag validates invalid tag inline and submits valid tag.
    window.document.querySelector<HTMLButtonElement>("#add-tag")?.click();
    const tagInput = window.document.querySelector<HTMLInputElement>("#add-tag-input")!;
    tagInput.value = "INVALID TAG!";
    window.document.querySelector<HTMLFormElement>("#claim-tag-form")?.dispatchEvent(new window.Event("submit", { cancelable: true, bubbles: true }));
    expect(window.document.querySelector("#tag-form-error")?.hidden).toBe(false);
    expect(fetchMock.mock.calls.some(([url]) => String(url) === "/admin/api/claims/claim-1/tags")).toBe(false);

    tagInput.value = "backend_rule";
    window.document.querySelector<HTMLFormElement>("#claim-tag-form")?.dispatchEvent(new window.Event("submit", { cancelable: true, bubbles: true }));
    await vi.waitFor(() => {
      expect(fetchMock.mock.calls.some(([url, options]) => String(url) === "/admin/api/claims/claim-1/tags" && options?.method === "POST")).toBe(true);
    });

    // Remove tag opens inline confirm drawer and sends DELETE.
    await vi.waitFor(() => {
      expect(window.document.querySelector<HTMLButtonElement>('.remove-tag[data-tag="admin"]')).not.toBeNull();
    });
    window.document.querySelector<HTMLButtonElement>('.remove-tag[data-tag="admin"]')?.click();
    expect(window.document.querySelector("#claim-remove-tag-form")).not.toBeNull();
    window.document.querySelector<HTMLFormElement>("#claim-remove-tag-form")?.dispatchEvent(new window.Event("submit", { cancelable: true, bubbles: true }));
    await vi.waitFor(() => {
      expect(fetchMock.mock.calls.some(([url, options]) => String(url) === "/admin/api/claims/claim-1/tags/admin" && options?.method === "DELETE")).toBe(true);
    });

    // Retract opens inline confirm drawer, submits POST, and disables Retract button.
    window.document.querySelector<HTMLButtonElement>("#retract-claim")?.click();
    expect(window.document.querySelector("#claim-retract-form")).not.toBeNull();
    window.document.querySelector<HTMLFormElement>("#claim-retract-form")?.dispatchEvent(new window.Event("submit", { cancelable: true, bubbles: true }));
    await vi.waitFor(() => {
      expect(window.document.querySelector<HTMLButtonElement>("#retract-claim")?.disabled).toBe(true);
    });
  });

  it("guards in-flight prompt saves, enforces the 20,000-char cap, and warns on unsaved beforeunload", async () => {
    let resolveSave: ((response: Response) => void) | null = null;
    const window = new Window({ url: "https://cf-mem.test/admin?view=prompts" });
    dashboardWindows.push(window);
    const fetchMock = vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      const json = (value: unknown) => new Response(JSON.stringify(value), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
      if (url === "/admin/api/prompts" && init?.method === "PUT") {
        return await new Promise<Response>((resolve) => {
          resolveSave = resolve;
        });
      }
      if (url.startsWith("/admin/api/prompts")) {
        return json({
          extractor_instructions: "Extract",
          verifier_instructions: "Verify",
          is_custom: false,
          default_extractor_instructions: "Extract",
          default_verifier_instructions: "Verify"
        });
      }
      if (url.startsWith("/admin/api/overview")) {
        return json({
          summary: { claims_total: 0, claims_active: 0, segments_total: 0, segments_pending_deletion: 0, storage_bytes: 0, projects_total: 0, newest_update_at: null },
          projects: []
        });
      }
      if (url.startsWith("/admin/api/claims?")) return json({ page: 1, page_size: 25, total: 0, claims: [] });
      return json({ ok: true });
    });
    Object.assign(window, { fetch: fetchMock, prompt: vi.fn(), confirm: vi.fn(), alert: vi.fn() });
    const html = DASHBOARD_HTML.replace(/<script>[\s\S]*<\/script>/, "");
    window.document.open();
    window.document.write(html);
    window.document.close();
    window.eval(inlineScript());
    await vi.waitFor(() => {
      expect(window.document.querySelector<HTMLTextAreaElement>("#extractor-prompt")?.value).toBe("Extract");
    });

    const extractorInput = window.document.querySelector<HTMLTextAreaElement>("#extractor-prompt")!;
    const saveButton = window.document.querySelector<HTMLButtonElement>("#save-prompts")!;

    // Over-limit prompt disables Save.
    extractorInput.value = "a".repeat(20_001);
    extractorInput.dispatchEvent(new window.Event("input", { bubbles: true }));
    expect(saveButton.disabled).toBe(true);
    expect(window.document.getElementById("prompt-status")?.textContent).toContain("20,000");

    // Valid edit marks prompts dirty and triggers beforeunload preventDefault.
    extractorInput.value = "Edited extractor";
    extractorInput.dispatchEvent(new window.Event("input", { bubbles: true }));
    expect(saveButton.disabled).toBe(false);
    const unloadEvent = new window.Event("beforeunload", { cancelable: true });
    window.dispatchEvent(unloadEvent);
    expect(unloadEvent.defaultPrevented).toBe(true);

    // Clicking Save disables button while in-flight, even if user types newer text, and does not clobber newer text.
    saveButton.click();
    await vi.waitFor(() => {
      expect(resolveSave).not.toBeNull();
    });
    expect(saveButton.disabled).toBe(true);
    extractorInput.value = "Newer unsaved edit";
    extractorInput.dispatchEvent(new window.Event("input", { bubbles: true }));
    expect(saveButton.disabled).toBe(true);

    resolveSave!(new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "Content-Type": "application/json" } }));
    await vi.waitFor(() => {
      expect(saveButton.disabled).toBe(false);
    });
    expect(extractorInput.value).toBe("Newer unsaved edit");
    expect(window.document.getElementById("prompt-status")?.textContent).toContain("Unsaved changes");
  });

  it("supports Operations tab job listing, single retry, batch retry, breaker reset, and proposed claim approval", async () => {
    const window = new Window({ url: "https://cf-mem.test/admin" });
    dashboardWindows.push(window);
    let proposedStatus = "proposed";
    const fetchMock = vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      const json = (value: unknown) => new Response(JSON.stringify(value), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
      if (url === "/admin/api/claims/claim-proposed/approve" && init?.method === "POST") {
        proposedStatus = "active";
        return json({
          ok: true,
          claim: {
            ...sampleClaim,
            id: "claim-proposed",
            status: "active",
            scope_id: "cf-mem",
            value_json: JSON.stringify("ok"),
            provenance: "user_confirmed"
          },
          evidence: [],
          tags: [],
          audit: [{ action: "approve", actor_email: "admin@example.com", reason: "Looks good", created_at: 1787635200000 }]
        });
      }
      if (url === "/admin/api/claims/claim-proposed") {
        return json({
          ok: true,
          claim: {
            ...sampleClaim,
            id: "claim-proposed",
            status: proposedStatus,
            scope_id: "cf-mem",
            value_json: JSON.stringify("ok"),
            provenance: "derived"
          },
          evidence: [],
          tags: [],
          audit: []
        });
      }
      if (url.startsWith("/admin/api/jobs?")) {
        return json({
          ok: true,
          page: 1,
          page_size: 25,
          total: 2,
          jobs: [
            {
              id: "job_dead_1",
              project_id: "cf-mem",
              source_app: "codex",
              workspace_id: "repo-cf-mem",
              status: "dead",
              attempt_count: 8,
              last_error: "extractor_http_400:model_not_found",
              next_attempt_at: 1787635200000,
              created_at: 1787635100000,
              updated_at: 1787635200000,
              evidence_count: 3
            },
            {
              id: "job_done_1",
              project_id: "cf-mem",
              source_app: "codex",
              workspace_id: null,
              status: "completed",
              attempt_count: 1,
              last_error: null,
              next_attempt_at: 1787635000000,
              created_at: 1787634900000,
              updated_at: 1787635000000,
              evidence_count: 1
            }
          ]
        });
      }
      if (url === "/admin/api/jobs/job_dead_1/retry" && init?.method === "POST") {
        return json({ ok: true, id: "job_dead_1", status: "pending" });
      }
      if (url === "/admin/api/jobs/retry-dead" && init?.method === "POST") {
        return json({ ok: true, retried: 2 });
      }
      if (url === "/admin/api/breaker/reset" && init?.method === "POST") {
        return json({
          ok: true,
          llm_breaker: { consecutive_failures: 0, open_until_at: null, is_open: false, last_error: null, updated_at: 1787635300000 }
        });
      }
      if (url.startsWith("/admin/api/overview")) {
        return json({
          summary: {
            claims_total: 1,
            claims_active: 0,
            segments_total: 1,
            segments_pending_deletion: 0,
            storage_bytes: 512,
            projects_total: 1,
            newest_update_at: 1787635200000
          },
          projects: [{ project_id: "cf-mem", claims_total: 1, segments_total: 1, storage_bytes: 512, newest_update_at: 1787635200000 }],
          pipeline: {
            llm_breaker: { consecutive_failures: 3, open_until_at: 1787635800000, is_open: true, last_error: "config_http_400", updated_at: 1787635200000 },
            extraction_jobs: { pending: 0, processing: 0, failed: 0, dead: 1, completed: 1, latest_failure_error: "model_not_found", latest_failure_at: 1787635200000 },
            vector_jobs: { claim_pending_or_failed: 0, segment_pending_or_failed: 0 },
            deletion_jobs: { pending_or_failed: 0 }
          }
        });
      }
      if (url.startsWith("/admin/api/claims?")) {
        return json({ page: 1, page_size: 25, total: 1, claims: [{ ...sampleClaim, id: "claim-proposed", status: proposedStatus }] });
      }
      if (url.startsWith("/admin/api/prompts")) {
        return json({
          extractor_instructions: "Extract",
          verifier_instructions: "Verify",
          is_custom: false,
          default_extractor_instructions: "Extract",
          default_verifier_instructions: "Verify"
        });
      }
      return json({ ok: true });
    });
    const confirmMock = vi.fn();
    Object.assign(window, { fetch: fetchMock, prompt: vi.fn(), confirm: confirmMock, alert: vi.fn() });
    const html = DASHBOARD_HTML.replace(/<script>[\s\S]*<\/script>/, "");
    window.document.open();
    window.document.write(html);
    window.document.close();
    window.eval(inlineScript());

    // Open Operations via shortcut button on Overview.
    await vi.waitFor(() => {
      expect(window.document.getElementById("ops-breaker-status")?.textContent).toBe("Open");
    });
    window.document.querySelector<HTMLButtonElement>("#open-operations")?.click();
    await vi.waitFor(() => {
      expect(window.document.querySelectorAll("#job-rows tr").length).toBe(2);
    });
    expect(window.document.querySelector<HTMLElement>("#operations-view")?.hidden).toBe(false);
    expect(window.document.querySelectorAll("#job-rows .retry-job").length).toBe(1);

    // Retry single dead job.
    window.document.querySelector<HTMLButtonElement>("#job-rows .retry-job")?.click();
    await vi.waitFor(() => {
      expect(fetchMock.mock.calls.some(([url, opts]) => String(url) === "/admin/api/jobs/job_dead_1/retry" && opts?.method === "POST")).toBe(true);
    });

    // Batch retry confirmation invalidates when controls change and submits the confirmed snapshot.
    const limitInput = window.document.querySelector<HTMLInputElement>("#retry-dead-limit")!;
    const includeFailedInput = window.document.querySelector<HTMLInputElement>("#retry-include-failed")!;
    const jobProjectSelect = window.document.querySelector<HTMLSelectElement>("#job-project")!;
    limitInput.value = "10";
    includeFailedInput.checked = false;
    jobProjectSelect.value = "cf-mem";
    window.document.querySelector<HTMLButtonElement>("#retry-dead-jobs")?.click();
    expect(window.document.getElementById("retry-dead-confirm")?.hidden).toBe(false);

    // Changing any control closes and clears the stale confirmation bar.
    limitInput.value = "25";
    limitInput.dispatchEvent(new window.Event("input", { bubbles: true }));
    expect(window.document.getElementById("retry-dead-confirm")?.hidden).toBe(true);
    window.document.querySelector<HTMLButtonElement>("#confirm-retry-dead")?.click();
    expect(fetchMock.mock.calls.some(([url]) => String(url) === "/admin/api/jobs/retry-dead")).toBe(false);

    // Re-open with confirmed values and verify the exact confirmed snapshot is submitted.
    limitInput.value = "15";
    includeFailedInput.checked = true;
    window.document.querySelector<HTMLButtonElement>("#retry-dead-jobs")?.click();
    expect(window.document.getElementById("retry-dead-confirm")?.hidden).toBe(false);
    window.document.querySelector<HTMLButtonElement>("#confirm-retry-dead")?.click();
    await vi.waitFor(() => {
      const retryCall = fetchMock.mock.calls.find(([url, opts]) => String(url) === "/admin/api/jobs/retry-dead" && opts?.method === "POST");
      expect(retryCall).toBeDefined();
      expect(JSON.parse(String(retryCall?.[1]?.body))).toEqual({ limit: 15, project_id: "cf-mem", include_failed: true });
    });

    // Reset LLM breaker via inline confirmation bar.
    window.document.querySelector<HTMLButtonElement>("#reset-breaker")?.click();
    expect(window.document.getElementById("reset-breaker-confirm")?.hidden).toBe(false);
    window.document.querySelector<HTMLButtonElement>("#confirm-reset-breaker")?.click();
    await vi.waitFor(() => {
      expect(fetchMock.mock.calls.some(([url, opts]) => String(url) === "/admin/api/breaker/reset" && opts?.method === "POST")).toBe(true);
    });

    // Approve proposed claim in Claims dialog.
    window.document.querySelector<HTMLButtonElement>("#tab-claims")?.click();
    window.document.querySelector<HTMLButtonElement>("#claim-rows .open-claim")?.click();
    await vi.waitFor(() => {
      expect(window.document.querySelector<HTMLButtonElement>("#approve-claim")?.hidden).toBe(false);
    });
    window.document.querySelector<HTMLButtonElement>("#approve-claim")?.click();
    expect(window.document.querySelector("#claim-approve-form")).not.toBeNull();
    window.document.querySelector<HTMLFormElement>("#claim-approve-form")?.dispatchEvent(new window.Event("submit", { cancelable: true, bubbles: true }));
    await vi.waitFor(() => {
      expect(fetchMock.mock.calls.some(([url, opts]) => String(url) === "/admin/api/claims/claim-proposed/approve" && opts?.method === "POST")).toBe(true);
      expect(window.document.querySelector<HTMLButtonElement>("#approve-claim")?.hidden).toBe(true);
    });
    expect(confirmMock).not.toHaveBeenCalled();
  });

  it("clamps Operations job pagination back to the last non-empty page when totals shrink", async () => {
    const window = new Window({ url: "https://cf-mem.test/admin?view=operations" });
    dashboardWindows.push(window);
    let shrinkAfterPageTwo = false;
    const sampleJob = {
      id: "job_1",
      project_id: "cf-mem",
      source_app: "codex",
      workspace_id: null,
      status: "dead",
      attempt_count: 8,
      last_error: "err",
      next_attempt_at: 1787635200000,
      created_at: 1787635100000,
      updated_at: 1787635200000,
      evidence_count: 1
    };
    const fetchMock = vi.fn(async (input: string | URL) => {
      const url = String(input);
      const json = (value: unknown) => new Response(JSON.stringify(value), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
      if (url.startsWith("/admin/api/jobs?")) {
        const params = new URLSearchParams(url.split("?")[1] || "");
        const page = Number(params.get("page") || "1");
        if (page === 1 && !shrinkAfterPageTwo) {
          return json({ ok: true, page: 1, page_size: 25, total: 26, jobs: [sampleJob] });
        }
        if (page === 2) {
          shrinkAfterPageTwo = true;
          return json({ ok: true, page: 2, page_size: 25, total: 25, jobs: [] });
        }
        return json({ ok: true, page: 1, page_size: 25, total: 25, jobs: [sampleJob] });
      }
      if (url.startsWith("/admin/api/overview")) {
        return json({
          summary: { claims_total: 0, claims_active: 0, segments_total: 0, segments_pending_deletion: 0, storage_bytes: 0, projects_total: 0, newest_update_at: null },
          projects: []
        });
      }
      if (url.startsWith("/admin/api/claims?")) return json({ page: 1, page_size: 25, total: 0, claims: [] });
      if (url.startsWith("/admin/api/prompts")) {
        return json({
          extractor_instructions: "Extract",
          verifier_instructions: "Verify",
          is_custom: false,
          default_extractor_instructions: "Extract",
          default_verifier_instructions: "Verify"
        });
      }
      return json({ ok: true });
    });
    Object.assign(window, { fetch: fetchMock, prompt: vi.fn(), confirm: vi.fn(), alert: vi.fn() });
    const html = DASHBOARD_HTML.replace(/<script>[\s\S]*<\/script>/, "");
    window.document.open();
    window.document.write(html);
    window.document.close();
    window.eval(inlineScript());

    await vi.waitFor(() => {
      expect(window.document.getElementById("jobs-page-label")?.textContent).toBe("1–25 of 26");
    });
    window.document.querySelector<HTMLButtonElement>("#jobs-next-page")?.click();
    await vi.waitFor(() => {
      expect(window.document.getElementById("jobs-page-label")?.textContent).toBe("1–25 of 25");
    });
    expect(window.document.querySelectorAll("#job-rows tr").length).toBe(1);
  });

  it("renders pipeline health metrics and latest failure details in Overview", async () => {
    const window = new Window({ url: "https://cf-mem.test/admin" });
    dashboardWindows.push(window);
    const fetchMock = vi.fn(async (input: string | URL) => {
      const url = String(input);
      const json = (value: unknown) => new Response(JSON.stringify(value), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
      if (url.startsWith("/admin/api/overview")) {
        return json({
          summary: {
            claims_total: 10,
            claims_active: 8,
            segments_total: 20,
            segments_pending_deletion: 1,
            storage_bytes: 2048,
            projects_total: 2,
            newest_update_at: 1787635200000
          },
          projects: [],
          pipeline: {
            llm_breaker: {
              consecutive_failures: 3,
              open_until_at: 1787635800000,
              is_open: true,
              last_error: "config_http_400",
              updated_at: 1787635200000
            },
            extraction_jobs: {
              pending: 2,
              processing: 1,
              failed: 4,
              dead: 12,
              completed: 50,
              latest_failure_error: "extractor_http_400:model_not_found",
              latest_failure_at: 1787635200000
            },
            vector_jobs: {
              claim_pending_or_failed: 3,
              segment_pending_or_failed: 2
            },
            deletion_jobs: {
              pending_or_failed: 1
            }
          }
        });
      }
      if (url.startsWith("/admin/api/claims?")) return json({ page: 1, page_size: 25, total: 0, claims: [] });
      if (url.startsWith("/admin/api/prompts")) {
        return json({
          extractor_instructions: "Extract",
          verifier_instructions: "Verify",
          is_custom: false,
          default_extractor_instructions: "Extract",
          default_verifier_instructions: "Verify"
        });
      }
      return json({ ok: true });
    });
    Object.assign(window, { fetch: fetchMock, prompt: vi.fn(), confirm: vi.fn(), alert: vi.fn() });
    const html = DASHBOARD_HTML.replace(/<script>[\s\S]*<\/script>/, "");
    window.document.open();
    window.document.write(html);
    window.document.close();
    window.eval(inlineScript());
    await vi.waitFor(() => {
      expect(window.document.getElementById("breaker-state")?.textContent).toBe("Open");
    });

    expect(window.document.getElementById("pipeline-summary")?.textContent).toBe("Degraded: LLM breaker open");
    expect(window.document.getElementById("extraction-backlog")?.textContent).toBe("7");
    expect(window.document.getElementById("extraction-detail")?.textContent).toContain("12 dead");
    expect(window.document.getElementById("vector-backlog")?.textContent).toBe("5");
    expect(window.document.getElementById("deletion-backlog")?.textContent).toBe("1");
    expect(window.document.getElementById("pipeline-last-error")?.hidden).toBe(false);
    expect(window.document.getElementById("pipeline-last-error")?.textContent).toContain("model_not_found");
  });
});
