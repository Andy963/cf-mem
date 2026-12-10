export const DASHBOARD_STYLES = `
    :root {
      color-scheme: dark;
      font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      background: #0d1219;
      color: #edf3fa;
      --surface: #151c26;
      --surface-strong: #1a2532;
      --surface-soft: #111923;
      --border: #293746;
      --border-strong: #426271;
      --muted: #9fb0c2;
      --subtle: #718397;
      --accent: #6ed2bc;
      --accent-strong: #163c3a;
      --warning: #ffd9a0;
      --warning-strong: #382d20;
      --danger: #ffb5b5;
      --danger-strong: #54282d;
    }
    * { box-sizing: border-box; }
    [hidden] { display: none !important; }
    body { margin: 0; min-width: 320px; background: radial-gradient(circle at top right, #193e45 0, transparent 38rem), #0d1219; }
    button, input, select, textarea { font: inherit; }
    button { cursor: pointer; border: 1px solid var(--border-strong); border-radius: 9px; padding: 10px 14px; color: #e9fbf5; background: var(--accent-strong); font-weight: 680; }
    button:hover { background: #1d504c; }
    button:focus-visible, input:focus, select:focus, textarea:focus { outline: 3px solid var(--accent); outline-offset: 2px; }
    button:disabled { cursor: not-allowed; opacity: .45; }
    .app-shell { width: min(1280px, calc(100% - 32px)); margin: 0 auto; padding: 34px 0 72px; }
    .app-header { display: flex; justify-content: space-between; align-items: flex-start; gap: 24px; margin-bottom: 24px; }
    .eyebrow { color: var(--accent); font-size: 12px; font-weight: 760; letter-spacing: .12em; text-transform: uppercase; }
    h1 { margin: 7px 0 0; font-size: clamp(30px, 5vw, 46px); letter-spacing: -.045em; line-height: 1; }
    .updated { margin-top: 9px; color: var(--muted); font-size: 14px; }
    .view-nav { display: flex; gap: 8px; margin-bottom: 24px; padding: 6px; overflow-x: auto; border: 1px solid var(--border); border-radius: 12px; background: rgba(21, 28, 38, .84); }
    .view-tab { flex: 0 0 auto; border-color: transparent; color: var(--muted); background: transparent; }
    .view-tab[aria-selected="true"] { border-color: #327562; color: #dffaf3; background: #123b34; }
    .error-banner { margin: 0 0 18px; padding: 12px 14px; border: 1px solid #7b4646; border-radius: 10px; color: #ffe0e0; background: #3a2227; }
    .notice-banner { margin: 0 0 18px; padding: 12px 14px; border: 1px solid #327562; border-radius: 10px; color: #dffaf3; background: #123b34; }
    .view-heading { display: flex; align-items: flex-end; justify-content: space-between; gap: 20px; margin-bottom: 18px; }
    .view-heading h2 { margin: 0; font-size: 22px; }
    .view-heading p { margin: 6px 0 0; color: var(--muted); font-size: 14px; }
    .metric-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px; }
    .metric-card, .panel { border: 1px solid var(--border); border-radius: 14px; background: rgba(21, 28, 38, .9); box-shadow: 0 16px 32px rgba(0, 0, 0, .13); }
    .metric-card { min-height: 132px; padding: 18px; }
    .metric-label { color: var(--muted); font-size: 13px; font-weight: 680; }
    .metric-value { margin-top: 20px; font-size: 30px; font-weight: 740; letter-spacing: -.04em; }
    .hint { margin-top: 6px; color: var(--subtle); font-size: 12px; }
    .panel { margin-top: 20px; overflow: hidden; }
    .panel-heading { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 18px 20px; border-bottom: 1px solid var(--border); }
    .panel-heading h2, .panel-heading h3 { margin: 0; font-size: 16px; }
    .panel-heading-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; }
    .status-pill { display: inline-flex; align-items: center; padding: 4px 10px; border: 1px solid #486477; border-radius: 999px; color: #bdd0dd; background: #1a2533; font-size: 12px; font-weight: 680; white-space: nowrap; }
    .status-pill.healthy { color: #a8ead7; border-color: #327562; background: #123b34; }
    .status-pill.warning { color: var(--warning); border-color: #765b35; background: var(--warning-strong); }
    .status-pill.degraded { color: var(--danger); border-color: #7b4646; background: #3a2227; }
    .pipeline-grid { padding: 16px 20px; }
    .pipeline-error { margin: 0; padding: 12px 20px 16px; border-top: 1px solid var(--border); color: var(--danger); font-size: 12px; overflow-wrap: anywhere; }
    .runtime-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; margin: 0; padding: 16px 20px; }
    .runtime-item { padding: 12px 14px; border: 1px solid var(--border); border-radius: 10px; background: var(--surface-soft); min-width: 0; }
    .runtime-item dt { color: var(--subtle); font-size: 11px; font-weight: 720; letter-spacing: .05em; text-transform: uppercase; }
    .runtime-item dd { margin: 6px 0 0; color: #dce7f2; font: 13px/1.45 ui-monospace, SFMono-Regular, Menlo, monospace; overflow-wrap: anywhere; }
    .table-wrap { overflow-x: auto; }
    table { width: 100%; border-collapse: collapse; text-align: left; }
    th, td { padding: 14px 16px; border-bottom: 1px solid var(--border); font-size: 14px; vertical-align: top; }
    th { color: var(--muted); font-size: 12px; font-weight: 700; letter-spacing: .04em; text-transform: uppercase; }
    tbody tr:last-child td { border-bottom: 0; }
    tbody tr:hover { background: rgba(110, 210, 188, .035); }
    .claims-table { min-width: 1080px; }
    .project-table { min-width: 720px; }
    .jobs-table { min-width: 920px; }
    .empty-state { padding: 30px 20px; color: var(--muted); text-align: center; }
    .filters { display: grid; grid-template-columns: minmax(220px, 1.5fr) repeat(4, minmax(140px, .7fr)) auto; gap: 12px; padding: 16px 20px; border-bottom: 1px solid var(--border); }
    input, select, textarea { width: 100%; min-height: 40px; padding: 8px 10px; color: #edf3fa; border: 1px solid var(--border-strong); border-radius: 8px; background: #161f2a; }
    textarea { min-height: 112px; resize: vertical; line-height: 1.5; }
    .active-filters { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; min-height: 48px; padding: 10px 20px; border-bottom: 1px solid var(--border); color: var(--muted); font-size: 13px; }
    .filter-chip { padding: 4px 10px; border: 1px solid #486477; border-radius: 999px; color: #c8d8e4; background: #1a2533; font-size: 12px; font-weight: 600; }
    button.filter-chip:hover { border-color: var(--accent); color: #edf3fa; background: #213447; }
    .claim-button { width: 100%; padding: 0; border: 0; border-radius: 0; color: #edf3fa; background: transparent; text-align: left; }
    .claim-button:hover { color: var(--accent); background: transparent; }
    .claim-text { display: -webkit-box; overflow: hidden; -webkit-box-orient: vertical; -webkit-line-clamp: 3; line-height: 1.45; }
    .claim-meta { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; margin-top: 7px; color: var(--subtle); font-size: 12px; overflow-wrap: anywhere; }
    .project-pill { display: inline-flex; align-items: center; padding: 2px 7px; border: 1px solid #355264; border-radius: 999px; color: #9fc8df; background: #14222f; font-size: 11px; font-weight: 680; }
    .badge, .tag, .source, .filter-chip { display: inline-flex; align-items: center; width: fit-content; border-radius: 999px; white-space: nowrap; }
    .badge { border: 1px solid #486477; padding: 3px 8px; color: #bdd0dd; font-size: 12px; }
    .badge.active { color: #a8ead7; border-color: #327562; background: #123b34; }
    .badge.retracted { color: var(--danger); border-color: #7b4646; background: #3a2227; }
    .badge.superseded { color: #d3bdff; border-color: #604e83; background: #2b253d; }
    .badge.proposed { color: var(--warning); border-color: #765b35; background: var(--warning-strong); }
    .badge.completed { color: #a8ead7; border-color: #327562; background: #123b34; }
    .badge.pending { color: #9fc8df; border-color: #355264; background: #14222f; }
    .badge.processing { color: #d3bdff; border-color: #604e83; background: #2b253d; }
    .badge.failed { color: var(--warning); border-color: #765b35; background: var(--warning-strong); }
    .badge.dead { color: var(--danger); border-color: #7b4646; background: #3a2227; }
    .label-stack { display: flex; flex-wrap: wrap; gap: 5px; }
    .tag { margin: 0; padding: 3px 8px; color: #b9cef9; background: #243251; font-size: 12px; }
    button.tag { cursor: pointer; }
    .source { padding: 3px 8px; color: #91d8ca; background: #153a37; font-size: 12px; font-weight: 680; }
    .muted-value { color: var(--subtle); }
    .table-actions, .dialog-actions, .card-actions { display: flex; align-items: center; gap: 8px; }
    .table-actions { flex-wrap: wrap; }
    .action-divider { width: 1px; height: 22px; margin: 0 2px; background: var(--border-strong); }
    .op-button { padding: 6px 9px; border-color: var(--border-strong); color: #c5d7e4; background: var(--surface-strong); font-size: 12px; }
    .op-button:hover { color: var(--accent); background: #233448; }
    .op-button.danger, .danger { color: #ffd4d4; border-color: #8c4c4c; background: var(--danger-strong); }
    .op-button.danger:hover, .danger:hover { background: #70333a; }
    .link-action { padding: 4px 7px; border-color: transparent; color: var(--accent); background: transparent; font-size: 12px; }
    .link-action:hover { color: #bff6e9; background: #153a37; }
    .pager { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 14px 20px; border-top: 1px solid var(--border); color: var(--muted); font-size: 13px; }
    .pager-controls { display: flex; gap: 8px; }
    .claim-cards, .job-cards { display: none; padding: 12px; }
    .claim-card, .job-card { padding: 15px; border: 1px solid var(--border); border-radius: 12px; background: var(--surface-soft); }
    .claim-card + .claim-card, .job-card + .job-card { margin-top: 10px; }
    .ops-breaker-body { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 16px; padding: 18px 20px; }
    .ops-breaker-meta { min-width: 0; color: var(--muted); font-size: 14px; overflow-wrap: anywhere; }
    .ops-toolbar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; padding: 16px 20px; border-bottom: 1px solid var(--border); }
    .ops-filters { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
    .ops-filters select { width: auto; min-width: 160px; }
    .ops-batch-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
    .ops-batch-controls label { display: inline-flex; align-items: center; gap: 6px; color: var(--muted); font-size: 13px; }
    .inline-number { width: 76px; min-height: 36px; padding: 6px 8px; }
    .checkbox-label input[type="checkbox"] { width: auto; min-height: auto; margin: 0; }
    .ops-confirm-row { padding: 0 20px 16px; }
    .job-id { font: 12px/1.4 ui-monospace, SFMono-Regular, Menlo, monospace; color: #dce7f2; overflow-wrap: anywhere; }
    .job-error { color: var(--danger); font-size: 12px; overflow-wrap: anywhere; max-width: 380px; }
    .claim-card .claim-button { font-size: 15px; }
    .claim-card-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; margin-top: 14px; }
    .claim-card-section { min-width: 0; }
    .claim-card-label { display: block; margin-bottom: 6px; color: var(--subtle); font-size: 11px; font-weight: 720; letter-spacing: .05em; text-transform: uppercase; }
    .claim-card-footer { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-top: 15px; padding-top: 12px; border-top: 1px solid var(--border); }
    .prompt-layout { display: grid; grid-template-columns: minmax(0, 1fr) minmax(280px, .7fr); gap: 18px; padding: 20px; }
    .prompt-editor { display: grid; gap: 16px; align-content: start; }
    .prompt-field { display: grid; gap: 7px; }
    .prompt-field-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
    .prompt-field label, .prompt-test label { color: var(--muted); font-size: 13px; font-weight: 680; }
    .field-counter { color: var(--subtle); font-size: 12px; font-variant-numeric: tabular-nums; }
    .field-counter.over-limit { color: var(--danger); font-weight: 700; }
    .prompt-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
    .prompt-confirm-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; width: 100%; padding: 12px 14px; border: 1px solid #765b35; border-radius: 10px; color: var(--warning); background: var(--warning-strong); font-size: 13px; }
    .prompt-test { padding: 18px; border: 1px solid var(--border); border-radius: 12px; background: var(--surface-soft); }
    .prompt-test h3 { margin: 0 0 14px; }
    .prompt-test > textarea { margin-bottom: 10px; }
    #test-results { margin-top: 18px; }
    .test-candidate { margin-bottom: 12px; padding: 13px; border: 1px solid var(--border); border-radius: 9px; background: #101720; }
    .test-candidate h4 { margin: 0 0 8px; font-size: 14px; }
    .test-meta { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 8px; }
    .test-verdict { margin-top: 8px; font-weight: 680; }
    .test-verdict.accept { color: #a8ead7; }
    .test-verdict.reject { color: var(--danger); }
    .test-verdict.hold { color: var(--warning); }
    .test-raw { margin-top: 12px; max-height: 300px; overflow: auto; padding: 12px; border: 1px solid var(--border); border-radius: 8px; color: var(--subtle); background: #0d141c; font: 12px/1.5 ui-monospace, monospace; white-space: pre-wrap; overflow-wrap: anywhere; }
    dialog { width: min(920px, calc(100% - 32px)); max-height: calc(100dvh - 32px); padding: 0; overflow: hidden; color: #edf3fa; border: 1px solid var(--border-strong); border-radius: 16px; background: var(--surface); box-shadow: 0 30px 80px rgba(0, 0, 0, .5); }
    dialog:not([open]) { display: none; }
    dialog[open] { display: flex; flex-direction: column; }
    dialog::backdrop { background: rgba(4, 8, 12, .76); backdrop-filter: blur(3px); }
    .dialog-head { position: sticky; top: 0; z-index: 2; flex: 0 0 auto; display: flex; justify-content: space-between; align-items: center; gap: 18px; padding: 16px 18px; border-bottom: 1px solid var(--border); background: rgba(21, 28, 38, .97); }
    .dialog-head h2 { margin: 0; font-size: 19px; }
    .dialog-actions { flex-wrap: wrap; justify-content: flex-end; }
    .destructive-actions { display: flex; align-items: center; gap: 8px; padding-left: 10px; border-left: 1px solid #7b4646; }
    .claim-action-panel { flex: 0 1 auto; min-height: 0; max-height: 65dvh; overflow-y: auto; padding: 16px 18px; border-bottom: 1px solid var(--border); background: #101822; }
    .inline-form { display: grid; gap: 12px; }
    .inline-form h3 { margin: 0; font-size: 15px; }
    .inline-form p { margin: 0; color: var(--muted); font-size: 13px; line-height: 1.5; overflow-wrap: anywhere; }
    .inline-form.danger-form { padding: 14px; border: 1px solid #7b4646; border-radius: 10px; background: #26171b; }
    .inline-field { display: grid; gap: 6px; }
    .inline-field label { color: var(--muted); font-size: 12px; font-weight: 680; }
    .inline-field textarea.code-input { font: 13px/1.45 ui-monospace, SFMono-Regular, Menlo, monospace; }
    .inline-form-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
    .inline-form .field-error, .field-error { margin: 0; color: var(--danger); font-size: 12px; font-weight: 640; }
    #claim-detail { flex: 1 1 auto; min-height: 0; max-height: calc(100dvh - 86px); overflow-y: auto; padding: 18px; }
    .detail-section + .detail-section { margin-top: 16px; }
    .detail-section { padding: 16px; border: 1px solid var(--border); border-radius: 12px; background: var(--surface-soft); }
    .detail-section h3 { margin: 0 0 12px; font-size: 14px; letter-spacing: .04em; text-transform: uppercase; }
    .detail-content { white-space: pre-wrap; overflow-wrap: anywhere; font-size: 15px; line-height: 1.6; }
    .detail-grid { display: grid; grid-template-columns: minmax(120px, .45fr) minmax(0, 1fr); gap: 8px 14px; margin: 0; }
    .detail-grid dt { color: var(--subtle); font-size: 12px; font-weight: 700; }
    .detail-grid dd { margin: 0; overflow-wrap: anywhere; }
    .evidence-list { display: grid; gap: 10px; }
    .evidence-item { padding: 12px; border: 1px solid var(--border); border-radius: 9px; background: #101720; }
    .evidence-item p { margin: 7px 0 0; color: #c8d5df; line-height: 1.5; }
    @media (max-width: 900px) {
      .metric-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .runtime-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .filters { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .filters input { grid-column: 1 / -1; }
      .prompt-layout { grid-template-columns: 1fr; }
    }
    @media (max-width: 720px) {
      .app-shell { width: min(100% - 20px, 1280px); padding-top: 20px; }
      .app-header { align-items: center; }
      .view-heading { align-items: flex-start; flex-direction: column; }
      .metric-grid { gap: 10px; }
      .metric-card { min-height: 112px; padding: 14px; }
      .metric-value { margin-top: 16px; font-size: 25px; }
      .runtime-grid { grid-template-columns: 1fr; padding: 14px; }
      .filters { grid-template-columns: 1fr; padding: 14px; }
      .filters input { grid-column: auto; }
      .filters button { width: 100%; }
      .active-filters { padding: 10px 14px; }
      .claims-table-wrap { display: none; }
      .claim-cards { display: block; }
      .jobs-table-wrap { display: none; }
      .job-cards { display: block; }
      .ops-toolbar, .ops-filters, .ops-batch-controls { align-items: stretch; flex-direction: column; }
      .ops-filters select { width: 100%; }
      .claim-card-grid { grid-template-columns: 1fr; }
      .claim-card-footer { align-items: flex-start; flex-direction: column; }
      .pager { align-items: flex-start; flex-direction: column; padding: 14px; }
      dialog { width: 100%; max-width: none; height: 100dvh; max-height: none; margin: 0; border: 0; border-radius: 0; }
      .dialog-head { align-items: flex-start; flex-direction: column; }
      .dialog-actions { width: 100%; justify-content: flex-start; }
      .destructive-actions { padding-left: 0; border-left: 0; }
      .claim-action-panel { max-height: 60dvh; padding: 12px; }
      #claim-detail { max-height: none; padding: 12px; }
    }
`;
