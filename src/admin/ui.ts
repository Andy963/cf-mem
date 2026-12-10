import { DASHBOARD_SCRIPT } from "./script";
import { DASHBOARD_STYLES } from "./styles";

export const DASHBOARD_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>cf-mem · Admin</title>
  <style>${DASHBOARD_STYLES}  </style>
</head>
<body>
  <div class="app-shell">
    <header class="app-header">
      <div>
        <div class="eyebrow">Cloudflare Worker</div>
        <h1>cf-mem admin</h1>
        <div class="updated" id="updated">Loading overview…</div>
      </div>
      <button type="button" id="refresh">Refresh data</button>
    </header>
    <nav class="view-nav" role="tablist" aria-label="Admin sections">
      <button class="view-tab" id="tab-overview" type="button" role="tab" aria-selected="true" aria-controls="overview-view" data-view="overview">Overview</button>
      <button class="view-tab" id="tab-claims" type="button" role="tab" aria-selected="false" aria-controls="claims-view" data-view="claims" tabindex="-1">Claims</button>
      <button class="view-tab" id="tab-prompts" type="button" role="tab" aria-selected="false" aria-controls="prompts-view" data-view="prompts" tabindex="-1">Extraction prompts</button>
      <button class="view-tab" id="tab-operations" type="button" role="tab" aria-selected="false" aria-controls="operations-view" data-view="operations" tabindex="-1">Operations</button>
    </nav>
    <p class="error-banner" id="error" role="alert" hidden></p>
    <p class="notice-banner" id="notice" role="status" aria-live="polite" hidden></p>

    <section id="overview-view" role="tabpanel" aria-labelledby="tab-overview">
      <div class="view-heading"><div><h2>Memory overview</h2><p>Storage health and project-level activity.</p></div></div>
      <div class="metric-grid" aria-label="Memory metrics">
        <div class="metric-card"><div class="metric-label">Active claims</div><div class="metric-value" id="active-claims">—</div><div class="hint" id="all-claims">— total claims</div></div>
        <div class="metric-card"><div class="metric-label">Raw segments</div><div class="metric-value" id="segments">—</div><div class="hint" id="pending-deletion">— pending deletion</div></div>
        <div class="metric-card"><div class="metric-label">Stored content</div><div class="metric-value" id="storage">—</div><div class="hint">Text and metadata bytes</div></div>
        <div class="metric-card"><div class="metric-label">Projects</div><div class="metric-value" id="projects">—</div><div class="hint">Isolated memory scopes</div></div>
      </div>
      <section class="panel" aria-labelledby="pipeline-title">
        <div class="panel-heading">
          <h2 id="pipeline-title">Pipeline health</h2>
          <div class="panel-heading-actions">
            <span class="status-pill" id="pipeline-summary">Checking background queues…</span>
            <button type="button" class="link-action open-operations" id="open-operations">Open operations</button>
          </div>
        </div>
        <div class="metric-grid pipeline-grid" aria-label="Pipeline metrics">
          <div class="metric-card"><div class="metric-label">LLM breaker</div><div class="metric-value" id="breaker-state">—</div><div class="hint" id="breaker-detail">No recent failures</div></div>
          <div class="metric-card"><div class="metric-label">Extraction queue</div><div class="metric-value" id="extraction-backlog">—</div><div class="hint" id="extraction-detail">—</div></div>
          <div class="metric-card"><div class="metric-label">Vector sync</div><div class="metric-value" id="vector-backlog">—</div><div class="hint" id="vector-detail">—</div></div>
          <div class="metric-card"><div class="metric-label">Deletion queue</div><div class="metric-value" id="deletion-backlog">—</div><div class="hint">Pending or failed deletions</div></div>
        </div>
        <p class="pipeline-error" id="pipeline-last-error" hidden></p>
      </section>
      <section class="panel" aria-labelledby="runtime-title">
        <div class="panel-heading"><h2 id="runtime-title">Runtime configuration</h2><span class="status-pill" id="runtime-status">—</span></div>
        <dl class="runtime-grid" id="runtime-grid"></dl>
      </section>
      <section class="panel" aria-labelledby="project-title">
        <div class="panel-heading"><h2 id="project-title">Project usage</h2><span class="hint">Select a project to inspect its claims.</span></div>
        <div class="table-wrap"><table class="project-table"><thead><tr><th>Project</th><th>Claims</th><th>Segments</th><th>Storage</th><th>Last update</th><th>Action</th></tr></thead><tbody id="project-rows"></tbody></table></div>
      </section>
    </section>

    <section id="claims-view" role="tabpanel" aria-labelledby="tab-claims" hidden>
      <div class="view-heading"><div><h2>Claims</h2><p>Search, classify, compare evidence, and review claim activity.</p></div><span class="hint" id="claims-count">Loading…</span></div>
      <section class="panel" aria-labelledby="claims-title">
        <div class="panel-heading"><h2 id="claims-title">Claim browser</h2><span class="hint" id="claims-scope">All projects</span></div>
        <form class="filters" id="claim-filters">
          <input id="claim-query" type="search" placeholder="Search claim text, subject, or key" aria-label="Search claims">
          <select id="claim-project" aria-label="Filter by project"><option value="">All projects</option></select>
          <select id="claim-category" aria-label="Filter by category"><option value="">All categories</option><option value="rule">Rule</option><option value="tool_insight">Tool insight</option><option value="user_profile">User profile</option><option value="domain_fact">Domain fact</option></select>
          <select id="claim-status" aria-label="Filter by status"><option value="">All statuses</option><option value="active">Active</option><option value="proposed">Proposed</option><option value="superseded">Superseded</option><option value="retracted">Retracted</option></select>
          <select id="claim-type" aria-label="Filter by type"><option value="">All types</option><option value="preference">Preference</option><option value="instruction">Instruction</option><option value="decision">Decision</option><option value="profile">Profile</option></select>
          <button type="submit">Apply filters</button>
        </form>
        <div class="active-filters" id="active-filters" aria-live="polite"></div>
        <div class="table-wrap claims-table-wrap"><table class="claims-table"><thead><tr><th>Claim</th><th>Classification</th><th>Evidence</th><th>Status</th><th>Usage</th><th>Updated</th><th>Actions</th></tr></thead><tbody id="claim-rows"></tbody></table></div>
        <div class="claim-cards" id="claim-cards" aria-label="Claim results"></div>
        <div class="pager"><span id="page-label">—</span><div class="pager-controls"><button type="button" id="previous-page">Previous</button><button type="button" id="next-page">Next</button></div></div>
      </section>
    </section>

    <section id="prompts-view" role="tabpanel" aria-labelledby="tab-prompts" hidden>
      <div class="view-heading"><div><h2>Extraction prompts</h2><p>Manage extraction policy and test candidate output separately from claim browsing.</p></div><span class="hint" id="prompt-status">Loading…</span></div>
      <section class="panel prompt-layout" aria-labelledby="prompt-title">
        <div class="prompt-editor">
          <div class="prompt-field">
            <div class="prompt-field-head"><label for="extractor-prompt">Extractor instructions</label><span class="field-counter" id="extractor-count">0 / 20,000</span></div>
            <textarea id="extractor-prompt" rows="18" spellcheck="false" placeholder="Loading…"></textarea>
          </div>
          <div class="prompt-field">
            <div class="prompt-field-head"><label for="verifier-prompt">Verifier instructions</label><span class="field-counter" id="verifier-count">0 / 20,000</span></div>
            <textarea id="verifier-prompt" rows="14" spellcheck="false" placeholder="Loading…"></textarea>
          </div>
          <div class="prompt-actions">
            <button type="button" id="save-prompts">Save prompts</button>
            <button type="button" id="reset-prompts">Reset to defaults</button>
            <div class="prompt-confirm-bar" id="reset-prompts-confirm" hidden>
              <span>Reset both prompts to compiled defaults? Unsaved changes will be lost.</span>
              <button type="button" class="danger" id="confirm-reset-prompts">Confirm reset</button>
              <button type="button" class="op-button" id="cancel-reset-prompts">Cancel</button>
            </div>
          </div>
        </div>
        <div class="prompt-test">
          <h3 id="prompt-title">Test extraction</h3>
          <label for="test-evidence">Evidence text</label>
          <textarea id="test-evidence" rows="7" spellcheck="false" placeholder="Paste representative user or tool evidence"></textarea>
          <button type="button" id="run-test">Run test</button>
          <div id="test-results" aria-live="polite"></div>
        </div>
      </section>
    </section>

    <section id="operations-view" role="tabpanel" aria-labelledby="tab-operations" hidden>
      <div class="view-heading"><div><h2>Operations</h2><p>Inspect extraction jobs, retry failures, and reset the LLM circuit breaker.</p></div><span class="hint" id="jobs-count">Not loaded</span></div>
      <section class="panel" aria-labelledby="ops-breaker-title">
        <div class="panel-heading">
          <h2 id="ops-breaker-title">LLM circuit breaker</h2>
          <span class="status-pill" id="ops-breaker-status">—</span>
        </div>
        <div class="ops-breaker-body">
          <div class="ops-breaker-meta" id="ops-breaker-detail">Checking breaker state…</div>
          <button type="button" class="danger" id="reset-breaker">Reset LLM breaker</button>
        </div>
        <div class="ops-confirm-row" id="reset-breaker-confirm" hidden>
          <div class="prompt-confirm-bar">
            <span>Reset the LLM circuit breaker? Background extraction calls will resume immediately on the next tick.</span>
            <button type="button" class="danger" id="confirm-reset-breaker">Confirm reset</button>
            <button type="button" class="op-button" id="cancel-reset-breaker">Cancel</button>
          </div>
        </div>
      </section>
      <section class="panel" aria-labelledby="ops-jobs-title">
        <div class="panel-heading">
          <h2 id="ops-jobs-title">Extraction jobs</h2>
          <span class="hint" id="jobs-scope">All projects</span>
        </div>
        <div class="ops-toolbar">
          <div class="ops-filters" id="job-filters">
            <select id="job-status" aria-label="Filter jobs by status">
              <option value="">All statuses</option>
              <option value="dead">Dead</option>
              <option value="failed">Failed</option>
              <option value="pending">Pending</option>
              <option value="processing">Processing</option>
              <option value="completed">Completed</option>
            </select>
            <select id="job-project" aria-label="Filter jobs by project">
              <option value="">All projects</option>
            </select>
          </div>
          <div class="ops-batch-controls">
            <label for="retry-dead-limit">Max retry<input class="inline-number" id="retry-dead-limit" type="number" min="1" max="50" value="20" aria-label="Max jobs to retry"></label>
            <label class="checkbox-label"><input type="checkbox" id="retry-include-failed">Include failed</label>
            <button type="button" id="retry-dead-jobs">Retry dead jobs</button>
          </div>
        </div>
        <div class="ops-confirm-row" id="retry-dead-confirm" hidden>
          <div class="prompt-confirm-bar">
            <span id="retry-dead-confirm-text">Requeue up to 20 dead extraction jobs?</span>
            <button type="button" class="danger" id="confirm-retry-dead">Confirm retry</button>
            <button type="button" class="op-button" id="cancel-retry-dead">Cancel</button>
          </div>
        </div>
        <div class="table-wrap jobs-table-wrap"><table class="jobs-table"><thead><tr><th>Job</th><th>Status</th><th>Attempts</th><th>Last error</th><th>Updated</th><th>Action</th></tr></thead><tbody id="job-rows"></tbody></table></div>
        <div class="job-cards" id="job-cards" aria-label="Extraction job results"></div>
        <div class="pager"><span id="jobs-page-label">—</span><div class="pager-controls"><button type="button" id="jobs-previous-page">Previous</button><button type="button" id="jobs-next-page">Next</button></div></div>
      </section>
    </section>
  </div>

  <dialog id="claim-dialog" aria-labelledby="claim-dialog-title">
    <div class="dialog-head">
      <h2 id="claim-dialog-title">Claim detail</h2>
      <div class="dialog-actions">
        <button type="button" id="approve-claim" hidden>Approve</button>
        <button type="button" id="edit-claim">Edit</button>
        <button type="button" id="add-tag">Add tag</button>
        <span class="destructive-actions"><button type="button" class="danger" id="retract-claim">Retract</button><button type="button" class="danger" id="delete-claim">Delete</button></span>
        <button type="button" id="close-dialog">Close</button>
      </div>
    </div>
    <div id="claim-action-panel" class="claim-action-panel" hidden></div>
    <div id="claim-detail" aria-live="polite"></div>
  </dialog>

  <script>${DASHBOARD_SCRIPT}  </script>
</body>
</html>`;
