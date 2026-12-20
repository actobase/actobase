/* Actobase Pro Workspaces Showcase — v2.4.5
 * Zero-dependency typed-array columnar engine (25K–100K rows), multi-window
 * cross-filtering with immutable domain colors, locked axis scales + auto-zoom toggle,
 * multi-select clickable legends, < 1 ms deterministic NL -> Typed Query IR bar,
 * sortable paginated ledger (all <th> headers), row inspector with live state actions,
 * RBAC enforcement, formula-safe CSV export, and live parameterized SQL preview.
 * Strictly client-side synthetic demo data — zero external calls, zero unsafe HTML sinks.
 */
(function () {
  "use strict";

  const PAGE_SIZE = 50;
  const CSV_MAX_ROWS = 5000;
  const REGIONS = ["North America", "EMEA", "APAC", "LATAM"];

  // Immutable color binding by DOMAIN VALUE (never by filtered array index!)
  const DOMAIN_COLORS = {
    "North America": "#38bdf8",
    "EMEA": "#34d399",
    "APAC": "#a78bfa",
    "LATAM": "#fbbf24",
    "Paid": "#34d399",
    "Healthy": "#34d399",
    "Active": "#34d399",
    "Approved": "#34d399",
    "Open": "#60a5fa",
    "Review": "#60a5fa",
    "Pending": "#60a5fa",
    "Acknowledged": "#60a5fa",
    "Overdue": "#f87171",
    "Incident": "#f87171",
    "Past Due": "#f87171",
    "Expired": "#f87171",
    "Disputed": "#f59e0b",
    "Degraded": "#f59e0b",
    "Opted Out": "#f59e0b",
    "Q1 2026": "#60a5fa",
    "Q2 2026": "#34d399",
    "Q3 2026": "#fbbf24",
    "Q4 2026": "#f472b6",
    "00:00-06:00": "#60a5fa",
    "06:00-12:00": "#34d399",
    "12:00-18:00": "#fbbf24",
    "18:00-24:00": "#f472b6",
    "0-30 days": "#f87171",
    "31-60 days": "#fbbf24",
    "61-90 days": "#60a5fa",
    "90+ days": "#34d399",
  };
  const FALLBACK_PAL = ["#38bdf8", "#34d399", "#fbbf24", "#f472b6", "#a78bfa", "#fb923c"];

  const DOMAIN_COLOR_MAP = new Map(Object.entries(DOMAIN_COLORS));

  function colorForDomain(label, fallbackIdx) {
    return DOMAIN_COLOR_MAP.get(label) || FALLBACK_PAL[fallbackIdx % FALLBACK_PAL.length];
  }

  const APPS = {
    invoiceradar: {
      id: "invoiceradar",
      name: "InvoiceRadar",
      subtitle: "B2B AR & Dunning",
      accent: "#f59e0b",
      baseRows: 50000,
      table: "invoices",
      idPrefix: "INV",
      amountLabel: "Amount (USD)",
      dim2Label: "Client Segment",
      dim2: ["Enterprise", "Mid-Market", "Growth", "Agency", "Public Sector", "Startup"],
      statuses: ["Paid", "Open", "Overdue", "Disputed"],
      windows: ["Q1 2026", "Q2 2026", "Q3 2026", "Q4 2026"],
      actionLabel: "Mark Paid",
      actionFrom: ["Open", "Overdue", "Disputed"],
      actionToStatus: 0,
      actionRoles: ["Owner", "Manager"],
      amountMin: 450,
      amountMax: 42000,
      metricUnit: "USD",
      workflow: ["Created", "Open", "Overdue", "Disputed", "Paid"],
      nlExamples: [
        "North America + EMEA overdue > $5000 sort amount desc",
        "hide disputed open growth invoices",
        "Q1 + Q2 paid sorted by amount desc limit 25",
      ],
      guarantees: [
        "Payment amount can never exceed remaining invoice balance.",
        "Closed invoices transition to Paid strictly when balance reaches $0.00.",
        "Strict tenant_id isolation prevents cross-account invoice visibility.",
        "All CSV exports neutralize leading formula characters (=, +, -, @).",
      ],
      schema: [
        { tbl: "clients", cols: ["tenant_id TEXT NOT NULL", "id BIGINT NOT NULL", "name TEXT NOT NULL", "segment TEXT", "PRIMARY KEY (tenant_id, id)"] },
        { tbl: "invoices", cols: ["tenant_id TEXT NOT NULL", "id BIGINT NOT NULL", "client_id BIGINT", "region TEXT", "status TEXT", "amount_cents BIGINT", "PRIMARY KEY (tenant_id, id)"] },
        { tbl: "payments", cols: ["tenant_id TEXT NOT NULL", "id BIGINT NOT NULL", "invoice_id BIGINT", "paid_cents BIGINT", "PRIMARY KEY (tenant_id, id)"] },
        { tbl: "audit_log", cols: ["tenant_id TEXT NOT NULL", "id BIGINT NOT NULL", "actor_role TEXT", "action TEXT", "created_at TEXT"] },
      ],
    },
    pulsewatch: {
      id: "pulsewatch",
      name: "PulseWatch",
      subtitle: "Uptime & SRE SLOs",
      accent: "#2dd4bf",
      baseRows: 100000,
      table: "health_checks",
      idPrefix: "CHK",
      amountLabel: "Latency (ms)",
      dim2Label: "Service",
      dim2: ["API Gateway", "Auth Service", "Query Plane", "Billing Hook", "CDN Edge", "Search Index"],
      statuses: ["Healthy", "Degraded", "Incident", "Acknowledged"],
      windows: ["00:00-06:00", "06:00-12:00", "12:00-18:00", "18:00-24:00"],
      actionLabel: "Acknowledge Incident",
      actionFrom: ["Degraded", "Incident"],
      actionToStatus: 3,
      actionRoles: ["Owner", "Manager"],
      amountMin: 4,
      amountMax: 420,
      metricUnit: "ms",
      workflow: ["Healthy", "Degraded", "Incident", "Acknowledged", "Resolved"],
      nlExamples: [
        "hide healthy incident latency > 200ms sort latency desc",
        "EMEA + APAC degraded API Gateway",
        "query plane latency > 150ms sort latency desc",
      ],
      guarantees: [
        "Uptime basis points remain bounded within 0..10000 across rollups.",
        "Incident alerts deduplicate cleanly within each monitor epoch.",
        "Outbound probe targets block private IPv4/IPv6 and metadata CIDRs.",
        "Multi-tenant isolation scopes every endpoint check by tenant_id.",
      ],
      schema: [
        { tbl: "endpoints", cols: ["tenant_id TEXT NOT NULL", "id BIGINT NOT NULL", "service TEXT NOT NULL", "region TEXT", "PRIMARY KEY (tenant_id, id)"] },
        { tbl: "health_checks", cols: ["tenant_id TEXT NOT NULL", "id BIGINT NOT NULL", "endpoint_id BIGINT", "status TEXT", "latency_ms INT", "PRIMARY KEY (tenant_id, id)"] },
        { tbl: "incidents", cols: ["tenant_id TEXT NOT NULL", "id BIGINT NOT NULL", "endpoint_id BIGINT", "severity TEXT", "state TEXT"] },
        { tbl: "audit_log", cols: ["tenant_id TEXT NOT NULL", "id BIGINT NOT NULL", "actor_role TEXT", "action TEXT", "created_at TEXT"] },
      ],
    },
    clausevault: {
      id: "clausevault",
      name: "ClauseVault",
      subtitle: "Contracts & Renewals",
      accent: "#60a5fa",
      baseRows: 25000,
      table: "contracts",
      idPrefix: "CTR",
      amountLabel: "Annual Value (USD)",
      dim2Label: "Clause Tag",
      dim2: ["Auto-Renew", "Price Cap 5%", "GDPR DPA", "SLA 99.9%", "Seat Minimum", "IP Ownership"],
      statuses: ["Active", "Review", "Opted Out", "Expired"],
      windows: ["0-30 days", "31-60 days", "61-90 days", "90+ days"],
      actionLabel: "Flag Renewal Review",
      actionFrom: ["Active"],
      actionToStatus: 1,
      actionRoles: ["Owner", "Manager"],
      amountMin: 2400,
      amountMax: 185000,
      metricUnit: "USD",
      workflow: ["Active", "Review", "Opted Out", "Expired"],
      nlExamples: [
        "auto-renew active > $50000 sort amount desc",
        "hide expired 0-30 days review",
        "EMEA gdpr dpa > $25000",
      ],
      guarantees: [
        "Only Owner/Legal roles can approve or remove contract records.",
        "Status transitions preserve auto-renew flags unless explicitly opted out.",
        "Annual commitment rollup equals exact sum of active contracts.",
        "Append-only audit trail logs every status mutation with actor role.",
      ],
      schema: [
        { tbl: "vendors", cols: ["tenant_id TEXT NOT NULL", "id BIGINT NOT NULL", "name TEXT NOT NULL", "category TEXT", "PRIMARY KEY (tenant_id, id)"] },
        { tbl: "contracts", cols: ["tenant_id TEXT NOT NULL", "id BIGINT NOT NULL", "vendor_id BIGINT", "clause_tag TEXT", "status TEXT", "annual_cents BIGINT"] },
        { tbl: "clauses", cols: ["tenant_id TEXT NOT NULL", "id BIGINT NOT NULL", "contract_id BIGINT", "risk_level TEXT", "excerpt TEXT"] },
        { tbl: "audit_log", cols: ["tenant_id TEXT NOT NULL", "id BIGINT NOT NULL", "actor_role TEXT", "action TEXT", "created_at TEXT"] },
      ],
    },
    leasegrid: {
      id: "leasegrid",
      name: "LeaseGrid",
      subtitle: "CRE Rent Roll & NOI",
      accent: "#34d399",
      baseRows: 25000,
      table: "leases",
      idPrefix: "LSE",
      amountLabel: "Monthly Rent (USD)",
      dim2Label: "Unit Type",
      dim2: ["Office", "Retail", "Industrial", "Mixed-Use", "Lab Suite", "Logistics"],
      statuses: ["Pending", "Paid", "Past Due", "Approved"],
      windows: ["Q1 2026", "Q2 2026", "Q3 2026", "Q4 2026"],
      actionLabel: "Approve Payout",
      actionFrom: ["Pending", "Paid"],
      actionToStatus: 3,
      actionRoles: ["Owner"],
      amountMin: 1100,
      amountMax: 28000,
      metricUnit: "USD",
      workflow: ["Pending", "Paid", "Approved", "Past Due"],
      nlExamples: [
        "office + industrial past due > $8000 sort amount desc",
        "hide past due paid approved",
        "North America retail Q1 + Q2",
      ],
      guarantees: [
        "Overlapping active lease dates on the same unit are rejected (409).",
        "Owner payout uniqueness prevents double-disbursement per month.",
        "Property managers cannot execute owner payout approvals.",
        "Bulk CSV imports execute atomically with full rollback on invalid rows.",
      ],
      schema: [
        { tbl: "properties", cols: ["tenant_id TEXT NOT NULL", "id BIGINT NOT NULL", "name TEXT NOT NULL", "region TEXT", "PRIMARY KEY (tenant_id, id)"] },
        { tbl: "leases", cols: ["tenant_id TEXT NOT NULL", "id BIGINT NOT NULL", "property_id BIGINT", "unit_type TEXT", "status TEXT", "rent_cents BIGINT"] },
        { tbl: "payouts", cols: ["tenant_id TEXT NOT NULL", "id BIGINT NOT NULL", "property_id BIGINT", "period_month TEXT", "UNIQUE (tenant_id, property_id, period_month)"] },
        { tbl: "audit_log", cols: ["tenant_id TEXT NOT NULL", "id BIGINT NOT NULL", "actor_role TEXT", "action TEXT", "created_at TEXT"] },
      ],
    },
  };

  function esc(v) {
    return String(v == null ? "" : v)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function csvSafe(v) {
    const s = String(v == null ? "" : v);
    const safe = s && "=+-@\t\r".indexOf(s[0]) !== -1 ? "'" + s : s;
    return '"' + safe.replace(/"/g, '""') + '"';
  }

  function fmtMoney(v) {
    if (Math.abs(v) >= 1e9) return "$" + (v / 1e9).toFixed(2) + "B";
    if (Math.abs(v) >= 1e6) return "$" + (v / 1e6).toFixed(2) + "M";
    if (Math.abs(v) >= 1e4) return "$" + Math.round(v).toLocaleString("en-US");
    return "$" + v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function fmtMetric(app, v) {
    if (app.metricUnit === "ms") return v.toFixed(1) + " ms";
    return fmtMoney(v);
  }

  function fmtCompact(v) {
    if (v >= 1e6) return (v / 1e6).toFixed(1) + "M";
    if (v >= 1e3) return (v / 1e3).toFixed(1) + "K";
    return String(Math.round(v));
  }

  function makeRng(seed) {
    let s = seed | 0 || 123456789;
    return function () {
      s ^= s << 13;
      s ^= s >>> 17;
      s ^= s << 5;
      return (s >>> 0) / 4294967296;
    };
  }

  function buildDataset(app, rowCount) {
    const t0 = performance.now();
    const rng = makeRng((app.id.charCodeAt(0) * 9973) ^ (rowCount * 31));
    const regionCol = new Uint8Array(rowCount);
    const dim2Col = new Uint8Array(rowCount);
    const statusCol = new Uint8Array(rowCount);
    const windowCol = new Uint8Array(rowCount);
    const amountCol = new Float64Array(rowCount);
    const auxCol = new Int32Array(rowCount);

    const nReg = REGIONS.length;
    const nDim2 = app.dim2.length;
    const nStat = app.statuses.length;
    const nWin = app.windows.length;
    const span = app.amountMax - app.amountMin;

    for (let i = 0; i < rowCount; i++) {
      const r1 = rng(), r2 = rng(), r3 = rng(), r4 = rng(), r5 = rng();
      regionCol[i] = r1 < 0.42 ? 0 : r1 < 0.72 ? 1 : r1 < 0.90 ? 2 : 3;
      dim2Col[i] = (r2 * nDim2) | 0;
      statusCol[i] = r3 < 0.48 ? 0 : r3 < 0.76 ? 1 : r3 < 0.92 ? 2 : (nStat > 3 ? 3 : nStat - 1);
      windowCol[i] = (r4 * nWin) | 0;
      amountCol[i] = ((app.amountMin + r5 * r5 * span) * 100 | 0) * 0.01;
      auxCol[i] = ((rng() * 90) | 0) + 1;
    }

    const baseReg = new Uint32Array(nReg);
    const baseDim2 = new Uint32Array(nDim2);
    const baseStat = new Uint32Array(nStat);
    const baseWin = new Uint32Array(nWin);
    for (let i = 0; i < rowCount; i++) {
      baseReg[regionCol[i]]++;
      baseDim2[dim2Col[i]]++;
      baseStat[statusCol[i]]++;
      baseWin[windowCol[i]]++;
    }

    return {
      appId: app.id,
      rowCount,
      initMs: performance.now() - t0,
      regionCol,
      dim2Col,
      statusCol,
      windowCol,
      amountCol,
      auxCol,
      baseReg,
      baseDim2,
      baseStat,
      baseWin,
    };
  }

  function fullSet(len) {
    const s = new Set();
    for (let i = 0; i < len; i++) s.add(i);
    return s;
  }

  function dimColorsArray(labels) {
    return labels.map((l, idx) => colorForDomain(l, idx));
  }

  const state = {
    appId: "invoiceradar",
    stress100k: false,
    view: "overview",
    role: "Owner",
    autoZoomAxes: false,
    // Multi-select Sets: default ALL enabled (supports select 2, deselect 1!)
    selected: {
      region: fullSet(REGIONS.length),
      dim2: fullSet(APPS.invoiceradar.dim2.length),
      status: fullSet(APPS.invoiceradar.statuses.length),
      window: fullSet(APPS.invoiceradar.windows.length),
    },
    minAmount: null,
    maxAmount: null,
    limitRows: null,
    search: "",
    sortKey: "id",
    sortDir: "asc",
    page: 1,
    inspectedRow: 0,
    inspectorMsg: "",
    audit: [],
    dataset: null,
    filtered: null,
    lastFilterMs: 0,
    lastNlMs: 0,
    lastNlIr: null,
  };

  const cache = new Map();

  function getApp() {
    return APPS[state.appId];
  }

  function resetSelections(app) {
    state.selected = {
      region: fullSet(REGIONS.length),
      dim2: fullSet(app.dim2.length),
      status: fullSet(app.statuses.length),
      window: fullSet(app.windows.length),
    };
    state.minAmount = null;
    state.maxAmount = null;
    state.limitRows = null;
    state.search = "";
    state.lastNlIr = null;
    const si = document.getElementById("ledger-search");
    if (si) si.value = "";
    const nli = document.getElementById("nl-input");
    if (nli) nli.value = "";
  }

  function ensureDataset() {
    const app = getApp();
    const target = state.stress100k ? 100000 : app.baseRows;
    const key = app.id + ":" + target;
    if (!cache.has(key)) cache.set(key, buildDataset(app, target));
    state.dataset = cache.get(key);
    if (!state.audit.length) {
      state.audit.push({
        ts: new Date().toISOString().slice(11, 19) + "Z",
        role: "System",
        action: "WORKSPACE_BOOT",
        target: app.name,
        detail: "Initialized " + target.toLocaleString("en-US") + " typed-array rows in " + state.dataset.initMs.toFixed(1) + " ms",
      });
    }
  }

  // Deterministic < 1 ms Natural Language -> Typed Query IR parser (zero external calls!)
  function parseNaturalQuery(raw, app) {
    const t0 = performance.now();
    const q = String(raw || "").trim();
    const ql = q.toLowerCase();
    const ir = {
      raw: q,
      filters: { region: [], dim2: [], status: [], window: [] },
      exclude: { status: [] },
      range: { min: null, max: null },
      sort: null,
      limit: null,
    };

    const isHide = /\b(hide|exclude|without)\s+/.test(ql);
    function matchList(list, key, allowExclude) {
      list.forEach((lbl, idx) => {
        const ll = lbl.toLowerCase();
        const shortTok = ll.split(/\s+/)[0];
        if (ql.indexOf(ll) !== -1 || (shortTok.length >= 4 && new RegExp("\\b" + shortTok.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\b").test(ql))) {
          if (allowExclude && new RegExp("\\b(?:hide|exclude|without)\\s+(?:[a-z0-9-]+\\s+){0,1}" + shortTok.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).test(ql)) {
            ir.exclude[key].push(idx);
          } else {
            ir.filters[key].push(idx);
          }
        }
      });
    }

    // Region shortcuts (EU -> EMEA, US/NA -> North America)
    if (/\b(us|usa|na|north america)\b/.test(ql)) ir.filters.region.push(0);
    if (/\b(eu|emea|europe)\b/.test(ql)) ir.filters.region.push(1);
    if (/\b(apac|asia)\b/.test(ql)) ir.filters.region.push(2);
    if (/\b(latam)\b/.test(ql)) ir.filters.region.push(3);

    matchList(app.dim2, "dim2", false);
    matchList(app.statuses, "status", isHide);
    app.windows.forEach((w, idx) => {
      const wl = w.toLowerCase();
      const shortW = wl.split(/\s+/)[0];
      if (ql.indexOf(wl) !== -1 || new RegExp("\\b" + shortW.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\b").test(ql)) {
        ir.filters.window.push(idx);
      }
    });

    // Numeric range (e.g. > $5000, > 200ms, < 1000)
    const mGt = ql.match(/(?:>|over|above)\s*\$?\s*([0-9]+(?:\.[0-9]+)?)\s*(k|ms)?/);
    if (mGt) {
      let val = Number(mGt[1]);
      if (mGt[2] === "k") val *= 1000;
      ir.range.min = val;
    }
    const mLt = ql.match(/(?:<|under|below)\s*\$?\s*([0-9]+(?:\.[0-9]+)?)\s*(k|ms)?/);
    if (mLt) {
      let val = Number(mLt[1]);
      if (mLt[2] === "k") val *= 1000;
      ir.range.max = val;
    }

    // Sort clause
    const mSort = ql.match(/(?:sort(?:ed)?(?:\s+by)?)\s+(id|region|status|amount|balance|latency|rent|segment|service|window)\s*(asc|desc)?/);
    if (mSort) {
      const rawK = mSort[1];
      const key = (rawK === "balance" || rawK === "latency" || rawK === "rent") ? "amount" : (rawK === "segment" || rawK === "service") ? "dim2" : rawK;
      ir.sort = { key, dir: mSort[2] || "desc" };
    }

    // Limit clause
    const mLim = ql.match(/\blimit\s+([0-9]{1,5})\b/);
    if (mLim) ir.limit = Math.max(1, Math.min(5000, Number(mLim[1])));

    return { ir, ms: performance.now() - t0 };
  }

  function applyNaturalQuery(raw) {
    const app = getApp();
    const { ir, ms } = parseNaturalQuery(raw, app);
    state.lastNlMs = ms;
    state.lastNlIr = ir;

    state.selected.region = ir.filters.region.length ? new Set(ir.filters.region) : fullSet(REGIONS.length);
    state.selected.dim2 = ir.filters.dim2.length ? new Set(ir.filters.dim2) : fullSet(app.dim2.length);
    if (ir.filters.status.length) {
      state.selected.status = new Set(ir.filters.status);
    } else if (ir.exclude.status.length) {
      const s = fullSet(app.statuses.length);
      ir.exclude.status.forEach((x) => s.delete(x));
      state.selected.status = s.size ? s : fullSet(app.statuses.length);
    } else {
      state.selected.status = fullSet(app.statuses.length);
    }
    state.selected.window = ir.filters.window.length ? new Set(ir.filters.window) : fullSet(app.windows.length);
    state.minAmount = ir.range.min;
    state.maxAmount = ir.range.max;
    state.limitRows = ir.limit;
    if (ir.sort) {
      state.sortKey = ir.sort.key;
      state.sortDir = ir.sort.dir;
    }
    state.page = 1;
    state.audit.unshift({
      ts: new Date().toISOString().slice(11, 19) + "Z",
      role: state.role,
      action: "NL_QUERY_IR",
      target: app.name,
      detail: '"' + raw.slice(0, 60) + '" → ' + ms.toFixed(2) + " ms",
    });
    updateAll();
  }

  function toggleMultiSelect(dimKey, idx, maxLen, isolateOnly) {
    const cur = state.selected[dimKey];
    if (isolateOnly) {
      state.selected[dimKey] = (cur.size === 1 && cur.has(idx)) ? fullSet(maxLen) : new Set([idx]);
    } else if (cur.has(idx)) {
      if (cur.size === 1) {
        // Clicking the last active item resets to ALL
        state.selected[dimKey] = fullSet(maxLen);
      } else {
        cur.delete(idx);
      }
    } else {
      cur.add(idx);
    }
    state.page = 1;
    updateAll();
  }

  function rowMatchesSearch(app, ds, i, needle) {
    if (!needle) return true;
    const idStr = (app.idPrefix + "-" + (i + 1001)).toLowerCase();
    if (idStr.indexOf(needle) !== -1) return true;
    if (REGIONS[ds.regionCol[i]].toLowerCase().indexOf(needle) !== -1) return true;
    if (app.dim2[ds.dim2Col[i]].toLowerCase().indexOf(needle) !== -1) return true;
    if (app.statuses[ds.statusCol[i]].toLowerCase().indexOf(needle) !== -1) return true;
    if (app.windows[ds.windowCol[i]].toLowerCase().indexOf(needle) !== -1) return true;
    return false;
  }

  function runCrossFilter() {
    const t0 = performance.now();
    const app = getApp();
    const ds = state.dataset;
    const { regionCol, dim2Col, statusCol, windowCol, amountCol, rowCount } = ds;
    const sR = state.selected.region;
    const sD = state.selected.dim2;
    const sS = state.selected.status;
    const sW = state.selected.window;
    const minA = state.minAmount;
    const maxA = state.maxAmount;
    const needle = state.search.trim().toLowerCase();

    const cntReg = new Uint32Array(REGIONS.length);
    const cntDim2 = new Uint32Array(app.dim2.length);
    const cntStat = new Uint32Array(app.statuses.length);
    const cntWin = new Uint32Array(app.windows.length);

    const matchedIds = new Int32Array(rowCount);
    let mCount = 0;
    let sumAmt = 0;
    let actionCount = 0;

    const mR = new Uint8Array(REGIONS.length);
    const mD = new Uint8Array(app.dim2.length);
    const mS = new Uint8Array(app.statuses.length);
    const mW = new Uint8Array(app.windows.length);
    sR.forEach((v) => { mR[v] = 1; });
    sD.forEach((v) => { mD[v] = 1; });
    sS.forEach((v) => { mS[v] = 1; });
    sW.forEach((v) => { mW[v] = 1; });
    const hasRange = minA !== null || maxA !== null;
    const minVal = minA !== null ? minA : -Infinity;
    const maxVal = maxA !== null ? maxA : Infinity;

    for (let i = 0; i < rowCount; i++) {
      const r = regionCol[i], d = dim2Col[i], s = statusCol[i], w = windowCol[i], a = amountCol[i];
      const okR = mR[r] === 1;
      const okD = mD[d] === 1;
      const okS = mS[s] === 1;
      const okW = mW[w] === 1;
      const okA = !hasRange || (a >= minVal && a <= maxVal);
      const okQ = !needle || rowMatchesSearch(app, ds, i, needle);

      if (okD && okS && okW && okA && okQ) cntReg[r]++;
      if (okR && okS && okW && okA && okQ) cntDim2[d]++;
      if (okR && okD && okW && okA && okQ) cntStat[s]++;
      if (okR && okD && okS && okA && okQ) cntWin[w]++;

      if (okR && okD && okS && okW && okA && okQ) {
        matchedIds[mCount++] = i;
        sumAmt += a;
        if (s === 1 || s === 2) actionCount++;
      }
    }

    const activeWindows =
      (sR.size < REGIONS.length ? 1 : 0) +
      (sD.size < app.dim2.length ? 1 : 0) +
      (sS.size < app.statuses.length ? 1 : 0) +
      (sW.size < app.windows.length ? 1 : 0) +
      (minA !== null || maxA !== null ? 1 : 0) +
      (needle ? 1 : 0);

    state.lastFilterMs = performance.now() - t0;
    state.filtered = {
      matchedIds: matchedIds.subarray(0, mCount),
      mCount,
      sumAmt,
      avgAmt: mCount > 0 ? sumAmt / mCount : 0,
      actionCount,
      cntReg,
      cntDim2,
      cntStat,
      cntWin,
      activeWindows,
    };
    const maxPage = Math.max(1, Math.ceil(mCount / PAGE_SIZE));
    if (state.page > maxPage) state.page = maxPage;
    if (mCount > 0 && state.inspectedRow >= rowCount) state.inspectedRow = matchedIds[0];
  }

  function buildSqlPreview() {
    const app = getApp();
    const clauses = ["tenant_id = $1"];
    const params = ["acme_demo"];
    const addIn = (sel, labels, colName) => {
      if (sel.size < labels.length) {
        const placeholders = [];
        sel.forEach((idx) => {
          params.push(labels[idx]);
          placeholders.push("$" + params.length);
        });
        clauses.push(colName + " IN (" + placeholders.join(", ") + ")");
      }
    };
    addIn(state.selected.region, REGIONS, "region");
    addIn(state.selected.dim2, app.dim2, app.dim2Label.toLowerCase().replace(/[^a-z]+/g, "_"));
    addIn(state.selected.status, app.statuses, "status");
    addIn(state.selected.window, app.windows, "time_window");
    const amtCol = app.metricUnit === "ms" ? "latency_ms" : "amount_cents";
    if (state.minAmount !== null) {
      params.push(app.metricUnit === "ms" ? state.minAmount : Math.round(state.minAmount * 100));
      clauses.push(amtCol + " >= $" + params.length);
    }
    if (state.maxAmount !== null) {
      params.push(app.metricUnit === "ms" ? state.maxAmount : Math.round(state.maxAmount * 100));
      clauses.push(amtCol + " <= $" + params.length);
    }
    if (state.search.trim()) {
      params.push("%" + state.search.trim() + "%");
      clauses.push("search_text ILIKE $" + params.length);
    }
    const orderCol = state.sortKey === "amount" ? amtCol : state.sortKey;
    const lim = state.limitRows || PAGE_SIZE;
    const offset = (state.page - 1) * PAGE_SIZE;
    return {
      sql:
        "SELECT id, region, status, " + amtCol +
        " FROM " + app.table +
        " WHERE " + clauses.join(" AND ") +
        " ORDER BY " + orderCol + " " + state.sortDir.toUpperCase() +
        " LIMIT " + lim + " OFFSET " + offset + ";",
      params,
    };
  }

  function renderNlBar() {
    const app = getApp();
    const nlInput = document.getElementById("nl-input");
    if (nlInput) nlInput.placeholder = "Ask in plain English — e.g. " + app.nlExamples[0];
    const exEl = document.getElementById("nl-examples");
    exEl.innerHTML =
      '<span style="font-size:0.72rem;color:var(--text-dim);font-weight:700;">Try:</span>' +
      app.nlExamples
        .map((ex, i) => '<button type="button" class="nl-ex-chip" data-nl-ex="' + i + '">' + esc(ex) + "</button>")
        .join("");
    exEl.querySelectorAll("[data-nl-ex]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const text = app.nlExamples[Number(btn.getAttribute("data-nl-ex"))];
        document.getElementById("nl-input").value = text;
        applyNaturalQuery(text);
      });
    });
    const badge = document.getElementById("nl-ir-badge");
    if (state.lastNlIr) {
      badge.textContent = "IR parsed in " + state.lastNlMs.toFixed(2) + " ms · " + state.filtered.activeWindows + " active clause(s)";
    } else {
      badge.textContent = "Deterministic parser · 0 LLM calls · < 1 ms";
    }
  }

  function renderFilterBar() {
    const app = getApp();
    const ds = state.dataset;
    const f = state.filtered;
    const chips = [];
    const describeSel = (sel, labels, key, prefix) => {
      if (sel.size < labels.length) {
        const names = Array.from(sel).map((i) => labels[i]).join(", ");
        chips.push({ key, text: prefix + ": " + names });
      }
    };
    describeSel(state.selected.region, REGIONS, "region", "Region");
    describeSel(state.selected.dim2, app.dim2, "dim2", app.dim2Label);
    describeSel(state.selected.status, app.statuses, "status", "Status");
    describeSel(state.selected.window, app.windows, "window", "Window");
    if (state.minAmount !== null || state.maxAmount !== null) {
      chips.push({ key: "range", text: "Range: " + (state.minAmount ?? 0) + "–" + (state.maxAmount ?? "∞") });
    }
    if (state.search.trim()) chips.push({ key: "search", text: "Search: " + state.search.trim() });

    const chipEl = document.getElementById("filter-chips");
    if (chips.length) {
      chipEl.innerHTML =
        chips.map((c) => '<button type="button" class="flt-chip" data-clear="' + esc(c.key) + '">' + esc(c.text) + " ×</button>").join("") +
        '<button type="button" class="btn btn-sm btn-ghost" id="btn-reset-all">Reset all</button>';
      chipEl.querySelectorAll("[data-clear]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const k = btn.getAttribute("data-clear");
          if (k === "search") {
            state.search = "";
            document.getElementById("ledger-search").value = "";
          } else if (k === "range") {
            state.minAmount = null;
            state.maxAmount = null;
          } else {
            const len = k === "region" ? REGIONS.length : k === "dim2" ? app.dim2.length : k === "status" ? app.statuses.length : app.windows.length;
            state.selected[k] = fullSet(len);
          }
          state.page = 1;
          updateAll();
        });
      });
      document.getElementById("btn-reset-all").addEventListener("click", () => {
        resetSelections(app);
        state.sortKey = "id";
        state.sortDir = "asc";
        state.page = 1;
        updateAll();
      });
    } else {
      chipEl.innerHTML = '<span class="flt-empty">Click any legend dot or bar to multi-select / cross-filter (double-click to isolate).</span>';
    }

    document.getElementById("filter-telemetry").innerHTML =
      "Filtered <strong>" + ds.rowCount.toLocaleString("en-US") + "</strong> rows → <strong>" +
      f.mCount.toLocaleString("en-US") + "</strong> matches across <strong>" + f.activeWindows +
      "</strong> window" + (f.activeWindows === 1 ? "" : "s") + " in <strong>" +
      state.lastFilterMs.toFixed(1) + " ms</strong> (init " + ds.initMs.toFixed(1) + " ms)";
  }

  function renderKpis() {
    const app = getApp();
    const ds = state.dataset;
    const f = state.filtered;
    const pct = ds.rowCount > 0 ? ((f.mCount / ds.rowCount) * 100).toFixed(1) : "0.0";
    const totalVal = app.metricUnit === "ms" ? fmtMetric(app, f.avgAmt) : fmtMoney(f.sumAmt);
    const totalLbl = app.metricUnit === "ms" ? "Avg Latency" : "Total " + app.amountLabel.replace(" (USD)", "");
    const secLbl = app.metricUnit === "ms" ? "Total Probes Sum" : "Avg " + app.amountLabel.replace(" (USD)", "");
    const secVal = app.metricUnit === "ms" ? fmtCompact(f.sumAmt) + " ms" : fmtMoney(f.avgAmt);

    document.getElementById("kpi-strip").innerHTML = [
      { l: "Matching Rows", v: f.mCount.toLocaleString("en-US"), s: pct + "% of " + ds.rowCount.toLocaleString("en-US") + " records" },
      { l: totalLbl, v: totalVal, s: state.autoZoomAxes ? "Axes: auto-zoom" : "Axes: locked global" },
      { l: secLbl, v: secVal, s: "Zero-copy Float64Array scan" },
      { l: "Actionable Queue", v: f.actionCount.toLocaleString("en-US"), s: "Role: " + state.role },
    ]
      .map(
        (k) =>
          '<div class="kpi-card"><div class="kpi-lbl">' + esc(k.l) +
          '</div><div class="kpi-val">' + esc(k.v) +
          '</div><div class="kpi-sub">' + esc(k.s) + "</div></div>"
      )
      .join("");
  }

  function renderBarPanel(containerId, legendId, dimKey, labels, counts, baselines) {
    const legEl = document.getElementById(legendId);
    const el = document.getElementById(containerId);
    const sel = state.selected[dimKey];
    const colors = dimColorsArray(labels);

    // Interactive multi-select legend (immutable domain color dot!)
    legEl.innerHTML = labels
      .map((lbl, idx) => {
        const on = sel.has(idx);
        return (
          '<button type="button" class="leg-btn' + (on ? "" : " is-off") + '" data-lk="' + esc(dimKey) +
          '" data-li="' + idx + '" data-color="' + colors[idx] + '" aria-pressed="' + on + '" title="Click to toggle, double-click to isolate">' +
          '<span class="leg-dot" style="background:' + colors[idx] + '"></span>' + esc(lbl) + "</button>"
        );
      })
      .join("");
    legEl.querySelectorAll("[data-lk]").forEach((btn) => {
      const idx = Number(btn.getAttribute("data-li"));
      btn.addEventListener("click", () => toggleMultiSelect(dimKey, idx, labels.length, false));
      btn.addEventListener("dblclick", (ev) => {
        ev.preventDefault();
        toggleMultiSelect(dimKey, idx, labels.length, true);
      });
    });

    // Locked axis scale by default (global baseline max); auto-zoom when toggled ON
    const maxScale = state.autoZoomAxes
      ? Math.max(1, ...Array.from(counts))
      : Math.max(1, ...Array.from(baselines));

    el.innerHTML = labels
      .map((lbl, idx) => {
        const on = sel.has(idx);
        const gPct = (baselines[idx] / maxScale) * 100;
        const fPct = Math.min(100, (counts[idx] / maxScale) * 100);
        return (
          '<button type="button" class="cf-row' + (on ? "" : " is-dimmed") + '" data-fk="' + esc(dimKey) +
          '" data-fi="' + idx + '" data-axis-max="' + maxScale + '" aria-pressed="' + on + '">' +
          '<span class="cf-lbl">' + esc(lbl) + "</span>" +
          '<span class="cf-track">' +
          '<span class="cf-ghost" style="width:' + Math.min(100, gPct).toFixed(1) + '%"></span>' +
          '<span class="cf-fill" style="width:' + fPct.toFixed(1) + '%;background:' + colors[idx] + '"></span>' +
          "</span>" +
          '<span class="cf-val">' + fmtCompact(counts[idx]) + "</span>" +
          "</button>"
        );
      })
      .join("");
    el.querySelectorAll("[data-fk]").forEach((btn) => {
      const idx = Number(btn.getAttribute("data-fi"));
      btn.addEventListener("click", () => toggleMultiSelect(dimKey, idx, labels.length, false));
      btn.addEventListener("dblclick", (ev) => {
        ev.preventDefault();
        toggleMultiSelect(dimKey, idx, labels.length, true);
      });
    });
  }

  function renderCharts() {
    const app = getApp();
    const ds = state.dataset;
    const f = state.filtered;
    document.getElementById("chart-dim2-title").textContent = "By " + app.dim2Label;
    renderBarPanel("chart-region", "leg-region", "region", REGIONS, f.cntReg, ds.baseReg);
    renderBarPanel("chart-dim2", "leg-dim2", "dim2", app.dim2, f.cntDim2, ds.baseDim2);
    renderBarPanel("chart-status", "leg-status", "status", app.statuses, f.cntStat, ds.baseStat);
    renderBarPanel("chart-window", "leg-window", "window", app.windows, f.cntWin, ds.baseWin);
  }

  function renderSqlBar() {
    const q = buildSqlPreview();
    document.getElementById("sql-preview").textContent = q.sql + "  -- params: " + JSON.stringify(q.params);
    document.getElementById("sql-tab-code").textContent = q.sql + "\n-- Bound parameters:\n" + JSON.stringify(q.params, null, 2);
  }

  function syncSortHeaders() {
    document.querySelectorAll("th[data-sort-col]").forEach((th) => {
      const col = th.getAttribute("data-sort-col");
      const arrow = th.querySelector(".sort-arrow");
      if (state.sortKey === col) {
        th.setAttribute("aria-sort", state.sortDir === "asc" ? "ascending" : "descending");
        if (arrow) arrow.textContent = state.sortDir === "asc" ? "▲" : "▼";
      } else {
        th.setAttribute("aria-sort", "none");
        if (arrow) arrow.textContent = "↕";
      }
    });
  }

  function getSortedPageRows() {
    const ds = state.dataset;
    const ids = state.filtered.matchedIds;
    const n = ids.length;
    const dir = state.sortDir === "desc" ? -1 : 1;
    const start = (state.page - 1) * PAGE_SIZE;
    const end = Math.min(n, start + PAGE_SIZE);
    if (state.sortKey === "id") {
      const out = [];
      for (let p = start; p < end; p++) out.push(state.sortDir === "asc" ? ids[p] : ids[n - 1 - p]);
      return out;
    }
    const copy = Int32Array.from(ids);
    const key = state.sortKey;
    copy.sort((a, b) => {
      if (key === "amount") return (ds.amountCol[a] - ds.amountCol[b]) * dir || (a - b);
      if (key === "region") return (ds.regionCol[a] - ds.regionCol[b]) * dir || (a - b);
      if (key === "status") return (ds.statusCol[a] - ds.statusCol[b]) * dir || (a - b);
      if (key === "dim2") return (ds.dim2Col[a] - ds.dim2Col[b]) * dir || (a - b);
      if (key === "window") return (ds.windowCol[a] - ds.windowCol[b]) * dir || (a - b);
      return (a - b) * dir;
    });
    const out = [];
    for (let p = start; p < end; p++) out.push(copy[p]);
    return out;
  }

  function renderLedger() {
    const app = getApp();
    const ds = state.dataset;
    const n = state.filtered.mCount;
    document.getElementById("th-dim2-lbl").textContent = app.dim2Label;
    document.getElementById("th-amount-lbl").textContent = app.amountLabel;
    syncSortHeaders();

    const rows = getSortedPageRows();
    const tbody = document.getElementById("ledger-body");
    if (!rows.length) {
      tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;color:var(--text-dim);padding:20px;">No matching rows for current filters.</td></tr>';
    } else {
      tbody.innerHTML = rows
        .map((i) => {
          const idLabel = app.idPrefix + "-" + (i + 1001);
          const inspCls = i === state.inspectedRow ? "is-inspected" : "";
          const stLbl = app.statuses[ds.statusCol[i]];
          const stCol = colorForDomain(stLbl, ds.statusCol[i]);
          return (
            '<tr class="' + inspCls + '" data-rid="' + i + '">' +
            '<td data-label="ID"><code>' + esc(idLabel) + "</code></td>" +
            '<td data-label="Region">' + esc(REGIONS[ds.regionCol[i]]) + "</td>" +
            '<td data-label="' + esc(app.dim2Label) + '">' + esc(app.dim2[ds.dim2Col[i]]) + "</td>" +
            '<td data-label="Window">' + esc(app.windows[ds.windowCol[i]]) + "</td>" +
            '<td data-label="Status"><span class="pill" style="color:' + stCol + ";border-color:" + stCol + ";background:" + stCol + '20">' + esc(stLbl) + "</span></td>" +
            '<td data-label="' + esc(app.amountLabel) + '" class="num">' + esc(fmtMetric(app, ds.amountCol[i])) + "</td>" +
            "</tr>"
          );
        })
        .join("");
      tbody.querySelectorAll("[data-rid]").forEach((tr) => {
        tr.addEventListener("click", () => {
          state.inspectedRow = Number(tr.getAttribute("data-rid"));
          state.inspectorMsg = "";
          renderLedger();
          renderInspector();
        });
      });
    }

    const startLbl = n === 0 ? 0 : (state.page - 1) * PAGE_SIZE + 1;
    const endLbl = Math.min(n, state.page * PAGE_SIZE);
    document.getElementById("pager-info").textContent =
      "Showing " + startLbl.toLocaleString("en-US") + "–" + endLbl.toLocaleString("en-US") +
      " of " + n.toLocaleString("en-US") + " matching rows";
    document.getElementById("pg-prev").disabled = state.page <= 1;
    document.getElementById("pg-next").disabled = endLbl >= n;
  }

  function renderInspector() {
    const app = getApp();
    const ds = state.dataset;
    const el = document.getElementById("row-inspector");
    const i = state.inspectedRow;
    if (i == null || i < 0 || i >= ds.rowCount) {
      el.innerHTML = '<div class="insp-title">Select a row</div><p class="insp-msg">Click any ledger row to inspect details and run live state transitions.</p>';
      return;
    }
    const idLabel = app.idPrefix + "-" + (i + 1001);
    const curStatus = app.statuses[ds.statusCol[i]];
    const stCol = colorForDomain(curStatus, ds.statusCol[i]);
    const roleAllowed = app.actionRoles.indexOf(state.role) !== -1;
    const statusAllowed = app.actionFrom.indexOf(curStatus) !== -1;
    const canAct = roleAllowed && statusAllowed;
    const hint = !roleAllowed
      ? "Blocked by RBAC: requires " + app.actionRoles.join("/") + " role (current: " + state.role + ")."
      : !statusAllowed
        ? "Action unavailable from status '" + curStatus + "'."
        : "Executes live update & recomputes KPIs, charts, and audit log.";

    el.innerHTML =
      '<div class="insp-title">' + esc(app.name) + " Record</div>" +
      '<div class="insp-id">' + esc(idLabel) + " · tenant=acme_demo</div>" +
      '<div class="insp-kv">' +
      '<span class="insp-k">Region</span><span class="insp-v">' + esc(REGIONS[ds.regionCol[i]]) + "</span>" +
      '<span class="insp-k">' + esc(app.dim2Label) + '</span><span class="insp-v">' + esc(app.dim2[ds.dim2Col[i]]) + "</span>" +
      '<span class="insp-k">Window</span><span class="insp-v">' + esc(app.windows[ds.windowCol[i]]) + "</span>" +
      '<span class="insp-k">Status</span><span class="insp-v"><span class="pill" style="color:' + stCol + ";border-color:" + stCol + ";background:" + stCol + '20">' + esc(curStatus) + "</span></span>" +
      '<span class="insp-k">' + esc(app.amountLabel) + '</span><span class="insp-v">' + esc(fmtMetric(app, ds.amountCol[i])) + "</span>" +
      '<span class="insp-k">Aux Metric</span><span class="insp-v">' + esc(ds.auxCol[i]) + "</span>" +
      "</div>" +
      '<div class="insp-actions">' +
      '<button type="button" class="btn btn-accent" id="btn-state-act"' + (canAct ? "" : " disabled") + ">" + esc(app.actionLabel) + "</button>" +
      '<div class="insp-msg">' + esc(state.inspectorMsg || hint) + "</div>" +
      "</div>";

    const actBtn = document.getElementById("btn-state-act");
    if (actBtn) {
      actBtn.addEventListener("click", () => {
        if (!roleAllowed) {
          state.inspectorMsg = "403 RBAC_DENIED";
          renderInspector();
          return;
        }
        const prev = app.statuses[ds.statusCol[i]];
        const nxtIdx = app.actionToStatus;
        const nxt = app.statuses[nxtIdx];
        ds.baseStat[ds.statusCol[i]]--;
        ds.statusCol[i] = nxtIdx;
        ds.baseStat[nxtIdx]++;
        state.audit.unshift({
          ts: new Date().toISOString().slice(11, 19) + "Z",
          role: state.role,
          action: app.actionLabel.toUpperCase().replace(/\s+/g, "_"),
          target: idLabel,
          detail: prev + " → " + nxt + " (" + fmtMetric(app, ds.amountCol[i]) + ")",
        });
        state.inspectorMsg = "Updated " + idLabel + ": " + prev + " → " + nxt + ".";
        updateAll();
      });
    }
  }

  function renderWorkflowsAndSchema() {
    const app = getApp();
    document.getElementById("wf-steps").innerHTML = app.workflow
      .map((st, idx) => '<span class="pill pill-app">' + esc((idx + 1) + ". " + st) + "</span>")
      .join(" ");
    document.getElementById("audit-list").innerHTML = state.audit
      .slice(0, 12)
      .map(
        (a) =>
          '<div class="aud-item"><div><strong>' + esc(a.action) + "</strong> · " + esc(a.target) +
          '</div><div class="aud-meta">' + esc(a.ts) + " · " + esc(a.role) + " · " + esc(a.detail) + "</div></div>"
      )
      .join("");
    document.getElementById("schema-grid").innerHTML = app.schema
      .map(
        (sc) =>
          '<div class="schema-card"><h3>' + esc(sc.tbl) + "</h3><ul>" +
          sc.cols.map((c) => "<li>" + esc(c) + "</li>").join("") +
          "</ul></div>"
      )
      .join("");
    document.getElementById("guarantees-list").innerHTML = app.guarantees
      .map((g) => '<div class="guar-item"><span class="pill pill-ok">OK</span><span>' + esc(g) + "</span></div>")
      .join("");
  }

  function exportFilteredCsv() {
    const app = getApp();
    const ds = state.dataset;
    const ids = state.filtered.matchedIds;
    const limit = Math.min(ids.length, CSV_MAX_ROWS);
    const lines = [["id", "region", app.dim2Label, "window", "status", app.amountLabel].map(csvSafe).join(",")];
    for (let k = 0; k < limit; k++) {
      const i = ids[k];
      lines.push(
        [
          app.idPrefix + "-" + (i + 1001),
          REGIONS[ds.regionCol[i]],
          app.dim2[ds.dim2Col[i]],
          app.windows[ds.windowCol[i]],
          app.statuses[ds.statusCol[i]],
          ds.amountCol[i].toFixed(2),
        ]
          .map(csvSafe)
          .join(",")
      );
    }
    const blob = new Blob([lines.join("\r\n") + "\r\n"], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = app.id + "-filtered.csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function updateAccent() {
    const app = getApp();
    document.documentElement.style.setProperty("--app-accent", app.accent);
    document.documentElement.style.setProperty("--app-accent-soft", app.accent + "26");
  }

  function updateAll() {
    updateAccent();
    runCrossFilter();
    renderNlBar();
    renderFilterBar();
    renderKpis();
    renderCharts();
    renderSqlBar();
    renderLedger();
    renderInspector();
    renderWorkflowsAndSchema();
  }

  function switchApp(appId) {
    if (!APPS[appId]) return;
    state.appId = appId;
    resetSelections(APPS[appId]);
    state.sortKey = "id";
    state.sortDir = "asc";
    state.page = 1;
    state.inspectorMsg = "";
    ensureDataset();
    state.inspectedRow = 0;
    document.querySelectorAll(".v-tab").forEach((b) => {
      const active = b.getAttribute("data-app") === appId;
      b.classList.toggle("is-active", active);
      b.setAttribute("aria-selected", String(active));
    });
    updateAll();
  }

  function switchView(view) {
    state.view = view;
    document.querySelectorAll(".ws-tab").forEach((b) => {
      const active = b.getAttribute("data-view") === view;
      b.classList.toggle("is-active", active);
      b.setAttribute("aria-selected", String(active));
    });
    document.querySelectorAll(".view-pane").forEach((p) => {
      p.classList.toggle("is-active", p.id === "pane-" + view);
    });
  }

  function initTheme() {
    const btn = document.getElementById("theme-toggle");
    function sync() {
      btn.textContent = document.documentElement.dataset.theme === "light" ? "Dark mode" : "Light mode";
    }
    btn.addEventListener("click", () => {
      const next = document.documentElement.dataset.theme === "light" ? "dark" : "light";
      document.documentElement.dataset.theme = next;
      try { localStorage.setItem("acto-theme", next); } catch (_) {}
      sync();
    });
    sync();
  }

  function wireControls() {
    document.querySelectorAll(".v-tab").forEach((btn) => {
      btn.addEventListener("click", () => switchApp(btn.getAttribute("data-app")));
    });
    document.querySelectorAll(".ws-tab").forEach((btn) => {
      btn.addEventListener("click", () => switchView(btn.getAttribute("data-view")));
    });
    document.getElementById("nl-form").addEventListener("submit", (ev) => {
      ev.preventDefault();
      applyNaturalQuery(document.getElementById("nl-input").value);
    });
    document.getElementById("auto-zoom-axes").addEventListener("change", (ev) => {
      state.autoZoomAxes = Boolean(ev.target.checked);
      renderKpis();
      renderCharts();
    });
    document.getElementById("role-select").addEventListener("change", (ev) => {
      state.role = ev.target.value;
      state.inspectorMsg = "";
      renderKpis();
      renderInspector();
    });
    document.getElementById("btn-stress-100k").addEventListener("click", (ev) => {
      state.stress100k = !state.stress100k;
      ev.currentTarget.classList.toggle("is-on", state.stress100k);
      ev.currentTarget.setAttribute("aria-pressed", String(state.stress100k));
      ev.currentTarget.textContent = state.stress100k ? "100K stress: ON" : "100K stress";
      ensureDataset();
      state.page = 1;
      updateAll();
    });
    document.getElementById("ledger-search").addEventListener("input", (ev) => {
      state.search = ev.target.value;
      state.page = 1;
      updateAll();
    });
    document.querySelectorAll("[data-sort]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const k = btn.getAttribute("data-sort");
        if (state.sortKey === k) {
          if (state.sortDir === "asc") state.sortDir = "desc";
          else { state.sortKey = "id"; state.sortDir = "asc"; }
        } else {
          state.sortKey = k;
          state.sortDir = k === "amount" ? "desc" : "asc";
        }
        state.page = 1;
        renderSqlBar();
        renderLedger();
      });
    });
    document.getElementById("pg-prev").addEventListener("click", () => {
      if (state.page > 1) { state.page--; renderSqlBar(); renderLedger(); }
    });
    document.getElementById("pg-next").addEventListener("click", () => {
      const maxP = Math.max(1, Math.ceil(state.filtered.mCount / PAGE_SIZE));
      if (state.page < maxP) { state.page++; renderSqlBar(); renderLedger(); }
    });
    document.getElementById("btn-export-csv").addEventListener("click", exportFilteredCsv);
    document.getElementById("btn-inspect-top").addEventListener("click", () => {
      if (state.filtered.mCount > 0) state.inspectedRow = state.filtered.matchedIds[0];
      switchView("ledger");
      renderLedger();
      renderInspector();
    });
    document.getElementById("btn-copy-sql").addEventListener("click", () => {
      const txt = buildSqlPreview().sql;
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).catch(() => {});
    });
  }

  window.__showcaseDiag = () => ({
    appId: state.appId,
    rowCount: state.dataset ? state.dataset.rowCount : 0,
    matched: state.filtered ? state.filtered.mCount : 0,
    filterMs: Number(state.lastFilterMs.toFixed(3)),
    initMs: state.dataset ? Number(state.dataset.initMs.toFixed(3)) : 0,
    activeWindows: state.filtered ? state.filtered.activeWindows : 0,
    autoZoomAxes: state.autoZoomAxes,
    sortKey: state.sortKey,
    sortDir: state.sortDir,
    nlMs: Number(state.lastNlMs.toFixed(3)),
    auditCount: state.audit.length,
    selectedCounts: {
      region: state.selected.region.size,
      dim2: state.selected.dim2.size,
      status: state.selected.status.size,
      window: state.selected.window.size,
    },
    view: state.view,
    role: state.role,
  });

  initTheme();
  ensureDataset();
  wireControls();
  updateAll();
})();
