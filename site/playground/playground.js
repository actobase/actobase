/* Actobase Interactive Playground (/playground/) — 100% Client-Side, Zero-CDN, XSS-Safe */
(() => {
  "use strict";

  const SVG_NS = "http://www.w3.org/2000/svg";

  function el(tag, attrs, text) {
    const n = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v !== undefined && v !== null) n.setAttribute(k, String(v));
      }
    }
    if (text !== undefined && text !== null) n.textContent = String(text);
    return n;
  }

  function svgEl(tag, attrs, text) {
    const n = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v !== undefined && v !== null) n.setAttribute(k, String(v));
      }
    }
    if (text !== undefined && text !== null) n.textContent = String(text);
    return n;
  }

  function clear(node) {
    while (node && node.firstChild) node.removeChild(node.firstChild);
  }

  /* ---------- THEME ---------- */
  const themeBtn = document.getElementById("theme-toggle");
  function applyTheme(t) {
    const next = t === "light" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    if (themeBtn) themeBtn.textContent = next === "dark" ? "Light" : "Dark";
  }
  let savedTheme = null;
  try { savedTheme = localStorage.getItem("acto-theme"); } catch (_) {}
  applyTheme(savedTheme === "light" ? "light" : "dark");
  if (themeBtn) {
    themeBtn.addEventListener("click", () => {
      const cur = document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark";
      const next = cur === "dark" ? "light" : "dark";
      applyTheme(next);
      try { localStorage.setItem("acto-theme", next); } catch (_) {}
    });
  }

  /* ---------- COPY HELPER ---------- */
  function attachCopy(btnId, getText) {
    const btn = document.getElementById(btnId);
    if (!btn) return;
    btn.addEventListener("click", () => {
      const txt = getText();
      if (navigator && navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(txt).then(() => {
          btn.textContent = "Copied";
          setTimeout(() => { btn.textContent = "Copy"; }, 1400);
        }).catch(() => {});
      }
    });
  }

  /* ---------- SYNTHETIC SQL PRESETS ---------- */
  const SQL_PRESETS = {
    mrr: {
      label: "SaaS MRR",
      table: "mrr_ledger",
      sql: "SELECT region, SUM(mrr_usd) AS mrr_usd, COUNT(*) AS accounts\nFROM mrr_ledger\nGROUP BY region\nORDER BY mrr_usd DESC;",
      note: "Grouped revenue rollup across synthetic subscription ledger rows. Edit WHERE, GROUP BY, or LIMIT to explore.",
      cliHint: 'actobase sql "SELECT region, SUM(mrr_usd) AS mrr_usd FROM mrr_ledger GROUP BY region ORDER BY mrr_usd DESC"',
      chartLabel: "region",
      chartVal: "mrr_usd",
      chartUnit: "$",
      rows: [
        { region: "North America", plan_tier: "Growth", mrr_usd: 4950, seats: 120 },
        { region: "North America", plan_tier: "Scale", mrr_usd: 10470, seats: 480 },
        { region: "North America", plan_tier: "Starter", mrr_usd: 950, seats: 45 },
        { region: "Europe", plan_tier: "Growth", mrr_usd: 3960, seats: 95 },
        { region: "Europe", plan_tier: "Scale", mrr_usd: 6980, seats: 310 },
        { region: "Europe", plan_tier: "Starter", mrr_usd: 570, seats: 28 },
        { region: "APAC", plan_tier: "Growth", mrr_usd: 1980, seats: 55 },
        { region: "APAC", plan_tier: "Scale", mrr_usd: 3490, seats: 160 },
        { region: "LATAM", plan_tier: "Starter", mrr_usd: 380, seats: 19 },
        { region: "LATAM", plan_tier: "Growth", mrr_usd: 990, seats: 24 },
      ],
    },
    ecommerce: {
      label: "E-Commerce",
      table: "orders",
      sql: "SELECT category, COUNT(*) AS orders, SUM(revenue_usd) AS revenue_usd\nFROM orders\nGROUP BY category\nORDER BY revenue_usd DESC;",
      note: "Synthetic retail orders dataset showing instant category aggregations without a separate ETL warehouse.",
      cliHint: 'actobase sql "SELECT category, SUM(revenue_usd) AS revenue_usd FROM orders GROUP BY category ORDER BY revenue_usd DESC"',
      chartLabel: "category",
      chartVal: "revenue_usd",
      chartUnit: "$",
      rows: [
        { category: "Hardware", channel: "Web", revenue_usd: 8420, units: 18 },
        { category: "Hardware", channel: "B2B", revenue_usd: 12600, units: 26 },
        { category: "Software", channel: "Web", revenue_usd: 6900, units: 46 },
        { category: "Software", channel: "Mobile", revenue_usd: 4120, units: 31 },
        { category: "Accessories", channel: "Web", revenue_usd: 2340, units: 78 },
        { category: "Accessories", channel: "Mobile", revenue_usd: 1890, units: 63 },
        { category: "Services", channel: "B2B", revenue_usd: 9500, units: 12 },
      ],
    },
    logs: {
      label: "Cloud Logs",
      table: "api_logs",
      sql: "SELECT service, AVG(p95_ms) AS p95_ms, SUM(requests) AS requests\nFROM api_logs\nGROUP BY service\nORDER BY p95_ms ASC;",
      note: "Synthetic API telemetry dataset. Lower p95 latency indicates faster same-node responses.",
      cliHint: 'actobase sql "SELECT service, AVG(p95_ms) AS p95_ms FROM api_logs GROUP BY service ORDER BY p95_ms ASC"',
      chartLabel: "service",
      chartVal: "p95_ms",
      chartUnit: "ms",
      rows: [
        { service: "query-engine", region: "eu-central", p95_ms: 3.4, requests: 420000 },
        { service: "query-engine", region: "us-east", p95_ms: 3.8, requests: 380000 },
        { service: "auth-gateway", region: "eu-central", p95_ms: 5.1, requests: 210000 },
        { service: "auth-gateway", region: "us-east", p95_ms: 5.6, requests: 195000 },
        { service: "bi-cache", region: "eu-central", p95_ms: 2.2, requests: 310000 },
        { service: "export-worker", region: "eu-central", p95_ms: 18.4, requests: 14000 },
        { service: "vector-index", region: "us-east", p95_ms: 6.3, requests: 98000 },
      ],
    },
    vector: {
      label: "Vector Hybrid",
      table: "docs_embeddings",
      sql: "SELECT doc_id, title, category, cosine_score\nFROM docs_embeddings\nORDER BY cosine_score DESC\nLIMIT 6;",
      note: "Simulated hybrid SQL + semantic vector ranking for query vector [0.92, 0.31, 0.14, 0.08] ('fast analytics'). Exact cosine computed in-browser.",
      cliHint: 'actobase sql "SELECT doc_id, title, cosine_distance(emb, $1) AS dist FROM docs_embeddings ORDER BY dist LIMIT 6"',
      chartLabel: "doc_id",
      chartVal: "cosine_score",
      chartUnit: "",
      queryVec: [0.92, 0.31, 0.14, 0.08],
      rows: [
        { doc_id: "DOC-101", title: "Self-Tuning Columnar OLAP", category: "Analytics", emb: [0.95, 0.28, 0.12, 0.05] },
        { doc_id: "DOC-102", title: "Zero-Copy Live BI Dashboards", category: "BI", emb: [0.84, 0.45, 0.21, 0.09] },
        { doc_id: "DOC-103", title: "Same-Node App & DB Latency", category: "Cloud", emb: [0.76, 0.52, 0.24, 0.15] },
        { doc_id: "DOC-104", title: "Multi-Tenant Row-Level Security", category: "Security", emb: [0.22, 0.31, 0.89, 0.26] },
        { doc_id: "DOC-105", title: "Post-Quantum TLS 1.3 Setup", category: "Security", emb: [0.18, 0.24, 0.91, 0.29] },
        { doc_id: "DOC-106", title: "ClickBench 43-Query Tuning", category: "Analytics", emb: [0.91, 0.33, 0.15, 0.04] },
        { doc_id: "DOC-107", title: "Edge Wasm Offline OPFS Sync", category: "Edge", emb: [0.58, 0.62, 0.35, 0.40] },
      ],
    },
    ddl: {
      label: "Zero-DDL Column Add",
      table: "customers_v2",
      sql: "ALTER TABLE customers ADD COLUMN loyalty_tier TEXT DEFAULT 'standard';\nSELECT id, company, plan_tier, loyalty_tier, monthly_usd\nFROM customers_v2\nORDER BY monthly_usd DESC;",
      note: "Online additive column evolution preview: existing rows read default values immediately with zero table locks and 2 µs metadata cutover.",
      cliHint: 'actobase sql "ALTER TABLE customers ADD COLUMN loyalty_tier TEXT DEFAULT \'standard\'"',
      chartLabel: "company",
      chartVal: "monthly_usd",
      chartUnit: "$",
      rows: [
        { id: 101, company: "Kestrel Labs", plan_tier: "Scale", loyalty_tier: "platinum", monthly_usd: 349 },
        { id: 102, company: "Harbor Health", plan_tier: "Growth", loyalty_tier: "gold", monthly_usd: 99 },
        { id: 103, company: "MintLedger", plan_tier: "Growth", loyalty_tier: "standard", monthly_usd: 99 },
        { id: 104, company: "Northbeam Retail", plan_tier: "Dedicated", loyalty_tier: "platinum", monthly_usd: 899 },
        { id: 105, company: "ParcelGrid", plan_tier: "Starter", loyalty_tier: "standard", monthly_usd: 19 },
      ],
    },
    rls: {
      label: "Multi-Tenant RLS",
      table: "invoices",
      sql: "SELECT invoice_id, tenant_id, customer, amount_usd, status\nFROM invoices\nORDER BY amount_usd DESC;",
      note: "Fail-closed multi-tenant row-level security demo. Switch the active session tenant above—cross-tenant rows are never returned.",
      cliHint: 'actobase sql "SET app.tenant_id = \'acme_corp\'; SELECT * FROM invoices;"',
      chartLabel: "customer",
      chartVal: "amount_usd",
      chartUnit: "$",
      isRls: true,
      rows: [
        { invoice_id: "INV-201", tenant_id: "acme_corp", customer: "Acme Web", amount_usd: 1240, status: "paid" },
        { invoice_id: "INV-202", tenant_id: "acme_corp", customer: "Acme BI", amount_usd: 860, status: "paid" },
        { invoice_id: "INV-203", tenant_id: "acme_corp", customer: "Acme Mobile", amount_usd: 420, status: "open" },
        { invoice_id: "INV-301", tenant_id: "northwind_io", customer: "Northwind EU", amount_usd: 1980, status: "paid" },
        { invoice_id: "INV-302", tenant_id: "northwind_io", customer: "Northwind US", amount_usd: 1150, status: "open" },
        { invoice_id: "INV-303", tenant_id: "northwind_io", customer: "Northwind API", amount_usd: 640, status: "paid" },
      ],
    },
  };

  function cosine(a, b) {
    let dot = 0, na = 0, nb = 0;
    for (let i = 0; i < a.length; i++) {
      dot += a[i] * b[i];
      na += a[i] * a[i];
      nb += b[i] * b[i];
    }
    return Math.round((dot / (Math.sqrt(na) * Math.sqrt(nb) || 1)) * 1000) / 1000;
  }

  function getBaseRows(preset, tenant) {
    let rows = preset.rows.map((r) => ({ ...r }));
    if (preset.queryVec) {
      rows = rows.map((r) => {
        const copy = { ...r, cosine_score: cosine(r.emb, preset.queryVec) };
        delete copy.emb;
        return copy;
      });
    }
    if (preset.isRls) {
      if (tenant === "all_tenants_denied") {
        return { rows: [], denied: true };
      }
      rows = rows.filter((r) => r.tenant_id === tenant);
    }
    return { rows, denied: false };
  }

  /* Lightweight safe client-side SQL evaluator for single-table SELECT */
  function runSimpleSql(rawSql, preset, tenant) {
    const { rows: source, denied } = getBaseRows(preset, tenant);
    if (denied) {
      return {
        columns: ["status", "message"],
        rows: [{ status: "DENIED (403 RLS)", message: "Cross-tenant scan blocked — missing or mismatched tenant scope." }],
        denied: true,
      };
    }

    const statements = rawSql.split(";").map((s) => s.trim()).filter(Boolean);
    const sql = statements.find((s) => /^SELECT\b/i.test(s)) || statements[0] || "";
    const m = sql.match(/^SELECT\s+([\s\S]+?)\s+FROM\s+\w+(?:\s+WHERE\s+([\s\S]+?))?(?:\s+GROUP\s+BY\s+([\s\S]+?))?(?:\s+ORDER\s+BY\s+([\s\S]+?))?(?:\s+LIMIT\s+(\d+))?$/i);
    if (!m) {
      throw new Error("Sandbox supports single-table SELECT ... FROM ... [WHERE ...] [GROUP BY ...] [ORDER BY ...] [LIMIT n].");
    }

    let [, selectClause, whereClause, groupClause, orderClause, limitStr] = m;
    let data = source.slice();

    if (whereClause) {
      const conds = whereClause.split(/\s+AND\s+/i);
      data = data.filter((row) =>
        conds.every((cond) => {
          const cm = cond.trim().match(/^(\w+)\s*(=|!=|>|<|>=|<=)\s*('([^']*)'|"([^"]*)"|(-?\d+(?:\.\d+)?))$/);
          if (!cm) return true;
          const [, col, op, , sq, dq, num] = cm;
          if (!(col in row)) return false;
          const rv = row[col];
          const tv = num !== undefined ? Number(num) : (sq !== undefined ? sq : dq);
          if (op === "=") return String(rv).toLowerCase() === String(tv).toLowerCase();
          if (op === "!=") return String(rv).toLowerCase() !== String(tv).toLowerCase();
          if (op === ">") return Number(rv) > Number(tv);
          if (op === "<") return Number(rv) < Number(tv);
          if (op === ">=") return Number(rv) >= Number(tv);
          if (op === "<=") return Number(rv) <= Number(tv);
          return true;
        })
      );
    }

    const exprs = selectClause.trim() === "*"
      ? (data[0] ? Object.keys(data[0]) : [])
      : selectClause.split(",").map((s) => s.trim()).filter(Boolean);

    let outRows = [];
    let outCols = [];

    const hasAgg = exprs.some((e) => /^(COUNT|SUM|AVG|MIN|MAX)\s*\(/i.test(e));
    if (groupClause || hasAgg) {
      const gCols = groupClause ? groupClause.split(",").map((s) => s.trim()).filter(Boolean) : [];
      const groups = new Map();
      for (const r of data) {
        const key = gCols.map((c) => String(r[c] ?? "")).join("||");
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(r);
      }
      if (groups.size === 0 && !groupClause) groups.set("__all", []);

      for (const bucket of groups.values()) {
        const rec = {};
        for (const expr of exprs) {
          const am = expr.match(/^(COUNT|SUM|AVG|MIN|MAX)\s*\(\s*(\*|\w+)\s*\)(?:\s+AS\s+(\w+))?$/i);
          if (am) {
            const fn = am[1].toUpperCase();
            const col = am[2];
            const alias = am[3] || `${fn.toLowerCase()}_${col === "*" ? "all" : col}`;
            if (fn === "COUNT") rec[alias] = bucket.length;
            else {
              const vals = bucket.map((x) => Number(x[col])).filter((v) => Number.isFinite(v));
              if (!vals.length) rec[alias] = 0;
              else if (fn === "SUM") rec[alias] = Math.round(vals.reduce((a, b) => a + b, 0) * 100) / 100;
              else if (fn === "AVG") rec[alias] = Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 100) / 100;
              else if (fn === "MIN") rec[alias] = Math.min(...vals);
              else if (fn === "MAX") rec[alias] = Math.max(...vals);
            }
          } else {
            const cm = expr.match(/^(\w+)(?:\s+AS\s+(\w+))?$/i);
            const col = cm ? cm[1] : expr;
            const alias = (cm && cm[2]) ? cm[2] : col;
            rec[alias] = bucket[0] ? bucket[0][col] : null;
          }
        }
        outRows.push(rec);
      }
      outCols = outRows[0] ? Object.keys(outRows[0]) : exprs;
    } else {
      outCols = exprs.map((expr) => {
        const cm = expr.match(/^(\w+)(?:\s+AS\s+(\w+))?$/i);
        return cm && cm[2] ? cm[2] : (cm ? cm[1] : expr);
      });
      outRows = data.map((r) => {
        const rec = {};
        exprs.forEach((expr, idx) => {
          const cm = expr.match(/^(\w+)(?:\s+AS\s+(\w+))?$/i);
          const col = cm ? cm[1] : expr;
          rec[outCols[idx]] = r[col] !== undefined ? r[col] : "";
        });
        return rec;
      });
    }

    if (orderClause) {
      const om = orderClause.trim().split(",")[0].trim().match(/^(\w+)(?:\s+(ASC|DESC))?$/i);
      if (om) {
        const col = om[1];
        const dir = (om[2] || "ASC").toUpperCase() === "DESC" ? -1 : 1;
        outRows.sort((a, b) => {
          const av = a[col], bv = b[col];
          if (typeof av === "number" && typeof bv === "number") return (av - bv) * dir;
          return String(av ?? "").localeCompare(String(bv ?? "")) * dir;
        });
      }
    }

    if (limitStr) {
      outRows = outRows.slice(0, Math.max(0, Number(limitStr)));
    }

    return { columns: outCols, rows: outRows, denied: false };
  }

  /* ---------- SVG BAR CHART ---------- */
  function renderChart(svgNode, res, preset) {
    clear(svgNode);
    if (!res.rows.length || res.denied) {
      svgNode.appendChild(svgEl("text", { x: 240, y: 120, "text-anchor": "middle", fill: "var(--text-dim)", "font-size": 13, "font-family": "var(--font-mono)" }, res.denied ? "RLS Blocked: 0 rows returned" : "No matching rows"));
      return;
    }
    const labelKey = res.columns.includes(preset.chartLabel) ? preset.chartLabel : res.columns[0];
    const numKey = res.columns.includes(preset.chartVal)
      ? preset.chartVal
      : res.columns.find((c) => typeof res.rows[0][c] === "number");
    if (!numKey) {
      svgNode.appendChild(svgEl("text", { x: 240, y: 120, "text-anchor": "middle", fill: "var(--text-dim)", "font-size": 13 }, "Select a numeric column to chart"));
      return;
    }

    const items = res.rows.slice(0, 7).map((r) => ({ label: String(r[labelKey] ?? ""), val: Number(r[numKey]) || 0 }));
    const maxV = Math.max(...items.map((x) => x.val), 1e-6);
    const W = 480, H = 240, pL = 132, pR = 68, pT = 20, pB = 18;
    const rowH = (H - pT - pB) / items.length;
    const bh = Math.min(24, Math.max(10, rowH * 0.58));
    const pw = W - pL - pR;

    items.forEach((it, idx) => {
      const y = pT + idx * rowH + (rowH - bh) / 2;
      const bw = Math.max(3, (Math.max(0, it.val) / maxV) * pw);
      const shortLbl = it.label.length > 16 ? it.label.slice(0, 15) + "…" : it.label;
      const fmtVal = preset.chartUnit === "$"
        ? "$" + it.val.toLocaleString("en-US", { maximumFractionDigits: 0 })
        : preset.chartUnit === "ms"
        ? it.val.toFixed(1) + " ms"
        : it.val.toLocaleString("en-US", { maximumFractionDigits: 3 });

      const g = svgEl("g");
      g.appendChild(svgEl("title", null, `${it.label}: ${fmtVal}`));
      g.appendChild(svgEl("text", { x: pL - 10, y: y + bh / 2 + 4, "text-anchor": "end", fill: "var(--text-muted)", "font-size": 11, "font-family": "var(--font-mono)" }, shortLbl));
      g.appendChild(svgEl("rect", { x: pL, y, width: pw, height: bh, rx: 4, fill: "var(--border)" }));
      g.appendChild(svgEl("rect", { x: pL, y, width: bw.toFixed(1), height: bh, rx: 4, fill: idx === 0 ? "var(--accent)" : "var(--gold)" }));
      g.appendChild(svgEl("text", { x: pL + pw + 8, y: y + bh / 2 + 4, "text-anchor": "start", fill: "var(--text)", "font-size": 11, "font-weight": 700, "font-family": "var(--font-mono)" }, fmtVal));
      svgNode.appendChild(g);
    });
  }

  /* ---------- SQL PLAYGROUND STATE ---------- */
  let activeSqlKey = "mrr";
  let activeTenant = "acme_corp";

  const sqlPresetBar = document.getElementById("sql-preset-bar");
  const sqlEditor = document.getElementById("sql-editor");
  const sqlNote = document.getElementById("sql-note");
  const sqlRlsBar = document.getElementById("sql-rls-bar");
  const sqlTable = document.getElementById("sql-result-table");
  const sqlChart = document.getElementById("sql-result-chart");
  const sqlCli = document.getElementById("sql-cli-cmd");
  const sqlRowCount = document.getElementById("sql-row-count");

  function executeSqlUi() {
    const preset = SQL_PRESETS[activeSqlKey] || SQL_PRESETS.mrr;
    sqlCli.textContent = `actobase init && ${preset.cliHint}`;
    try {
      const res = runSimpleSql(sqlEditor.value, preset, activeTenant);
      sqlNote.className = res.denied ? "pg-note is-err" : "pg-note";
      sqlNote.textContent = res.denied ? "RLS Policy Enforced: cross-tenant scan rejected with 0 leaked rows." : preset.note;
      clear(sqlTable);
      const thead = el("thead");
      const htr = el("tr");
      res.columns.forEach((c) => htr.appendChild(el("th", null, c)));
      thead.appendChild(htr);
      sqlTable.appendChild(thead);
      const tbody = el("tbody");
      res.rows.forEach((r) => {
        const tr = el("tr");
        res.columns.forEach((c) => {
          const v = r[c];
          const isNum = typeof v === "number";
          tr.appendChild(el("td", isNum ? { class: "num" } : null, isNum ? v.toLocaleString("en-US", { maximumFractionDigits: 3 }) : String(v ?? "")));
        });
        tbody.appendChild(tr);
      });
      sqlTable.appendChild(tbody);
      sqlRowCount.textContent = `${res.rows.length} row${res.rows.length === 1 ? "" : "s"}`;
      renderChart(sqlChart, res, preset);
    } catch (err) {
      sqlNote.className = "pg-note is-warn";
      sqlNote.textContent = String(err.message || err);
    }
  }

  function loadSqlPreset(key) {
    activeSqlKey = SQL_PRESETS[key] ? key : "mrr";
    const preset = SQL_PRESETS[activeSqlKey];
    sqlEditor.value = preset.sql;
    if (sqlRlsBar) sqlRlsBar.hidden = !preset.isRls;
    sqlPresetBar.querySelectorAll("[data-sql-preset]").forEach((b) => {
      b.classList.toggle("is-active", b.getAttribute("data-sql-preset") === activeSqlKey);
    });
    executeSqlUi();
  }

  if (sqlPresetBar) {
    sqlPresetBar.addEventListener("click", (ev) => {
      const b = ev.target.closest("[data-sql-preset]");
      if (b) loadSqlPreset(b.getAttribute("data-sql-preset"));
    });
  }
  const runSqlBtn = document.getElementById("sql-run-btn");
  if (runSqlBtn) runSqlBtn.addEventListener("click", executeSqlUi);
  document.querySelectorAll("[data-tenant]").forEach((btn) => {
    btn.addEventListener("click", () => {
      activeTenant = btn.getAttribute("data-tenant");
      document.querySelectorAll("[data-tenant]").forEach((b) => {
        b.classList.toggle("is-active", b.getAttribute("data-tenant") === activeTenant);
      });
      executeSqlUi();
    });
  });
  attachCopy("sql-cli-copy", () => sqlCli.textContent || "");

  /* ---------- ZERO-DDL SCHEMA INFERENCE ---------- */
  const SCHEMA_SAMPLES = {
    billing: {
      table: "invoices",
      payload: JSON.stringify([
        { id: "9f3c12a0-4b11-4d2c-8e33-01a2b3c4d5e6", customer_id: 401, plan_id: "growth", amount_usd: 99.0, paid: true, issued_at: "2026-12-01T09:15:00Z" },
        { id: "4a2e81b2-9c44-4a1f-b702-99c8d7e6f5a4", customer_id: 402, plan_id: "scale", amount_usd: 349.0, paid: true, issued_at: "2026-12-02T11:30:00Z" },
        { id: "7c9d03e4-1f88-4e5b-9a10-22b3c4d5e6f7", customer_id: 403, plan_id: "starter", amount_usd: 19.0, paid: false, issued_at: "2026-12-04T14:20:00Z" }
      ], null, 2),
    },
    ecommerce: {
      table: "orders",
      payload: "order_id,customer_id,product_id,qty,unit_price,currency,is_gift,created_date\n1001,71,204,2,49.50,USD,false,2026-12-01\n1002,72,209,1,129.00,EUR,true,2026-12-02\n1003,71,215,4,14.25,USD,false,2026-12-03",
    },
    tickets: {
      table: "support_tickets",
      payload: JSON.stringify([
        { ticket_id: 5001, account_id: 88, assignee_id: 12, priority: "high", sla_met: true, tags: ["billing", "urgent"], created_at: "2026-12-10T08:00:00Z" },
        { ticket_id: 5002, account_id: 91, assignee_id: 15, priority: "low", sla_met: true, tags: ["docs"], created_at: "2026-12-10T10:42:00Z" },
        { ticket_id: 5003, account_id: 88, assignee_id: null, priority: "medium", sla_met: false, tags: ["sql"], created_at: "2026-12-11T16:05:00Z" }
      ], null, 2),
    },
    clinic: {
      table: "appointments",
      payload: "appointment_id,patient_id,doctor_id,department_id,duration_min,fee_usd,confirmed,visit_date\n801,310,14,3,30,120.00,true,2026-12-12\n802,311,18,2,45,175.50,true,2026-12-12\n803,312,14,3,20,95.00,false,2026-12-13",
    },
  };

  function parsePayload(raw) {
    const s = raw.trim();
    if (!s) return [];
    if (s.startsWith("[")) return JSON.parse(s);
    if (s.startsWith("{")) {
      const lines = s.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      if (lines.length === 1) return [JSON.parse(lines[0])];
      return lines.map((l) => JSON.parse(l));
    }
    const lines = s.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines.length < 2) throw new Error("Provide a CSV header + at least one row, or a JSON array.");
    const headers = lines[0].split(",").map((h) => h.trim().replace(/^"|"$/g, ""));
    return lines.slice(1).map((line) => {
      const vals = line.split(",").map((v) => v.trim().replace(/^"|"$/g, ""));
      const obj = {};
      headers.forEach((h, i) => {
        const v = vals[i] ?? "";
        if (v === "") obj[h] = null;
        else if (v === "true" || v === "false") obj[h] = v === "true";
        else if (/^-?\d+$/.test(v)) obj[h] = Number(v);
        else if (/^-?\d+\.\d+$/.test(v)) obj[h] = Number(v);
        else obj[h] = v;
      });
      return obj;
    });
  }

  function inferType(values) {
    const nonNull = values.filter((v) => v !== null && v !== undefined && v !== "");
    if (!nonNull.length) return "TEXT";
    if (nonNull.every((v) => typeof v === "boolean")) return "BOOLEAN";
    if (nonNull.every((v) => typeof v === "number" && Number.isInteger(v))) return "BIGINT";
    if (nonNull.every((v) => typeof v === "number")) return "DOUBLE";
    if (nonNull.every((v) => Array.isArray(v) || (typeof v === "object"))) return "JSONB";
    if (nonNull.every((v) => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v))) return "UUID";
    if (nonNull.every((v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}T/.test(v))) return "TIMESTAMP";
    if (nonNull.every((v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v))) return "DATE";
    return "TEXT";
  }

  const schemaInput = document.getElementById("schema-input");
  const schemaTable = document.getElementById("schema-result-table");
  const schemaDdl = document.getElementById("schema-ddl-out");
  const schemaEr = document.getElementById("schema-er-svg");
  const schemaNote = document.getElementById("schema-note");
  let activeSchemaName = "invoices";

  function renderErSvg(tableName, cols) {
    clear(schemaEr);
    const fks = cols.filter((c) => c.fk);
    const boxX = fks.length ? 30 : 280;
    const boxW = 260;

    schemaEr.appendChild(svgEl("rect", { x: boxX, y: 20, width: boxW, height: 150, rx: 8, fill: "var(--surface)", stroke: "var(--accent)", "stroke-width": 1.6 }));
    schemaEr.appendChild(svgEl("rect", { x: boxX, y: 20, width: boxW, height: 30, rx: 8, fill: "var(--accent-soft)" }));
    schemaEr.appendChild(svgEl("text", { x: boxX + 12, y: 40, fill: "var(--text)", "font-size": 12.5, "font-weight": 700, "font-family": "var(--font-mono)" }, tableName));

    cols.slice(0, 5).forEach((c, i) => {
      const y = 70 + i * 20;
      const badge = c.pk ? "PK " : (c.fk ? "FK " : "");
      schemaEr.appendChild(svgEl("text", { x: boxX + 12, y, fill: c.pk ? "var(--gold)" : (c.fk ? "var(--info)" : "var(--text-muted)"), "font-size": 10.5, "font-family": "var(--font-mono)" }, `${badge}${c.name}`));
      schemaEr.appendChild(svgEl("text", { x: boxX + boxW - 12, y, "text-anchor": "end", fill: "var(--text-dim)", "font-size": 10, "font-family": "var(--font-mono)" }, c.type));
    });

    fks.slice(0, 3).forEach((fk, i) => {
      const px = 420;
      const py = 20 + i * 54;
      const parentTbl = fk.fk.split("(")[0];
      schemaEr.appendChild(svgEl("path", { d: `M ${boxX + boxW} ${95} C 355 ${95}, 355 ${py + 21}, ${px} ${py + 21}`, fill: "none", stroke: "var(--info)", "stroke-width": 1.5, "stroke-dasharray": "4 3" }));
      schemaEr.appendChild(svgEl("rect", { x: px, y: py, width: 200, height: 42, rx: 7, fill: "var(--surface)", stroke: "var(--border-strong)" }));
      schemaEr.appendChild(svgEl("text", { x: px + 12, y: py + 19, fill: "var(--text)", "font-size": 11.5, "font-weight": 700, "font-family": "var(--font-mono)" }, parentTbl));
      schemaEr.appendChild(svgEl("text", { x: px + 12, y: py + 33, fill: "var(--text-dim)", "font-size": 9.5, "font-family": "var(--font-mono)" }, `inferred ref from ${fk.name}`));
    });
  }

  function runSchemaInference() {
    try {
      const rows = parsePayload(schemaInput.value);
      if (!rows.length) throw new Error("No rows detected.");
      const keys = [];
      rows.forEach((r) => Object.keys(r).forEach((k) => { if (!keys.includes(k)) keys.push(k); }));

      const cols = keys.map((k, idx) => {
        const vals = rows.map((r) => r[k]);
        const type = inferType(vals);
        const nullable = vals.some((v) => v === null || v === undefined || v === "");
        const pk = idx === 0 && (k === "id" || k.endsWith("_id"));
        const fk = (!pk && k.endsWith("_id")) ? `${k.slice(0, -3)}s(id)` : "";
        return { name: k, type, nullable, pk, fk };
      });

      schemaNote.className = "pg-note";
      const fkCount = cols.filter((c) => c.fk).length;
      schemaNote.textContent = `Inferred ${cols.length} columns and ${fkCount} foreign-key link${fkCount === 1 ? "" : "s"} from ${rows.length} sample row${rows.length === 1 ? "" : "s"} — zero manual DDL required.`;

      clear(schemaTable);
      const thead = el("thead");
      const htr = el("tr");
      ["Column", "Inferred Type", "Nullable", "Key / Ref"].forEach((h) => htr.appendChild(el("th", null, h)));
      thead.appendChild(htr);
      schemaTable.appendChild(thead);
      const tbody = el("tbody");
      cols.forEach((c) => {
        const tr = el("tr");
        tr.appendChild(el("td", { class: "mono" }, c.name));
        tr.appendChild(el("td", { class: "mono" }, c.type));
        tr.appendChild(el("td", null, c.nullable ? "YES" : "NO"));
        tr.appendChild(el("td", { class: "mono" }, c.pk ? "PRIMARY KEY" : (c.fk ? `FK -> ${c.fk}` : "—")));
        tbody.appendChild(tr);
      });
      schemaTable.appendChild(tbody);

      const ddlLines = cols.map((c) => {
        const nn = c.nullable ? "" : " NOT NULL";
        const pk = c.pk ? " PRIMARY KEY" : "";
        const ref = c.fk ? ` REFERENCES ${c.fk}` : "";
        return `  ${c.name} ${c.type}${nn}${pk}${ref}`;
      });
      schemaDdl.textContent = `CREATE TABLE ${activeSchemaName} (\n${ddlLines.join(",\n")}\n);\n-- Load command (schema auto-created):\n-- actobase load data.json --table ${activeSchemaName}`;
      renderErSvg(activeSchemaName, cols);
    } catch (err) {
      schemaNote.className = "pg-note is-warn";
      schemaNote.textContent = `Could not parse payload: ${String(err.message || err)}`;
    }
  }

  function loadSchemaSample(key) {
    const s = SCHEMA_SAMPLES[key] || SCHEMA_SAMPLES.billing;
    activeSchemaName = s.table;
    schemaInput.value = s.payload;
    document.querySelectorAll("[data-schema-sample]").forEach((b) => {
      b.classList.toggle("is-active", b.getAttribute("data-schema-sample") === key);
    });
    runSchemaInference();
  }

  document.querySelectorAll("[data-schema-sample]").forEach((b) => {
    b.addEventListener("click", () => loadSchemaSample(b.getAttribute("data-schema-sample")));
  });
  const inferBtn = document.getElementById("schema-infer-btn");
  if (inferBtn) inferBtn.addEventListener("click", runSchemaInference);
  attachCopy("ddl-copy-btn", () => schemaDdl.textContent || "");

  /* ---------- MODE TABS ---------- */
  const tabBtns = document.querySelectorAll("[data-pg-tab]");
  tabBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = btn.getAttribute("data-pg-tab");
      tabBtns.forEach((b) => {
        const on = b === btn;
        b.classList.toggle("is-active", on);
        b.setAttribute("aria-selected", on ? "true" : "false");
      });
      document.getElementById("panel-sql").hidden = target !== "sql";
      document.getElementById("panel-schema").hidden = target !== "schema";
    });
  });

  loadSqlPreset("mrr");
  loadSchemaSample("billing");
})();
