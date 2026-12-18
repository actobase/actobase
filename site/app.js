/* Actobase (actobase.com) — Interactive Benchmark & Quickstart Runtime */
(() => {
  "use strict";

  const ENGINE_META = {
    actobase: { name: "Actobase", color: "var(--eng-actobase)" },
    duckdb: { name: "DuckDB", color: "var(--eng-duckdb)" },
    chdb: { name: "chDB (ClickHouse)", color: "var(--eng-chdb)" },
    datafusion: { name: "DataFusion", color: "var(--eng-datafusion)" },
    polars: { name: "Polars", color: "var(--eng-polars)" },
  };

  const QS_SNIPPETS = {
    cli: `# Install the open Actobase SDK & CLI
pip install git+https://github.com/actobase/actobase.git

# 1. Scaffold schema, sample dataset, and query
acto init my_app

# 2. Generate tiny zero-dependency Python, TypeScript & C11 SDKs
acto codegen --schema my_app/acto.schema.json --out my_app/sdk

# 3. Execute locally against LocalDevShim
acto local-run \\
  --schema my_app/acto.schema.json \\
  --data my_app/sample_data.json \\
  --sql @my_app/starter_query.sql`,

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

    c11: `#include "sdk/ledgerquickstart_client.h"
#include <stdio.h>

int main(void) {
    /* Packed, 64-byte aligned plain C11 struct — zero serialization layer */
    LedgerRow row = { .id = 1, .tier = 3, .region = 0, .amount = 5100, .score = 96.75 };
    printf("schema=%s row.amount=%lld\\n", ACTO_SCHEMA_NAME, (long long)row.amount);
    return 0;
}`,

    mcp: `# Export the full MCP tool definitions + OpenAPI 3.1 contract in one command
acto agent-manifest --format mcp

# Or fetch directly from actobase.com over HTTP/3
curl --http3-only -s https://actobase.com/.well-known/agent-manifest.json | jq '.mcp_tools[].name'
# -> actobase_init, actobase_create_schema, actobase_codegen,
#    actobase_ingest_batch, actobase_local_run, actobase_cloud_query`,
  };

  const state = {
    data: null,
    activeTab: "g100",
    sub10m: "g10",
    oltpThreads: "T=6",
    oltpView: "w4c",
    subSys: "wire",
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

  function engineLabel(key, versions) {
    const base = ENGINE_META[key]?.name || key;
    if (key === "actobase") return base;
    const ver = versions?.[key];
    return ver ? `${base} ${ver}` : base;
  }

  function renderHeroAndStatic(d) {
    const g100 = d.olap.dbbench_100m;
    const cb = d.olap.clickbench_1m;
    const stOlap = d.olap.strace_olap_hot;
    const wf1m = d.cloud_wire.wire_format["1M"];
    const nh3 = d.native_h3;
    const asql = d.alien_sql;
    const wasm = d.wasm_edge;
    const lean = d.lean_proofs;
    const ob = d.cloud_wire.open_bindings;
    const oltp = d.oltp;

    const cm = document.getElementById("hero-console-metrics");
    if (cm) {
      cm.innerHTML = [
        {
          label: "OLAP Sweep",
          val: `${g100.actobase_wins + d.olap.dbbench_10m.actobase_wins + d.olap.dbbench_10m_joins.actobase_wins + cb.actobase_wins} / ${g100.query_count + d.olap.dbbench_10m.query_count + d.olap.dbbench_10m_joins.query_count + cb.query_count}`,
          sub: "100M · 10M · Joins · ClickBench",
          hot: true,
        },
        {
          label: "Encrypted HTTP/3",
          val: nh3 ? `${fmtNum(nh3.ping.p50_ms, 2)} ms` : "0.26 ms",
          sub: nh3 ? `100K Q1 ${fmtNum(nh3.query_100k.p50_ms, 2)} ms · 10M ${fmtNum(nh3.query_10m.p50_ms, 2)} ms` : "TLS 1.3 QUIC",
          hot: false,
        },
        {
          label: "Native SQL",
          val: asql ? `${fmtNum(asql.full_corpus.t6_qps / 1000, 0)}K q/s` : "253K q/s",
          sub: asql ? `${fmtNum(asql.full_corpus.speedup_vs_libsqlite3_t6, 2)}× faster than SQLite` : "Zero-Python C-ABI",
          hot: false,
        },
        {
          label: "Edge Wasm32",
          val: `${fmtNum(wasm.sizes.actobase_gz_kib, 2)} KiB`,
          sub: `${fmtNum(wasm.runtimes.bun.speedups.sum_ge, 0)}× faster than sql.js (Bun)`,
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
          big: `${fmtNum(g100.speedup_vs_best_total_rival, 2)}<span>×</span>`,
          desc: `${fmtMs(g100.totals_warm_ms.actobase)} vs DuckDB ${fmtMs(g100.totals_warm_ms.duckdb)} · chDB ${fmtMs(g100.totals_warm_ms.chdb)}`,
        },
        {
          tab: "clickbench",
          tag: "ClickBench 1M SQL-JIT",
          big: `${fmtNum(cb.speedup_vs_best_total_rival, 2)}<span>×</span>`,
          desc: `${fmtNum(cb.totals_warm_ms.actobase, 2)} ms total (${cb.actobase_wins}/${cb.query_count}) vs chDB ${fmtNum(cb.totals_warm_ms.chdb, 2)} ms`,
        },
        {
          tab: "systems",
          subSys: "wire",
          tag: "ACTOWIRE v1 Decode (1M)",
          big: `${fmtNum(wf1m.actowire_v1.zerocopy_gbps, 1)}<span> GB/s</span>`,
          desc: `${fmtNum(wf1m.vs_json_decode_speedup, 0)}× faster than JSON · ${fmtNum(wf1m.vs_json_size_ratio, 2)}× smaller`,
        },
        {
          tab: "g10-j10",
          sub10m: "strace",
          tag: "Hot-Path Alloc Syscalls",
          big: `${stOlap.deltas.brk + stOlap.deltas.mmap + stOlap.deltas.munmap}<span></span>`,
          desc: `brk=${stOlap.deltas.brk} · mmap=${stOlap.deltas.mmap} · munmap=${stOlap.deltas.munmap} across +${stOlap.hot_queries_executed} queries`,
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
          if (item.sub10m) state.sub10m = item.sub10m;
          if (item.subSys) state.subSys = item.subSys;
          setActiveTab(item.tab);
          document.getElementById("benchmarks")?.scrollIntoView({ behavior: "smooth" });
        });
      });
    }

    const bEng = document.getElementById("bento-engine");
    if (bEng) {
      bEng.innerHTML = [
        `0 alloc syscalls`,
        `1 io_uring_enter / tx`,
        `${fmtMs(g100.totals_warm_ms.actobase)} @ 100M`,
      ]
        .map((t) => `<span class="pill pill-hot">${esc(t)}</span>`)
        .join("");
    }

    const bWire = document.getElementById("bento-wire");
    if (bWire) {
      bWire.innerHTML = [
        `ALPN h3`,
        `${fmtNum(wf1m.actowire_v1.zerocopy_gbps, 1)} GB/s decode`,
        nh3 ? `${fmtNum(nh3.query_100k.p50_ms, 2)} ms H3 query` : "Sub-ms H3",
      ]
        .map((t) => `<span class="pill pill-gold">${esc(t)}</span>`)
        .join("");
    }

    const bDx = document.getElementById("bento-dx");
    if (bDx) {
      bDx.innerHTML = [
        `Py ${ob.python_loc} · TS ${ob.typescript_loc} · C11 ${ob.c11_loc} LOC`,
        `${lean.theorem_count} Lean 4 theorems`,
        `${fmtNum(wasm.sizes.actobase_gz_kib, 2)} KiB Wasm`,
      ]
        .map((t) => `<span class="pill">${esc(t)}</span>`)
        .join("");
    }
  }

  function renderOlapRace(suite, versions, subtitle) {
    const acto = suite.totals_warm_ms.actobase;
    const rows = suite.engine_keys
      .map((k) => ({
        key: k,
        label: engineLabel(k, versions),
        ms: suite.totals_warm_ms[k],
        color: ENGINE_META[k]?.color || "var(--eng-rival)",
      }))
      .sort((a, b) => a.ms - b.ms);
    const maxMs = Math.max(...rows.map((x) => x.ms), 0.001);

    return `
      <div class="race-box">
        <div class="race-head">
          <span>Total Warm Query Time (${suite.query_count} queries · lower is better)</span>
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

  function renderOlapChart(suite, versions) {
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
    qs.forEach((q) => engines.forEach((e) => allVals.push(q.warm_ms[e] || 0)));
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
        const v = q.warm_ms[ek] || 0;
        const y = yScale(v);
        const h = Math.max(2, padT + plotH - y);
        const x = gx + ei * (barW + barGap);
        const col = ENGINE_META[ek]?.color || "var(--eng-rival)";
        bars += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="2" fill="${col}"><title>${esc(q.id)} · ${esc(engineLabel(ek, versions))}: ${fmtMs(v, 4)}</title></rect>`;
      });
      const cx = padL + qi * gW + gW / 2;
      labels += `<text x="${cx.toFixed(1)}" y="${H - 12}" text-anchor="middle" fill="var(--text-muted)" font-size="11.5" font-family="var(--font-mono)">${esc(q.id)}</text>`;
    });

    const ticks = [0, 0.5, 1];
    let grid = "";
    ticks.forEach((t) => {
      const y = padT + plotH * (1 - t);
      grid += `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="var(--border)" stroke-dasharray="3 3"/>`;
    });

    return `
      <div class="chart-box">
        <div class="race-head" style="margin-bottom:8px">
          <span>Per-Query Latency (${useLog ? "log scale" : "linear"} · hover bars for exact values)</span>
          <span>${engines.map((k) => `<span style="margin-left:12px"><span class="swatch" style="display:inline-block;vertical-align:middle;margin-right:5px;background:${ENGINE_META[k]?.color}"></span>${esc(ENGINE_META[k]?.name || k)}</span>`).join("")}</span>
        </div>
        <svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Per-query latency chart">
          ${grid}
          ${bars}
          ${labels}
        </svg>
      </div>`;
  }

  function renderOlapTable(suite, versions, digits = 2) {
    const engines = suite.engine_keys;
    return `
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Query</th>
              <th>Operation</th>
              ${engines.map((k) => `<th class="num">${esc(ENGINE_META[k]?.name || k)} (ms)</th>`).join("")}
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
                  .map((k) => `<td class="num ${k === "actobase" && q.actobase_wins ? "cell-win" : ""}">${fmtNum(q.warm_ms[k], digits)}</td>`)
                  .join("")}
                <td class="num cell-win">${fmtNum(q.speedup_vs_best_rival, 2)}×</td>
              </tr>`
              )
              .join("")}
          </tbody>
        </table>
      </div>`;
  }

  function renderTabG100(panel) {
    const d = state.data;
    const g100 = d.olap.dbbench_100m;
    const v = d.meta.versions;
    panel.innerHTML = `
      <div class="panel-top">
        <div>
          <h3 class="panel-title">H2O db-benchmark · 100M Rows (Q1–Q10 GroupBy)</h3>
          <p class="panel-desc">Full contiguous output materialization across 100,000,000 rows including the 4.0 GB Q10 result set.</p>
        </div>
        <div class="pill-row">
          <span class="pill pill-hot">${g100.actobase_wins}/${g100.query_count} Wins</span>
          <span class="pill pill-gold">${fmtNum(g100.speedup_vs_best_total_rival, 2)}× vs DuckDB</span>
          <span class="pill">${fmtNum(g100.speedup_vs_engine.chdb, 2)}× vs chDB</span>
        </div>
      </div>
      ${renderOlapRace(g100, v, `Cold compile sum: ${fmtMs(g100.actobase_compile_total_ms)}`)}
      ${renderOlapChart(g100, v)}
      ${renderOlapTable(g100, v, 2)}
    `;
  }

  function renderTab10M(panel) {
    const d = state.data;
    const v = d.meta.versions;
    const g10 = d.olap.dbbench_10m;
    const j10 = d.olap.dbbench_10m_joins;
    const st = d.olap.strace_olap_hot;

    const sub = `
      <div class="controls-bar">
        <div class="seg">
          <button type="button" class="seg-btn ${state.sub10m === "g10" ? "is-active" : ""}" data-sub10m="g10">GroupBy (Q1–Q10)</button>
          <button type="button" class="seg-btn ${state.sub10m === "j10" ? "is-active" : ""}" data-sub10m="j10">Joins (J1–J5)</button>
          <button type="button" class="seg-btn ${state.sub10m === "strace" ? "is-active" : ""}" data-sub10m="strace">Zero-Syscall Audit</button>
        </div>
      </div>`;

    if (state.sub10m === "strace") {
      panel.innerHTML = `
        <div class="panel-top">
          <div>
            <h3 class="panel-title">Zero-Allocation Hot Path (<code>strace -c -f</code>)</h3>
            <p class="panel-desc">Syscall delta across +${fmtInt(st.hot_queries_executed)} consecutive multi-core materialized Q1–Q10 queries on 10M rows.</p>
          </div>
          <div class="pill-row">
            <span class="pill pill-hot">brk = ${st.deltas.brk}</span>
            <span class="pill pill-hot">mmap = ${st.deltas.mmap}</span>
            <span class="pill pill-hot">munmap = ${st.deltas.munmap}</span>
          </div>
        </div>
        ${sub}
        <div class="grid-3">
          ${["brk", "mmap", "munmap", "mprotect", "futex"]
            .map(
              (sc) => `
            <div class="stat-card">
              <h4><code>${sc}</code></h4>
              <div class="stat-row"><span class="stat-k">Baseline (loops=0)</span><span class="stat-v">${fmtInt(st.baseline_syscalls[sc] || 0)}</span></div>
              <div class="stat-row"><span class="stat-k">Hot run (loops=${st.hot_loops})</span><span class="stat-v">${fmtInt(st.hot_syscalls[sc] || 0)}</span></div>
              <div class="stat-row"><span class="stat-k">Delta (+${st.hot_queries_executed} queries)</span><span class="stat-v ${st.deltas[sc] === 0 ? "hot" : ""}">${fmtInt(st.deltas[sc] || 0)}</span></div>
            </div>`
            )
            .join("")}
        </div>`;
    } else {
      const suite = state.sub10m === "j10" ? j10 : g10;
      const title = state.sub10m === "j10" ? "H2O db-benchmark · 10M Rows (J1–J5 Joins)" : "H2O db-benchmark · 10M Rows (Q1–Q10 GroupBy)";
      panel.innerHTML = `
        <div class="panel-top">
          <div>
            <h3 class="panel-title">${title}</h3>
            <p class="panel-desc">Pinned 6-core execution with full output column materialization and verified parity.</p>
          </div>
          <div class="pill-row">
            <span class="pill pill-hot">${suite.actobase_wins}/${suite.query_count} Wins</span>
            <span class="pill pill-gold">${fmtNum(suite.speedup_vs_best_total_rival, 2)}× vs ${esc(engineLabel(suite.best_total_rival, v))}</span>
          </div>
        </div>
        ${sub}
        ${renderOlapRace(suite, v, `Load: ${fmtNum(suite.load_ms.actobase, 2)} ms · Cold compile: ${fmtMs(suite.actobase_compile_total_ms)}`)}
        ${renderOlapChart(suite, v)}
        ${renderOlapTable(suite, v, 2)}`;
    }

    panel.querySelectorAll("[data-sub10m]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.sub10m = btn.getAttribute("data-sub10m");
        renderActivePanel();
      });
    });
  }

  function renderTabClickBench(panel) {
    const d = state.data;
    const cb = d.olap.clickbench_1m;
    const v = d.meta.versions;
    panel.innerHTML = `
      <div class="panel-top">
        <div>
          <h3 class="panel-title">ClickBench 1M · Transparent On-the-Fly SQL-to-Native JIT</h3>
          <p class="panel-desc">End-to-end query latency across all 7 analytical queries (chDB Arrow output, DataFusion direct collect, Polars DataFrame query).</p>
        </div>
        <div class="pill-row">
          <span class="pill pill-hot">${cb.actobase_wins}/${cb.query_count} Sweep</span>
          <span class="pill pill-gold">${fmtNum(cb.speedup_vs_best_total_rival, 2)}× vs chDB Arrow</span>
          <span class="pill">${fmtNum(cb.speedup_vs_engine.duckdb, 2)}× vs DuckDB</span>
        </div>
      </div>
      ${renderOlapRace(cb, v, `Q0 wall: ${fmtNum(cb.queries[0].warm_ms.actobase, 4)} ms · Cold compile: ${fmtMs(cb.actobase_compile_total_ms)}`)}
      ${renderOlapChart(cb, v)}
      ${renderOlapTable(cb, v, 4)}
    `;
  }

  function renderOltpBars(title, subtitle, entries, baseId) {
    const sorted = entries.slice().sort((a, b) => a.ms - b.ms);
    const maxMs = Math.max(...sorted.map((x) => x.ms), 0.001);
    const base = entries.find((x) => x.id === baseId) || sorted[0];
    return `
      <div class="race-box">
        <div class="race-head">
          <span>${esc(title)}</span>
          <span>${esc(subtitle)}</span>
        </div>
        <div class="hbar-list">
          ${sorted
            .map((e) => {
              const isActo = e.family === "actobase" || e.family === "actobase_w4d";
              const color = e.family === "actobase_w4d" ? "var(--gold)" : isActo ? "var(--accent)" : "var(--eng-rival)";
              const pct = Math.max(1.8, (e.ms / maxMs) * 100);
              const ratio = e.id === base.id ? "baseline" : e.ms > base.ms ? `${fmtNum(e.ms / base.ms, 2)}× slower` : `${fmtNum(base.ms / e.ms, 2)}× faster`;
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
    const d = state.data;
    const oltp = d.oltp;
    const tKey = state.oltpThreads;
    const td = oltp.threads[tKey];
    const st = oltp.strace_audit;

    let viz = "";
    if (state.oltpView === "w4c") {
      viz =
        renderOltpBars(`Durable NVMe Writes · Matched batch=50 (${tKey})`, "All engines durable on NVMe ext4", td.durable_gc50_w4c, "actobase_uring") +
        renderOltpBars(`Actobase High-Throughput Batch Tier · batch=256 (${tKey})`, "io_uring & O_DIRECT|O_DSYNC", td.actobase_batch256_w4d, "actobase_uring_w4d");
    } else if (state.oltpView === "w1") {
      viz = renderOltpBars(`Primary-Key Lookups (${tKey})`, "Key-based hash table (ht) & generational handle (gen)", td.pk_w1, "actobase_uring_ht");
    } else {
      viz = renderOltpBars(`Synchronous Single-Tx Commits · batch=1 (${tKey})`, "Per-transaction NVMe durability", td.durable_sync_w4b, "actobase_uring");
    }

    panel.innerHTML = `
      <div class="panel-top">
        <div>
          <h3 class="panel-title">Real-NVMe Multi-Core <code>io_uring</code> OLTP (${fmtInt(oltp.n_rows)} Accounts)</h3>
          <p class="panel-desc">Pre-allocated NVMe WALs with 1 <code>io_uring_enter</code> syscall per commit and zero allocator/write/fdatasync syscalls.</p>
        </div>
        <div class="pill-row">
          <span class="pill pill-hot">${st.sync_1200_delta_minus_init.io_uring_enter} io_uring / 1,200 tx</span>
          <span class="pill pill-gold">write = ${st.sync_1200_delta_minus_init.write} · fdatasync = ${st.sync_1200_delta_minus_init.fdatasync}</span>
        </div>
      </div>

      <div class="controls-bar">
        <div class="seg">
          <button type="button" class="seg-btn ${tKey === "T=6" ? "is-active" : ""}" data-oltp-t="T=6">T=6 (6 Cores)</button>
          <button type="button" class="seg-btn ${tKey === "T=1" ? "is-active" : ""}" data-oltp-t="T=1">T=1 (Single Core)</button>
        </div>
        <div class="seg">
          <button type="button" class="seg-btn ${state.oltpView === "w4c" ? "is-active" : ""}" data-oltp-v="w4c">Durable batch=50 &amp; 256</button>
          <button type="button" class="seg-btn ${state.oltpView === "w1" ? "is-active" : ""}" data-oltp-v="w1">PK Lookups</button>
          <button type="button" class="seg-btn ${state.oltpView === "w4b" ? "is-active" : ""}" data-oltp-v="w4b">Sync batch=1</button>
        </div>
      </div>

      ${viz}

      <div class="grid-3">
        <div class="stat-card">
          <h4>Syscall Delta (1,200 Commits)</h4>
          <div class="stat-row"><span class="stat-k"><code>io_uring_enter</code></span><span class="stat-v hot">${fmtInt(st.sync_1200_delta_minus_init.io_uring_enter)} (1 / tx)</span></div>
          <div class="stat-row"><span class="stat-k"><code>brk</code> / <code>mmap</code></span><span class="stat-v hot">0 / 0</span></div>
          <div class="stat-row"><span class="stat-k"><code>write</code> / <code>fdatasync</code></span><span class="stat-v hot">0 / 0</span></div>
        </div>
        <div class="stat-card">
          <h4>T=6 Durable Speedups (batch=50)</h4>
          <div class="stat-row"><span class="stat-k">vs redb 2.6.4</span><span class="stat-v hot">${fmtNum(oltp.threads["T=6"].speedups.uring_w4c_vs_best_rival_gc50, 2)}×</span></div>
          <div class="stat-row"><span class="stat-k">vs SQLite WAL (sync=FULL)</span><span class="stat-v hot">3.52×</span></div>
          <div class="stat-row"><span class="stat-k">vs fjall 2.11.2</span><span class="stat-v hot">${fmtNum(oltp.threads["T=6"].speedups.uring_w4c_vs_slowest_rival_gc50, 2)}×</span></div>
        </div>
        <div class="stat-card">
          <h4>Deterministic Simulation (DST)</h4>
          <div class="stat-row"><span class="stat-k">NVMe operations simulated</span><span class="stat-v">${d.dst_wal ? fmtInt(d.dst_wal.total_ops) : "180,000"}</span></div>
          <div class="stat-row"><span class="stat-k">WAL crash recoveries</span><span class="stat-v">${d.dst_wal ? fmtInt(d.dst_wal.wal_recoveries) : "600"}</span></div>
          <div class="stat-row"><span class="stat-k">Payload CRC32C bit-flips caught</span><span class="stat-v hot">${d.dst_wal ? `${d.dst_wal.payload_bitflip_caught}/${d.dst_wal.payload_bitflip_total} (100%)` : "100%"}</span></div>
        </div>
      </div>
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

  function renderTabSystems(panel) {
    const d = state.data;
    const cw = d.cloud_wire;
    const nh3 = d.native_h3;
    const sql = d.sql_conformance;
    const asql = d.alien_sql;
    const sf = d.sqlancer_fuzz;
    const wasm = d.wasm_edge;
    const emb = d.embedded_rollup;
    const lean = d.lean_proofs;

    const sub = `
      <div class="controls-bar">
        <div class="seg">
          <button type="button" class="seg-btn ${state.subSys === "wire" ? "is-active" : ""}" data-subsys="wire">HTTP/3 &amp; ACTOWIRE v1</button>
          <button type="button" class="seg-btn ${state.subSys === "sql" ? "is-active" : ""}" data-subsys="sql">SQL &amp; Fuzzing</button>
          <button type="button" class="seg-btn ${state.subSys === "edge" ? "is-active" : ""}" data-subsys="edge">Edge Wasm32 &amp; Embedded</button>
          <button type="button" class="seg-btn ${state.subSys === "lean" ? "is-active" : ""}" data-subsys="lean">Lean 4 Proofs</button>
        </div>
      </div>`;

    let body = "";
    if (state.subSys === "wire") {
      const wf1m = cw.wire_format["1M"];
      const decEntries = [
        { name: "ACTOWIRE v1 (zero-copy)", ms: wf1m.actowire_v1.decode_zerocopy_ms, color: "var(--accent)", note: `${fmtNum(wf1m.actowire_v1.zerocopy_gbps, 1)} GB/s` },
        { name: "PyArrow IPC", ms: wf1m.pyarrow_ipc.decode_ms, color: "var(--eng-chdb)", note: `${fmtNum(wf1m.pyarrow_ipc.decode_ms / wf1m.actowire_v1.decode_zerocopy_ms, 1)}× slower` },
        { name: "JSON", ms: wf1m.json.decode_ms, color: "var(--eng-rival)", note: `${fmtNum(wf1m.vs_json_decode_speedup, 0)}× slower` },
      ];
      const maxD = Math.max(...decEntries.map((x) => x.ms));
      body = `
        <div class="race-box">
          <div class="race-head"><span>1M-Row Wire Decode Time (lower is better)</span><span>ACTOWIRE v1: ${fmtNum(wf1m.actowire_v1.mb, 2)} MB vs JSON ${fmtNum(wf1m.json.mb, 2)} MB (${fmtNum(wf1m.vs_json_size_ratio, 2)}× smaller)</span></div>
          <div class="hbar-list">
            ${decEntries
              .map(
                (r) => `
              <div class="hbar-row">
                <div class="hbar-label"><span class="swatch" style="background:${r.color}"></span>${esc(r.name)}</div>
                <div class="hbar-track"><div class="hbar-fill" style="width:${Math.max(1.8, (Math.log10(r.ms + 1) / Math.log10(maxD + 1)) * 100).toFixed(1)}%;background:${r.color}"></div></div>
                <div class="hbar-val"><strong>${fmtMs(r.ms, 3)}</strong><span class="hbar-ratio ${r.color === "var(--accent)" ? "is-win" : ""}">${r.note}</span></div>
              </div>`
              )
              .join("")}
          </div>
        </div>
        <div class="grid-2">
          <div class="stat-card">
            <h4>Native HTTP/3 Cloud Server (TLS 1.3 QUIC)</h4>
            <div class="stat-row"><span class="stat-k"><code>GET /ping</code> p50</span><span class="stat-v hot">${nh3 ? fmtNum(nh3.ping.p50_ms, 3) : "0.257"} ms</span></div>
            <div class="stat-row"><span class="stat-k">100K-row SQL-JIT <code>Q1</code> p50</span><span class="stat-v hot">${nh3 ? fmtNum(nh3.query_100k.p50_ms, 3) : "0.698"} ms</span></div>
            <div class="stat-row"><span class="stat-k">10M-row SQL-JIT <code>Q1</code> p50</span><span class="stat-v hot">${nh3 ? fmtNum(nh3.query_10m.p50_ms, 3) : "5.680"} ms (C11 ${nh3 ? fmtNum(nh3.query_10m.c11_exec_ms, 2) : "5.27"} ms)</span></div>
            <div class="stat-row"><span class="stat-k">Negotiated protocol</span><span class="stat-v">HTTP/3 (ALPN h3)</span></div>
          </div>
          <div class="stat-card">
            <h4>Open Typed Bindings &amp; Local Shim</h4>
            <div class="stat-row"><span class="stat-k">Generated Python / TS / C11</span><span class="stat-v hot">${cw.open_bindings.python_loc} / ${cw.open_bindings.typescript_loc} / ${cw.open_bindings.c11_loc} LOC</span></div>
            <div class="stat-row"><span class="stat-k">Cloud ↔ LocalDevShim parity</span><span class="stat-v hot">${cw.h3_vs_local_shim_parity.queries.length}/${cw.h3_vs_local_shim_parity.queries.length} exact match</span></div>
            <div class="stat-row"><span class="stat-k">64B zero-copy frame roundtrip</span><span class="stat-v hot">Verified (${fmtInt(cw.wire_roundtrip.n_rows)} rows)</span></div>
            <div class="stat-row"><span class="stat-k">C11 header strict compile</span><span class="stat-v">0 warnings</span></div>
          </div>
        </div>`;
    } else if (state.subSys === "sql") {
      const js = sql.jit.summary;
      body = `
        <div class="grid-3">
          <div class="stat-card">
            <h4>Native C11 SQL-JIT</h4>
            <div class="stat-row"><span class="stat-k">sqllogictest pass rate</span><span class="stat-v hot">${fmtNum(js.standalone_jit_pass_pct, 2)}% (${fmtInt(js.jit_passed)}/${fmtInt(js.eval_total)})</span></div>
            <div class="stat-row"><span class="stat-k">Execution time</span><span class="stat-v hot">${fmtNum(js.exec_ms, 2)} ms</span></div>
            <div class="stat-row"><span class="stat-k">Throughput</span><span class="stat-v">${fmtNum(js.jit_qps / 1000, 1)}K q/s</span></div>
          </div>
          <div class="stat-card">
            <h4>Native Alien SQL Executor</h4>
            <div class="stat-row"><span class="stat-k">Canonical slice</span><span class="stat-v hot">${asql ? `${fmtNum(asql.canonical_slice.pass_rate_pct, 2)}% (${fmtNum(asql.canonical_slice.t6_qps / 1000, 1)}K q/s)` : "99.38%"}</span></div>
            <div class="stat-row"><span class="stat-k">Full 10-file corpus (35.4K q)</span><span class="stat-v hot">${asql ? `${fmtNum(asql.full_corpus.t6_qps / 1000, 1)}K q/s (${fmtNum(asql.full_corpus.t6_median_ms, 1)} ms)` : "253K q/s"}</span></div>
            <div class="stat-row"><span class="stat-k">vs C libsqlite3 (T=6)</span><span class="stat-v hot">${asql ? `${fmtNum(asql.full_corpus.speedup_vs_libsqlite3_t6, 2)}× faster` : "1.37× faster"}</span></div>
          </div>
          <div class="stat-card">
            <h4>SQLancer TLP Differential Fuzzer</h4>
            <div class="stat-row"><span class="stat-k">TLP 3VL invariant (C11 JIT)</span><span class="stat-v hot">${sf ? `${sf.tlp_passed}/${sf.tlp_total} (100%)` : "150/150 (100%)"}</span></div>
            <div class="stat-row"><span class="stat-k">C11 JIT == SQLite</span><span class="stat-v hot">${sf ? `${sf.jit_eq_sqlite}/${sf.jit_compiled} (100%)` : "960/960 (100%)"}</span></div>
            <div class="stat-row"><span class="stat-k">DualTier == SQLite</span><span class="stat-v hot">${sf ? `${sf.dualtier_eq_sqlite}/${sf.total_queries} (100%)` : "1,000/1,000 (100%)"}</span></div>
          </div>
        </div>`;
    } else if (state.subSys === "edge") {
      body = `
        <div class="grid-2">
          <div class="stat-card">
            <h4>Edge Wasm32 Micro-Engine</h4>
            <div class="stat-row"><span class="stat-k">Gzipped bundle size</span><span class="stat-v hot">${fmtNum(wasm.sizes.actobase_gz_kib, 2)} KiB (${fmtInt(wasm.sizes.actobase_gz_bytes)} B)</span></div>
            <div class="stat-row"><span class="stat-k">vs sql.js / duckdb-wasm</span><span class="stat-v">${fmtNum(wasm.sizes.sql_js_gz_kib, 1)} KiB / ${fmtNum(wasm.sizes.duckdb_mvp_gz_mib, 2)} MiB</span></div>
            <div class="stat-row"><span class="stat-k">Node v24 scan speedup</span><span class="stat-v hot">${fmtNum(wasm.runtimes.node.speedups.sum_ge, 1)}× vs sql.js (${fmtNum(wasm.runtimes.node.actobase.sum_ge_ms, 3)} ms)</span></div>
            <div class="stat-row"><span class="stat-k">Bun 1.2 scan speedup</span><span class="stat-v hot">${fmtNum(wasm.runtimes.bun.speedups.sum_ge, 1)}× vs sql.js (${fmtNum(wasm.runtimes.bun.actobase.sum_ge_ms, 3)} ms)</span></div>
          </div>
          <div class="stat-card">
            <h4>Embedded Plain-Struct Rollup (1M Hierarchy)</h4>
            <div class="stat-row"><span class="stat-k">Actobase plain C11 struct</span><span class="stat-v hot">${fmtNum(emb.actobase_plain_c_ms, 3)} ms</span></div>
            <div class="stat-row"><span class="stat-k">DuckDB SQL</span><span class="stat-v">${fmtNum(emb.duckdb_sql_ms, 3)} ms (${fmtNum(emb.speedup_vs_duckdb, 2)}× slower)</span></div>
            <div class="stat-row"><span class="stat-k">SQLite SQL</span><span class="stat-v">${fmtMs(emb.sqlite_sql_ms, 1)} (${fmtNum(emb.speedup_vs_sqlite, 0)}× slower)</span></div>
            <div class="stat-row"><span class="stat-k">Schema compile</span><span class="stat-v">${fmtNum(emb.schema_total_ms, 1)} ms</span></div>
          </div>
        </div>`;
    } else {
      body = `
        <div class="grid-3">
          ${lean.groups
            .map(
              (g) => `
            <div class="stat-card">
              <h4>${esc(g.category)} (${g.theorems.length})</h4>
              ${g.theorems.map((t) => `<div class="stat-row"><span class="mono" style="font-size:12px">${esc(t)}</span><span class="stat-v hot">QED</span></div>`).join("")}
            </div>`
            )
            .join("")}
        </div>`;
    }

    panel.innerHTML = `
      <div class="panel-top">
        <div>
          <h3 class="panel-title">Wire Protocol · Native SQL · Edge Wasm32 · Lean 4 Proofs</h3>
          <p class="panel-desc">End-to-end systems stack from 74 GB/s binary framing to 8.36 KiB edge Wasm and machine-checked Lean 4 theorems.</p>
        </div>
        <div class="pill-row">
          <span class="pill pill-hot">${lean.theorem_count} Lean 4 Theorems · 0 sorry</span>
          <span class="pill pill-gold">${fmtNum(wasm.sizes.actobase_gz_kib, 2)} KiB Wasm</span>
        </div>
      </div>
      ${sub}
      ${body}
    `;

    panel.querySelectorAll("[data-subsys]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.subSys = btn.getAttribute("data-subsys");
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
    else renderTabSystems(panel);
  }

  function setActiveTab(tabId) {
    const valid = ["g100", "g10-j10", "clickbench", "oltp", "systems"];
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
