export const DASHBOARD_SCRIPT = `
    const formatNumber = new Intl.NumberFormat();
    const MAX_PROMPT_CHARS = 20000;
    const VALID_VIEWS = ["overview", "claims", "prompts", "operations"];
    const TAG_PATTERN = /^[a-z0-9][a-z0-9_-]{0,31}$/;
    const claimState = {
      view: "overview",
      page: 1,
      total: 0,
      pageSize: 25,
      currentClaim: null,
      openSeq: 0
    };
    const jobState = {
      page: 1,
      total: 0,
      pageSize: 25,
      loaded: false,
      loadSeq: 0
    };
    let noticeTimer = null;
    const enumLabels = {
      rule: "Rule",
      tool_insight: "Tool insight",
      user_profile: "User profile",
      domain_fact: "Domain fact",
      preference: "Preference",
      instruction: "Instruction",
      decision: "Decision",
      profile: "Profile",
      current_state: "Current state",
      opinion: "Opinion",
      none: "None",
      project: "Project",
      user: "User",
      session: "Session",
      active: "Active",
      proposed: "Proposed",
      superseded: "Superseded",
      retracted: "Retracted",
      user_confirmed: "User confirmed",
      derived: "Derived",
      global: "Global",
      semantic: "Semantic",
      workspace: "Workspace",
      exact: "Exact",
      create: "Create",
      reinforce: "Reinforce",
      supersede: "Supersede",
      edit: "Edit",
      approve: "Approve",
      retract: "Retract",
      tag_add: "Tag added",
      tag_remove: "Tag removed",
      delete: "Delete",
      supports: "Supports",
      contradicts: "Contradicts",
      pending: "Pending",
      processing: "Processing",
      completed: "Completed",
      failed: "Failed",
      dead: "Dead",
      pending_delete: "Pending deletion",
      deleted: "Deleted",
      accept: "Accept",
      reject: "Reject",
      hold: "Hold"
    };
    function label(value) {
      if (!value) return "None";
      if (enumLabels[value]) return enumLabels[value];
      return String(value).replace(/_/g, " ").replace(/\\b\\w/g, (character) => character.toUpperCase());
    }
    function formatBytes(bytes) {
      if (!bytes) return "0 B";
      const units = ["B", "KB", "MB", "GB", "TB"];
      const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
      return (bytes / Math.pow(1024, index)).toFixed(index === 0 ? 0 : 1) + " " + units[index];
    }
    function formatDate(value) {
      return value ? new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value)) : "No data";
    }
    function setText(id, value) { document.getElementById(id).textContent = value; }
    function createCell(value, className) { const cell = document.createElement("td"); if (className) cell.className = className; cell.textContent = value; return cell; }
    function createBadge(value) { const element = document.createElement("span"); element.className = "badge " + value; element.textContent = label(value); return element; }
    function createOption(text, value) { const option = document.createElement("option"); option.textContent = text; option.value = value; return option; }
    function splitLabels(value) { return value ? value.split(",").filter(Boolean) : []; }
    function labels(values, className, transform) {
      const fragment = document.createDocumentFragment();
      for (const value of values) {
        const element = document.createElement("span");
        element.className = className;
        element.textContent = transform ? transform(value) : value;
        fragment.append(element);
      }
      return fragment;
    }
    function clearNotice() {
      if (noticeTimer !== null) {
        clearTimeout(noticeTimer);
        noticeTimer = null;
      }
      const notice = document.getElementById("notice");
      notice.textContent = "";
      notice.hidden = true;
    }
    function showNotice(message) {
      clearError();
      clearNotice();
      const notice = document.getElementById("notice");
      notice.textContent = message;
      notice.hidden = false;
      noticeTimer = setTimeout(() => {
        notice.textContent = "";
        notice.hidden = true;
        noticeTimer = null;
      }, 5000);
    }
    function showError(message) {
      clearNotice();
      const error = document.getElementById("error");
      error.textContent = message;
      error.hidden = false;
    }
    function clearError() {
      const error = document.getElementById("error");
      error.textContent = "";
      error.hidden = true;
    }
    function filters() {
      return {
        q: document.getElementById("claim-query").value.trim(),
        project_id: document.getElementById("claim-project").value,
        category: document.getElementById("claim-category").value,
        status: document.getElementById("claim-status").value,
        type: document.getElementById("claim-type").value
      };
    }
    function syncUrlState() {
      try {
        const params = new URLSearchParams();
        if (claimState.view && claimState.view !== "overview") params.set("view", claimState.view);
        for (const [key, value] of Object.entries(filters())) {
          if (value) params.set(key, value);
        }
        if (claimState.page > 1) params.set("page", String(claimState.page));
        const query = params.toString();
        const nextUrl = window.location.pathname + (query ? "?" + query : "");
        window.history.replaceState(null, "", nextUrl);
      } catch {}
    }
    function setSelectIfValid(selectId, value) {
      if (!value) return;
      const select = document.getElementById(selectId);
      if ([...select.options].some((option) => option.value === value)) select.value = value;
    }
    function restoreUrlState() {
      const params = new URLSearchParams(window.location.search);
      const rawView = params.get("view") || "overview";
      claimState.view = VALID_VIEWS.includes(rawView) ? rawView : "overview";
      const rawPage = Number(params.get("page"));
      claimState.page = Number.isInteger(rawPage) && rawPage >= 1 && rawPage <= 10000 ? rawPage : 1;
      const q = params.get("q");
      if (q) document.getElementById("claim-query").value = q;
      const projectId = params.get("project_id")?.trim() || "";
      if (projectId) {
        const projectSelect = document.getElementById("claim-project");
        if (![...projectSelect.options].some((option) => option.value === projectId)) {
          projectSelect.add(createOption(projectId, projectId));
        }
        projectSelect.value = projectId;
      }
      setSelectIfValid("claim-category", params.get("category")?.trim() || "");
      setSelectIfValid("claim-status", params.get("status")?.trim() || "");
      setSelectIfValid("claim-type", params.get("type")?.trim() || "");
    }
    function setView(view, focusTab, skipUrlSync) {
      claimState.view = VALID_VIEWS.includes(view) ? view : "overview";
      for (const tab of document.querySelectorAll("[role=tab]")) {
        const selected = tab.dataset.view === claimState.view;
        tab.setAttribute("aria-selected", String(selected));
        tab.tabIndex = selected ? 0 : -1;
      }
      for (const panel of document.querySelectorAll("[role=tabpanel]")) panel.hidden = panel.id !== claimState.view + "-view";
      if (!skipUrlSync) syncUrlState();
      if (claimState.view === "operations" && !jobState.loaded) loadJobs();
      if (focusTab) document.querySelector('[role=tab][data-view="' + claimState.view + '"]').focus();
    }
    function renderActiveFilters() {
      const container = document.getElementById("active-filters");
      const active = Object.entries(filters()).filter(([, value]) => value);
      const title = document.createElement("span");
      title.textContent = active.length ? "Active filters:" : "Showing all claims";
      container.replaceChildren(title);
      const names = { q: "Search", project_id: "Project", category: "Category", status: "Status", type: "Type" };
      for (const [key, value] of active) {
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = "filter-chip remove-filter";
        chip.dataset.filterKey = key;
        chip.textContent = names[key] + ": " + (key === "q" || key === "project_id" ? value : label(value)) + " ×";
        chip.setAttribute("aria-label", "Remove " + names[key] + " filter");
        container.append(chip);
      }
      if (active.length) {
        const clearAll = document.createElement("button");
        clearAll.type = "button";
        clearAll.className = "link-action clear-filters";
        clearAll.id = "clear-filters";
        clearAll.textContent = "Clear all";
        container.append(clearAll);
      }
      setText("claims-scope", filters().project_id || "All projects");
    }
    function clearFilterKey(key) {
      const ids = {
        q: "claim-query",
        project_id: "claim-project",
        category: "claim-category",
        status: "claim-status",
        type: "claim-type"
      };
      const element = ids[key] ? document.getElementById(ids[key]) : null;
      if (element) element.value = "";
    }
    function clearAllFilters() {
      for (const key of ["q", "project_id", "category", "status", "type"]) clearFilterKey(key);
    }
    function renderOpsBreaker(breaker) {
      const status = document.getElementById("ops-breaker-status");
      const detail = document.getElementById("ops-breaker-detail");
      if (!breaker) {
        status.textContent = "Unavailable";
        status.className = "status-pill";
        detail.textContent = "Breaker state unavailable.";
        return;
      }
      if (breaker.is_open) {
        status.textContent = "Open";
        status.className = "status-pill degraded";
        detail.textContent = "Open until " + formatDate(breaker.open_until_at)
          + " · " + formatNumber.format(breaker.consecutive_failures) + " consecutive failures"
          + (breaker.last_error ? " (" + breaker.last_error + ")" : "");
      } else if (breaker.consecutive_failures > 0) {
        status.textContent = "Closed (warning)";
        status.className = "status-pill warning";
        detail.textContent = formatNumber.format(breaker.consecutive_failures)
          + " recent failures" + (breaker.last_error ? " (" + breaker.last_error + ")" : "");
      } else {
        status.textContent = "Closed";
        status.className = "status-pill healthy";
        detail.textContent = breaker.updated_at
          ? "No recent failures · Last checked " + formatDate(breaker.updated_at)
          : "No recent failures.";
      }
    }
    function renderPipelineHealth(pipeline) {
      const summaryBadge = document.getElementById("pipeline-summary");
      const errorLine = document.getElementById("pipeline-last-error");
      if (!pipeline) {
        summaryBadge.textContent = "Pipeline metrics unavailable";
        summaryBadge.className = "status-pill";
        setText("breaker-state", "—");
        setText("breaker-detail", "—");
        setText("extraction-backlog", "—");
        setText("extraction-detail", "—");
        setText("vector-backlog", "—");
        setText("vector-detail", "—");
        setText("deletion-backlog", "—");
        errorLine.textContent = "";
        errorLine.hidden = true;
        renderOpsBreaker(null);
        return;
      }
      const breaker = pipeline.llm_breaker;
      renderOpsBreaker(breaker);
      const jobs = pipeline.extraction_jobs;
      const vectors = pipeline.vector_jobs;
      const deletions = pipeline.deletion_jobs;
      const activeBacklog = jobs.pending + jobs.processing + jobs.failed;
      const vectorBacklog = vectors.claim_pending_or_failed + vectors.segment_pending_or_failed;
      const hasIssues = breaker.is_open
        || breaker.consecutive_failures > 0
        || jobs.failed > 0
        || jobs.dead > 0
        || vectorBacklog > 0
        || deletions.pending_or_failed > 0;
      summaryBadge.textContent = breaker.is_open ? "Degraded: LLM breaker open" : hasIssues ? "Attention needed" : "Healthy";
      summaryBadge.className = "status-pill " + (breaker.is_open ? "degraded" : hasIssues ? "warning" : "healthy");
      setText("breaker-state", breaker.is_open ? "Open" : "Closed");
      setText(
        "breaker-detail",
        breaker.is_open
          ? "Open until " + formatDate(breaker.open_until_at)
          : breaker.consecutive_failures > 0
            ? formatNumber.format(breaker.consecutive_failures) + " recent failures (" + (breaker.last_error || "unknown") + ")"
            : "No recent failures"
      );
      setText("extraction-backlog", formatNumber.format(activeBacklog));
      setText(
        "extraction-detail",
        formatNumber.format(jobs.dead) + " dead · " + formatNumber.format(jobs.failed) + " failed · " + formatNumber.format(jobs.completed) + " completed"
      );
      setText("vector-backlog", formatNumber.format(vectorBacklog));
      setText(
        "vector-detail",
        formatNumber.format(vectors.claim_pending_or_failed) + " claims · " + formatNumber.format(vectors.segment_pending_or_failed) + " segments"
      );
      setText("deletion-backlog", formatNumber.format(deletions.pending_or_failed));
      if (jobs.latest_failure_error) {
        errorLine.textContent = "Latest extraction failure (" + formatDate(jobs.latest_failure_at) + "): " + jobs.latest_failure_error;
        errorLine.hidden = false;
      } else if (breaker.last_error) {
        errorLine.textContent = "Latest breaker error (" + formatDate(breaker.updated_at) + "): " + breaker.last_error;
        errorLine.hidden = false;
      } else {
        errorLine.textContent = "";
        errorLine.hidden = true;
      }
    }
    function renderRuntimeConfig(runtime) {
      const status = document.getElementById("runtime-status");
      const grid = document.getElementById("runtime-grid");
      grid.replaceChildren();
      if (!runtime) {
        status.textContent = "Unavailable";
        status.className = "status-pill";
        const item = document.createElement("div");
        item.className = "runtime-item";
        const term = document.createElement("dt");
        term.textContent = "Configuration";
        const value = document.createElement("dd");
        value.textContent = "Runtime configuration unavailable";
        item.append(term, value);
        grid.append(item);
        return;
      }
      status.textContent = runtime.extractor_configured ? "Extractor configured" : "Extractor not configured";
      status.className = "status-pill " + (runtime.extractor_configured ? "healthy" : "warning");
      const entries = [
        ["Extractor model", runtime.extractor_model || "Not configured"],
        ["Extractor endpoint", runtime.extractor_api_base || "Not configured"],
        ["Extractor protocol", runtime.extractor_protocol || "chat_completions"],
        ["Embedding model", runtime.embedding_model || "—"],
        ["Rerank model", (runtime.rerank_model || "—") + (runtime.rerank_default_enabled ? " (default on)" : " (opt-in)")],
        ["Throughput & retention", formatNumber.format(runtime.profile_jobs_per_tick ?? 0) + " jobs/tick · " + formatNumber.format(runtime.raw_memory_retention_days ?? 0) + "d retention"]
      ];
      for (const [labelText, valueText] of entries) {
        const item = document.createElement("div");
        item.className = "runtime-item";
        const term = document.createElement("dt");
        term.textContent = labelText;
        const value = document.createElement("dd");
        value.textContent = valueText;
        item.append(term, value);
        grid.append(item);
      }
    }
    async function loadOverview() {
      const panel = document.getElementById("overview-view");
      panel.setAttribute("aria-busy", "true");
      try {
        const response = await fetch("/admin/api/overview", { credentials: "same-origin", cache: "no-store" });
        if (!response.ok) throw new Error(response.status === 403 ? "Your Cloudflare Access account is not allowed to view this dashboard." : "The dashboard data could not be loaded.");
        const data = await response.json();
        const summary = data.summary;
        setText("active-claims", formatNumber.format(summary.claims_active));
        setText("all-claims", formatNumber.format(summary.claims_total) + " total claims");
        setText("segments", formatNumber.format(summary.segments_total));
        setText("pending-deletion", formatNumber.format(summary.segments_pending_deletion) + " pending deletion");
        setText("storage", formatBytes(summary.storage_bytes));
        setText("projects", formatNumber.format(summary.projects_total));
        setText("updated", "Last memory update: " + formatDate(summary.newest_update_at));
        renderPipelineHealth(data.pipeline);
        renderRuntimeConfig(data.runtime);
        const rows = document.getElementById("project-rows");
        rows.replaceChildren();
        if (!data.projects.length) {
          const row = document.createElement("tr");
          const cell = document.createElement("td");
          cell.colSpan = 6;
          cell.className = "empty-state";
          cell.textContent = "No memory data has been indexed yet.";
          row.append(cell);
          rows.append(row);
        }
        for (const project of data.projects) {
          const row = document.createElement("tr");
          row.append(createCell(project.project_id));
          row.append(createCell(formatNumber.format(project.claims_total)));
          row.append(createCell(formatNumber.format(project.segments_total)));
          row.append(createCell(formatBytes(project.storage_bytes)));
          row.append(createCell(formatDate(project.newest_update_at)));
          const actionCell = document.createElement("td");
          const action = document.createElement("button");
          action.type = "button";
          action.className = "link-action view-project-claims";
          action.dataset.projectId = project.project_id;
          action.textContent = "View claims";
          action.setAttribute("aria-label", "View claims for project " + project.project_id);
          actionCell.append(action);
          row.append(actionCell);
          rows.append(row);
        }
        for (const selectId of ["claim-project", "job-project"]) {
          const select = document.getElementById(selectId);
          const selected = select.value;
          select.replaceChildren(createOption("All projects", ""));
          for (const project of data.projects) select.add(createOption(project.project_id, project.project_id));
          if (selected && ![...select.options].some((option) => option.value === selected)) {
            select.add(createOption(selected, selected));
          }
          select.value = selected;
        }
        renderActiveFilters();
      } catch (cause) {
        showError(cause instanceof Error ? cause.message : "The dashboard data could not be loaded.");
      } finally {
        panel.removeAttribute("aria-busy");
      }
    }
    function appendClassification(cell, claim) {
      const stack = document.createElement("div");
      stack.className = "label-stack";
      for (const value of [claim.category, claim.type, claim.scope_kind, claim.applicability]) {
        if (value) stack.append(createBadge(value));
      }
      const confidence = document.createElement("div");
      confidence.className = "hint";
      confidence.textContent = "Confidence " + (claim.confidence * 100).toFixed(0) + "%";
      cell.append(stack, confidence);
    }
    function appendEvidence(cell, claim) {
      const sources = splitLabels(claim.sources);
      if (!sources.length) {
        const empty = document.createElement("span");
        empty.className = "muted-value";
        empty.textContent = "No source metadata";
        cell.append(empty);
        return;
      }
      cell.append(labels(sources, "source", label));
    }
    function claimTextBlock(claim) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "claim-button open-claim";
      button.dataset.claimId = claim.id;
      button.setAttribute("aria-label", "Open claim " + claim.subject);
      const text = document.createElement("div");
      text.className = "claim-text";
      text.textContent = claim.canonical_text;
      const meta = document.createElement("div");
      meta.className = "claim-meta";
      if (claim.project_id) {
        const projectPill = document.createElement("span");
        projectPill.className = "project-pill";
        projectPill.textContent = claim.project_id;
        meta.append(projectPill);
      }
      const details = document.createElement("span");
      details.textContent = claim.subject + " · " + claim.memory_key + (claim.workspace_id ? " · workspace: " + claim.workspace_id : "");
      meta.append(details);
      button.append(text, meta);
      if (splitLabels(claim.tags).length) button.append(labels(splitLabels(claim.tags), "tag", label));
      return button;
    }
    function actionButtons(claim) {
      const container = document.createElement("div");
      container.className = "table-actions";
      const edit = document.createElement("button");
      edit.type = "button";
      edit.className = "op-button edit-claim";
      edit.dataset.claimId = claim.id;
      edit.textContent = "Edit";
      edit.setAttribute("aria-label", "Edit claim " + claim.subject);
      const divider = document.createElement("span");
      divider.className = "action-divider";
      divider.setAttribute("aria-hidden", "true");
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "op-button danger delete-claim";
      remove.dataset.claimId = claim.id;
      remove.textContent = "Delete";
      remove.setAttribute("aria-label", "Delete claim " + claim.subject);
      container.append(edit, divider, remove);
      return container;
    }
    function claimCardSection(labelText, content) {
      const section = document.createElement("div");
      section.className = "claim-card-section";
      const heading = document.createElement("span");
      heading.className = "claim-card-label";
      heading.textContent = labelText;
      section.append(heading, content);
      return section;
    }
    function renderMobileCard(claim, cards) {
      const card = document.createElement("article");
      card.className = "claim-card";
      card.append(claimTextBlock(claim));
      const grid = document.createElement("div");
      grid.className = "claim-card-grid";
      const classification = document.createElement("div");
      appendClassification(classification, claim);
      const evidence = document.createElement("div");
      appendEvidence(evidence, claim);
      const status = document.createElement("div");
      status.append(createBadge(claim.status));
      const usage = document.createElement("div");
      usage.textContent = String(claim.use_count ?? 0) + (claim.last_used_at ? " · " + formatDate(claim.last_used_at) : " · never");
      const updated = document.createElement("div");
      updated.textContent = formatDate(claim.updated_at);
      grid.append(
        claimCardSection("Classification", classification),
        claimCardSection("Evidence", evidence),
        claimCardSection("Status", status),
        claimCardSection("Usage", usage),
        claimCardSection("Updated", updated)
      );
      const footer = document.createElement("div");
      footer.className = "claim-card-footer";
      const actions = actionButtons(claim);
      actions.className = "card-actions";
      footer.append(actions);
      card.append(grid, footer);
      cards.append(card);
    }
    async function loadClaims() {
      renderActiveFilters();
      const params = new URLSearchParams({ page: String(claimState.page) });
      for (const [key, value] of Object.entries(filters())) if (value) params.set(key, value);
      const view = document.getElementById("claims-view");
      view.setAttribute("aria-busy", "true");
      try {
        const response = await fetch("/admin/api/claims?" + params, { credentials: "same-origin", cache: "no-store" });
        if (!response.ok) throw new Error("The claims list could not be loaded.");
        const data = await response.json();
        claimState.page = data.page;
        claimState.total = data.total;
        claimState.pageSize = data.page_size;
        const rows = document.getElementById("claim-rows");
        const cards = document.getElementById("claim-cards");
        rows.replaceChildren();
        cards.replaceChildren();
        if (!data.claims.length) {
          const row = document.createElement("tr");
          const cell = document.createElement("td");
          cell.colSpan = 7;
          cell.className = "empty-state";
          cell.textContent = "No claims match these filters.";
          row.append(cell);
          rows.append(row);
          const empty = document.createElement("p");
          empty.className = "empty-state";
          empty.textContent = "No claims match these filters.";
          cards.append(empty);
        }
        for (const claim of data.claims) {
          const row = document.createElement("tr");
          const claimCell = document.createElement("td");
          claimCell.append(claimTextBlock(claim));
          const classification = document.createElement("td");
          appendClassification(classification, claim);
          const evidence = document.createElement("td");
          appendEvidence(evidence, claim);
          const status = document.createElement("td");
          status.append(createBadge(claim.status));
          const usage = createCell(String(claim.use_count ?? 0) + (claim.last_used_at ? " · " + formatDate(claim.last_used_at) : " · never"));
          const updated = createCell(formatDate(claim.updated_at));
          const actions = document.createElement("td");
          actions.append(actionButtons(claim));
          row.append(claimCell, classification, evidence, status, usage, updated, actions);
          rows.append(row);
          renderMobileCard(claim, cards);
        }
        setText("claims-count", formatNumber.format(data.total) + " matching claims");
        const first = data.total ? (data.page - 1) * data.page_size + 1 : 0;
        const last = Math.min(data.page * data.page_size, data.total);
        setText("page-label", data.total ? first + "–" + last + " of " + formatNumber.format(data.total) : "No claims");
        document.getElementById("previous-page").disabled = data.page <= 1;
        document.getElementById("next-page").disabled = last >= data.total;
      } catch (cause) {
        showError(cause instanceof Error ? cause.message : "The claims list could not be loaded.");
      } finally {
        view.removeAttribute("aria-busy");
      }
    }
    function createDetailSection(title, className) {
      const section = document.createElement("section");
      section.className = "detail-section " + (className || "");
      const heading = document.createElement("h3");
      heading.textContent = title;
      section.append(heading);
      return section;
    }
    function appendDefinitionList(section, entries) {
      const list = document.createElement("dl");
      list.className = "detail-grid";
      for (const entry of entries) {
        const term = document.createElement("dt");
        term.textContent = entry[0];
        const description = document.createElement("dd");
        description.textContent = entry[1];
        list.append(term, description);
      }
      section.append(list);
    }
    function renderEvidenceSection(data) {
      const section = createDetailSection("Evidence", "detail-evidence");
      const sourcesTitle = document.createElement("h4");
      sourcesTitle.textContent = "Sources";
      const sources = document.createElement("div");
      if (data.claim.sources) sources.append(labels(splitLabels(data.claim.sources), "source", label));
      else {
        const empty = document.createElement("p");
        empty.className = "hint";
        empty.textContent = "No channel metadata on linked evidence.";
        sources.append(empty);
      }
      const evidenceTitle = document.createElement("h4");
      evidenceTitle.textContent = "Supporting evidence (" + data.evidence.length + ")";
      const evidence = document.createElement("div");
      evidence.className = "evidence-list";
      if (!data.evidence.length) {
        const empty = document.createElement("p");
        empty.className = "hint";
        empty.textContent = "No evidence segments are linked to this claim.";
        evidence.append(empty);
      }
      for (const item of data.evidence) {
        const card = document.createElement("article");
        card.className = "evidence-item";
        const heading = document.createElement("strong");
        heading.textContent = label(item.relation) + " · " + item.segment_id;
        const content = document.createElement("p");
        content.textContent = item.text || (item.deletion_state === "pending_delete" ? "This evidence segment is pending deletion." : "This evidence segment is no longer available.");
        card.append(heading, content);
        evidence.append(card);
      }
      section.append(sourcesTitle, sources, evidenceTitle, evidence);
      return section;
    }
    function renderActivitySection(data) {
      const section = createDetailSection("Activity", "detail-activity");
      appendDefinitionList(section, [
        ["Status", label(data.claim.status)],
        ["Provenance", label(data.claim.provenance)],
        ["Applicability", label(data.claim.applicability)],
        ["Used", String(data.claim.use_count ?? 0) + (data.claim.last_used_at ? " · " + formatDate(data.claim.last_used_at) : " · never")],
        ["Updated", formatDate(data.claim.updated_at)]
      ]);
      const historyTitle = document.createElement("h4");
      historyTitle.textContent = "Change history (" + data.audit.length + ")";
      const history = document.createElement("div");
      history.className = "evidence-list";
      if (!data.audit.length) {
        const empty = document.createElement("p");
        empty.className = "hint";
        empty.textContent = "No administrator changes have been recorded.";
        history.append(empty);
      }
      for (const item of data.audit) {
        const row = document.createElement("article");
        row.className = "evidence-item";
        const heading = document.createElement("strong");
        heading.textContent = label(item.action) + " · " + formatDate(item.created_at);
        const content = document.createElement("p");
        content.textContent = item.reason || "No reason provided.";
        row.append(heading, content);
        history.append(row);
      }
      section.append(historyTitle, history);
      return section;
    }
    function closeActionPanel() {
      const panel = document.getElementById("claim-action-panel");
      panel.replaceChildren();
      panel.hidden = true;
    }
    function resetClaimDialogState() {
      claimState.openSeq += 1;
      claimState.currentClaim = null;
      document.getElementById("approve-claim").hidden = true;
      closeActionPanel();
    }
    function closeClaimDialog() {
      resetClaimDialogState();
      const dialog = document.getElementById("claim-dialog");
      if (dialog.open) dialog.close();
    }
    function formatPrettyJson(raw) {
      try {
        return JSON.stringify(JSON.parse(raw), null, 2);
      } catch {
        return raw || "";
      }
    }
    function renderClaimDetail(data) {
      const claim = data.claim;
      const detail = document.getElementById("claim-detail");
      claimState.currentClaim = claim;
      document.getElementById("approve-claim").hidden = claim.status !== "proposed";
      document.getElementById("retract-claim").disabled = claim.status === "retracted";
      const structuredValue = formatPrettyJson(claim.value_json);
      const summary = createDetailSection("Summary", "detail-summary");
      const canonicalTitle = document.createElement("h4");
      canonicalTitle.textContent = "Canonical text";
      const canonical = document.createElement("div");
      canonical.className = "detail-content";
      canonical.textContent = claim.canonical_text;
      const structuredTitle = document.createElement("h4");
      structuredTitle.textContent = "Structured value";
      const structured = document.createElement("div");
      structured.className = "detail-content";
      structured.textContent = structuredValue;
      summary.append(canonicalTitle, canonical, structuredTitle, structured);
      const classification = createDetailSection("Classification", "detail-classification");
      const classificationEntries = [
        ["Project", claim.project_id],
        ["Scope", label(claim.scope_kind) + " · " + claim.scope_id],
        ["Category", label(claim.category)],
        ["Type", label(claim.type)],
        ["Confidence", (claim.confidence * 100).toFixed(0) + "%"],
        ["Subject", claim.subject],
        ["Memory key", claim.memory_key]
      ];
      if (claim.workspace_id) classificationEntries.push(["Workspace", claim.workspace_id]);
      appendDefinitionList(classification, classificationEntries);
      const tagsTitle = document.createElement("h4");
      tagsTitle.textContent = "Tags";
      const tags = document.createElement("div");
      if (!data.tags.length) {
        tags.className = "hint";
        tags.textContent = "No tags. Use Add tag to organize this claim.";
      }
      for (const tag of data.tags) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "tag remove-tag";
        button.dataset.tag = tag;
        button.textContent = tag + " ×";
        button.setAttribute("aria-label", "Remove tag " + tag);
        tags.append(button);
      }
      classification.append(tagsTitle, tags);
      detail.replaceChildren(summary, classification, renderEvidenceSection(data), renderActivitySection(data));
    }
    async function openClaim(id, initialAction) {
      const seq = ++claimState.openSeq;
      const dialog = document.getElementById("claim-dialog");
      const detail = document.getElementById("claim-detail");
      closeActionPanel();
      claimState.currentClaim = null;
      detail.setAttribute("aria-busy", "true");
      detail.textContent = "Loading claim…";
      if (!dialog.open) dialog.showModal();
      try {
        const response = await fetch("/admin/api/claims/" + encodeURIComponent(id), { credentials: "same-origin", cache: "no-store" });
        if (!response.ok) throw new Error("The claim detail could not be loaded.");
        const data = await response.json();
        if (seq !== claimState.openSeq || !dialog.open) return;
        renderClaimDetail(data);
        if (initialAction === "edit") openEditDrawer();
        else if (initialAction === "delete") openDeleteDrawer();
      } catch (cause) {
        if (seq !== claimState.openSeq) return;
        detail.textContent = cause instanceof Error ? cause.message : "The claim detail could not be loaded.";
      } finally {
        if (seq === claimState.openSeq) detail.removeAttribute("aria-busy");
      }
    }
    function buildInlineField(id, labelText, element) {
      const wrapper = document.createElement("div");
      wrapper.className = "inline-field";
      const labelElement = document.createElement("label");
      labelElement.htmlFor = id;
      labelElement.textContent = labelText;
      element.id = id;
      wrapper.append(labelElement, element);
      return wrapper;
    }
    function openEditDrawer() {
      const claim = claimState.currentClaim;
      if (!claim) return;
      const panel = document.getElementById("claim-action-panel");
      const form = document.createElement("form");
      form.id = "claim-edit-form";
      form.className = "inline-form";
      form.noValidate = true;
      const heading = document.createElement("h3");
      heading.textContent = "Edit claim";
      const textInput = document.createElement("textarea");
      textInput.rows = 3;
      textInput.maxLength = 4000;
      textInput.value = claim.canonical_text;
      const valueInput = document.createElement("textarea");
      valueInput.rows = 5;
      valueInput.className = "code-input";
      valueInput.spellcheck = false;
      valueInput.value = formatPrettyJson(claim.value_json);
      const reasonInput = document.createElement("input");
      reasonInput.type = "text";
      reasonInput.maxLength = 1000;
      reasonInput.placeholder = "Optional reason for audit log";
      const errorText = document.createElement("p");
      errorText.id = "edit-form-error";
      errorText.className = "field-error";
      errorText.setAttribute("role", "alert");
      errorText.hidden = true;
      const actions = document.createElement("div");
      actions.className = "inline-form-actions";
      const submit = document.createElement("button");
      submit.type = "submit";
      submit.textContent = "Save changes";
      const cancel = document.createElement("button");
      cancel.type = "button";
      cancel.className = "op-button cancel-claim-action";
      cancel.textContent = "Cancel";
      actions.append(submit, cancel);
      form.append(
        heading,
        buildInlineField("edit-canonical-text", "Canonical text", textInput),
        buildInlineField("edit-value-json", "Structured JSON value", valueInput),
        buildInlineField("edit-reason", "Reason (optional)", reasonInput),
        errorText,
        actions
      );
      const showFieldError = (message) => {
        errorText.textContent = message;
        errorText.hidden = !message;
      };
      valueInput.addEventListener("input", () => {
        try {
          JSON.parse(valueInput.value);
          showFieldError("");
        } catch (cause) {
          showFieldError("Invalid JSON value: " + (cause instanceof Error ? cause.message : "must be valid JSON"));
        }
      });
      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const canonicalText = textInput.value.trim();
        if (!canonicalText || canonicalText.length > 4000) {
          showFieldError("Canonical text must be 1 to 4000 characters.");
          textInput.focus();
          return;
        }
        let parsedValue;
        try {
          parsedValue = JSON.parse(valueInput.value);
        } catch (cause) {
          showFieldError("Invalid JSON value: " + (cause instanceof Error ? cause.message : "must be valid JSON"));
          valueInput.focus();
          return;
        }
        showFieldError("");
        submit.disabled = true;
        const actionSeq = claimState.openSeq;
        try {
          await adminMutation(
            "/admin/api/claims/" + encodeURIComponent(claim.id),
            "PUT",
            { canonical_text: canonicalText, value: parsedValue, reason: reasonInput.value.trim() || null }
          );
          if (claimState.openSeq === actionSeq) closeActionPanel();
          showNotice("Claim updated.");
        } catch (cause) {
          showFieldError(cause instanceof Error ? cause.message : "Claim edit failed.");
        } finally {
          submit.disabled = false;
        }
      });
      panel.replaceChildren(form);
      panel.hidden = false;
      textInput.focus();
    }
    function openAddTagDrawer() {
      const claim = claimState.currentClaim;
      if (!claim) return;
      const panel = document.getElementById("claim-action-panel");
      const form = document.createElement("form");
      form.id = "claim-tag-form";
      form.className = "inline-form";
      form.noValidate = true;
      const heading = document.createElement("h3");
      heading.textContent = "Add tag";
      const tagInput = document.createElement("input");
      tagInput.type = "text";
      tagInput.maxLength = 32;
      tagInput.placeholder = "Lowercase letters, numbers, - or _";
      const reasonInput = document.createElement("input");
      reasonInput.type = "text";
      reasonInput.maxLength = 1000;
      reasonInput.placeholder = "Optional reason for audit log";
      const errorText = document.createElement("p");
      errorText.id = "tag-form-error";
      errorText.className = "field-error";
      errorText.setAttribute("role", "alert");
      errorText.hidden = true;
      const actions = document.createElement("div");
      actions.className = "inline-form-actions";
      const submit = document.createElement("button");
      submit.type = "submit";
      submit.textContent = "Add tag";
      const cancel = document.createElement("button");
      cancel.type = "button";
      cancel.className = "op-button cancel-claim-action";
      cancel.textContent = "Cancel";
      actions.append(submit, cancel);
      form.append(
        heading,
        buildInlineField("add-tag-input", "Tag", tagInput),
        buildInlineField("add-tag-reason", "Reason (optional)", reasonInput),
        errorText,
        actions
      );
      const showFieldError = (message) => {
        errorText.textContent = message;
        errorText.hidden = !message;
      };
      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const tag = tagInput.value.trim();
        if (!TAG_PATTERN.test(tag)) {
          showFieldError("Tag must use lowercase letters, numbers, hyphens, or underscores (1 to 32 characters).");
          tagInput.focus();
          return;
        }
        showFieldError("");
        submit.disabled = true;
        const actionSeq = claimState.openSeq;
        try {
          await adminMutation(
            "/admin/api/claims/" + encodeURIComponent(claim.id) + "/tags",
            "POST",
            { tag, reason: reasonInput.value.trim() || null }
          );
          if (claimState.openSeq === actionSeq) closeActionPanel();
          showNotice("Tag added.");
        } catch (cause) {
          showFieldError(cause instanceof Error ? cause.message : "Adding tag failed.");
        } finally {
          submit.disabled = false;
        }
      });
      panel.replaceChildren(form);
      panel.hidden = false;
      tagInput.focus();
    }
    function openConfirmDrawer(options) {
      const panel = document.getElementById("claim-action-panel");
      const form = document.createElement("form");
      form.id = options.formId;
      form.className = "inline-form" + (options.danger ? " danger-form" : "");
      form.noValidate = true;
      const heading = document.createElement("h3");
      heading.textContent = options.title;
      const message = document.createElement("p");
      message.textContent = options.message;
      const reasonInput = document.createElement("input");
      reasonInput.type = "text";
      reasonInput.maxLength = 1000;
      reasonInput.placeholder = options.reasonPlaceholder || "Optional reason for audit log";
      const errorText = document.createElement("p");
      errorText.className = "field-error";
      errorText.setAttribute("role", "alert");
      errorText.hidden = true;
      const actions = document.createElement("div");
      actions.className = "inline-form-actions";
      const submit = document.createElement("button");
      submit.type = "submit";
      if (options.danger) submit.className = "danger";
      submit.textContent = options.submitLabel;
      const cancel = document.createElement("button");
      cancel.type = "button";
      cancel.className = "op-button cancel-claim-action";
      cancel.textContent = "Cancel";
      actions.append(submit, cancel);
      form.append(
        heading,
        message,
        buildInlineField("confirm-reason", "Reason (optional)", reasonInput),
        errorText,
        actions
      );
      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        errorText.textContent = "";
        errorText.hidden = true;
        submit.disabled = true;
        try {
          await options.onConfirm(reasonInput.value.trim() || null);
        } catch (cause) {
          errorText.textContent = cause instanceof Error ? cause.message : "Action failed.";
          errorText.hidden = false;
        } finally {
          submit.disabled = false;
        }
      });
      panel.replaceChildren(form);
      panel.hidden = false;
      submit.focus();
    }
    function openApproveDrawer() {
      const claim = claimState.currentClaim;
      if (!claim || claim.status !== "proposed") return;
      openConfirmDrawer({
        formId: "claim-approve-form",
        title: "Approve proposed claim",
        message: "Approve this proposed claim? It will become active for memory retrieval.",
        submitLabel: "Confirm approve",
        danger: false,
        reasonPlaceholder: "Reason for approval (optional)",
        onConfirm: async (reason) => {
          const actionSeq = claimState.openSeq;
          await adminMutation("/admin/api/claims/" + encodeURIComponent(claim.id) + "/approve", "POST", { reason });
          if (claimState.openSeq === actionSeq) closeActionPanel();
          showNotice("Claim approved.");
        }
      });
    }
    function openRetractDrawer() {
      const claim = claimState.currentClaim;
      if (!claim || claim.status === "retracted") return;
      openConfirmDrawer({
        formId: "claim-retract-form",
        title: "Retract claim",
        message: "Retract this claim? It will stop being used for retrieval.",
        submitLabel: "Confirm retract",
        danger: true,
        reasonPlaceholder: "Reason for retraction (optional)",
        onConfirm: async (reason) => {
          const actionSeq = claimState.openSeq;
          await adminMutation("/admin/api/claims/" + encodeURIComponent(claim.id) + "/retract", "POST", { reason });
          if (claimState.openSeq === actionSeq) closeActionPanel();
          showNotice("Claim retracted.");
        }
      });
    }
    function openDeleteDrawer() {
      const claim = claimState.currentClaim;
      if (!claim) return;
      const preview = claim.canonical_text.length > 160
        ? claim.canonical_text.slice(0, 159) + "…"
        : claim.canonical_text;
      openConfirmDrawer({
        formId: "claim-delete-form",
        title: "Delete claim permanently",
        message: 'Delete claim "' + preview + '" permanently?',
        submitLabel: "Confirm delete",
        danger: true,
        reasonPlaceholder: "Reason for deletion (optional)",
        onConfirm: async (reason) => {
          await adminMutation("/admin/api/claims/" + encodeURIComponent(claim.id), "DELETE", { reason }, { closeDialog: true });
          showNotice("Claim deleted.");
        }
      });
    }
    function openRemoveTagDrawer(tag) {
      const claim = claimState.currentClaim;
      if (!claim || !tag) return;
      openConfirmDrawer({
        formId: "claim-remove-tag-form",
        title: "Remove tag",
        message: 'Remove tag "' + tag + '" from this claim?',
        submitLabel: "Remove tag",
        danger: true,
        reasonPlaceholder: "Reason for removing this tag (optional)",
        onConfirm: async (reason) => {
          const actionSeq = claimState.openSeq;
          await adminMutation("/admin/api/claims/" + encodeURIComponent(claim.id) + "/tags/" + encodeURIComponent(tag), "DELETE", { reason });
          if (claimState.openSeq === actionSeq) closeActionPanel();
          showNotice("Tag removed.");
        }
      });
    }
    function renderJobCard(job, cards) {
      const card = document.createElement("article");
      card.className = "job-card";
      const head = document.createElement("div");
      head.className = "claim-meta";
      if (job.project_id) {
        const pill = document.createElement("span");
        pill.className = "project-pill";
        pill.textContent = job.project_id;
        head.append(pill);
      }
      head.append(createBadge(job.status));
      const idLine = document.createElement("div");
      idLine.className = "job-id";
      idLine.textContent = job.id + " · " + job.source_app + (job.workspace_id ? " · workspace: " + job.workspace_id : "");
      const meta = document.createElement("div");
      meta.className = "hint";
      meta.textContent = "Attempts: " + formatNumber.format(job.attempt_count)
        + " · Evidence: " + formatNumber.format(job.evidence_count)
        + " · Updated " + formatDate(job.updated_at);
      card.append(head, idLine, meta);
      if (job.last_error) {
        const err = document.createElement("p");
        err.className = "job-error";
        err.textContent = job.last_error;
        card.append(err);
      }
      if (job.status === "failed" || job.status === "dead") {
        const footer = document.createElement("div");
        footer.className = "claim-card-footer";
        const retry = document.createElement("button");
        retry.type = "button";
        retry.className = "op-button retry-job";
        retry.dataset.jobId = job.id;
        retry.textContent = "Retry";
        retry.setAttribute("aria-label", "Retry extraction job " + job.id);
        footer.append(retry);
        card.append(footer);
      }
      cards.append(card);
    }
    async function loadJobs() {
      const seq = ++jobState.loadSeq;
      const statusFilter = document.getElementById("job-status").value;
      const projectFilter = document.getElementById("job-project").value;
      setText("jobs-scope", projectFilter || "All projects");
      const params = new URLSearchParams({ page: String(jobState.page) });
      if (statusFilter) params.set("status", statusFilter);
      if (projectFilter) params.set("project_id", projectFilter);
      const view = document.getElementById("operations-view");
      view.setAttribute("aria-busy", "true");
      try {
        const response = await fetch("/admin/api/jobs?" + params, { credentials: "same-origin", cache: "no-store" });
        if (!response.ok) throw new Error("Extraction jobs could not be loaded.");
        const data = await response.json();
        if (seq !== jobState.loadSeq) return;
        const jobs = Array.isArray(data.jobs) ? data.jobs : [];
        jobState.page = Number(data.page ?? 1);
        jobState.total = Number(data.total ?? 0);
        jobState.pageSize = Number(data.page_size ?? 25);
        jobState.loaded = true;
        const maxPage = Math.max(1, Math.ceil(jobState.total / Math.max(1, jobState.pageSize)));
        if (jobs.length === 0 && jobState.total > 0 && jobState.page > maxPage) {
          jobState.page = maxPage;
          await loadJobs();
          return;
        }
        const rows = document.getElementById("job-rows");
        const cards = document.getElementById("job-cards");
        rows.replaceChildren();
        cards.replaceChildren();
        if (!jobs.length) {
          const row = document.createElement("tr");
          const cell = document.createElement("td");
          cell.colSpan = 6;
          cell.className = "empty-state";
          cell.textContent = "No extraction jobs match these filters.";
          row.append(cell);
          rows.append(row);
          const empty = document.createElement("p");
          empty.className = "empty-state";
          empty.textContent = "No extraction jobs match these filters.";
          cards.append(empty);
        }
        for (const job of jobs) {
          const row = document.createElement("tr");
          const jobCell = document.createElement("td");
          const idEl = document.createElement("div");
          idEl.className = "job-id";
          idEl.textContent = job.id;
          const metaEl = document.createElement("div");
          metaEl.className = "claim-meta";
          if (job.project_id) {
            const pill = document.createElement("span");
            pill.className = "project-pill";
            pill.textContent = job.project_id;
            metaEl.append(pill);
          }
          const detailSpan = document.createElement("span");
          detailSpan.textContent = job.source_app + (job.workspace_id ? " · workspace: " + job.workspace_id : "");
          metaEl.append(detailSpan);
          jobCell.append(idEl, metaEl);
          const statusCell = document.createElement("td");
          statusCell.append(createBadge(job.status));
          const attemptsCell = createCell(formatNumber.format(job.attempt_count) + " (" + formatNumber.format(job.evidence_count) + " seg)");
          const errorCell = document.createElement("td");
          if (job.last_error) {
            const err = document.createElement("div");
            err.className = "job-error";
            err.textContent = job.last_error;
            errorCell.append(err);
          } else {
            const none = document.createElement("span");
            none.className = "muted-value";
            none.textContent = "—";
            errorCell.append(none);
          }
          const updatedCell = createCell(formatDate(job.updated_at));
          const actionCell = document.createElement("td");
          if (job.status === "failed" || job.status === "dead") {
            const retry = document.createElement("button");
            retry.type = "button";
            retry.className = "op-button retry-job";
            retry.dataset.jobId = job.id;
            retry.textContent = "Retry";
            retry.setAttribute("aria-label", "Retry extraction job " + job.id);
            actionCell.append(retry);
          } else {
            const none = document.createElement("span");
            none.className = "muted-value";
            none.textContent = "—";
            actionCell.append(none);
          }
          row.append(jobCell, statusCell, attemptsCell, errorCell, updatedCell, actionCell);
          rows.append(row);
          renderJobCard(job, cards);
        }
        setText("jobs-count", formatNumber.format(jobState.total) + " matching jobs");
        const first = jobState.total ? (jobState.page - 1) * jobState.pageSize + 1 : 0;
        const last = Math.min(jobState.page * jobState.pageSize, jobState.total);
        setText("jobs-page-label", jobState.total ? first + "–" + last + " of " + formatNumber.format(jobState.total) : "No jobs");
        document.getElementById("jobs-previous-page").disabled = jobState.page <= 1;
        document.getElementById("jobs-next-page").disabled = last >= jobState.total;
      } catch (cause) {
        if (seq !== jobState.loadSeq) return;
        showError(cause instanceof Error ? cause.message : "Extraction jobs could not be loaded.");
      } finally {
        if (seq === jobState.loadSeq) view.removeAttribute("aria-busy");
      }
    }
    async function retrySingleJob(jobId, button) {
      if (!jobId) return;
      if (button) button.disabled = true;
      try {
        const response = await fetch("/admin/api/jobs/" + encodeURIComponent(jobId) + "/retry", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: "{}"
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error?.message || "Job retry failed.");
        await refresh();
        showNotice("Extraction job queued for retry.");
      } catch (cause) {
        showError(cause instanceof Error ? cause.message : "Job retry failed.");
      } finally {
        if (button) button.disabled = false;
      }
    }
    async function refresh() {
      clearError();
      await loadOverview();
      await loadClaims();
      if (claimState.view === "operations" || jobState.loaded) await loadJobs();
    }
    async function adminMutation(path, method, payload, options) {
      const actionSeq = claimState.openSeq;
      const response = await fetch(path, {
        method,
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error?.message || "Claim update failed.");
      const shouldClose = Boolean(options && options.closeDialog) || data.deleted === true;
      if (shouldClose && claimState.openSeq === actionSeq) closeClaimDialog();
      await refresh();
      const dialog = document.getElementById("claim-dialog");
      if (!shouldClose && claimState.openSeq === actionSeq && dialog.open && claimState.currentClaim) {
        if (data.claim) renderClaimDetail(data);
        else await openClaim(claimState.currentClaim.id);
      }
      return data;
    }
    document.getElementById("approve-claim").addEventListener("click", openApproveDrawer);
    document.getElementById("edit-claim").addEventListener("click", openEditDrawer);
    document.getElementById("add-tag").addEventListener("click", openAddTagDrawer);
    document.getElementById("retract-claim").addEventListener("click", openRetractDrawer);
    document.getElementById("delete-claim").addEventListener("click", openDeleteDrawer);
    document.getElementById("close-dialog").addEventListener("click", closeClaimDialog);
    document.getElementById("claim-dialog").addEventListener("close", () => {
      if (!document.getElementById("claim-dialog").open) resetClaimDialogState();
    });
    document.getElementById("claim-filters").addEventListener("submit", (event) => {
      event.preventDefault();
      claimState.page = 1;
      syncUrlState();
      loadClaims();
    });
    for (const selectId of ["claim-project", "claim-category", "claim-status", "claim-type"]) {
      document.getElementById(selectId).addEventListener("change", () => {
        claimState.page = 1;
        syncUrlState();
        loadClaims();
      });
    }
    document.getElementById("previous-page").addEventListener("click", () => {
      if (claimState.page > 1) {
        claimState.page -= 1;
        syncUrlState();
        loadClaims();
      }
    });
    document.getElementById("next-page").addEventListener("click", () => {
      if (claimState.page * claimState.pageSize < claimState.total) {
        claimState.page += 1;
        syncUrlState();
        loadClaims();
      }
    });
    let pendingBatchRetry = null;
    function clearPendingBatchRetry() {
      pendingBatchRetry = null;
      document.getElementById("retry-dead-confirm").hidden = true;
    }
    for (const selectId of ["job-status", "job-project"]) {
      document.getElementById(selectId).addEventListener("change", () => {
        if (selectId === "job-project") clearPendingBatchRetry();
        jobState.page = 1;
        loadJobs();
      });
    }
    document.getElementById("retry-dead-limit").addEventListener("input", clearPendingBatchRetry);
    document.getElementById("retry-dead-limit").addEventListener("change", clearPendingBatchRetry);
    document.getElementById("retry-include-failed").addEventListener("change", clearPendingBatchRetry);
    document.getElementById("jobs-previous-page").addEventListener("click", () => {
      if (jobState.page > 1) {
        jobState.page -= 1;
        loadJobs();
      }
    });
    document.getElementById("jobs-next-page").addEventListener("click", () => {
      if (jobState.page * jobState.pageSize < jobState.total) {
        jobState.page += 1;
        loadJobs();
      }
    });
    document.getElementById("reset-breaker").addEventListener("click", () => {
      document.getElementById("reset-breaker-confirm").hidden = false;
    });
    document.getElementById("cancel-reset-breaker").addEventListener("click", () => {
      document.getElementById("reset-breaker-confirm").hidden = true;
    });
    document.getElementById("confirm-reset-breaker").addEventListener("click", async () => {
      const button = document.getElementById("confirm-reset-breaker");
      button.disabled = true;
      try {
        const response = await fetch("/admin/api/breaker/reset", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: "{}"
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error?.message || "Breaker reset failed.");
        document.getElementById("reset-breaker-confirm").hidden = true;
        if (data.llm_breaker) renderOpsBreaker(data.llm_breaker);
        await refresh();
        showNotice("LLM circuit breaker reset.");
      } catch (cause) {
        showError(cause instanceof Error ? cause.message : "Breaker reset failed.");
      } finally {
        button.disabled = false;
      }
    });
    document.getElementById("retry-dead-jobs").addEventListener("click", () => {
      const limit = Number(document.getElementById("retry-dead-limit").value);
      if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
        clearPendingBatchRetry();
        showError("Retry limit must be an integer between 1 and 50.");
        return;
      }
      clearError();
      const includeFailed = document.getElementById("retry-include-failed").checked;
      const projectId = document.getElementById("job-project").value || null;
      pendingBatchRetry = { limit, project_id: projectId, include_failed: includeFailed };
      const scopeLabel = projectId ? " in project " + projectId : " across all projects";
      const kindLabel = includeFailed ? "dead or failed" : "dead";
      setText("retry-dead-confirm-text", "Requeue up to " + limit + " " + kindLabel + " extraction jobs" + scopeLabel + "?");
      document.getElementById("retry-dead-confirm").hidden = false;
    });
    document.getElementById("cancel-retry-dead").addEventListener("click", clearPendingBatchRetry);
    document.getElementById("confirm-retry-dead").addEventListener("click", async () => {
      const snapshot = pendingBatchRetry;
      if (!snapshot) return;
      const button = document.getElementById("confirm-retry-dead");
      button.disabled = true;
      try {
        const response = await fetch("/admin/api/jobs/retry-dead", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(snapshot)
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error?.message || "Batch retry failed.");
        clearPendingBatchRetry();
        await refresh();
        showNotice("Queued " + formatNumber.format(data.retried ?? 0) + " extraction job(s) for retry.");
      } catch (cause) {
        showError(cause instanceof Error ? cause.message : "Batch retry failed.");
      } finally {
        button.disabled = false;
      }
    });
    document.getElementById("refresh").addEventListener("click", refresh);
    document.addEventListener("click", (event) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const tab = target.closest("[role=tab][data-view]");
      if (tab) {
        setView(tab.dataset.view);
        return;
      }
      if (target.closest(".open-operations")) {
        setView("operations", true);
        return;
      }
      const retryJobButton = target.closest(".retry-job");
      if (retryJobButton) {
        retrySingleJob(retryJobButton.dataset.jobId, retryJobButton);
        return;
      }
      const projectAction = target.closest(".view-project-claims");
      if (projectAction) {
        const projectId = projectAction.dataset.projectId || "";
        const projectSelect = document.getElementById("claim-project");
        if (projectId && ![...projectSelect.options].some((option) => option.value === projectId)) {
          projectSelect.add(createOption(projectId, projectId));
        }
        projectSelect.value = projectId;
        claimState.page = 1;
        setView("claims", true);
        loadClaims();
        return;
      }
      const removeFilter = target.closest(".remove-filter");
      if (removeFilter) {
        clearFilterKey(removeFilter.dataset.filterKey);
        claimState.page = 1;
        syncUrlState();
        loadClaims();
        return;
      }
      if (target.closest(".clear-filters")) {
        clearAllFilters();
        claimState.page = 1;
        syncUrlState();
        loadClaims();
        return;
      }
      if (target.closest(".cancel-claim-action")) {
        closeActionPanel();
        return;
      }
      const openButton = target.closest(".open-claim");
      if (openButton) {
        openClaim(openButton.dataset.claimId);
        return;
      }
      const editButton = target.closest(".edit-claim");
      if (editButton) {
        openClaim(editButton.dataset.claimId, "edit");
        return;
      }
      const deleteButton = target.closest(".delete-claim");
      if (deleteButton) {
        openClaim(deleteButton.dataset.claimId, "delete");
        return;
      }
      const tagButton = target.closest(".remove-tag");
      if (tagButton) openRemoveTagDrawer(tagButton.dataset.tag);
    });
    document.querySelector(".view-nav").addEventListener("keydown", (event) => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      const tabs = [...document.querySelectorAll("[role=tab]")];
      const current = tabs.indexOf(document.activeElement);
      const next = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : (current + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
      setView(tabs[next].dataset.view, true);
    });

    let promptDefaults = { extractor: "", verifier: "" };
    let promptBaseline = { extractor: "", verifier: "", isCustom: false, loaded: false };
    let savingPrompts = false;
    function isPromptsDirty() {
      if (!promptBaseline.loaded) return false;
      return document.getElementById("extractor-prompt").value !== promptBaseline.extractor
        || document.getElementById("verifier-prompt").value !== promptBaseline.verifier;
    }
    function updatePromptCounter(inputId, counterId) {
      const length = document.getElementById(inputId).value.trim().length;
      const counter = document.getElementById(counterId);
      counter.textContent = formatNumber.format(length) + " / " + formatNumber.format(MAX_PROMPT_CHARS);
      counter.classList.toggle("over-limit", length > MAX_PROMPT_CHARS);
      return length;
    }
    function updatePromptMeta() {
      const extractorLen = updatePromptCounter("extractor-prompt", "extractor-count");
      const verifierLen = updatePromptCounter("verifier-prompt", "verifier-count");
      const overLimit = extractorLen > MAX_PROMPT_CHARS || verifierLen > MAX_PROMPT_CHARS;
      document.getElementById("save-prompts").disabled = savingPrompts || overLimit;
      if (overLimit) {
        setText("prompt-status", "Exceeds 20,000 character limit");
        return;
      }
      if (!promptBaseline.loaded) return;
      if (isPromptsDirty()) {
        setText("prompt-status", promptBaseline.isCustom ? "Unsaved changes (custom)" : "Unsaved changes (defaults)");
      } else {
        setText("prompt-status", promptBaseline.isCustom ? "Custom prompts saved" : "Compiled defaults");
      }
    }
    async function loadPrompts() {
      try {
        const response = await fetch("/admin/api/prompts", { credentials: "same-origin", cache: "no-store" });
        if (!response.ok) throw new Error("Prompt configuration could not be loaded.");
        const data = await response.json();
        document.getElementById("extractor-prompt").value = data.extractor_instructions;
        document.getElementById("verifier-prompt").value = data.verifier_instructions;
        promptDefaults = { extractor: data.default_extractor_instructions, verifier: data.default_verifier_instructions };
        promptBaseline = {
          extractor: data.extractor_instructions,
          verifier: data.verifier_instructions,
          isCustom: Boolean(data.is_custom),
          loaded: true
        };
        updatePromptMeta();
      } catch (cause) {
        setText("prompt-status", cause instanceof Error ? cause.message : "Error loading prompts");
      }
    }
    document.getElementById("extractor-prompt").addEventListener("input", updatePromptMeta);
    document.getElementById("verifier-prompt").addEventListener("input", updatePromptMeta);
    window.addEventListener("beforeunload", (event) => {
      if (!isPromptsDirty()) return;
      event.preventDefault();
      event.returnValue = "";
    });
    document.getElementById("save-prompts").addEventListener("click", async () => {
      if (savingPrompts) return;
      const extractorEl = document.getElementById("extractor-prompt");
      const verifierEl = document.getElementById("verifier-prompt");
      const sentRawExtractor = extractorEl.value;
      const sentRawVerifier = verifierEl.value;
      const extractor = sentRawExtractor.trim();
      const verifier = sentRawVerifier.trim();
      if (!extractor || !verifier) {
        showError("Both extractor and verifier prompts must not be empty.");
        return;
      }
      if (extractor.length > MAX_PROMPT_CHARS || verifier.length > MAX_PROMPT_CHARS) {
        showError("Each prompt must be at most 20,000 characters.");
        return;
      }
      savingPrompts = true;
      updatePromptMeta();
      try {
        const response = await fetch("/admin/api/prompts", {
          method: "PUT",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ extractor_instructions: extractor, verifier_instructions: verifier })
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error?.message || "Save failed.");
        if (extractorEl.value === sentRawExtractor) extractorEl.value = extractor;
        if (verifierEl.value === sentRawVerifier) verifierEl.value = verifier;
        promptBaseline = { extractor, verifier, isCustom: true, loaded: true };
        document.getElementById("reset-prompts-confirm").hidden = true;
        showNotice("Extraction prompts saved.");
      } catch (cause) {
        showError(cause instanceof Error ? cause.message : "Save failed.");
      } finally {
        savingPrompts = false;
        updatePromptMeta();
      }
    });
    document.getElementById("reset-prompts").addEventListener("click", () => {
      document.getElementById("reset-prompts-confirm").hidden = false;
    });
    document.getElementById("cancel-reset-prompts").addEventListener("click", () => {
      document.getElementById("reset-prompts-confirm").hidden = true;
    });
    document.getElementById("confirm-reset-prompts").addEventListener("click", () => {
      document.getElementById("extractor-prompt").value = promptDefaults.extractor;
      document.getElementById("verifier-prompt").value = promptDefaults.verifier;
      document.getElementById("reset-prompts-confirm").hidden = true;
      updatePromptMeta();
      showNotice("Compiled defaults loaded into editor. Click Save prompts to persist.");
    });
    document.getElementById("run-test").addEventListener("click", async () => {
      const evidence = document.getElementById("test-evidence").value.trim();
      if (!evidence) {
        showError("Enter some evidence text to test.");
        return;
      }
      clearError();
      const results = document.getElementById("test-results");
      results.textContent = "Running extraction test…";
      const button = document.getElementById("run-test");
      button.disabled = true;
      try {
        const response = await fetch("/admin/api/prompts/test", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            evidence_text: evidence,
            extractor_instructions: document.getElementById("extractor-prompt").value,
            verifier_instructions: document.getElementById("verifier-prompt").value
          })
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error?.message || "Test failed.");
        results.replaceChildren();
        if (!data.candidates.length) {
          const empty = document.createElement("p");
          empty.className = "hint";
          empty.textContent = "No candidates extracted.";
          results.append(empty);
        }
        for (const [index, candidate] of data.candidates.entries()) {
          const card = document.createElement("article");
          card.className = "test-candidate";
          const title = document.createElement("h4");
          title.textContent = "Candidate " + index + ": " + label(candidate.candidate_kind || candidate.type || "Unknown") + " · " + (candidate.explicit ? "Explicit" : "Inferred");
          card.append(title);
          const metaRow = document.createElement("div");
          metaRow.className = "test-meta";
          if (candidate.operation) metaRow.append(createBadge(candidate.operation));
          if (candidate.category) metaRow.append(createBadge(candidate.category));
          if (candidate.applicability) metaRow.append(createBadge(candidate.applicability));
          if (candidate.scope_id) {
            const scopeBadge = document.createElement("span");
            scopeBadge.className = "badge";
            scopeBadge.textContent = "Scope: " + candidate.scope_id;
            metaRow.append(scopeBadge);
          }
          if (typeof candidate.confidence === "number" && Number.isFinite(candidate.confidence)) {
            const confidenceBadge = document.createElement("span");
            confidenceBadge.className = "badge";
            confidenceBadge.textContent = "Confidence " + Math.round(candidate.confidence * 100) + "%";
            metaRow.append(confidenceBadge);
          }
          if (metaRow.childNodes.length) card.append(metaRow);
          if (candidate.subject || candidate.memory_key) {
            const keyLine = document.createElement("div");
            keyLine.className = "claim-meta";
            keyLine.textContent = [candidate.subject, candidate.memory_key].filter(Boolean).join(" · ");
            card.append(keyLine);
          }
          const text = document.createElement("div");
          text.className = "detail-content";
          text.textContent = candidate.canonical_text || "(no canonical_text)";
          card.append(text);
          const verdict = data.verdicts.find((item) => item.candidate_index === index);
          if (verdict) {
            const verdictElement = document.createElement("div");
            verdictElement.className = "test-verdict " + verdict.verdict;
            verdictElement.textContent = label(verdict.verdict) + " — " + verdict.reason;
            card.append(verdictElement);
          }
          results.append(card);
        }
        for (const [titleText, rawValue] of [["Raw extractor output", data.rawExtractor], ["Raw verifier output", data.rawVerifier]]) {
          if (!rawValue) continue;
          const details = document.createElement("details");
          const summary = document.createElement("summary");
          summary.textContent = titleText;
          const raw = document.createElement("div");
          raw.className = "test-raw";
          raw.textContent = rawValue;
          details.append(summary, raw);
          results.append(details);
        }
      } catch (cause) {
        results.textContent = cause instanceof Error ? cause.message : "Test failed.";
      } finally {
        button.disabled = false;
      }
    });
    restoreUrlState();
    setView(claimState.view, false, true);
    loadPrompts();
    refresh();
`;
