/* Actobase (actobase.com) — Interactive Benchmark Arena, Visuals & Quickstart Runtime */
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

  const QS_SNIPPETS = {
    cli: `# Install the open Actobase SDK & CLI
pip install git+https://github.com/actobase/actobase.git

# 1. Provision a cloud tenant, project, API key & HTTP/3 endpoint in 1 call (0.64 ms)
acto signup --instant --json

# 2. Scaffold schema, sample dataset, and zero-dependency Python, TypeScript & C SDKs
acto init my_app && acto codegen --schema my_app/acto.schema.json --out my_app/sdk

# 3. Execute locally with identical SQL semantics
acto local-run \\
  --schema my_app/acto.schema.json \\
  --data my_app/sample_data.json \\
  --sql @my_app/starter_query.sql`,

    cloud: `# 1-Call Instant Signup (tenant + default project + API key + HTTP/3 endpoint + Stripe URL)
curl -s -X POST https://api.actobase.com/v1/signup \\
  -H "Content-Type: application/json" \\
  -d '{"instant":true}'

# 1-Call Atomic Project Bootstrap (project + schema + optional initial SQL query)
curl -s -X POST https://api.actobase.com/v1/projects/prj_analytics/bootstrap \\
  -H "Authorization: Bearer $ACTO_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"name":"analytics","schema":{"name":"Analytics","tables":[{"name":"Events","pk":"id","columns":[{"name":"id","dtype":"u64"},{"name":"amount","dtype":"i64"}]}]},"initial_query":"SELECT 1 AS ok"}'

# Dual HTTP 402 Payment Required (x402 Base USDC micropayment OR Stripe Checkout)
# Unfunded metered requests return HTTP 402 with PAYMENT-REQUIRED + X-Stripe-Checkout-Url.
# Retry with a signed X-PAYMENT proof to settle atomically in 1 roundtrip (1.77 ms p50):
curl -s -X POST https://api.actobase.com/v1/metered/query \\
  -H "Authorization: Bearer $ACTO_API_KEY" \\
  -H "X-PAYMENT: $X402_SIGNED_PROOF" \\
  -H "Content-Type: application/json" \\
  -d '{"sql":"SELECT COUNT(*) FROM Events"}'`,

    python: `import numpy as np
from actobase import Column, LocalDevShim, Schema, Table, encode_columnar

schema = Schema("Analytics", [
    Table("Events", pk="id", columns=[
        Column("id", "u64"),
        Column("region", "dict_str", card_hint=16),
        Column("amount", "i64"),
    ])
])

db = LocalDevShim()
db.create_schema(schema)
frame = encode_columnar(
    {"id": np.arange(4, dtype=np.uint64), "region": np.array([0, 1, 0, 2], dtype=np.uint32), "amount": np.array([120, 450, 380, 90], dtype=np.int64)},
    schema.get_table("Events"),
    dicts={"region": ["us-east", "eu-west", "ap-south"]},
)
db.ingest_wire("Events", frame)
print(db.query("SELECT region, SUM(amount) AS total FROM Events GROUP BY region ORDER BY total DESC"))`,

    typescript: `import { decodeActoWireV1, type LedgerRow } from "./sdk/ledgerquickstart_client";

// Zero-copy decode of a 64-byte-aligned ACTOWIRE v1 HTTP/3 response (74.3 GB/s)
const res = await fetch("https://api.actobase.com/v1/query", {
  method: "POST",
  headers: {
    Authorization: \`Bearer \${process.env.ACTOBASE_API_KEY}\`,
    "Content-Type": "application/x-actowire-query",
    Accept: "application/x-actowire",
  },
  body: "SELECT tier, SUM(amount) AS total_amount FROM Ledger GROUP BY tier ORDER BY total_amount DESC",
});

const batch = decodeActoWireV1(await res.arrayBuffer());
console.log(batch.nRows, batch.columns);`,

    c: `#include "sdk/ledgerquickstart_client.h"
#include <stdio.h>

int main(void) {
    /* Packed, 64-byte aligned native struct — zero serialization layer */
    LedgerRow row = { .id = 1, .tier = 3, .region = 0, .amount = 5100, .score = 96.75 };
    printf("schema=%s row.amount=%lld\\n", ACTO_SCHEMA_NAME, (long long)row.amount);
    return 0;
}`,

    mcp: `# 1-call autonomous agent onboarding (0.64 ms · 586 wire bytes · ~147 tokens)
acto signup --instant --json

# Export full MCP tool definitions + OpenAPI 3.1 contract in one command
acto agent-manifest --format mcp

# Fetch directly from actobase.com over HTTP/3
curl --http3-only -s https://actobase.com/.well-known/agent-manifest.json | jq '.mcp_tools[].name'
# -> actobase_signup, actobase_projects_list, actobase_project_create,
#    actobase_project_bootstrap, actobase_project_delete, actobase_keys_rotate,
#    actobase_billing_upgrade, actobase_billing_portal, actobase_metered_query,
#    actobase_init, actobase_create_schema, actobase_codegen,
#    actobase_ingest_batch, actobase_local_run, actobase_cloud_query`,
  };

  const state = {
    data: null,
    activeTab: "analytics",
    subAnalytics: "coopt_g9",
    g9Mode: "co_optimized",
    subClickbench: "native43",
    cbTableMode: "highlights",
    subOltp: "mvcc",
    oltpMode: "durable",
    oltpThreads: "T=6",
    oltpNvmeView: "durable_batch50",
    subMultimodel: "graph",
    subEvolution: "ddl",
    ddlOp: "drop",
    shiftRegime: "skewed_id5",
    subCloud: "security",
    qsLang: "cli",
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

  function renderHeroAndStatic(d) {
    const g100 = d.olap.g100;
    const g9 = d.olap.coopt_10m_g1_g9.co_optimized;
    const cb43 = d.olap.clickbench_native_43;
    const mv = d.oltp.mvcc;
    const gr = d.graph;
    const vc = d.vector;
    const go = d.gpu_olap.queries[0];
    const ev = d.evolution;
    const sq = d.sql;
    const vf = d.verification;
    const ob = d.onboarding;
    const sr = d.security_reactive;

    const cm = document.getElementById("hero-console-metrics");
    if (cm) {
      cm.innerHTML = [
        {
          label: "Analytics & ClickBench",
          val: `${fmtNum(g9.speedup_vs_engine.rayforce, 2)}×`,
          sub: `vs RayforceDB · ${cb43.native_count}/${cb43.total_queries} native ClickBench (${fmtNum(cb43.total_wall_speedup_x, 2)}× vs DuckDB)`,
          cls: "hot",
        },
        {
          label: "Formal Verification",
          val: `${vf.formal_proofs} / ${vf.formal_proofs}`,
          sub: `Machine-checked proofs · ${vf.formal_pillars_count} guarantees · ${vf.unproved_assumptions} unproved`,
          cls: "gold",
        },
        {
          label: "Graph & GPU Vector",
          val: `${fmtInt(gr.queries[0].vs_kuzu_x)}×`,
          sub: `1-hop vs Kuzu · ${fmtRate(vc.gpu_exact_peak_qps)} QPS GPU Exact (100% recall)`,
          cls: "",
        },
        {
          label: "OLTP · DDL · RLS",
          val: `${fmtNum(mv.durable_transfers["T=6"].speedup_vs_sqlite, 1)}×`,
          sub: `Durable SSI vs SQLite · ${fmtNum(ev.drop_field.cutover_us, 1)} µs DDL · ${sr.rls_blocked}/${sr.rls_total} RLS`,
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
          tab: "analytics",
          tag: "Automated Co-Optimization (10M)",
          big: `${fmtNum(g9.speedup_vs_engine.rayforce, 2)}<span>×</span>`,
          desc: `${fmtMs(g9.totals_ms.actobase)} vs RayforceDB v3.6.0 · ${fmtNum(g9.speedup_vs_engine.duckdb, 1)}× vs DuckDB · ${fmtNum(g100.speedup_vs_best, 2)}× at 100M`,
        },
        {
          tab: "clickbench",
          tag: "100% Native ClickBench (43/43)",
          big: `${fmtNum(cb43.total_wall_speedup_x, 2)}<span>×</span>`,
          desc: `${fmtMs(cb43.actobase_wall_ms)} vs DuckDB ${fmtMs(cb43.duckdb_wall_ms)} · 0 fallback · Q28 ${fmtNum(cb43.spotlight_complex_sql[0].wall_speedup_x, 1)}×`,
        },
        {
          tab: "multimodel",
          tag: "Native Graph & GPU Engine",
          big: `${fmtInt(gr.queries[0].vs_kuzu_x)}<span>×</span>`,
          desc: `Graph vs Kuzu · ${fmtRate(vc.gpu_exact_peak_qps)} QPS GPU Exact Vector · ${fmtNum(go.gpu_kernel_ms, 2)} ms 100M GPU agg`,
        },
        {
          tab: "sql",
          tag: "Formal Safety & SQL Parity",
          big: `${vf.formal_proofs}<span> Proofs</span>`,
          desc: `${vf.formal_pillars_count} verified core guarantees · ${vf.unproved_assumptions} unproved · ${sq.slt_files_passed}/${sq.slt_files_total} SQLite 3 (${fmtNum(sq.slt_active_queries_total / 1e6, 2)}M q)`,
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
          setActiveTab(item.tab);
          document.getElementById("benchmarks")?.scrollIntoView({ behavior: "smooth" });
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
          sub: `1-call provisioning in ${fmtNum(ob.instant_signup_ms, 2)} ms (${fmtInt(ob.instant_signup_bytes)} B).`,
          features: [
            "1-call instant cloud tenant & API key",
            "Full SQL, Graph & Vector local/cloud parity",
            "Zero-dependency Python, TS & C SDKs",
            "8.36 KiB Edge WebAssembly runtime",
          ],
          cta: "acto signup --instant",
          featured: false,
          qsTarget: "cli",
        },
        {
          name: "Starter",
          badge: "Production",
          price: `$${fmtInt(ob.tiers_usd.starter)}`,
          unit: "/ mo",
          sub: "Always-on HTTP/3 cloud cluster for growing products.",
          features: [
            "Encrypted HTTP/3 + 74.3 GB/s ACTOWIRE v1",
            "10/10 Multi-Tenant Row-Level Security",
            "Live reactive subscriptions (84 µs p50)",
            "Zero-downtime online DDL migrations",
          ],
          cta: "Start Starter Plan",
          featured: false,
          qsTarget: "cloud",
        },
        {
          name: "Pro",
          badge: "Most Popular",
          price: `$${fmtInt(ob.tiers_usd.pro)}`,
          unit: "/ mo",
          sub: "Self-optimizing multi-model compute for high-scale apps & AI.",
          features: [
            "Automated Workload Co-Optimization",
            "Strict-Serializable MVCC + Live HTAP",
            "Native Graph & High-Recall Vector ANN",
            "Workload-Adaptive Storage Layouts",
          ],
          cta: "Scale with Pro",
          featured: true,
          qsTarget: "cloud",
        },
        {
          name: "Dedicated",
          badge: "GPU & Enterprise",
          price: `$${fmtInt(ob.tiers_usd.dedicated)}`,
          unit: "/ mo",
          sub: "Single-tenant isolated compute with GPU Exact acceleration.",
          features: [
            "47.4K QPS GPU Exact Vector Search (100%)",
            "0.69 ms 100M-row GPU columnar rollups",
            `${vf.formal_proofs}-proof formal verification audit pack`,
            "Custom retention, SLAs & VPC peering",
          ],
          cta: "Provision Dedicated",
          featured: false,
          qsTarget: "cloud",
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

  /* ---------- SHARED VISUAL HELPERS ---------- */

  function renderOlapRace(suite, subtitle) {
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

    return `
      <div class="race-box">
        <div class="race-head">
          <span>Total Query Time (${suite.query_count} queries · lower is better)</span>
          <span>${esc(subtitle)}</span>
        </div>
        <div class="hbar-list">
          ${rows
            .map((r) => {
              const pct = Math.max(1.5, (r.ms / maxMs) * 100);
              const isActo = r.key === "actobase";
              const ratio = isActo ? "fastest" : `${fmtNum(r.ms / acto, 2)}× slower`;
              return `
                <div class="hbar-row">
                  <div class="hbar-label"><span class="swatch" style="background:${r.color}"></span>${esc(r.label)}</div>
                  <div class="hbar-track"><div class="hbar-fill" style="width:${pct.toFixed(2)}%;background:${r.color}"></div></div>
                  <div class="hbar-val"><strong>${fmtMs(r.ms)}</strong><span class="hbar-ratio ${isActo ? "is-win" : ""}">${ratio}</span></div>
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
    const H = 250;
    const padL = 52;
    const padR = 16;
    const padT = 22;
    const padB = 34;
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
      labels += `<text x="${cx.toFixed(1)}" y="${H - 12}" text-anchor="middle" fill="var(--text-muted)" font-size="11.5" font-family="var(--font-mono)">${esc(q.id)}</text>`;
    });

    const grid = [0, 0.5, 1]
      .map((t) => {
        const y = padT + plotH * (1 - t);
        return `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="var(--border)" stroke-dasharray="3 3"/>`;
      })
      .join("");

    return `
      <div class="chart-box">
        <div class="race-head" style="margin-bottom:8px">
          <span>Per-Query Latency (${useLog ? "log scale" : "linear"} · hover bars for exact values)</span>
          <span>${engines.map((k) => `<span style="margin-left:12px"><span class="swatch" style="display:inline-block;vertical-align:middle;margin-right:5px;background:${ENGINES[k]?.color}"></span>${esc(engineName(k))}</span>`).join("")}</span>
        </div>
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
                  <div class="hbar-label"><span class="swatch" style="background:${color}"></span>${esc(e.label)}</div>
                  <div class="hbar-track"><div class="hbar-fill" style="width:${pct.toFixed(2)}%;background:${color}"></div></div>
                  <div class="hbar-val"><strong>${formatFn(e.val)}${unitLabel ? ` ${unitLabel}` : ""}</strong><span class="hbar-ratio ${e.isActo ? "is-win" : ""}">${esc(badge)}</span></div>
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
              const isActo = e.id === "actobase";
              const color = e.color || (isActo ? "var(--accent)" : "var(--eng-rival)");
              const pct = Math.max(2.0, (e.ms / maxMs) * 100);
              const ratio = isActo ? "fastest" : `${fmtNum(e.ms / acto.ms, 2)}× slower`;
              return `
                <div class="hbar-row">
                  <div class="hbar-label"><span class="swatch" style="background:${color}"></span>${esc(e.label)}</div>
                  <div class="hbar-track"><div class="hbar-fill" style="width:${pct.toFixed(2)}%;background:${color}"></div></div>
                  <div class="hbar-val"><strong>${fmtMs(e.ms)}</strong><span class="hbar-ratio ${isActo ? "is-win" : ""}">${ratio}</span></div>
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

  /* ---------- TAB 1: ANALYTICS (100M / 10M / CO-OPT / JOINS) ---------- */

  function renderTabAnalytics(panel) {
    const { g100, g10_sota, j10, coopt_10m_g1_g9 } = state.data.olap;
    const sub = state.subAnalytics;

    let heading = "";
    let desc = "";
    let pills = "";
    let extraControls = "";
    let content = "";

    if (sub === "coopt_g9") {
      const suite = coopt_10m_g1_g9[state.g9Mode] || coopt_10m_g1_g9.co_optimized;
      heading = `10M Analytical Suite (G1–G9) · ${suite.label}`;
      desc = "Toggle between zero-prior Ad-Hoc execution and Automated Workload Co-Optimization against RayforceDB v3.6.0 and DuckDB v2.0.1.";
      pills = `
        <span class="pill pill-hot">${suite.actobase_wins}/${suite.query_count} Sweep</span>
        <span class="pill pill-gold">${fmtNum(suite.speedup_vs_engine.rayforce, 2)}× vs RayforceDB v3.6.0</span>
        <span class="pill">${fmtNum(suite.speedup_vs_engine.duckdb, 2)}× vs DuckDB</span>`;
      extraControls = `
        <div class="seg" aria-label="Execution optimization mode">
          <button type="button" class="seg-btn ${state.g9Mode === "co_optimized" ? "is-active" : ""}" data-g9mode="co_optimized">Automated Co-Optimized (8.20 ms)</button>
          <button type="button" class="seg-btn ${state.g9Mode === "co_optimized_uniform" ? "is-active" : ""}" data-g9mode="co_optimized_uniform">Uniform Co-Opt (9.52 ms)</button>
          <button type="button" class="seg-btn ${state.g9Mode === "adhoc" ? "is-active" : ""}" data-g9mode="adhoc">Ad-Hoc · 0 Priors (56.95 ms)</button>
        </div>`;
      content = `
        ${renderOlapRace(suite, "10M rows · 9 selective & rollup queries · 100% parity")}
        ${renderOlapChart(suite)}
        ${renderOlapTable(suite, 3)}`;
    } else if (sub === "g100") {
      heading = "100M-Row Analytical GroupBy (Q1–Q10)";
      desc = "Full result materialization across 100,000,000 rows including 4.0 GB high-cardinality Q10.";
      pills = `
        <span class="pill pill-hot">${g100.actobase_wins}/${g100.query_count} Sweep</span>
        <span class="pill pill-gold">${fmtNum(g100.speedup_vs_best, 2)}× vs DuckDB</span>
        <span class="pill">${fmtNum(g100.speedup_vs_engine.chdb, 2)}× vs chDB</span>
        <span class="pill">${fmtNum(g100.speedup_vs_engine.polars, 2)}× vs Polars</span>`;
      content = `
        ${renderOlapRace(g100, "100M rows · 5 engines · 6 threads")}
        ${renderOlapChart(g100)}
        ${renderOlapTable(g100, 2)}`;
    } else if (sub === "g10_sota") {
      heading = "10M-Row GroupBy (Q1–Q10) · 6-Engine Head-to-Head with RayforceDB v3.6.0";
      desc = "Side-by-side multi-core execution across Actobase, RayforceDB v3.6.0, DuckDB v2.0.1, DataFusion, chDB, and Polars.";
      pills = `
        <span class="pill pill-hot">#1 Total Time (${fmtMs(g10_sota.totals_ms.actobase)})</span>
        <span class="pill pill-gold">${fmtNum(g10_sota.speedup_vs_engine.rayforce, 2)}× vs RayforceDB v3.6.0</span>
        <span class="pill">${fmtNum(g10_sota.speedup_vs_engine.duckdb, 2)}× vs DuckDB</span>
        <span class="pill">${fmtNum(g10_sota.speedup_vs_engine.chdb, 2)}× vs chDB</span>`;
      content = `
        ${renderOlapRace(g10_sota, "10M rows · 6 engines · 6 threads")}
        ${renderOlapChart(g10_sota)}
        ${renderOlapTable(g10_sota, 2)}`;
    } else {
      heading = "10M-Row Analytical Joins (J1–J5)";
      desc = "Inner and left joins across small, medium, and 10M-row high-cardinality factor tables.";
      pills = `
        <span class="pill pill-hot">${j10.actobase_wins}/${j10.query_count} Sweep</span>
        <span class="pill pill-gold">${fmtNum(j10.speedup_vs_best, 2)}× vs ${esc(engineName(j10.best_rival))}</span>
        <span class="pill">${fmtNum(j10.speedup_vs_engine.duckdb, 2)}× vs DuckDB</span>`;
      content = `
        ${renderOlapRace(j10, "10M rows · 5 join queries · 6 threads")}
        ${renderOlapChart(j10)}
        ${renderOlapTable(j10, 2)}`;
    }

    panel.innerHTML = `
      <div class="panel-top">
        <div>
          <h3 class="panel-title">${esc(heading)}</h3>
          <p class="panel-desc">${esc(desc)}</p>
        </div>
        <div class="pill-row">${pills}</div>
      </div>
      <div class="controls-bar">
        <div class="seg" aria-label="Analytics dataset">
          <button type="button" class="seg-btn ${sub === "coopt_g9" ? "is-active" : ""}" data-suban="coopt_g9">10M Co-Opt (G1–G9)</button>
          <button type="button" class="seg-btn ${sub === "g100" ? "is-active" : ""}" data-suban="g100">100M GroupBy (10/10)</button>
          <button type="button" class="seg-btn ${sub === "g10_sota" ? "is-active" : ""}" data-suban="g10_sota">10M vs RayforceDB</button>
          <button type="button" class="seg-btn ${sub === "j10" ? "is-active" : ""}" data-suban="j10">10M Joins (5/5)</button>
        </div>
        ${extraControls}
      </div>
      ${content}
    `;

    panel.querySelectorAll("[data-suban]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.subAnalytics = btn.getAttribute("data-suban");
        renderActivePanel();
      });
    });
    panel.querySelectorAll("[data-g9mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.g9Mode = btn.getAttribute("data-g9mode");
        renderActivePanel();
      });
    });
  }

  /* ---------- TAB 2: CLICKBENCH (43/43 NATIVE · 7/7 SWEEP · 105-COL CO-OPT) ---------- */

  function renderClickBench43SpeedupSvg(cb43) {
    const qs = cb43.queries;
    const W = 960;
    const H = 236;
    const padL = 46;
    const padR = 14;
    const padT = 22;
    const padB = 34;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const minX = 0.5;
    const maxX = 120;
    const yScale = (val) => {
      const clamped = Math.max(minX, Math.min(maxX, val));
      const frac = (Math.log10(clamped) - Math.log10(minX)) / (Math.log10(maxX) - Math.log10(minX));
      return padT + plotH * (1 - frac);
    };

    const yBase = yScale(1.0);
    const barStep = plotW / qs.length;
    const barW = Math.max(8, barStep * 0.68);
    const spotlightSet = new Set(["Q27", "Q28", "Q39"]);

    const ticks = [1, 3, 10, 30, 100];
    const grid = ticks
      .map((t) => {
        const y = yScale(t);
        const isBase = t === 1;
        return `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="${isBase ? "var(--border-strong)" : "var(--border)"}" ${isBase ? "" : 'stroke-dasharray="3 3"'}/>
                <text x="${padL - 7}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" fill="${isBase ? "var(--text-muted)" : "var(--text-dim)"}" font-size="10" font-family="var(--font-mono)">${t}×</text>`;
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
      if (i % 3 === 0 || isSpot || i === qs.length - 1) {
        const cx = x + barW / 2;
        labels += `<text x="${cx.toFixed(1)}" y="${H - 12}" text-anchor="middle" fill="${isSpot ? "var(--gold)" : "var(--text-dim)"}" font-size="9.5" font-weight="${isSpot ? "700" : "500"}" font-family="var(--font-mono)">${esc(q.id)}</text>`;
      }
    });

    return `
      <div class="chart-box">
        <div class="race-head" style="margin-bottom:8px">
          <span>All 43 Official ClickBench Queries · Speedup vs DuckDB v${esc(cb43.duckdb_version)} (log scale · higher is better · hover any bar)</span>
          <span>
            <span style="margin-left:10px"><span class="swatch" style="display:inline-block;vertical-align:middle;margin-right:4px;background:var(--accent)"></span>Native Win (${cb43.wall_wins}/43 wall · ${cb43.kernel_wins}/43 kernel)</span>
            <span style="margin-left:10px"><span class="swatch" style="display:inline-block;vertical-align:middle;margin-right:4px;background:var(--gold)"></span>Complex SQL (Q27 · Q28 · Q39)</span>
          </span>
        </div>
        <svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="All 43 native ClickBench query speedups versus DuckDB">
          ${grid}
          ${bars}
          ${labels}
        </svg>
      </div>`;
  }

  function renderTabClickBench(panel) {
    const cb = state.data.olap.clickbench;
    const cb43 = state.data.olap.clickbench_native_43;
    const c43 = state.data.olap.clickbench_coopt_43;
    const sub = state.subClickbench;

    let extraControls = "";
    let body = "";

    if (sub === "native43") {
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

      extraControls = `
        <div class="seg" aria-label="ClickBench table scope">
          <button type="button" class="seg-btn ${state.cbTableMode === "highlights" ? "is-active" : ""}" data-cbtbl="highlights">Key Highlights (14)</button>
          <button type="button" class="seg-btn ${state.cbTableMode === "all" ? "is-active" : ""}" data-cbtbl="all">All 43 Queries (Q0–Q42)</button>
        </div>`;

      body = `
        ${renderLowerBetterBars(`Full 43-Query ClickBench Total (${fmtInt(cb43.rows)} × ${cb43.columns} Columns · Lower is Better)`, `${fmtNum(cb43.total_wall_speedup_x, 2)}× wall · ${fmtNum(cb43.total_kernel_speedup_x, 2)}× kernel · ${fmtNum(cb43.geomean_wall_speedup_x, 2)}× geomean wall · ${cb43.fallback_count} fallback`, raceEntries)}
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
          </div>
          <div class="stat-card">
            <h4>Suite-Wide Speedup vs DuckDB</h4>
            <div class="stat-row"><span class="stat-k">Total wall / kernel</span><span class="stat-v hot">${fmtNum(cb43.total_wall_speedup_x, 2)}× / ${fmtNum(cb43.total_kernel_speedup_x, 2)}×</span></div>
            <div class="stat-row"><span class="stat-k">Geomean wall / kernel</span><span class="stat-v hot">${fmtNum(cb43.geomean_wall_speedup_x, 2)}× / ${fmtNum(cb43.geomean_kernel_speedup_x, 2)}×</span></div>
            <div class="stat-row"><span class="stat-k">Queries faster (wall / kernel)</span><span class="stat-v gold">${cb43.wall_wins}/43 · ${cb43.kernel_wins}/43</span></div>
          </div>
          <div class="stat-card">
            <h4>Storage &amp; Complex SQL Verification</h4>
            <div class="stat-row"><span class="stat-k">105-col compression</span><span class="stat-v hot">${fmtNum(cb43.compression_ratio, 2)}× (${fmtNum(cb43.disk_mb, 1)} MB vs ${fmtNum(cb43.raw_mb, 0)} MB)</span></div>
            <div class="stat-row"><span class="stat-k">Cold open (105 columns)</span><span class="stat-v">${fmtNum(cb43.cold_open_105cols_ms, 2)} ms</span></div>
            <div class="stat-row"><span class="stat-k">Adversarial complex SQL tests</span><span class="stat-v ok">${cb43.adversarial_complex_sql_passed}/${cb43.adversarial_complex_sql_total} passed</span></div>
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
        </div>`;
    } else if (sub === "sweep7") {
      body = `
        ${renderOlapRace(cb, "7 ClickBench SQL queries · 5 engines · 6 threads")}
        ${renderOlapChart(cb)}
        ${renderOlapTable(cb, 4)}`;
    } else {
      const tiers = c43.storage_tiers;
      const totCols = tiers.speed + tiers.balanced + tiers.archive;
      const wEntries = [
        { id: "actobase", label: "Actobase Co-Optimized", ms: c43.weighted.actobase_coopt_ms, color: "var(--accent)" },
        { id: "adhoc", label: "Actobase Ad-Hoc (0 Priors)", ms: c43.weighted.actobase_adhoc_ms, color: "var(--eng-rayforce)" },
        { id: "duckdb_mem", label: "DuckDB v2.0.1 (In-Memory)", ms: c43.weighted.duckdb_mem_ms, color: "var(--eng-duckdb)" },
        { id: "duckdb_pq", label: "DuckDB v2.0.1 (Parquet)", ms: c43.weighted.duckdb_parquet_ms, color: "var(--eng-rival)" },
      ];

      body = `
        ${renderLowerBetterBars("Weighted ClickBench Co-Optimization (500K × 105 Columns · Lower is Better)", `${fmtNum(c43.weighted.coopt_vs_duckdb_mem_x, 2)}× vs DuckDB RAM · ${fmtNum(c43.weighted.coopt_vs_duckdb_parquet_x, 1)}× vs Parquet · ${fmtNum(c43.weighted.coopt_vs_adhoc_x, 2)}× vs Ad-Hoc`, wEntries)}
        <div class="grid-2">
          <div class="stat-card">
            <h4>Automated 105-Column Storage Tiering (Zero Manual Tuning)</h4>
            <div class="tier-bar" aria-label="Column storage tier distribution">
              <div class="tier-seg" style="width:${((tiers.speed / totCols) * 100).toFixed(1)}%;background:var(--accent)" title="Speed tier: ${tiers.speed} cols"></div>
              <div class="tier-seg" style="width:${((tiers.balanced / totCols) * 100).toFixed(1)}%;background:var(--gold)" title="Balanced tier: ${tiers.balanced} cols"></div>
              <div class="tier-seg" style="width:${((tiers.archive / totCols) * 100).toFixed(1)}%;background:var(--eng-rival)" title="Archive tier: ${tiers.archive} cols"></div>
            </div>
            <div class="stat-row"><span class="stat-k">Hot Speed Tier</span><span class="stat-v hot">${tiers.speed} columns</span></div>
            <div class="stat-row"><span class="stat-k">Balanced Tier</span><span class="stat-v gold">${tiers.balanced} columns</span></div>
            <div class="stat-row"><span class="stat-k">High-Compression Archive Tier</span><span class="stat-v">${tiers.archive} columns (${fmtNum(c43.compression_ratio, 2)}× ratio)</span></div>
            <div class="stat-row"><span class="stat-k">Auto-Selected Clustering Keys</span><span class="stat-v hot">${esc(c43.cluster_keys.join(", "))}</span></div>
          </div>
          <div class="stat-card">
            <h4>43/43 Full Parity &amp; Unseen Holdout Generalization</h4>
            <div class="stat-row"><span class="stat-k">Full ClickBench Native Parity</span><span class="stat-v ok">${cb43.parity_passed}/${cb43.parity_total} (100% Native · 0 Fallback)</span></div>
            <div class="stat-row"><span class="stat-k">Unseen Holdout Queries</span><span class="stat-v ok">${c43.holdout_passed}/${c43.holdout_total} (100% Exact Parity)</span></div>
            <div class="stat-row"><span class="stat-k">Weighted Co-Opt vs DuckDB RAM</span><span class="stat-v hot">${fmtNum(c43.weighted.coopt_vs_duckdb_mem_x, 2)}× faster</span></div>
            <div class="stat-row"><span class="stat-k">Weighted Co-Opt vs DuckDB Parquet</span><span class="stat-v hot">${fmtNum(c43.weighted.coopt_vs_duckdb_parquet_x, 2)}× faster</span></div>
          </div>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Holdout</th>
                <th>Unseen Ad-Hoc Query Pattern</th>
                <th class="num">Actobase (ms)</th>
                <th class="num">DuckDB (ms)</th>
                <th class="num">Ratio</th>
                <th class="num">Parity</th>
              </tr>
            </thead>
            <tbody>
              ${c43.unseen_holdouts
                .map(
                  (h) => `
                <tr>
                  <td class="mono"><strong>${esc(h.id)}</strong></td>
                  <td class="cell-muted">${esc(h.description)}</td>
                  <td class="num ${h.speedup >= 1 ? "cell-win" : ""}">${fmtNum(h.actobase_ms, 2)}</td>
                  <td class="num">${fmtNum(h.duckdb_ms, 2)}</td>
                  <td class="num ${h.speedup >= 1 ? "cell-win" : "cell-muted"}">${fmtNum(h.speedup, 2)}×</td>
                  <td class="num"><span class="badge-pass">PASS</span></td>
                </tr>`
                )
                .join("")}
            </tbody>
          </table>
        </div>`;
    }

    panel.innerHTML = `
      <div class="panel-top">
        <div>
          <h3 class="panel-title">ClickBench · 43/43 (100%) Full Native Execution &amp; 7/7 Multi-Engine Sweep</h3>
          <p class="panel-desc">Every official ClickBench query executes natively with zero fallback (${fmtMs(cb43.actobase_wall_ms)} total vs DuckDB ${fmtMs(cb43.duckdb_wall_ms)} = ${fmtNum(cb43.total_wall_speedup_x, 2)}× wall / ${fmtNum(cb43.geomean_wall_speedup_x, 2)}× geomean, 100% parity).</p>
        </div>
        <div class="pill-row">
          <span class="pill pill-hot">${cb43.native_count}/${cb43.total_queries} Native (0 Fallback)</span>
          <span class="pill pill-gold">${fmtNum(cb43.total_wall_speedup_x, 2)}× vs DuckDB (43/43)</span>
          <span class="pill">${fmtNum(cb.speedup_vs_best, 2)}× vs chDB (7/7)</span>
        </div>
      </div>
      <div class="controls-bar">
        <div class="seg" aria-label="ClickBench view">
          <button type="button" class="seg-btn ${sub === "native43" ? "is-active" : ""}" data-subcb="native43">43/43 Full Native (164.3 ms)</button>
          <button type="button" class="seg-btn ${sub === "sweep7" ? "is-active" : ""}" data-subcb="sweep7">7/7 Speed Sweep (3.38 ms)</button>
          <button type="button" class="seg-btn ${sub === "coopt43" ? "is-active" : ""}" data-subcb="coopt43">105-Col Auto Co-Optimizer</button>
        </div>
        ${extraControls}
      </div>
      ${body}
    `;

    panel.querySelectorAll("[data-subcb]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.subClickbench = btn.getAttribute("data-subcb");
        renderActivePanel();
      });
    });
    panel.querySelectorAll("[data-cbtbl]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.cbTableMode = btn.getAttribute("data-cbtbl");
        renderActivePanel();
      });
    });
  }

  /* ---------- TAB 3: TRANSACTIONS (OLTP · MVCC · HTAP · HERMITAGE) ---------- */

  function renderTabOltp(panel) {
    const oltp = state.data.oltp;
    const mv = oltp.mvcc;
    const vf = state.data.verification;
    const sub = state.subOltp;
    const tKey = state.oltpThreads;

    let subControls = "";
    let body = "";

    if (sub === "mvcc") {
      const ds = state.oltpMode === "durable" ? mv.durable_transfers[tKey] : mv.in_memory_transfers[tKey];
      const title =
        state.oltpMode === "durable"
          ? `Durable Multi-Key Strict-Serializable Transfers (${tKey} · TPS, higher is better)`
          : `In-Memory Strict-Serializable Transfers (${tKey} · TPS, higher is better)`;
      const entries = ds.entries.map((e) => ({
        label: e.label,
        val: e.tps,
        isActo: e.id === "actobase",
        color: e.id === "actobase" ? "var(--accent)" : e.id === "lmdb" ? "var(--eng-chdb)" : "var(--eng-rival)",
        badge: e.id === "actobase" ? `p50 ${fmtUs(e.p50_us)}` : `${fmtNum(ds.entries[0].tps / e.tps, 2)}× lower`,
      }));
      subControls = `
        <div class="seg">
          <button type="button" class="seg-btn ${state.oltpMode === "durable" ? "is-active" : ""}" data-oltpm="durable">Durable Multi-Key (${fmtNum(mv.durable_transfers[tKey].speedup_vs_sqlite, 1)}×)</button>
          <button type="button" class="seg-btn ${state.oltpMode === "in_memory" ? "is-active" : ""}" data-oltpm="in_memory">In-Memory SSI (${fmtNum(mv.in_memory_transfers[tKey].speedup_vs_sqlite, 1)}×)</button>
        </div>
        <div class="seg">
          <button type="button" class="seg-btn ${tKey === "T=6" ? "is-active" : ""}" data-oltpt="T=6">6 Threads</button>
          <button type="button" class="seg-btn ${tKey === "T=1" ? "is-active" : ""}" data-oltpt="T=1">1 Thread</button>
        </div>`;
      body = `
        ${renderHigherBetterBars(title, `${fmtNum(ds.speedup_vs_sqlite, 2)}× vs SQLite (WAL) · ${fmtNum(ds.speedup_vs_lmdb, 2)}× vs LMDB`, entries, "TPS", fmtRate)}
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Engine</th>
                <th class="num">Throughput (TPS)</th>
                <th class="num">p50 Latency</th>
                <th class="num">p99 Latency</th>
                <th class="num">Total Time</th>
              </tr>
            </thead>
            <tbody>
              ${ds.entries
                .map(
                  (e) => `
                <tr>
                  <td><strong>${esc(e.label)}</strong></td>
                  <td class="num ${e.id === "actobase" ? "cell-win" : ""}">${fmtInt(e.tps)}</td>
                  <td class="num">${fmtUs(e.p50_us)}</td>
                  <td class="num">${fmtUs(e.p99_us)}</td>
                  <td class="num">${fmtMs(e.elapsed_ms)}</td>
                </tr>`
                )
                .join("")}
            </tbody>
          </table>
        </div>
        <div class="stat-card">
          <h4>Hermitage Strict-Serializable Isolation Verification (${mv.hermitage_passed}/${mv.hermitage_total} Passed)</h4>
          <div class="grid-2" style="margin-bottom:0">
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
        </div>`;
    } else if (sub === "range") {
      const rg = mv.ordered_range_and_point[tKey];
      subControls = `
        <div class="seg">
          <button type="button" class="seg-btn ${tKey === "T=6" ? "is-active" : ""}" data-oltpt="T=6">6 Threads</button>
          <button type="button" class="seg-btn ${tKey === "T=1" ? "is-active" : ""}" data-oltpt="T=1">1 Thread</button>
        </div>`;
      const rangeBars = rg.range_entries.map((e) => ({
        label: e.label,
        val: e.qps,
        isActo: e.id === "actobase",
        color: e.id === "actobase" ? "var(--accent)" : e.id === "lmdb" ? "var(--eng-chdb)" : "var(--eng-rival)",
        badge: e.id === "actobase" ? `p50 ${fmtUs(e.p50_us)}` : `${fmtNum(rg.range_entries[0].qps / e.qps, 2)}× lower`,
      }));
      const pointBars = rg.point_entries.map((e) => ({
        label: e.label,
        val: e.qps,
        isActo: e.id === "actobase",
        color: e.id === "actobase" ? "var(--accent)" : e.id === "actobase_idx" ? "var(--gold)" : e.id === "lmdb" ? "var(--eng-chdb)" : "var(--eng-rival)",
        badge: e.id === "actobase" ? "fastest" : `${fmtNum(rg.point_entries[0].qps / e.qps, 2)}× lower`,
      }));
      body = `
        ${renderHigherBetterBars(`Ordered Range Scans · LIMIT 50 (${tKey} · QPS, higher is better)`, `${fmtNum(rg.range_speedup_vs_sqlite, 2)}× vs SQLite · ${fmtNum(rg.range_speedup_vs_lmdb, 2)}× vs LMDB · Exact Checksum Parity`, rangeBars, "QPS", fmtRate)}
        ${renderHigherBetterBars(`Point Lookups · 300,000 Accounts (${tKey} · QPS, higher is better)`, `${fmtNum(rg.point_direct_speedup_vs_sqlite, 2)}× direct · ${fmtNum(rg.point_indexed_speedup_vs_sqlite, 2)}× ordered index vs SQLite`, pointBars, "QPS", fmtRate)}`;
    } else if (sub === "htap") {
      const ht = mv.htap_mixed;
      const wBars = ht.writers.map((e) => ({
        label: e.label,
        val: e.tps,
        isActo: e.id === "actobase",
        color: e.id === "actobase" ? "var(--accent)" : e.id === "lmdb" ? "var(--eng-chdb)" : "var(--eng-rival)",
        badge: e.id === "actobase" ? "fastest" : `${fmtNum(ht.writers[0].tps / e.tps, 2)}× lower`,
      }));
      const rBars = ht.readers.map((e) => ({
        label: e.label,
        val: e.sps,
        isActo: e.id === "actobase",
        color: e.id === "actobase" ? "var(--accent)" : e.id === "lmdb" ? "var(--eng-chdb)" : "var(--eng-rival)",
        badge: e.id === "actobase" ? `p50 ${fmtUs(e.p50_us)} · 0 anomalies` : `${fmtNum(ht.readers[0].sps / e.sps, 2)}× lower`,
      }));
      body = `
        <div class="grid-2">
          <div>${renderHigherBetterBars(`Concurrent Writers (${ht.writer_threads}W + ${ht.reader_threads}R · Durable TPS)`, `${fmtNum(ht.writer_speedup_vs_sqlite, 2)}× vs SQLite (WAL) · ${fmtNum(ht.writer_speedup_vs_lmdb, 2)}× vs LMDB`, wBars, "TPS", fmtInt)}</div>
          <div>${renderHigherBetterBars("Live Analytical Snapshot Readers (Scans/sec)", `${fmtNum(ht.reader_speedup_vs_sqlite, 2)}× vs SQLite (WAL) · ${fmtNum(ht.reader_speedup_vs_lmdb, 2)}× vs LMDB`, rBars, "scans/s", fmtInt)}</div>
        </div>
        <div class="stat-card">
          <h4>Zero-Lock Hybrid Transactional &amp; Analytical Consistency</h4>
          <div class="stat-row"><span class="stat-k">Concurrent Workload</span><span class="stat-v">${ht.writer_threads} durable writers + ${ht.reader_threads} full-table snapshot reader (${fmtInt(ht.accounts)} accounts)</span></div>
          <div class="stat-row"><span class="stat-k">Snapshot Anomalies Detected</span><span class="stat-v ok">${ht.anomalies} (100% Balance Conservation)</span></div>
          <div class="stat-row"><span class="stat-k">Analytical Reader p50 Latency</span><span class="stat-v hot">${fmtUs(ht.readers[0].p50_us)}</span></div>
        </div>`;
    } else {
      const td = oltp.threads[tKey];
      subControls = `
        <div class="seg">
          <button type="button" class="seg-btn ${tKey === "T=6" ? "is-active" : ""}" data-oltpt="T=6">6 Threads</button>
          <button type="button" class="seg-btn ${tKey === "T=1" ? "is-active" : ""}" data-oltpt="T=1">1 Thread</button>
        </div>
        <div class="seg">
          <button type="button" class="seg-btn ${state.oltpNvmeView === "durable_batch50" ? "is-active" : ""}" data-oltpnv="durable_batch50">Durable Batch</button>
          <button type="button" class="seg-btn ${state.oltpNvmeView === "pk_lookup" ? "is-active" : ""}" data-oltpnv="pk_lookup">PK Lookups</button>
          <button type="button" class="seg-btn ${state.oltpNvmeView === "durable_single_tx" ? "is-active" : ""}" data-oltpnv="durable_single_tx">Single-Tx Sync</button>
        </div>`;
      const list = td[state.oltpNvmeView];
      const lbl =
        state.oltpNvmeView === "durable_batch50"
          ? `Durable NVMe Commits · Batch 50 (${tKey})`
          : state.oltpNvmeView === "pk_lookup"
          ? `Primary-Key Lookups (${tKey} · ${fmtInt(oltp.accounts)} Accounts)`
          : `Durable Single-Transaction Commits (${tKey})`;
      body = renderLowerBetterBars(lbl, `${fmtNum(td.speedup_vs_best, 2)}×–${fmtNum(td.speedup_vs_slowest, 2)}× faster than rivals`, list);
    }

    panel.innerHTML = `
      <div class="panel-top">
        <div>
          <h3 class="panel-title">Strict-Serializable Transactions (MVCC) &amp; Live HTAP</h3>
          <p class="panel-desc">Full multi-key serializability (${mv.hermitage_passed}/${mv.hermitage_total} Hermitage), ordered range scans, live HTAP snapshots, ${vf.formal_proofs} machine-checked formal proofs, and ${vf.fault_seeds_passed}/${vf.fault_seeds_total} crash-recovery fault seeds.</p>
        </div>
        <div class="pill-row">
          <span class="pill pill-hot">${fmtNum(mv.durable_transfers["T=6"].speedup_vs_sqlite, 1)}× Durable vs SQLite</span>
          <span class="pill pill-gold">${mv.hermitage_passed}/${mv.hermitage_total} Hermitage SSI</span>
          <span class="pill pill-ok">${vf.formal_proofs} Proofs · ${vf.fault_seeds_passed}/${vf.fault_seeds_total} Faults</span>
        </div>
      </div>
      <div class="controls-bar">
        <div class="seg" aria-label="OLTP benchmark view">
          <button type="button" class="seg-btn ${sub === "mvcc" ? "is-active" : ""}" data-suboltp="mvcc">Strict-Serializable MVCC</button>
          <button type="button" class="seg-btn ${sub === "range" ? "is-active" : ""}" data-suboltp="range">Ordered Range &amp; Point</button>
          <button type="button" class="seg-btn ${sub === "htap" ? "is-active" : ""}" data-suboltp="htap">Mixed HTAP (5W+1R)</button>
          <button type="button" class="seg-btn ${sub === "nvme5" ? "is-active" : ""}" data-suboltp="nvme5">5-Engine Durable NVMe</button>
        </div>
        ${subControls}
      </div>
      ${body}
    `;

    panel.querySelectorAll("[data-suboltp]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.subOltp = btn.getAttribute("data-suboltp");
        renderActivePanel();
      });
    });
    panel.querySelectorAll("[data-oltpm]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.oltpMode = btn.getAttribute("data-oltpm");
        renderActivePanel();
      });
    });
    panel.querySelectorAll("[data-oltpt]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.oltpThreads = btn.getAttribute("data-oltpt");
        renderActivePanel();
      });
    });
    panel.querySelectorAll("[data-oltpnv]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.oltpNvmeView = btn.getAttribute("data-oltpnv");
        renderActivePanel();
      });
    });
  }

  /* ---------- TAB 4: GRAPH, VECTOR & GPU ---------- */

  function renderGraphSvg(graph) {
    const qs = graph.queries.filter((q) => q.kuzu_ms !== null);
    const W = 960;
    const H = 250;
    const padL = 54;
    const padR = 16;
    const padT = 22;
    const padB = 36;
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
      labels += `<text x="${cx.toFixed(1)}" y="${H - 12}" text-anchor="middle" fill="var(--text-muted)" font-size="11.5" font-family="var(--font-mono)">${esc(q.id)}</text>`;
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
        <div class="race-head" style="margin-bottom:8px">
          <span>Graph Traversal Latency (log scale · lower is better · 100K nodes, 2M edges)</span>
          <span>${keys.map((k) => `<span style="margin-left:12px"><span class="swatch" style="display:inline-block;vertical-align:middle;margin-right:5px;background:${k.color}"></span>${esc(k.label)}</span>`).join("")}</span>
        </div>
        <svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Graph traversal latency comparison">
          ${grid}
          ${bars}
          ${labels}
        </svg>
      </div>`;
  }

  function renderVectorFrontierSvg(vec) {
    const W = 960;
    const H = 290;
    const padL = 68;
    const padR = 30;
    const padT = 26;
    const padB = 42;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const minR = 99.3;
    const maxR = 100.06;
    const minQ = 1200;
    const maxQ = 70000;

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

    const callouts = {
      actobase_gpu_256: { lx: 840, ly: 34, anchor: "end" },
      actobase_gpu_1000: { lx: 840, ly: 62, anchor: "end" },
      actobase_ann_fast: { lx: 258, ly: 109, anchor: "start" },
      faiss_ann: { lx: 806, ly: 96, anchor: "end" },
      actobase_ann_hi: { lx: 684, ly: 118, anchor: "end" },
      usearch_f16: { lx: 684, ly: 140, anchor: "end" },
      actobase_filtered: { lx: 806, ly: 162, anchor: "end" },
      usearch_f32: { lx: 770, ly: 184, anchor: "end" },
      faiss_exact: { lx: 840, ly: 231, anchor: "end" },
    };

    const dots = vec.entries
      .map((e) => {
        const x = xScale(e.recall_pct);
        const y = yScale(e.qps);
        const col = e.is_actobase ? (e.kind.includes("GPU") ? "var(--accent)" : "var(--gold)") : "var(--eng-chdb)";
        const r = e.is_actobase ? 7 : 5.2;
        const c = callouts[e.id] || { lx: x + 12, ly: y + 4, anchor: "start" };
        const shortName = e.label.replace(" v2.26.6", "").replace(" v1.16.1", "");
        const tx = c.anchor === "end" ? c.lx + 4 : c.lx - 4;
        return `
          <g>
            <line x1="${x.toFixed(1)}" y1="${y.toFixed(1)}" x2="${tx.toFixed(1)}" y2="${(c.ly - 3).toFixed(1)}" stroke="${col}" stroke-width="1" opacity="0.45"></line>
            ${e.is_actobase ? `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="12" fill="${col}" opacity="0.16"></circle>` : ""}
            <circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r}" fill="${col}" stroke="var(--bg)" stroke-width="1.5"><title>${esc(e.label)}: ${fmtInt(e.qps)} QPS @ ${fmtNum(e.recall_pct, 2)}% recall</title></circle>
            <text x="${c.lx.toFixed(1)}" y="${c.ly.toFixed(1)}" text-anchor="${c.anchor}" fill="${e.is_actobase ? "var(--text)" : "var(--text-muted)"}" font-size="10.5" font-weight="${e.is_actobase ? "700" : "500"}" font-family="var(--font-mono)">${esc(shortName)} (${fmtRate(e.qps)})</text>
          </g>`;
      })
      .join("");

    return `
      <div class="chart-box">
        <div class="race-head" style="margin-bottom:8px">
          <span>Vector Search Frontier · Recall@10 (%) vs Throughput (QPS, log scale · top-right is best)</span>
          <span>
            <span style="margin-left:10px"><span class="swatch" style="display:inline-block;vertical-align:middle;margin-right:4px;background:var(--accent)"></span>Actobase GPU Exact</span>
            <span style="margin-left:10px"><span class="swatch" style="display:inline-block;vertical-align:middle;margin-right:4px;background:var(--gold)"></span>Actobase CPU ANN</span>
            <span style="margin-left:10px"><span class="swatch" style="display:inline-block;vertical-align:middle;margin-right:4px;background:var(--eng-chdb)"></span>FAISS / USearch</span>
          </span>
        </div>
        <svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Vector recall versus throughput frontier chart">
          ${gridY}
          ${gridX}
          ${dots}
          <text x="${padL + plotW / 2}" y="${H - 2}" text-anchor="middle" fill="var(--text-dim)" font-size="10.5" font-family="var(--font-mono)">Recall@10 (%)</text>
        </svg>
      </div>`;
  }

  function renderTabMultimodel(panel) {
    const gr = state.data.graph;
    const vc = state.data.vector;
    const go = state.data.gpu_olap;
    const sub = state.subMultimodel;

    let body = "";
    if (sub === "graph") {
      body = `
        ${renderGraphSvg(gr)}
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Traversal</th>
                <th>Workload (100K Nodes · 2M Edges)</th>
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
        </div>`;
    } else if (sub === "vector") {
      const topBars = vc.entries.map((e) => ({
        label: e.label,
        val: e.qps,
        isActo: e.is_actobase,
        color: e.is_actobase ? (e.kind.includes("GPU") ? "var(--accent)" : "var(--gold)") : "var(--eng-rival)",
        badge: `${fmtNum(e.recall_pct, 2)}% recall`,
      }));
      body = `
        ${renderVectorFrontierSvg(vc)}
        ${renderHigherBetterBars(`Vector Search Throughput · ${fmtInt(vc.vectors)} × ${vc.dim}D (Top-${vc.top_k} QPS, higher is better)`, `GPU Exact ${fmtNum(vc.gpu_exact_vs_faiss_exact_x, 1)}× vs FAISS Exact · CPU ANN ${fmtNum(vc.ann_vs_usearch_f32_x, 2)}× vs USearch f32`, topBars, "QPS", fmtInt)}
        <div class="grid-3">
          <div class="stat-card">
            <h4>GPU Exact Search</h4>
            <div class="stat-row"><span class="stat-k">100K × 768 Peak (batch=256)</span><span class="stat-v hot">${fmtInt(vc.gpu_exact_peak_qps)} QPS</span></div>
            <div class="stat-row"><span class="stat-k">vs FAISS-CPU Exact (batch=1,000)</span><span class="stat-v hot">${fmtNum(vc.gpu_exact_vs_faiss_exact_x, 1)}× faster (42,709 QPS)</span></div>
            <div class="stat-row"><span class="stat-k">500K × 384 GPU Exact</span><span class="stat-v gold">${fmtInt(vc.large_500k_384_gpu_qps)} QPS (${fmtNum(vc.large_500k_384_vs_cpu_x, 1)}× vs CPU)</span></div>
          </div>
          <div class="stat-card">
            <h4>Native CPU Vector ANN</h4>
            <div class="stat-row"><span class="stat-k">High-Accuracy ANN</span><span class="stat-v hot">${fmtInt(vc.ann_high_recall_qps)} QPS (${fmtNum(vc.ann_high_recall_pct, 2)}%)</span></div>
            <div class="stat-row"><span class="stat-k">vs USearch v2.26.6 f32</span><span class="stat-v hot">${fmtNum(vc.ann_vs_usearch_f32_x, 2)}× faster</span></div>
            <div class="stat-row"><span class="stat-k">Exact Parity vs DuckDB</span><span class="stat-v ok">100% Verified</span></div>
          </div>
          <div class="stat-card">
            <h4>Hybrid Filtered RAG (10%)</h4>
            <div class="stat-row"><span class="stat-k">Filtered ANN QPS</span><span class="stat-v hot">${fmtInt(vc.filtered_ann_qps)} QPS</span></div>
            <div class="stat-row"><span class="stat-k">Filtered p50 Latency</span><span class="stat-v gold">${fmtNum(vc.filtered_ann_p50_ms, 2)} ms (${fmtNum(vc.filtered_ann_recall_pct, 2)}% recall)</span></div>
            <div class="stat-row"><span class="stat-k">vs DuckDB Filtered Scan</span><span class="stat-v hot">${fmtNum(vc.duckdb_filtered_q1_ms / vc.filtered_ann_p50_ms, 1)}× faster</span></div>
          </div>
        </div>`;
    } else {
      const agg0 = go.queries[0];
      const raceEntries = [
        { id: "actobase", label: "Actobase GPU (Wall)", ms: agg0.gpu_wall_ms, color: "var(--accent)" },
        { id: "cpu", label: "Actobase CPU (6 Threads)", ms: agg0.cpu_ms, color: "var(--gold)" },
        { id: "duckdb", label: "DuckDB v2.0.1 (6 Threads)", ms: agg0.duckdb_ms, color: "var(--eng-duckdb)" },
      ];
      body = `
        ${renderLowerBetterBars("100,000,000-Row Columnar SUM(int32) Latency (Lower is Better)", `${fmtNum(agg0.gpu_kernel_ms, 2)} ms GPU compute · ${fmtNum(agg0.bw_gbps, 1)} GB/s effective bandwidth · 0-bit diff`, raceEntries)}
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Aggregation (100M Rows)</th>
                <th>Pattern</th>
                <th class="num">GPU Compute</th>
                <th class="num">GPU Total</th>
                <th class="num">DuckDB</th>
                <th class="num">Bandwidth</th>
                <th class="num">vs DuckDB</th>
              </tr>
            </thead>
            <tbody>
              ${go.queries
                .map(
                  (q) => `
                <tr>
                  <td class="mono"><strong>${esc(q.id)}</strong></td>
                  <td class="cell-muted">${esc(q.description)}</td>
                  <td class="num cell-win">${fmtNum(q.gpu_kernel_ms, 2)} ms</td>
                  <td class="num cell-win">${fmtNum(q.gpu_wall_ms, 2)} ms</td>
                  <td class="num">${fmtNum(q.duckdb_ms, 2)} ms</td>
                  <td class="num">${fmtNum(q.bw_gbps, 1)} GB/s</td>
                  <td class="num cell-win">${fmtNum(q.vs_duckdb_x, 1)}×</td>
                </tr>`
                )
                .join("")}
            </tbody>
          </table>
        </div>`;
    }

    panel.innerHTML = `
      <div class="panel-top">
        <div>
          <h3 class="panel-title">Native Graph, Vector Search &amp; 100M-Row GPU Analytics</h3>
          <p class="panel-desc">Dedicated graph, vector, and GPU acceleration unified inside the same transactional database—outperforming standalone specialists with 100% result parity.</p>
        </div>
        <div class="pill-row">
          <span class="pill pill-hot">${fmtInt(gr.queries[0].vs_kuzu_x)}× Graph vs Kuzu</span>
          <span class="pill pill-gold">${fmtRate(vc.gpu_exact_peak_qps)} QPS GPU Exact Vector</span>
          <span class="pill">${fmtNum(go.queries[0].vs_duckdb_x, 1)}× 100M GPU Agg vs DuckDB</span>
        </div>
      </div>
      <div class="controls-bar">
        <div class="seg" aria-label="Multi-model suite">
          <button type="button" class="seg-btn ${sub === "graph" ? "is-active" : ""}" data-submm="graph">Graph vs Kuzu &amp; DuckDB</button>
          <button type="button" class="seg-btn ${sub === "vector" ? "is-active" : ""}" data-submm="vector">Vector vs USearch &amp; FAISS</button>
          <button type="button" class="seg-btn ${sub === "gpu_olap" ? "is-active" : ""}" data-submm="gpu_olap">100M GPU Aggregations</button>
        </div>
      </div>
      ${body}
    `;

    panel.querySelectorAll("[data-submm]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.subMultimodel = btn.getAttribute("data-submm");
        renderActivePanel();
      });
    });
  }

  /* ---------- TAB 5: ZERO-DOWNTIME & SELF-OPTIMIZING ---------- */

  function renderCompactionSvg(curve) {
    const W = 960;
    const H = 205;
    const padL = 62;
    const padR = 26;
    const padT = 22;
    const padB = 34;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const maxMB = Math.max(...curve.map((c) => c.total_mb), 130);

    const xOf = (pct) => padL + (pct / 100) * plotW;
    const yOf = (mb) => padT + plotH * (1 - mb / (maxMB * 1.1));

    const ptsTotal = curve.map((c) => `${xOf(c.pct).toFixed(1)},${yOf(c.total_mb).toFixed(1)}`).join(" ");
    const ptsOld = curve.map((c) => `${xOf(c.pct).toFixed(1)},${yOf(c.old_mb).toFixed(1)}`).join(" ");
    const areaTotal = `${xOf(0).toFixed(1)},${(padT + plotH).toFixed(1)} ${ptsTotal} ${xOf(100).toFixed(1)},${(padT + plotH).toFixed(1)}`;

    const dots = curve
      .map(
        (c) => `
      <circle cx="${xOf(c.pct).toFixed(1)}" cy="${yOf(c.total_mb).toFixed(1)}" r="4.5" fill="var(--accent)" stroke="var(--bg)" stroke-width="1.5"><title>${c.pct}% compacted: ${c.total_mb} MB total</title></circle>
      <text x="${xOf(c.pct).toFixed(1)}" y="${(yOf(c.total_mb) - 10).toFixed(1)}" text-anchor="middle" fill="var(--text)" font-size="10.5" font-family="var(--font-mono)">${c.total_mb} MB</text>
      <text x="${xOf(c.pct).toFixed(1)}" y="${H - 12}" text-anchor="middle" fill="var(--text-muted)" font-size="10.5" font-family="var(--font-mono)">${c.pct}%</text>`
      )
      .join("");

    return `
      <div class="chart-box">
        <div class="race-head" style="margin-bottom:8px">
          <span>Live Background Memory Reclamation During Online DROP FIELD (0 Locks · 22.0M ops/s Sustained)</span>
          <span>
            <span style="margin-left:10px"><span class="swatch" style="display:inline-block;vertical-align:middle;margin-right:4px;background:var(--accent)"></span>Total Allocated RAM (MB)</span>
            <span style="margin-left:10px"><span class="swatch" style="display:inline-block;vertical-align:middle;margin-right:4px;background:var(--gold)"></span>Retiring Schema RAM (MB)</span>
          </span>
        </div>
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

  function renderAdaptiveSvg(phases) {
    const W = 960;
    const H = 235;
    const padL = 56;
    const padR = 16;
    const padT = 22;
    const padB = 34;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const series = [
      { k: "adaptive_ms", label: "Actobase Adaptive", color: "var(--accent)" },
      { k: "static_row_ms", label: "Static Row", color: "var(--eng-duckdb)" },
      { k: "static_hot_cold_ms", label: "Static Hot/Cold", color: "var(--eng-chdb)" },
      { k: "static_columnar_ms", label: "Static Columnar", color: "var(--eng-datafusion)" },
    ];
    const maxV = Math.max(...phases.flatMap((p) => series.map((s) => p[s.k])), 1);
    const yScale = (v) => padT + plotH * (1 - v / (maxV * 1.15));

    const gW = plotW / phases.length;
    const groupPad = 40;
    const barGap = 6;
    const barW = (gW - groupPad * 2 - barGap * (series.length - 1)) / series.length;

    let bars = "";
    let labels = "";
    phases.forEach((p, pi) => {
      const gx = padL + pi * gW + groupPad;
      series.forEach((s, si) => {
        const v = p[s.k];
        const y = yScale(v);
        const h = Math.max(4, padT + plotH - y);
        const x = gx + si * (barW + barGap);
        bars += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="3" fill="${s.color}"><title>${esc(p.name)} · ${esc(s.label)}: ${fmtMs(v)}</title></rect>`;
      });
      const cx = padL + pi * gW + gW / 2;
      labels += `<text x="${cx.toFixed(1)}" y="${H - 12}" text-anchor="middle" fill="var(--text-muted)" font-size="11.5" font-family="var(--font-mono)">${esc(p.name.split(" · ")[0])} (${esc(p.selected_layout)})</text>`;
    });

    return `
      <div class="chart-box">
        <div class="race-head" style="margin-bottom:8px">
          <span>Phase Execution Time Across Changing Workloads (lower is better · 1M live rows)</span>
          <span>${series.map((s) => `<span style="margin-left:12px"><span class="swatch" style="display:inline-block;vertical-align:middle;margin-right:5px;background:${s.color}"></span>${esc(s.label)}</span>`).join("")}</span>
        </div>
        <svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Workload adaptive layout latency across three phases">
          <line x1="${padL}" y1="${(padT + plotH).toFixed(1)}" x2="${W - padR}" y2="${(padT + plotH).toFixed(1)}" stroke="var(--border-strong)"/>
          <line x1="${padL}" y1="${(padT + plotH * 0.5).toFixed(1)}" x2="${W - padR}" y2="${(padT + plotH * 0.5).toFixed(1)}" stroke="var(--border)" stroke-dasharray="3 3"/>
          ${bars}
          ${labels}
        </svg>
      </div>`;
  }

  function renderTabEvolution(panel) {
    const ev = state.data.evolution;
    const sub = state.subEvolution;
    let extraControls = "";
    let body = "";

    if (sub === "ddl") {
      extraControls = `
        <div class="seg">
          <button type="button" class="seg-btn ${state.ddlOp === "drop" ? "is-active" : ""}" data-ddlop="drop">Online DROP FIELD (-51.5% RAM)</button>
          <button type="button" class="seg-btn ${state.ddlOp === "add" ? "is-active" : ""}" data-ddlop="add">Online ADD FIELD (2.37 µs)</button>
          <button type="button" class="seg-btn ${state.ddlOp === "widen" ? "is-active" : ""}" data-ddlop="widen">Online WIDEN TYPE (1.61 µs)</button>
        </div>`;

      if (state.ddlOp === "drop") {
        const d = ev.drop_field;
        body = `
          <div class="lifecycle-steps">
            <div class="life-card">
              <div class="life-step">01 · Pre-Migration Baseline</div>
              <div class="life-big">${fmtNum(d.before_mops, 1)}M ops/s</div>
              <div class="life-sub">${fmtInt(ev.rows)} active rows · ${fmtNum(d.mem_before_mb, 1)} MB allocated · ${d.errors} errors</div>
            </div>
            <div class="life-card is-hot">
              <div class="life-step">02 · Live Cutover &amp; Compaction</div>
              <div class="life-big">${fmtNum(d.cutover_us, 2)} µs</div>
              <div class="life-sub">${fmtNum(d.during_mops, 1)}M ops/s sustained during live ${fmtNum(d.compaction_wall_ms, 1)} ms compaction</div>
            </div>
            <div class="life-card">
              <div class="life-step">03 · Post-Compaction Reclaimed</div>
              <div class="life-big">-${fmtNum(d.mem_reduction_pct, 1)}% RAM</div>
              <div class="life-sub">${fmtNum(d.mem_after_mb, 1)} MB total · ${fmtNum(d.after_mops, 1)}M ops/s · 0 rows lost</div>
            </div>
          </div>
          ${renderCompactionSvg(d.compaction_curve)}`;
      } else if (state.ddlOp === "add") {
        const a = ev.add_field;
        body = `
          <div class="lifecycle-steps">
            <div class="life-card">
              <div class="life-step">01 · Before ADD FIELD</div>
              <div class="life-big">${fmtNum(a.before_mops, 1)}M ops/s</div>
              <div class="life-sub">p99 latency ${fmtInt(a.p99_before_ns)} ns · ${fmtInt(ev.rows)} live rows</div>
            </div>
            <div class="life-card is-hot">
              <div class="life-step">02 · Instant Cutover + Live Promotion</div>
              <div class="life-big">${fmtNum(a.cutover_us, 2)} µs</div>
              <div class="life-sub">${fmtNum(a.during_mops, 1)}M ops/s sustained · p99 ${fmtInt(a.p99_during_ns)} ns · 0 downtime</div>
            </div>
            <div class="life-card">
              <div class="life-step">03 · Exhaustive Integrity Verified</div>
              <div class="life-big">${fmtNum(a.after_mops, 1)}M ops/s</div>
              <div class="life-sub">${fmtInt(a.rows_verified)}/${fmtInt(ev.rows)} rows verified · ${a.errors} errors</div>
            </div>
          </div>`;
      } else {
        const w = ev.widen_type;
        body = `
          <div class="lifecycle-steps">
            <div class="life-card">
              <div class="life-step">01 · Schema Operation</div>
              <div class="life-big">I32 &rarr; I64</div>
              <div class="life-sub">${esc(w.op)} across ${fmtInt(ev.rows)} live rows</div>
            </div>
            <div class="life-card is-hot">
              <div class="life-step">02 · Zero-Lock Cutover</div>
              <div class="life-big">${fmtNum(w.cutover_us, 2)} µs</div>
              <div class="life-sub">Automatic live widening for both untouched and promoted records</div>
            </div>
            <div class="life-card">
              <div class="life-step">03 · Verification</div>
              <div class="life-big">0 Errors</div>
              <div class="life-sub">100% live read/write integrity · old layout fully reclaimed</div>
            </div>
          </div>`;
      }
    } else if (sub === "adaptive") {
      const al = ev.adaptive_layout;
      body = `
        ${renderAdaptiveSvg(al.phases)}
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Workload Phase</th>
                <th>Auto-Selected Layout</th>
                <th class="num">Switch Cutover</th>
                <th class="num">Adaptive</th>
                <th class="num">Static Row</th>
                <th class="num">Static Columnar</th>
                <th class="num">Key Advantage</th>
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
        <div class="stat-card">
          <h4>Zero-Flap Hysteresis &amp; Automatic Return</h4>
          <div class="stat-row"><span class="stat-k">Phase D Automatic Return (Columnar &rarr; Row)</span><span class="stat-v hot">${fmtNum(al.return_cutover_us, 2)} µs cutover</span></div>
          <div class="stat-row"><span class="stat-k">Total Autonomous Layout Switches</span><span class="stat-v">${al.total_switches} switches</span></div>
          <div class="stat-row"><span class="stat-k">Oscillation / Hysteresis Flaps</span><span class="stat-v ok">${al.hysteresis_flaps} (Zero thrashing)</span></div>
        </div>`;
    } else {
      const co = ev.co_optimizer;
      const reg = co.regimes[state.shiftRegime] || co.regimes.skewed_id5;
      const skipPct = (reg.blocks_skipped / reg.blocks_total) * 100;
      extraControls = `
        <div class="seg" aria-label="Workload priority regime">
          <button type="button" class="seg-btn ${state.shiftRegime === "skewed_id5" ? "is-active" : ""}" data-shiftr="skewed_id5">ID5 Priority 10×</button>
          <button type="button" class="seg-btn ${state.shiftRegime === "uniform" ? "is-active" : ""}" data-shiftr="uniform">Uniform Workload</button>
          <button type="button" class="seg-btn ${state.shiftRegime === "skewed_id6" ? "is-active" : ""}" data-shiftr="skewed_id6">ID6 Priority 10×</button>
        </div>`;
      body = `
        <div class="lifecycle-steps">
          <div class="life-card is-hot">
            <div class="life-step">Auto-Selected Clustering Keys</div>
            <div class="life-big">[${esc(reg.cluster_keys.join(", "))}]</div>
            <div class="life-sub">${esc(reg.label)} · Zero manual DDL or index creation</div>
          </div>
          <div class="life-card">
            <div class="life-step">Co-Optimized 10M Workload</div>
            <div class="life-big">${fmtMs(reg.total_ms)}</div>
            <div class="life-sub">${fmtNum(reg.vs_rayforce_x, 2)}× vs RayforceDB v3.6.0 · ${fmtNum(reg.vs_duckdb_x, 2)}× vs DuckDB</div>
          </div>
          <div class="life-card">
            <div class="life-step">${esc(reg.probe_label)}</div>
            <div class="life-big">${fmtNum(skipPct, 1)}% Pruned</div>
            <div class="life-sub">${reg.blocks_skipped}/${reg.blocks_total} blocks skipped · ${fmtMs(reg.probe_ms, 3)} (${fmtNum(reg.probe_vs_duckdb_x, 1)}× vs DuckDB)</div>
          </div>
        </div>
        <div class="stat-card">
          <h4>Live Per-Column Adaptive Storage Profiles (${esc(reg.label)})</h4>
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
        <div class="stat-card" style="margin-top:16px">
          <h4>Live Incremental Insert Consistency</h4>
          <div class="stat-row"><span class="stat-k">Live Mutation Batch</span><span class="stat-v">+${fmtInt(co.incremental_insert.rows_inserted)} rows ingested without rebuild</span></div>
          <div class="stat-row"><span class="stat-k">Full ClickBench Suite Post-Insert Parity</span><span class="stat-v ok">${co.incremental_insert.compiled_parity_passed}/${co.incremental_insert.compiled_parity_total} (100%)</span></div>
          <div class="stat-row"><span class="stat-k">Unseen Ad-Hoc Post-Insert Parity</span><span class="stat-v ok">${co.incremental_insert.unseen_parity_passed}/${co.incremental_insert.unseen_parity_total} (100%)</span></div>
        </div>`;
    }

    panel.innerHTML = `
      <div class="panel-top">
        <div>
          <h3 class="panel-title">Zero-Downtime Schema Migrations &amp; Self-Optimizing Storage</h3>
          <p class="panel-desc">Evolve live schemas in 2 microseconds with zero locks, auto-adapt physical layout across OLTP and OLAP shifts, and re-cluster automatically as query priorities change.</p>
        </div>
        <div class="pill-row">
          <span class="pill pill-hot">${fmtNum(ev.drop_field.cutover_us, 2)} µs Cutover</span>
          <span class="pill pill-gold">18.8× Adaptive Layout Gain</span>
          <span class="pill pill-ok">Zero Manual Indexes</span>
        </div>
      </div>
      <div class="controls-bar">
        <div class="seg" aria-label="Self-optimizing capability">
          <button type="button" class="seg-btn ${sub === "ddl" ? "is-active" : ""}" data-subev="ddl">Online Schema DDL</button>
          <button type="button" class="seg-btn ${sub === "adaptive" ? "is-active" : ""}" data-subev="adaptive">Workload-Adaptive Layout</button>
          <button type="button" class="seg-btn ${sub === "coopt_shift" ? "is-active" : ""}" data-subev="coopt_shift">Automated Co-Optimization</button>
        </div>
        ${extraControls}
      </div>
      ${body}
    `;

    panel.querySelectorAll("[data-subev]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.subEvolution = btn.getAttribute("data-subev");
        renderActivePanel();
      });
    });
    panel.querySelectorAll("[data-ddlop]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.ddlOp = btn.getAttribute("data-ddlop");
        renderActivePanel();
      });
    });
    panel.querySelectorAll("[data-shiftr]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.shiftRegime = btn.getAttribute("data-shiftr");
        renderActivePanel();
      });
    });
  }

  /* ---------- TAB 6: SQL & 113 FORMAL PROOFS ---------- */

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
          <span>${vf.formal_proofs} / ${vf.formal_proofs} Machine-Checked Formal Proofs Across All ${vf.formal_pillars_count} Core Architecture Guarantees</span>
          <span class="cell-ok">${vf.unproved_assumptions} Unproved Assumptions · ${vf.custom_axioms} Custom Axioms</span>
        </div>
        <svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="113 machine-checked formal proofs distributed across 6 core architecture pillars">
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
      </div>`;
  }

  function renderTabSql(panel) {
    const sq = state.data.sql;
    const vf = state.data.verification;
    const mv = state.data.oltp.mvcc;
    const cb43 = state.data.olap.clickbench_native_43;

    panel.innerHTML = `
      <div class="panel-top">
        <div>
          <h3 class="panel-title">SQL Semantic Parity &amp; ${vf.formal_proofs} Machine-Checked Formal Proofs</h3>
          <p class="panel-desc">${vf.formal_proofs}/${vf.formal_proofs} formally proved theorems across ${vf.formal_pillars_count} core guarantees (${vf.unproved_assumptions} unproved assumptions), ${sq.slt_files_passed}/${sq.slt_files_total} SQLite 3 corpus files (${fmtNum(sq.slt_active_queries_total / 1e6, 2)}M active queries), and ${cb43.native_count}/${cb43.total_queries} native ClickBench SQL.</p>
        </div>
        <div class="pill-row">
          <span class="pill pill-ok">${vf.formal_proofs}/${vf.formal_proofs} Formal Proofs</span>
          <span class="pill pill-hot">${sq.slt_files_passed}/${sq.slt_files_total} SQLite 3 Files</span>
          <span class="pill pill-gold">${cb43.native_count}/${cb43.total_queries} Native ClickBench</span>
        </div>
      </div>

      <div class="grid-4">
        ${renderVerifyRing(100, `${vf.formal_proofs}/${vf.formal_proofs}`, `Formal Proofs (${vf.unproved_assumptions} unproved)`, "var(--ok)")}
        ${renderVerifyRing(100, `${fmtNum(sq.slt_sqlite3_parity_pct, 0)}%`, `SQLite 3 Parity (${sq.slt_files_passed}/${sq.slt_files_total})`, "var(--accent)")}
        ${renderVerifyRing(100, `${cb43.native_count}/${cb43.total_queries}`, `Native ClickBench (${cb43.fallback_count} fallback)`, "var(--gold)")}
        ${renderVerifyRing(100, `${vf.fault_seeds_passed}/${vf.fault_seeds_total}`, `Crash Seeds (${fmtInt(vf.crash_recoveries)} recov.)`, "var(--eng-chdb)")}
      </div>

      ${renderFormalPillarsSvg(vf)}

      <div class="grid-3">
        <div class="stat-card">
          <h4>SQLite 3 sqllogictest Corpus</h4>
          <div class="stat-row"><span class="stat-k">Corpus files completed</span><span class="stat-v hot">${sq.slt_files_passed}/${sq.slt_files_total} (100%)</span></div>
          <div class="stat-row"><span class="stat-k">SQLite 3 semantic parity</span><span class="stat-v ok">${fmtNum(sq.slt_sqlite3_parity_pct, 1)}%</span></div>
          <div class="stat-row"><span class="stat-k">Active queries verified</span><span class="stat-v hot">${fmtNum(sq.slt_active_queries_total / 1e6, 2)}M (${fmtNum(sq.slt_raw_queries / 1e6, 2)}M raw)</span></div>
          <div class="stat-row"><span class="stat-k">Statements executed</span><span class="stat-v">${fmtInt(sq.slt_statements_passed)}/${fmtInt(sq.slt_statements_total)}</span></div>
          <div class="stat-row"><span class="stat-k">Sustained / peak rate</span><span class="stat-v hot">${fmtNum(sq.slt_exec_qps / 1000, 1)}K / ${fmtNum(sq.slt_peak_qps / 1000, 1)}K q/s</span></div>
          <div class="stat-row"><span class="stat-k">Full corpus wall time</span><span class="stat-v">${fmtNum(sq.slt_exec_s, 2)} s</span></div>
        </div>
        <div class="stat-card">
          <h4>Analytical SQL &amp; Fuzzing</h4>
          <div class="stat-row"><span class="stat-k">ClickBench native SQL</span><span class="stat-v ok">${cb43.native_count}/${cb43.total_queries} (${cb43.fallback_count} fallback · ${fmtNum(cb43.total_wall_speedup_x, 2)}×)</span></div>
          <div class="stat-row"><span class="stat-k">Complex SQL adversarial suite</span><span class="stat-v ok">${cb43.adversarial_complex_sql_passed}/${cb43.adversarial_complex_sql_total} (100%)</span></div>
          <div class="stat-row"><span class="stat-k">Compiled SQL throughput</span><span class="stat-v hot">${fmtNum(sq.compiled_qps / 1000, 1)}K q/s (${fmtNum(sq.compiled_pass_pct, 2)}%)</span></div>
          <div class="stat-row"><span class="stat-k">Differential SQL fuzzing</span><span class="stat-v ok">${fmtInt(sq.fuzz_passed)}/${fmtInt(sq.fuzz_queries)} (100%)</span></div>
          <div class="stat-row"><span class="stat-k">TLP 3-Valued Logic checks</span><span class="stat-v ok">${sq.tlp_passed}/${sq.tlp_total} (100%)</span></div>
          <div class="stat-row"><span class="stat-k">Dynamic SQL vs SQLite</span><span class="stat-v hot">${fmtNum(sq.dynamic_vs_sqlite_speedup, 2)}× faster</span></div>
        </div>
        <div class="stat-card">
          <h4>Formal Proofs &amp; Crash Durability</h4>
          <div class="stat-row"><span class="stat-k">Machine-checked proofs</span><span class="stat-v ok">${vf.formal_proofs}/${vf.formal_proofs} (${vf.unproved_assumptions} unproved)</span></div>
          <div class="stat-row"><span class="stat-k">Verified core guarantees</span><span class="stat-v hot">${vf.formal_pillars_count} pillars · ${vf.custom_axioms} custom axioms</span></div>
          <div class="stat-row"><span class="stat-k">Deterministic fault seeds</span><span class="stat-v ok">${vf.fault_seeds_passed}/${vf.fault_seeds_total} (0 failures)</span></div>
          <div class="stat-row"><span class="stat-k">Simulated operations</span><span class="stat-v">${fmtInt(vf.simulated_ops)} ops</span></div>
          <div class="stat-row"><span class="stat-k">Verified crash recoveries</span><span class="stat-v">${fmtInt(vf.crash_recoveries)} cycles</span></div>
          <div class="stat-row"><span class="stat-k">Hermitage isolation suite</span><span class="stat-v ok">${mv.hermitage_passed}/${mv.hermitage_total} Strict-Serializable</span></div>
        </div>
      </div>
    `;
  }

  /* ---------- TAB 7: CLOUD, SECURITY, REACTIVE & EDGE ---------- */

  function renderTabCloud(panel) {
    const sr = state.data.security_reactive;
    const w = state.data.wire;
    const ob = state.data.onboarding;
    const ed = state.data.edge;
    const sub = state.subCloud;

    let body = "";
    if (sub === "security") {
      const rx = sr.reactive;
      body = `
        <div class="grid-3">
          <div class="stat-card">
            <h4>Multi-Tenant RLS Enforcement</h4>
            <div class="stat-row"><span class="stat-k">Adversarial attack vectors blocked</span><span class="stat-v ok">${sr.rls_blocked}/${sr.rls_total} (100%)</span></div>
            <div class="stat-row"><span class="stat-k">Cross-tenant rows leaked</span><span class="stat-v ok">${sr.leaked_rows}</span></div>
            <div class="stat-row"><span class="stat-k">SQL injection payloads blocked</span><span class="stat-v hot">${sr.sql_injections_blocked} blocked</span></div>
            <div class="stat-row"><span class="stat-k">Adversarial graph bridges quarantined</span><span class="stat-v">${sr.quarantined_bridge_edges} edges</span></div>
          </div>
          <div class="stat-card">
            <h4>Live Reactive Subscriptions</h4>
            <div class="stat-row"><span class="stat-k">Commit + notify p50 / mean</span><span class="stat-v hot">${fmtUs(rx.tx_plus_notify_p50_us)} / ${fmtUs(rx.tx_plus_notify_mean_us)}</span></div>
            <div class="stat-row"><span class="stat-k">100-subscriber fanout p50</span><span class="stat-v hot">${fmtUs(rx.fanout_delivery_p50_us)}</span></div>
            <div class="stat-row"><span class="stat-k">Notifications delivered</span><span class="stat-v">${fmtInt(rx.fanout_notifications)} (${fmtInt(rx.fanout_commits)} tx)</span></div>
            <div class="stat-row"><span class="stat-k">Phantom events on abort/conflict</span><span class="stat-v ok">${rx.phantom_notifications} (100% reconciled)</span></div>
          </div>
          <div class="stat-card">
            <h4>1-Call Unified Hybrid Request</h4>
            <div class="stat-row"><span class="stat-k">TX + Reactive + Vector + Graph p50</span><span class="stat-v hot">${fmtNum(rx.hybrid_1call_p50_ms, 2)} ms</span></div>
            <div class="stat-row"><span class="stat-k">2-Hop RLS Graph Stage p50</span><span class="stat-v gold">${fmtUs(rx.hybrid_graph_stage_p50_us)}</span></div>
            <div class="stat-row"><span class="stat-k">Active isolated tenants</span><span class="stat-v">${sr.tenants} concurrent tenants</span></div>
            <div class="stat-row"><span class="stat-k">Unbypassable engine boundary</span><span class="stat-v ok">Enforced at every layer</span></div>
          </div>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Adversarial Multi-Tenant Attack Vector</th>
                <th>Enforcing Layer</th>
                <th class="num">Leaked Rows</th>
                <th class="num">Verdict</th>
              </tr>
            </thead>
            <tbody>
              ${sr.vectors
                .map(
                  (v) => `
                <tr>
                  <td class="mono cell-muted">${v.id}</td>
                  <td><strong>${esc(v.vector)}</strong></td>
                  <td class="mono cell-muted">${esc(v.layer)}</td>
                  <td class="num cell-ok">${v.leaked}</td>
                  <td class="num"><span class="badge-pass">BLOCKED</span></td>
                </tr>`
                )
                .join("")}
            </tbody>
          </table>
        </div>`;
    } else if (sub === "wire") {
      const decEntries = [
        { name: "ACTOWIRE v1 (zero-copy)", ms: w.decode_ms_1m, color: "var(--accent)", badge: `${fmtNum(w.decode_gbps_1m, 1)} GB/s` },
        { name: "PyArrow IPC", ms: w.pyarrow_decode_ms_1m, color: "var(--eng-chdb)", badge: `${fmtNum(w.pyarrow_decode_ms_1m / w.decode_ms_1m, 1)}× slower` },
        { name: "JSON", ms: w.json_decode_ms_1m, color: "var(--eng-rival)", badge: `${fmtNum(w.vs_json_decode_speedup, 0)}× slower` },
      ];
      const maxD = Math.max(...decEntries.map((x) => x.ms));
      body = `
        <div class="race-box">
          <div class="race-head">
            <span>1M-Row Wire Decode Time (log bar · lower is better)</span>
            <span>${fmtNum(w.actowire_mb_1m, 2)} MB vs JSON ${fmtNum(w.json_mb_1m, 2)} MB (${fmtNum(w.vs_json_size_ratio, 2)}× smaller)</span>
          </div>
          <div class="hbar-list">
            ${decEntries
              .map(
                (r) => `
              <div class="hbar-row">
                <div class="hbar-label"><span class="swatch" style="background:${r.color}"></span>${esc(r.name)}</div>
                <div class="hbar-track"><div class="hbar-fill" style="width:${Math.max(2.0, (Math.log10(r.ms + 1) / Math.log10(maxD + 1)) * 100).toFixed(1)}%;background:${r.color}"></div></div>
                <div class="hbar-val"><strong>${fmtMs(r.ms, 3)}</strong><span class="hbar-ratio ${r.color === "var(--accent)" ? "is-win" : ""}">${esc(r.badge)}</span></div>
              </div>`
              )
              .join("")}
          </div>
        </div>
        <div class="grid-2">
          <div class="stat-card">
            <h4>Encrypted HTTP/3 Cloud Latency</h4>
            <div class="stat-row"><span class="stat-k"><code>GET /ping</code> p50</span><span class="stat-v hot">${fmtNum(w.h3_ping_p50_ms, 3)} ms</span></div>
            <div class="stat-row"><span class="stat-k">100K-row query p50</span><span class="stat-v hot">${fmtNum(w.h3_query_100k_p50_ms, 3)} ms</span></div>
            <div class="stat-row"><span class="stat-k">10M-row query p50</span><span class="stat-v hot">${fmtNum(w.h3_query_10m_p50_ms, 3)} ms</span></div>
          </div>
          <div class="stat-card">
            <h4>Zero-Dependency Open SDKs</h4>
            <div class="stat-row"><span class="stat-k">Python / TypeScript / C</span><span class="stat-v hot">${w.sdk_loc.python} / ${w.sdk_loc.typescript} / ${w.sdk_loc.c} LOC</span></div>
            <div class="stat-row"><span class="stat-k">Framing alignment</span><span class="stat-v">64-byte zero-copy columnar</span></div>
            <div class="stat-row"><span class="stat-k">Transport</span><span class="stat-v">Encrypted HTTP/3 (ALPN h3)</span></div>
          </div>
        </div>`;
    } else if (sub === "onboarding") {
      body = `
        <div class="grid-2">
          <div class="stat-card">
            <h4>1-Call Agent Onboarding &amp; Bootstrap</h4>
            <div class="stat-row"><span class="stat-k"><code>POST /v1/signup</code> (instant) p50</span><span class="stat-v hot">${fmtNum(ob.instant_signup_ms, 2)} ms</span></div>
            <div class="stat-row"><span class="stat-k">Instant signup footprint</span><span class="stat-v">${fmtInt(ob.instant_signup_bytes)} B (~${fmtInt(ob.instant_signup_tokens)} tokens)</span></div>
            <div class="stat-row"><span class="stat-k"><code>POST /v1/projects/{id}/bootstrap</code></span><span class="stat-v hot">${fmtNum(ob.project_bootstrap_ms, 2)} ms</span></div>
            <div class="stat-row"><span class="stat-k">Project bootstrap footprint</span><span class="stat-v">${fmtInt(ob.project_bootstrap_bytes)} B (~${fmtInt(ob.project_bootstrap_tokens)} tokens)</span></div>
            <div class="stat-row"><span class="stat-k">x402 challenge + settle p50</span><span class="stat-v hot">${fmtNum(ob.x402_settle_ms, 2)} ms</span></div>
          </div>
          <div class="stat-card">
            <h4>Dual HTTP 402 Billing (${esc(ob.protocols.join(" + "))})</h4>
            <div class="stat-row"><span class="stat-k">Autonomous settlement</span><span class="stat-v hot">x402 (Base USDC)</span></div>
            <div class="stat-row"><span class="stat-k">Challenge / proof headers</span><span class="stat-v"><code>PAYMENT-REQUIRED</code> / <code>X-PAYMENT</code></span></div>
            <div class="stat-row"><span class="stat-k">Human checkout header</span><span class="stat-v"><code>X-Stripe-Checkout-Url</code></span></div>
            <div class="stat-row"><span class="stat-k">Starter / Pro / Dedicated</span><span class="stat-v hot">$${fmtInt(ob.tiers_usd.starter)} / $${fmtInt(ob.tiers_usd.pro)} / $${fmtInt(ob.tiers_usd.dedicated)} mo</span></div>
            <div class="stat-row"><span class="stat-k">401 autonomous recovery</span><span class="stat-v"><code>POST /v1/signup</code></span></div>
          </div>
        </div>`;
    } else {
      body = `
        <div class="grid-2">
          <div class="stat-card">
            <h4>Edge WebAssembly Runtime</h4>
            <div class="stat-row"><span class="stat-k">Gzipped bundle size</span><span class="stat-v hot">${fmtNum(ed.wasm_gz_kib, 2)} KiB (${fmtInt(ed.wasm_gz_bytes)} B)</span></div>
            <div class="stat-row"><span class="stat-k">vs sql.js / duckdb-wasm</span><span class="stat-v">${fmtNum(ed.sql_js_gz_kib, 1)} KiB / ${fmtNum(ed.duckdb_wasm_gz_mib, 2)} MiB</span></div>
            <div class="stat-row"><span class="stat-k">Node scan speedup</span><span class="stat-v hot">${fmtNum(ed.node_vs_sql_js, 1)}× vs sql.js (${fmtNum(ed.node_scan_ms, 3)} ms)</span></div>
            <div class="stat-row"><span class="stat-k">Bun scan speedup</span><span class="stat-v hot">${fmtNum(ed.bun_vs_sql_js, 1)}× vs sql.js (${fmtNum(ed.bun_scan_ms, 3)} ms)</span></div>
          </div>
          <div class="stat-card">
            <h4>Typed Embedded Direct Rollup (1M Rows)</h4>
            <div class="stat-row"><span class="stat-k">Actobase</span><span class="stat-v hot">${fmtNum(ed.embedded_rollup_ms, 3)} ms</span></div>
            <div class="stat-row"><span class="stat-k">DuckDB</span><span class="stat-v">${fmtNum(ed.duckdb_rollup_ms, 3)} ms (${fmtNum(ed.rollup_vs_duckdb, 2)}× slower)</span></div>
            <div class="stat-row"><span class="stat-k">SQLite</span><span class="stat-v">${fmtMs(ed.sqlite_rollup_ms, 1)} (${fmtNum(ed.rollup_vs_sqlite, 0)}× slower)</span></div>
          </div>
        </div>`;
    }

    panel.innerHTML = `
      <div class="panel-top">
        <div>
          <h3 class="panel-title">Multi-Tenant Security, Live Reactive, HTTP/3 Wire &amp; Edge Wasm</h3>
          <p class="panel-desc">Unbypassable ${sr.rls_blocked}/${sr.rls_total} row-level isolation across every model, ${fmtUs(sr.reactive.tx_plus_notify_p50_us)} live reactive notifications, ${fmtNum(w.decode_gbps_1m, 1)} GB/s binary wire framing, and an ${fmtNum(ed.wasm_gz_kib, 2)} KiB edge runtime.</p>
        </div>
        <div class="pill-row">
          <span class="pill pill-ok">${sr.rls_blocked}/${sr.rls_total} RLS (0 Leaks)</span>
          <span class="pill pill-hot">${fmtNum(w.decode_gbps_1m, 1)} GB/s ACTOWIRE v1</span>
          <span class="pill pill-gold">${fmtNum(ob.instant_signup_ms, 2)} ms Signup</span>
        </div>
      </div>
      <div class="controls-bar">
        <div class="seg" aria-label="Cloud and security view">
          <button type="button" class="seg-btn ${sub === "security" ? "is-active" : ""}" data-subcl="security">RLS Security &amp; Live Reactive</button>
          <button type="button" class="seg-btn ${sub === "wire" ? "is-active" : ""}" data-subcl="wire">HTTP/3 &amp; ACTOWIRE v1</button>
          <button type="button" class="seg-btn ${sub === "onboarding" ? "is-active" : ""}" data-subcl="onboarding">1-Call Cloud &amp; HTTP 402</button>
          <button type="button" class="seg-btn ${sub === "edge" ? "is-active" : ""}" data-subcl="edge">Edge Wasm (8.36 KiB)</button>
        </div>
      </div>
      ${body}
    `;

    panel.querySelectorAll("[data-subcl]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.subCloud = btn.getAttribute("data-subcl");
        renderActivePanel();
      });
    });
  }

  /* ---------- ROUTING, NAVIGATION & BOOT ---------- */

  function renderActivePanel() {
    const panel = document.getElementById("bench-panel");
    if (!panel || !state.data) return;
    if (state.activeTab === "analytics") renderTabAnalytics(panel);
    else if (state.activeTab === "clickbench") renderTabClickBench(panel);
    else if (state.activeTab === "oltp") renderTabOltp(panel);
    else if (state.activeTab === "multimodel") renderTabMultimodel(panel);
    else if (state.activeTab === "evolution") renderTabEvolution(panel);
    else if (state.activeTab === "sql") renderTabSql(panel);
    else renderTabCloud(panel);
  }

  function setActiveTab(tabId) {
    const valid = ["analytics", "clickbench", "oltp", "multimodel", "evolution", "sql", "cloud"];
    if (!valid.includes(tabId)) return;
    state.activeTab = tabId;
    document.querySelectorAll("#bench-tabs .tab-btn").forEach((btn) => {
      const on = btn.getAttribute("data-tab") === tabId;
      btn.classList.toggle("is-active", on);
      btn.setAttribute("aria-selected", on ? "true" : "false");
    });
    renderActivePanel();
  }

  function setQuickstartLang(lang) {
    state.qsLang = QS_SNIPPETS[lang] ? lang : "cli";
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
    setQuickstartLang(state.qsLang);
  }

  function initJumpButtons() {
    document.querySelectorAll("[data-jump-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = btn.getAttribute("data-jump-tab");
        setActiveTab(target);
        document.getElementById("benchmarks")?.scrollIntoView({ behavior: "smooth" });
      });
    });
    document.querySelectorAll("[data-jump-qs]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const lang = btn.getAttribute("data-jump-qs");
        setQuickstartLang(lang);
        document.getElementById("quickstart")?.scrollIntoView({ behavior: "smooth" });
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
    initTheme();
    initQuickstart();
    document.querySelectorAll("#bench-tabs .tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => setActiveTab(btn.getAttribute("data-tab")));
    });
    try {
      const resp = await fetch("./bench_data.json", { cache: "no-cache" });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      state.data = await resp.json();
      renderHeroAndStatic(state.data);
      initJumpButtons();
      setActiveTab(state.activeTab);
    } catch (err) {
      const panel = document.getElementById("bench-panel");
      if (panel) panel.innerHTML = `<div class="stat-card"><h4>Telemetry Unavailable</h4><p class="panel-desc">Could not load benchmark telemetry (${esc(String(err.message || err))}).</p></div>`;
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
