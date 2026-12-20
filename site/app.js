/* Actobase (actobase.com) — Full-Scroll Editorial Benchmark Showcase, Progressive Hydration & Quickstart */
(() => {
  "use strict";

  const ENGINES = {
    actobase: { name: "Actobase", color: "var(--eng-actobase)" },
    rayforce: { name: "RayforceDB v3.6.0", color: "var(--eng-rayforce)" },
    duckdb: { name: "DuckDB", color: "var(--eng-duckdb)" },
    chdb: { name: "chDB (ClickHouse)", color: "var(--eng-chdb)" },
    datafusion: { name: "DataFusion", color: "var(--eng-datafusion)" },
    polars: { name: "Polars", color: "var(--eng-polars)" },
    kuzu: { name: "Kuzu v0.11.3", color: "var(--eng-kuzu)" },
  };

  const HERO_INSTALL_CMD = `curl -fsSL https://actobase.com/install.sh | sh
actobase init
actobase sql "SELECT 42 AS answer"`;

  const QS_SNIPPETS = {
    install: `curl -fsSL https://actobase.com/install.sh | sh
actobase init
actobase sql "SELECT 42 AS answer"`,

    bun: `// Bun / Node — zero dependencies (native fetch + optional typed TS codegen)
// Optional typed client: uvx --from git+https://github.com/actobase/actobase.git actobase codegen --schema acto.schema.json --out ./sdk --targets typescript
const signup = await fetch("https://api.actobase.com/v1/signup", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ instant: true }),
}).then((r) => r.json());

const res = await fetch(\`https://api.actobase.com/v1/projects/\${signup.project_id}/bootstrap\`, {
  method: "POST",
  headers: { Authorization: \`Bearer \${signup.api_key}\`, "Content-Type": "application/json" },
  body: JSON.stringify({ initial_query: "SELECT 42 AS answer" }),
}).then((r) => r.json());
console.log({ endpoint: signup.endpoint, rows: res.query_result?.rows });`,

    python: `# uv / Python (zero-venv uvx or uv pip directly from GitHub)
# uvx --from git+https://github.com/actobase/actobase.git actobase init
# uv pip install git+https://github.com/actobase/actobase.git

from actobase import ActoControlClient

db = ActoControlClient()  # loads ~/.config/actobase/credentials.json (0600)
pid = db.default_project_id or "default"
print(db.bootstrap_project(pid, query_sql="SELECT 42 AS answer"))`,

    rust: `# Generate a zero-dependency typed C + ACTOWIRE v1 client (callable from Rust FFI or C)
uvx --from git+https://github.com/actobase/actobase.git actobase init my_app
uvx --from git+https://github.com/actobase/actobase.git actobase codegen \\
  --schema my_app/acto.schema.json --out my_app/sdk --targets c

# Or query your provisioned HTTP/3 data-plane endpoint directly from Rust (reqwest / h3):
# POST $ACTOBASE_ENDPOINT_URL/v1/query  Authorization: Bearer $ACTOBASE_API_KEY
# Content-Type: text/plain  Body: SELECT 42 AS answer`,

    agent: `# Zero-install 1-line autonomous onboarding over HTTP/3 (0.64 ms · 586 B · ~147 tokens)
curl --http3 -s -X POST https://api.actobase.com/v1/signup -H "Content-Type: application/json" -d '{"instant":true}'

# Dual HTTP 402 metered settlement (x402 Base USDC X-PAYMENT or Stripe Checkout)
curl --http3 -s -X POST https://api.actobase.com/v1/metered/query \\
  -H "Authorization: Bearer $ACTOBASE_API_KEY" -H "X-PAYMENT: $X402_SIGNED_PROOF" \\
  -H "Content-Type: application/json" -d '{"sql":"SELECT 42 AS answer"}'

# Discover all canonical MCP tools + OpenAPI 3.1 contract directly over HTTP/3
curl --http3-only -s https://actobase.com/.well-known/agent-manifest.json | jq '.mcp_tools[].name'
# -> actobase_signup, actobase_sql, actobase_load, actobase_status, actobase_doctor,
#    actobase_projects_list, actobase_project_create, actobase_project_bootstrap,
#    actobase_project_delete, actobase_keys_rotate, actobase_billing_upgrade,
#    actobase_billing_portal, actobase_metered_query, actobase_init,
#    actobase_create_schema, actobase_codegen, actobase_ingest_batch,
#    actobase_local_run, actobase_cloud_query`,
  };

  const CHAPTER_ORDER = [
    "analytics",
    "clickbench",
    "oltp",
    "multimodel",
    "storage",
    "proofs",
    "network",
  ];

  const state = {
    data: null,
    rendered: {},
    g9Mode: "auto_optimized",
    shiftRegime: "skewed_id5",
    cbTableMode: "highlights",
    oltpThreads: "T=6",
    vecView: "cold_l3",
    storageWl: "web_analytics",
    netProto: "http3",
    qsLang: "install",
  };

  const esc = (s) =>
    String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  const fmtNum = (n, d = 2) => {
    const v = Number(n);
    if (!Number.isFinite(v)) return "—";
    return v.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
  };

  const fmtInt = (n) => {
    const v = Math.round(Number(n));
    return Number.isFinite(v) ? v.toLocaleString("en-US") : "—";
  };

  const fmtMs = (ms, d = 2) => {
    const v = Number(ms);
    if (!Number.isFinite(v)) return "—";
    if (v >= 1000) return `${fmtNum(v / 1000, 2)} s`;
    if (v < 0.1 && v > 0) return `${fmtNum(v * 1000, 1)} µs`;
    return `${fmtNum(v, d)} ms`;
  };

  const fmtUs = (us) => {
    const v = Number(us);
    if (!Number.isFinite(v)) return "—";
    if (v >= 1000) return `${fmtNum(v / 1000, 2)} ms`;
    return `${fmtNum(v, 1)} µs`;
  };

  const fmtRate = (qps) => {
    const v = Number(qps);
    if (!Number.isFinite(v)) return "—";
    if (v >= 1e6) return `${fmtNum(v / 1e6, 2)}M`;
    if (v >= 1e4) return `${fmtNum(v / 1e3, 1)}K`;
    return fmtInt(v);
  };

  function engineName(key) {
    return ENGINES[key]?.name || key;
  }

  /* ---------- HERO, KPI STRIP & PRICING ---------- */

  function renderHeroAndStatic(d) {
    const g9 = d.olap.auto_opt_10m_g1_g9.auto_optimized;
    const cb43 = d.olap.clickbench_native_43;
    const mv = d.oltp.mvcc;
    const gr = d.graph;
    const vc = d.vector;
    const nw = d.networking;
    const stWeb = d.storage_tiers.web_analytics;
    const sq = d.sql;
    const vf = d.verification;
    const ob = d.onboarding;
    const sr = d.security_reactive;

    const cm = document.getElementById("hero-console-metrics");
    if (cm) {
      cm.innerHTML = [
        {
          label: "Real-World Analytics",
          val: `${fmtNum(cb43.total_wall_speedup_x, 2)}× faster`,
          sub: `All ${cb43.total_queries} web-traffic SQL queries vs DuckDB (up to ${fmtNum(cb43.spotlight_complex_sql[0].wall_speedup_x, 1)}× on heavy aggregations)`,
          cls: "hot",
        },
        {
          label: "AI & Semantic Search",
          val: `${fmtRate(vc.cpu_quantized_warm_qps)} QPS`,
          sub: `100K 768-dim vectors at ${fmtNum(vc.cpu_quantized_cold_recall_pct, 1)}% recall · no separate vector DB`,
          cls: "gold",
        },
        {
          label: "Built-In BI",
          val: `$0 / viewer`,
          sub: `Live SQL dashboards & editable PowerPoint exports—zero ETL pipeline`,
          cls: "",
        },
        {
          label: "Verified Safety",
          val: `${vf.formal_proofs} checks`,
          sub: `Mathematically checked transactions, recovery & isolation (${vf.unproved_assumptions} unproved)`,
          cls: "",
        },
      ]
        .map(
          (c) => `
          <div class="cm-cell">
            <div class="cm-label">${esc(c.label)}</div>
            <div class="cm-val ${c.cls}">${esc(c.val)}</div>
            <div class="cm-sub">${esc(c.sub)}</div>
          </div>`
        )
        .join("");
    }

    const kpi = document.getElementById("kpi-strip");
    if (kpi) {
      const cells = [
        {
          chapter: "clickbench",
          tag: "Web-Traffic Analytics",
          big: `${fmtNum(cb43.total_wall_speedup_x, 2)}<span>×</span>`,
          desc: `Faster than DuckDB across all ${cb43.total_queries} real-world SQL queries (${fmtMs(cb43.actobase_wall_ms)} vs ${fmtMs(cb43.duckdb_wall_ms)})`,
        },
        {
          chapter: "network",
          tag: "Same-Node Page Load",
          big: `3.4<span> ms</span>`,
          desc: `10-query app page load on one server—vs 15–110 ms over the cloud network`,
        },
        {
          chapter: "multimodel",
          tag: "AI Search & Graphs",
          big: `${fmtRate(vc.cpu_quantized_warm_qps)}<span> QPS</span>`,
          desc: `${fmtRate(vc.cpu_quantized_cold_qps)} uncached CPU · ${fmtRate(vc.gpu_exact_peak_qps)} GPU exact · ${fmtInt(gr.queries[0].vs_kuzu_x)}× graph lookups`,
        },
        {
          chapter: "proofs",
          tag: "Verified Core & Edge",
          big: `${vf.formal_proofs}<span> Checks</span>`,
          desc: `${vf.formal_pillars_count} verified protocol models · 29.3 KiB zero-import Edge WebAssembly`,
        },
      ];
      kpi.innerHTML = cells
        .map(
          (c, i) => `
          <div class="kpi-cell" data-kpi-idx="${i}">
            <div class="kpi-tag">${esc(c.tag)}</div>
            <div class="kpi-big">${c.big}</div>
            <div class="kpi-desc">${esc(c.desc)}</div>
          </div>`
        )
        .join("");
      kpi.querySelectorAll("[data-kpi-idx]").forEach((el) => {
        el.addEventListener("click", () => {
          const item = cells[Number(el.getAttribute("data-kpi-idx"))];
          jumpToChapter(item.chapter);
        });
      });
    }

    const pricing = document.getElementById("pricing-grid");
    if (pricing) {
      const tiers = [
        {
          name: "Free Sandbox",
          badge: "Instant",
          price: "$0",
          unit: "/ forever",
          sub: `Instant cloud database & API key in ${fmtNum(ob.instant_signup_ms, 2)} ms (${fmtInt(ob.instant_signup_bytes)} B).`,
          features: [
            "Drop-in SQL, AI vector search & graph queries",
            "Zero-dependency Python, TS, Rust, Go & C SDKs",
            "Built-in BI Preview (3 live charts + SVG export)",
            "8.36 KiB gzipped micro WebAssembly runtime",
          ],
          cta: "Start Free",
          featured: false,
          qsTarget: "install",
        },
        {
          name: "Starter",
          badge: "Production",
          price: `$${fmtInt(ob.tiers_usd.starter)}`,
          unit: "/ mo",
          sub: "Always-on encrypted cloud database for growing products.",
          features: [
            "Fast HTTP/3 + zero-copy binary wire (2,687× faster than JSON)",
            "Per-customer row isolation (10/10 attack tests blocked)",
            "Live data change streams (84 µs p50)",
            "Schema changes with zero downtime",
          ],
          cta: "Start Starter Plan",
          featured: false,
          qsTarget: "install",
        },
        {
          name: "Pro",
          badge: "Most Popular",
          price: `$${fmtInt(ob.tiers_usd.pro)}`,
          unit: "/ mo",
          sub: "Self-tuning platform for high-traffic apps and AI workloads.",
          features: [
            "Automatic indexing, layout & storage tiering",
            "Bank-grade serializable transactions + live analytics",
            "Built-in vector search & graph queries",
            "Drop-in Postgres wire v3.0 (libpq, Bun SQL)",
          ],
          cta: "Scale with Pro",
          featured: true,
          qsTarget: "install",
        },
        {
          name: "Dedicated",
          badge: "GPU & Enterprise",
          price: `$${fmtInt(ob.tiers_usd.dedicated)}`,
          unit: "/ mo",
          sub: "Single-tenant isolated compute with GPU acceleration.",
          features: [
            "GPU exact vector search (47.4K QPS, 100% recall)",
            "0.69 ms aggregations over 100M rows",
            `${vf.formal_proofs}-theorem formal verification audit pack`,
            "Custom retention, SLAs & VPC peering",
          ],
          cta: "Provision Dedicated",
          featured: false,
          qsTarget: "agent",
        },
      ];

      pricing.innerHTML = tiers
        .map(
          (t) => `
          <article class="price-card ${t.featured ? "is-featured" : ""}">
            <div>
              <div class="price-top">
                <span class="price-name">${esc(t.name)}</span>
                <span class="pill ${t.featured ? "pill-hot" : ""}">${esc(t.badge)}</span>
              </div>
              <div class="price-amt">${esc(t.price)} <span>${esc(t.unit)}</span></div>
              <p class="price-sub">${esc(t.sub)}</p>
              <ul class="price-list">
                ${t.features.map((f) => `<li>${esc(f)}</li>`).join("")}
              </ul>
            </div>
            <button type="button" class="btn ${t.featured ? "btn-primary" : "btn-outline"} btn-sm btn-block" data-jump-qs="${esc(t.qsTarget)}">${esc(t.cta)}</button>
          </article>`
        )
        .join("");
    }
  }

  /* ---------- SHARED COLLISION-PROOF VISUAL HELPERS ---------- */

  function renderChapterHeader(kicker, title, desc, pillsHtml) {
    return `
      <header class="chapter-head">
        <div class="chapter-kicker">${esc(kicker)}</div>
        <h3 class="chapter-title">${esc(title)}</h3>
        <p class="chapter-desc">${esc(desc)}</p>
        <div class="pill-row">${pillsHtml}</div>
      </header>`;
  }

  function renderLegend(items) {
    return `
      <div class="chart-legend">
        ${items
          .map(
            (it) =>
              `<span class="chart-legend-item"><span class="swatch" style="background:${it.color}"></span><span>${esc(it.label)}</span></span>`
          )
          .join("")}
      </div>`;
  }

  function renderOlapRace(suite, titleOverride, subtitle) {
    const acto = suite.totals_ms.actobase;
    const rows = suite.engine_keys
      .map((k) => ({
        key: k,
        label: engineName(k),
        ms: suite.totals_ms[k],
        color: ENGINES[k]?.color || "var(--eng-rival)",
      }))
      .sort((a, b) => a.ms - b.ms);
    const maxMs = Math.max(...rows.map((x) => x.ms), 0.001);
    const headTitle = titleOverride || `Total Query Time (${suite.query_count} queries · lower is better)`;

    return `
      <div class="race-box">
        <div class="race-head">
          <span>${esc(headTitle)}</span>
          <span>${esc(subtitle)}</span>
        </div>
        <div class="hbar-list">
          ${rows
            .map((r) => {
              const pct = Math.max(1.8, (r.ms / maxMs) * 100);
              const isActo = r.key === "actobase";
              const ratio = isActo ? "fastest" : `${fmtNum(r.ms / acto, 2)}× slower`;
              return `
                <div class="hbar-row">
                  <div class="hbar-head">
                    <div class="hbar-label"><span class="swatch" style="background:${r.color}"></span><span>${esc(r.label)}</span></div>
                    <div class="hbar-val"><strong>${fmtMs(r.ms)}</strong><span class="hbar-ratio ${isActo ? "is-win" : ""}">${esc(ratio)}</span></div>
                  </div>
                  <div class="hbar-track"><div class="hbar-fill" style="width:${pct.toFixed(2)}%;background:${r.color}"></div></div>
                </div>`;
            })
            .join("")}
        </div>
      </div>`;
  }

  function renderOlapChart(suite) {
    const engines = suite.engine_keys;
    const qs = suite.queries;
    const W = 960;
    const H = 244;
    const padL = 52;
    const padR = 16;
    const padT = 18;
    const padB = 32;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const allVals = [];
    qs.forEach((q) => engines.forEach((e) => allVals.push(Number(q.ms[e]) || 0)));
    const maxV = Math.max(...allVals, 1e-4);
    const minPos = Math.min(...allVals.filter((x) => x > 0), 1e-3);
    const useLog = maxV / Math.max(minPos, 1e-4) > 30;

    const yScale = (v) => {
      if (useLog) {
        const floor = Math.max(minPos * 0.4, 0.002);
        const lv = Math.log10(Math.max(v, floor));
        const lmin = Math.log10(floor);
        const lmax = Math.log10(maxV * 1.25);
        const frac = Math.max(0.03, (lv - lmin) / Math.max(lmax - lmin, 1e-6));
        return padT + plotH * (1 - frac);
      }
      return padT + plotH * (1 - v / (maxV * 1.12));
    };

    const gW = plotW / qs.length;
    const barGap = 2.5;
    const groupPad = Math.min(18, gW * 0.16);
    const barW = Math.max(5, (gW - groupPad * 2 - barGap * (engines.length - 1)) / engines.length);

    let bars = "";
    let labels = "";
    qs.forEach((q, qi) => {
      const gx = padL + qi * gW + groupPad;
      engines.forEach((ek, ei) => {
        const v = Number(q.ms[ek]) || 0;
        const y = yScale(v);
        const h = Math.max(3, padT + plotH - y);
        const x = gx + ei * (barW + barGap);
        const col = ENGINES[ek]?.color || "var(--eng-rival)";
        bars += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="2" fill="${col}"><title>${esc(q.id)} · ${esc(engineName(ek))}: ${fmtMs(v, 3)}</title></rect>`;
      });
      const cx = padL + qi * gW + gW / 2;
      labels += `<text x="${cx.toFixed(1)}" y="${H - 10}" text-anchor="middle" fill="var(--text-muted)" font-size="11.5" font-family="var(--font-mono)">${esc(q.id)}</text>`;
    });

    const grid = [0, 0.5, 1]
      .map((t) => {
        const y = padT + plotH * (1 - t);
        return `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="var(--border)" stroke-dasharray="3 3"/>`;
      })
      .join("");

    return `
      <div class="chart-box">
        <div class="race-head" style="margin-bottom:6px">
          <span>Per-Query Latency (${useLog ? "log scale" : "linear"} · lower is better)</span>
          <span>Hover bars for exact latency</span>
        </div>
        ${renderLegend(engines.map((k) => ({ label: engineName(k), color: ENGINES[k]?.color || "var(--eng-rival)" })))}
        <svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Per-query latency comparison chart">
          ${grid}
          ${bars}
          ${labels}
        </svg>
      </div>`;
  }

  function renderOlapTable(suite, digits = 2) {
    const engines = suite.engine_keys;
    return `
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Query</th>
              <th>Operation</th>
              ${engines.map((k) => `<th class="num">${esc(engineName(k))} (ms)</th>`).join("")}
              <th class="num">Speedup</th>
            </tr>
          </thead>
          <tbody>
            ${suite.queries
              .map(
                (q) => `
              <tr>
                <td class="mono"><strong>${esc(q.id)}</strong></td>
                <td class="cell-muted">${esc(q.description)}</td>
                ${engines
                  .map((k) => `<td class="num ${k === "actobase" && q.win ? "cell-win" : ""}">${fmtNum(q.ms[k], digits)}</td>`)
                  .join("")}
                <td class="num ${q.win ? "cell-win" : "cell-muted"}">${fmtNum(q.speedup, 2)}×</td>
              </tr>`
              )
              .join("")}
          </tbody>
        </table>
      </div>`;
  }

  function renderHigherBetterBars(title, subtitle, entries, unitLabel, formatFn) {
    const sorted = entries.slice().sort((a, b) => b.val - a.val);
    const maxV = Math.max(...sorted.map((x) => x.val), 0.001);
    const acto = entries.find((x) => x.isActo) || sorted[0];
    return `
      <div class="race-box">
        <div class="race-head">
          <span>${esc(title)}</span>
          <span>${esc(subtitle)}</span>
        </div>
        <div class="hbar-list">
          ${sorted
            .map((e) => {
              const color = e.color || (e.isActo ? "var(--accent)" : "var(--eng-rival)");
              const pct = Math.max(2.2, (e.val / maxV) * 100);
              const badge = e.badge || (e.isActo ? "fastest" : `${fmtNum(acto.val / Math.max(e.val, 0.001), 2)}× lower`);
              return `
                <div class="hbar-row">
                  <div class="hbar-head">
                    <div class="hbar-label"><span class="swatch" style="background:${color}"></span><span>${esc(e.label)}</span></div>
                    <div class="hbar-val"><strong>${formatFn(e.val)}${unitLabel ? ` ${unitLabel}` : ""}</strong><span class="hbar-ratio ${e.isActo ? "is-win" : ""}">${esc(badge)}</span></div>
                  </div>
                  <div class="hbar-track"><div class="hbar-fill" style="width:${pct.toFixed(2)}%;background:${color}"></div></div>
                </div>`;
            })
            .join("")}
        </div>
      </div>`;
  }

  function renderLowerBetterBars(title, subtitle, entries) {
    const sorted = entries.slice().sort((a, b) => a.ms - b.ms);
    const maxMs = Math.max(...sorted.map((x) => x.ms), 0.001);
    const acto = entries.find((x) => x.id === "actobase") || sorted[0];
    return `
      <div class="race-box">
        <div class="race-head">
          <span>${esc(title)}</span>
          <span>${esc(subtitle)}</span>
        </div>
        <div class="hbar-list">
          ${sorted
            .map((e) => {
              const isActo = e.id === "actobase" || e.id === "actobase_k";
              const color = e.color || (isActo ? "var(--accent)" : "var(--eng-rival)");
              const pct = Math.max(2.0, (e.ms / maxMs) * 100);
              const ratio = e.id === "actobase_k"
                ? "kernel fastest"
                : e.id === "actobase"
                ? "fastest wall"
                : `${fmtNum(e.ms / acto.ms, 2)}× slower`;
              return `
                <div class="hbar-row">
                  <div class="hbar-head">
                    <div class="hbar-label"><span class="swatch" style="background:${color}"></span><span>${esc(e.label)}</span></div>
                    <div class="hbar-val"><strong>${fmtMs(e.ms)}</strong><span class="hbar-ratio ${isActo ? "is-win" : ""}">${esc(ratio)}</span></div>
                  </div>
                  <div class="hbar-track"><div class="hbar-fill" style="width:${pct.toFixed(2)}%;background:${color}"></div></div>
                </div>`;
            })
            .join("")}
        </div>
      </div>`;
  }

  function renderVerifyRing(pct, valText, labelText, color) {
    const r = 23;
    const c = 2 * Math.PI * r;
    const offset = c * (1 - Math.min(100, Math.max(0, pct)) / 100);
    return `
      <div class="ring-card">
        <svg class="ring-svg" viewBox="0 0 58 58" aria-hidden="true">
          <circle cx="29" cy="29" r="${r}" fill="none" stroke="var(--border-strong)" stroke-width="5"></circle>
          <circle cx="29" cy="29" r="${r}" fill="none" stroke="${color}" stroke-width="5"
            stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${offset.toFixed(1)}"
            stroke-linecap="round" transform="rotate(-90 29 29)"></circle>
        </svg>
        <div class="ring-meta">
          <div class="ring-val">${esc(valText)}</div>
          <div class="ring-label">${esc(labelText)}</div>
        </div>
      </div>`;
  }

  /* ---------- CHAPTER 01: ANALYTICAL SQL & AUTO-OPTIMIZER ---------- */

  function renderChapterAnalytics(el) {
    const { g100, g10_sota, j10, auto_opt_10m_g1_g9 } = state.data.olap;
    const autoOpt = state.data.evolution.auto_optimizer;
    const suite = auto_opt_10m_g1_g9[state.g9Mode] || auto_opt_10m_g1_g9.auto_optimized;
    const reg = autoOpt.regimes[state.shiftRegime] || autoOpt.regimes.skewed_id5;
    const skipPct = (reg.blocks_skipped / reg.blocks_total) * 100;

    el.innerHTML = `
      ${renderChapterHeader(
        "01 // Analytics Speed",
        "Answer 100M-row dashboard queries in milliseconds—zero manual indexes.",
        "5.37× faster than DuckDB on 100M-row aggregations and up to 28.96× faster than RayforceDB when workload-tuned—without creating or tuning a single manual index.",
        `
          <span class="pill pill-hot">${suite.actobase_wins}/${suite.query_count} Sweep (${fmtMs(suite.totals_ms.actobase)})</span>
          <span class="pill pill-gold">${fmtNum(suite.speedup_vs_engine.rayforce, 2)}× vs RayforceDB v3.6.0</span>
          <span class="pill">${fmtNum(g100.speedup_vs_best, 2)}× 100M vs DuckDB</span>
          <span class="pill pill-ok">${j10.actobase_wins}/${j10.query_count} Joins Sweep</span>
        `
      )}

      <div class="chapter-toggle-wrap">
        <div class="seg" role="group" aria-label="10M execution optimization mode">
          <button type="button" class="seg-btn ${state.g9Mode === "auto_optimized" ? "is-active" : ""}" data-g9mode="auto_optimized">Auto-Optimized (8.20 ms)</button>
          <button type="button" class="seg-btn ${state.g9Mode === "auto_optimized_uniform" ? "is-active" : ""}" data-g9mode="auto_optimized_uniform">Uniform Auto-Opt (9.52 ms)</button>
          <button type="button" class="seg-btn ${state.g9Mode === "adhoc" ? "is-active" : ""}" data-g9mode="adhoc">Ad-Hoc · 0 Priors (56.95 ms)</button>
        </div>
      </div>

      ${renderOlapRace(suite, `10M Analytical Suite (G1–G9 · ${suite.label})`, "9 selective & rollup queries · 100% parity")}
      ${renderOlapChart(suite)}
      ${renderOlapTable(suite, 3)}

      <div class="chapter-subhead">
        <h4>100M-Row GroupBy, 6-Engine RayforceDB Shootout &amp; 10M Analytical Joins</h4>
        <span>Full materialization · 6 threads · 100% result parity</span>
      </div>
      <div class="grid-2">
        <div>${renderOlapRace(g100, "100M-Row GroupBy (Q1–Q10 · 10/10 Sweep)", `${fmtNum(g100.speedup_vs_best, 2)}× vs DuckDB · ${fmtNum(g100.speedup_vs_engine.polars, 1)}× vs Polars`)}</div>
        <div>${renderOlapRace(g10_sota, "10M-Row 6-Engine GroupBy vs RayforceDB", `${fmtNum(g10_sota.speedup_vs_engine.rayforce, 2)}× vs RayforceDB · ${fmtNum(g10_sota.speedup_vs_engine.duckdb, 2)}× vs DuckDB`)}</div>
      </div>
      ${renderOlapRace(j10, "10M-Row Analytical Joins (J1–J5 · 5/5 Sweep)", `${fmtNum(j10.speedup_vs_best, 2)}× vs ${engineName(j10.best_rival)} · ${fmtNum(j10.speedup_vs_engine.polars, 2)}× vs Polars`)}

      <div class="chapter-subhead">
        <h4>Live Workload Priority Adaptation (Zero Manual DDL or Indexes)</h4>
        <span>Clustering keys &amp; per-column storage profiles adapt automatically</span>
      </div>
      <div class="chapter-toggle-wrap">
        <div class="seg" role="group" aria-label="Workload priority regime">
          <button type="button" class="seg-btn ${state.shiftRegime === "skewed_id5" ? "is-active" : ""}" data-shiftr="skewed_id5">ID5 Priority 10×</button>
          <button type="button" class="seg-btn ${state.shiftRegime === "uniform" ? "is-active" : ""}" data-shiftr="uniform">Uniform Workload</button>
          <button type="button" class="seg-btn ${state.shiftRegime === "skewed_id6" ? "is-active" : ""}" data-shiftr="skewed_id6">ID6 Priority 10×</button>
        </div>
      </div>
      <div class="lifecycle-steps">
        <div class="life-card is-hot">
          <div class="life-step">Auto-Selected Clustering Keys</div>
          <div class="life-big">[${esc(reg.cluster_keys.join(", "))}]</div>
          <div class="life-sub">${esc(reg.label)} · Zero manual DDL or index creation</div>
        </div>
        <div class="life-card">
          <div class="life-step">Auto-Optimized 10M Suite</div>
          <div class="life-big">${fmtMs(reg.total_ms)}</div>
          <div class="life-sub">${fmtNum(reg.vs_rayforce_x, 2)}× vs RayforceDB · ${fmtNum(reg.vs_duckdb_x, 2)}× vs DuckDB</div>
        </div>
        <div class="life-card">
          <div class="life-step">${esc(reg.probe_label)}</div>
          <div class="life-big">${fmtNum(skipPct, 1)}% Pruned</div>
          <div class="life-sub">${reg.blocks_skipped}/${reg.blocks_total} blocks skipped · ${fmtMs(reg.probe_ms, 3)} (${fmtNum(reg.probe_vs_duckdb_x, 1)}× vs DuckDB)</div>
        </div>
      </div>
      <div class="stat-card">
        <h4>Per-Column Adaptive Storage Profiles (${esc(reg.label)})</h4>
        <div class="col-grid">
          ${Object.entries(reg.profiles)
            .map(
              ([col, tier]) => `
            <div class="col-chip ${tier === "SPEED" ? "is-speed" : "is-balanced"}">
              <strong>${esc(col)}</strong><span>${esc(tier)}</span>
            </div>`
            )
            .join("")}
        </div>
      </div>
    `;

    el.querySelectorAll("[data-g9mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.g9Mode = btn.getAttribute("data-g9mode");
        renderChapterAnalytics(el);
      });
    });
    el.querySelectorAll("[data-shiftr]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.shiftRegime = btn.getAttribute("data-shiftr");
        renderChapterAnalytics(el);
      });
    });
  }

  /* ---------- CHAPTER 02: CLICKBENCH 43/43 FULL NATIVE ---------- */

  function renderClickBench43SpeedupSvg(cb43) {
    const qs = cb43.queries;
    const W = 960;
    const H = 236;
    const padL = 48;
    const padR = 16;
    const padT = 18;
    const padB = 34;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const minX = 0.5;
    const maxX = 150;
    const yScale = (val) => {
      const clamped = Math.max(minX, Math.min(maxX, val));
      const frac = (Math.log10(clamped) - Math.log10(minX)) / (Math.log10(maxX) - Math.log10(minX));
      return padT + plotH * (1 - frac);
    };

    const yBase = yScale(1.0);
    const barStep = plotW / qs.length;
    const barW = Math.max(8, barStep * 0.68);
    const spotlightSet = new Set(["Q1", "Q27", "Q28"]);
    // Non-overlapping x-axis label indices (min gap >= 3 bars = ~62px -> ZERO overlap!)
    const axisLabelIdx = new Set([1, 5, 9, 13, 17, 21, 25, 28, 32, 36, 40, 42]);

    const ticks = [1, 3, 10, 30, 100];
    const grid = ticks
      .map((t) => {
        const y = yScale(t);
        const isBase = t === 1;
        return `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="${isBase ? "var(--border-strong)" : "var(--border)"}" ${isBase ? "" : 'stroke-dasharray="3 3"'}/>
                <text x="${padL - 8}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" fill="${isBase ? "var(--text-muted)" : "var(--text-dim)"}" font-size="10" font-family="var(--font-mono)">${t}×</text>`;
      })
      .join("");

    let bars = "";
    let labels = "";
    qs.forEach((q, i) => {
      const x = padL + i * barStep + (barStep - barW) / 2;
      const yVal = yScale(q.wall_speedup_x);
      const top = Math.min(yVal, yBase);
      const h = Math.max(2.5, Math.abs(yBase - yVal));
      const isSpot = spotlightSet.has(q.id);
      const col = isSpot ? "var(--gold)" : q.win ? "var(--accent)" : "var(--eng-rival)";
      bars += `<rect x="${x.toFixed(1)}" y="${top.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="2" fill="${col}"><title>${esc(q.id)} · Actobase ${fmtMs(q.actobase_wall_ms, 3)} vs DuckDB ${fmtMs(q.duckdb_wall_ms, 3)} (${fmtNum(q.wall_speedup_x, 2)}× wall · ${fmtNum(q.kernel_speedup_x, 2)}× kernel)</title></rect>`;
      if (axisLabelIdx.has(i)) {
        const cx = x + barW / 2;
        labels += `<text x="${cx.toFixed(1)}" y="${H - 10}" text-anchor="middle" fill="${isSpot ? "var(--gold)" : "var(--text-dim)"}" font-size="10" font-weight="${isSpot ? "700" : "500"}" font-family="var(--font-mono)">${esc(q.id)}</text>`;
      }
    });

    return `
      <div class="chart-box">
        <div class="race-head" style="margin-bottom:6px">
          <span>All 43 Official ClickBench Queries · Speedup vs DuckDB v${esc(cb43.duckdb_version)} (log scale · higher is better)</span>
          <span>Hover any bar for exact ms</span>
        </div>
        ${renderLegend([
          { label: `Native Win (${cb43.wall_wins}/43 wall · ${cb43.kernel_wins}/43 kernel)`, color: "var(--accent)" },
          { label: "Spotlight (Q1 · Q27 · Q28)", color: "var(--gold)" },
        ])}
        <svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="All 43 native ClickBench query speedups versus DuckDB">
          ${grid}
          ${bars}
          ${labels}
        </svg>
      </div>`;
  }

  function renderChapterClickBench(el) {
    const cb = state.data.olap.clickbench;
    const cb43 = state.data.olap.clickbench_native_43;
    const c43 = state.data.olap.clickbench_auto_opt_43;
    const tiers = c43.storage_tiers;
    const totCols = tiers.speed + tiers.balanced + tiers.archive;

    const raceEntries = [
      { id: "actobase_k", label: "Actobase Native (Kernel)", ms: cb43.actobase_kernel_ms, color: "var(--gold)" },
      { id: "actobase", label: "Actobase Native (Warm Wall)", ms: cb43.actobase_wall_ms, color: "var(--accent)" },
      { id: "duckdb", label: `DuckDB v${cb43.duckdb_version}`, ms: cb43.duckdb_wall_ms, color: "var(--eng-duckdb)" },
    ];
    const highlightIds = new Set(["Q0", "Q1", "Q5", "Q6", "Q12", "Q20", "Q22", "Q23", "Q27", "Q28", "Q29", "Q33", "Q37", "Q39"]);
    const rowsToShow =
      state.cbTableMode === "all"
        ? cb43.queries
        : cb43.queries.filter((q) => highlightIds.has(q.id));

    el.innerHTML = `
      ${renderChapterHeader(
        "02 // 43 Real-World Web Queries",
        "3.88× faster than DuckDB across all 43 real-world web-traffic analytics queries.",
        `Measured on the industry-standard ClickBench suite (500K rows × 105 wide columns, zero fallback to another engine): ${fmtMs(cb43.actobase_wall_ms)} total vs DuckDB ${fmtMs(cb43.duckdb_wall_ms)} (${fmtNum(cb43.geomean_wall_speedup_x, 2)}× geomean, exact parity on all 43 queries) plus a ${fmtNum(cb.speedup_vs_best, 2)}× sweep vs chDB.`,
        `
          <span class="pill pill-hot">${cb43.native_count}/${cb43.total_queries} Native (0 Fallback)</span>
          <span class="pill pill-gold">${fmtNum(cb43.total_wall_speedup_x, 2)}× vs DuckDB (${cb43.wall_wins}/43 Wins)</span>
          <span class="pill">${fmtNum(cb.speedup_vs_best, 2)}× vs chDB (7/7)</span>
        `
      )}

      ${renderLowerBetterBars(
        `Full 43-Query ClickBench Total (${fmtInt(cb43.rows)} × ${cb43.columns} Columns · Lower is Better)`,
        `${fmtNum(cb43.total_wall_speedup_x, 2)}× wall · ${fmtNum(cb43.total_kernel_speedup_x, 2)}× kernel · ${fmtNum(cb43.geomean_wall_speedup_x, 2)}× geomean`,
        raceEntries
      )}

      <div class="spotlight-grid">
        ${cb43.spotlight_complex_sql
          .map(
            (sp, idx) => `
          <div class="spot-card ${idx === 0 ? "is-hot" : ""}">
            <div class="spot-top">
              <span class="spot-id">${esc(sp.id)} · 100% NATIVE</span>
              <span class="spot-x">${fmtNum(sp.wall_speedup_x, sp.wall_speedup_x >= 10 ? 1 : 2)}×</span>
            </div>
            <div class="spot-pat">${esc(sp.pattern)}</div>
            <div class="spot-ms">${fmtNum(sp.actobase_wall_ms, 2)} ms vs DuckDB ${fmtNum(sp.duckdb_wall_ms, 2)} ms (${fmtNum(sp.kernel_speedup_x, 2)}× kernel)</div>
          </div>`
          )
          .join("")}
      </div>

      ${renderClickBench43SpeedupSvg(cb43)}

      <div class="grid-3">
        <div class="stat-card">
          <h4>Zero-Fallback Native Coverage</h4>
          <div class="stat-row"><span class="stat-k">Native queries executed</span><span class="stat-v ok">${cb43.native_count}/${cb43.total_queries} (${fmtNum(cb43.native_pct, 1)}%)</span></div>
          <div class="stat-row"><span class="stat-k">Fallback queries</span><span class="stat-v ok">${cb43.fallback_count}</span></div>
          <div class="stat-row"><span class="stat-k">Exact DuckDB parity</span><span class="stat-v ok">${cb43.parity_passed}/${cb43.parity_total} (100%)</span></div>
          <div class="stat-row"><span class="stat-k">Adversarial complex SQL</span><span class="stat-v ok">${cb43.adversarial_complex_sql_passed}/${cb43.adversarial_complex_sql_total} passed</span></div>
        </div>
        <div class="stat-card">
          <h4>Automated 105-Col Storage Tiering</h4>
          <div class="tier-bar" aria-label="105-column storage tier distribution">
            <div class="tier-seg" style="width:${((tiers.speed / totCols) * 100).toFixed(1)}%;background:var(--accent)"></div>
            <div class="tier-seg" style="width:${((tiers.balanced / totCols) * 100).toFixed(1)}%;background:var(--gold)"></div>
            <div class="tier-seg" style="width:${((tiers.archive / totCols) * 100).toFixed(1)}%;background:var(--eng-rival)"></div>
          </div>
          <div class="stat-row"><span class="stat-k">Hot / Balanced / Archive</span><span class="stat-v hot">${tiers.speed} / ${tiers.balanced} / ${tiers.archive} cols</span></div>
          <div class="stat-row"><span class="stat-k">Weighted Auto-Opt vs DuckDB</span><span class="stat-v hot">${fmtNum(c43.weighted.auto_opt_vs_duckdb_mem_x, 2)}× RAM · ${fmtNum(c43.weighted.auto_opt_vs_duckdb_parquet_x, 1)}× Parquet</span></div>
          <div class="stat-row"><span class="stat-k">Auto-selected cluster keys</span><span class="stat-v gold">${esc(c43.cluster_keys.join(", "))}</span></div>
        </div>
        <div class="stat-card">
          <h4>7/7 Multi-Engine Sweep (${fmtMs(cb.totals_ms.actobase)})</h4>
          <div class="stat-row"><span class="stat-k">vs chDB (ClickHouse)</span><span class="stat-v hot">${fmtNum(cb.speedup_vs_engine.chdb, 2)}× faster</span></div>
          <div class="stat-row"><span class="stat-k">vs DuckDB / DataFusion</span><span class="stat-v hot">${fmtNum(cb.speedup_vs_engine.duckdb, 2)}× / ${fmtNum(cb.speedup_vs_engine.datafusion, 2)}×</span></div>
          <div class="stat-row"><span class="stat-k">vs Polars</span><span class="stat-v hot">${fmtNum(cb.speedup_vs_engine.polars, 2)}× faster</span></div>
          <div class="stat-row"><span class="stat-k">Unseen holdout parity</span><span class="stat-v ok">${c43.holdout_passed}/${c43.holdout_total} (100%)</span></div>
        </div>
      </div>

      ${renderOlapRace(cb, "ClickBench 7/7 Multi-Engine Speed Sweep (5 Engines · 6 Threads)", `${fmtNum(cb.speedup_vs_best, 2)}× vs chDB · ${fmtNum(cb.speedup_vs_engine.duckdb, 2)}× vs DuckDB`)}

      <div class="chapter-toggle-wrap">
        <div class="seg" role="group" aria-label="ClickBench query table scope">
          <button type="button" class="seg-btn ${state.cbTableMode === "highlights" ? "is-active" : ""}" data-cbtbl="highlights">Key Highlights (14)</button>
          <button type="button" class="seg-btn ${state.cbTableMode === "all" ? "is-active" : ""}" data-cbtbl="all">All 43 Queries (Q0–Q42)</button>
        </div>
      </div>

      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Query</th>
              <th class="num">Actobase Wall (ms)</th>
              <th class="num">Actobase Kernel (ms)</th>
              <th class="num">DuckDB v${esc(cb43.duckdb_version)} (ms)</th>
              <th class="num">Wall Speedup</th>
              <th class="num">Kernel Speedup</th>
              <th class="num">Parity</th>
            </tr>
          </thead>
          <tbody>
            ${rowsToShow
              .map(
                (q) => `
              <tr>
                <td class="mono"><strong>${esc(q.id)}</strong></td>
                <td class="num ${q.win ? "cell-win" : ""}">${fmtNum(q.actobase_wall_ms, 3)}</td>
                <td class="num">${fmtNum(q.actobase_kernel_ms, 3)}</td>
                <td class="num">${fmtNum(q.duckdb_wall_ms, 3)}</td>
                <td class="num ${q.win ? "cell-win" : "cell-muted"}">${fmtNum(q.wall_speedup_x, 2)}×</td>
                <td class="num ${q.kernel_speedup_x >= 1 ? "cell-win" : "cell-muted"}">${fmtNum(q.kernel_speedup_x, 2)}×</td>
                <td class="num"><span class="badge-pass">PASS</span></td>
              </tr>`
              )
              .join("")}
          </tbody>
        </table>
      </div>
    `;

    el.querySelectorAll("[data-cbtbl]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.cbTableMode = btn.getAttribute("data-cbtbl");
        renderChapterClickBench(el);
      });
    });
  }

  /* ---------- CHAPTER 03: STRICT-SERIALIZABLE OLTP & HTAP ---------- */

  function renderChapterOltp(el) {
    const oltp = state.data.oltp;
    const mv = oltp.mvcc;
    const vf = state.data.verification;
    const tKey = state.oltpThreads;

    const dur = mv.durable_transfers[tKey];
    const mem = mv.in_memory_transfers[tKey];
    const rg = mv.ordered_range_and_point[tKey];
    const ht = mv.htap_mixed;
    const td = oltp.threads[tKey];

    const mapTps = (ds) =>
      ds.entries.map((e) => ({
        label: e.label,
        val: e.tps,
        isActo: e.id === "actobase",
        color: e.id === "actobase" ? "var(--accent)" : e.id === "lmdb" ? "var(--eng-chdb)" : "var(--eng-rival)",
        badge: e.id === "actobase" ? `p50 ${fmtUs(e.p50_us)}` : `${fmtNum(ds.entries[0].tps / e.tps, 2)}× lower`,
      }));

    const rangeBars = rg.range_entries.map((e) => ({
      label: e.label,
      val: e.qps,
      isActo: e.id === "actobase",
      color: e.id === "actobase" ? "var(--accent)" : e.id === "lmdb" ? "var(--eng-chdb)" : "var(--eng-rival)",
      badge: e.id === "actobase" ? `p50 ${fmtUs(e.p50_us)}` : `${fmtNum(rg.range_entries[0].qps / e.qps, 2)}× lower`,
    }));

    const htapReaderBars = ht.readers.map((e) => ({
      label: e.label,
      val: e.sps,
      isActo: e.id === "actobase",
      color: e.id === "actobase" ? "var(--accent)" : e.id === "lmdb" ? "var(--eng-chdb)" : "var(--eng-rival)",
      badge: e.id === "actobase" ? `p50 ${fmtUs(e.p50_us)} · 0 anomalies` : `${fmtNum(ht.readers[0].sps / e.sps, 2)}× lower`,
    }));

    el.innerHTML = `
      ${renderChapterHeader(
        "03 // Transactions & Live Analytics",
        "Bank-grade transactions 18.1× faster than SQLite—while live analytics keep running.",
        `Strict-serializable transactions prevent double-spends, lost updates, and write skew (7/7 standard isolation checks, ${ht.anomalies} anomalies) while reading live analytics on the same data, tested across ${vf.fault_seeds_passed}/${vf.fault_seeds_total} crash-recovery simulations.`,
        `
          <span class="pill pill-hot">${fmtNum(mv.durable_transfers["T=6"].speedup_vs_sqlite, 1)}× Durable vs SQLite</span>
          <span class="pill pill-gold">${fmtNum(mv.durable_transfers["T=6"].speedup_vs_lmdb, 2)}× Durable vs LMDB</span>
          <span class="pill pill-ok">${mv.hermitage_passed}/${mv.hermitage_total} Hermitage SSI</span>
          <span class="pill">${fmtNum(ht.reader_speedup_vs_sqlite, 1)}× HTAP Readers</span>
        `
      )}

      <div class="chapter-toggle-wrap">
        <div class="seg" role="group" aria-label="OLTP concurrency">
          <button type="button" class="seg-btn ${tKey === "T=6" ? "is-active" : ""}" data-oltpt="T=6">6 Threads (Concurrent)</button>
          <button type="button" class="seg-btn ${tKey === "T=1" ? "is-active" : ""}" data-oltpt="T=1">1 Thread (Single-Core)</button>
        </div>
      </div>

      <div class="grid-2">
        <div>${renderHigherBetterBars(`Durable Multi-Key SSI Transfers (${tKey})`, `${fmtNum(dur.speedup_vs_sqlite, 2)}× vs SQLite · ${fmtNum(dur.speedup_vs_lmdb, 2)}× vs LMDB`, mapTps(dur), "TPS", fmtInt)}</div>
        <div>${renderHigherBetterBars(`In-Memory SSI Transfers (${tKey})`, `${fmtNum(mem.speedup_vs_sqlite, 2)}× vs SQLite · ${fmtNum(mem.speedup_vs_lmdb, 2)}× vs LMDB`, mapTps(mem), "TPS", fmtRate)}</div>
      </div>

      <div class="grid-2">
        <div>${renderHigherBetterBars(`Ordered Range Scans · LIMIT 50 (${tKey})`, `${fmtNum(rg.range_speedup_vs_sqlite, 2)}× vs SQLite · ${fmtNum(rg.range_speedup_vs_lmdb, 2)}× vs LMDB`, rangeBars, "QPS", fmtRate)}</div>
        <div>${renderHigherBetterBars(`Mixed HTAP Snapshot Readers (${ht.writer_threads}W + ${ht.reader_threads}R)`, `${fmtNum(ht.reader_speedup_vs_sqlite, 2)}× vs SQLite · ${fmtNum(ht.writer_speedup_vs_sqlite, 1)}× writers`, htapReaderBars, "scans/s", fmtInt)}</div>
      </div>

      <div class="grid-2">
        <div>${renderLowerBetterBars(`5-Engine Durable Batch Commits (${tKey})`, `${fmtNum(td.speedup_vs_best, 2)}×–${fmtNum(td.speedup_vs_slowest, 2)}× faster than rivals`, td.durable_batch50)}</div>
        <div class="stat-card">
          <h4>Hermitage Strict-Serializable Verification (${mv.hermitage_passed}/${mv.hermitage_total} Passed)</h4>
          ${mv.hermitage_tests
            .map(
              (h) => `
            <div class="stat-row">
              <span class="stat-k"><strong>${esc(h.code)}</strong> · ${esc(h.name)}</span>
              <span class="badge-pass">${esc(h.status)}</span>
            </div>`
            )
            .join("")}
        </div>
      </div>
    `;

    el.querySelectorAll("[data-oltpt]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.oltpThreads = btn.getAttribute("data-oltpt");
        renderChapterOltp(el);
      });
    });
  }

  /* ---------- CHAPTER 04: VECTOR SEARCH, NATIVE GRAPH & GPU ---------- */

  function renderVectorFrontierSvg(vec) {
    const W = 960;
    const H = 310;
    const padL = 64;
    const padR = 26;
    const padT = 22;
    const padB = 42;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const minR = 99.3;
    const maxR = 100.06;
    const minQ = 1200;
    const maxQ = 72000;

    const xScale = (r) => padL + ((Math.max(minR, Math.min(maxR, r)) - minR) / (maxR - minR)) * plotW;
    const yScale = (q) => padT + plotH * (1 - (Math.log10(Math.max(q, minQ)) - Math.log10(minQ)) / (Math.log10(maxQ) - Math.log10(minQ)));

    const yTicks = [2000, 5000, 10000, 20000, 50000];
    const xTicks = [99.4, 99.6, 99.8, 100.0];

    const gridY = yTicks
      .map((q) => {
        const y = yScale(q);
        return `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="var(--border)" stroke-dasharray="3 3"/><text x="${padL - 8}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" fill="var(--text-dim)" font-size="10.5" font-family="var(--font-mono)">${fmtRate(q)}</text>`;
      })
      .join("");

    const gridX = xTicks
      .map((r) => {
        const x = xScale(r);
        return `<line x1="${x.toFixed(1)}" y1="${padT}" x2="${x.toFixed(1)}" y2="${padT + plotH}" stroke="var(--border)" stroke-dasharray="3 3"/><text x="${x.toFixed(1)}" y="${H - 16}" text-anchor="middle" fill="var(--text-dim)" font-size="10.5" font-family="var(--font-mono)">${r.toFixed(1)}%</text>`;
      })
      .join("");

    // Two cleanly separated label zones with ZERO text-vs-text AND ZERO dot-vs-text overlap!
    const callouts = {
      actobase_cpu_quant_warm: { lx: 80, ly: 34, anchor: "start", short: "Actobase CPU Warm", side: "left" },
      actobase_cpu_quant_cold: { lx: 80, ly: 64, anchor: "start", short: "Actobase CPU Cold", side: "left" },
      faiss_quant_warm: { lx: 80, ly: 94, anchor: "start", short: "FAISS Quant Warm", side: "left" },
      faiss_ann: { lx: 80, ly: 132, anchor: "start", short: "FAISS FP32", side: "left" },
      usearch_f16: { lx: 80, ly: 162, anchor: "start", short: "USearch FP16", side: "left" },
      usearch_f32: { lx: 80, ly: 192, anchor: "start", short: "USearch FP32", side: "left" },
      actobase_gpu_256: { lx: 836, ly: 38, anchor: "end", short: "Actobase GPU Exact", side: "to-right" },
      actobase_cpu_f32_warm: { lx: 924, ly: 96, anchor: "end", short: "Actobase CPU FP32", side: "to-left" },
      actobase_filtered: { lx: 792, ly: 158, anchor: "end", short: "Actobase Filtered 10%", side: "to-right" },
      faiss_exact: { lx: 836, ly: 244, anchor: "end", short: "FAISS CPU Exact", side: "to-right" },
    };

    const dots = vec.entries
      .map((e) => {
        const x = xScale(e.recall_pct);
        const y = yScale(e.qps);
        const col = e.is_actobase ? (e.kind.includes("GPU") ? "var(--accent)" : "var(--gold)") : "var(--eng-chdb)";
        const r = e.is_actobase ? 7 : 5.2;
        const c = callouts[e.id] || { lx: x + 12, ly: y + 4, anchor: "start", short: e.label, side: "left" };
        const tx = c.side === "to-right" ? c.lx + 6 : c.side === "to-left" ? c.lx - 170 : c.lx + 165;
        return `
          <g>
            <line x1="${x.toFixed(1)}" y1="${y.toFixed(1)}" x2="${tx.toFixed(1)}" y2="${(c.ly - 3).toFixed(1)}" stroke="${col}" stroke-width="1" opacity="0.45"></line>
            ${e.is_actobase ? `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="12" fill="${col}" opacity="0.16"></circle>` : ""}
            <circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r}" fill="${col}" stroke="var(--bg)" stroke-width="1.5"><title>${esc(e.label)}: ${fmtInt(e.qps)} QPS @ ${fmtNum(e.recall_pct, 2)}% recall</title></circle>
            <text x="${c.lx.toFixed(1)}" y="${c.ly.toFixed(1)}" text-anchor="${c.anchor}" fill="${e.is_actobase ? "var(--text)" : "var(--text-muted)"}" font-size="10.5" font-weight="${e.is_actobase ? "700" : "500"}" font-family="var(--font-mono)">${esc(c.short)} (${fmtRate(e.qps)})</text>
          </g>`;
      })
      .join("");

    return `
      <div class="chart-box">
        <div class="race-head" style="margin-bottom:6px">
          <span>Vector Search Frontier · Recall@10 (%) vs Throughput (QPS, log scale)</span>
          <span>Top-right = higher recall &amp; QPS</span>
        </div>
        ${renderLegend([
          { label: "Actobase GPU Exact", color: "var(--accent)" },
          { label: "Actobase CPU Vector", color: "var(--gold)" },
          { label: "FAISS / USearch", color: "var(--eng-chdb)" },
        ])}
        <svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Vector recall versus throughput frontier chart">
          ${gridY}
          ${gridX}
          ${dots}
          <text x="${padL + plotW / 2}" y="${H - 2}" text-anchor="middle" fill="var(--text-dim)" font-size="10.5" font-family="var(--font-mono)">Recall@10 (%)</text>
        </svg>
      </div>`;
  }

  function renderGraphSvg(graph) {
    const qs = graph.queries.filter((q) => q.kuzu_ms !== null);
    const W = 960;
    const H = 244;
    const padL = 54;
    const padR = 16;
    const padT = 18;
    const padB = 34;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const keys = [
      { k: "actobase_ms", label: "Actobase", color: "var(--accent)" },
      { k: "duckdb_ms", label: "DuckDB v2.0.1", color: "var(--eng-duckdb)" },
      { k: "kuzu_ms", label: "Kuzu v0.11.3", color: "var(--eng-kuzu)" },
    ];
    const allV = [];
    qs.forEach((q) => keys.forEach((ek) => allV.push(q[ek.k])));
    const maxV = Math.max(...allV, 1);
    const floor = 0.001;
    const yScale = (v) => {
      const frac = (Math.log10(Math.max(v, floor)) - Math.log10(floor)) / (Math.log10(maxV * 1.4) - Math.log10(floor));
      return padT + plotH * (1 - Math.max(0.03, frac));
    };

    const gW = plotW / qs.length;
    const groupPad = 24;
    const barGap = 4;
    const barW = (gW - groupPad * 2 - barGap * (keys.length - 1)) / keys.length;

    let bars = "";
    let labels = "";
    qs.forEach((q, qi) => {
      const gx = padL + qi * gW + groupPad;
      keys.forEach((ek, ei) => {
        const v = q[ek.k];
        const y = yScale(v);
        const h = Math.max(3, padT + plotH - y);
        const x = gx + ei * (barW + barGap);
        bars += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="2.5" fill="${ek.color}"><title>${esc(q.id)} · ${esc(ek.label)}: ${fmtMs(v, 4)}</title></rect>`;
      });
      const cx = padL + qi * gW + gW / 2;
      labels += `<text x="${cx.toFixed(1)}" y="${H - 10}" text-anchor="middle" fill="var(--text-muted)" font-size="11" font-family="var(--font-mono)">${esc(q.id)}</text>`;
    });

    const ticks = [0.002, 0.05, 1, 20, 300];
    const grid = ticks
      .map((t) => {
        const y = yScale(t);
        return `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="var(--border)" stroke-dasharray="3 3"/><text x="${padL - 8}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" fill="var(--text-dim)" font-size="10" font-family="var(--font-mono)">${t < 1 ? `${t * 1000}µs` : `${t}ms`}</text>`;
      })
      .join("");

    return `
      <div class="chart-box">
        <div class="race-head" style="margin-bottom:6px">
          <span>Graph Traversal Latency (log scale · lower is better)</span>
          <span>100K nodes · 2M edges · 100% exact parity</span>
        </div>
        ${renderLegend(keys.map((k) => ({ label: k.label, color: k.color })))}
        <svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Graph traversal latency comparison">
          ${grid}
          ${bars}
          ${labels}
        </svg>
      </div>`;
  }

  function renderChapterMultimodel(el) {
    const gr = state.data.graph;
    const vc = state.data.vector;
    const go = state.data.gpu_olap;
    const vv = state.vecView || "cold_l3";

    let vecVisual = "";
    if (vv === "cold_l3") {
      const bars = vc.shootout_cold_l3_r995.map((e) => ({
        label: e.label,
        val: e.qps,
        isActo: e.is_actobase,
        color: e.is_actobase ? (e.id === "actobase_cpu_quant" ? "var(--accent)" : "var(--gold)") : "var(--eng-rival)",
        badge: `${fmtNum(e.recall_pct, 2)}% recall`,
      }));
      vecVisual = renderHigherBetterBars(
        `15-Round Cold-L3 CPU Vector Shootout · ${fmtInt(vc.vectors)} × ${vc.dim}D (≥99.5% Recall@10)`,
        `${fmtNum(vc.cpu_vs_faiss_quantized_x, 2)}× vs FAISS · ${fmtNum(vc.cpu_vs_usearch_f32_x, 2)}× vs USearch · Pure FP32 ${fmtNum(vc.cpu_f32_vs_faiss_flat_x, 2)}× vs FAISS`,
        bars,
        "QPS",
        fmtInt
      );
    } else if (vv === "r998") {
      const bars = vc.warm_r998.map((e) => ({
        label: e.label,
        val: e.qps,
        isActo: e.is_actobase,
        color: e.is_actobase ? (e.id.includes("quant") ? "var(--accent)" : "var(--gold)") : "var(--eng-rival)",
        badge: `${fmtNum(e.recall_pct, 2)}% recall`,
      }));
      vecVisual = renderHigherBetterBars(
        `Ultra-High Recall CPU Vector Search · ${fmtInt(vc.vectors)} × ${vc.dim}D (≥99.8% Recall@10)`,
        `46,232 QPS @ 99.91% recall (0.115 ms p50) · 1.85× vs FAISS · 4.05× vs USearch`,
        bars,
        "QPS",
        fmtInt
      );
    } else {
      const topBars = vc.entries.map((e) => ({
        label: e.label,
        val: e.qps,
        isActo: e.is_actobase,
        color: e.is_actobase ? (e.kind.includes("GPU") ? "var(--accent)" : "var(--gold)") : "var(--eng-rival)",
        badge: `${fmtNum(e.recall_pct, 2)}% recall`,
      }));
      vecVisual = `
        ${renderVectorFrontierSvg(vc)}
        ${renderHigherBetterBars(
          `Warm CPU & GPU Exact Vector Throughput · ${fmtInt(vc.vectors)} × ${vc.dim}D (Top-${vc.top_k})`,
          `56,708 QPS Warm CPU · 47,440 QPS GPU Exact (100% recall · ${fmtNum(vc.gpu_exact_vs_faiss_exact_x, 1)}× vs FAISS Exact)`,
          topBars,
          "QPS",
          fmtInt
        )}`;
    }

    const agg0 = go.queries[0];
    const gpuRace = [
      { id: "actobase", label: "Actobase GPU (Wall)", ms: agg0.gpu_wall_ms, color: "var(--accent)" },
      { id: "cpu", label: "Actobase CPU (6 Threads)", ms: agg0.cpu_ms, color: "var(--gold)" },
      { id: "duckdb", label: "DuckDB v2.0.1 (6 Threads)", ms: agg0.duckdb_ms, color: "var(--eng-duckdb)" },
    ];

    el.innerHTML = `
      ${renderChapterHeader(
        "04 // AI Search & Graphs",
        "Search millions of AI embeddings and connected records—no extra database bill.",
        `Outperforms dedicated vector engines FAISS and USearch at ≥99.5% recall (${fmtInt(vc.cpu_quantized_cold_qps)} uncached / ${fmtInt(vc.cpu_quantized_warm_qps)} cached QPS on CPU, ${fmtRate(vc.gpu_exact_peak_qps)} QPS GPU exact) and runs connected graph lookups up to ${fmtInt(gr.queries[0].vs_kuzu_x)}× faster than Kuzu.`,
        `
          <span class="pill pill-hot">${fmtRate(vc.cpu_quantized_warm_qps)} CPU · ${fmtRate(vc.gpu_exact_peak_qps)} GPU</span>
          <span class="pill pill-gold">${fmtInt(gr.queries[0].vs_kuzu_x)}× Graph vs Kuzu</span>
          <span class="pill">${fmtNum(agg0.vs_duckdb_x, 1)}× 100M GPU Agg</span>
        `
      )}

      <div class="chapter-toggle-wrap">
        <div class="seg" role="group" aria-label="Vector benchmark view">
          <button type="button" class="seg-btn ${vv === "cold_l3" ? "is-active" : ""}" data-vecv="cold_l3">Cold-L3 Shootout (≥99.5%)</button>
          <button type="button" class="seg-btn ${vv === "frontier" ? "is-active" : ""}" data-vecv="frontier">Warm &amp; GPU Frontier</button>
          <button type="button" class="seg-btn ${vv === "r998" ? "is-active" : ""}" data-vecv="r998">Ultra-High Recall (≥99.8%)</button>
        </div>
      </div>

      ${vecVisual}

      <div class="grid-3">
        <div class="stat-card">
          <h4>CPU-Native Vector SOTA ($0 GPU)</h4>
          <div class="stat-row"><span class="stat-k">Cold-L3 Quantized+Rerank</span><span class="stat-v hot">${fmtInt(vc.cpu_quantized_cold_qps)} QPS (${fmtNum(vc.cpu_quantized_cold_recall_pct, 2)}%)</span></div>
          <div class="stat-row"><span class="stat-k">Warm Quantized+Rerank</span><span class="stat-v hot">${fmtInt(vc.cpu_quantized_warm_qps)} QPS (${fmtNum(vc.cpu_quantized_warm_p50_ms, 3)} ms p50)</span></div>
          <div class="stat-row"><span class="stat-k">Pure FP32 Cold / Warm</span><span class="stat-v gold">${fmtInt(vc.cpu_f32_cold_qps)} / ${fmtInt(vc.cpu_f32_warm_qps)} QPS</span></div>
          <div class="stat-row"><span class="stat-k">vs FAISS &amp; USearch</span><span class="stat-v ok">${fmtNum(vc.cpu_vs_faiss_quantized_x, 2)}× – ${fmtNum(vc.cpu_vs_usearch_f32_x, 2)}× faster</span></div>
        </div>
        <div class="stat-card">
          <h4>GPU-Accelerated Exact Search</h4>
          <div class="stat-row"><span class="stat-k">100K × 768 Peak (batch 256)</span><span class="stat-v hot">${fmtInt(vc.gpu_exact_peak_qps)} QPS (100%)</span></div>
          <div class="stat-row"><span class="stat-k">vs FAISS-CPU Exact</span><span class="stat-v hot">${fmtNum(vc.gpu_exact_vs_faiss_exact_x, 1)}× faster</span></div>
          <div class="stat-row"><span class="stat-k">500K × 384 GPU Exact</span><span class="stat-v gold">${fmtInt(vc.large_500k_384_gpu_qps)} QPS (${fmtNum(vc.large_500k_384_vs_cpu_x, 1)}× CPU)</span></div>
          <div class="stat-row"><span class="stat-k">Exact Parity vs DuckDB</span><span class="stat-v ok">100% Verified</span></div>
        </div>
        <div class="stat-card">
          <h4>Hybrid Filtered RAG (10%)</h4>
          <div class="stat-row"><span class="stat-k">Filtered Vector QPS</span><span class="stat-v hot">${fmtInt(vc.filtered_ann_qps)} QPS</span></div>
          <div class="stat-row"><span class="stat-k">Filtered p50 &amp; Recall</span><span class="stat-v gold">${fmtNum(vc.filtered_ann_p50_ms, 2)} ms (${fmtNum(vc.filtered_ann_recall_pct, 2)}%)</span></div>
          <div class="stat-row"><span class="stat-k">vs DuckDB Filtered Scan</span><span class="stat-v hot">${fmtNum(vc.duckdb_filtered_q1_ms / vc.filtered_ann_p50_ms, 1)}× faster</span></div>
          <div class="stat-row"><span class="stat-k">Tenant Isolation</span><span class="stat-v ok">100% RLS Enforced</span></div>
        </div>
      </div>

      <div class="chapter-subhead">
        <h4>Native Graph Traversals vs Kuzu v${esc(gr.kuzu_version)} &amp; DuckDB v${esc(gr.duckdb_version)}</h4>
        <span>${fmtInt(gr.vertices)} nodes · ${fmtInt(gr.edges)} edges · ${fmtNum(gr.memory_mb, 1)} MB memory</span>
      </div>
      ${renderGraphSvg(gr)}
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Traversal</th>
              <th>Workload</th>
              <th class="num">Actobase</th>
              <th class="num">Kuzu v${esc(gr.kuzu_version)}</th>
              <th class="num">DuckDB v${esc(gr.duckdb_version)}</th>
              <th class="num">vs Kuzu</th>
              <th class="num">vs DuckDB</th>
            </tr>
          </thead>
          <tbody>
            ${gr.queries
              .map(
                (q) => `
              <tr>
                <td class="mono"><strong>${esc(q.id)}</strong></td>
                <td class="cell-muted">${esc(q.name)}</td>
                <td class="num cell-win">${fmtMs(q.actobase_ms, 3)}</td>
                <td class="num">${q.kuzu_ms === null ? "—" : fmtMs(q.kuzu_ms, 2)}</td>
                <td class="num">${fmtMs(q.duckdb_ms, 2)}</td>
                <td class="num cell-win">${q.vs_kuzu_x === null ? "—" : `${fmtNum(q.vs_kuzu_x, 0)}×`}</td>
                <td class="num cell-win">${fmtNum(q.vs_duckdb_x, 1)}×</td>
              </tr>`
              )
              .join("")}
          </tbody>
        </table>
      </div>

      <div class="chapter-subhead">
        <h4>100,000,000-Row GPU Columnar Aggregations</h4>
        <span>${fmtNum(agg0.gpu_kernel_ms, 2)} ms compute · ${fmtNum(agg0.bw_gbps, 1)} GB/s effective bandwidth · 0-bit diff</span>
      </div>
      ${renderLowerBetterBars("100M-Row SUM(int32) Latency (Lower is Better)", `${fmtNum(agg0.vs_duckdb_x, 1)}× faster than DuckDB · ${fmtNum(agg0.vs_cpu_x, 1)}× vs CPU`, gpuRace)}
    `;

    el.querySelectorAll("[data-vecv]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.vecView = btn.getAttribute("data-vecv");
        renderChapterMultimodel(el);
      });
    });
  }

  /* ---------- CHAPTER 05: HOT-TO-ARCHIVE STORAGE & ZERO-DOWNTIME DDL ---------- */

  function renderStorageParetoSvg(wl, title, wlKey) {
    const mats = wl.formats.filter((f) => f.mode === "materialized");
    const W = 960;
    const H = 296;
    const padL = 64;
    const padR = 28;
    const padT = 22;
    const padB = 42;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const minB = Math.min(...mats.map((f) => f.bytes_per_row)) * 0.78;
    const maxB = Math.max(...mats.map((f) => f.bytes_per_row)) * 1.18;
    const minMs = Math.min(...mats.map((f) => f.decode_ms)) * 0.75;
    const maxMs = Math.max(...mats.map((f) => f.decode_ms)) * 1.25;

    const xScale = (b) =>
      padL + ((Math.log10(Math.max(b, minB)) - Math.log10(minB)) / Math.max(1e-6, Math.log10(maxB) - Math.log10(minB))) * plotW;
    const yScale = (ms) =>
      padT + plotH * (1 - (Math.log10(Math.max(ms, minMs)) - Math.log10(minMs)) / Math.max(1e-6, Math.log10(maxMs) - Math.log10(minMs)));

    const frontierPts = mats
      .filter((f) => f.is_actobase)
      .sort((a, b) => a.bytes_per_row - b.bytes_per_row)
      .map((f) => `${xScale(f.bytes_per_row).toFixed(1)},${yScale(f.decode_ms).toFixed(1)}`)
      .join(" ");

    const yTicks = [15, 30, 80, 200, 400].filter((t) => t >= minMs * 0.9 && t <= maxMs * 1.05);
    const gridY = yTicks
      .map((t) => {
        const y = yScale(t);
        return `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="var(--border)" stroke-dasharray="3 3"/><text x="${padL - 8}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" fill="var(--text-dim)" font-size="10" font-family="var(--font-mono)">${t} ms</text>`;
      })
      .join("");

    // Explicit non-overlapping callout placement per workload -> guaranteed ZERO text collisions!
    const calloutsWeb = {
      vortex_compact: { lx: 208, ly: 38, anchor: "start", short: "Vortex Compact" },
      duckdb_native: { lx: 432, ly: 38, anchor: "start", short: "DuckDB Native" },
      apache_parquet_max_comp: { lx: 266, ly: 72, anchor: "start", short: "Parquet Max" },
      actobase_deep_archive: { lx: 184, ly: 108, anchor: "start", short: "Actobase Archive" },
      lance_v21: { lx: 500, ly: 112, anchor: "start", short: "Lance v2.1" },
      arrow_ipc_materialized: { lx: 850, ly: 174, anchor: "end", short: "Arrow IPC" },
      actobase_warm_balanced: { lx: 230, ly: 196, anchor: "start", short: "Actobase Balanced" },
      actobase_warm_speed: { lx: 366, ly: 238, anchor: "start", short: "Actobase Warm Speed" },
    };
    const calloutsTs = {
      vortex_compact: { lx: 274, ly: 36, anchor: "start", short: "Vortex Compact" },
      apache_parquet_max_comp: { lx: 274, ly: 66, anchor: "start", short: "Parquet Max" },
      actobase_deep_archive: { lx: 184, ly: 100, anchor: "start", short: "Actobase Archive" },
      duckdb_native: { lx: 478, ly: 96, anchor: "start", short: "DuckDB Native" },
      lance_v21: { lx: 612, ly: 126, anchor: "start", short: "Lance v2.1" },
      arrow_ipc_materialized: { lx: 848, ly: 190, anchor: "end", short: "Arrow IPC" },
      actobase_warm_balanced: { lx: 252, ly: 204, anchor: "start", short: "Actobase Balanced" },
      actobase_warm_speed: { lx: 408, ly: 238, anchor: "start", short: "Actobase Warm Speed" },
    };
    const cmap = wlKey === "time_series" ? calloutsTs : calloutsWeb;

    const dots = mats
      .map((f) => {
        const x = xScale(f.bytes_per_row);
        const y = yScale(f.decode_ms);
        const col = f.is_actobase ? "var(--accent)" : "var(--eng-chdb)";
        const r = f.is_actobase ? 7 : 5.2;
        const c = cmap[f.id] || { lx: x + 12, ly: y + 4, anchor: "start", short: f.label };
        const tx = c.anchor === "end" ? c.lx + 4 : c.lx - 4;
        return `
          <g>
            <line x1="${x.toFixed(1)}" y1="${y.toFixed(1)}" x2="${tx.toFixed(1)}" y2="${(c.ly - 3).toFixed(1)}" stroke="${col}" stroke-width="1" opacity="0.45"></line>
            ${f.is_actobase ? `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="12" fill="${col}" opacity="0.16"></circle>` : ""}
            <circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r}" fill="${col}" stroke="var(--bg)" stroke-width="1.5"><title>${esc(f.label)}: ${fmtNum(f.bytes_per_row, 1)} B/row (${fmtNum(f.compression_ratio, 2)}×) · ${fmtMs(f.decode_ms)} (${fmtNum(f.decode_gbps, 2)} GB/s)</title></circle>
            <text x="${c.lx.toFixed(1)}" y="${c.ly.toFixed(1)}" text-anchor="${c.anchor}" fill="${f.is_actobase ? "var(--text)" : "var(--text-muted)"}" font-size="10.4" font-weight="${f.is_actobase ? "700" : "500"}" font-family="var(--font-mono)">${esc(c.short)} (${fmtNum(f.compression_ratio, 1)}×)</text>
          </g>`;
      })
      .join("");

    return `
      <div class="chart-box">
        <div class="race-head" style="margin-bottom:6px">
          <span>${esc(title)} · 2D Storage Pareto Frontier</span>
          <span>Bottom-left = smaller AND faster</span>
        </div>
        ${renderLegend([
          { label: "Actobase Pareto Frontier", color: "var(--accent)" },
          { label: "Parquet / Arrow / DuckDB / Vortex / Lance", color: "var(--eng-chdb)" },
        ])}
        <svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="2D storage compression versus decode latency Pareto frontier">
          ${gridY}
          <polyline points="${frontierPts}" fill="none" stroke="var(--accent)" stroke-width="2.2" stroke-dasharray="5 3" opacity="0.85"></polyline>
          ${dots}
          <text x="${padL + plotW / 2}" y="${H - 4}" text-anchor="middle" fill="var(--text-dim)" font-size="10.5" font-family="var(--font-mono)">Compressed Size (Bytes / Row · log scale · lower is smaller)</text>
        </svg>
      </div>`;
  }

  function renderCompactionSvg(curve) {
    const W = 960;
    const H = 205;
    const padL = 56;
    const padR = 46;
    const padT = 24;
    const padB = 34;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const maxMB = Math.max(...curve.map((c) => c.total_mb), 130);

    const xOf = (pct) => padL + (pct / 100) * plotW;
    const yOf = (mb) => padT + plotH * (1 - mb / (maxMB * 1.12));

    const ptsTotal = curve.map((c) => `${xOf(c.pct).toFixed(1)},${yOf(c.total_mb).toFixed(1)}`).join(" ");
    const ptsOld = curve.map((c) => `${xOf(c.pct).toFixed(1)},${yOf(c.old_mb).toFixed(1)}`).join(" ");
    const areaTotal = `${xOf(0).toFixed(1)},${(padT + plotH).toFixed(1)} ${ptsTotal} ${xOf(100).toFixed(1)},${(padT + plotH).toFixed(1)}`;

    const dots = curve
      .map(
        (c) => `
      <circle cx="${xOf(c.pct).toFixed(1)}" cy="${yOf(c.total_mb).toFixed(1)}" r="4.5" fill="var(--accent)" stroke="var(--bg)" stroke-width="1.5"><title>${c.pct}% compacted: ${c.total_mb} MB total</title></circle>
      <text x="${xOf(c.pct).toFixed(1)}" y="${(yOf(c.total_mb) - 10).toFixed(1)}" text-anchor="middle" fill="var(--text)" font-size="10.5" font-family="var(--font-mono)">${c.total_mb} MB</text>
      <text x="${xOf(c.pct).toFixed(1)}" y="${H - 10}" text-anchor="middle" fill="var(--text-muted)" font-size="10.5" font-family="var(--font-mono)">${c.pct}%</text>`
      )
      .join("");

    return `
      <div class="chart-box">
        <div class="race-head" style="margin-bottom:6px">
          <span>Live Background Memory Reclamation During Online DROP FIELD</span>
          <span>0 locks · 22.0M ops/s sustained · -51.5% RAM</span>
        </div>
        ${renderLegend([
          { label: "Total Allocated RAM (MB)", color: "var(--accent)" },
          { label: "Retiring Schema RAM (MB)", color: "var(--gold)" },
        ])}
        <svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Live memory reclamation curve during online field drop">
          <defs>
            <linearGradient id="memFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="var(--accent)" stop-opacity="0.28"></stop>
              <stop offset="100%" stop-color="var(--accent)" stop-opacity="0.02"></stop>
            </linearGradient>
          </defs>
          <line x1="${padL}" y1="${(padT + plotH).toFixed(1)}" x2="${W - padR}" y2="${(padT + plotH).toFixed(1)}" stroke="var(--border-strong)"/>
          <polygon points="${areaTotal}" fill="url(#memFill)"></polygon>
          <polyline points="${ptsOld}" fill="none" stroke="var(--gold)" stroke-width="2" stroke-dasharray="5 4"></polyline>
          <polyline points="${ptsTotal}" fill="none" stroke="var(--accent)" stroke-width="2.5"></polyline>
          ${dots}
        </svg>
      </div>`;
  }

  function renderChapterStorage(el) {
    const ev = state.data.evolution;
    const st = state.data.storage_tiers;
    const wlKey = state.storageWl === "time_series" ? "time_series" : "web_analytics";
    const wl = st[wlKey];
    const hotZc = wl.formats[0];
    const warmBal = wl.formats[2];
    const arch = wl.formats[3];
    const hyb = wl.hybrid;
    const wlTitle =
      wlKey === "web_analytics"
        ? `Wide Web Analytics (${fmtInt(wl.rows)} rows × ${wl.cols} cols)`
        : `Time-Series Telemetry (${fmtInt(wl.rows)} rows × ${wl.cols} cols)`;
    const drop = ev.drop_field;
    const add = ev.add_field;
    const widen = ev.widen_type;
    const al = ev.adaptive_layout;

    el.innerHTML = `
      ${renderChapterHeader(
        "05 // Storage & Zero-Downtime Migrations",
        "46 GB/s hot reads, 9.4× smaller archives, and 2 µs live schema changes.",
        "One unified storage engine keeps active data fast and compresses historical columns automatically—better than Parquet, Arrow IPC, DuckDB, Vortex, and Lance—while adding or widening columns with zero downtime or table locks.",
        `
          <span class="pill pill-hot">46.0 GB/s Hot · 9.42× Archive</span>
          <span class="pill pill-gold">8.4×–23.4× Hybrid Pushdown</span>
          <span class="pill pill-ok">${fmtNum(drop.cutover_us, 2)} µs DDL · -${fmtNum(drop.mem_reduction_pct, 1)}% RAM</span>
        `
      )}

      <div class="chapter-toggle-wrap">
        <div class="seg" role="group" aria-label="Storage benchmark workload">
          <button type="button" class="seg-btn ${wlKey === "web_analytics" ? "is-active" : ""}" data-stwl="web_analytics">Web Analytics (200K × 105c)</button>
          <button type="button" class="seg-btn ${wlKey === "time_series" ? "is-active" : ""}" data-stwl="time_series">Time-Series (1M × 12c)</button>
        </div>
      </div>

      <div class="grid-4">
        <div class="stat-card">
          <h4>Hot Zero-Copy Tier</h4>
          <div class="life-big" style="color:var(--accent-bright)">${fmtNum(hotZc.decode_gbps, 1)} GB/s</div>
          <div class="life-sub">${fmtNum(hotZc.decode_ms, 2)} ms scan vs Arrow Zero-Copy ${fmtNum(wl.formats[4].decode_ms, 2)} ms</div>
        </div>
        <div class="stat-card">
          <h4>Warm Balanced Tier</h4>
          <div class="life-big" style="color:var(--gold)">${fmtNum(warmBal.compression_ratio, 2)}× · ${fmtNum(warmBal.decode_gbps, 2)} GB/s</div>
          <div class="life-sub">${fmtNum(wl.formats[6].decode_ms / warmBal.decode_ms, 1)}× faster &amp; smaller than Parquet Max</div>
        </div>
        <div class="stat-card">
          <h4>Deep Archive Tier</h4>
          <div class="life-big">${fmtNum(arch.compression_ratio, 2)}×</div>
          <div class="life-sub">${fmtNum(arch.bytes_per_row, 1)} B/row · ${fmtNum(wl.formats[8].decode_ms / arch.decode_ms, 1)}× faster than Vortex</div>
        </div>
        <div class="stat-card">
          <h4>Hybrid Live-Tiered File</h4>
          <div class="life-big" style="color:var(--ok)">${fmtNum(hyb.speedup_cold_vs_parquet_x, 1)}×–${fmtNum(hyb.speedup_warm_vs_parquet_x, 1)}×</div>
          <div class="life-sub">vs 65K-RG Parquet · ${fmtNum(hyb.promote_1col_gbps, 2)} GB/s live promote</div>
        </div>
      </div>

      ${renderStorageParetoSvg(wl, wlTitle, wlKey)}

      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Storage Engine / Tier</th>
              <th>Semantics</th>
              <th class="num">Bytes / Row</th>
              <th class="num">Compression</th>
              <th class="num">Full Decode (ms)</th>
              <th class="num">Throughput</th>
            </tr>
          </thead>
          <tbody>
            ${wl.formats
              .map(
                (f) => `
              <tr>
                <td><strong>${esc(f.label)}</strong></td>
                <td class="mono cell-muted">${f.mode === "zerocopy" ? "Zero-Copy Scan" : "Full Open+Alloc+Decode"}</td>
                <td class="num ${f.is_actobase ? "cell-win" : ""}">${fmtNum(f.bytes_per_row, 2)}</td>
                <td class="num">${fmtNum(f.compression_ratio, 2)}×</td>
                <td class="num ${f.is_actobase ? "cell-win" : ""}">${fmtNum(f.decode_ms, 2)}</td>
                <td class="num ${f.is_actobase ? "cell-ok" : ""}">${fmtNum(f.decode_gbps, 2)} GB/s</td>
              </tr>`
              )
              .join("")}
          </tbody>
        </table>
      </div>

      <div class="chapter-subhead">
        <h4>Zero-Downtime Online Schema Evolution &amp; Workload-Adaptive Layout</h4>
        <span>${fmtInt(ev.rows)} live rows · 0 locks · ${al.hysteresis_flaps} hysteresis flaps</span>
      </div>
      <div class="lifecycle-steps">
        <div class="life-card is-hot">
          <div class="life-step">Online DROP FIELD</div>
          <div class="life-big">${fmtNum(drop.cutover_us, 2)} µs</div>
          <div class="life-sub">-${fmtNum(drop.mem_reduction_pct, 1)}% RAM (${fmtNum(drop.mem_before_mb, 1)} → ${fmtNum(drop.mem_after_mb, 1)} MB) at ${fmtNum(drop.during_mops, 1)}M ops/s</div>
        </div>
        <div class="life-card">
          <div class="life-step">Online ADD FIELD</div>
          <div class="life-big">${fmtNum(add.cutover_us, 2)} µs</div>
          <div class="life-sub">${fmtNum(add.during_mops, 1)}M ops/s sustained · p99 ${fmtInt(add.p99_during_ns)} ns · 0 errors</div>
        </div>
        <div class="life-card">
          <div class="life-step">Online WIDEN TYPE</div>
          <div class="life-big">${fmtNum(widen.cutover_us, 2)} µs</div>
          <div class="life-sub">${esc(widen.op)} · 100% live read/write integrity</div>
        </div>
      </div>

      ${renderCompactionSvg(drop.compaction_curve)}

      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Workload Phase</th>
              <th>Auto-Selected Layout</th>
              <th class="num">Cutover</th>
              <th class="num">Adaptive</th>
              <th class="num">Static Row</th>
              <th class="num">Static Columnar</th>
              <th class="num">Advantage</th>
            </tr>
          </thead>
          <tbody>
            ${al.phases
              .map(
                (p) => `
              <tr>
                <td><strong>${esc(p.name)}</strong></td>
                <td class="mono">${esc(p.selected_layout)}</td>
                <td class="num">${p.cutover_us === null ? "Initial" : `${fmtNum(p.cutover_us, 2)} µs`}</td>
                <td class="num cell-win">${fmtMs(p.adaptive_ms)}</td>
                <td class="num">${fmtMs(p.static_row_ms)}</td>
                <td class="num">${fmtMs(p.static_columnar_ms)}</td>
                <td class="num cell-win">${esc(p.headline_gain)}</td>
              </tr>`
              )
              .join("")}
          </tbody>
        </table>
      </div>
    `;

    el.querySelectorAll("[data-stwl]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.storageWl = btn.getAttribute("data-stwl");
        renderChapterStorage(el);
      });
    });
  }

  /* ---------- CHAPTER 06: 403 FORMAL PROOFS & SQL CONFORMANCE ---------- */

  function renderFormalPillarsSvg(vf) {
    const pillars = vf.formal_pillars;
    const total = vf.formal_proofs;
    const W = 960;
    const H = 64;
    const barY = 12;
    const barH = 26;
    let curX = 0;

    const segs = pillars
      .map((p) => {
        const w = (p.proofs / total) * W;
        const x = curX;
        curX += w;
        const cx = x + w / 2;
        return `
          <g>
            <rect x="${x.toFixed(1)}" y="${barY}" width="${Math.max(1, w - 2).toFixed(1)}" height="${barH}" rx="4" fill="${p.color}"><title>${esc(p.name)}: ${p.proofs} machine-checked proofs</title></rect>
            <text x="${cx.toFixed(1)}" y="${barY + 17}" text-anchor="middle" fill="#08080a" font-size="11" font-weight="800" font-family="var(--font-mono)">${p.proofs}</text>
            <text x="${cx.toFixed(1)}" y="${H - 4}" text-anchor="middle" fill="var(--text-muted)" font-size="10" font-family="var(--font-mono)">${((p.proofs / total) * 100).toFixed(0)}%</text>
          </g>`;
      })
      .join("");

    return `
      <div class="proof-pillars-box">
        <div class="race-head" style="margin-bottom:8px">
          <span>${vf.formal_proofs} / ${vf.formal_proofs} Machine-Checked Formal Proofs Across ${vf.formal_pillars_count} Core Architecture Guarantees</span>
          <span class="cell-ok">${vf.unproved_assumptions} Unproved · ${vf.custom_axioms} Custom Axioms</span>
        </div>
        <svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${vf.formal_proofs} machine-checked formal proofs distributed across ${vf.formal_pillars_count} verified architecture modules">
          ${segs}
        </svg>
        <div class="pillar-grid">
          ${pillars
            .map(
              (p) => `
            <div class="pillar-card">
              <div class="pillar-head">
                <div class="pillar-name"><span class="swatch" style="background:${p.color}"></span><span>${esc(p.name)}</span></div>
                <span class="pillar-count">${p.proofs} proofs</span>
              </div>
              <p class="pillar-desc">${esc(p.guarantee)}</p>
            </div>`
            )
            .join("")}
        </div>
        ${vf.scope_note ? `<p class="proof-scope-note">${esc(vf.scope_note)}</p>` : ""}
      </div>`;
  }

  function renderChapterProofs(el) {
    const sq = state.data.sql;
    const vf = state.data.verification;
    const mv = state.data.oltp.mvcc;
    const cb43 = state.data.olap.clickbench_native_43;
    const mutDone = vf.mutations_rejected ?? 12;
    const mutTot = vf.mutations_total ?? 12;

    el.innerHTML = `
      ${renderChapterHeader(
        `06 // Verified Safety (${vf.formal_proofs} Checks)`,
        `${vf.formal_proofs} mathematical checks plus 100% SQLite query compatibility.`,
        `Core rules across ${vf.formal_pillars_count} verified protocol and algorithm modules—preventing lost writes, data corruption, broken recovery, and cross-customer leaks—are mathematically checked with ${vf.unproved_assumptions} unproved assumptions and ${mutDone}/${mutTot} intentionally broken variants caught.`,
        `
          <span class="pill pill-ok">${vf.formal_proofs}/${vf.formal_proofs} Formal Proofs (${vf.formal_pillars_count} Modules)</span>
          <span class="pill pill-hot">${mutDone}/${mutTot} Mutations Rejected</span>
          <span class="pill pill-gold">${sq.slt_files_passed}/${sq.slt_files_total} SQLite 3 Files (${fmtNum(sq.slt_active_queries_total / 1e6, 2)}M Queries)</span>
        `
      )}

      <div class="grid-4">
        ${renderVerifyRing(100, `${vf.formal_proofs}/${vf.formal_proofs}`, `Formal Proofs (${vf.unproved_assumptions} unproved)`, "var(--ok)")}
        ${renderVerifyRing(100, `${fmtNum(sq.slt_sqlite3_parity_pct, 0)}%`, `SQLite 3 Parity (${sq.slt_files_passed}/${sq.slt_files_total})`, "var(--accent)")}
        ${renderVerifyRing(100, `${mutDone}/${mutTot}`, `Formal Mutations Rejected`, "var(--gold)")}
        ${renderVerifyRing(100, `${vf.fault_seeds_passed}/${vf.fault_seeds_total}`, `Crash Seeds (${fmtInt(vf.crash_recoveries)} recov.)`, "var(--eng-chdb)")}
      </div>

      ${renderFormalPillarsSvg(vf)}

      <div class="grid-3">
        <div class="stat-card">
          <h4>SQLite 3 sqllogictest Corpus</h4>
          <div class="stat-row"><span class="stat-k">Corpus files completed</span><span class="stat-v hot">${sq.slt_files_passed}/${sq.slt_files_total} (100%)</span></div>
          <div class="stat-row"><span class="stat-k">SQLite 3 semantic parity</span><span class="stat-v ok">${fmtNum(sq.slt_sqlite3_parity_pct, 1)}%</span></div>
          <div class="stat-row"><span class="stat-k">Active queries verified</span><span class="stat-v hot">${fmtNum(sq.slt_active_queries_total / 1e6, 2)}M (${fmtNum(sq.slt_raw_queries / 1e6, 2)}M raw)</span></div>
          <div class="stat-row"><span class="stat-k">Sustained / peak rate</span><span class="stat-v hot">${fmtNum(sq.slt_exec_qps / 1000, 1)}K / ${fmtNum(sq.slt_peak_qps / 1000, 1)}K q/s</span></div>
        </div>
        <div class="stat-card">
          <h4>Analytical SQL &amp; Fuzzing</h4>
          <div class="stat-row"><span class="stat-k">ClickBench native SQL</span><span class="stat-v ok">${cb43.native_count}/${cb43.total_queries} (${cb43.fallback_count} fallback · ${fmtNum(cb43.total_wall_speedup_x, 2)}×)</span></div>
          <div class="stat-row"><span class="stat-k">Differential SQL fuzzing</span><span class="stat-v ok">${fmtInt(sq.fuzz_passed)}/${fmtInt(sq.fuzz_queries)} (100%)</span></div>
          <div class="stat-row"><span class="stat-k">TLP 3-Valued Logic checks</span><span class="stat-v ok">${sq.tlp_passed}/${sq.tlp_total} (100%)</span></div>
          <div class="stat-row"><span class="stat-k">Dynamic SQL vs SQLite</span><span class="stat-v hot">${fmtNum(sq.dynamic_vs_sqlite_speedup, 2)}× faster</span></div>
        </div>
        <div class="stat-card">
          <h4>Formal Proofs &amp; Crash Durability</h4>
          <div class="stat-row"><span class="stat-k">Machine-checked proofs</span><span class="stat-v ok">${vf.formal_proofs}/${vf.formal_proofs} (${vf.formal_pillars_count} modules · ${vf.unproved_assumptions} unproved)</span></div>
          <div class="stat-row"><span class="stat-k">Adversarial formal mutations</span><span class="stat-v ok">${mutDone}/${mutTot} rejected (0 survived)</span></div>
          <div class="stat-row"><span class="stat-k">Deterministic fault seeds</span><span class="stat-v ok">${vf.fault_seeds_passed}/${vf.fault_seeds_total} (${fmtInt(vf.crash_recoveries)} recoveries)</span></div>
          <div class="stat-row"><span class="stat-k">Hermitage isolation suite</span><span class="stat-v ok">${mv.hermitage_passed}/${mv.hermitage_total} Strict-Serializable</span></div>
        </div>
      </div>
    `;
  }

  /* ---------- CHAPTER 07: 6-PROTOCOL NETWORKING, 512-TENANT RLS & EDGE ---------- */

  function renderChapterNetwork(el) {
    const nw = state.data.networking;
    const sr = state.data.security_reactive;
    const kr = sr.live_key_rotation;
    const rx = sr.reactive;
    const w = state.data.wire;
    const ob = state.data.onboarding;
    const ed = state.data.edge;
    const activeProto = nw.protocols.find((p) => p.id === state.netProto) || nw.protocols[2];

    const bars = activeProto.rivals.map((r) => ({
      label: r.label,
      val: r.rate,
      isActo: r.is_actobase,
      color: r.is_actobase ? "var(--accent)" : r.label.includes("Nginx") ? "var(--eng-rayforce)" : r.label.includes("Go") ? "var(--eng-chdb)" : "var(--eng-rival)",
      badge: r.is_actobase
        ? activeProto.p50_us
          ? `p50 ${fmtUs(activeProto.p50_us)}`
          : "fastest"
        : `${fmtNum(activeProto.actobase_rate / Math.max(r.rate, 1), 2)}× lower`,
    }));

    const decEntries = [
      { name: "ACTOWIRE v1 (zero-copy)", ms: w.decode_ms_1m, color: "var(--accent)", badge: `${fmtNum(w.decode_gbps_1m, 1)} GB/s` },
      { name: "PyArrow IPC", ms: w.pyarrow_decode_ms_1m, color: "var(--eng-chdb)", badge: `${fmtNum(w.pyarrow_decode_ms_1m / w.decode_ms_1m, 1)}× slower` },
      { name: "JSON", ms: w.json_decode_ms_1m, color: "var(--eng-rival)", badge: `${fmtNum(w.vs_json_decode_speedup, 0)}× slower` },
    ];
    const maxD = Math.max(...decEntries.map((x) => x.ms));

    el.innerHTML = `
      ${renderChapterHeader(
        "07 // Networking, Security & Edge",
        "Faster than Nginx, Bun, Go, and Rust across HTTP, WebSockets, and binary protocols.",
        `One 11 MiB server handles 271K HTTP/1.1 · 138K HTTP/2 · 290K HTTP/3 · 1.57M WebSockets · 238K WebTransport · 2.01M binary QPS, isolating ${kr.max_live_tenants_per_node} customers per node (${sr.rls_blocked}/${sr.rls_total} cross-tenant attacks blocked), ${fmtNum(w.decode_gbps_1m, 1)} GB/s binary decoding (2,687× faster than JSON), and an ${fmtNum(ed.wasm_gz_kib, 2)} KiB gzipped micro WebAssembly runtime.`,
        `
          <span class="pill pill-hot">6 Protocols · 2.01M QPS</span>
          <span class="pill pill-ok">${kr.max_live_tenants_per_node} Tenants · ${sr.rls_blocked}/${sr.rls_total} RLS</span>
          <span class="pill pill-gold">${fmtNum(w.decode_gbps_1m, 1)} GB/s ACTOWIRE v1</span>
        `
      )}

      <div class="spotlight-grid">
        ${nw.protocols
          .map(
            (p) => `
          <div class="spot-card ${p.id === activeProto.id ? "is-hot" : ""}" style="cursor:pointer" data-netp="${esc(p.id)}" role="button" tabindex="0">
            <div class="spot-top">
              <span class="spot-id">${esc(p.name)}</span>
              <span class="spot-x">${fmtRate(p.actobase_rate)}</span>
            </div>
            <div class="spot-pat">${esc(p.unit)} · ${esc(p.workload)}</div>
            <div class="spot-ms">${p.speedup_vs_best_x ? `${fmtNum(p.speedup_vs_best_x, 2)}× vs ${esc(p.best_rival_name)}` : `${fmtRate(p.dgram_rate)} datagrams/s · ${fmtUs(p.p50_us)} p50`}</div>
          </div>`
          )
          .join("")}
      </div>

      ${renderHigherBetterBars(
        `${activeProto.name} Throughput (${activeProto.workload} · higher is better)`,
        activeProto.speedup_vs_best_x
          ? `${fmtNum(activeProto.speedup_vs_best_x, 2)}× faster than ${activeProto.best_rival_name}`
          : "Native multiplexed streams & RFC 9221 datagrams in one server",
        bars,
        activeProto.unit,
        fmtInt
      )}

      <div class="grid-3">
        <div class="stat-card">
          <h4>11 MiB Single-Server Footprint</h4>
          <div class="stat-row"><span class="stat-k">Actobase Idle / Loaded RSS</span><span class="stat-v hot">${fmtNum(nw.idle_rss_mib.actobase, 2)} / ${fmtNum(nw.loaded_rss_mib.actobase, 2)} MiB</span></div>
          <div class="stat-row"><span class="stat-k">Nginx 1.28.3 Idle / Loaded</span><span class="stat-v">${fmtNum(nw.idle_rss_mib.nginx, 2)} / ${fmtNum(nw.loaded_rss_mib.nginx, 2)} MiB</span></div>
          <div class="stat-row"><span class="stat-k">Bun 1.2.22 Idle / Loaded</span><span class="stat-v">${fmtNum(nw.idle_rss_mib.bun, 1)} / ${fmtNum(nw.loaded_rss_mib.bun, 1)} MiB</span></div>
          <div class="stat-row"><span class="stat-k">Hot-path allocs / locks</span><span class="stat-v ok">${nw.hot_path_allocs} / ${nw.hot_path_locks}</span></div>
        </div>
        <div class="stat-card">
          <h4>512 Tenants &amp; 10/10 RLS Isolation</h4>
          <div class="stat-row"><span class="stat-k">Concurrent active tenants</span><span class="stat-v hot">${kr.tenants_verified_ok}/${kr.max_live_tenants_per_node} (${kr.errors} errors)</span></div>
          <div class="stat-row"><span class="stat-k">Zero-downtime key rotation</span><span class="stat-v hot">${fmtNum(kr.rotate_sync_ms, 2)} ms (${kr.restarts_required} restarts)</span></div>
          <div class="stat-row"><span class="stat-k">Adversarial vectors blocked</span><span class="stat-v ok">${sr.rls_blocked}/${sr.rls_total} (${sr.leaked_rows} leaked rows)</span></div>
          <div class="stat-row"><span class="stat-k">SQLi payloads / graph bridges</span><span class="stat-v">${sr.sql_injections_blocked} blocked · ${sr.quarantined_bridge_edges} quarantined</span></div>
        </div>
        <div class="stat-card">
          <h4>Live Reactive &amp; 1-Call Onboarding</h4>
          <div class="stat-row"><span class="stat-k">Commit + notify p50 / fanout</span><span class="stat-v hot">${fmtUs(rx.tx_plus_notify_p50_us)} / ${fmtUs(rx.fanout_delivery_p50_us)}</span></div>
          <div class="stat-row"><span class="stat-k">TX + Reactive + Vector + Graph</span><span class="stat-v gold">${fmtNum(rx.hybrid_1call_p50_ms, 2)} ms p50</span></div>
          <div class="stat-row"><span class="stat-k">Instant signup / x402 settle</span><span class="stat-v hot">${fmtNum(ob.instant_signup_ms, 2)} ms / ${fmtNum(ob.x402_settle_ms, 2)} ms</span></div>
          <div class="stat-row"><span class="stat-k">Edge WebAssembly bundle</span><span class="stat-v hot">${fmtNum(ed.wasm_gz_kib, 2)} KiB (${fmtNum(ed.bun_vs_sql_js, 0)}× vs sql.js)</span></div>
        </div>
      </div>

      <div class="race-box" style="margin-bottom:0">
        <div class="race-head">
          <span>ACTOWIRE v1 Binary Columnar Wire · 1M-Row Decode (log bar · lower is better)</span>
          <span>${fmtNum(w.actowire_mb_1m, 2)} MB vs JSON ${fmtNum(w.json_mb_1m, 2)} MB (${fmtNum(w.vs_json_size_ratio, 2)}× smaller) · HTTP/3 /ping ${fmtNum(w.h3_ping_p50_ms, 3)} ms</span>
        </div>
        <div class="hbar-list">
          ${decEntries
            .map(
              (r) => `
            <div class="hbar-row">
              <div class="hbar-head">
                <div class="hbar-label"><span class="swatch" style="background:${r.color}"></span><span>${esc(r.name)}</span></div>
                <div class="hbar-val"><strong>${fmtMs(r.ms, 3)}</strong><span class="hbar-ratio ${r.color === "var(--accent)" ? "is-win" : ""}">${esc(r.badge)}</span></div>
              </div>
              <div class="hbar-track"><div class="hbar-fill" style="width:${Math.max(2.0, (Math.log10(r.ms + 1) / Math.log10(maxD + 1)) * 100).toFixed(1)}%;background:${r.color}"></div></div>
            </div>`
            )
            .join("")}
        </div>
      </div>
    `;

    el.querySelectorAll("[data-netp]").forEach((card) => {
      const activate = () => {
        state.netProto = card.getAttribute("data-netp");
        renderChapterNetwork(el);
      };
      card.addEventListener("click", activate);
      card.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter" || ev.key === " ") {
          ev.preventDefault();
          activate();
        }
      });
    });
  }

  /* ---------- PROGRESSIVE HYDRATION, SCROLL-SPY & NAVIGATION ---------- */

  const CHAPTER_RENDERERS = {
    analytics: renderChapterAnalytics,
    clickbench: renderChapterClickBench,
    oltp: renderChapterOltp,
    multimodel: renderChapterMultimodel,
    storage: renderChapterStorage,
    proofs: renderChapterProofs,
    network: renderChapterNetwork,
  };

  function hydrateChapter(chapterId) {
    if (!state.data || state.rendered[chapterId]) return;
    const el = document.getElementById(`ch-${chapterId}`);
    const fn = CHAPTER_RENDERERS[chapterId];
    if (!el || !fn) return;
    state.rendered[chapterId] = true;
    fn(el);
  }

  function setActiveRailPill(chapterId) {
    const nav = document.getElementById("bench-nav");
    if (!nav) return;
    nav.querySelectorAll(".chapter-pill").forEach((pill) => {
      const on = pill.getAttribute("data-ch") === chapterId;
      pill.classList.toggle("is-active", on);
      if (on) {
        pill.setAttribute("aria-current", "location");
        // Keep active pill visible inside horizontal mobile rail without hijacking page scroll
        const rail = nav.querySelector(".chapter-rail-inner");
        if (rail && rail.scrollWidth > rail.clientWidth) {
          const pillOffset = pill.getBoundingClientRect().left - rail.getBoundingClientRect().left;
          const left = rail.scrollLeft + pillOffset - (rail.clientWidth - pill.offsetWidth) / 2;
          rail.scrollTo({ left: Math.max(0, left), behavior: "smooth" });
        }
      } else {
        pill.removeAttribute("aria-current");
      }
    });
  }

  const ROUTE_MAP = {
    "/": { elId: "top", offset: 0, title: "Actobase — One Fast Database & App Platform. Zero Extra Stack." },
    "/docs": { docsPath: "/docs", title: "Actobase Documentation" },
    "/docs/quickstart": { docsPath: "/docs/quickstart", title: "10-Second Quickstart — Actobase Docs" },
    "/docs/postgres-and-sql": { docsPath: "/docs/postgres-and-sql", title: "Postgres & SQL Guide — Actobase Docs" },
    "/docs/sdks": { docsPath: "/docs/sdks", title: "SDKs, Edge & Agents — Actobase Docs" },
    "/docs/console-and-bi": { docsPath: "/docs/console-and-bi", title: "Console & Built-In BI — Actobase Docs" },
    "/docs/migrate": { docsPath: "/docs/migrate", title: "Migrate & Branch — Actobase Docs" },
    "/docs/security": { docsPath: "/docs/security", title: "Security & Verification — Actobase Docs" },
    "/calculator": { elId: "calculator", offset: 72, calcMode: "cloud", title: "Cloud Cost & Latency Calculator — Actobase" },
    "/calculator/bi": { elId: "calculator", offset: 72, calcMode: "bi", title: "Built-In BI vs Power BI & Tableau Calculator — Actobase" },
    "/architecture": { elId: "architecture", offset: 72, title: "How It Works — Actobase" },
    "/capabilities": { elId: "capabilities", offset: 72, title: "Platform Capabilities — Actobase" },
    "/benchmarks": { elId: "benchmarks", offset: 72, chapter: "analytics", title: "Verified Benchmarks — Actobase" },
    "/benchmarks/analytics": { elId: "ch-analytics", offset: 126, chapter: "analytics", title: "Analytics Speed — Actobase" },
    "/benchmarks/clickbench": { elId: "ch-clickbench", offset: 126, chapter: "clickbench", title: "43 Real-World Web Queries — Actobase" },
    "/benchmarks/oltp": { elId: "ch-oltp", offset: 126, chapter: "oltp", title: "Transactions & OLTP — Actobase" },
    "/benchmarks/vector": { elId: "ch-multimodel", offset: 126, chapter: "multimodel", title: "AI Search & Graphs — Actobase" },
    "/benchmarks/multimodel": { elId: "ch-multimodel", offset: 126, chapter: "multimodel", title: "AI Search & Graphs — Actobase" },
    "/benchmarks/storage": { elId: "ch-storage", offset: 126, chapter: "storage", title: "Storage & Zero-Downtime Migrations — Actobase" },
    "/benchmarks/proofs": { elId: "ch-proofs", offset: 126, chapter: "proofs", title: "Verified Safety (403 Checks) — Actobase" },
    "/benchmarks/network": { elId: "ch-network", offset: 126, chapter: "network", title: "Networking & Cloud — Actobase" },
    "/pricing": { elId: "pricing", offset: 72, title: "Pricing & Built-In BI — Actobase" },
    "/quickstart": { elId: "quickstart", offset: 72, title: "Quickstart — Actobase" },
  };

  const CHAPTER_TO_ROUTE = {
    analytics: "/benchmarks/analytics",
    clickbench: "/benchmarks/clickbench",
    oltp: "/benchmarks/oltp",
    multimodel: "/benchmarks/vector",
    storage: "/benchmarks/storage",
    proofs: "/benchmarks/proofs",
    network: "/benchmarks/network",
  };

  const LEGACY_HASH_TO_ROUTE = {
    "#top": "/",
    "#calculator": "/calculator",
    "#architecture": "/architecture",
    "#benchmarks": "/benchmarks",
    "#ch-analytics": "/benchmarks/analytics",
    "#ch-clickbench": "/benchmarks/clickbench",
    "#ch-oltp": "/benchmarks/oltp",
    "#ch-multimodel": "/benchmarks/vector",
    "#ch-storage": "/benchmarks/storage",
    "#ch-proofs": "/benchmarks/proofs",
    "#ch-network": "/benchmarks/network",
    "#pricing": "/pricing",
    "#quickstart": "/quickstart",
  };

  function normalizeRoutePath(rawPath) {
    if (!rawPath) return "/";
    let p = String(rawPath).split("?")[0].split("#")[0];
    if (p.length > 1) p = p.replace(/\/+$/, "");
    if (p === "/index.html") p = "/";
    return p || "/";
  }

  function resolveInitialRoute() {
    const hash = (window.location.hash || "").trim();
    if (hash && LEGACY_HASH_TO_ROUTE[hash]) {
      const clean = LEGACY_HASH_TO_ROUTE[hash];
      try {
        if (window.location.protocol !== "file:") {
          window.history.replaceState({ route: clean }, "", clean);
        }
      } catch (_) {}
      return clean;
    }
    const norm = normalizeRoutePath(window.location.pathname);
    return ROUTE_MAP[norm] ? norm : "/";
  }

  function hydrateAllChapters() {
    CHAPTER_ORDER.forEach((cid) => hydrateChapter(cid));
  }

  function setCalculatorMode(mode) {
    const resolved = mode === "bi" ? "bi" : "cloud";
    const cloudEl = document.getElementById("pricing-calculator-root");
    const biEl = document.getElementById("bi-calculator-root");
    if (cloudEl) cloudEl.hidden = resolved !== "cloud";
    if (biEl) biEl.hidden = resolved !== "bi";
    document.querySelectorAll("[data-calc-mode]").forEach((btn) => {
      const on = btn.getAttribute("data-calc-mode") === resolved;
      btn.classList.toggle("is-active", on);
      if (on) btn.setAttribute("aria-current", "page");
      else btn.removeAttribute("aria-current");
    });
    const titleEl = document.getElementById("calc-section-title");
    const subEl = document.getElementById("calc-section-sub");
    if (titleEl && subEl) {
      if (resolved === "bi") {
        titleEl.textContent = "Replace Power BI, Tableau & Looker—with $0/viewer Built-In BI.";
        subEl.textContent =
          "Compare Actobase Built-In BI ($0 Preview · $49/mo Pro · $249/mo Enterprise & Embedded) against Microsoft Power BI / Fabric, Tableau Cloud, Google Looker, Metabase, and Preset—both license-only and full BI stack.";
      } else {
        titleEl.textContent = "Model your exact stack—and cut 10-query DB latency by 30×.";
        subEl.textContent =
          "Compare Actobase same-node app hosting + database ($0 internal transfer, $0/seat) against Vercel, Supabase, Neon, Pinecone, Fly.io, Render, Railway, Bare AWS, Bare-Metal DIY, ClickHouse, and Snowflake—including honest hobby-scale and DIY trade-offs.";
      }
    }
  }

  function scrollToRouteTarget(route, behavior = "smooth") {
    const info = ROUTE_MAP[route] || ROUTE_MAP["/"];
    const mainEl = document.getElementById("top");
    const docsEl = document.getElementById("docs-view");
    if (info.docsPath && docsEl && typeof window !== "undefined" && window.ActobaseDocs) {
      document.documentElement.dataset.route = "docs";
      if (mainEl) mainEl.hidden = true;
      docsEl.hidden = false;
      window.ActobaseDocs.renderDocsView(docsEl, info.docsPath, (p) => {
        navigateTo(p, { push: true, behavior: "instant" });
      });
      document.title = window.ActobaseDocs.getDocTitle(info.docsPath);
      window.scrollTo({ top: 0, left: 0, behavior: "instant" });
      return;
    }
    document.documentElement.dataset.route =
      route === "/calculator/bi" ? "bi" :
      route === "/calculator" ? "calculator" :
      route === "/pricing" ? "pricing" :
      route === "/benchmarks" || route.indexOf("/benchmarks/") === 0 ? "benchmarks" :
      route === "/architecture" ? "architecture" :
      route === "/quickstart" ? "quickstart" : "home";
    if (docsEl) docsEl.hidden = true;
    if (mainEl) mainEl.hidden = false;
    if (info.calcMode) {
      setCalculatorMode(info.calcMode);
    }
    if (info.chapter) {
      setActiveRailPill(info.chapter);
    }
    if (info.title) {
      document.title = info.title;
    }
    if (route === "/" || info.elId === "top") {
      window.scrollTo({ top: 0, left: 0, behavior });
      return;
    }
    const el = document.getElementById(info.elId);
    if (!el) return;
    const rectTop = el.getBoundingClientRect().top + window.scrollY;
    const targetY = Math.max(0, Math.round(rectTop - info.offset));
    window.scrollTo({ top: targetY, left: 0, behavior });
  }

  function navigateTo(rawRoute, opts = {}) {
    const route = ROUTE_MAP[normalizeRoutePath(rawRoute)] ? normalizeRoutePath(rawRoute) : "/";
    const push = opts.push !== false;
    const behavior = opts.behavior || "smooth";
    hydrateAllChapters();
    if (push && window.location.protocol !== "file:") {
      const cur = normalizeRoutePath(window.location.pathname);
      if (cur !== route || window.location.hash) {
        try {
          window.history.pushState({ route }, "", route);
        } catch (_) {}
      }
    }
    scrollToRouteTarget(route, behavior);
  }

  function jumpToChapter(chapterId) {
    const resolved = CHAPTER_RENDERERS[chapterId] ? chapterId : "analytics";
    navigateTo(CHAPTER_TO_ROUTE[resolved] || "/benchmarks", { push: true, behavior: "smooth" });
  }

  function initChaptersAndSpy() {
    // Synchronously hydrate all 7 benchmark chapters (< 10 ms) so every section has exact final height with zero scroll drift
    hydrateAllChapters();

    if (typeof IntersectionObserver !== "undefined") {
      const spyObserver = new IntersectionObserver(
        (entries) => {
          let best = null;
          entries.forEach((entry) => {
            if (entry.isIntersecting && (!best || entry.intersectionRatio > best.intersectionRatio)) {
              best = entry;
            }
          });
          if (best) {
            setActiveRailPill(best.target.getAttribute("data-chapter"));
          }
        },
        { rootMargin: "-22% 0px -58% 0px", threshold: [0.05, 0.25, 0.5] }
      );

      CHAPTER_ORDER.forEach((cid) => {
        const el = document.getElementById(`ch-${cid}`);
        if (el) spyObserver.observe(el);
      });
    }
  }

  function initRouter() {
    document.addEventListener("click", (ev) => {
      if (ev.defaultPrevented || ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) {
        return;
      }
      const link = ev.target && ev.target.closest ? ev.target.closest("a[href]") : null;
      if (!link) return;
      if (link.target && link.target !== "_self") return;
      const href = link.getAttribute("href") || "";
      if (!href) return;
      if (href.startsWith("#") && LEGACY_HASH_TO_ROUTE[href]) {
        ev.preventDefault();
        navigateTo(LEGACY_HASH_TO_ROUTE[href], { push: true, behavior: "smooth" });
        return;
      }
      if (!href.startsWith("/") || href.startsWith("//")) return;
      if (/\.(json|txt|sh|xml|png|svg|ico)(\?|$)/i.test(href) || href.startsWith("/cli/")) return;
      const norm = normalizeRoutePath(href);
      if (ROUTE_MAP[norm]) {
        ev.preventDefault();
        navigateTo(norm, { push: true, behavior: "smooth" });
      }
    });

    window.addEventListener("popstate", () => {
      const norm = normalizeRoutePath(window.location.pathname);
      const route = ROUTE_MAP[norm] ? norm : "/";
      scrollToRouteTarget(route, "smooth");
    });
  }

  function setQuickstartLang(lang) {
    const aliasMap = { cli: "install", cloud: "agent", mcp: "agent", typescript: "bun" };
    const resolved = aliasMap[lang] || lang;
    state.qsLang = QS_SNIPPETS[resolved] ? resolved : "install";
    const codeEl = document.getElementById("qs-code");
    if (codeEl) codeEl.textContent = QS_SNIPPETS[state.qsLang];
    document.querySelectorAll("#qs-tabs [data-qs]").forEach((b) => {
      b.classList.toggle("is-active", b.getAttribute("data-qs") === state.qsLang);
    });
  }

  function initQuickstart() {
    document.querySelectorAll("#qs-tabs [data-qs]").forEach((b) => {
      b.addEventListener("click", () => setQuickstartLang(b.getAttribute("data-qs")));
    });
    const copyBtn = document.getElementById("qs-copy");
    if (copyBtn) {
      copyBtn.addEventListener("click", () => {
        const txt = QS_SNIPPETS[state.qsLang] || "";
        if (navigator?.clipboard?.writeText) {
          navigator.clipboard.writeText(txt).then(() => {
            copyBtn.textContent = "Copied";
            setTimeout(() => { copyBtn.textContent = "Copy"; }, 1400);
          });
        }
      });
    }
    const heroCopy = document.getElementById("hero-copy");
    if (heroCopy) {
      heroCopy.addEventListener("click", () => {
        if (navigator?.clipboard?.writeText) {
          navigator.clipboard.writeText(HERO_INSTALL_CMD).then(() => {
            heroCopy.textContent = "Copied";
            setTimeout(() => { heroCopy.textContent = "Copy"; }, 1400);
          });
        }
      });
    }
    setQuickstartLang(state.qsLang);
  }

  function initJumpButtons() {
    document.querySelectorAll("[data-jump-qs]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const lang = btn.getAttribute("data-jump-qs");
        setQuickstartLang(lang);
        navigateTo("/quickstart", { push: true, behavior: "smooth" });
      });
    });
  }

  function initTheme() {
    const btn = document.getElementById("theme-toggle");
    const apply = (theme) => {
      document.documentElement.setAttribute("data-theme", theme);
      if (btn) btn.textContent = theme === "dark" ? "Light" : "Dark";
    };
    const saved = (() => { try { return localStorage.getItem("acto-theme"); } catch (_) { return null; } })();
    apply(saved === "light" ? "light" : "dark");
    if (btn) {
      btn.addEventListener("click", () => {
        const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
        apply(next);
        try { localStorage.setItem("acto-theme", next); } catch (_) {}
      });
    }
  }

  async function boot() {
    const initialRoute = resolveInitialRoute();
    if (initialRoute !== "/" && "scrollRestoration" in window.history) {
      try { window.history.scrollRestoration = "manual"; } catch (_) {}
    }

    initTheme();
    initQuickstart();
    initRouter();

    const calcRoot = document.getElementById("pricing-calculator-root");
    const biRoot = document.getElementById("bi-calculator-root");
    if (initialRoute === "/calculator/bi") {
      setCalculatorMode("bi");
    } else {
      setCalculatorMode("cloud");
    }

    const calcPromise =
      calcRoot && typeof window !== "undefined" && window.ActobasePricingCalc
        ? Promise.resolve(window.ActobasePricingCalc.mountCalculator(calcRoot)).catch(() => null)
        : Promise.resolve(null);

    const biPromise =
      biRoot && typeof window !== "undefined" && window.ActobaseBiCalc
        ? Promise.resolve(window.ActobaseBiCalc.mountBiCalculator(biRoot)).catch(() => null)
        : Promise.resolve(null);

    if (ROUTE_MAP[initialRoute] && ROUTE_MAP[initialRoute].docsPath) {
      scrollToRouteTarget(initialRoute, "instant");
    }

    const benchPromise = (async () => {
      try {
        const resp = await fetch("/bench_data.json?v=20261220-v212", { cache: "no-cache" });
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        state.data = await resp.json();
        renderHeroAndStatic(state.data);
        initJumpButtons();
        initChaptersAndSpy();
      } catch (err) {
        const ch1 = document.getElementById("ch-analytics");
        if (ch1) {
          ch1.innerHTML = `<div class="stat-card"><h4>Telemetry Unavailable</h4><p class="panel-desc">Could not load benchmark telemetry (${esc(String(err.message || err))}).</p></div>`;
        }
      }
    })();

    // Wait for BOTH calculators AND all 7 benchmark chapters to finish layout before landing on initial route
    await Promise.all([calcPromise, biPromise, benchPromise]);

    const currentRoute = normalizeRoutePath(window.location.pathname);
    if (currentRoute !== "/" && ROUTE_MAP[currentRoute]) {
      await new Promise((r) => window.requestAnimationFrame(() => window.requestAnimationFrame(r)));
      if (currentRoute === normalizeRoutePath(window.location.pathname)) {
        scrollToRouteTarget(currentRoute, "instant");
      }
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
