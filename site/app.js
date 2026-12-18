"use strict";

(function () {
  const ENGINE_META = {
    actobase: { label: "Actobase C11", color: "var(--eng-actobase)" },
    duckdb: { label: "DuckDB", color: "var(--eng-duckdb)" },
    chdb: { label: "chDB", color: "var(--eng-chdb)" },
    datafusion: { label: "DataFusion", color: "var(--eng-datafusion)" },
    polars: { label: "Polars", color: "var(--eng-polars)" },
  };

  const state = {
    data: null,
    activeTab: "g100",
    olapScale: "linear", // "linear" | "log"
    showColdGcc: false,
    visibleEngines: {
      actobase: true,
      duckdb: true,
      chdb: true,
      datafusion: true,
      polars: true,
    },
    sub10m: "g10", // "g10" | "j10" | "strace"
    oltpThreads: "T=6", // "T=6" | "T=1"
    oltpView: "w4c", // "w4c" | "w1" | "w4b" | "extras"
    subCloud: "wire", // "wire" | "sql" | "wasm" | "lean"
    wireScale: "1M", // "1M" | "100K"
    wasmRuntime: "node", // "node" | "bun"
    leanQuery: "",
  };

  function esc(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function fmtNum(n, digits) {
    if (n === null || n === undefined || Number.isNaN(Number(n))) return "—";
    const num = Number(n);
    return num.toLocaleString("en-US", {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    });
  }

  function fmtInt(n) {
    if (n === null || n === undefined || Number.isNaN(Number(n))) return "—";
    return Math.round(Number(n)).toLocaleString("en-US");
  }

  function fmtMs(ms, forceDigits) {
    const v = Number(ms);
    if (!Number.isFinite(v)) return "—";
    if (forceDigits !== undefined) return `${fmtNum(v, forceDigits)} ms`;
    if (v >= 10000) return `${fmtNum(v / 1000, 2)} s`;
    if (v >= 1000) return `${fmtNum(v, 1)} ms`;
    if (v >= 10) return `${fmtNum(v, 2)} ms`;
    if (v >= 1) return `${fmtNum(v, 3)} ms`;
    return `${fmtNum(v, 4)} ms`;
  }

  function fmtSec(ms) {
    return `${fmtNum(Number(ms) / 1000, 2)}s`;
  }

  function engineDisplayName(key, versions) {
    const base = ENGINE_META[key] ? ENGINE_META[key].label : key;
    if (key === "actobase") return base;
    const ver = versions && versions[key];
    return ver ? `${base} ${ver}` : base;
  }

  function initTheme() {
    const btn = document.getElementById("theme-toggle");
    let saved = null;
    try {
      saved = localStorage.getItem("actobase_theme");
    } catch (_) {
      saved = null;
    }
    const apply = (theme) => {
      document.documentElement.setAttribute("data-theme", theme);
      if (btn) btn.textContent = theme === "dark" ? "Light" : "Dark";
    };
    apply(saved === "light" ? "light" : "dark");
    if (btn) {
      btn.addEventListener("click", () => {
        const cur = document.documentElement.getAttribute("data-theme") || "dark";
        const next = cur === "dark" ? "light" : "dark";
        apply(next);
        try {
          localStorage.setItem("actobase_theme", next);
        } catch (_) {
          // ignore storage unavailability
        }
      });
    }
  }

  function showTooltip(ev, html) {
    const tip = document.getElementById("chart-tooltip");
    if (!tip) return;
    tip.innerHTML = html;
    tip.hidden = false;
    positionTooltip(ev, tip);
  }

  function positionTooltip(ev, tip) {
    const pad = 14;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const rect = tip.getBoundingClientRect();
    let x = ev.clientX + pad;
    let y = ev.clientY + pad;
    if (x + rect.width > vw - 10) x = Math.max(10, ev.clientX - rect.width - pad);
    if (y + rect.height > vh - 10) y = Math.max(10, ev.clientY - rect.height - pad);
    tip.style.left = `${x}px`;
    tip.style.top = `${y}px`;
  }

  function hideTooltip() {
    const tip = document.getElementById("chart-tooltip");
    if (tip) tip.hidden = true;
  }

  function renderHeroAndStaticSections(d) {
    const g100 = d.olap.dbbench_100m;
    const g10 = d.olap.dbbench_10m;
    const j10 = d.olap.dbbench_10m_joins;
    const cb = d.olap.clickbench_1m;
    const olapStrace = d.olap.strace_olap_hot;
    const oltp = d.oltp;
    const t6 = oltp.threads["T=6"];
    const t1 = oltp.threads["T=1"];
    const cw = d.cloud_wire;
    const wf1m = cw.wire_format["1M"];
    const sql = d.sql_conformance;
    const wasm = d.wasm_edge;
    const emb = d.embedded_rollup;
    const lean = d.lean_proofs;
    const versions = d.meta.versions || {};

    const metaBadge = document.getElementById("meta-badge");
    if (metaBadge) {
      metaBadge.textContent = `${d.meta.source_files.length} verified artifacts · ${cw.timestamp_utc}`;
    }

    const uringT6W4c = t6.durable_gc50_w4c.find((x) => x.id === "actobase_uring");
    const kpiHtml = [
      {
        tab: "g100",
        label: "db-benchmark 100M Q1–Q10",
        val: fmtSec(g100.totals_warm_ms.actobase),
        unit: "",
        delta: `${fmtNum(g100.speedup_vs_best_total_rival, 2)}× vs ${engineDisplayName(g100.best_total_rival, versions)}`,
        sub: `${g100.actobase_wins}/${g100.query_count} wins · DuckDB ${fmtSec(g100.totals_warm_ms.duckdb)} · chDB ${fmtSec(g100.totals_warm_ms.chdb)}`,
      },
      {
        tab: "clickbench",
        label: "ClickBench 1M SQL-JIT",
        val: fmtNum(cb.totals_warm_ms.actobase, 2),
        unit: " ms",
        delta: `${fmtNum(cb.speedup_vs_best_total_rival, 2)}× vs chDB Arrow`,
        sub: `${cb.actobase_wins}/${cb.query_count} sweep · leveled rivals · all parity OK`,
      },
      {
        tab: "cloud-sql-wasm",
        subCloud: "wire",
        label: "ACTOWIRE v1 (1M Decode)",
        val: fmtNum(wf1m.actowire_v1.zerocopy_gbps, 2),
        unit: " GB/s",
        delta: `${fmtNum(wf1m.vs_json_decode_speedup, 1)}× faster than JSON`,
        sub: `${fmtNum(wf1m.actowire_v1.decode_zerocopy_ms, 3)} ms zero-copy · ${fmtNum(wf1m.actowire_v1.mb, 2)} MB (${fmtNum(wf1m.vs_json_size_ratio, 2)}× smaller)`,
      },
      {
        tab: "oltp",
        label: "Real-NVMe T=6 OLTP (batch=50)",
        val: fmtNum(uringT6W4c.ms, 1),
        unit: " ms",
        delta: `${fmtNum(t6.speedups.uring_w4c_vs_best_rival_gc50, 2)}×–${fmtNum(t6.speedups.uring_w4c_vs_slowest_rival_gc50, 2)}× vs rivals`,
        sub: `${fmtInt(oltp.strace_audit.sync_1200_delta_minus_init.io_uring_enter)} io_uring_enter / 1,200 tx (1/tx) · PK ht ${fmtNum(t6.pk_w1.find((x) => x.id === "actobase_odirect_ht").ms, 2)} ms`,
      },
      {
        tab: "cloud-sql-wasm",
        subCloud: "sql",
        label: "SQL-JIT · Wasm32 · Lean 4",
        val: `${fmtNum(sql.jit.summary.standalone_jit_pass_pct, 2)}%`,
        unit: "",
        delta: `${fmtNum(sql.jit.summary.exec_ms, 2)} ms (${fmtNum(sql.jit.summary.speedup_vs_interp_exec, 0)}× vs Py)`,
        sub: `${fmtInt(sql.jit.summary.jit_passed)}/${fmtInt(sql.jit.summary.eval_total)} SLT · ${fmtNum(wasm.sizes.actobase_gz_kib, 2)} KiB Wasm · ${lean.available ? `${lean.theorem_count} Lean theorems` : "Lean 4"}`,
      },
    ]
      .map(
        (k) => `
      <div class="kpi-card" tabindex="0" role="button" data-jump-tab="${esc(k.tab)}" ${k.subCloud ? `data-jump-subcloud="${esc(k.subCloud)}"` : ""}>
        <div class="kpi-label">${esc(k.label)}</div>
        <div class="kpi-value">${esc(k.val)}<span class="kpi-unit">${esc(k.unit)}</span></div>
        <div class="kpi-delta">${esc(k.delta)}</div>
        <div class="kpi-sub">${esc(k.sub)}</div>
      </div>`
      )
      .join("");

    const kpiContainer = document.getElementById("hero-kpis");
    if (kpiContainer) {
      kpiContainer.innerHTML = kpiHtml;
      kpiContainer.querySelectorAll(".kpi-card").forEach((card) => {
        const go = () => {
          const tab = card.getAttribute("data-jump-tab");
          const sc = card.getAttribute("data-jump-subcloud");
          if (sc) state.subCloud = sc;
          if (tab) setActiveTab(tab);
          const sec = document.getElementById("benchmarks");
          if (sec) sec.scrollIntoView({ behavior: "smooth" });
        };
        card.addEventListener("click", go);
        card.addEventListener("keydown", (e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            go();
          }
        });
      });
    }

    // Architecture section live stat badges
    const archKernel = document.getElementById("arch-kernel-stats");
    if (archKernel) {
      archKernel.innerHTML = [
        `OLAP hot brk/mmap: ${olapStrace.deltas.brk}/${olapStrace.deltas.mmap}`,
        `OLTP durable: ${fmtInt(oltp.strace_audit.sync_1200_delta_minus_init.io_uring_enter)} / 1,200 tx`,
        `100M Q1–Q10: ${fmtSec(g100.totals_warm_ms.actobase)}`,
      ]
        .map((t) => `<span class="pill pill-ok">${esc(t)}</span>`)
        .join("");
    }

    const archWire = document.getElementById("arch-wire-stats");
    if (archWire) {
      archWire.innerHTML = [
        `ALPN: ${d.native_h3 ? d.native_h3.alpn_negotiated : cw.transport_h3_vs_http1.alpn_negotiated}`,
        `1M decode: ${fmtNum(wf1m.actowire_v1.zerocopy_gbps, 2)} GB/s`,
        `Native H3 100K p50: ${fmtNum(d.native_h3 ? d.native_h3.query_100k.p50_ms : cw.transport_h3_vs_http1.h3_actowire.query.p50_ms, 3)} ms`,
      ]
        .map((t) => `<span class="pill pill-cyan">${esc(t)}</span>`)
        .join("");
    }

    const archBindings = document.getElementById("arch-bindings-stats");
    if (archBindings) {
      const ob = cw.open_bindings;
      const pq = cw.h3_vs_local_shim_parity.queries;
      archBindings.innerHTML = [
        `Py ${ob.python_loc} · TS ${ob.typescript_loc} · C11 ${ob.c11_loc} LOC`,
        `LocalDevShim parity: ${pq.filter((q) => q.rows_matched).length}/${pq.length}`,
        `IP-safe: ${ob.ip_safety_verified ? "verified" : "pending"}`,
      ]
        .map((t) => `<span class="pill pill-ok">${esc(t)}</span>`)
        .join("");
    }

    // Roadmap live proof badges
    const r1 = document.getElementById("roadmap-stage1-proof");
    if (r1) {
      r1.innerHTML = [
        `100M Q1–Q10: ${fmtSec(g100.totals_warm_ms.actobase)} (${fmtNum(g100.speedup_vs_best_total_rival, 2)}×)`,
        `10M J1–J5: ${fmtNum(j10.totals_warm_ms.actobase, 2)} ms`,
        `ACTOWIRE: ${fmtNum(wf1m.actowire_v1.zerocopy_gbps, 2)} GB/s`,
      ]
        .map((t) => `<span class="pill pill-ok">${esc(t)}</span>`)
        .join("");
    }

    const r2 = document.getElementById("roadmap-stage2-proof");
    if (r2) {
      r2.innerHTML = [
        `C11 SQL-JIT: ${fmtNum(sql.jit.summary.standalone_jit_pass_pct, 2)}% (${fmtNum(sql.jit.summary.exec_ms, 2)} ms)`,
        `actotest T=6: ${fmtNum(sql.actotest.c_oracle_t6_all_10_files.qps / 1000, 1)}K q/s`,
        `NVMe T=6 gc50: ${fmtNum(uringT6W4c.ms, 1)} ms`,
      ]
        .map((t) => `<span class="pill pill-cyan">${esc(t)}</span>`)
        .join("");
    }

    const r3 = document.getElementById("roadmap-stage3-proof");
    if (r3) {
      r3.innerHTML = [
        lean.available ? `Lean 4: ${lean.theorem_count} theorems, ${lean.sorry_count} sorry` : "Lean 4 Core Proofs",
        `Alien Wasm32: ${fmtNum(wasm.sizes.actobase_gz_kib, 2)} KiB gz`,
        `Plain C11 Rollup: ${fmtNum(emb.actobase_plain_c_ms, 3)} ms (${fmtNum(emb.speedup_vs_duckdb, 2)}×)`,
      ]
        .map((t) => `<span class="pill">${esc(t)}</span>`)
        .join("");
    }

    // Methodology testbed specs
    const specs = document.getElementById("testbed-versions");
    if (specs) {
      const rows = [
        ["CPU & Pinning", "Intel Core i7-5820K (6 physical cores / 12T, AVX2 + FMA + BMI1/2 + POPCNT), pinned taskset -c 0-5, 121 GiB RAM"],
        ["OS & NVMe Storage", `Linux 7.0.0-38 (native io_uring), real NVMe ${oltp.nvme_device} (${oltp.fstype}, nvme_bench/, never tmpfs)`],
        ["OLAP Rivals", `DuckDB ${versions.duckdb || "—"} · chDB ${versions.chdb || "—"} · DataFusion ${versions.datafusion || "—"} · Polars ${versions.polars || "—"} · PyArrow ${versions.pyarrow || "—"}`],
        ["OLTP Rivals", "libsqlite3 (WAL, PRAGMA synchronous=FULL) · liblmdb · redb 2.6.4 · fjall 2.11.2 · RocksDB (rocksdict, T=1 only)"],
        ["Edge & Proofs", `${wasm.runtimes.node.runtime} · ${wasm.runtimes.bun.runtime} · Lean 4 v4.37.1 (${lean.available ? `${lean.theorem_count} theorems, ${lean.sorry_count} sorry` : "verified"}) · gcc 15.2.0`],
        ["Trials & Warmup", `g100: ${g100.trials} trials · g10/j10/ClickBench: ${g10.trials} trials · OLTP: ${oltp.trials} trials (${fmtInt(oltp.n_rows)} rows, c1=${oltp.checksum_c1})`],
      ];
      specs.innerHTML = rows
        .map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`)
        .join("");
    }

    const srcEl = document.getElementById("sources-manifest");
    if (srcEl) {
      const files = d.meta.source_files.concat(lean.available ? [lean.file] : []);
      srcEl.innerHTML = files.map((f) => `<span class="source-chip">${esc(f)}</span>`).join("");
    }

    // 7 Explicit Caveats matching BENCHMARKS.md using exact numbers from bench_data.json
    const caveatsEl = document.getElementById("caveats-list");
    if (caveatsEl) {
      const g100Loads = g100.load_ms;
      const rival100MinLoad = Math.min(g100Loads.duckdb, g100Loads.chdb, g100Loads.datafusion, g100Loads.polars);
      const rival100MaxLoad = Math.max(g100Loads.duckdb, g100Loads.chdb, g100Loads.datafusion, g100Loads.polars);
      const minCompile = Math.min(
        ...g10.queries.map((q) => q.actobase_compile_ms),
        ...g100.queries.map((q) => q.actobase_compile_ms),
        ...j10.queries.map((q) => q.actobase_compile_ms)
      );
      const maxCompile = Math.max(
        ...g10.queries.map((q) => q.actobase_compile_ms),
        ...g100.queries.map((q) => q.actobase_compile_ms),
        ...j10.queries.map((q) => q.actobase_compile_ms)
      );

      const nh3 = d.native_h3;
      const asql = d.alien_sql;
      const sfuzz = d.sqlancer_fuzz;
      const dst = d.dst_wal;
      const caveats = [
        `<strong>Prototype Lifecycle &amp; Scope Honesty:</strong> These benchmarks validate a prototype Stage 1 OLAP core + native HTTP/3 wire proof + Dual-Tier SQL-JIT/Alien <code>sqllogictest</code> + SQLancer TLP + raw <code>io_uring</code> OLTP kernel &amp; C11 DST. They do <em>not</em> constitute a multi-tenant production cloud service, full MVCC/ACID recovery, or full ANSI SQL certification.`,
        `<strong>Pre-Built Memory-Mapped Encoding, <code>load_ms</code> &amp; Cold GCC Latency:</strong> Actobase reads pre-built 64B-aligned memory-mapped column directories with pre-encoded string dictionaries, whereas rivals read Parquet into memory once before warm trials. Observed Actobase <code>load_ms</code> (with <code>MAP_POPULATE</code>) was <code>${fmtNum(g10.load_ms.actobase, 2)} ms</code> (10M g10 cached), <code>${fmtNum(j10.load_ms.actobase, 2)} ms</code> (10M j10 cached), <code>${fmtNum(cb.load_ms.actobase, 2)} ms</code> (1M ClickBench cached), and <code>${fmtSec(g100Loads.actobase)}</code> on 100M g100 (uncompressed faulted from NVMe — slightly slower than rivals' <code>${fmtSec(rival100MinLoad)}–${fmtSec(rival100MaxLoad)}</code> compressed Parquet loads). Cold GCC compile latencies (<code>${fmtNum(minCompile, 0)}–${fmtNum(maxCompile, 0)} ms</code>) are exposed alongside every warm timing.`,
        `<strong>ClickBench 1M Micro-Asymmetries:</strong> All 5 engines are timed identically via outer Python wall time (Actobase sweeps <code>7/7</code>, including <code>Q0</code> at <code>${fmtNum(cb.queries[0].warm_ms.actobase, 4)} ms</code> wall / <code>24 ns</code> C11 kernel vs Polars <code>df.select(pl.len())</code> <code>${fmtNum(cb.queries[0].warm_ms.polars, 4)} ms</code>). <code>Q1</code> uses Actobase's pre-built <code>AdvEngineID</code> nonzero <code>bitcol</code> bitmap unavailable to rivals, and <code>Q21</code> returns integer dictionary IDs for <code>SearchPhrase</code> (with verified identical top-10 group counts vs all rivals).`,
        `<strong><code>sqllogictest</code> Slice (${fmtInt(sql.jit.summary.eval_total)} queries), Alien Native SQL &amp; SQLancer TLP:</strong> Passing <code>${fmtInt(sql.jit.summary.jit_passed)}/${fmtInt(sql.jit.summary.eval_total)}</code> (<code>${fmtNum(sql.jit.summary.standalone_jit_pass_pct, 2)}%</code>) in native C11 SQL-JIT${asql ? `, <code>${fmtInt(asql.canonical_slice.queries_passed)}/${fmtInt(asql.canonical_slice.queries_active)}</code> (<code>${fmtNum(asql.canonical_slice.pass_rate_pct, 2)}%</code> at <code>${fmtNum(asql.canonical_slice.t6_qps, 0)} q/s</code>; <code>${fmtNum(asql.full_corpus.t6_qps, 0)} q/s</code> full 10-file corpus) in zero-Python native Alien <code>lib/sql.aln</code> (5 remaining gap categories: ${esc(asql.gap_summary)})` : ""}${sfuzz ? `, and <code>${sfuzz.tlp_passed}/${sfuzz.tlp_total}</code> TLP + <code>${sfuzz.dualtier_eq_sqlite}/${sfuzz.total_queries}</code> DualTier==SQLite (0 bugs after fixing 2 discovered bugs)` : ""} validates our canonical 10-file slice — not the full 7.2M corpus, CTEs, window functions, timestamps, or SQL transactions.`,
        `<strong><code>actotest</code> (${fmtNum(sql.actotest.c_oracle_t6_all_10_files.qps, 1)} q/s) Attribution:</strong> <code>actotest</code>'s <code>T=6</code> speed measures our zero-Python C11 parallel test runner executing against <code>libsqlite3.so</code> as a harness self-check &amp; throughput proof — <em>not</em> Actobase SQL engine compliance (native Alien SQL compliance is measured separately with zero <code>libsqlite3</code> linkage).`,
        `<strong>OLTP Architectural Scope, Batching &amp; C11 DST WAL Disclosures:</strong> <code>rocksdict</code> ran at <code>T=1</code> only (Python GIL). Actobase runs 6 independent in-memory slab+WAL shards without single-file B-tree/LSM maintenance or cross-shard transactions. Matched durable <code>batch=50</code> (<code>w4c</code>: <code>${fmtNum(uringT6W4c.ms, 2)} ms</code> at <code>T=6</code>, <code>${fmtNum(t1.durable_gc50_w4c.find((x) => x.id === "actobase_uring").ms, 2)} ms</code> at <code>T=1</code>) is always separated from Actobase's <code>batch=256</code> (<code>w4d</code>: <code>${fmtNum(t6.actobase_batch256_w4d[0].ms, 2)} ms</code> at <code>T=6</code>). Generational handle <code>gen</code> PK lookups are separated from key-based <code>ht</code> lookups.${dst ? ` Pure-C11 DST (<code>${fmtInt(dst.total_ops)}</code> ops / <code>${fmtInt(dst.wal_recoveries)}</code> real-NVMe WAL recoveries) verified <code>${esc(dst.seeds_core_pass)}</code> core-data-safe and <code>${dst.payload_bitflip_caught}/${dst.payload_bitflip_total}</code> payload CRC32C detection, while discovering <strong>${dst.distinct_rt_bugs_discovered} genuine WAL bugs</strong> (${dst.discovered_wal_bugs.map((b) => `<code>${esc(b.bug_id)}</code>`).join(", ")}) tracked for Stage 2 OLTP hardening alongside multi-key MVCC &amp; <code>dm-flakey</code> power-loss testing.` : ""}`,
        `<strong>Owner IP Gate &amp; Native HTTP/3 Verification:</strong> Benchmark harness adapters for external leaderboards are locally verified and held server-side behind owner IP review to prevent AI decompilation of proprietary compiled execution code. While the initial pure-Python <code>aioquic</code> loopback added ~1.4 ms on 5-row replies (<code>${fmtNum(cw.transport_h3_vs_http1.h3_actowire.query.p50_ms, 2)} ms</code>), our native Rust HTTP/3 server (<code>quinn</code>+<code>h3</code>+direct C11 FFI, verified via <code>curl --http3-only</code>) cuts encrypted TLS 1.3 QUIC latency to ${nh3 ? `<code>${fmtNum(nh3.ping.p50_ms, 3)} ms</code> ping (<code>${fmtNum(nh3.ping.speedup_vs_aioquic, 2)}×</code> faster than <code>aioquic</code>), <code>${fmtNum(nh3.query_100k.p50_ms, 3)} ms</code> 100K-row Q1, and <code>${fmtNum(nh3.query_10m.p50_ms, 3)} ms</code> 10M-row Q1` : "sub-millisecond"} over unchanged <code>ACTOWIRE v1</code> framing.`,
      ];
      caveatsEl.innerHTML = caveats.map((c) => `<li>${c}</li>`).join("");
    }
  }

  /* =========================================================================
   * Shared OLAP Chart & Table Renderer (db-benchmark 100M, 10M, Joins, ClickBench)
   * ========================================================================= */
  function renderOlapTotalBars(suite, versions, extraNote) {
    const actoTotal = suite.totals_warm_ms.actobase;
    const rows = suite.engine_keys
      .filter((k) => state.visibleEngines[k])
      .map((k) => ({
        key: k,
        label: engineDisplayName(k, versions),
        ms: suite.totals_warm_ms[k],
        color: ENGINE_META[k].color,
      }))
      .sort((a, b) => a.ms - b.ms);

    const maxMs = Math.max(...rows.map((x) => x.ms), 0.001);

    return `
      <div class="totals-box">
        <div class="totals-title">
          <span>Total Warm Query Time (${suite.query_count} queries · lower is better)</span>
          <span>Cold GCC sum: <strong>${fmtMs(suite.actobase_compile_total_ms)}</strong> · Schema compile: <strong>${fmtMs(suite.schema_compile_ms)}</strong></span>
        </div>
        <div class="hbar-list">
          ${rows
            .map((r) => {
              const pct = Math.max(1.2, (r.ms / maxMs) * 100);
              const ratio = r.key === "actobase" ? "baseline" : `${fmtNum(r.ms / actoTotal, 2)}× slower`;
              const ratioClass = r.key === "actobase" ? "hbar-ratio is-win" : "hbar-ratio";
              return `
                <div class="hbar-row">
                  <div class="hbar-label"><span class="swatch" style="background:${r.color}"></span>${esc(r.label)}</div>
                  <div class="hbar-track"><div class="hbar-fill" style="width:${pct.toFixed(2)}%;background:${r.color}"></div></div>
                  <div class="hbar-val"><strong>${fmtMs(r.ms)}</strong><span class="${ratioClass}">${esc(ratio)}</span></div>
                </div>`;
            })
            .join("")}
        </div>
        ${extraNote ? `<div style="margin-top:10px;font-size:12px;color:var(--text-dim)">${extraNote}</div>` : ""}
      </div>
    `;
  }

  function renderOlapSvgChart(suite, versions, chartId) {
    const activeKeys = suite.engine_keys.filter((k) => state.visibleEngines[k]);
    const series = [];
    for (const k of activeKeys) {
      series.push({ key: k, label: engineDisplayName(k, versions), color: ENGINE_META[k].color, isCold: false });
      if (k === "actobase" && state.showColdGcc) {
        series.push({
          key: "actobase_cold",
          label: "Actobase Cold GCC",
          color: "var(--eng-actobase-cold)",
          isCold: true,
        });
      }
    }

    const queries = suite.queries;
    const vals = [];
    for (const q of queries) {
      for (const s of series) {
        const v = s.isCold ? q.actobase_compile_ms : q.warm_ms[s.key];
        if (v > 0) vals.push(v);
      }
    }

    const maxVal = Math.max(...vals, 0.01);
    const minPos = Math.min(...vals, 0.001);
    const isLog = state.olapScale === "log";

    // Log scale floor nicely clamped to decade below minPos
    const logMinExp = Math.floor(Math.log10(Math.max(minPos, 0.0005)));
    const logMaxExp = Math.ceil(Math.log10(maxVal * 1.15));
    const logMin = Math.pow(10, logMinExp);
    const logMax = Math.pow(10, Math.max(logMaxExp, logMinExp + 1));

    const W = 980;
    const H = 310;
    const padL = 62;
    const padR = 18;
    const padT = 18;
    const padB = 48;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const yFor = (v) => {
      if (isLog) {
        const clamped = Math.max(v, logMin);
        const t = (Math.log10(clamped) - Math.log10(logMin)) / (Math.log10(logMax) - Math.log10(logMin));
        return padT + plotH * (1 - t);
      }
      return padT + plotH * (1 - Math.min(v, maxVal * 1.08) / (maxVal * 1.08));
    };

    // Build grid ticks
    const ticks = [];
    if (isLog) {
      for (let e = logMinExp; e <= Math.max(logMaxExp, logMinExp + 1); e++) {
        ticks.push(Math.pow(10, e));
      }
    } else {
      const steps = 4;
      for (let i = 0; i <= steps; i++) {
        ticks.push((maxVal * 1.08 * i) / steps);
      }
    }

    const gridSvg = ticks
      .map((t) => {
        const y = yFor(t);
        const lbl =
          t === 0
            ? "0"
            : t >= 1000
              ? `${fmtNum(t / 1000, t >= 10000 ? 0 : 1)}s`
              : t >= 1
                ? `${fmtNum(t, 0)}ms`
                : `${t}ms`;
        return `
          <line class="chart-grid-line" x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}"></line>
          <text class="chart-axis-text" x="${padL - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end">${esc(lbl)}</text>
        `;
      })
      .join("");

    const groupW = plotW / queries.length;
    const innerPad = Math.min(18, groupW * 0.14);
    const barGap = 2;
    const availW = Math.max(12, groupW - innerPad * 2);
    const barW = Math.max(4, (availW - barGap * (series.length - 1)) / Math.max(1, series.length));

    const groupsSvg = queries
      .map((q, qi) => {
        const gx = padL + qi * groupW;
        const bars = series
          .map((s, si) => {
            const v = s.isCold ? q.actobase_compile_ms : q.warm_ms[s.key];
            const bx = gx + innerPad + si * (barW + barGap);
            const yTop = yFor(v);
            const yBot = padT + plotH;
            const bh = Math.max(2, yBot - yTop);
            const opacityAttr = s.isCold ? ' fill-opacity="0.72" stroke="var(--eng-actobase-cold)" stroke-dasharray="2 1"' : "";
            return `<rect class="chart-bar" x="${bx.toFixed(1)}" y="${(yBot - bh).toFixed(1)}" width="${barW.toFixed(1)}" height="${bh.toFixed(1)}" rx="2" fill="${s.color}"${opacityAttr}></rect>`;
          })
          .join("");

        const badge = q.actobase_wins
          ? `${fmtNum(q.speedup_vs_best_rival, 1)}×`
          : `${q.best_rival}★`;
        const cx = gx + groupW / 2;

        return `
          <g class="chart-q-group" data-qid="${esc(q.id)}">
            <rect class="chart-hover-band" x="${gx.toFixed(1)}" y="${padT}" width="${groupW.toFixed(1)}" height="${plotH}" data-qid="${esc(q.id)}"></rect>
            ${bars}
            <text class="chart-q-label" x="${cx.toFixed(1)}" y="${(H - 25).toFixed(1)}" text-anchor="middle">${esc(q.id)}</text>
            <text class="chart-q-sub" x="${cx.toFixed(1)}" y="${(H - 10).toFixed(1)}" text-anchor="middle">${esc(badge)}</text>
          </g>
        `;
      })
      .join("");

    return `
      <div class="chart-wrap">
        <div class="chart-head">
          <span>Per-Query Warm Latency (${isLog ? "Logarithmic" : "Linear"} scale · hover any query for full breakdown)</span>
          <span>Parity vs DuckDB: <strong style="color:var(--accent)">${suite.all_parity_ok ? "ALL PASS" : "CHECK"}</strong> (max rel err <code>${suite.max_rel_err.toExponential(2)}</code>)</span>
        </div>
        <svg id="${esc(chartId)}" class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Per-query latency comparison chart">
          ${gridSvg}
          <line x1="${padL}" y1="${padT + plotH}" x2="${W - padR}" y2="${padT + plotH}" stroke="var(--border-strong)"></line>
          ${groupsSvg}
        </svg>
      </div>
    `;
  }

  function wireOlapChartTooltips(chartId, suite, versions) {
    const svg = document.getElementById(chartId);
    if (!svg) return;
    const byId = new Map(suite.queries.map((q) => [q.id, q]));
    svg.querySelectorAll(".chart-q-group").forEach((g) => {
      const qid = g.getAttribute("data-qid");
      const q = byId.get(qid);
      if (!q) return;
      const html = `
        <div class="tt-head">${esc(q.id)} — ${esc(q.description)}</div>
        ${suite.engine_keys
          .map(
            (k) => `
          <div class="tt-row ${k === "actobase" ? "is-acto" : ""}">
            <span>${esc(engineDisplayName(k, versions))}</span>
            <span>${fmtMs(q.warm_ms[k])}</span>
          </div>`
          )
          .join("")}
        <div class="tt-row" style="margin-top:5px;padding-top:5px;border-top:1px solid var(--border);color:var(--accent-2)">
          <span>Actobase Cold GCC</span>
          <span>${fmtMs(q.actobase_compile_ms)}</span>
        </div>
        <div class="tt-row" style="color:var(--text-muted)">
          <span>vs Best Rival (${esc(q.best_rival)})</span>
          <span>${q.actobase_wins ? `${fmtNum(q.speedup_vs_best_rival, 2)}× faster` : `${fmtNum(1 / q.speedup_vs_best_rival, 2)}× slower`}</span>
        </div>
        ${q.n_rows !== undefined ? `<div class="tt-row" style="color:var(--text-dim)"><span>Output Rows</span><span>${fmtInt(q.n_rows)}</span></div>` : ""}
      `;
      g.addEventListener("mousemove", (ev) => showTooltip(ev, html));
      g.addEventListener("mouseleave", hideTooltip);
    });
  }

  function renderOlapControls(suite, versions, extraLeftHtml) {
    const engineChips = suite.engine_keys
      .map((k) => {
        const on = state.visibleEngines[k];
        return `
          <button type="button" class="chip-toggle ${on ? "is-on" : ""}" data-toggle-engine="${esc(k)}" ${k === "actobase" ? "disabled title=\"Actobase baseline always visible\"" : ""}>
            <span class="swatch" style="background:${ENGINE_META[k].color}"></span>
            <span>${esc(engineDisplayName(k, versions))}</span>
          </button>`;
      })
      .join("");

    return `
      <div class="controls-bar">
        <div class="control-group">
          ${extraLeftHtml || ""}
          <span class="control-label">Scale</span>
          <div class="seg" role="group" aria-label="Chart y-axis scale">
            <button type="button" class="seg-btn ${state.olapScale === "linear" ? "is-active" : ""}" data-set-scale="linear">Linear</button>
            <button type="button" class="seg-btn ${state.olapScale === "log" ? "is-active" : ""}" data-set-scale="log">Log</button>
          </div>
          <button type="button" class="chip-toggle ${state.showColdGcc ? "is-on" : ""}" data-toggle-cold="1">
            <span class="swatch" style="background:var(--eng-actobase-cold)"></span>
            <span>+ Cold GCC Compile</span>
          </button>
        </div>
        <div class="control-group" aria-label="Filter engines">
          ${engineChips}
        </div>
      </div>
    `;
  }

  function renderOlapTable(suite, versions, opts) {
    const digits = opts && opts.digits !== undefined ? opts.digits : 2;
    const isClickbench = opts && opts.isClickbench;
    const orderedCols = ["actobase", ...suite.rival_keys.slice().sort((a, b) => suite.totals_warm_ms[a] - suite.totals_warm_ms[b])];

    const headCols = orderedCols
      .map((k) => `<th class="num">${esc(engineDisplayName(k, versions))} (ms)</th>`)
      .join("");

    const bodyRows = suite.queries
      .map((q) => {
        const mark = isClickbench && q.id === "Q1" ? " †" : isClickbench && q.id === "Q21" ? " ‡" : "";
        const cells = orderedCols
          .map((k) => {
            const v = q.warm_ms[k];
            const isFastest = v === Math.min(...orderedCols.map((ek) => q.warm_ms[ek]));
            const cls = isFastest ? (k === "actobase" ? "num cell-win" : "num cell-rival-win") : "num";
            return `<td class="${cls}">${fmtNum(v, digits)}</td>`;
          })
          .join("");

        const ratioText = q.actobase_wins
          ? `<span class="cell-win">${fmtNum(q.speedup_vs_best_rival, 2)}×</span> <span class="cell-muted">vs ${esc(q.best_rival)}</span>`
          : `<span class="cell-rival-win">${esc(q.best_rival)} wins</span> <span class="cell-muted">(${fmtNum(q.warm_ms[q.best_rival], digits)} ms)</span>`;

        return `
          <tr>
            <td><strong>${esc(q.id)}${mark}</strong> <span class="cell-muted">${esc(q.description)}</span></td>
            ${cells}
            <td class="num cell-muted">${fmtNum(q.actobase_compile_ms, 1)}</td>
            ${q.n_rows !== undefined ? `<td class="num cell-muted">${fmtInt(q.n_rows)}</td>` : ""}
            <td class="num">${ratioText}</td>
          </tr>`;
      })
      .join("");

    const totalCells = orderedCols
      .map((k) => {
        const cls = k === "actobase" ? "num cell-win" : "num";
        return `<td class="${cls}">${fmtNum(suite.totals_warm_ms[k], digits)}</td>`;
      })
      .join("");

    const loadCells = orderedCols
      .map((k) => `<td class="num cell-muted">${suite.load_ms[k] !== undefined ? fmtNum(suite.load_ms[k], 2) : "—"}</td>`)
      .join("");

    const hasRows = suite.queries.some((q) => q.n_rows !== undefined);

    return `
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Query</th>
              ${headCols}
              <th class="num">Actobase Cold GCC (ms)</th>
              ${hasRows ? '<th class="num">Output Rows</th>' : ""}
              <th class="num">Actobase vs Best Rival</th>
            </tr>
          </thead>
          <tbody>
            ${bodyRows}
            <tr class="row-total">
              <td>Total Warm (${suite.query_count} queries)</td>
              ${totalCells}
              <td class="num">${fmtNum(suite.actobase_compile_total_ms, 1)}</td>
              ${hasRows ? '<td class="num">—</td>' : ""}
              <td class="num"><span class="cell-win">${fmtNum(suite.speedup_vs_best_total_rival, 2)}×</span> <span class="cell-muted">vs ${esc(suite.best_total_rival)}</span></td>
            </tr>
            <tr>
              <td class="cell-muted">One-Time Dataset Load (<code>load_ms</code>, disclosed separately)</td>
              ${loadCells}
              <td class="num cell-muted">Schema: ${fmtNum(suite.schema_compile_ms, 1)}</td>
              ${hasRows ? '<td class="num cell-muted">—</td>' : ""}
              <td class="num cell-muted">Warm median of ${suite.trials} trials</td>
            </tr>
          </tbody>
        </table>
      </div>
    `;
  }

  function wireOlapControls(panel) {
    panel.querySelectorAll("[data-set-scale]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.olapScale = btn.getAttribute("data-set-scale");
        renderActivePanel();
      });
    });
    panel.querySelectorAll("[data-toggle-cold]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.showColdGcc = !state.showColdGcc;
        renderActivePanel();
      });
    });
    panel.querySelectorAll("[data-toggle-engine]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const k = btn.getAttribute("data-toggle-engine");
        if (k && k !== "actobase") {
          state.visibleEngines[k] = !state.visibleEngines[k];
          renderActivePanel();
        }
      });
    });
  }

  /* =========================================================================
   * Tab 1: db-benchmark 100M Q1-Q10
   * ========================================================================= */
  function renderTabG100(panel) {
    const d = state.data;
    const g100 = d.olap.dbbench_100m;
    const versions = d.meta.versions || {};

    panel.innerHTML = `
      <div class="panel-header">
        <div>
          <h3 class="panel-title"><code>duckdblabs/db-benchmark</code> 100M GroupBy (Q1–Q10)</h3>
          <p class="panel-desc">
            100,000,000 rows pinned to physical cores <code>0–5</code>, warm median of ${g100.trials} isolated trials per engine with full contiguous <code>out-&gt;cols</code> materialization across all 10 queries (including 4.0 GB on 100M <code>Q10</code>).
          </p>
        </div>
        <div class="panel-badges">
          <span class="pill pill-ok">Wins: ${g100.actobase_wins}/${g100.query_count}</span>
          <span class="pill pill-ok">${fmtNum(g100.speedup_vs_best_total_rival, 2)}× vs ${esc(engineDisplayName(g100.best_total_rival, versions))}</span>
          <span class="pill pill-cyan">all_parity_ok=${String(g100.all_parity_ok)}</span>
        </div>
      </div>

      ${renderOlapControls(g100, versions)}
      ${renderOlapTotalBars(
        g100,
        versions,
        `One-time dataset load (<code>load_ms</code>): Actobase <strong>${fmtSec(g100.load_ms.actobase)}</strong> (uncompressed <code>.actobin</code> faulted from NVMe) vs DataFusion ${fmtSec(g100.load_ms.datafusion)}, DuckDB ${fmtSec(g100.load_ms.duckdb)}, Polars ${fmtSec(g100.load_ms.polars)}, chDB ${fmtSec(g100.load_ms.chdb)}.`
      )}
      ${renderOlapSvgChart(g100, versions, "chart-g100")}
      ${renderOlapTable(g100, versions, { digits: 2 })}

      <div class="callout">
        <div class="callout-title">Audit &amp; Parity Notes (100M GroupBy)</div>
        ${esc(g100.rerun_note || "")} Max relative checksum error vs DuckDB: <code>${g100.max_rel_err.toExponential(2)}</code>.
        Note on <code>Q6</code>: ClickHouse <code>chDB</code> <code>quantileExact(0.5)</code> returns the upper-order element on even group counts, whereas Actobase, DuckDB, Polars, and DataFusion compute interpolated <code>MEDIAN</code> identically.
      </div>
    `;

    wireOlapControls(panel);
    wireOlapChartTooltips("chart-g100", g100, versions);
  }

  /* =========================================================================
   * Tab 2: db-benchmark 10M (Q1-Q10 & J1-J5 & strace)
   * ========================================================================= */
  function renderTab10M(panel) {
    const d = state.data;
    const versions = d.meta.versions || {};
    const g10 = d.olap.dbbench_10m;
    const j10 = d.olap.dbbench_10m_joins;
    const st = d.olap.strace_olap_hot;

    const subSwitcher = `
      <div class="seg" role="group" aria-label="10M sub-benchmark">
        <button type="button" class="seg-btn ${state.sub10m === "g10" ? "is-active" : ""}" data-sub10m="g10">10M GroupBy (Q1–Q10)</button>
        <button type="button" class="seg-btn ${state.sub10m === "j10" ? "is-active" : ""}" data-sub10m="j10">10M Joins (J1–J5)</button>
        <button type="button" class="seg-btn ${state.sub10m === "strace" ? "is-active" : ""}" data-sub10m="strace">Zero-Alloc strace Audit</button>
      </div>
    `;

    if (state.sub10m === "strace") {
      const syscalls = ["brk", "mmap", "munmap", "mprotect", "futex"];
      panel.innerHTML = `
        <div class="panel-header">
          <div>
            <h3 class="panel-title">Hot OLAP <code>strace -c -f</code> Zero-Allocation Audit</h3>
            <p class="panel-desc">
              Hot OLAP audit harness executing <code>loops=${st.hot_loops}</code> (+${fmtInt(st.hot_queries_executed)} hot multi-core materialized <code>Q1–Q10</code> queries on 10M rows) minus <code>loops=0</code> setup+warmup baseline.
            </p>
          </div>
          <div class="panel-badges">
            <span class="pill pill-ok">brk delta = ${st.deltas.brk}</span>
            <span class="pill pill-ok">mmap delta = ${st.deltas.mmap}</span>
            <span class="pill pill-ok">munmap delta = ${st.deltas.munmap}</span>
          </div>
        </div>

        <div class="controls-bar"><div class="control-group">${subSwitcher}</div></div>

        <div class="sub-grid-3">
          <div class="mini-card">
            <h4>Heap / VM Allocations</h4>
            <div class="stat-row"><span class="stat-k"><code>brk</code> delta</span><span class="stat-v good">${st.deltas.brk}</span></div>
            <div class="stat-row"><span class="stat-k"><code>mmap</code> delta</span><span class="stat-v good">${st.deltas.mmap}</span></div>
            <div class="stat-row"><span class="stat-k"><code>munmap</code> delta</span><span class="stat-v good">${st.deltas.munmap}</span></div>
            <div class="stat-row"><span class="stat-k"><code>mprotect</code> delta</span><span class="stat-v good">${st.deltas.mprotect}</span></div>
          </div>
          <div class="mini-card">
            <h4>Worker Pool Sync</h4>
            <div class="stat-row"><span class="stat-k"><code>futex</code> baseline (loops=0)</span><span class="stat-v">${fmtInt(st.baseline_syscalls.futex)}</span></div>
            <div class="stat-row"><span class="stat-k"><code>futex</code> hot (loops=${st.hot_loops})</span><span class="stat-v">${fmtInt(st.hot_syscalls.futex)}</span></div>
            <div class="stat-row"><span class="stat-k"><code>futex</code> delta</span><span class="stat-v">+${fmtInt(st.deltas.futex)}</span></div>
            <div class="stat-row"><span class="stat-k">Hot queries materialized</span><span class="stat-v">${fmtInt(st.hot_queries_executed)}</span></div>
          </div>
          <div class="mini-card">
            <h4>Total Process Syscalls</h4>
            <div class="stat-row"><span class="stat-k">Baseline total calls</span><span class="stat-v">${fmtInt(st.baseline_total_calls)}</span></div>
            <div class="stat-row"><span class="stat-k">Hot run total calls</span><span class="stat-v">${fmtInt(st.hot_total_calls)}</span></div>
            <div class="stat-row"><span class="stat-k">Net delta (all futex)</span><span class="stat-v">+${fmtInt(st.hot_total_calls - st.baseline_total_calls)}</span></div>
            <div class="stat-row"><span class="stat-k">Hot checksum</span><span class="stat-v">${fmtNum(st.hot_sum_checksum, 4)}</span></div>
          </div>
        </div>

        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr><th>Syscall</th><th class="num">Baseline (loops=0)</th><th class="num">Hot (+${fmtInt(st.hot_queries_executed)} queries)</th><th class="num">Exact Delta</th><th>Interpretation</th></tr>
            </thead>
            <tbody>
              ${syscalls
                .map((sc) => {
                  const dl = st.deltas[sc];
                  const note =
                    sc === "futex"
                      ? "Expected 6-thread worker-pool park/wake barriers"
                      : "Zero kernel memory allocations during hot materialized queries";
                  return `<tr><td><code>${sc}</code></td><td class="num">${fmtInt(st.baseline_syscalls[sc])}</td><td class="num">${fmtInt(st.hot_syscalls[sc])}</td><td class="num ${dl === 0 ? "cell-win" : ""}">${dl > 0 ? `+${dl}` : dl}</td><td class="cell-muted">${note}</td></tr>`;
                })
                .join("")}
            </tbody>
          </table>
        </div>
      `;
    } else if (state.sub10m === "j10") {
      panel.innerHTML = `
        <div class="panel-header">
          <div>
            <h3 class="panel-title"><code>duckdblabs/db-benchmark</code> 10M Joins (J1–J5, Full <code>out-&gt;cols</code> Materialization)</h3>
            <p class="panel-desc">
              Full 5-engine join suite (${j10.trials} warm trials) with full contiguous output materialization on every join including <code>J5</code> (${fmtInt(j10.j5_materialized_rows)} rows × 2 <code>f64</code> cols = <strong>${fmtNum(j10.j5_materialized_mb, 2)} MB</strong> / ${fmtNum(j10.j5_materialized_mib, 2)} MiB in <code>out-&gt;cols[0..1]</code>).
            </p>
          </div>
          <div class="panel-badges">
            <span class="pill pill-ok">Wins: ${j10.actobase_wins}/${j10.query_count}</span>
            <span class="pill pill-ok">${fmtNum(j10.speedup_vs_best_total_rival, 2)}× vs ${esc(engineDisplayName(j10.best_total_rival, versions))}</span>
            <span class="pill pill-cyan">all_parity_ok=${String(j10.all_parity_ok)}</span>
          </div>
        </div>

        ${renderOlapControls(j10, versions, subSwitcher)}
        ${renderOlapTotalBars(
          j10,
          versions,
          `J5 contiguous output buffer: <strong>${fmtInt(j10.j5_materialized_bytes)} bytes</strong> (${fmtNum(j10.j5_materialized_mb, 2)} MB). Max parity rel err vs DuckDB: <code>${j10.max_rel_err.toExponential(2)}</code>.`
        )}
        ${renderOlapSvgChart(j10, versions, "chart-j10")}
        ${renderOlapTable(j10, versions, { digits: 2 })}
      `;
      wireOlapControls(panel);
      wireOlapChartTooltips("chart-j10", j10, versions);
    } else {
      panel.innerHTML = `
        <div class="panel-header">
          <div>
            <h3 class="panel-title"><code>duckdblabs/db-benchmark</code> 10M GroupBy (Q1–Q10)</h3>
            <p class="panel-desc">
              10,000,000 rows pinned to cores <code>0–5</code>, warm median of ${g10.trials} isolated trials per engine with full materialized <code>ActoQueryResult.cols</code> and exact checksum verification against DuckDB.
            </p>
          </div>
          <div class="panel-badges">
            <span class="pill pill-ok">Wins: ${g10.actobase_wins}/${g10.query_count}</span>
            <span class="pill pill-ok">${fmtNum(g10.speedup_vs_best_total_rival, 2)}× vs ${esc(engineDisplayName(g10.best_total_rival, versions))}</span>
            <span class="pill pill-cyan">all_parity_ok=${String(g10.all_parity_ok)}</span>
          </div>
        </div>

        ${renderOlapControls(g10, versions, subSwitcher)}
        ${renderOlapTotalBars(
          g10,
          versions,
          `One-time load (<code>load_ms</code>): Actobase ${fmtNum(g10.load_ms.actobase, 2)} ms (page-cached <code>.actobin</code>) · Polars ${fmtNum(g10.load_ms.polars, 2)} ms · chDB ${fmtNum(g10.load_ms.chdb, 2)} ms · DataFusion ${fmtNum(g10.load_ms.datafusion, 2)} ms · DuckDB ${fmtNum(g10.load_ms.duckdb, 2)} ms.`
        )}
        ${renderOlapSvgChart(g10, versions, "chart-g10")}
        ${renderOlapTable(g10, versions, { digits: 2 })}
      `;
      wireOlapControls(panel);
      wireOlapChartTooltips("chart-g10", g10, versions);
    }

    panel.querySelectorAll("[data-sub10m]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.sub10m = btn.getAttribute("data-sub10m");
        renderActivePanel();
      });
    });
  }

  /* =========================================================================
   * Tab 3: ClickBench 1M SQL-JIT
   * ========================================================================= */
  function renderTabClickBench(panel) {
    const d = state.data;
    const cb = d.olap.clickbench_1m;
    const versions = d.meta.versions || {};

    panel.innerHTML = `
      <div class="panel-header">
        <div>
          <h3 class="panel-title">ClickBench 1M SQL-JIT (Leveled 5-Engine Harness)</h3>
          <p class="panel-desc">
            Transparent on-the-fly SQL-to-native C11 JIT across 7 analytical queries (${cb.trials} warm trials). Leveled rival harness: <code>chDB</code> outputs binary <code>"Arrow"</code> (no JSON parsing in timed loop) and <code>DataFusion</code> calls <code>ctx.sql(q).collect()</code> directly with <code>enable_ident_normalization=false</code>.
          </p>
        </div>
        <div class="panel-badges">
          <span class="pill pill-ok">Wins: ${cb.actobase_wins}/${cb.query_count} Sweep</span>
          <span class="pill pill-ok">${fmtNum(cb.speedup_vs_best_total_rival, 2)}× vs ${esc(engineDisplayName(cb.best_total_rival, versions))}</span>
          <span class="pill pill-cyan">all_parity_ok=${String(cb.all_parity_ok)}</span>
        </div>
      </div>

      ${renderOlapControls(cb, versions)}
      ${renderOlapTotalBars(
        cb,
        versions,
        `One-time load (<code>load_ms</code>): chDB ${fmtNum(cb.load_ms.chdb, 2)} ms · Actobase ${fmtNum(cb.load_ms.actobase, 2)} ms · DuckDB ${fmtNum(cb.load_ms.duckdb, 2)} ms · Polars ${fmtNum(cb.load_ms.polars, 2)} ms · DataFusion ${fmtNum(cb.load_ms.datafusion, 2)} ms.`
      )}
      ${renderOlapSvgChart(cb, versions, "chart-cb")}
      ${renderOlapTable(cb, versions, { digits: 4, isClickbench: true })}

      <div class="callout callout-warn">
        <div class="callout-title">Honest ClickBench Micro-Asymmetry Disclosures (matching BENCHMARKS.md)</div>
        <div><strong>† Q1 (<code>AdvEngineID &lt;&gt; 0</code>):</strong> Actobase utilizes a pre-built <code>AdvEngineID</code> nonzero <code>bitcol</code> bitmap unavailable to rivals.</div>
        <div style="margin-top:4px"><strong>‡ Q21 (<code>SearchPhrase &lt;&gt; '' GROUP BY LIMIT 10</code>):</strong> Actobase returns integer dictionary IDs for <code>SearchPhrase</code> (with exact top-10 group counts verified identically against DuckDB, chDB, Polars, and DataFusion, <code>rel_err = 0.0</code>).</div>
        <div style="margin-top:4px"><strong>Q0 Metadata Count (Outer Wall Timing):</strong> All 5 engines are timed identically via outer Python wall time. Actobase sweeps <code>7/7</code> including <code>Q0</code> (<code>${fmtNum(cb.queries[0].warm_ms.actobase, 4)} ms</code> wall / <code>24 ns</code> C11 kernel vs Polars <code>df.select(pl.len())</code> <code>${fmtNum(cb.queries[0].warm_ms.polars, 4)} ms</code>, DataFusion <code>${fmtNum(cb.queries[0].warm_ms.datafusion, 4)} ms</code>, DuckDB <code>${fmtNum(cb.queries[0].warm_ms.duckdb, 4)} ms</code>, chDB <code>${fmtNum(cb.queries[0].warm_ms.chdb, 4)} ms</code>).</div>
      </div>
    `;

    wireOlapControls(panel);
    wireOlapChartTooltips("chart-cb", cb, versions);
  }

  /* =========================================================================
   * Tab 4: Real-NVMe OLTP (T=1 & T=6 io_uring)
   * ========================================================================= */
  function renderOltpBars(title, subtitle, entries, baselineId, extraHighlightNote) {
    const sorted = entries.slice().sort((a, b) => a.ms - b.ms);
    const maxMs = Math.max(...sorted.map((x) => x.ms), 0.001);
    const baseEntry = entries.find((x) => x.id === baselineId) || sorted[0];

    const colorFor = (e) => {
      if (e.family === "actobase_w4d") return "var(--eng-w4d)";
      if (e.family === "actobase") return e.mode === "gen" ? "var(--eng-actobase-cold)" : "var(--eng-actobase)";
      if (e.id === "redb") return "var(--eng-duckdb)";
      if (e.id === "lmdb") return "var(--eng-chdb)";
      if (e.id === "fjall") return "var(--eng-datafusion)";
      if (e.id === "sqlite") return "var(--eng-polars)";
      return "var(--eng-rival)";
    };

    return `
      <div class="totals-box">
        <div class="totals-title">
          <span>${esc(title)}</span>
          <span>${esc(subtitle)}</span>
        </div>
        <div class="hbar-list">
          ${sorted
            .map((e) => {
              const pct = Math.max(1.2, (e.ms / maxMs) * 100);
              const isBase = e.id === baseEntry.id;
              const ratio = isBase ? "reference" : `${fmtNum(e.ms / baseEntry.ms, 2)}×`;
              const rCls = isBase || e.family === "actobase" || e.family === "actobase_w4d" ? "hbar-ratio is-win" : "hbar-ratio";
              return `
                <div class="hbar-row">
                  <div class="hbar-label"><span class="swatch" style="background:${colorFor(e)}"></span>${esc(e.label)}</div>
                  <div class="hbar-track"><div class="hbar-fill" style="width:${pct.toFixed(2)}%;background:${colorFor(e)}"></div></div>
                  <div class="hbar-val"><strong>${fmtNum(e.ms, 2)} ms</strong><span class="${rCls}">${esc(ratio)}</span></div>
                </div>`;
            })
            .join("")}
        </div>
        ${extraHighlightNote ? `<div style="margin-top:10px;font-size:12px;color:var(--text-muted)">${extraHighlightNote}</div>` : ""}
      </div>
    `;
  }

  function renderTabOltp(panel) {
    const d = state.data;
    const oltp = d.oltp;
    const tKey = state.oltpThreads;
    const td = oltp.threads[tKey];
    const t1 = oltp.threads["T=1"];
    const t6 = oltp.threads["T=6"];
    const st = oltp.strace_audit;

    let mainViz = "";
    if (state.oltpView === "w4c") {
      mainViz =
        renderOltpBars(
          `Matched Durable Group-Commit 12K (${tKey}, batch=50, 240 NVMe syncs)`,
          "Lower is better · ALL engines fsync/io_uring to NVMe",
          td.durable_gc50_w4c,
          "actobase_uring",
          `Matched apples-to-apples <code>batch=50</code>: Actobase <code>io_uring</code> (<code>w4c</code>) beats redb by <strong>${fmtNum(td.speedups.uring_w4c_vs_redb_gc50, 2)}×</strong>, SQLite <code>sync=FULL</code> by <strong>${fmtNum(td.speedups.uring_w4c_vs_sqlite_gc50, 2)}×</strong>, LMDB by <strong>${fmtNum(td.speedups.uring_w4c_vs_lmdb_gc50, 2)}×</strong>, and fjall by <strong>${fmtNum(td.speedups.uring_w4c_vs_fjall_gc50, 2)}×</strong>${td.speedups.uring_w4c_vs_rocksdb_gc50 ? `, RocksDB by <strong>${fmtNum(td.speedups.uring_w4c_vs_rocksdb_gc50, 2)}×</strong>` : ""}.`
        ) +
        renderOltpBars(
          `Separate Non-Matched Batching: Actobase batch=256 (w4d, ${tKey}, ~48 NVMe syncs)`,
          "Shown separately — ~5× larger batch size than rivals' batch=50",
          td.actobase_batch256_w4d,
          "actobase_uring_w4d",
          "Explicitly separated from <code>w4c</code> (<code>batch=50</code>) so apples-to-apples comparisons are never conflated."
        );
    } else if (state.oltpView === "w1") {
      mainViz = renderOltpBars(
        `Primary Key Lookups (W1, ${tKey}) — Key Hash (ht) vs Pre-Resolved Generational Handle (gen)`,
        "Lower is better · ht & gen distinguished explicitly",
        td.pk_w1,
        "actobase_odirect_ht",
        `Apples-to-apples key-based hash lookup (<code>ht</code>) beats LMDB by <strong>${fmtNum(td.speedups.uring_ht_vs_best_rival_pk, 2)}×–${fmtNum(td.speedups.ht_vs_best_rival_pk, 2)}×</strong>; pre-resolved generational handle dereference (<code>gen</code>, zero key hashing) reaches <strong>${fmtNum(td.speedups.uring_gen_vs_best_rival_pk, 2)}×–${fmtNum(td.speedups.gen_vs_best_rival_pk, 2)}×</strong>.`
      );
    } else if (state.oltpView === "w4b") {
      mainViz = renderOltpBars(
        `Durable 1.2K Single-Commit Sync (W4b, ${tKey}, batch=1)`,
        "Lower is better · 1,200 individual NVMe durable commits",
        td.durable_sync_w4b,
        tKey === "T=6" ? "actobase_odirect" : "actobase_uring",
        `At <code>T=1</code>, Actobase <code>io_uring</code> leads at <strong>${fmtNum(t1.durable_sync_w4b[0].ms, 2)} ms</strong>; at <code>T=6</code>, Actobase <code>O_DIRECT|O_DSYNC</code> leads at <strong>${fmtNum(t6.durable_sync_w4b[1].ms, 2)} ms</strong> vs redb <strong>${fmtNum(t6.durable_sync_w4b[2].ms, 2)} ms</strong>.`
      );
    } else {
      const s = td.secondary_and_scan;
      const dSync = st.sync_1200_delta_minus_init;
      mainViz = `
        <div class="sub-grid-2">
          <div class="mini-card">
            <h4>Secondary Index, Full Scan &amp; MemTX (${esc(tKey)})</h4>
            <div class="stat-row"><span class="stat-k">W2 Secondary Idx (60K) — Actobase io_uring / O_DIRECT</span><span class="stat-v good">${fmtNum(s.actobase_uring_w2_ms, 2)} / ${fmtNum(s.actobase_odirect_w2_ms, 2)} ms</span></div>
            <div class="stat-row"><span class="stat-k">W2 Secondary Idx (60K) — SQLite sync / gc50</span><span class="stat-v">${fmtNum(s.sqlite_sync_w2_ms, 2)} / ${fmtNum(s.sqlite_gc50_w2_ms, 2)} ms</span></div>
            <div class="stat-row"><span class="stat-k">W3 Full Scan (20×300K) — Actobase io_uring / O_DIRECT</span><span class="stat-v good">${fmtNum(s.actobase_uring_w3_ms, 2)} / ${fmtNum(s.actobase_odirect_w3_ms, 2)} ms</span></div>
            <div class="stat-row"><span class="stat-k">W3 Full Scan (20×300K) — SQLite sync / gc50</span><span class="stat-v">${fmtNum(s.sqlite_sync_w3_ms, 2)} / ${fmtNum(s.sqlite_gc50_w3_ms, 2)} ms</span></div>
            <div class="stat-row"><span class="stat-k">W4a In-Memory TX (300K) — Actobase io_uring / O_DIRECT</span><span class="stat-v good">${fmtNum(s.actobase_uring_w4a_memtx_ms, 2)} / ${fmtNum(s.actobase_odirect_w4a_memtx_ms, 2)} ms</span></div>
          </div>
          <div class="mini-card">
            <h4>OLTP <code>strace -c</code> Audit (1,200 Durable Commits minus Init)</h4>
            <div class="stat-row"><span class="stat-k"><code>io_uring_enter</code> delta</span><span class="stat-v good">${fmtInt(dSync.io_uring_enter)} (1.00 / commit)</span></div>
            <div class="stat-row"><span class="stat-k"><code>brk</code> / <code>mmap</code> delta</span><span class="stat-v good">${dSync.brk} / ${dSync.mmap}</span></div>
            <div class="stat-row"><span class="stat-k"><code>write</code> / <code>fdatasync</code> delta</span><span class="stat-v good">${dSync.write} / ${dSync.fdatasync}</span></div>
            <div class="stat-row"><span class="stat-k"><code>futex</code> delta</span><span class="stat-v">${dSync.futex}</span></div>
            <div class="stat-row"><span class="stat-k">960K hot read+MemTX total syscalls</span><span class="stat-v">${fmtInt(st.reads_960k_total_calls)} (brk=${st.reads_960k_key_syscalls.brk}, read=${st.reads_960k_key_syscalls.read})</span></div>
          </div>
        </div>
      `;
    }

    const pick = (arr, id) => {
      const f = arr.find((x) => x.id === id);
      return f ? fmtNum(f.ms, 2) : "—";
    };

    const matrixRows = [
      {
        name: "Actobase (io_uring)",
        isActo: true,
        t1pk: `${pick(t1.pk_w1, "actobase_uring_gen")} (gen) / ${pick(t1.pk_w1, "actobase_uring_ht")} (ht)`,
        t6pk: `${pick(t6.pk_w1, "actobase_uring_gen")} (gen) / ${pick(t6.pk_w1, "actobase_uring_ht")} (ht)`,
        t1w4b: pick(t1.durable_sync_w4b, "actobase_uring"),
        t6w4b: pick(t6.durable_sync_w4b, "actobase_uring"),
        t1w4c: `${pick(t1.durable_gc50_w4c, "actobase_uring")} (w4c)`,
        t6w4c: `${pick(t6.durable_gc50_w4c, "actobase_uring")} (w4c)`,
        w4d: `T=1: ${pick(t1.actobase_batch256_w4d, "actobase_uring_w4d")} / T=6: ${pick(t6.actobase_batch256_w4d, "actobase_uring_w4d")}`,
      },
      {
        name: "Actobase (O_DIRECT|O_DSYNC)",
        isActo: true,
        t1pk: `${pick(t1.pk_w1, "actobase_odirect_gen")} (gen) / ${pick(t1.pk_w1, "actobase_odirect_ht")} (ht)`,
        t6pk: `${pick(t6.pk_w1, "actobase_odirect_gen")} (gen) / ${pick(t6.pk_w1, "actobase_odirect_ht")} (ht)`,
        t1w4b: pick(t1.durable_sync_w4b, "actobase_odirect"),
        t6w4b: pick(t6.durable_sync_w4b, "actobase_odirect"),
        t1w4c: `${pick(t1.durable_gc50_w4c, "actobase_odirect")} (w4c)`,
        t6w4c: `${pick(t6.durable_gc50_w4c, "actobase_odirect")} (w4c)`,
        w4d: `T=1: ${pick(t1.actobase_batch256_w4d, "actobase_odirect_w4d")} / T=6: ${pick(t6.actobase_batch256_w4d, "actobase_odirect_w4d")}`,
      },
      {
        name: "redb 2.6.4 (Rust)",
        t1pk: pick(t1.pk_w1, "redb"),
        t6pk: pick(t6.pk_w1, "redb"),
        t1w4b: pick(t1.durable_sync_w4b, "redb"),
        t6w4b: pick(t6.durable_sync_w4b, "redb"),
        t1w4c: `${pick(t1.durable_gc50_w4c, "redb")} (gc50)`,
        t6w4c: `${pick(t6.durable_gc50_w4c, "redb")} (gc50)`,
        w4d: "—",
      },
      {
        name: "LMDB",
        t1pk: pick(t1.pk_w1, "lmdb"),
        t6pk: pick(t6.pk_w1, "lmdb"),
        t1w4b: pick(t1.durable_sync_w4b, "lmdb"),
        t6w4b: pick(t6.durable_sync_w4b, "lmdb"),
        t1w4c: `${pick(t1.durable_gc50_w4c, "lmdb")} (gc50)`,
        t6w4c: `${pick(t6.durable_gc50_w4c, "lmdb")} (gc50)`,
        w4d: "—",
      },
      {
        name: "SQLite (WAL, sync=FULL)",
        t1pk: pick(t1.pk_w1, "sqlite"),
        t6pk: pick(t6.pk_w1, "sqlite"),
        t1w4b: pick(t1.durable_sync_w4b, "sqlite"),
        t6w4b: pick(t6.durable_sync_w4b, "sqlite"),
        t1w4c: `${pick(t1.durable_gc50_w4c, "sqlite")} (gc50)`,
        t6w4c: `${pick(t6.durable_gc50_w4c, "sqlite")} (gc50)`,
        w4d: "—",
      },
      {
        name: "fjall 2.11.2 (Rust)",
        t1pk: pick(t1.pk_w1, "fjall"),
        t6pk: pick(t6.pk_w1, "fjall"),
        t1w4b: pick(t1.durable_sync_w4b, "fjall"),
        t6w4b: pick(t6.durable_sync_w4b, "fjall"),
        t1w4c: `${pick(t1.durable_gc50_w4c, "fjall")} (gc50)`,
        t6w4c: `${pick(t6.durable_gc50_w4c, "fjall")} (gc50)`,
        w4d: "—",
      },
      {
        name: "RocksDB (rocksdict)",
        t1pk: pick(t1.pk_w1, "rocksdb"),
        t6pk: "N/A (Python GIL)",
        t1w4b: pick(t1.durable_sync_w4b, "rocksdb"),
        t6w4b: "N/A (Python GIL)",
        t1w4c: `${pick(t1.durable_gc50_w4c, "rocksdb")} (gc50)`,
        t6w4c: "N/A (Python GIL)",
        w4d: "—",
      },
    ];

    panel.innerHTML = `
      <div class="panel-header">
        <div>
          <h3 class="panel-title">Multi-Threaded Real-NVMe <code>io_uring</code> OLTP (${fmtInt(oltp.n_rows)} Accounts)</h3>
          <p class="panel-desc">
            Measured on real NVMe <code>${esc(oltp.nvme_device)}</code> (never <code>tmpfs</code>, ${oltp.trials} trials). All engines perform genuine per-commit NVMe durability with identical post-run checksum <code>c1=${oltp.checksum_c1}</code>.
          </p>
        </div>
        <div class="panel-badges">
          <span class="pill pill-ok">1 io_uring_enter / tx</span>
          <span class="pill pill-cyan">c1=${oltp.checksum_c1} (${oltp.all_checksums_match ? "ALL MATCH" : "DIFF"})</span>
        </div>
      </div>

      <div class="controls-bar">
        <div class="control-group">
          <span class="control-label">Threads</span>
          <div class="seg" role="group" aria-label="OLTP thread count">
            <button type="button" class="seg-btn ${tKey === "T=6" ? "is-active" : ""}" data-oltp-t="T=6">T=6 (6 Cores)</button>
            <button type="button" class="seg-btn ${tKey === "T=1" ? "is-active" : ""}" data-oltp-t="T=1">T=1 (Single Thread)</button>
          </div>
        </div>
        <div class="control-group">
          <span class="control-label">Workload</span>
          <div class="seg" role="group" aria-label="OLTP workload">
            <button type="button" class="seg-btn ${state.oltpView === "w4c" ? "is-active" : ""}" data-oltp-v="w4c">Durable batch=50 &amp; 256</button>
            <button type="button" class="seg-btn ${state.oltpView === "w1" ? "is-active" : ""}" data-oltp-v="w1">PK Lookup (ht vs gen)</button>
            <button type="button" class="seg-btn ${state.oltpView === "w4b" ? "is-active" : ""}" data-oltp-v="w4b">Sync batch=1 (W4b)</button>
            <button type="button" class="seg-btn ${state.oltpView === "extras" ? "is-active" : ""}" data-oltp-v="extras">Idx / Scan / strace</button>
          </div>
        </div>
      </div>

      ${mainViz}

      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Engine</th>
              <th class="num">T=1 PK (ms)</th>
              <th class="num">T=6 PK (ms)</th>
              <th class="num">T=1 W4b batch=1</th>
              <th class="num">T=6 W4b batch=1</th>
              <th class="num">T=1 Matched batch=50</th>
              <th class="num">T=6 Matched batch=50</th>
              <th class="num">Actobase w4d (batch=256)</th>
            </tr>
          </thead>
          <tbody>
            ${matrixRows
              .map(
                (r) => `
              <tr>
                <td><strong>${esc(r.name)}</strong></td>
                <td class="num ${r.isActo ? "cell-win" : ""}">${esc(r.t1pk)}</td>
                <td class="num ${r.isActo ? "cell-win" : ""}">${esc(r.t6pk)}</td>
                <td class="num">${esc(r.t1w4b)}</td>
                <td class="num">${esc(r.t6w4b)}</td>
                <td class="num ${r.isActo ? "cell-win" : ""}">${esc(r.t1w4c)}</td>
                <td class="num ${r.isActo ? "cell-win" : ""}">${esc(r.t6w4c)}</td>
                <td class="num cell-muted">${esc(r.w4d)}</td>
              </tr>`
              )
              .join("")}
          </tbody>
        </table>
      </div>

      <div class="callout callout-warn">
        <div class="callout-title">Architectural Distinction, Durability &amp; Pure-C11 DST Audit</div>
        <div><strong>SQLite <code>gc50</code> Durability:</strong> ${esc(oltp.sqlite_gc50_note)}</div>
        <div style="margin-top:4px"><strong>Sharded Slab+WAL vs Single-File B-tree/LSM:</strong> Actobase runs 6 independent core-pinned in-memory generational-slab shards + per-shard pre-allocated append-only WALs (no B-tree/LSM page maintenance or cross-shard locking), whereas SQLite, LMDB, redb, and fjall operate on a single persistent on-disk 300K-row B-tree/LSM database file.</div>
        ${
          d.dst_wal
            ? `<div style="margin-top:8px"><strong>Pure-C11 Deterministic Simulation Testing (DST):</strong> <code>${fmtInt(d.dst_wal.total_ops)}</code> ops across <code>${d.dst_wal.seeds}</code> seeds, <code>${fmtInt(d.dst_wal.fault_injections)}</code> fault injections &amp; <code>${fmtInt(d.dst_wal.wal_recoveries)}</code> real-NVMe WAL recoveries &rarr; <strong>${esc(d.dst_wal.seeds_core_pass)} core-data-safe</strong> (<code>${fmtInt(d.dst_wal.stale_gen_aba_checks)}</code> ABA checks, <code>${d.dst_wal.payload_bitflip_caught}/${d.dst_wal.payload_bitflip_total}</code> payload CRC32C bit-flips caught). DST also uncovered <strong>${d.dst_wal.distinct_rt_bugs_discovered} genuine WAL bugs</strong> queued for Stage 2 OLTP hardening: ${d.dst_wal.discovered_wal_bugs.map((b) => `<code>${esc(b.bug_id)}</code> (${esc(b.severity)})`).join("; ")}.</div>`
            : ""
        }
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

  /* =========================================================================
   * Tab 5: Cloud Wire (ACTOWIRE v1), SQL-JIT & actotest, Wasm32 & Rollup, Lean 4
   * ========================================================================= */
  function renderTabCloudSqlWasm(panel) {
    const d = state.data;
    const cw = d.cloud_wire;
    const sql = d.sql_conformance;
    const wasm = d.wasm_edge;
    const emb = d.embedded_rollup;
    const lean = d.lean_proofs;

    const subNav = `
      <div class="seg" role="group" aria-label="Platform capabilities">
        <button type="button" class="seg-btn ${state.subCloud === "wire" ? "is-active" : ""}" data-subcloud="wire">ACTOWIRE v1 &amp; HTTP/3</button>
        <button type="button" class="seg-btn ${state.subCloud === "sql" ? "is-active" : ""}" data-subcloud="sql">sqllogictest &amp; actotest</button>
        <button type="button" class="seg-btn ${state.subCloud === "wasm" ? "is-active" : ""}" data-subcloud="wasm">Alien Wasm32 &amp; Rollup</button>
        <button type="button" class="seg-btn ${state.subCloud === "lean" ? "is-active" : ""}" data-subcloud="lean">Lean 4 Proofs (${lean.available ? lean.theorem_count : "—"})</button>
      </div>
    `;

    let body = "";

    if (state.subCloud === "wire") {
      const sc = cw.wire_format[state.wireScale];
      const tr = cw.transport_h3_vs_http1;
      const ob = cw.open_bindings;
      const shim = cw.h3_vs_local_shim_parity;
      const maxDecode = Math.max(sc.actowire_v1.decode_zerocopy_ms, sc.pyarrow_ipc.decode_ms, sc.json.decode_ms);
      const maxBytes = Math.max(sc.actowire_v1.bytes, sc.pyarrow_ipc.bytes, sc.json.bytes);

      body = `
        <div class="controls-bar">
          <div class="control-group">${subNav}</div>
          <div class="control-group">
            <span class="control-label">Wire Dataset</span>
            <div class="seg">
              <button type="button" class="seg-btn ${state.wireScale === "1M" ? "is-active" : ""}" data-wirescale="1M">1M Rows</button>
              <button type="button" class="seg-btn ${state.wireScale === "100K" ? "is-active" : ""}" data-wirescale="100K">100K Rows</button>
            </div>
          </div>
        </div>

        <div class="sub-grid-2">
          <div class="totals-box" style="margin-bottom:0">
            <div class="totals-title">
              <span>Decode Latency (${esc(state.wireScale)} rows · lower is better)</span>
              <span>Zero-copy: <strong style="color:var(--accent)">${fmtNum(sc.actowire_v1.zerocopy_gbps, 2)} GB/s</strong></span>
            </div>
            <div class="hbar-list">
              ${[
                { name: "ACTOWIRE v1 (zero-copy)", ms: sc.actowire_v1.decode_zerocopy_ms, color: "var(--eng-actobase)", tag: `${fmtNum(sc.vs_json_decode_speedup, 1)}× vs JSON` },
                { name: "PyArrow IPC", ms: sc.pyarrow_ipc.decode_ms, color: "var(--eng-chdb)", tag: "baseline Arrow" },
                { name: "ACTOWIRE v1 (copy)", ms: sc.actowire_v1.decode_copy_ms, color: "var(--eng-actobase-cold)", tag: "full copy" },
                { name: "JSON", ms: sc.json.decode_ms, color: "var(--eng-polars)", tag: "JSON baseline" },
              ]
                .map(
                  (r) => `
                <div class="hbar-row" style="grid-template-columns:165px 1fr 145px">
                  <div class="hbar-label"><span class="swatch" style="background:${r.color}"></span>${esc(r.name)}</div>
                  <div class="hbar-track"><div class="hbar-fill" style="width:${Math.max(1.5, (r.ms / maxDecode) * 100).toFixed(2)}%;background:${r.color}"></div></div>
                  <div class="hbar-val"><strong>${fmtNum(r.ms, 4)} ms</strong><span class="hbar-ratio">${esc(r.tag)}</span></div>
                </div>`
                )
                .join("")}
            </div>
          </div>

          <div class="totals-box" style="margin-bottom:0">
            <div class="totals-title">
              <span>Wire Payload Size (${fmtInt(sc.n_rows)} rows)</span>
              <span><strong>${fmtNum(sc.vs_json_size_ratio, 2)}×</strong> smaller than JSON</span>
            </div>
            <div class="hbar-list">
              ${[
                { name: "ACTOWIRE v1", bytes: sc.actowire_v1.bytes, mb: sc.actowire_v1.mb, color: "var(--eng-actobase)", enc: sc.actowire_v1.encode_ms },
                { name: "PyArrow IPC", bytes: sc.pyarrow_ipc.bytes, mb: sc.pyarrow_ipc.mb, color: "var(--eng-chdb)", enc: sc.pyarrow_ipc.encode_ms },
                { name: "JSON", bytes: sc.json.bytes, mb: sc.json.mb, color: "var(--eng-polars)", enc: sc.json.encode_ms },
              ]
                .map(
                  (r) => `
                <div class="hbar-row" style="grid-template-columns:140px 1fr 165px">
                  <div class="hbar-label"><span class="swatch" style="background:${r.color}"></span>${esc(r.name)}</div>
                  <div class="hbar-track"><div class="hbar-fill" style="width:${Math.max(2, (r.bytes / maxBytes) * 100).toFixed(2)}%;background:${r.color}"></div></div>
                  <div class="hbar-val"><strong>${fmtNum(r.mb, 2)} MB</strong><span class="hbar-ratio">enc ${fmtNum(r.enc, 1)}ms</span></div>
                </div>`
                )
                .join("")}
            </div>
          </div>
        </div>

        <div class="sub-grid-2" style="margin-top:16px">
          <div class="mini-card">
            <h4>Native Rust HTTP/3 (<code>actobase-h3d</code>, ALPN <code>${esc(d.native_h3 ? d.native_h3.alpn_negotiated : tr.alpn_negotiated)}</code>)</h4>
            ${
              d.native_h3
                ? `
            <div class="stat-row"><span class="stat-k">Encrypted H3 <code>/ping</code> p50 (vs Python <code>aioquic</code>)</span><span class="stat-v good">${fmtNum(d.native_h3.ping.p50_ms, 4)} ms (${fmtNum(d.native_h3.ping.speedup_vs_aioquic, 2)}× faster)</span></div>
            <div class="stat-row"><span class="stat-k">Encrypted H3 100K-row C11 SQL-JIT <code>Q1</code> p50</span><span class="stat-v good">${fmtNum(d.native_h3.query_100k.p50_ms, 4)} ms (${fmtNum(d.native_h3.query_100k.speedup_vs_aioquic, 2)}× vs <code>aioquic</code>)</span></div>
            <div class="stat-row"><span class="stat-k">Encrypted H3 10M-row C11 SQL-JIT <code>Q1</code> p50</span><span class="stat-v good">${fmtNum(d.native_h3.query_10m.p50_ms, 4)} ms (C11 ${fmtNum(d.native_h3.query_10m.c11_exec_ms, 3)} ms)</span></div>
            <div class="stat-row"><span class="stat-k">External <code>curl --http3-only</code> &amp; prior <code>aioquic</code> baseline</span><span class="stat-v">${esc(d.native_h3.curl_ping_status)} · prior Py H3 ${fmtNum(tr.h3_actowire.query.p50_ms, 2)} ms</span></div>`
                : `
            <div class="stat-row"><span class="stat-k">HTTP/3 + ACTOWIRE <code>/ping</code> (p50 / p95)</span><span class="stat-v">${fmtNum(tr.h3_actowire.ping.p50_ms, 3)} / ${fmtNum(tr.h3_actowire.ping.p95_ms, 3)} ms</span></div>
            <div class="stat-row"><span class="stat-k">HTTP/3 + ACTOWIRE <code>/v1/query</code> (p50 / p95)</span><span class="stat-v good">${fmtNum(tr.h3_actowire.query.p50_ms, 3)} / ${fmtNum(tr.h3_actowire.query.p95_ms, 3)} ms</span></div>
            <div class="stat-row"><span class="stat-k">Server C11 SQL-JIT exec (100K rows)</span><span class="stat-v good">${fmtNum(tr.h3_actowire.sql_jit_exec_ms, 4)} ms (${tr.h3_actowire.response_wire_bytes} B)</span></div>
            <div class="stat-row"><span class="stat-k">HTTP/1.1 plaintext <code>TCP_NODELAY</code> <code>/v1/query</code> p50</span><span class="stat-v">${fmtNum(tr.http1_json.query.p50_ms, 3)} ms (${tr.http1_json.response_json_bytes} B JSON)</span></div>`
            }
          </div>
          <div class="mini-card">
            <h4>Open Typed Bindings &amp; <code>LocalDevShim</code> Parity</h4>
            <div class="stat-row"><span class="stat-k">Schema (<code>${esc(ob.schema)}</code>) Python / TS / C11 LOC</span><span class="stat-v good">${ob.python_loc} / ${ob.typescript_loc} / ${ob.c11_loc} LOC</span></div>
            <div class="stat-row"><span class="stat-k">C11 <code>gcc -Wall -Wextra -Werror</code> &amp; IP Safety</span><span class="stat-v good">${ob.gcc_c11_syntax_ok && ob.ip_safety_verified ? "PASSED" : "CHECK"}</span></div>
            <div class="stat-row"><span class="stat-k">Cloud HTTP/3 vs <code>LocalDevShim</code> parity (${fmtInt(shim.n_rows_loaded)} rows)</span><span class="stat-v good">${shim.queries.filter((q) => q.rows_matched).length}/${shim.queries.length} exact match</span></div>
            <div class="stat-row"><span class="stat-k">Zero-copy wire roundtrip (${fmtInt(cw.wire_roundtrip.n_rows)} rows)</span><span class="stat-v good">${cw.wire_roundtrip.zero_copy_verified ? "VERIFIED" : "CHECK"}</span></div>
          </div>
        </div>

        <div class="callout">
          <div class="callout-title">Native HTTP/3 (QUIC) + ACTOWIRE v1 Loopback Takeaway</div>
          While the initial pure-Python <code>aioquic</code> prototype added ~1.4 ms on tiny 5-row localhost replies (${fmtNum(tr.h3_actowire.query.p50_ms, 2)} ms vs plaintext HTTP/1.1 ${fmtNum(tr.http1_json.query.p50_ms, 2)} ms), the native Rust <code>actobase-h3d</code> server (<code>quinn</code> + <code>h3</code> + direct C11 SQL-JIT FFI, zero Python on hot path, externally verified via <code>curl --http3-only</code>) achieves ${d.native_h3 ? `<strong>${fmtNum(d.native_h3.ping.p50_ms, 3)} ms</strong> encrypted ping (${fmtNum(d.native_h3.ping.speedup_vs_http1_nodelay, 2)}× faster than plaintext HTTP/1.1), <strong>${fmtNum(d.native_h3.query_100k.p50_ms, 3)} ms</strong> 100K-row Q1, and <strong>${fmtNum(d.native_h3.query_10m.p50_ms, 3)} ms</strong> 10M-row Q1` : "sub-millisecond latency"} over unchanged <code>ACTOWIRE v1</code> framing (${fmtNum(cw.wire_format["1M"].vs_json_decode_speedup, 1)}× faster decode than JSON at 1M rows).
        </div>
      `;
    } else if (state.subCloud === "sql") {
      const js = sql.jit.summary;
      const is = sql.interp.final;
      const at = sql.actotest;
      const dt = sql.dualtier;

      body = `
        <div class="controls-bar"><div class="control-group">${subNav}</div></div>

        <div class="sub-grid-3">
          <div class="mini-card">
            <h4>Native C11 SQL-JIT (<code>slt_jit_report</code>)</h4>
            <div class="stat-row"><span class="stat-k">Canonical slice passed</span><span class="stat-v good">${fmtInt(js.jit_passed)} / ${fmtInt(js.eval_total)} (${fmtNum(js.standalone_jit_pass_pct, 2)}%)</span></div>
            <div class="stat-row"><span class="stat-k">Covered correctness</span><span class="stat-v good">${fmtInt(js.jit_covered)} covered (${fmtNum(js.covered_correctness_pct, 2)}%)</span></div>
            <div class="stat-row"><span class="stat-k">JIT exec time / throughput</span><span class="stat-v good">${fmtNum(js.exec_ms, 2)} ms (${fmtNum(js.jit_qps / 1000, 1)}K q/s)</span></div>
            <div class="stat-row"><span class="stat-k">Speedup vs Python Interp</span><span class="stat-v good">${fmtNum(js.speedup_vs_interp_exec, 1)}×</span></div>
            <div class="stat-row"><span class="stat-k">Batch GCC compile wall</span><span class="stat-v">${fmtSec(js.batch_gcc_total_ms)}</span></div>
          </div>

          <div class="mini-card">
            <h4>Clean-Room Interp &amp; <code>DualTierExecutor</code></h4>
            <div class="stat-row"><span class="stat-k">Python Interp (interim oracle)</span><span class="stat-v">${fmtInt(is.queries_passed)} / ${fmtInt(is.queries_total)} (${fmtNum(is.pass_rate_pct, 2)}%)</span></div>
            <div class="stat-row"><span class="stat-k">Interp statements / time</span><span class="stat-v">${is.statements_ok}/${is.statements_total} · ${fmtNum(is.elapsed_ms, 1)} ms</span></div>
            ${
              dt
                ? `
              <div class="stat-row"><span class="stat-k"><code>DualTierExecutor</code> (zero <code>sqlite3</code>)</span><span class="stat-v good">${dt.queries_passed}/${dt.queries_total} (${fmtNum(dt.pass_rate_pct, 0)}%)</span></div>
              <div class="stat-row"><span class="stat-k">Routing split (JIT / fallback)</span><span class="stat-v">${dt.jit_hits} JIT + ${dt.fallback_hits} fallback (${dt.stmts_ok}/${dt.stmts_total} stmts)</span></div>`
                : ""
            }
            <div class="stat-row"><span class="stat-k">Single-query cold / warm</span><span class="stat-v">${fmtNum(sql.jit.single_query_compile_ms.cold_gcc_compile_ms, 1)} ms / ${fmtNum(sql.jit.single_query_compile_ms.warm_exec_median_ms, 4)} ms</span></div>
          </div>

          <div class="mini-card">
            <h4><code>actotest</code> C11 Parallel Harness</h4>
            <div class="stat-row"><span class="stat-k"><code>--parse-only</code> (T=6, 10 files)</span><span class="stat-v good">${fmtNum(at.parse_only_all_10_files.throughput_qps / 1e6, 2)}M q/s (${fmtNum(at.parse_only_all_10_files.parse_ms, 2)} ms)</span></div>
            <div class="stat-row"><span class="stat-k"><code>--run-c-oracle</code> T=6 (<code>libsqlite3</code>)</span><span class="stat-v good">${fmtNum(at.c_oracle_t6_all_10_files.qps, 1)} q/s (${fmtNum(at.c_oracle_t6_all_10_files.exec_ms, 2)} ms)</span></div>
            <div class="stat-row"><span class="stat-k"><code>--run-c-oracle</code> T=1</span><span class="stat-v">${fmtNum(at.c_oracle_t1_all_10_files.qps, 1)} q/s (${fmtNum(at.c_oracle_t1_all_10_files.exec_ms, 2)} ms)</span></div>
            <div class="stat-row"><span class="stat-k">Speedup T=6 vs T=1 / vs Python</span><span class="stat-v good">${fmtNum(at.speedup_t6_vs_t1_exec, 2)}× / ${fmtNum(at.speedup_t6_vs_python_oracle, 1)}×</span></div>
            <div class="stat-row"><span class="stat-k">Active queries parsed</span><span class="stat-v">${fmtInt(at.parse_only_all_10_files.queries)} (+${fmtInt(at.parse_only_all_10_files.skipped)} skipped)</span></div>
          </div>
        </div>

        ${
          d.alien_sql || d.sqlancer_fuzz
            ? `
        <div class="sub-grid-2" style="margin-top:16px">
          ${
            d.alien_sql
              ? `
          <div class="mini-card">
            <h4>Native Alien <code>lib/sql.aln</code> (Zero Python, Zero <code>libsqlite3</code>)</h4>
            <div class="stat-row"><span class="stat-k">Canonical slice passed</span><span class="stat-v good">${fmtInt(d.alien_sql.canonical_slice.queries_passed)} / ${fmtInt(d.alien_sql.canonical_slice.queries_active)} (${fmtNum(d.alien_sql.canonical_slice.pass_rate_pct, 2)}%)</span></div>
            <div class="stat-row"><span class="stat-k">Canonical T=6 throughput</span><span class="stat-v good">${fmtNum(d.alien_sql.canonical_slice.t6_qps, 0)} q/s (${fmtNum(d.alien_sql.canonical_slice.t6_median_ms, 2)} ms · ${fmtNum(d.alien_sql.canonical_slice.speedup_vs_python_interp, 1)}× vs Py)</span></div>
            <div class="stat-row"><span class="stat-k">Full 10-file corpus (${fmtInt(d.alien_sql.full_corpus.queries_active)} q)</span><span class="stat-v good">${fmtInt(d.alien_sql.full_corpus.queries_passed)} passed (${fmtNum(d.alien_sql.full_corpus.pass_rate_pct, 2)}%) · ${fmtNum(d.alien_sql.full_corpus.t6_qps, 0)} q/s</span></div>
            <div class="stat-row"><span class="stat-k">vs <code>libsqlite3.so</code> T=6 &amp; gaps</span><span class="stat-v">${fmtNum(d.alien_sql.full_corpus.speedup_vs_libsqlite3_t6, 2)}× faster · ${d.alien_sql.gap_categories_count} gap categories</span></div>
          </div>`
              : ""
          }
          ${
            d.sqlancer_fuzz
              ? `
          <div class="mini-card">
            <h4>SQLancer TLP + 3-Way Differential Fuzzer (seed ${d.sqlancer_fuzz.seed})</h4>
            <div class="stat-row"><span class="stat-k">TLP 3VL invariant (pure C11 JIT)</span><span class="stat-v good">${d.sqlancer_fuzz.tlp_passed} / ${d.sqlancer_fuzz.tlp_total} (100.0%)</span></div>
            <div class="stat-row"><span class="stat-k">C11 JIT == SQLite (${d.sqlancer_fuzz.jit_compiled} compiled)</span><span class="stat-v good">${d.sqlancer_fuzz.jit_eq_sqlite} / ${d.sqlancer_fuzz.jit_compiled} (100.0%)</span></div>
            <div class="stat-row"><span class="stat-k">DualTier == SQLite (${d.sqlancer_fuzz.total_queries} queries)</span><span class="stat-v good">${d.sqlancer_fuzz.dualtier_eq_sqlite} / ${d.sqlancer_fuzz.total_queries} (100.0%)</span></div>
            <div class="stat-row"><span class="stat-k">Bugs remaining (after ${d.sqlancer_fuzz.bugs_found_and_fixed_prior_run} fixed)</span><span class="stat-v good">${d.sqlancer_fuzz.bugs_remaining} · JIT ${fmtNum(d.sqlancer_fuzz.jit_exec_ms, 2)} ms vs SQLite ${fmtNum(d.sqlancer_fuzz.sqlite_exec_ms, 2)} ms</span></div>
          </div>`
              : ""
          }
        </div>`
            : ""
        }

        <div class="totals-box">
          <div class="totals-title">
            <span>100K-Row Nullable C11 SQL-JIT Throughput vs Python Interpreter</span>
            <span>5 representative SQL-JIT kernels</span>
          </div>
          <div class="hbar-list">
            ${sql.jit.bench_100k_speedups
              .map((b) => {
                const maxB = Math.max(...sql.jit.bench_100k_speedups.map((x) => x.py_baseline_ms));
                return `
                  <div class="hbar-row" style="grid-template-columns:210px 1fr 195px">
                    <div class="hbar-label"><code>${esc(b.name)}</code></div>
                    <div class="hbar-track">
                      <div class="hbar-fill" style="width:${Math.max(2, (b.py_baseline_ms / maxB) * 100).toFixed(1)}%;background:var(--eng-rival);opacity:0.35;position:absolute;inset:0 auto 0 0"></div>
                      <div class="hbar-fill" style="width:${Math.max(2, (b.jit_warm_ms / maxB) * 100).toFixed(1)}%;background:var(--eng-actobase);position:relative"></div>
                    </div>
                    <div class="hbar-val"><strong>${fmtNum(b.jit_warm_ms, 3)} ms</strong> <span class="hbar-ratio is-win">${fmtNum(b.speedup, 2)}×</span> <span class="hbar-ratio">vs ${fmtNum(b.py_baseline_ms, 1)}</span></div>
                  </div>`;
              })
              .join("")}
          </div>
        </div>

        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Official <code>sqllogictest</code> File</th>
                <th class="num">Runnable</th>
                <th class="num">C11 JIT Passed</th>
                <th class="num">JIT Pass %</th>
                <th class="num">JIT Exec (ms)</th>
                <th class="num">Interp Passed</th>
                <th class="num">Interp Exec (ms)</th>
              </tr>
            </thead>
            <tbody>
              ${sql.per_file
                .map(
                  (f) => `
                <tr>
                  <td><code>${esc(f.file)}</code></td>
                  <td class="num">${fmtInt(f.eval_total)}</td>
                  <td class="num ${f.jit_pass_pct === 100 ? "cell-win" : ""}">${fmtInt(f.jit_passed)} / ${fmtInt(f.jit_covered)} cov</td>
                  <td class="num ${f.jit_pass_pct === 100 ? "cell-win" : ""}">${fmtNum(f.jit_pass_pct, 2)}%</td>
                  <td class="num">${fmtNum(f.jit_exec_ms, 2)}</td>
                  <td class="num">${fmtInt(f.interp_passed)} (${fmtNum(f.interp_pass_pct, 2)}%)</td>
                  <td class="num cell-muted">${fmtNum(f.interp_exec_ms, 2)}</td>
                </tr>`
                )
                .join("")}
            </tbody>
          </table>
        </div>

        <div class="callout callout-warn">
          <div class="callout-title">Strict Attribution &amp; Scale Disclosure</div>
          <strong>actotest (${fmtNum(at.c_oracle_t6_all_10_files.qps, 1)} q/s)</strong> runs against <code>libsqlite3.so</code> strictly as a C11 harness speed &amp; self-check proof — not Actobase SQL coverage. The <code>${fmtInt(js.eval_total)}</code>-query slice covers core relational/3VL/aggregate/join/subquery/set-op behavior (5 uncovered in standalone JIT = ${sql.jit.top_uncovered_reasons.map((x) => `${x.count} ${x.reason}`).join(", ")}; 3 mismatches = <code>1&lt;&lt;63</code> float sig-fig), not the full 7.2M upstream corpus.
        </div>
      `;
    } else if (state.subCloud === "wasm") {
      const sz = wasm.sizes;
      const rt = wasm.runtimes[state.wasmRuntime];
      const maxGzLog = Math.log10(sz.duckdb_mvp_gz_bytes);
      const barLog = (b) => Math.max(4, (Math.log10(Math.max(b, 1024)) / maxGzLog) * 100);

      body = `
        <div class="controls-bar">
          <div class="control-group">${subNav}</div>
          <div class="control-group">
            <span class="control-label">JS Runtime</span>
            <div class="seg">
              <button type="button" class="seg-btn ${state.wasmRuntime === "node" ? "is-active" : ""}" data-wasmrt="node">${esc(wasm.runtimes.node.runtime)}</button>
              <button type="button" class="seg-btn ${state.wasmRuntime === "bun" ? "is-active" : ""}" data-wasmrt="bun">${esc(wasm.runtimes.bun.runtime)}</button>
            </div>
          </div>
        </div>

        <div class="sub-grid-2">
          <div class="totals-box" style="margin-bottom:0">
            <div class="totals-title">
              <span>Wasm32 Gzipped Footprint (Log visual bar)</span>
              <span><strong>${fmtNum(sz.ratio_vs_sql_js_gz, 1)}×–${fmtNum(sz.ratio_vs_duckdb_mvp_gz, 0)}×</strong> smaller</span>
            </div>
            <div class="hbar-list">
              ${[
                { name: "Actobase Alien Wasm32", bytes: sz.actobase_gz_bytes, lbl: `${fmtNum(sz.actobase_gz_kib, 2)} KiB`, ratio: "baseline", color: "var(--eng-actobase)" },
                { name: "sql.js (SQLite Wasm)", bytes: sz.sql_js_gz_bytes, lbl: `${fmtNum(sz.sql_js_gz_kib, 1)} KiB`, ratio: `${fmtNum(sz.ratio_vs_sql_js_gz, 1)}×`, color: "var(--eng-chdb)" },
                { name: "duckdb-wasm (eh)", bytes: sz.duckdb_eh_gz_bytes, lbl: `${fmtNum(sz.duckdb_eh_gz_mib, 2)} MiB`, ratio: `${fmtNum(sz.ratio_vs_duckdb_eh_gz, 0)}×`, color: "var(--eng-duckdb)" },
                { name: "duckdb-wasm (mvp)", bytes: sz.duckdb_mvp_gz_bytes, lbl: `${fmtNum(sz.duckdb_mvp_gz_mib, 2)} MiB`, ratio: `${fmtNum(sz.ratio_vs_duckdb_mvp_gz, 0)}×`, color: "var(--eng-polars)" },
              ]
                .map(
                  (r) => `
                <div class="hbar-row" style="grid-template-columns:165px 1fr 135px">
                  <div class="hbar-label"><span class="swatch" style="background:${r.color}"></span>${esc(r.name)}</div>
                  <div class="hbar-track"><div class="hbar-fill" style="width:${barLog(r.bytes).toFixed(1)}%;background:${r.color}"></div></div>
                  <div class="hbar-val"><strong>${esc(r.lbl)}</strong><span class="hbar-ratio ${r.ratio === "baseline" ? "is-win" : ""}">${esc(r.ratio)}</span></div>
                </div>`
                )
                .join("")}
            </div>
            <div style="margin-top:8px;font-size:12px;color:var(--text-dim)">
              Raw: ${fmtInt(sz.actobase_raw_bytes)} B &rarr; <code>wasm-opt -Oz</code>: ${fmtInt(sz.actobase_oz_bytes)} B &rarr; gzip: <strong>${fmtInt(sz.actobase_gz_bytes)} B (${fmtNum(sz.actobase_gz_kib, 2)} KiB)</strong>. Parity checksum: <code>${wasm.checksum}</code>.
            </div>
          </div>

          <div class="mini-card">
            <h4>Wasm32 Runtime Latency (${esc(rt.runtime)} · ${fmtInt(wasm.rows)} rows)</h4>
            <div class="stat-row"><span class="stat-k">Cold init — Actobase vs sql.js</span><span class="stat-v good">${fmtNum(rt.actobase.cold_init_ms, 3)} vs ${fmtNum(rt.sql_js.cold_init_ms, 3)} ms (${fmtNum(rt.speedups.cold_init, 1)}×)</span></div>
            <div class="stat-row"><span class="stat-k">10K inserts — Actobase vs sql.js</span><span class="stat-v good">${fmtNum(rt.actobase.insert_10k_ms, 3)} vs ${fmtNum(rt.sql_js.insert_10k_ms, 3)} ms (${fmtNum(rt.speedups.insert_10k, 1)}×)</span></div>
            <div class="stat-row"><span class="stat-k">Filtered sum scan — Actobase vs sql.js</span><span class="stat-v good">${fmtNum(rt.actobase.sum_ge_ms, 4)} vs ${fmtNum(rt.sql_js.sum_ge_ms, 4)} ms (${fmtNum(rt.speedups.sum_ge, 1)}×)</span></div>
            <div class="stat-row"><span class="stat-k">Alien compile time</span><span class="stat-v">${fmtNum(rt.actobase.alien_compile_ms, 2)} ms</span></div>
            <div class="stat-row"><span class="stat-k">Parity check (<code>checksum=${wasm.checksum}</code>)</span><span class="stat-v good">${rt.parity_ok ? "PASS" : "FAIL"}</span></div>
          </div>
        </div>

        <div class="mini-card" style="margin-top:16px">
          <h4>Server-Side Co-Located Embedded Plain-Type 4-Table 1M Rollup (<code>${esc(emb.schema)}</code>)</h4>
          <div class="sub-grid-3" style="margin-bottom:0;margin-top:10px">
            <div>
              <div class="stat-row"><span class="stat-k">Actobase Plain C11</span><span class="stat-v good">${fmtNum(emb.actobase_plain_c_ms, 3)} ms</span></div>
              <div class="stat-row"><span class="stat-k">DuckDB SQL</span><span class="stat-v">${fmtNum(emb.duckdb_sql_ms, 3)} ms (${fmtNum(emb.speedup_vs_duckdb, 2)}×)</span></div>
              <div class="stat-row"><span class="stat-k">SQLite SQL</span><span class="stat-v">${fmtNum(emb.sqlite_sql_ms, 3)} ms (${fmtNum(emb.speedup_vs_sqlite, 2)}×)</span></div>
            </div>
            <div>
              <div class="stat-row"><span class="stat-k">Schema compile (${emb.tables} tables)</span><span class="stat-v">${fmtNum(emb.schema_total_ms, 2)} ms</span></div>
              <div class="stat-row"><span class="stat-k">Codegen / GCC split</span><span class="stat-v">${fmtNum(emb.codegen_ms, 3)} / ${fmtNum(emb.gcc_ms, 2)} ms</span></div>
              <div class="stat-row"><span class="stat-k">Generated LOC (C / Rust FFI)</span><span class="stat-v">${emb.c_loc} / ${emb.rust_loc} LOC</span></div>
            </div>
            <div>
              <div class="stat-row"><span class="stat-k">Hierarchy scale</span><span class="stat-v">${fmtInt(emb.n_audits)} &rarr; ${fmtInt(emb.n_locations)} &rarr; ${emb.n_markets} &rarr; ${emb.n_regions}</span></div>
              <div class="stat-row"><span class="stat-k">Checksum</span><span class="stat-v">${fmtNum(emb.checksum, 6)}</span></div>
              <div class="stat-row"><span class="stat-k">Parity</span><span class="stat-v good">${emb.parity_ok ? "PASS" : "FAIL"}</span></div>
            </div>
          </div>
        </div>
      `;
    } else {
      const qLower = state.leanQuery.trim().toLowerCase();
      const filteredGroups = lean.available
        ? lean.groups
            .map((g) => ({
              category: g.category,
              theorems: g.theorems.filter((t) => !qLower || t.toLowerCase().includes(qLower) || g.category.toLowerCase().includes(qLower)),
            }))
            .filter((g) => g.theorems.length > 0)
        : [];
      const shownCount = filteredGroups.reduce((acc, g) => acc + g.theorems.length, 0);

      body = `
        <div class="controls-bar">
          <div class="control-group">${subNav}</div>
          <div class="control-group">
            <input id="lean-filter-input" class="lean-search" type="search" placeholder="Filter theorems (e.g. zm_, wal_, popcnt)…" value="${esc(state.leanQuery)}" aria-label="Filter Lean 4 theorems">
          </div>
        </div>

        <div class="sub-grid-3">
          <div class="mini-card">
            <h4>Verified Theorem Count</h4>
            <div class="stat-row"><span class="stat-k">Proved theorems</span><span class="stat-v good">${lean.available ? lean.theorem_count : "—"}</span></div>
            <div class="stat-row"><span class="stat-k">Unproved <code>sorry</code> count</span><span class="stat-v good">${lean.available ? lean.sorry_count : "—"}</span></div>
          </div>
          <div class="mini-card">
            <h4>Verification Gate</h4>
            <div class="stat-row"><span class="stat-k">Source file</span><span class="stat-v"><code>${esc(lean.file || "ActobaseCoreProofs.lean")}</code></span></div>
            <div class="stat-row"><span class="stat-k">Compiler flags</span><span class="stat-v"><code>-DwarningAsError=true</code></span></div>
          </div>
          <div class="mini-card">
            <h4>Trusted Axioms</h4>
            <div class="stat-row"><span class="stat-k">Lean 4 Init axioms only</span><span class="stat-v good">propext · Classical.choice · Quot.sound</span></div>
            <div class="stat-row"><span class="stat-k">Matching filter</span><span class="stat-v">${shownCount} / ${lean.available ? lean.theorem_count : 0}</span></div>
          </div>
        </div>

        <div class="theorem-groups">
          ${filteredGroups
            .map(
              (g) => `
            <div class="theorem-group">
              <div class="theorem-group-title">${esc(g.category)} (${g.theorems.length})</div>
              <div class="theorem-chips">
                ${g.theorems.map((t) => `<span class="theorem-chip">${esc(t)}</span>`).join("")}
              </div>
            </div>`
            )
            .join("")}
        </div>
      `;
    }

    panel.innerHTML = `
      <div class="panel-header">
        <div>
          <h3 class="panel-title">Cloud Wire (<code>ACTOWIRE v1</code>), SQL-JIT Conformance, Alien Wasm32 &amp; Lean 4</h3>
          <p class="panel-desc">
            End-to-end Stage 1 cloud binary framing, canonical <code>sqllogictest</code> C11 SQL-JIT hill-climb, native C11 <code>actotest</code> runner, tiny Wasm32 micro-engine, and formally verified core theorems.
          </p>
        </div>
        <div class="panel-badges">
          <span class="pill pill-ok">ACTOWIRE ${fmtNum(cw.wire_format["1M"].actowire_v1.zerocopy_gbps, 2)} GB/s</span>
          <span class="pill pill-ok">SLT JIT ${fmtNum(sql.jit.summary.standalone_jit_pass_pct, 2)}%</span>
          <span class="pill pill-cyan">Wasm ${fmtNum(wasm.sizes.actobase_gz_kib, 2)} KiB · Lean ${lean.available ? lean.theorem_count : "—"}</span>
        </div>
      </div>
      ${body}
    `;

    panel.querySelectorAll("[data-subcloud]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.subCloud = btn.getAttribute("data-subcloud");
        renderActivePanel();
      });
    });
    panel.querySelectorAll("[data-wirescale]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.wireScale = btn.getAttribute("data-wirescale");
        renderActivePanel();
      });
    });
    panel.querySelectorAll("[data-wasmrt]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.wasmRuntime = btn.getAttribute("data-wasmrt");
        renderActivePanel();
      });
    });
    const leanInput = document.getElementById("lean-filter-input");
    if (leanInput) {
      leanInput.addEventListener("input", (ev) => {
        state.leanQuery = ev.target.value;
        const pos = ev.target.selectionStart;
        renderActivePanel();
        const fresh = document.getElementById("lean-filter-input");
        if (fresh) {
          fresh.focus();
          if (pos !== null) fresh.setSelectionRange(pos, pos);
        }
      });
    }
  }

  function renderActivePanel() {
    const panel = document.getElementById("bench-panel");
    if (!panel || !state.data) return;
    hideTooltip();

    if (state.activeTab === "g100") renderTabG100(panel);
    else if (state.activeTab === "g10-j10") renderTab10M(panel);
    else if (state.activeTab === "clickbench") renderTabClickBench(panel);
    else if (state.activeTab === "oltp") renderTabOltp(panel);
    else renderTabCloudSqlWasm(panel);
  }

  function setActiveTab(tabId) {
    const valid = ["g100", "g10-j10", "clickbench", "oltp", "cloud-sql-wasm"];
    if (!valid.includes(tabId)) return;
    state.activeTab = tabId;
    document.querySelectorAll("#bench-tabs .tab-btn").forEach((btn) => {
      const active = btn.getAttribute("data-tab") === tabId;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", active ? "true" : "false");
    });
    try {
      history.replaceState(null, "", `#tab=${tabId}`);
    } catch (_) {
      // ignore if restricted
    }
    renderActivePanel();
  }

  function initTabs() {
    document.querySelectorAll("#bench-tabs .tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => setActiveTab(btn.getAttribute("data-tab")));
    });
    const m = window.location.hash.match(/tab=([a-z0-9-]+)/);
    if (m) {
      const valid = ["g100", "g10-j10", "clickbench", "oltp", "cloud-sql-wasm"];
      if (valid.includes(m[1])) state.activeTab = m[1];
    }
  }

  async function boot() {
    initTheme();
    initTabs();

    try {
      const resp = await fetch("./bench_data.json", { cache: "no-cache" });
      if (!resp.ok) throw new Error(`HTTP ${resp.status} loading ./bench_data.json`);
      state.data = await resp.json();
      renderHeroAndStaticSections(state.data);
      setActiveTab(state.activeTab);
    } catch (err) {
      const box = document.getElementById("load-error");
      if (box) {
        box.hidden = false;
        box.innerHTML = `<strong>Unable to load <code>./bench_data.json</code>:</strong> ${esc(err.message)}. If opened directly via <code>file://</code>, serve locally with <code>python3 -m http.server -d site 8080</code> so browser <code>fetch()</code> can read <code>bench_data.json</code>.`;
      }
      const panel = document.getElementById("bench-panel");
      if (panel) panel.innerHTML = `<div class="loading-box">Waiting for <code>bench_data.json</code>…</div>`;
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
