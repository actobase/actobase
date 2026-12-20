/* Actobase Instant Browser Workspace (/start/) — Safe DOM Only, Zero Keys in URLs */
(function () {
  "use strict";

  const API_BASE = "https://api.actobase.com";
  const STORAGE_KEY = "acto_start_workspace_v1";
  const THEME_KEY = "acto-theme";
  const SVG_NS = "http://www.w3.org/2000/svg";

  const STARTERS = {
    ecommerce: {
      defaultName: "quickstart-shop",
      loadSampleOnLaunch: true,
      queries: [
        { label: "Top regions", sql: "SELECT region, COUNT(*) AS orders, SUM(amount_cents) AS revenue_cents FROM orders GROUP BY region ORDER BY revenue_cents DESC;" },
        { label: "Recent orders", sql: "SELECT id, customer, region, status, amount_cents FROM orders ORDER BY id DESC LIMIT 20;" },
        { label: "Quick ping", sql: "SELECT 42 AS answer, 'actobase' AS engine;" },
      ],
      demoTables: [
        {
          name: "orders",
          columns: [
            { name: "id", type: "BIGINT" },
            { name: "customer", type: "TEXT" },
            { name: "region", type: "TEXT" },
            { name: "status", type: "TEXT" },
            { name: "amount_cents", type: "BIGINT" },
          ],
          rows: [
            [101, "Northwind Co", "US-East", "paid", 124500],
            [102, "Fjord Labs", "EU-Central", "paid", 89200],
            [103, "Solstice AI", "US-West", "paid", 215000],
            [104, "Kestrel Retail", "EU-West", "pending", 64800],
            [105, "Harbor Logistics", "AP-East", "paid", 156000],
            [106, "Pinecone Media", "US-East", "paid", 98400],
            [107, "Atelier Nord", "EU-Central", "refunded", 31200],
            [108, "Redwood Freight", "US-West", "paid", 174900],
          ],
        },
        {
          name: "products",
          columns: [
            { name: "sku", type: "TEXT" },
            { name: "title", type: "TEXT" },
            { name: "price_cents", type: "BIGINT" },
            { name: "stock", type: "INT" },
          ],
          rows: [
            ["PRO-100", "Edge Node Pack", 9900, 420],
            ["PRO-200", "Analytics Seatless", 34900, 185],
            ["STD-010", "Starter Bundle", 1900, 990],
          ],
        },
      ],
    },
    "team-todo": {
      defaultName: "team-tasks",
      loadSampleOnLaunch: false,
      queries: [
        { label: "Open tasks", sql: "SELECT id, title, owner, priority, done FROM tasks ORDER BY id ASC;" },
        { label: "By priority", sql: "SELECT priority, COUNT(*) AS tasks FROM tasks GROUP BY priority ORDER BY tasks DESC;" },
        { label: "Create task", sql: "INSERT INTO tasks (title, owner, priority, done) VALUES ('Ship instant start workspace', 'platform', 'high', 0);" },
      ],
      demoTables: [
        {
          name: "tasks",
          columns: [
            { name: "id", type: "BIGINT" },
            { name: "title", type: "TEXT" },
            { name: "owner", type: "TEXT" },
            { name: "priority", type: "TEXT" },
            { name: "done", type: "INT" },
          ],
          rows: [
            [1, "Provision Free Sandbox project", "platform", "high", 1],
            [2, "Verify /schema introspection", "backend", "medium", 1],
            [3, "Connect CLI or AI agent", "dx", "high", 0],
            [4, "Export CSV snapshot", "analytics", "low", 0],
          ],
        },
      ],
    },
    "invoice-tracker": {
      defaultName: "invoice-ledger",
      loadSampleOnLaunch: false,
      queries: [
        { label: "All invoices", sql: "SELECT id, customer, status, amount_cents FROM invoices ORDER BY amount_cents DESC;" },
        { label: "Balance by status", sql: "SELECT status, SUM(amount_cents) AS total_cents FROM invoices GROUP BY status ORDER BY total_cents DESC;" },
        { label: "Quick check", sql: "SELECT 42 AS answer, 'integer_cents' AS precision;" },
      ],
      demoTables: [
        {
          name: "invoices",
          columns: [
            { name: "id", type: "BIGINT" },
            { name: "customer", type: "TEXT" },
            { name: "status", type: "TEXT" },
            { name: "amount_cents", type: "BIGINT" },
          ],
          rows: [
            [501, "Meridian Freight", "paid", 420000],
            [502, "Beacon Health", "overdue", 185000],
            [503, "Alder Studio", "sent", 94000],
            [504, "Cobalt Systems", "paid", 312000],
            [505, "Lumen Retail", "overdue", 142500],
          ],
        },
      ],
    },
    "blank-sql": {
      defaultName: "blank-sandbox",
      loadSampleOnLaunch: false,
      queries: [
        { label: "Ping", sql: "SELECT 42 AS answer, 'actobase' AS engine;" },
        { label: "Create table", sql: "CREATE TABLE events (id BIGINT, kind TEXT, value BIGINT);" },
        { label: "Insert row", sql: "INSERT INTO events (id, kind, value) VALUES (1, 'signup', 100);" },
      ],
      demoTables: [],
    },
  };

  const state = {
    starter: "ecommerce",
    activeTab: "cli",
    revealKey: false,
    workspace: null, // { project_id, tenant_id, api_key, key_prefix, endpoint, console_url, mode: "live"|"demo", tables: [] }
    lastResult: { columns: [], rows: [] },
    sortCol: -1,
    sortAsc: true,
    busy: false,
  };

  function el(tag, attrs, text) {
    const node = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v === null || v === undefined || v === false) continue;
        node.setAttribute(k, v === true ? "" : String(v));
      }
    }
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function svgEl(tag, attrs, text) {
    const node = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
    }
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function $(id) { return document.getElementById(id); }

  function sanitizeProjectName(raw) {
    const cleaned = String(raw || "").trim().toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "");
    return cleaned.slice(0, 48) || "quickstart-db";
  }

  function maskKey(k, prefix) {
    if (!k) return "Not provisioned yet";
    if (state.revealKey) return k;
    const p = prefix || k.slice(0, 10);
    return p + "••••••••••••" + k.slice(-4);
  }

  function setBanner(msg, kind) {
    const b = $("st-status-banner");
    if (!b) return;
    b.className = "st-banner" + (kind ? " is-" + kind : "");
    b.textContent = msg;
  }

  function setModeBadge(label, kind) {
    const badge = $("st-mode-badge");
    if (!badge) return;
    badge.className = "st-mode-badge" + (kind ? " is-" + kind : "");
    badge.textContent = label;
  }

  function saveWorkspace() {
    if (!state.workspace) return;
    const remember = Boolean($("st-remember") && $("st-remember").checked);
    const json = JSON.stringify(state.workspace);
    try {
      sessionStorage.removeItem(STORAGE_KEY);
      localStorage.removeItem(STORAGE_KEY);
      (remember ? localStorage : sessionStorage).setItem(STORAGE_KEY, json);
    } catch (_) {}
  }

  function loadWorkspace() {
    try {
      const fromLocal = localStorage.getItem(STORAGE_KEY);
      if (fromLocal) {
        const parsed = JSON.parse(fromLocal);
        if (parsed && parsed.project_id) {
          if ($("st-remember")) $("st-remember").checked = true;
          return parsed;
        }
      }
      const fromSess = sessionStorage.getItem(STORAGE_KEY);
      if (fromSess) {
        const parsed = JSON.parse(fromSess);
        if (parsed && parsed.project_id) return parsed;
      }
    } catch (_) {}
    return null;
  }

  function clearStoredWorkspace() {
    try {
      sessionStorage.removeItem(STORAGE_KEY);
      localStorage.removeItem(STORAGE_KEY);
    } catch (_) {}
  }

  async function apiFetch(path, method, body, bearerKey, timeoutMs) {
    const ctrl = typeof AbortController === "function" ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => { try { ctrl.abort(); } catch (_) {} }, timeoutMs || 8000) : null;
    const headers = { "Content-Type": "application/json" };
    if (bearerKey) headers["Authorization"] = "Bearer " + bearerKey;
    try {
      const resp = await fetch(API_BASE + path, {
        method: method || "GET",
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: ctrl ? ctrl.signal : undefined,
      });
      let data = null;
      try { data = await resp.json(); } catch (_) {}
      return { ok: resp.ok, status: resp.status, data };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  function normalizeTables(rawSchema) {
    const list = (rawSchema && Array.isArray(rawSchema.tables)) ? rawSchema.tables : [];
    return list.map((t) => {
      if (typeof t === "string") return { name: t, columns: [], row_count: null };
      const cols = Array.isArray(t.columns)
        ? t.columns.map((c) => (typeof c === "string" ? { name: c, type: "" } : { name: c.name || "col", type: c.type || c.dtype || "" }))
        : [];
      return { name: t.name || t.table_name || "table", columns: cols, row_count: typeof t.row_count === "number" ? t.row_count : null };
    });
  }

  function renderSchema() {
    const box = $("st-schema-list");
    const badge = $("st-proj-badge");
    if (!box) return;
    box.replaceChildren();
    if (!state.workspace) {
      if (badge) badge.textContent = "No project";
      box.appendChild(el("p", { class: "st-empty" }, "Launch a workspace or load the sample dataset to inspect tables and columns."));
      return;
    }
    if (badge) badge.textContent = state.workspace.project_id;
    const tables = state.workspace.tables || [];
    if (!tables.length) {
      box.appendChild(el("p", { class: "st-empty" }, "Empty schema — run CREATE TABLE or click Load Sample E-Commerce Dataset."));
      return;
    }
    for (const t of tables) {
      const card = el("div", { class: "st-tbl-item" });
      const btn = el("button", { class: "st-tbl-btn", type: "button", title: "Preview table " + t.name });
      btn.appendChild(el("span", null, t.name));
      if (typeof t.row_count === "number") btn.appendChild(el("span", { class: "st-mono-meta" }, t.row_count + " rows"));
      btn.addEventListener("click", () => {
        const sql = "SELECT * FROM " + t.name + " LIMIT 25;";
        $("st-sql-input").value = sql;
        runSql();
      });
      card.appendChild(btn);
      if (t.columns && t.columns.length) {
        const colText = t.columns.map((c) => (c.type ? c.name + ":" + c.type : c.name)).join(", ");
        card.appendChild(el("div", { class: "st-tbl-cols" }, colText));
      }
      box.appendChild(card);
    }
  }

  function renderQueryChips() {
    const box = $("st-query-chips");
    if (!box) return;
    box.replaceChildren();
    const st = STARTERS[state.starter] || STARTERS.ecommerce;
    for (const q of st.queries) {
      const btn = el("button", { class: "st-qchip", type: "button" }, q.label);
      btn.addEventListener("click", () => {
        $("st-sql-input").value = q.sql;
        runSql();
      });
      box.appendChild(btn);
    }
  }

  function renderChart(columns, rows) {
    const wrap = $("st-chart-wrap");
    if (!wrap) return;
    wrap.replaceChildren();
    if (!columns.length || !rows.length) {
      wrap.appendChild(el("p", { class: "st-empty" }, "Run a query returning numeric values to render a live SVG preview."));
      return;
    }
    let numIdx = -1;
    let lblIdx = -1;
    for (let i = 0; i < columns.length; i++) {
      const sample = rows.find((r) => r[i] !== null && r[i] !== undefined);
      if (sample === undefined) continue;
      if (numIdx === -1 && typeof sample[i] === "number" && Number.isFinite(sample[i])) numIdx = i;
      else if (lblIdx === -1 && typeof sample[i] === "string") lblIdx = i;
    }
    if (numIdx === -1) {
      wrap.appendChild(el("p", { class: "st-empty" }, "Query returned text rows — include a numeric column for an SVG bar chart."));
      return;
    }
    if (lblIdx === -1) lblIdx = 0 === numIdx && columns.length > 1 ? 1 : 0;

    const sliced = rows.slice(0, 8);
    const maxVal = Math.max(1, ...sliced.map((r) => Math.max(0, Number(r[numIdx]) || 0)));
    const barH = 18;
    const gap = 8;
    const labelW = 148;
    const valW = 86;
    const chartW = 360;
    const totalW = labelW + chartW + valW + 16;
    const totalH = 26 + sliced.length * (barH + gap);

    const svg = svgEl("svg", { viewBox: "0 0 " + totalW + " " + totalH, role: "img", "aria-label": "Bar chart for " + columns[numIdx] });
    svg.appendChild(svgEl("text", { x: 4, y: 14, fill: "var(--text-muted)", "font-size": 10, "font-family": "var(--font-mono)" }, columns[numIdx] + " by " + columns[lblIdx]));

    sliced.forEach((r, idx) => {
      const y = 24 + idx * (barH + gap);
      const rawV = Number(r[numIdx]) || 0;
      const w = Math.max(2, (Math.max(0, rawV) / maxVal) * chartW);
      const lbl = String(r[lblIdx] ?? "row-" + idx).slice(0, 20);
      svg.appendChild(svgEl("text", { x: labelW - 8, y: y + 13, fill: "var(--text)", "font-size": 10.5, "text-anchor": "end", "font-family": "var(--font-mono)" }, lbl));
      svg.appendChild(svgEl("rect", { x: labelW, y: y, width: chartW, height: barH, rx: 3, fill: "var(--surface-2)" }));
      svg.appendChild(svgEl("rect", { x: labelW, y: y, width: w.toFixed(1), height: barH, rx: 3, fill: "var(--accent)" }));
      svg.appendChild(svgEl("text", { x: labelW + chartW + 8, y: y + 13, fill: "var(--text-muted)", "font-size": 10.5, "font-family": "var(--font-mono)" }, rawV.toLocaleString("en-US")));
    });
    wrap.appendChild(svg);
  }

  function renderTable() {
    const table = $("st-result-table");
    if (!table) return;
    const thead = table.querySelector("thead");
    const tbody = table.querySelector("tbody");
    thead.replaceChildren();
    tbody.replaceChildren();

    const cols = state.lastResult.columns || [];
    const rows = (state.lastResult.rows || []).slice();
    $("st-row-count").textContent = rows.length + " row" + (rows.length === 1 ? "" : "s");
    $("st-export-csv").disabled = !rows.length;
    $("st-export-json").disabled = !rows.length;

    if (!cols.length) {
      renderChart([], []);
      return;
    }

    if (state.sortCol >= 0 && state.sortCol < cols.length) {
      const c = state.sortCol;
      const dir = state.sortAsc ? 1 : -1;
      rows.sort((a, b) => {
        const av = a[c];
        const bv = b[c];
        if (typeof av === "number" && typeof bv === "number") return (av - bv) * dir;
        return String(av ?? "").localeCompare(String(bv ?? "")) * dir;
      });
    }

    const trHead = el("tr");
    cols.forEach((col, i) => {
      const arrow = state.sortCol === i ? (state.sortAsc ? " ▲" : " ▼") : "";
      const th = el("th", { scope: "col" }, col + arrow);
      th.addEventListener("click", () => {
        if (state.sortCol === i) state.sortAsc = !state.sortAsc;
        else { state.sortCol = i; state.sortAsc = true; }
        renderTable();
      });
      trHead.appendChild(th);
    });
    thead.appendChild(trHead);

    for (const r of rows.slice(0, 100)) {
      const tr = el("tr");
      cols.forEach((_, i) => {
        const v = r[i];
        tr.appendChild(el("td", null, v === null || v === undefined ? "NULL" : String(v)));
      });
      tbody.appendChild(tr);
    }
    renderChart(cols, rows);
  }

  function renderHandoff() {
    const ws = state.workspace;
    const keyCode = $("st-key-display");
    const hasKey = Boolean(ws && ws.api_key);
    if (keyCode) keyCode.textContent = hasKey ? maskKey(ws.api_key, ws.key_prefix) : "Not provisioned yet";
    $("st-key-reveal").disabled = !hasKey;
    $("st-key-reveal").textContent = state.revealKey ? "Hide" : "Reveal";
    $("st-key-copy").disabled = !hasKey;
    $("st-key-rotate").disabled = !hasKey;

    const pid = ws ? ws.project_id : "<project_id>";
    const ep = ws ? ws.endpoint : "https://api.actobase.com";
    const keyTok = hasKey && state.revealKey ? ws.api_key : (ws ? ws.key_prefix + "..." : "<ACTOBASE_API_KEY>");
    const tblNames = ws && ws.tables && ws.tables.length ? ws.tables.map((t) => t.name).join(", ") : "(run CREATE TABLE or load sample dataset)";
    const consoleUrl = ws && ws.console_url ? ws.console_url : API_BASE + "/console/" + pid;
    const openLink = $("st-open-console");
    if (openLink) openLink.setAttribute("href", consoleUrl);

    const lbl = $("st-snippet-label");
    const pre = $("st-snippet-code");
    const cLinks = $("st-console-links");
    if (cLinks) cLinks.hidden = state.activeTab !== "console";

    let text = "";
    if (state.activeTab === "cli") {
      lbl.textContent = "CLI — install once and attach to the exact same project";
      text = [
        "# 1. Install the standalone CLI",
        "curl -fsSL https://actobase.com/install.sh | sh",
        "",
        "# 2. Export your project credentials (never put keys in URLs)",
        'export ACTOBASE_API_URL="' + ep + '"',
        'export ACTOBASE_PROJECT_ID="' + pid + '"',
        'export ACTOBASE_API_KEY="' + keyTok + '"',
        "",
        "# 3. Run SQL or scaffold an app with the same database",
        'actobase sql "SELECT 42 AS answer"',
        "actobase new my-app --template invoice-api",
      ].join("\n");
    } else if (state.activeTab === "api") {
      lbl.textContent = "API / SDK — curl, TypeScript/Bun/Node, and Python";
      text = [
        "# curl (Bearer auth)",
        "curl -sS -X POST " + API_BASE + "/console/api/" + pid + "/sql \\",
        '  -H "Authorization: Bearer ' + keyTok + '" \\',
        '  -H "Content-Type: application/json" \\',
        '  -d \'{"sql":"SELECT 42 AS answer"}\'',
        "",
        "// JavaScript / TypeScript / Bun / Node",
        'const res = await fetch("' + API_BASE + "/console/api/" + pid + '/sql", {',
        '  method: "POST",',
        '  headers: { Authorization: "Bearer " + process.env.ACTOBASE_API_KEY, "Content-Type": "application/json" },',
        '  body: JSON.stringify({ sql: "SELECT 42 AS answer" }),',
        "});",
        "const { columns, rows } = await res.json();",
        "",
        "# Python (zero external dependencies)",
        "import json, os, urllib.request",
        "req = urllib.request.Request(",
        '    "' + API_BASE + "/console/api/" + pid + '/sql",',
        '    data=json.dumps({"sql": "SELECT 42 AS answer"}).encode(),',
        '    headers={"Authorization": f"Bearer {os.environ[\'ACTOBASE_API_KEY\']}", "Content-Type": "application/json"},',
        ")",
        "print(json.loads(urllib.request.urlopen(req).read()))",
      ].join("\n");
    } else if (state.activeTab === "agents") {
      lbl.textContent = "AI Agents — Claude Code / Cursor / Codex / AGENTS.md config";
      text = [
        "## Actobase Workspace (AGENTS.md)",
        "- Project ID: " + pid,
        "- Endpoint: " + ep,
        "- Tables: " + tblNames,
        "- SQL API: POST " + API_BASE + "/console/api/" + pid + "/sql (Authorization: Bearer $ACTOBASE_API_KEY)",
        "- Schema API: GET " + API_BASE + "/console/api/" + pid + "/schema",
        "- Never hardcode or place ACTOBASE_API_KEY in URLs or git commits.",
        "",
        "# JSON Tool / MCP-style env config",
        JSON.stringify({
          actobase: {
            project_id: pid,
            api_base: API_BASE,
            endpoint: ep,
            sql_url: API_BASE + "/console/api/" + pid + "/sql",
            schema_url: API_BASE + "/console/api/" + pid + "/schema",
            auth_env: "ACTOBASE_API_KEY",
            tables: ws && ws.tables ? ws.tables.map((t) => t.name) : [],
          },
        }, null, 2),
      ].join("\n");
    } else {
      lbl.textContent = "Full Console & Model D Scaling — clean URL (no API key in query string)";
      text = [
        "Console URL : " + consoleUrl,
        "Project ID  : " + pid,
        "Data Node   : " + ep,
        "Active Plan : Free Sandbox ($0/mo hard cap — zero surprise bills)",
        "Tables      : " + tblNames,
        "",
        "Ready for production?",
        "- Starter $19/mo  : 15M queries · 150 GB scan · $0/viewer BI",
        "- Growth $99/mo   : 100M queries · 1 TB scan · 10% off overage",
        "- Scale $349/mo   : 400M queries · 4 TB scan · white-label BI",
        "- Dedicated $899+ : Isolated capacity · custom SLA · optional GPU",
      ].join("\n");
    }
    if (pre) pre.textContent = text;
  }

  function runDemoSql(sql) {
    const t0 = performance.now();
    const s = String(sql || "").trim();
    const low = s.toLowerCase();
    const tables = (state.workspace && state.workspace.tables) || [];

    if (low.startsWith("select 42")) {
      const mEng = s.match(/'([^']+)'/);
      return {
        columns: ["answer", low.includes("precision") ? "precision" : "engine"],
        rows: [[42, mEng ? mEng[1] : "actobase"]],
        ms: performance.now() - t0,
      };
    }

    if (low.startsWith("create table")) {
      const m = s.match(/create\s+table\s+(?:if\s+not\s+exists\s+)?([a-zA-Z_][a-zA-Z0-9_]*)\s*\(([^)]+)\)/i);
      if (m) {
        const name = m[1];
        const cols = m[2].split(",").map((p) => {
          const toks = p.trim().split(/\s+/);
          return { name: toks[0], type: toks[1] || "TEXT" };
        });
        if (!tables.some((t) => t.name === name)) {
          tables.push({ name, columns: cols, rows: [], row_count: 0 });
        }
        saveWorkspace();
        renderSchema();
        return { columns: ["status", "table"], rows: [["created", name]], ms: performance.now() - t0 };
      }
    }

    if (low.startsWith("insert into")) {
      const m = s.match(/insert\s+into\s+([a-zA-Z_][a-zA-Z0-9_]*)\s*\(([^)]+)\)\s*values\s*\(([^)]+)\)/i);
      if (m) {
        const t = tables.find((x) => x.name.toLowerCase() === m[1].toLowerCase());
        if (t) {
          const vals = m[3].split(",").map((v) => {
            const tv = v.trim();
            if ((tv.startsWith("'") && tv.endsWith("'")) || (tv.startsWith('"') && tv.endsWith('"'))) return tv.slice(1, -1);
            const n = Number(tv);
            return Number.isFinite(n) ? n : tv;
          });
          if (!Array.isArray(t.rows)) t.rows = [];
          t.rows.push(vals);
          t.row_count = t.rows.length;
          saveWorkspace();
          renderSchema();
          return { columns: ["inserted", "table", "row_count"], rows: [[1, t.name, t.row_count]], ms: performance.now() - t0 };
        }
      }
    }

    const mFrom = s.match(/from\s+([a-zA-Z_][a-zA-Z0-9_]*)/i);
    if (mFrom) {
      const t = tables.find((x) => x.name.toLowerCase() === mFrom[1].toLowerCase());
      if (t) {
        const cols = t.columns.map((c) => c.name);
        const rows = Array.isArray(t.rows) ? t.rows : [];
        if (low.includes("group by")) {
          const mG = s.match(/group\s+by\s+([a-zA-Z_][a-zA-Z0-9_]*)/i);
          const gCol = mG ? mG[1] : cols[0];
          const gIdx = cols.findIndex((c) => c.toLowerCase() === gCol.toLowerCase());
          if (gIdx >= 0) {
            const mSum = s.match(/sum\s*\(\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\)/i);
            const sIdx = mSum ? cols.findIndex((c) => c.toLowerCase() === mSum[1].toLowerCase()) : -1;
            const buckets = new Map();
            for (const r of rows) {
              const k = String(r[gIdx]);
              const prev = buckets.get(k) || { count: 0, sum: 0 };
              prev.count += 1;
              if (sIdx >= 0) prev.sum += Number(r[sIdx]) || 0;
              buckets.set(k, prev);
            }
            if (sIdx >= 0 && low.includes("count(")) {
              return { columns: [gCol, "orders", mSum[1] + "_sum"], rows: Array.from(buckets.entries()).map(([k, v]) => [k, v.count, v.sum]), ms: performance.now() - t0 };
            }
            if (sIdx >= 0) {
              return { columns: [gCol, "total_" + mSum[1]], rows: Array.from(buckets.entries()).map(([k, v]) => [k, v.sum]), ms: performance.now() - t0 };
            }
            return { columns: [gCol, "count"], rows: Array.from(buckets.entries()).map(([k, v]) => [k, v.count]), ms: performance.now() - t0 };
          }
        }
        return { columns: cols, rows: rows.slice(0, 50), ms: performance.now() - t0 };
      }
    }

    return { columns: ["message"], rows: [["Demo mode supports SELECT / CREATE TABLE / INSERT / simple GROUP BY over starter tables."]], ms: performance.now() - t0 };
  }

  async function refreshSchema() {
    if (!state.workspace || state.workspace.mode !== "live") {
      renderSchema();
      renderHandoff();
      return;
    }
    try {
      const r = await apiFetch("/console/api/" + encodeURIComponent(state.workspace.project_id) + "/schema", "GET", undefined, state.workspace.api_key, 6000);
      if (r.ok && r.data) {
        state.workspace.tables = normalizeTables(r.data);
        saveWorkspace();
        renderSchema();
        renderHandoff();
      }
    } catch (_) {}
  }

  async function launchWorkspace() {
    if (state.busy) return;
    state.busy = true;
    const launchBtn = $("st-launch-btn");
    launchBtn.disabled = true;
    launchBtn.textContent = "Provisioning...";
    const projectName = sanitizeProjectName($("st-project-name").value);
    $("st-project-name").value = projectName;
    const starter = STARTERS[state.starter] || STARTERS.ecommerce;
    state.revealKey = false;

    try {
      const r = await apiFetch("/v1/signup", "POST", { instant: true, project_name: projectName }, null, 7000);
      if (!r.ok || !r.data || !r.data.project_id || !r.data.api_key) {
        throw new Error("signup_http_" + r.status);
      }
      state.workspace = {
        project_id: r.data.project_id,
        tenant_id: r.data.tenant_id,
        api_key: r.data.api_key,
        key_prefix: r.data.key_prefix || r.data.api_key.slice(0, 10),
        endpoint: r.data.endpoint || API_BASE,
        console_url: r.data.console_url || (API_BASE + "/console/" + r.data.project_id),
        mode: "live",
        tables: [],
      };
      setModeBadge("Live Cloud Sandbox", "is-live");
      setBanner("Live workspace provisioned: " + state.workspace.project_id + " (Free Sandbox, $0/mo hard cap).", "is-live");
      if (starter.loadSampleOnLaunch) {
        await loadSampleDataset(true);
      } else {
        await refreshSchema();
      }
      saveWorkspace();
      renderSchema();
      renderHandoff();
      $("st-sql-input").value = starter.queries[0].sql;
      await runSql();
    } catch (_) {
      const demoId = "demo-" + projectName.slice(0, 20);
      const demoKey = "acto_demo_" + Math.random().toString(36).slice(2, 14);
      state.workspace = {
        project_id: demoId,
        tenant_id: "demo-tenant",
        api_key: demoKey,
        key_prefix: demoKey.slice(0, 12),
        endpoint: API_BASE,
        console_url: API_BASE + "/console/" + demoId,
        mode: "demo",
        tables: JSON.parse(JSON.stringify(starter.demoTables)),
      };
      saveWorkspace();
      setModeBadge("Offline Demo Mode", "is-demo");
      setBanner("Offline Demo Mode — api.actobase.com is unreachable from this origin. Running starter queries locally in memory.", "is-demo");
      renderSchema();
      renderHandoff();
      $("st-sql-input").value = starter.queries[0].sql;
      await runSql();
    } finally {
      state.busy = false;
      launchBtn.disabled = false;
      launchBtn.textContent = "Launch Live Workspace";
    }
  }

  async function loadSampleDataset(quiet) {
    if (!state.workspace) {
      await launchWorkspace();
      return;
    }
    if (state.workspace.mode === "demo") {
      state.workspace.tables = JSON.parse(JSON.stringify(STARTERS.ecommerce.demoTables));
      saveWorkspace();
      renderSchema();
      renderHandoff();
      if (!quiet) setBanner("Loaded sample e-commerce dataset in Offline Demo Mode.", "is-demo");
      return;
    }
    try {
      const r = await apiFetch("/console/api/" + encodeURIComponent(state.workspace.project_id) + "/sample-dataset", "POST", {}, state.workspace.api_key, 10000);
      if (!r.ok) {
        if (!quiet) setBanner("Sample load returned HTTP " + r.status + ".", "is-err");
        return;
      }
      await refreshSchema();
      if (!quiet) setBanner("Loaded live e-commerce sample dataset into " + state.workspace.project_id + ".", "is-live");
    } catch (_) {
      if (!quiet) setBanner("Could not reach api.actobase.com to load sample dataset.", "is-err");
    }
  }

  async function runSql() {
    const sql = ($("st-sql-input").value || "").trim();
    if (!sql) return;
    if (!state.workspace) {
      setBanner("Launch a workspace first (or click Run after provisioning).", "is-demo");
      return;
    }
    $("st-sql-time").textContent = "Running...";
    if (state.workspace.mode === "demo") {
      const res = runDemoSql(sql);
      state.lastResult = { columns: res.columns, rows: res.rows };
      state.sortCol = -1;
      $("st-sql-time").textContent = "Demo: " + res.ms.toFixed(2) + " ms";
      renderTable();
      return;
    }
    try {
      const r = await apiFetch("/console/api/" + encodeURIComponent(state.workspace.project_id) + "/sql", "POST", { sql }, state.workspace.api_key, 10000);
      if (!r.ok || !r.data) {
        const msg = (r.data && (r.data.detail || r.data.error)) || ("HTTP " + r.status);
        $("st-sql-time").textContent = "Error";
        setBanner("SQL error: " + msg, "is-err");
        return;
      }
      const cols = Array.isArray(r.data.columns) ? r.data.columns : [];
      const rows = Array.isArray(r.data.rows) ? r.data.rows : [];
      const ms = Number(r.data.exec_ms || r.data.roundtrip_ms || 0);
      state.lastResult = { columns: cols, rows };
      state.sortCol = -1;
      $("st-sql-time").textContent = "Live: " + ms.toFixed(2) + " ms";
      renderTable();
      if (/create\s+table|drop\s+table|alter\s+table/i.test(sql)) {
        await refreshSchema();
      }
    } catch (_) {
      $("st-sql-time").textContent = "Offline";
      setBanner("Could not reach api.actobase.com — check network or reset to Offline Demo Mode.", "is-err");
    }
  }

  async function rotateKey() {
    if (!state.workspace || !state.workspace.api_key) return;
    if (state.workspace.mode === "demo") {
      const next = "acto_demo_" + Math.random().toString(36).slice(2, 14);
      state.workspace.api_key = next;
      state.workspace.key_prefix = next.slice(0, 12);
      saveWorkspace();
      renderHandoff();
      setBanner("Rotated Offline Demo key.", "is-demo");
      return;
    }
    try {
      const rotatePath = state.workspace.tenant_id && state.workspace.tenant_id !== "demo-tenant"
        ? "/v1/tenants/" + encodeURIComponent(state.workspace.tenant_id) + "/keys/rotate"
        : "/v1/keys/rotate";
      const r = await apiFetch(rotatePath, "POST", {}, state.workspace.api_key, 8000);
      if (!r.ok || !r.data || !r.data.api_key) {
        setBanner("Key rotation failed (HTTP " + r.status + ").", "is-err");
        return;
      }
      state.workspace.api_key = r.data.api_key;
      state.workspace.key_prefix = r.data.key_prefix || r.data.api_key.slice(0, 10);
      saveWorkspace();
      renderHandoff();
      setBanner("API key rotated cleanly. Previous key revoked.", "is-live");
    } catch (_) {
      setBanner("Could not reach api.actobase.com to rotate key.", "is-err");
    }
  }

  function downloadFile(name, mime, content) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function csvCell(v) {
    let s = v === null || v === undefined ? "" : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    if (/[",\n\r]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  function initTheme() {
    const btn = $("st-theme-toggle");
    let saved = null;
    try { saved = localStorage.getItem(THEME_KEY); } catch (_) {}
    if (saved === "light" || saved === "dark") document.documentElement.dataset.theme = saved;
    const sync = () => {
      if (btn) btn.textContent = document.documentElement.dataset.theme === "light" ? "Dark" : "Light";
    };
    sync();
    if (btn) {
      btn.addEventListener("click", () => {
        const next = document.documentElement.dataset.theme === "light" ? "dark" : "light";
        document.documentElement.dataset.theme = next;
        try { localStorage.setItem(THEME_KEY, next); } catch (_) {}
        sync();
      });
    }
  }

  async function copyText(text, btn, okLabel) {
    try {
      await navigator.clipboard.writeText(text);
      const prev = btn.textContent;
      btn.textContent = okLabel || "Copied";
      setTimeout(() => { btn.textContent = prev; }, 1200);
    } catch (_) {
      setBanner("Copy failed — select and copy manually.", "is-err");
    }
  }

  function init() {
    initTheme();

    document.querySelectorAll(".st-starter").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll(".st-starter").forEach((b) => {
          b.classList.remove("is-active");
          b.setAttribute("aria-checked", "false");
        });
        btn.classList.add("is-active");
        btn.setAttribute("aria-checked", "true");
        state.starter = btn.dataset.starter || "ecommerce";
        const spec = STARTERS[state.starter] || STARTERS.ecommerce;
        $("st-project-name").value = spec.defaultName;
        $("st-sql-input").value = spec.queries[0].sql;
        renderQueryChips();
      });
    });

    document.querySelectorAll(".st-tab").forEach((tab) => {
      tab.addEventListener("click", () => {
        document.querySelectorAll(".st-tab").forEach((t) => {
          t.classList.remove("is-active");
          t.setAttribute("aria-selected", "false");
        });
        tab.classList.add("is-active");
        tab.setAttribute("aria-selected", "true");
        state.activeTab = tab.dataset.tab || "cli";
        renderHandoff();
      });
    });

    $("st-launch-btn").addEventListener("click", () => launchWorkspace());
    $("st-reset-btn").addEventListener("click", () => {
      clearStoredWorkspace();
      state.workspace = null;
      state.revealKey = false;
      state.lastResult = { columns: [], rows: [] };
      setModeBadge("Ready to launch", "");
      setBanner("Workspace cleared from browser storage. Pick a starter to launch a new one.", "");
      renderSchema();
      renderTable();
      renderHandoff();
    });
    $("st-remember").addEventListener("change", () => saveWorkspace());
    $("st-load-sample-btn").addEventListener("click", () => loadSampleDataset(false));
    $("st-run-btn").addEventListener("click", () => runSql());
    $("st-sql-input").addEventListener("keydown", (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
        e.preventDefault();
        runSql();
      }
    });
    $("st-key-reveal").addEventListener("click", () => {
      state.revealKey = !state.revealKey;
      renderHandoff();
    });
    $("st-key-copy").addEventListener("click", () => {
      if (state.workspace && state.workspace.api_key) copyText(state.workspace.api_key, $("st-key-copy"), "Copied");
    });
    $("st-key-rotate").addEventListener("click", () => rotateKey());
    $("st-snippet-copy").addEventListener("click", () => {
      copyText($("st-snippet-code").textContent || "", $("st-snippet-copy"), "Copied");
    });
    $("st-export-csv").addEventListener("click", () => {
      const cols = state.lastResult.columns || [];
      const rows = state.lastResult.rows || [];
      const lines = [cols.map(csvCell).join(",")];
      for (const r of rows) lines.push(r.map(csvCell).join(","));
      downloadFile("actobase-results.csv", "text/csv;charset=utf-8", lines.join("\n"));
    });
    $("st-export-json").addEventListener("click", () => {
      const cols = state.lastResult.columns || [];
      const objs = (state.lastResult.rows || []).map((r) => {
        const o = {};
        cols.forEach((c, i) => { o[c] = r[i]; });
        return o;
      });
      downloadFile("actobase-results.json", "application/json;charset=utf-8", JSON.stringify(objs, null, 2));
    });

    renderQueryChips();
    const restored = loadWorkspace();
    if (restored) {
      state.workspace = restored;
      setModeBadge(restored.mode === "live" ? "Live Cloud Sandbox" : "Offline Demo Mode", restored.mode === "live" ? "is-live" : "is-demo");
      setBanner("Restored workspace " + restored.project_id + " from browser storage.", restored.mode === "live" ? "is-live" : "is-demo");
      renderSchema();
      renderHandoff();
      if (restored.mode === "live") refreshSchema();
    } else {
      renderSchema();
      renderHandoff();
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
