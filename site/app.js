/* Actobase (actobase.com) — Interactive Benchmark & Quickstart Runtime */
(() => {
  "use strict";

  const ENGINES = {
    actobase: { name: "Actobase", color: "var(--eng-actobase)" },
    duckdb: { name: "DuckDB", color: "var(--eng-duckdb)" },
    chdb: { name: "chDB (ClickHouse)", color: "var(--eng-chdb)" },
    datafusion: { name: "DataFusion", color: "var(--eng-datafusion)" },
    polars: { name: "Polars", color: "var(--eng-polars)" },
  };

  const QS_SNIPPETS = {
    cli: `# Install the open Actobase SDK & CLI
pip install git+https://github.com/actobase/actobase.git

# 1. Provision a cloud tenant, project, API key & endpoint in 1 call (0.64 ms)
acto signup --instant --json

# 2. Scaffold schema, sample dataset, and zero-dependency Python, TS & C SDKs
acto init my_app && acto codegen --schema my_app/acto.schema.json --out my_app/sdk

# 3. Execute locally against LocalDevShim with identical SQL semantics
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
# Retry with a signed X-PAYMENT proof to settle atomically in 1 roundtrip:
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

// Zero-copy decode of a 64-byte-aligned ACTOWIRE v1 HTTP/3 response
const res = await fetch("https://api.actobase.com/v1/query", {
  method: "POST",
  headers: { "Content-Type": "application/x-actowire-query", Accept: "application/x-actowire" },
  body: "SELECT tier, SUM(amount) AS total_amount FROM Ledger GROUP BY tier ORDER BY total_amount DESC",
});

const batch = decodeActoWireV1(await res.arrayBuffer());
console.log(batch.nRows, batch.columns);`,

    c: `#include "sdk/ledgerquickstart_client.h"
#include <stdio.h>

int main(void) {
    /* Packed, 64-byte aligned plain C struct — zero serialization layer */
    LedgerRow row = { .id = 1, .tier = 3, .region = 0, .amount = 5100, .score = 96.75 };
    printf("schema=%s row.amount=%lld\\n", ACTO_SCHEMA_NAME, (long long)row.amount);
    return 0;
}`,

    mcp: `# 1-call autonomous agent onboarding (586 wire bytes · ~147 tokens)
acto signup --instant --json

# Export the full MCP tool definitions + OpenAPI 3.1 contract in one command
acto agent-manifest --format mcp

# Or fetch directly from actobase.com over HTTP/3
curl --http3-only -s https://actobase.com/.well-known/agent-manifest.json | jq '.mcp_tools[].name'
# -> actobase_signup, actobase_projects_list, actobase_project_create,
#    actobase_project_bootstrap, actobase_project_delete, actobase_keys_rotate,
#    actobase_billing_upgrade, actobase_billing_portal, actobase_metered_query,
#    actobase_init, actobase_create_schema, actobase_codegen,
#    actobase_ingest_batch, actobase_local_run, actobase_cloud_query`,
  };

  const state = {
    data: null,
    activeTab: "g100",
    sub10m: "g10",
    oltpThreads: "T=6",
    oltpView: "durable_batch50",
    subPlatform: "sql",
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
    return `${fmtNum(v, d)} ms`;
  };

  function engineName(key) {
    return ENGINES[key]?.name || key;
  }

  function renderHeroAndStatic(d) {
    const { g100, g10, j10, clickbench: cb } = d.olap;
    const w = d.wire;
    const sq = d.sql;
    const ed = d.edge;
    const vf = d.verification;
    const ob = d.onboarding;

    const totalWins = g100.actobase_wins + g10.actobase_wins + j10.actobase_wins + cb.actobase_wins;
    const totalQs = g100.query_count + g10.query_count + j10.query_count + cb.query_count;
    const sltActiveM = fmtNum(sq.slt_active_queries_total / 1e6, 2);

    const cm = document.getElementById("hero-console-metrics");
    if (cm) {
      cm.innerHTML = [
        {
          label: "OLAP Sweep",
          val: `${totalWins} / ${totalQs}`,
          sub: "100M · 10M · Joins · ClickBench",
          hot: true,
        },
        {
          label: "SQLite 3 Parity",
          val: `${fmtNum(sq.slt_sqlite3_parity_pct, 0)}%`,
          sub: `${sq.slt_files_passed}/${sq.slt_files_total} files · ${sltActiveM}M queries · ${sq.clickbench_43_passed}/${sq.clickbench_43_total} ClickBench`,
          hot: false,
        },
        {
          label: "Verification",
          val: `${vf.formal_proofs} proofs`,
          sub: `${vf.fault_seeds_passed}/${vf.fault_seeds_total} fault seeds · ${fmtInt(vf.crash_recoveries)} recoveries`,
          hot: false,
        },
        {
          label: "1-Call Cloud",
          val: `${fmtNum(ob.instant_signup_ms, 2)} ms`,
          sub: `${fmtInt(ob.instant_signup_bytes)} B · ${fmtInt(ob.instant_signup_tokens)} tok · HTTP 402 ${ob.protocols.join("/")}`,
          hot: false,
        },
      ]
        .map(
          (c) => `
          <div class="cm-cell">
            <div class="cm-label">${esc(c.label)}</div>
            <div class="cm-val ${c.hot ? "hot" : ""}">${esc(c.val)}</div>
            <div class="cm-sub">${esc(c.sub)}</div>
          </div>`
        )
        .join("");
    }

    const kpi = document.getElementById("kpi-strip");
    if (kpi) {
      const cells = [
        {
          tab: "g100",
          tag: "100M GroupBy (Q1–Q10)",
          big: `${fmtNum(g100.speedup_vs_best, 2)}<span>×</span>`,
          desc: `${fmtMs(g100.totals_ms.actobase)} vs DuckDB ${fmtMs(g100.totals_ms.duckdb)} · chDB ${fmtMs(g100.totals_ms.chdb)}`,
        },
        {
          tab: "platform",
          subPlatform: "sql",
          tag: "SQLite 3 Parity (sqllogictest)",
          big: `${fmtNum(sq.slt_sqlite3_parity_pct, 0)}<span>%</span>`,
          desc: `${sq.slt_files_passed}/${sq.slt_files_total} files · ${sltActiveM}M queries · ${sq.clickbench_43_passed}/${sq.clickbench_43_total} ClickBench SQL`,
        },
        {
          tab: "platform",
          subPlatform: "wire",
          tag: "ACTOWIRE v1 Decode (1M)",
          big: `${fmtNum(w.decode_gbps_1m, 1)}<span> GB/s</span>`,
          desc: `${fmtNum(w.vs_json_decode_speedup, 0)}× faster than JSON · ${fmtNum(w.h3_ping_p50_ms, 2)} ms HTTP/3 ping`,
        },
        {
          tab: "oltp",
          tag: "Durable OLTP (6 Cores)",
          big: `${fmtNum(d.oltp.threads["T=6"].speedup_vs_best, 2)}<span>×</span>`,
          desc: `Faster than redb, SQLite, LMDB & fjall · ${vf.formal_proofs} proofs · ${vf.fault_seeds_passed}/${vf.fault_seeds_total} fault seeds`,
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
          if (item.subPlatform) state.subPlatform = item.subPlatform;
          setActiveTab(item.tab);
          document.getElementById("benchmarks")?.scrollIntoView({ behavior: "smooth" });
        });
      });
    }

    const bEng = document.getElementById("bento-engine");
    if (bEng) {
      bEng.innerHTML = [
        `${sq.slt_files_passed}/${sq.slt_files_total} SQLite 3 (${sltActiveM}M q)`,
        `${sq.clickbench_43_passed}/${sq.clickbench_43_total} ClickBench SQL`,
        `${vf.formal_proofs} proofs · ${vf.fault_seeds_passed}/${vf.fault_seeds_total} faults`,
      ]
        .map((t) => `<span class="pill pill-hot">${esc(t)}</span>`)
        .join("");
    }

    const bWire = document.getElementById("bento-wire");
    if (bWire) {
      bWire.innerHTML = [
        `HTTP/3 (ALPN h3)`,
        `${fmtNum(w.decode_gbps_1m, 1)} GB/s decode`,
        `${fmtNum(w.h3_query_100k_p50_ms, 2)} ms 100K query`,
      ]
        .map((t) => `<span class="pill pill-gold">${esc(t)}</span>`)
        .join("");
    }

    const bDx = document.getElementById("bento-dx");
    if (bDx) {
      bDx.innerHTML = [
        `${fmtNum(ob.instant_signup_ms, 2)} ms signup (${fmtInt(ob.instant_signup_tokens)} tok)`,
        `HTTP 402 (${ob.protocols.join(" + ")})`,
        `${fmtNum(ed.wasm_gz_kib, 2)} KiB Wasm · MCP`,
      ]
        .map((t) => `<span class="pill">${esc(t)}</span>`)
        .join("");
    }
  }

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
              const pct = Math.max(1.4, (r.ms / maxMs) * 100);
              const ratio = r.key === "actobase" ? "fastest" : `${fmtNum(r.ms / acto, 2)}× slower`;
              return `
                <div class="hbar-row">
                  <div class="hbar-label"><span class="swatch" style="background:${r.color}"></span>${esc(r.label)}</div>
                  <div class="hbar-track"><div class="hbar-fill" style="width:${pct.toFixed(2)}%;background:${r.color}"></div></div>
                  <div class="hbar-val"><strong>${fmtMs(r.ms)}</strong><span class="hbar-ratio ${r.key === "actobase" ? "is-win" : ""}">${ratio}</span></div>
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
    const H = 260;
    const padL = 58;
    const padR = 16;
    const padT = 22;
    const padB = 34;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const allVals = [];
    qs.forEach((q) => engines.forEach((e) => allVals.push(q.ms[e] || 0)));
    const maxV = Math.max(...allVals, 1e-4);
    const useLog = maxV / Math.max(Math.min(...allVals.filter((x) => x > 0)), 1e-4) > 35;

    const yScale = (v) => {
      if (useLog) {
        const lv = Math.log10(Math.max(v, 0.005) + 0.005);
        const lmin = Math.log10(0.01);
        const lmax = Math.log10(maxV * 1.15 + 0.005);
        const frac = Math.max(0.02, (lv - lmin) / Math.max(lmax - lmin, 1e-6));
        return padT + plotH * (1 - frac);
      }
      return padT + plotH * (1 - v / (maxV * 1.12));
    };

    const gW = plotW / qs.length;
    const barGap = 2;
    const groupPad = Math.min(16, gW * 0.16);
    const barW = Math.max(4, (gW - groupPad * 2 - barGap * (engines.length - 1)) / engines.length);

    let bars = "";
    let labels = "";
    qs.forEach((q, qi) => {
      const gx = padL + qi * gW + groupPad;
      engines.forEach((ek, ei) => {
        const v = q.ms[ek] || 0;
        const y = yScale(v);
        const h = Math.max(2, padT + plotH - y);
        const x = gx + ei * (barW + barGap);
        const col = ENGINES[ek]?.color || "var(--eng-rival)";
        bars += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="2" fill="${col}"><title>${esc(q.id)} · ${esc(engineName(ek))}: ${fmtMs(v, 4)}</title></rect>`;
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
        <svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Per-query latency chart">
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
                <td class="num cell-win">${fmtNum(q.speedup, 2)}×</td>
              </tr>`
              )
              .join("")}
          </tbody>
        </table>
      </div>`;
  }

  function renderTabG100(panel) {
    const g100 = state.data.olap.g100;
    panel.innerHTML = `
      <div class="panel-top">
        <div>
          <h3 class="panel-title">H2O db-benchmark · 100M Rows (Q1–Q10 GroupBy)</h3>
          <p class="panel-desc">Full result materialization across 100,000,000 rows including 4.0 GB Q10.</p>
        </div>
        <div class="pill-row">
          <span class="pill pill-hot">${g100.actobase_wins}/${g100.query_count} Wins</span>
          <span class="pill pill-gold">${fmtNum(g100.speedup_vs_best, 2)}× vs DuckDB</span>
          <span class="pill">${fmtNum(g100.speedup_vs_engine.chdb, 2)}× vs chDB</span>
        </div>
      </div>
      ${renderOlapRace(g100, `100M rows · 6 cores`)}
      ${renderOlapChart(g100)}
      ${renderOlapTable(g100, 2)}
    `;
  }

  function renderTab10M(panel) {
    const { g10, j10 } = state.data.olap;
    const suite = state.sub10m === "j10" ? j10 : g10;
    const title = state.sub10m === "j10" ? "H2O db-benchmark · 10M Rows (J1–J5 Joins)" : "H2O db-benchmark · 10M Rows (Q1–Q10 GroupBy)";

    panel.innerHTML = `
      <div class="panel-top">
        <div>
          <h3 class="panel-title">${title}</h3>
          <p class="panel-desc">Multi-core analytical aggregations and joins with full result materialization.</p>
        </div>
        <div class="pill-row">
          <span class="pill pill-hot">${suite.actobase_wins}/${suite.query_count} Wins</span>
          <span class="pill pill-gold">${fmtNum(suite.speedup_vs_best, 2)}× vs ${esc(engineName(suite.best_rival))}</span>
        </div>
      </div>
      <div class="controls-bar">
        <div class="seg">
          <button type="button" class="seg-btn ${state.sub10m === "g10" ? "is-active" : ""}" data-sub10m="g10">GroupBy (Q1–Q10)</button>
          <button type="button" class="seg-btn ${state.sub10m === "j10" ? "is-active" : ""}" data-sub10m="j10">Joins (J1–J5)</button>
        </div>
      </div>
      ${renderOlapRace(suite, `10M rows · 6 cores`)}
      ${renderOlapChart(suite)}
      ${renderOlapTable(suite, 2)}
    `;

    panel.querySelectorAll("[data-sub10m]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.sub10m = btn.getAttribute("data-sub10m");
        renderActivePanel();
      });
    });
  }

  function renderTabClickBench(panel) {
    const cb = state.data.olap.clickbench;
    const sq = state.data.sql;
    panel.innerHTML = `
      <div class="panel-top">
        <div>
          <h3 class="panel-title">ClickBench · Analytical SQL</h3>
          <p class="panel-desc">${sq.clickbench_43_passed}/${sq.clickbench_43_total} verbatim ClickBench SQL suite parity (100%) and ${cb.actobase_wins}/${cb.query_count} multi-engine latency sweep.</p>
        </div>
        <div class="pill-row">
          <span class="pill pill-hot">${sq.clickbench_43_passed}/${sq.clickbench_43_total} ClickBench SQL Parity</span>
          <span class="pill pill-hot">${cb.actobase_wins}/${cb.query_count} Speed Sweep</span>
          <span class="pill pill-gold">${fmtNum(cb.speedup_vs_best, 2)}× vs chDB</span>
          <span class="pill">${fmtNum(cb.speedup_vs_engine.duckdb, 2)}× vs DuckDB</span>
        </div>
      </div>
      ${renderOlapRace(cb, `7 queries · 6 cores`)}
      ${renderOlapChart(cb)}
      ${renderOlapTable(cb, 4)}
    `;
  }

  function renderOltpBars(title, subtitle, entries) {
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
              const color = isActo ? "var(--accent)" : "var(--eng-rival)";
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

  function renderTabOltp(panel) {
    const oltp = state.data.oltp;
    const vf = state.data.verification;
    const tKey = state.oltpThreads;
    const td = oltp.threads[tKey];

    let viz = "";
    if (state.oltpView === "durable_batch50") {
      viz = renderOltpBars(`Durable NVMe Commits · Batch 50 (${tKey})`, "Persistent NVMe durability across all engines", td.durable_batch50);
    } else if (state.oltpView === "pk_lookup") {
      viz = renderOltpBars(`Primary-Key Point Lookups (${tKey})`, `${fmtInt(oltp.accounts)} accounts`, td.pk_lookup);
    } else {
      viz = renderOltpBars(`Durable Single-Transaction Commits (${tKey})`, "Per-commit NVMe flush", td.durable_single_tx);
    }

    panel.innerHTML = `
      <div class="panel-top">
        <div>
          <h3 class="panel-title">Transactional NVMe OLTP (${fmtInt(oltp.accounts)} Accounts)</h3>
          <p class="panel-desc">High-throughput point lookups and persistent durable commits on NVMe storage, backed by ${vf.formal_proofs} formal proofs and ${vf.fault_seeds_passed}/${vf.fault_seeds_total} crash-recovery fault seeds.</p>
        </div>
        <div class="pill-row">
          <span class="pill pill-hot">${fmtNum(td.speedup_vs_best, 2)}×–${fmtNum(td.speedup_vs_slowest, 2)}× vs rivals</span>
          <span class="pill pill-gold">${vf.formal_proofs} Formal Proofs</span>
          <span class="pill">${vf.fault_seeds_passed}/${vf.fault_seeds_total} Fault Seeds · ${fmtInt(vf.crash_recoveries)} Recoveries</span>
        </div>
      </div>

      <div class="controls-bar">
        <div class="seg">
          <button type="button" class="seg-btn ${tKey === "T=6" ? "is-active" : ""}" data-oltp-t="T=6">6 Cores</button>
          <button type="button" class="seg-btn ${tKey === "T=1" ? "is-active" : ""}" data-oltp-t="T=1">1 Core</button>
        </div>
        <div class="seg">
          <button type="button" class="seg-btn ${state.oltpView === "durable_batch50" ? "is-active" : ""}" data-oltp-v="durable_batch50">Durable Batch</button>
          <button type="button" class="seg-btn ${state.oltpView === "pk_lookup" ? "is-active" : ""}" data-oltp-v="pk_lookup">PK Lookups</button>
          <button type="button" class="seg-btn ${state.oltpView === "durable_single_tx" ? "is-active" : ""}" data-oltp-v="durable_single_tx">Single-Tx Sync</button>
        </div>
      </div>

      ${viz}
    `;

    panel.querySelectorAll("[data-oltp-t]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.oltpThreads = btn.getAttribute("data-oltp-t");
        renderActivePanel();
      });
    });
    panel.querySelectorAll("[data-oltp-v]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.oltpView = btn.getAttribute("data-oltp-v");
        renderActivePanel();
      });
    });
  }

  function renderTabPlatform(panel) {
    const w = state.data.wire;
    const sq = state.data.sql;
    const ed = state.data.edge;
    const vf = state.data.verification;
    const ob = state.data.onboarding;

    const sub = `
      <div class="controls-bar">
        <div class="seg">
          <button type="button" class="seg-btn ${state.subPlatform === "sql" ? "is-active" : ""}" data-subp="sql">SQL &amp; Verification</button>
          <button type="button" class="seg-btn ${state.subPlatform === "wire" ? "is-active" : ""}" data-subp="wire">HTTP/3 &amp; ACTOWIRE v1</button>
          <button type="button" class="seg-btn ${state.subPlatform === "cloud" ? "is-active" : ""}" data-subp="cloud">1-Call Cloud &amp; HTTP 402</button>
          <button type="button" class="seg-btn ${state.subPlatform === "edge" ? "is-active" : ""}" data-subp="edge">Edge Wasm &amp; Embedded</button>
        </div>
      </div>`;

    let body = "";
    if (state.subPlatform === "wire") {
      const decEntries = [
        { name: "ACTOWIRE v1 (zero-copy)", ms: w.decode_ms_1m, color: "var(--accent)", badge: `${fmtNum(w.decode_gbps_1m, 1)} GB/s` },
        { name: "PyArrow IPC", ms: w.pyarrow_decode_ms_1m, color: "var(--eng-chdb)", badge: `${fmtNum(w.pyarrow_decode_ms_1m / w.decode_ms_1m, 1)}× slower` },
        { name: "JSON", ms: w.json_decode_ms_1m, color: "var(--eng-rival)", badge: `${fmtNum(w.vs_json_decode_speedup, 0)}× slower` },
      ];
      const maxD = Math.max(...decEntries.map((x) => x.ms));
      body = `
        <div class="race-box">
          <div class="race-head"><span>1M-Row Wire Decode Time (lower is better)</span><span>${fmtNum(w.actowire_mb_1m, 2)} MB vs JSON ${fmtNum(w.json_mb_1m, 2)} MB (${fmtNum(w.vs_json_size_ratio, 2)}× smaller)</span></div>
          <div class="hbar-list">
            ${decEntries
              .map(
                (r) => `
              <div class="hbar-row">
                <div class="hbar-label"><span class="swatch" style="background:${r.color}"></span>${esc(r.name)}</div>
                <div class="hbar-track"><div class="hbar-fill" style="width:${Math.max(1.8, (Math.log10(r.ms + 1) / Math.log10(maxD + 1)) * 100).toFixed(1)}%;background:${r.color}"></div></div>
                <div class="hbar-val"><strong>${fmtMs(r.ms, 3)}</strong><span class="hbar-ratio ${r.color === "var(--accent)" ? "is-win" : ""}">${r.badge}</span></div>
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
            <h4>Open Typed Client SDKs</h4>
            <div class="stat-row"><span class="stat-k">Python / TypeScript / C</span><span class="stat-v hot">${w.sdk_loc.python} / ${w.sdk_loc.typescript} / ${w.sdk_loc.c} LOC</span></div>
            <div class="stat-row"><span class="stat-k">Framing alignment</span><span class="stat-v">64-byte zero-copy</span></div>
            <div class="stat-row"><span class="stat-k">Protocol</span><span class="stat-v">HTTP/3 (ALPN h3)</span></div>
          </div>
        </div>`;
    } else if (state.subPlatform === "sql") {
      body = `
        <div class="grid-3">
          <div class="stat-card">
            <h4>SQLite 3 sqllogictest Corpus</h4>
            <div class="stat-row"><span class="stat-k">Corpus files completed</span><span class="stat-v hot">${sq.slt_files_passed}/${sq.slt_files_total} (100%)</span></div>
            <div class="stat-row"><span class="stat-k">SQLite 3 semantic parity</span><span class="stat-v hot">${fmtNum(sq.slt_sqlite3_parity_pct, 1)}%</span></div>
            <div class="stat-row"><span class="stat-k">Active queries verified</span><span class="stat-v hot">${fmtNum(sq.slt_active_queries_total / 1e6, 2)}M (${fmtNum(sq.slt_raw_queries / 1e6, 2)}M raw)</span></div>
            <div class="stat-row"><span class="stat-k">Statements passed</span><span class="stat-v">${fmtInt(sq.slt_statements_passed)}/${fmtInt(sq.slt_statements_total)}</span></div>
            <div class="stat-row"><span class="stat-k">Sustained / peak rate</span><span class="stat-v hot">${fmtNum(sq.slt_exec_qps / 1000, 1)}K / ${fmtNum(sq.slt_peak_qps / 1000, 1)}K q/s</span></div>
          </div>
          <div class="stat-card">
            <h4>Analytical &amp; Compiled SQL</h4>
            <div class="stat-row"><span class="stat-k">ClickBench SQL parity</span><span class="stat-v hot">${sq.clickbench_43_passed}/${sq.clickbench_43_total} (100%)</span></div>
            <div class="stat-row"><span class="stat-k">Compiled SQL pass rate</span><span class="stat-v hot">${fmtNum(sq.compiled_pass_pct, 2)}%</span></div>
            <div class="stat-row"><span class="stat-k">Compiled throughput</span><span class="stat-v hot">${fmtNum(sq.compiled_qps / 1000, 1)}K q/s</span></div>
            <div class="stat-row"><span class="stat-k">TLP 3VL invariant</span><span class="stat-v hot">${sq.tlp_passed}/${sq.tlp_total} (100%)</span></div>
            <div class="stat-row"><span class="stat-k">Differential fuzzing</span><span class="stat-v hot">${fmtInt(sq.fuzz_passed)}/${fmtInt(sq.fuzz_queries)} (100%)</span></div>
          </div>
          <div class="stat-card">
            <h4>Formal Proofs &amp; Durability</h4>
            <div class="stat-row"><span class="stat-k">Machine-checked proofs</span><span class="stat-v hot">${vf.formal_proofs} proofs</span></div>
            <div class="stat-row"><span class="stat-k">Crash-recovery fault seeds</span><span class="stat-v hot">${vf.fault_seeds_passed}/${vf.fault_seeds_total} (100%)</span></div>
            <div class="stat-row"><span class="stat-k">Simulated operations</span><span class="stat-v">${fmtInt(vf.simulated_ops)} ops</span></div>
            <div class="stat-row"><span class="stat-k">Verified crash recoveries</span><span class="stat-v">${fmtInt(vf.crash_recoveries)} cycles</span></div>
            <div class="stat-row"><span class="stat-k">Full corpus exec time</span><span class="stat-v">${fmtNum(sq.slt_exec_s, 2)} s</span></div>
          </div>
        </div>`;
    } else if (state.subPlatform === "cloud") {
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
            <h4>HTTP 402 Dual Billing (${esc(ob.protocols.join(" + "))})</h4>
            <div class="stat-row"><span class="stat-k">Autonomous settlement</span><span class="stat-v hot">x402 (Base USDC)</span></div>
            <div class="stat-row"><span class="stat-k">Challenge / proof headers</span><span class="stat-v"><code>PAYMENT-REQUIRED</code> / <code>X-PAYMENT</code></span></div>
            <div class="stat-row"><span class="stat-k">Human checkout header</span><span class="stat-v"><code>X-Stripe-Checkout-Url</code></span></div>
            <div class="stat-row"><span class="stat-k">Starter / Pro / Dedicated</span><span class="stat-v hot">$${fmtInt(ob.tiers_usd.starter)} / $${fmtInt(ob.tiers_usd.pro)} / $${fmtInt(ob.tiers_usd.dedicated)} mo</span></div>
            <div class="stat-row"><span class="stat-k">401 recovery contract</span><span class="stat-v"><code>POST /v1/signup</code></span></div>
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
            <h4>Typed Direct-Struct Rollup (1M Rows)</h4>
            <div class="stat-row"><span class="stat-k">Actobase</span><span class="stat-v hot">${fmtNum(ed.embedded_rollup_ms, 3)} ms</span></div>
            <div class="stat-row"><span class="stat-k">DuckDB</span><span class="stat-v">${fmtNum(ed.duckdb_rollup_ms, 3)} ms (${fmtNum(ed.rollup_vs_duckdb, 2)}× slower)</span></div>
            <div class="stat-row"><span class="stat-k">SQLite</span><span class="stat-v">${fmtMs(ed.sqlite_rollup_ms, 1)} (${fmtNum(ed.rollup_vs_sqlite, 0)}× slower)</span></div>
          </div>
        </div>`;
    }

    panel.innerHTML = `
      <div class="panel-top">
        <div>
          <h3 class="panel-title">SQL Corpus · Wire Protocol · Cloud Onboarding · Edge</h3>
          <p class="panel-desc">100% SQLite 3 parity across ${sq.slt_files_passed} files, ${fmtNum(w.decode_gbps_1m, 1)} GB/s binary framing, ${fmtNum(ob.instant_signup_ms, 2)} ms instant signup, and an ${fmtNum(ed.wasm_gz_kib, 2)} KiB edge footprint.</p>
        </div>
        <div class="pill-row">
          <span class="pill pill-hot">${sq.slt_files_passed}/${sq.slt_files_total} SQLite 3</span>
          <span class="pill pill-gold">${vf.formal_proofs} Proofs · ${vf.fault_seeds_passed}/${vf.fault_seeds_total} Faults</span>
          <span class="pill">${fmtNum(ob.instant_signup_ms, 2)} ms Signup</span>
        </div>
      </div>
      ${sub}
      ${body}
    `;

    panel.querySelectorAll("[data-subp]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.subPlatform = btn.getAttribute("data-subp");
        renderActivePanel();
      });
    });
  }

  function renderActivePanel() {
    const panel = document.getElementById("bench-panel");
    if (!panel || !state.data) return;
    if (state.activeTab === "g100") renderTabG100(panel);
    else if (state.activeTab === "g10-j10") renderTab10M(panel);
    else if (state.activeTab === "clickbench") renderTabClickBench(panel);
    else if (state.activeTab === "oltp") renderTabOltp(panel);
    else renderTabPlatform(panel);
  }

  function setActiveTab(tabId) {
    const valid = ["g100", "g10-j10", "clickbench", "oltp", "platform"];
    if (!valid.includes(tabId)) return;
    state.activeTab = tabId;
    document.querySelectorAll("#bench-tabs .tab-btn").forEach((btn) => {
      const on = btn.getAttribute("data-tab") === tabId;
      btn.classList.toggle("is-active", on);
      btn.setAttribute("aria-selected", on ? "true" : "false");
    });
    renderActivePanel();
  }

  function initQuickstart() {
    const codeEl = document.getElementById("qs-code");
    const renderQs = () => {
      if (codeEl) codeEl.textContent = QS_SNIPPETS[state.qsLang] || QS_SNIPPETS.cli;
      document.querySelectorAll("#qs-tabs [data-qs]").forEach((b) => {
        b.classList.toggle("is-active", b.getAttribute("data-qs") === state.qsLang);
      });
    };
    document.querySelectorAll("#qs-tabs [data-qs]").forEach((b) => {
      b.addEventListener("click", () => {
        state.qsLang = b.getAttribute("data-qs");
        renderQs();
      });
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
    renderQs();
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
    const resp = await fetch("./bench_data.json", { cache: "no-cache" });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    state.data = await resp.json();
    renderHeroAndStatic(state.data);
    setActiveTab(state.activeTab);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
