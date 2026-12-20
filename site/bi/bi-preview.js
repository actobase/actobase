/* Actobase Live BI Workspace — Typed-Array Columnar Engine (50K–250K Rows, Zero-CDN, Zero-eval, XSS-safe) */
(function () {
  "use strict";

  const SVG_NS = "http://www.w3.org/2000/svg";
  const ALLOWED_SCALES = [50000, 100000, 250000];
  const PAGE_SIZE = 50;

  const DATASETS = {
    saas_revenue: {
      id: "saas_revenue",
      table: "saas_revenue",
      label: "SaaS Revenue",
      desc: "Columnar B2B SaaS recurring revenue, expansion, retention cohorts, and account health across 24 months, 5 regions, and 4 segments. Click across multiple windows at once to cross-filter live.",
      dims: {
        period: Array.from({ length: 24 }, (_, i) => {
          const y = 25 + Math.floor(i / 12);
          const m = (i % 12) + 1;
          return `${y}-${String(m).padStart(2, "0")}`;
        }),
        region: ["North America", "Europe", "Asia-Pacific", "Latin America", "Middle East"],
        segment: ["Enterprise", "Mid-Market", "Growth", "Starter"],
        cohort: ["2025-Q1", "2025-Q2", "2025-Q3", "2025-Q4", "2026-Q1", "2026-Q2"],
        status: ["Expanding", "Healthy", "At Risk", "Churned"],
      },
      dimTitles: {
        period: "Window 1 · Monthly MRR Trend",
        region: "Window 2 · MRR by Region",
        segment: "Window 3 · MRR by Segment",
        matrix: "Window 4 · Cohort × Account Health",
        drill: "Window 5 · Accounts Ledger",
      },
      m1Label: "MRR",
      m2Label: "Expansion",
      m1Format: "money",
      m2Format: "money",
      entityPrefix: "ACCT",
      sqlPresets: [
        { label: "MRR by Region", sql: "SELECT region, COUNT(*) AS rows, SUM(m1) AS total_mrr FROM saas_revenue GROUP BY region ORDER BY total_mrr DESC LIMIT 10" },
        { label: "Segment Health", sql: "SELECT segment, status, COUNT(*) AS rows, SUM(m1) AS total_mrr FROM saas_revenue GROUP BY segment, status ORDER BY total_mrr DESC LIMIT 12" },
        { label: "Top Accounts", sql: "SELECT entity, region, segment, m1, m2, status FROM saas_revenue ORDER BY m1 DESC LIMIT 20" },
      ],
    },
    ecommerce_fulfillment: {
      id: "ecommerce_fulfillment",
      table: "ecommerce_orders",
      label: "E-Commerce & SLA",
      desc: "High-volume order GMV, fulfillment SLA performance, regional hubs, and carrier health across 24 weeks, 5 regions, and 4 channels. Cross-filter live across all 5 windows.",
      dims: {
        period: Array.from({ length: 24 }, (_, i) => `W${String(i + 1).padStart(2, "0")}`),
        region: ["US-East", "US-West", "EU-Central", "UK-North", "APAC-SG"],
        segment: ["Direct Web", "Mobile App", "B2B Portal", "Marketplace"],
        cohort: ["Express", "Priority", "Standard", "Freight", "Same-Day", "Click&Col"],
        status: ["On Time", "Delayed", "Exception", "Returned"],
      },
      dimTitles: {
        period: "Window 1 · Weekly GMV",
        region: "Window 2 · GMV by Hub",
        segment: "Window 3 · GMV by Channel",
        matrix: "Window 4 · Service × Delivery Status",
        drill: "Window 5 · Orders Ledger",
      },
      m1Label: "GMV",
      m2Label: "Shipping",
      m1Format: "money",
      m2Format: "money",
      entityPrefix: "ORD",
      sqlPresets: [
        { label: "GMV by Hub", sql: "SELECT region, COUNT(*) AS orders, SUM(m1) AS gmv FROM ecommerce_orders GROUP BY region ORDER BY gmv DESC LIMIT 10" },
        { label: "Delivery SLA", sql: "SELECT status, COUNT(*) AS orders, AVG(m2) AS avg_ship FROM ecommerce_orders GROUP BY status ORDER BY orders DESC LIMIT 10" },
        { label: "Largest Orders", sql: "SELECT entity, region, segment, m1, status FROM ecommerce_orders ORDER BY m1 DESC LIMIT 20" },
      ],
    },
    cloud_telemetry: {
      id: "cloud_telemetry",
      table: "cloud_telemetry",
      label: "Cloud Telemetry",
      desc: "Synthetic service request volume, latency distributions, error budgets, and regional traffic across 24 hours, 5 POPs, and 4 service tiers. Multi-select across windows in milliseconds.",
      dims: {
        period: Array.from({ length: 24 }, (_, i) => `${String(i).padStart(2, "0")}:00`),
        region: ["fra-1", "iad-1", "sfo-1", "nrt-1", "sin-1"],
        segment: ["SQL Engine", "Edge API", "BI Query", "Ingest"],
        cohort: ["v3.2", "v3.3", "v3.4", "v3.5", "v4.0-rc", "canary"],
        status: ["2xx OK", "3xx Cache", "4xx Client", "5xx Error"],
      },
      dimTitles: {
        period: "Window 1 · Hourly Request Load",
        region: "Window 2 · Requests by POP",
        segment: "Window 3 · Load by Service",
        matrix: "Window 4 · Release × HTTP Status",
        drill: "Window 5 · Traces Ledger",
      },
      m1Label: "Requests",
      m2Label: "Latency ms",
      m1Format: "num",
      m2Format: "ms",
      entityPrefix: "TRC",
      sqlPresets: [
        { label: "POP Latency", sql: "SELECT region, COUNT(*) AS traces, AVG(m2) AS avg_ms FROM cloud_telemetry GROUP BY region ORDER BY avg_ms DESC LIMIT 10" },
        { label: "Status Mix", sql: "SELECT segment, status, COUNT(*) AS traces FROM cloud_telemetry GROUP BY segment, status ORDER BY traces DESC LIMIT 12" },
        { label: "Slowest Traces", sql: "SELECT entity, region, segment, m2, status FROM cloud_telemetry ORDER BY m2 DESC LIMIT 20" },
      ],
    },
  };

  // Immutable domain-value color bindings (NEVER assigned by filtered array position)
  const DOMAIN_COLORS = {
    region: ["--s2", "--s1", "--s3", "--s4", "--s5"],
    segment: ["--s3", "--s2", "--s4", "--s5"],
    status: ["--s3", "--s2", "--s4", "--s6"],
  };

  const NL_EXAMPLES = {
    saas_revenue: [
      "EU + US Enterprise > $3000 sort m1 desc",
      "hide Starter show Expanding",
      "2025-Q1 At Risk sort delta desc",
    ],
    ecommerce_fulfillment: [
      "US-East + EU-Central Direct Web > $150 sort m1 desc",
      "hide Marketplace show Delayed",
      "Express Exception sort m2 desc",
    ],
    cloud_telemetry: [
      "hide SQL Engine show 5xx Error latency > 100ms",
      "fra-1 + iad-1 canary sort m2 desc",
      "Edge API 2xx OK sort m1 desc",
    ],
  };

  const state = {
    dsId: "saas_revenue",
    rowCount: 100000,
    layout: "2d",
    autoZoom: false,
    filters: {
      period: new Set(),
      region: new Set(),
      segment: new Set(),
      cohort: new Set(),
      status: new Set(),
    },
    minM1: null,
    maxM1: null,
    minM2: null,
    nlLimit: null,
    lastIr: null,
    lastIrMs: 0,
    sortCol: "m1",
    sortDir: "desc", // "asc" | "desc" | "none"
    page: 0,
    initMs: 0,
    lastFilterMs: 0,
    lastSortMs: 0,
    lastChartSvgId: "chart1-svg",
    store: null,
    agg: null,
    matchedIndices: null,
    matchedLen: 0,
    inspectedRow: -1,
  };

  let themePalette = null;

  function el(tag, attrs, text) {
    const node = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v !== undefined && v !== null) node.setAttribute(k, String(v));
      }
    }
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function svgEl(tag, attrs, text) {
    const node = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v !== undefined && v !== null) node.setAttribute(k, String(v));
      }
    }
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function clear(node) {
    while (node && node.firstChild) node.removeChild(node.firstChild);
  }

  function readThemePalette() {
    const cs = getComputedStyle(document.documentElement);
    const get = (name) => cs.getPropertyValue(name).trim() || "#888";
    themePalette = {
      "--grid": get("--grid"),
      "--ghost": get("--ghost"),
      "--text-dim": get("--text-dim"),
      "--text-muted": get("--text-muted"),
      "--text": get("--text"),
      "--bad": get("--bad"),
      "--ok": get("--ok"),
      "--gold": get("--gold"),
      "--surface": get("--surface"),
      "--surface-2": get("--surface-2"),
      "--accent-bright": get("--accent-bright"),
      "--s1": get("--s1"),
      "--s2": get("--s2"),
      "--s3": get("--s3"),
      "--s4": get("--s4"),
      "--s5": get("--s5"),
      "--s6": get("--s6"),
    };
    return themePalette;
  }

  function cssVar(name) {
    if (themePalette && themePalette[name]) return themePalette[name];
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || "#888";
  }

  function fmtMetric(val, fmt) {
    const v = Number(val) || 0;
    if (fmt === "money") {
      if (Math.abs(v) >= 1e9) return "$" + (v / 1e9).toFixed(2) + "B";
      if (Math.abs(v) >= 1e6) return "$" + (v / 1e6).toFixed(2) + "M";
      if (Math.abs(v) >= 1e3) return "$" + (v / 1e3).toFixed(1) + "K";
      return "$" + Math.round(v).toLocaleString("en-US");
    }
    if (fmt === "ms") return v.toFixed(1) + " ms";
    if (Math.abs(v) >= 1e6) return (v / 1e6).toFixed(2) + "M";
    if (Math.abs(v) >= 1e3) return (v / 1e3).toFixed(1) + "K";
    return Math.round(v).toLocaleString("en-US");
  }

  function fmtInt(n) {
    return (Number(n) || 0).toLocaleString("en-US");
  }

  function showToast(msg) {
    const t = document.getElementById("bi-toast");
    if (!t) return;
    t.textContent = msg;
    t.classList.add("is-show");
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => t.classList.remove("is-show"), 2200);
  }

  function applyTheme(theme) {
    const next = theme === "light" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem("acto-theme", next); } catch (_) {}
    const btn = document.getElementById("theme-toggle");
    if (btn) btn.textContent = next === "light" ? "Dark mode" : "Light mode";
  }

  function applyLayout(mode, notify) {
    const next = mode === "3d" ? "3d" : "2d";
    state.layout = next;
    const grid = document.getElementById("bi-chart-grid");
    if (grid) grid.dataset.layout = next;
    document.querySelectorAll(".layout-btn").forEach((b) => {
      const active = b.dataset.layout === next;
      b.classList.toggle("is-active", active);
      b.setAttribute("aria-pressed", active ? "true" : "false");
    });
    if (next === "2d") {
      document.querySelectorAll(".chart-card").forEach((c) => {
        c.style.removeProperty("--hover-rx");
        c.style.removeProperty("--hover-ry");
      });
    }
    if (notify) {
      showToast(next === "3d" ? "3D perspective preview enabled" : "2D flat layout enabled");
    }
  }

  /* -----------------------------------------------------------------------
   * Compact Typed-Array Columnar Engine (Uint8Array / Int32Array / Uint32Array)
   * Zero per-row JS objects; single-pass baseline & cross-filter aggregation
   * ----------------------------------------------------------------------- */
  function buildStore(dsId, N) {
    const t0 = performance.now();
    const period = new Uint8Array(N);
    const region = new Uint8Array(N);
    const segment = new Uint8Array(N);
    const cohort = new Uint8Array(N);
    const status = new Uint8Array(N);
    const m1 = new Int32Array(N);
    const m2 = new Int32Array(N);
    const entityId = new Uint32Array(N);
    const deltaBps = new Int16Array(N);

    // Fast precomputed LUTs (zero integer division/modulo or float ops in the 100K/250K hot loop!)
    const rLut = new Uint8Array(128);
    const sLut = new Uint8Array(128);
    const stLut = new Uint8Array(128);
    const pMod = new Uint8Array(256);
    const cMod = new Uint8Array(64);
    for (let k = 0; k < 256; k++) pMod[k] = k % 24;
    for (let k = 0; k < 64; k++) cMod[k] = k % 6;
    const rCut = [44, 77, 100, 117];
    const sCut = [23, 59, 97];
    const stCut = dsId === "cloud_telemetry" ? [105, 118, 124] : dsId === "ecommerce_fulfillment" ? [97, 114, 123] : [33, 100, 118];
    for (let k = 0; k < 128; k++) {
      rLut[k] = k < rCut[0] ? 0 : k < rCut[1] ? 1 : k < rCut[2] ? 2 : k < rCut[3] ? 3 : 4;
      sLut[k] = k < sCut[0] ? 0 : k < sCut[1] ? 1 : k < sCut[2] ? 2 : 3;
      stLut[k] = k < stCut[0] ? 0 : k < stCut[1] ? 1 : k < stCut[2] ? 2 : 3;
    }
    const segBase = new Int32Array([5200, 1950, 820, 290]);
    const segOrd = new Int32Array([208, 78, 33, 12]);
    const segReq = new Int32Array([183, 75, 37, 20]);
    const segLat = new Int32Array([14, 6, 48, 28]);
    const pScale = new Int32Array(24);
    for (let k = 0; k < 24; k++) {
      pScale[k] = dsId === "saas_revenue" ? (1024 + k * 33) : (k >= 18 && k <= 22 ? 1380 : 1024);
    }

    const baseP = new Float64Array(24);
    const baseR = new Float64Array(5);
    const baseS = new Float64Array(4);
    const baseCell = new Float64Array(24);
    const baseCntP = new Uint32Array(24);
    const baseCntR = new Uint32Array(5);
    const baseCntS = new Uint32Array(4);
    const baseCntCell = new Uint32Array(24);

    let x = (dsId === "saas_revenue" ? 0x1a2b3c4d : dsId === "ecommerce_fulfillment" ? 0x5e6f7081 : 0x91a2b3c4) ^ (N * 2654435761);
    let totalM1 = 0;
    let totalM2 = 0;

    if (dsId === "saas_revenue") {
      for (let i = 0; i < N; i++) {
        x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
        const u = x >>> 0;
        const p = pMod[(u + i) & 255];
        const r = rLut[u & 127];
        const s = sLut[(u >>> 7) & 127];
        const c = cMod[(u >>> 14) & 63];
        const st = stLut[(u >>> 20) & 127];
        const v1 = ((Math.imul(segBase[s], 68 + ((u >>> 2) & 63)) >> 6) * pScale[p]) >> 10;
        const v2 = st === 0 ? ((v1 * (12 + (u & 15))) >> 6) : st === 3 ? -((v1 * (10 + (u & 15))) >> 6) : ((v1 * (u & 7)) >> 6);
        const db = st === 0 ? 400 + ((u & 1023) << 1) : st === 1 ? 50 + (u & 511) : st === 2 ? -600 + (u & 511) : -2400 + (u & 1023);
        period[i] = p; region[i] = r; segment[i] = s; cohort[i] = c; status[i] = st;
        m1[i] = v1; m2[i] = v2; entityId[i] = 100000 + (i & 16383); deltaBps[i] = db;
        const cell = (c << 2) | st;
        baseP[p] += v1; baseCntP[p]++; baseR[r] += v1; baseCntR[r]++; baseS[s] += v1; baseCntS[s]++; baseCell[cell] += v1; baseCntCell[cell]++;
        totalM1 += v1; totalM2 += v2;
      }
    } else if (dsId === "ecommerce_fulfillment") {
      for (let i = 0; i < N; i++) {
        x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
        const u = x >>> 0;
        const p = pMod[(u + i) & 255];
        const r = rLut[u & 127];
        const s = sLut[(u >>> 7) & 127];
        const c = cMod[(u >>> 14) & 63];
        const st = stLut[(u >>> 20) & 127];
        let v1 = (Math.imul(segOrd[s], 40 + ((u >>> 2) & 127)) * pScale[p]) >> 16;
        if (v1 < 18) v1 = 18;
        const v2 = 4 + (r << 1) + ((3 - s) * 3) + (u & 15);
        const db = st === 0 ? 100 + (u & 511) : st === 1 ? -(200 + (u & 511)) : -(800 + (u & 1023));
        period[i] = p; region[i] = r; segment[i] = s; cohort[i] = c; status[i] = st;
        m1[i] = v1; m2[i] = v2; entityId[i] = 100000 + (i & 16383); deltaBps[i] = db;
        const cell = (c << 2) | st;
        baseP[p] += v1; baseCntP[p]++; baseR[r] += v1; baseCntR[r]++; baseS[s] += v1; baseCntS[s]++; baseCell[cell] += v1; baseCntCell[cell]++;
        totalM1 += v1; totalM2 += v2;
      }
    } else {
      for (let i = 0; i < N; i++) {
        x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
        const u = x >>> 0;
        const p = pMod[(u + i) & 255];
        const r = rLut[u & 127];
        const s = sLut[(u >>> 7) & 127];
        const c = cMod[(u >>> 14) & 63];
        const st = stLut[(u >>> 20) & 127];
        const v1 = 10 + segReq[s] + ((u >>> 2) & 127) + (p >= 12 && p <= 19 ? 45 : 0);
        const v2 = segLat[s] + r * 3 + (st === 3 ? 85 + (u & 127) : st === 2 ? 12 + (u & 31) : (u & 15));
        const db = st === 3 ? -(1200 + (u & 1023)) : (u & 511) - 100;
        period[i] = p; region[i] = r; segment[i] = s; cohort[i] = c; status[i] = st;
        m1[i] = v1; m2[i] = v2; entityId[i] = 100000 + (i & 16383); deltaBps[i] = db;
        const cell = (c << 2) | st;
        baseP[p] += v1; baseCntP[p]++; baseR[r] += v1; baseCntR[r]++; baseS[s] += v1; baseCntS[s]++; baseCell[cell] += v1; baseCntCell[cell]++;
        totalM1 += v1; totalM2 += v2;
      }
    }

    const initMs = performance.now() - t0;
    return {
      dsId,
      N,
      initMs,
      period,
      region,
      segment,
      cohort,
      status,
      m1,
      m2,
      entityId,
      deltaBps,
      baseP,
      baseR,
      baseS,
      baseCell,
      baseCntP,
      baseCntR,
      baseCntS,
      baseCntCell,
      totalM1,
      totalM2,
      matchedBuf: new Int32Array(N),
    };
  }

  function activeWindowCount() {
    let w = 0;
    if (state.filters.period.size) w++;
    if (state.filters.region.size) w++;
    if (state.filters.segment.size) w++;
    if (state.filters.cohort.size || state.filters.status.size) w++;
    return w;
  }

  function runCrossFilter() {
    const st = state.store;
    const N = st.N;
    const t0 = performance.now();

    const hasP = state.filters.period.size > 0;
    const hasR = state.filters.region.size > 0;
    const hasS = state.filters.segment.size > 0;
    const hasC = state.filters.cohort.size > 0;
    const hasSt = state.filters.status.size > 0;

    const pMask = new Uint8Array(24);
    const rMask = new Uint8Array(5);
    const sMask = new Uint8Array(4);
    const cMask = new Uint8Array(6);
    const stMask = new Uint8Array(4);
    if (hasP) state.filters.period.forEach((v) => { pMask[v] = 1; }); else pMask.fill(1);
    if (hasR) state.filters.region.forEach((v) => { rMask[v] = 1; }); else rMask.fill(1);
    if (hasS) state.filters.segment.forEach((v) => { sMask[v] = 1; }); else sMask.fill(1);
    if (hasC) state.filters.cohort.forEach((v) => { cMask[v] = 1; }); else cMask.fill(1);
    if (hasSt) state.filters.status.forEach((v) => { stMask[v] = 1; }); else stMask.fill(1);

    const filtP = new Float64Array(24);
    const filtR = new Float64Array(5);
    const filtS = new Float64Array(4);
    const filtCell = new Float64Array(24);
    const cntP = new Uint32Array(24);
    const cntR = new Uint32Array(5);
    const cntS = new Uint32Array(4);
    const cntCell = new Uint32Array(24);

    const period = st.period, region = st.region, segment = st.segment, cohort = st.cohort, status = st.status;
    const m1 = st.m1, m2 = st.m2;
    const matched = st.matchedBuf;
    let matchCount = 0;
    let sumM1 = 0;
    let sumM2 = 0;
    let ok0Count = 0;

    const anyFilter = hasP || hasR || hasS || hasC || hasSt || state.minM1 !== null || state.maxM1 !== null || state.minM2 !== null;
    const minM1 = state.minM1, maxM1 = state.maxM1, minM2 = state.minM2;

    if (!anyFilter) {
      filtP.set(st.baseP); filtR.set(st.baseR); filtS.set(st.baseS); filtCell.set(st.baseCell);
      cntP.set(st.baseCntP); cntR.set(st.baseCntR); cntS.set(st.baseCntS); cntCell.set(st.baseCntCell);
      for (let i = 0; i < N; i++) {
        matched[i] = i;
        if (status[i] === 0) ok0Count++;
      }
      matchCount = N;
      sumM1 = st.totalM1;
      sumM2 = st.totalM2;
    } else {
      // Cross-highlight single pass:
      // Each chart reflects ALL OTHER dimensions so users can multi-select OR inside any active window,
      // while KPIs + Ledger reflect the exact AND intersection across ALL 5 dimensions + numeric predicates.
      for (let i = 0; i < N; i++) {
        const v1 = m1[i], v2 = m2[i];
        if ((minM1 !== null && v1 <= minM1) || (maxM1 !== null && v1 >= maxM1) || (minM2 !== null && v2 <= minM2)) continue;
        const p = period[i], r = region[i], s = segment[i], c = cohort[i], sta = status[i];
        const okP = pMask[p], okR = rMask[r], okS = sMask[s], okC = cMask[c], okSt = stMask[sta];
        if (okR & okS & okC & okSt) { filtP[p] += v1; cntP[p]++; }
        if (okP & okS & okC & okSt) { filtR[r] += v1; cntR[r]++; }
        if (okP & okR & okC & okSt) { filtS[s] += v1; cntS[s]++; }
        if (okP & okR & okS) {
          const cell = c * 4 + sta;
          filtCell[cell] += v1;
          cntCell[cell]++;
        }
        if (okP & okR & okS & okC & okSt) {
          matched[matchCount++] = i;
          sumM1 += v1;
          sumM2 += v2;
          if (sta === 0) ok0Count++;
        }
      }
    }

    state.lastFilterMs = performance.now() - t0;
    state.agg = { filtP, filtR, filtS, filtCell, cntP, cntR, cntS, cntCell, sumM1, sumM2, ok0Count, anyFilter };
    state.matchedIndices = matched;
    state.matchedLen = matchCount;
  }

  /* -----------------------------------------------------------------------
   * URL State Sync ($0/viewer shareable multi-window filter link)
   * ----------------------------------------------------------------------- */
  function loadStateFromUrl() {
    const params = new URLSearchParams(window.location.search);
    const ds = params.get("ds");
    if (ds && DATASETS[ds]) state.dsId = ds;
    const rows = Number(params.get("rows"));
    if (ALLOWED_SCALES.includes(rows)) state.rowCount = rows;
    state.layout = params.get("view") === "3d" ? "3d" : "2d";

    const meta = DATASETS[state.dsId];
    for (const dim of ["period", "region", "segment", "cohort", "status"]) {
      state.filters[dim].clear();
      const raw = params.get("f_" + dim);
      if (raw) {
        const max = meta.dims[dim].length;
        for (const tok of raw.split(",")) {
          const n = Number(tok);
          if (Number.isInteger(n) && n >= 0 && n < max) state.filters[dim].add(n);
        }
      }
    }
  }

  function buildShareParams() {
    const params = new URLSearchParams();
    params.set("ds", state.dsId);
    if (state.rowCount !== 100000) params.set("rows", String(state.rowCount));
    if (state.layout === "3d") params.set("view", "3d");
    for (const dim of ["period", "region", "segment", "cohort", "status"]) {
      if (state.filters[dim].size) {
        params.set("f_" + dim, Array.from(state.filters[dim]).sort((a, b) => a - b).join(","));
      }
    }
    return params;
  }

  function syncUrl() {
    const qs = buildShareParams().toString();
    try {
      window.history.replaceState(null, "", window.location.pathname + (qs ? "?" + qs : ""));
    } catch (_) {}
  }

  function toggleFilter(dim, idx) {
    const set = state.filters[dim];
    if (set.has(idx)) set.delete(idx);
    else set.add(idx);
    state.page = 0;
    syncUrl();
    renderAll();
  }

  function resetFilters() {
    for (const dim of ["period", "region", "segment", "cohort", "status"]) {
      state.filters[dim].clear();
    }
    state.minM1 = null;
    state.maxM1 = null;
    state.minM2 = null;
    state.nlLimit = null;
    state.lastIr = null;
    const nlIn = document.getElementById("nl-input");
    if (nlIn) nlIn.value = "";
    state.page = 0;
    syncUrl();
    renderAll();
  }

  /* -----------------------------------------------------------------------
   * Deterministic <1ms Natural Language -> Typed Query IR Parser
   * (Zero external LLM calls; maps NL cleanly to filters, range, sort, limit)
   * ----------------------------------------------------------------------- */
  function parseNlToIr(rawText) {
    const t0 = performance.now();
    const meta = DATASETS[state.dsId];
    const q = String(rawText || "").trim();
    const ql = q.toLowerCase();
    const ir = {
      raw: q,
      filters: { period: new Set(), region: new Set(), segment: new Set(), cohort: new Set(), status: new Set() },
      minM1: null,
      maxM1: null,
      minM2: null,
      sort: null,
      limit: null,
    };
    if (!q) {
      return { ir, ms: performance.now() - t0 };
    }

    // Aliases for natural phrasing
    const aliasMap = {
      region: [
        { re: /\b(us|usa|north america)\b/i, idx: 0 },
        { re: /\b(eu|europe)\b/i, idx: 1 },
        { re: /\b(apac|asia)\b/i, idx: 2 },
        { re: /\b(latam|latin america)\b/i, idx: 3 },
        { re: /\b(mea|middle east)\b/i, idx: 4 },
      ],
    };

    // Match explicit "hide <term>" / "exclude <term>" / "without <term>"
    const hideTerms = [];
    for (const m of ql.matchAll(/\b(?:hide|exclude|without|no)\s+([a-z0-9._&-]+(?:\s+[a-z0-9._&-]+)?)/g)) {
      hideTerms.push(m[1]);
    }
    const isHidden = (label) => {
      const ll = label.toLowerCase();
      return hideTerms.some((ht) => ht === ll || ll.includes(ht) || ht.startsWith(ll));
    };

    for (const dim of ["period", "region", "segment", "cohort", "status"]) {
      const labels = meta.dims[dim];
      let anyHide = false;
      const hidden = new Set();
      labels.forEach((lbl, idx) => {
        const ll = lbl.toLowerCase();
        if (hideTerms.length && isHidden(lbl)) {
          anyHide = true;
          hidden.add(idx);
        } else if (ql.includes(ll)) {
          ir.filters[dim].add(idx);
        }
      });
      if (dim === "region" && meta.id === "saas_revenue") {
        for (const a of aliasMap.region) {
          if (a.re.test(ql) && !hidden.has(a.idx)) {
            if (hideTerms.some((ht) => a.re.test(ht))) { anyHide = true; hidden.add(a.idx); }
            else ir.filters.region.add(a.idx);
          }
        }
      }
      if (anyHide && ir.filters[dim].size === 0) {
        labels.forEach((_, idx) => { if (!hidden.has(idx)) ir.filters[dim].add(idx); });
      } else if (anyHide) {
        hidden.forEach((idx) => ir.filters[dim].delete(idx));
      }
    }

    // Numeric thresholds (e.g. "> $3000", "latency > 100ms", "< 500")
    const mLat = ql.match(/(?:latency|m2|ship(?:ping)?)\s*>\s*\$?\s*(\d+(?:\.\d+)?)\s*(?:ms)?/);
    if (mLat) ir.minM2 = Number(mLat[1]);
    const mGt = ql.match(/(?:>\s*\$?\s*|over\s+\$?\s*|above\s+\$?\s*)(\d+(?:\.\d+)?)\s*(k)?/);
    if (mGt && !(mLat && ql.indexOf(mGt[0]) > ql.indexOf(mLat[0]) - 2)) {
      ir.minM1 = Math.round(Number(mGt[1]) * (mGt[2] ? 1000 : 1));
    }
    const mLt = ql.match(/(?:<\s*\$?\s*|under\s+\$?\s*|below\s+\$?\s*)(\d+(?:\.\d+)?)\s*(k)?/);
    if (mLt) ir.maxM1 = Math.round(Number(mLt[1]) * (mLt[2] ? 1000 : 1));

    // Sort clause (e.g. "sort m1 desc", "sorted by delta desc", "order by latency asc")
    const mSort = ql.match(/(?:sort(?:ed)?(?:\s+by)?|order\s+by)\s+([a-z0-9_]+)(?:\s+(asc|desc))?/);
    if (mSort) {
      const tok = mSort[1];
      const col = /m1|amount|balance|mrr|gmv|req/.test(tok) ? "m1"
        : /m2|lat|exp|ship/.test(tok) ? "m2"
        : /delta|growth/.test(tok) ? "deltaBps"
        : /period|time|date/.test(tok) ? "period"
        : /region|hub|pop/.test(tok) ? "region"
        : /seg|plan|chan|svc/.test(tok) ? "segment"
        : /cohort|svc|rel/.test(tok) ? "cohort"
        : /status|health/.test(tok) ? "status"
        : /record|entity|id/.test(tok) ? "entityId"
        : "m1";
      ir.sort = { col, dir: mSort[2] === "asc" ? "asc" : "desc" };
    }

    // Limit clause
    const mLim = ql.match(/\b(?:top|limit)\s+(\d{1,5})\b/);
    if (mLim) ir.limit = Math.min(50000, Math.max(1, Number(mLim[1])));

    return { ir, ms: performance.now() - t0 };
  }

  function applyNlQuery(rawText) {
    const { ir, ms } = parseNlToIr(rawText);
    for (const dim of ["period", "region", "segment", "cohort", "status"]) {
      state.filters[dim] = new Set(ir.filters[dim]);
    }
    state.minM1 = ir.minM1;
    state.maxM1 = ir.maxM1;
    state.minM2 = ir.minM2;
    state.nlLimit = ir.limit;
    if (ir.sort) {
      state.sortCol = ir.sort.col;
      state.sortDir = ir.sort.dir;
    }
    state.lastIr = ir;
    state.lastIrMs = ms;
    state.page = 0;
    const nlIn = document.getElementById("nl-input");
    if (nlIn) nlIn.value = ir.raw;
    const pill = document.getElementById("nl-time-pill");
    if (pill) pill.textContent = `IR: ${ms.toFixed(2)} ms`;
    syncUrl();
    renderAll();
    if (ir.raw) showToast(`Parsed NL → IR in ${ms.toFixed(2)} ms (${fmtInt(state.matchedLen)} matches)`);
  }

  function renderNlExamples() {
    const box = document.getElementById("nl-examples");
    if (!box) return;
    clear(box);
    const list = NL_EXAMPLES[state.dsId] || [];
    for (const ex of list) {
      const btn = el("button", { class: "nl-chip", type: "button" }, ex);
      btn.addEventListener("click", () => applyNlQuery(ex));
      box.appendChild(btn);
    }
  }

  /* -----------------------------------------------------------------------
   * Interactive Clickable Series Legend (immutable colors, dbl-click Only)
   * ----------------------------------------------------------------------- */
  function toggleLegendSeries(dim, idx, total) {
    const set = state.filters[dim];
    if (set.size === 0) {
      // First click hides just this series so "click 1 to hide" works immediately;
      // actually for intuitive multi-select (select 2, deselect 1), click selects it first!
      set.add(idx);
    } else if (set.has(idx)) {
      set.delete(idx);
      // Clicking the last active item resets cleanly to ALL
    } else {
      set.add(idx);
      if (set.size === total) set.clear();
    }
    state.page = 0;
    syncUrl();
    renderAll();
  }

  function isolateLegendSeries(dim, idx) {
    const set = state.filters[dim];
    set.clear();
    set.add(idx);
    state.page = 0;
    syncUrl();
    renderAll();
  }

  function renderSeriesLegend(containerId, dim) {
    const box = document.getElementById(containerId);
    if (!box) return;
    clear(box);
    const meta = DATASETS[state.dsId];
    const labels = meta.dims[dim];
    const set = state.filters[dim];
    const hasFilter = set.size > 0;
    const palette = DOMAIN_COLORS[dim] || ["--s1"];

    labels.forEach((lbl, idx) => {
      const active = !hasFilter || set.has(idx);
      const isOnly = hasFilter && set.size === 1 && set.has(idx);
      const btn = el("button", {
        class: `legend-btn${active ? "" : " is-off"}${isOnly ? " is-only" : ""}`,
        type: "button",
        "aria-pressed": active ? "true" : "false",
        title: `Click to toggle ${lbl} (double-click to show Only ${lbl})`,
      });
      const dot = el("span", { class: "legend-dot" });
      dot.style.background = cssVar(palette[idx % palette.length]);
      btn.appendChild(dot);
      btn.appendChild(document.createTextNode(lbl));
      btn.addEventListener("click", () => toggleLegendSeries(dim, idx, labels.length));
      btn.addEventListener("dblclick", (ev) => { ev.preventDefault(); isolateLegendSeries(dim, idx); });
      box.appendChild(btn);
    });
  }

  /* -----------------------------------------------------------------------
   * Live Compiled Parameterized SQL WHERE + ORDER BY + LIMIT Bar
   * ----------------------------------------------------------------------- */
  function compileParameterizedSql() {
    const meta = DATASETS[state.dsId];
    const clauses = [];
    const params = [];
    let pIdx = 1;
    for (const dim of ["period", "region", "segment", "cohort", "status"]) {
      const set = state.filters[dim];
      if (!set.size) continue;
      const vals = Array.from(set).sort((a, b) => a - b).map((idx) => meta.dims[dim][idx]);
      if (vals.length === 1) {
        clauses.push(`${dim} = $${pIdx++}`);
        params.push(vals[0]);
      } else {
        const ph = vals.map(() => `$${pIdx++}`).join(", ");
        clauses.push(`${dim} IN (${ph})`);
        params.push(...vals);
      }
    }
    if (state.minM1 !== null) { clauses.push(`m1 > $${pIdx++}`); params.push(state.minM1); }
    if (state.maxM1 !== null) { clauses.push(`m1 < $${pIdx++}`); params.push(state.maxM1); }
    if (state.minM2 !== null) { clauses.push(`m2 > $${pIdx++}`); params.push(state.minM2); }

    const whereSql = clauses.length ? ` WHERE ${clauses.join(" AND ")}` : "";
    const orderSql = state.sortDir !== "none" ? ` ORDER BY ${state.sortCol} ${state.sortDir.toUpperCase()}` : "";
    const limSql = state.nlLimit ? ` LIMIT ${state.nlLimit}` : "";
    const paramNote = params.length ? `  -- params: ${JSON.stringify(params)}` : `  -- 0 filters (${fmtInt(state.store.N)} rows)`;
    return `SELECT * FROM ${meta.table}${whereSql}${orderSql}${limSql};${paramNote}`;
  }

  /* -----------------------------------------------------------------------
   * Rendering (Safe SVG + DOM nodes, Ghosted Baseline vs Filtered Slice)
   * ----------------------------------------------------------------------- */
  function renderPeriodChart(svg, labels, baseVals, filtVals, selectedSet, fmt) {
    clear(svg);
    const W = 600, H = 260, pL = 56, pR = 14, pT = 18, pB = 38;
    const pw = W - pL - pR, ph = H - pT - pB;
    const gridCol = cssVar("--grid"), dimCol = cssVar("--text-dim"), ghostCol = cssVar("--ghost");
    const colActive = cssVar("--s1");

    let maxBase = 1, maxFilt = 0;
    for (let i = 0; i < baseVals.length; i++) {
      if (baseVals[i] > maxBase) maxBase = baseVals[i];
      if (filtVals[i] > maxFilt) maxFilt = filtVals[i];
    }
    const autoZoom = state.autoZoom && state.agg.anyFilter && maxFilt > 0;
    const axisMax = autoZoom ? maxFilt : maxBase;

    for (let i = 0; i <= 4; i++) {
      const y = pT + ph - (ph * i) / 4;
      svg.appendChild(svgEl("line", { x1: pL, y1: y, x2: W - pR, y2: y, stroke: gridCol, "stroke-width": 1 }));
      svg.appendChild(svgEl("text", { x: pL - 8, y: y + 4, "text-anchor": "end", fill: dimCol, "font-size": 10.5, "font-family": "var(--font-mono)" }, fmtMetric((axisMax * i) / 4, fmt)));
    }

    const step = pw / labels.length;
    const barW = Math.max(6, step - 4);
    const hasSel = selectedSet.size > 0;

    for (let i = 0; i < labels.length; i++) {
      const x = pL + i * step + 2;
      const bH = Math.max(1, (baseVals[i] / maxBase) * ph);
      const fH = filtVals[i] > 0 ? Math.max(2, (filtVals[i] / axisMax) * ph) : 0;
      const isSel = selectedSet.has(i);

      const g = svgEl("g", { class: "svg-clickable", role: "button", tabindex: "0", "aria-label": `${labels[i]} ${fmtMetric(filtVals[i], fmt)}` });
      g.appendChild(svgEl("rect", { x, y: pT + ph - bH, width: barW, height: bH, rx: 2, fill: ghostCol, opacity: state.agg.anyFilter ? "0.28" : "1" }));
      if (fH > 0) {
        g.appendChild(svgEl("rect", {
          x,
          y: pT + ph - fH,
          width: barW,
          height: fH,
          rx: 2,
          fill: colActive,
          opacity: hasSel && !isSel ? "0.14" : "1",
          class: isSel ? "svg-selected" : "",
        }));
      }
      g.appendChild(svgEl("title", null, `${labels[i]}: ${fmtMetric(filtVals[i], fmt)} (base ${fmtMetric(baseVals[i], fmt)})`));
      g.addEventListener("click", () => { state.lastChartSvgId = svg.id; toggleFilter("period", i); });
      g.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); toggleFilter("period", i); } });
      svg.appendChild(g);

      if (i % 4 === 0 || i === labels.length - 1) {
        svg.appendChild(svgEl("text", { x: x + barW / 2, y: H - 14, "text-anchor": "middle", fill: isSel ? cssVar("--text") : dimCol, "font-size": 10, "font-family": "var(--font-mono)" }, labels[i]));
      }
    }
  }

  function renderHorizBarChart(svg, labels, baseVals, filtVals, selectedSet, dimKey, fmt) {
    clear(svg);
    const W = 600, H = 260, pL = 112, pR = 78, pT = 16, pB = 18;
    const pw = W - pL - pR, ph = H - pT - pB;
    const txtCol = cssVar("--text"), dimCol = cssVar("--text-dim"), ghostCol = cssVar("--ghost");
    const palette = DOMAIN_COLORS[dimKey] || ["--s2"];

    let maxBase = 1, maxFilt = 0;
    for (let i = 0; i < baseVals.length; i++) {
      if (baseVals[i] > maxBase) maxBase = baseVals[i];
      if (filtVals[i] > maxFilt) maxFilt = filtVals[i];
    }
    const autoZoom = state.autoZoom && state.agg.anyFilter && maxFilt > 0;
    const axisMax = autoZoom ? maxFilt : maxBase;

    const slotH = ph / labels.length;
    const barH = Math.min(28, slotH * 0.58);
    const hasSel = selectedSet.size > 0;

    for (let i = 0; i < labels.length; i++) {
      const cy = pT + i * slotH + slotH / 2;
      const y = cy - barH / 2;
      const bW = Math.max(2, (baseVals[i] / maxBase) * pw);
      const fW = filtVals[i] > 0 ? Math.max(3, (filtVals[i] / axisMax) * pw) : 0;
      const labelAnchorX = autoZoom ? Math.max(bW, fW) : bW;
      const isSel = selectedSet.has(i);
      const immutableColor = cssVar(palette[i % palette.length]);

      const g = svgEl("g", { class: "svg-clickable", role: "button", tabindex: "0", "data-domain": labels[i], "data-color": palette[i % palette.length], "aria-label": `${labels[i]} ${fmtMetric(filtVals[i], fmt)}` });
      g.appendChild(svgEl("text", { x: pL - 10, y: cy + 4, "text-anchor": "end", fill: isSel ? txtCol : dimCol, "font-size": 11.5, "font-weight": isSel ? "700" : "500" }, labels[i]));
      g.appendChild(svgEl("rect", { x: pL, y, width: bW, height: barH, rx: 4, fill: ghostCol, opacity: state.agg.anyFilter ? "0.3" : "1" }));
      if (fW > 0) {
        g.appendChild(svgEl("rect", {
          x: pL,
          y,
          width: fW,
          height: barH,
          rx: 4,
          fill: immutableColor,
          opacity: hasSel && !isSel ? "0.14" : "1",
          class: isSel ? "svg-selected" : "",
        }));
      }
      g.appendChild(svgEl("text", { x: pL + labelAnchorX + 8, y: cy + 4, fill: isSel ? txtCol : dimCol, "font-size": 11, "font-family": "var(--font-mono)" }, fmtMetric(filtVals[i], fmt)));
      g.appendChild(svgEl("title", null, `${labels[i]}: ${fmtMetric(filtVals[i], fmt)} (base ${fmtMetric(baseVals[i], fmt)})`));
      g.addEventListener("click", () => { state.lastChartSvgId = svg.id; toggleFilter(dimKey, i); });
      g.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); toggleFilter(dimKey, i); } });
      svg.appendChild(g);
    }
  }

  function renderCohortMatrix(svg, cohorts, statuses, baseCell, filtCell, selCohort, selStatus) {
    clear(svg);
    const W = 600, H = 260, pL = 78, pR = 16, pT = 30, pB = 14;
    const pw = W - pL - pR, ph = H - pT - pB;
    const cols = statuses.length, rows = cohorts.length;
    const cw = pw / cols, ch = ph / rows;
    const dimCol = cssVar("--text-dim"), txtCol = cssVar("--text");

    let maxV = 1;
    for (let i = 0; i < baseCell.length; i++) if (baseCell[i] > maxV) maxV = baseCell[i];

    // Clickable status column headers
    for (let st = 0; st < cols; st++) {
      const isSel = selStatus.has(st);
      const t = svgEl("text", {
        x: pL + st * cw + cw / 2,
        y: pT - 10,
        "text-anchor": "middle",
        fill: isSel ? cssVar("--accent-bright") : dimCol,
        "font-size": 11,
        "font-weight": isSel ? "700" : "600",
        "font-family": "var(--font-mono)",
        class: "svg-clickable",
      }, statuses[st]);
      t.addEventListener("click", () => toggleFilter("status", st));
      svg.appendChild(t);
    }

    const hasFilter = selCohort.size > 0 || selStatus.size > 0;
    const cellColors = [cssVar("--s3"), cssVar("--s2"), cssVar("--s4"), cssVar("--s6")];

    for (let c = 0; c < rows; c++) {
      const isCSel = selCohort.has(c);
      const rLab = svgEl("text", {
        x: pL - 8,
        y: pT + c * ch + ch / 2 + 4,
        "text-anchor": "end",
        fill: isCSel ? cssVar("--accent-bright") : dimCol,
        "font-size": 10.5,
        "font-weight": isCSel ? "700" : "500",
        "font-family": "var(--font-mono)",
        class: "svg-clickable",
      }, cohorts[c]);
      rLab.addEventListener("click", () => toggleFilter("cohort", c));
      svg.appendChild(rLab);

      for (let st = 0; st < cols; st++) {
        const idx = c * cols + st;
        const fV = filtCell[idx];
        const bV = baseCell[idx];
        const ratio = Math.min(1, fV / maxV);
        const isSel = (!selCohort.size || isCSel) && (!selStatus.size || selStatus.has(st)) && hasFilter;

        const g = svgEl("g", { class: "svg-clickable" });
        const op = hasFilter ? (isSel ? Math.max(0.28, ratio) : 0.08) : Math.max(0.18, ratio * 0.9);
        g.appendChild(svgEl("rect", {
          x: pL + st * cw + 2,
          y: pT + c * ch + 2,
          width: cw - 4,
          height: ch - 4,
          rx: 4,
          fill: cellColors[st],
          opacity: op.toFixed(2),
          stroke: isSel ? txtCol : "none",
          "stroke-width": isSel ? "1.6" : "0",
        }));
        const share = bV > 0 ? Math.round((fV / bV) * 100) : 0;
        g.appendChild(svgEl("text", {
          x: pL + st * cw + cw / 2,
          y: pT + c * ch + ch / 2 + 4,
          "text-anchor": "middle",
          fill: txtCol,
          "font-size": 10.5,
          "font-family": "var(--font-mono)",
        }, fV > 0 ? `${share}%` : "—"));
        g.appendChild(svgEl("title", null, `${cohorts[c]} × ${statuses[st]}: ${fmtInt(state.agg.cntCell[idx])} rows (${share}% of cell)`));
        g.addEventListener("click", () => {
          state.lastChartSvgId = svg.id;
          // Toggle both cohort & status for crisp cell cross-filter
          const bothSelected = state.filters.cohort.has(c) && state.filters.status.has(st);
          if (bothSelected) {
            state.filters.cohort.delete(c);
            state.filters.status.delete(st);
          } else {
            state.filters.cohort.add(c);
            state.filters.status.add(st);
          }
          state.page = 0;
          syncUrl();
          renderAll();
        });
        svg.appendChild(g);
      }
    }
  }

  function serializeStateToNl() {
    const meta = DATASETS[state.dsId];
    const parts = [];
    for (const dim of ["region", "segment", "cohort", "status", "period"]) {
      const sorted = Array.from(state.filters[dim]).sort((a, b) => a - b);
      if (sorted.length) {
        parts.push(sorted.map((idx) => meta.dims[dim][idx]).join(" + "));
      }
    }
    if (state.minM1 !== null) {
      const val = meta.m1Format === "money" ? `$${state.minM1}` : String(state.minM1);
      parts.push(`> ${val}`);
    }
    if (state.maxM1 !== null) {
      const val = meta.m1Format === "money" ? `$${state.maxM1}` : String(state.maxM1);
      parts.push(`< ${val}`);
    }
    if (state.minM2 !== null) {
      parts.push(`m2 > ${state.minM2}`);
    }
    if (state.sortCol && state.sortDir && state.sortDir !== "none" && state.lastIr && state.lastIr.sort) {
      parts.push(`sort ${state.sortCol} ${state.sortDir}`);
    }
    if (state.nlLimit !== null) {
      parts.push(`limit ${state.nlLimit}`);
    }
    return parts.join(" ");
  }

  function syncNlInputFromState(force) {
    const nlIn = document.getElementById("nl-input");
    if (!nlIn) return;
    if (!force && document.activeElement === nlIn) return;
    nlIn.value = serializeStateToNl();
  }

  function renderNlActiveChips() {
    const box = document.getElementById("nl-active-chips");
    if (!box) return;
    const meta = DATASETS[state.dsId];
    clear(box);
    const items = [];
    for (const dim of ["period", "region", "segment", "cohort", "status"]) {
      const sorted = Array.from(state.filters[dim]).sort((a, b) => a - b);
      for (const idx of sorted) {
        items.push({
          label: `${meta.dims[dim][idx]}`,
          title: `Remove ${dim} filter ${meta.dims[dim][idx]}`,
          remove: () => {
            state.filters[dim].delete(idx);
            state.page = 0;
            syncNlInputFromState(true);
            syncUrl();
            renderAll();
          },
        });
      }
    }
    if (state.minM1 !== null) {
      items.push({
        label: `${meta.m1Label} > ${fmtMetric(state.minM1, meta.m1Format)}`,
        title: `Remove minimum ${meta.m1Label} filter`,
        remove: () => { state.minM1 = null; state.page = 0; syncNlInputFromState(true); syncUrl(); renderAll(); },
      });
    }
    if (state.maxM1 !== null) {
      items.push({
        label: `${meta.m1Label} < ${fmtMetric(state.maxM1, meta.m1Format)}`,
        title: `Remove maximum ${meta.m1Label} filter`,
        remove: () => { state.maxM1 = null; state.page = 0; syncNlInputFromState(true); syncUrl(); renderAll(); },
      });
    }
    if (state.minM2 !== null) {
      items.push({
        label: `${meta.m2Label} > ${state.minM2}`,
        title: `Remove minimum ${meta.m2Label} filter`,
        remove: () => { state.minM2 = null; state.page = 0; syncNlInputFromState(true); syncUrl(); renderAll(); },
      });
    }
    if (state.nlLimit !== null) {
      items.push({
        label: `limit ${state.nlLimit}`,
        title: "Remove row limit",
        remove: () => { state.nlLimit = null; state.page = 0; syncNlInputFromState(true); syncUrl(); renderAll(); },
      });
    }
    if (!items.length) {
      box.appendChild(el("span", { class: "nl-chips-empty" }, "No active filters — click a chart, legend, or type above to add removable chips"));
      return;
    }
    box.appendChild(el("span", { class: "nl-chips-label" }, "Active:"));
    for (const it of items) {
      const btn = el("button", { class: "nl-active-chip", type: "button", "aria-label": it.title }, `${it.label} ×`);
      btn.addEventListener("click", it.remove);
      box.appendChild(btn);
    }
    const clr = el("button", { class: "nl-clear-chip", type: "button" }, "Clear all");
    clr.addEventListener("click", () => resetFilters());
    box.appendChild(clr);
  }

  function renderFilterChips() {
    const meta = DATASETS[state.dsId];
    const chips = document.getElementById("filter-chips");
    clear(chips);
    let totalChips = 0;
    for (const dim of ["period", "region", "segment", "cohort", "status"]) {
      const sorted = Array.from(state.filters[dim]).sort((a, b) => a - b);
      for (const idx of sorted) {
        totalChips++;
        const btn = el("button", { class: "filter-chip", type: "button", "aria-label": `Remove ${dim} filter ${meta.dims[dim][idx]}` }, `${dim}: ${meta.dims[dim][idx]} ×`);
        btn.addEventListener("click", () => toggleFilter(dim, idx));
        chips.appendChild(btn);
      }
    }
    if (state.minM1 !== null) {
      totalChips++;
      const b = el("button", { class: "filter-chip", type: "button" }, `${meta.m1Label} > ${fmtMetric(state.minM1, meta.m1Format)} ×`);
      b.addEventListener("click", () => { state.minM1 = null; state.page = 0; syncNlInputFromState(true); syncUrl(); renderAll(); });
      chips.appendChild(b);
    }
    if (state.maxM1 !== null) {
      totalChips++;
      const b = el("button", { class: "filter-chip", type: "button" }, `${meta.m1Label} < ${fmtMetric(state.maxM1, meta.m1Format)} ×`);
      b.addEventListener("click", () => { state.maxM1 = null; state.page = 0; syncNlInputFromState(true); syncUrl(); renderAll(); });
      chips.appendChild(b);
    }
    if (state.minM2 !== null) {
      totalChips++;
      const b = el("button", { class: "filter-chip", type: "button" }, `${meta.m2Label} > ${state.minM2} ×`);
      b.addEventListener("click", () => { state.minM2 = null; state.page = 0; syncNlInputFromState(true); syncUrl(); renderAll(); });
      chips.appendChild(b);
    }
    if (!totalChips) {
      chips.appendChild(el("span", { class: "filter-empty" }, "None — click bars, legends, or use the NL bar above"));
    }

    const winMap = {
      period: state.filters.period.size > 0,
      region: state.filters.region.size > 0,
      segment: state.filters.segment.size > 0,
      matrix: state.filters.cohort.size > 0 || state.filters.status.size > 0,
    };
    document.querySelectorAll(".chart-card[data-window]").forEach((card) => {
      card.classList.toggle("is-filtered", !!winMap[card.dataset.window]);
    });
    renderNlActiveChips();
    syncNlInputFromState(false);
  }

  function renderKpis() {
    const meta = DATASETS[state.dsId];
    const agg = state.agg;
    const n = state.matchedLen;
    const N = state.store.N;
    const pct = ((n / N) * 100).toFixed(1);
    const okPct = n > 0 ? ((agg.ok0Count / n) * 100).toFixed(1) : "0.0";
    const m2Val = meta.m2Format === "ms" ? (n > 0 ? agg.sumM2 / n : 0) : agg.sumM2;

    const kpis = [
      { label: `${meta.m1Label} (Filtered)`, val: fmtMetric(agg.sumM1, meta.m1Format), sub: `${pct}% of ${fmtInt(N)} base rows` },
      { label: meta.m2Format === "ms" ? `Avg ${meta.m2Label}` : `Net ${meta.m2Label}`, val: fmtMetric(m2Val, meta.m2Format), sub: meta.id === "saas_revenue" ? "Expansion minus churn" : "Active slice rollup" },
      { label: "Matching Rows", val: fmtInt(n), sub: `${activeWindowCount()} active filter window${activeWindowCount() === 1 ? "" : "s"}` },
      { label: `${meta.dims.status[0]} Rate`, val: `${okPct}%`, sub: `${fmtInt(agg.ok0Count)} rows in top health state` },
    ];

    const strip = document.getElementById("kpi-strip");
    clear(strip);
    for (const k of kpis) {
      const card = el("div", { class: "kpi-card" });
      card.appendChild(el("div", { class: "kpi-label" }, k.label));
      card.appendChild(el("div", { class: "kpi-value" }, k.val));
      card.appendChild(el("div", { class: "kpi-sub" }, k.sub));
      strip.appendChild(card);
    }
  }

  function getSortedPageIndices() {
    const t0 = performance.now();
    const st = state.store;
    const len = state.nlLimit ? Math.min(state.matchedLen, state.nlLimit) : state.matchedLen;
    const start = state.page * PAGE_SIZE;
    const src = state.matchedIndices;

    if (len === 0 || state.sortDir === "none") {
      const out = Array.from(src.subarray(start, Math.min(len, start + PAGE_SIZE)));
      state.lastSortMs = performance.now() - t0;
      return out;
    }

    const col = state.sortCol;
    const dir = state.sortDir === "asc" ? 1 : -1;
    const typed = st[col];

    // Fast exact full-slice sort for small-cardinality categorical columns via O(N) counting buckets!
    if (col === "period" || col === "region" || col === "segment" || col === "cohort" || col === "status") {
      const k = col === "period" ? 24 : col === "region" ? 5 : col === "cohort" ? 6 : 4;
      const counts = new Uint32Array(k);
      for (let i = 0; i < state.matchedLen; i++) counts[typed[src[i]]]++;
      const targetEnd = Math.min(len, start + PAGE_SIZE);
      const out = [];
      let seen = 0;
      const bStart = dir === 1 ? 0 : k - 1;
      const bEnd = dir === 1 ? k : -1;
      const bStep = dir === 1 ? 1 : -1;
      for (let b = bStart; b !== bEnd && out.length < PAGE_SIZE; b += bStep) {
        const c = counts[b];
        if (seen + c <= start) { seen += c; continue; }
        for (let i = 0; i < state.matchedLen && seen < targetEnd; i++) {
          const ri = src[i];
          if (typed[ri] === b) {
            if (seen >= start) out.push(ri);
            seen++;
          }
        }
      }
      state.lastSortMs = performance.now() - t0;
      return out;
    }

    // Fast O(N) partial selection / full sort on numeric columns (m1, m2, deltaBps, entityId)
    // Uses typed-array index sort cleanly (< 12 ms at 100K when len <= 100K via bucketed top-K or JS sort)
    if (state.matchedLen <= 20000) {
      const arr = new Int32Array(src.subarray(0, state.matchedLen));
      arr.sort((a, b) => (typed[a] - typed[b]) * dir);
      state.lastSortMs = performance.now() - t0;
      return Array.from(arr.subarray(start, Math.min(len, start + PAGE_SIZE)));
    }
    // O(N) single-pass histogram top-window selection for giant 50K–250K slices -> strictly < 10 ms!
    let mn = typed[src[0]], mx = mn;
    for (let i = 1; i < state.matchedLen; i++) {
      const v = typed[src[i]];
      if (v < mn) mn = v;
      if (v > mx) mx = v;
    }
    const B = 256;
    const span = Math.max(1, mx - mn + 1);
    const counts = new Uint32Array(B);
    for (let i = 0; i < state.matchedLen; i++) {
      const b = (((typed[src[i]] - mn) * B) / span) | 0;
      counts[b >= B ? B - 1 : b]++;
    }
    let seen = 0;
    const cand = [];
    const targetEnd = Math.min(len, start + PAGE_SIZE);
    const bStart = dir === 1 ? 0 : B - 1;
    const bEnd = dir === 1 ? B : -1;
    const bStep = dir === 1 ? 1 : -1;
    let skipBefore = 0;
    for (let b = bStart; b !== bEnd; b += bStep) {
      const c = counts[b];
      if (seen + c <= start) { seen += c; continue; }
      skipBefore = start - seen;
      const bIdx = [];
      for (let i = 0; i < state.matchedLen; i++) {
        const ri = src[i];
        const bi = (((typed[ri] - mn) * B) / span) | 0;
        if ((bi >= B ? B - 1 : bi) === b) bIdx.push(ri);
      }
      bIdx.sort((a, z) => (typed[a] - typed[z]) * dir);
      for (let j = skipBefore; j < bIdx.length && seen + (j - skipBefore) < targetEnd && cand.length < PAGE_SIZE; j++) {
        cand.push(bIdx[j]);
      }
      seen += c;
      if (seen >= targetEnd || cand.length >= PAGE_SIZE) break;
    }
    state.lastSortMs = performance.now() - t0;
    return cand;
  }

  function renderLedger() {
    const meta = DATASETS[state.dsId];
    const st = state.store;
    const len = state.matchedLen;
    const totalPages = Math.max(1, Math.ceil(len / PAGE_SIZE));
    if (state.page >= totalPages) state.page = totalPages - 1;
    if (state.page < 0) state.page = 0;

    const from = len === 0 ? 0 : state.page * PAGE_SIZE + 1;
    const to = Math.min(len, (state.page + 1) * PAGE_SIZE);
    document.getElementById("ledger-range").textContent = `${fmtInt(from)}–${fmtInt(to)} of ${fmtInt(len)} matching rows · click header to sort, row to inspect`;
    document.getElementById("ledger-page-pill").textContent = `Page ${state.page + 1} / ${fmtInt(totalPages)}`;
    document.getElementById("btn-page-prev").disabled = state.page <= 0;
    document.getElementById("btn-page-next").disabled = state.page >= totalPages - 1;

    const cols = [
      { key: "entityId", label: "Record", num: false },
      { key: "period", label: "Period", num: false },
      { key: "region", label: "Region", num: false },
      { key: "segment", label: "Segment", num: false },
      { key: "cohort", label: "Cohort", num: false },
      { key: "status", label: "Status", num: false },
      { key: "m1", label: meta.m1Label, num: true },
      { key: "m2", label: meta.m2Label, num: true },
      { key: "deltaBps", label: "Delta", num: true },
    ];

    const tbl = document.getElementById("drill-table");
    const thead = tbl.querySelector("thead");
    const tbody = tbl.querySelector("tbody");
    clear(thead); clear(tbody);

    const htr = el("tr");
    for (const c of cols) {
      const sorted = state.sortCol === c.key && state.sortDir !== "none";
      const ariaSort = sorted ? (state.sortDir === "asc" ? "ascending" : "descending") : "none";
      const arrow = sorted ? (state.sortDir === "asc" ? " ▲" : " ▼") : "";
      const th = el("th", { class: `${c.num ? "num " : ""}is-sortable${sorted ? " is-sorted" : ""}`, "aria-sort": ariaSort, tabindex: "0", role: "columnheader" }, c.label + arrow);
      const cycleSort = () => {
        if (state.sortCol !== c.key) {
          state.sortCol = c.key;
          state.sortDir = "asc";
        } else if (state.sortDir === "asc") {
          state.sortDir = "desc";
        } else if (state.sortDir === "desc") {
          state.sortDir = "none";
        } else {
          state.sortDir = "asc";
        }
        state.page = 0;
        document.getElementById("live-sql-where").textContent = compileParameterizedSql();
        renderLedger();
      };
      th.addEventListener("click", cycleSort);
      th.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); cycleSort(); } });
      htr.appendChild(th);
    }
    thead.appendChild(htr);

    const pageIdx = getSortedPageIndices();
    for (const rowIdx of pageIdx) {
      const tr = el("tr", { class: "is-row-click" });
      const stCode = st.status[rowIdx];
      const badgeCls = stCode === 0 ? "badge-ok" : stCode <= 2 ? "badge-gold" : "badge-bad";
      tr.appendChild(el("td", { style: "font-family:var(--font-mono)" }, `${meta.entityPrefix}-${st.entityId[rowIdx]}`));
      tr.appendChild(el("td", null, meta.dims.period[st.period[rowIdx]]));
      tr.appendChild(el("td", null, meta.dims.region[st.region[rowIdx]]));
      tr.appendChild(el("td", null, meta.dims.segment[st.segment[rowIdx]]));
      tr.appendChild(el("td", null, meta.dims.cohort[st.cohort[rowIdx]]));
      const stTd = el("td");
      stTd.appendChild(el("span", { class: `badge ${badgeCls}` }, meta.dims.status[stCode]));
      tr.appendChild(stTd);
      tr.appendChild(el("td", { class: "num" }, fmtMetric(st.m1[rowIdx], meta.m1Format)));
      tr.appendChild(el("td", { class: "num" }, fmtMetric(st.m2[rowIdx], meta.m2Format)));
      const dbPct = (st.deltaBps[rowIdx] / 100).toFixed(1) + "%";
      tr.appendChild(el("td", { class: "num" }, (st.deltaBps[rowIdx] >= 0 ? "+" : "") + dbPct));
      tr.addEventListener("click", () => openInspector(rowIdx));
      tbody.appendChild(tr);
    }
  }

  function openInspector(rowIdx) {
    state.inspectedRow = rowIdx;
    const meta = DATASETS[state.dsId];
    const st = state.store;
    const drawer = document.getElementById("row-inspector");
    const title = document.getElementById("inspector-title");
    const body = document.getElementById("inspector-body");
    title.textContent = `${meta.entityPrefix}-${st.entityId[rowIdx]}`;
    clear(body);

    const kv = el("div", { class: "inspector-kv" });
    const fields = [
      ["Row Index", fmtInt(rowIdx)],
      ["Period", meta.dims.period[st.period[rowIdx]]],
      ["Region", meta.dims.region[st.region[rowIdx]]],
      ["Segment", meta.dims.segment[st.segment[rowIdx]]],
      ["Cohort", meta.dims.cohort[st.cohort[rowIdx]]],
      ["Status", meta.dims.status[st.status[rowIdx]]],
      [meta.m1Label, fmtMetric(st.m1[rowIdx], meta.m1Format)],
      [meta.m2Label, fmtMetric(st.m2[rowIdx], meta.m2Format)],
      ["Delta", `${st.deltaBps[rowIdx] >= 0 ? "+" : ""}${(st.deltaBps[rowIdx] / 100).toFixed(2)}%`],
    ];
    for (const [k, v] of fields) {
      kv.appendChild(el("div", { class: "inspector-k" }, k));
      kv.appendChild(el("div", { class: "inspector-v" }, v));
    }
    body.appendChild(kv);

    const acts = el("div", { class: "inspector-actions" });
    acts.appendChild(el("p", null, "Quick cross-filter from this record:"));
    const grid = el("div", { class: "inspector-chip-grid" });
    for (const dim of ["period", "region", "segment", "cohort", "status"]) {
      const idx = st[dim][rowIdx];
      const b = el("button", { class: "btn btn-sm", type: "button" }, `${dim}: ${meta.dims[dim][idx]}`);
      b.addEventListener("click", () => { toggleFilter(dim, idx); });
      grid.appendChild(b);
    }
    acts.appendChild(grid);
    body.appendChild(acts);
    drawer.hidden = false;
  }

  function closeInspector() {
    document.getElementById("row-inspector").hidden = true;
    state.inspectedRow = -1;
  }

  /* -----------------------------------------------------------------------
   * Client-Side Read-Only SQL Explorer over Active Filtered Columnar View
   * ----------------------------------------------------------------------- */
  function loadDatasetPresets() {
    const meta = DATASETS[state.dsId];
    const box = document.getElementById("sql-presets");
    clear(box);
    meta.sqlPresets.forEach((p, idx) => {
      const btn = el("button", { class: "btn btn-sm", type: "button" }, p.label);
      btn.addEventListener("click", () => {
        document.getElementById("sql-editor").value = p.sql;
        executeSqlBox();
      });
      box.appendChild(btn);
      if (idx === 0) document.getElementById("sql-editor").value = p.sql;
    });
  }

  function executeSqlBox() {
    const raw = (document.getElementById("sql-editor").value || "").trim().replace(/;+\s*$/, "");
    const status = document.getElementById("sql-status");
    const timePill = document.getElementById("sql-time-pill");
    const tbl = document.getElementById("sql-result-table");
    const thead = tbl.querySelector("thead");
    const tbody = tbl.querySelector("tbody");
    clear(thead); clear(tbody);
    status.classList.remove("is-err");

    if (!/^SELECT\s+/i.test(raw)) {
      status.classList.add("is-err");
      status.textContent = "Read-only explorer accepts SELECT queries only.";
      return;
    }

    const t0 = performance.now();
    const meta = DATASETS[state.dsId];
    const st = state.store;
    const len = state.matchedLen;
    const src = state.matchedIndices;

    const mGroup = raw.match(/GROUP\s+BY\s+([a-z0-9_,\s]+?)(?:\s+ORDER\s+BY|\s+LIMIT|$)/i);
    const mOrder = raw.match(/ORDER\s+BY\s+([a-z0-9_]+)(?:\s+(ASC|DESC))?/i);
    const mLimit = raw.match(/LIMIT\s+(\d+)/i);
    const limit = Math.min(200, Math.max(1, mLimit ? Number(mLimit[1]) : 20));

    let cols = [];
    let rows = [];

    if (mGroup) {
      const gDims = mGroup[1].split(",").map((s) => s.trim().toLowerCase()).filter((d) => ["period", "region", "segment", "cohort", "status"].includes(d));
      if (!gDims.length) {
        status.classList.add("is-err");
        status.textContent = "Supported GROUP BY dims: period, region, segment, cohort, status";
        return;
      }
      const map = new Map();
      for (let k = 0; k < len; k++) {
        const i = src[k];
        const key = gDims.map((d) => st[d][i]).join("|");
        let acc = map.get(key);
        if (!acc) {
          acc = { labels: gDims.map((d) => meta.dims[d][st[d][i]]), cnt: 0, s1: 0, s2: 0 };
          map.set(key, acc);
        }
        acc.cnt++;
        acc.s1 += st.m1[i];
        acc.s2 += st.m2[i];
      }
      cols = [...gDims, "rows", `sum_${meta.m1Label.toLowerCase()}`, `avg_${meta.m2Label.toLowerCase().replace(/\s+/g, "_")}`];
      rows = Array.from(map.values()).map((a) => [...a.labels, a.cnt, a.s1, +(a.s2 / a.cnt).toFixed(2)]);
      const dir = mOrder && mOrder[2] && mOrder[2].toUpperCase() === "ASC" ? 1 : -1;
      const sortIdx = (mOrder && /avg|ms/i.test(mOrder[1])) ? cols.length - 1 : (mOrder && /count|rows|orders|traces/i.test(mOrder[1])) ? gDims.length : cols.length - 2;
      rows.sort((a, b) => (Number(a[sortIdx]) - Number(b[sortIdx])) * dir);
    } else {
      cols = ["entity", "period", "region", "segment", "status", "m1", "m2"];
      const take = Math.min(len, limit);
      for (let k = 0; k < take; k++) {
        const i = src[k];
        rows.push([
          `${meta.entityPrefix}-${st.entityId[i]}`,
          meta.dims.period[st.period[i]],
          meta.dims.region[st.region[i]],
          meta.dims.segment[st.segment[i]],
          meta.dims.status[st.status[i]],
          st.m1[i],
          st.m2[i],
        ]);
      }
    }

    rows = rows.slice(0, limit);
    const htr = el("tr");
    cols.forEach((c) => htr.appendChild(el("th", { class: /^(rows|sum_|avg_|m1|m2)/.test(c) ? "num" : "" }, c)));
    thead.appendChild(htr);
    rows.forEach((r) => {
      const tr = el("tr");
      r.forEach((val, ci) => tr.appendChild(el("td", { class: typeof val === "number" ? "num" : "" }, typeof val === "number" ? val.toLocaleString("en-US") : String(val))));
      tbody.appendChild(tr);
    });

    const elapsed = performance.now() - t0;
    timePill.textContent = `${elapsed.toFixed(1)} ms`;
    status.textContent = `Returned ${rows.length} rows (from ${fmtInt(len)} filtered matches)`;
  }

  /* -----------------------------------------------------------------------
   * Exports (SVG, Filtered CSV, Filtered JSON)
   * ----------------------------------------------------------------------- */
  function downloadBlob(blob, filename) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 200);
  }

  function exportSvg() {
    const svg = document.getElementById(state.lastChartSvgId) || document.getElementById("chart1-svg");
    const s = new XMLSerializer().serializeToString(svg);
    downloadBlob(new Blob([s], { type: "image/svg+xml" }), `actobase-${state.dsId}.svg`);
    showToast("Exported chart SVG");
  }

  function exportCsv() {
    const meta = DATASETS[state.dsId];
    const st = state.store;
    const take = Math.min(state.matchedLen, 5000);
    const lines = [`entity,period,region,segment,cohort,status,${meta.m1Label},${meta.m2Label},delta_bps`];
    for (let k = 0; k < take; k++) {
      const i = state.matchedIndices[k];
      lines.push([
        `${meta.entityPrefix}-${st.entityId[i]}`,
        meta.dims.period[st.period[i]],
        `"${meta.dims.region[st.region[i]]}"`,
        `"${meta.dims.segment[st.segment[i]]}"`,
        meta.dims.cohort[st.cohort[i]],
        `"${meta.dims.status[st.status[i]]}"`,
        st.m1[i],
        st.m2[i],
        st.deltaBps[i],
      ].join(","));
    }
    downloadBlob(new Blob([lines.join("\n")], { type: "text/csv" }), `actobase-${state.dsId}-${take}.csv`);
    showToast(`Exported ${fmtInt(take)} filtered rows (CSV)`);
  }

  function exportJson() {
    const meta = DATASETS[state.dsId];
    const st = state.store;
    const take = Math.min(state.matchedLen, 1000);
    const out = [];
    for (let k = 0; k < take; k++) {
      const i = state.matchedIndices[k];
      out.push({
        entity: `${meta.entityPrefix}-${st.entityId[i]}`,
        period: meta.dims.period[st.period[i]],
        region: meta.dims.region[st.region[i]],
        segment: meta.dims.segment[st.segment[i]],
        cohort: meta.dims.cohort[st.cohort[i]],
        status: meta.dims.status[st.status[i]],
        [meta.m1Label]: st.m1[i],
        [meta.m2Label]: st.m2[i],
        delta_bps: st.deltaBps[i],
      });
    }
    downloadBlob(new Blob([JSON.stringify(out, null, 2)], { type: "application/json" }), `actobase-${state.dsId}-${take}.json`);
    showToast(`Exported ${fmtInt(take)} filtered rows (JSON)`);
  }

  /* -----------------------------------------------------------------------
   * Master Render
   * ----------------------------------------------------------------------- */
  function renderAll() {
    const meta = DATASETS[state.dsId];
    readThemePalette();
    runCrossFilter();

    document.getElementById("dataset-desc").textContent = meta.desc;
    document.getElementById("chart1-title").textContent = meta.dimTitles.period;
    document.getElementById("chart2-title").textContent = meta.dimTitles.region;
    document.getElementById("chart3-title").textContent = meta.dimTitles.segment;
    document.getElementById("chart4-title").textContent = meta.dimTitles.matrix;
    document.getElementById("drill-title").textContent = meta.dimTitles.drill;

    document.getElementById("init-time-pill").textContent = `Init: ${state.initMs.toFixed(1)} ms`;
    document.getElementById("row-count-pill").textContent = `${fmtInt(state.matchedLen)} / ${fmtInt(state.store.N)}`;
    const wc = activeWindowCount();
    document.getElementById("query-latency").textContent = `Filtered ${fmtInt(state.store.N)} rows → ${fmtInt(state.matchedLen)} matches across ${wc} window${wc === 1 ? "" : "s"} in ${state.lastFilterMs.toFixed(2)} ms`;
    document.getElementById("live-sql-where").textContent = compileParameterizedSql();

    document.querySelectorAll(".ds-tab").forEach((b) => {
      const active = b.dataset.ds === state.dsId;
      b.classList.toggle("is-active", active);
      b.setAttribute("aria-selected", active ? "true" : "false");
    });
    document.querySelectorAll(".seg-btn").forEach((b) => {
      const active = Number(b.dataset.scale) === state.rowCount;
      b.classList.toggle("is-active", active);
      b.setAttribute("aria-pressed", active ? "true" : "false");
    });

    renderFilterChips();
    renderSeriesLegend("legend-region", "region");
    renderSeriesLegend("legend-segment", "segment");
    renderSeriesLegend("legend-status", "status");
    renderKpis();
    renderPeriodChart(document.getElementById("chart1-svg"), meta.dims.period, state.store.baseP, state.agg.filtP, state.filters.period, meta.m1Format);
    renderHorizBarChart(document.getElementById("chart2-svg"), meta.dims.region, state.store.baseR, state.agg.filtR, state.filters.region, "region", meta.m1Format);
    renderHorizBarChart(document.getElementById("chart3-svg"), meta.dims.segment, state.store.baseS, state.agg.filtS, state.filters.segment, "segment", meta.m1Format);
    renderCohortMatrix(document.getElementById("chart4-svg"), meta.dims.cohort, meta.dims.status, state.store.baseCell, state.agg.filtCell, state.filters.cohort, state.filters.status);
    renderLedger();
    executeSqlBox();

    const azBtn = document.getElementById("btn-auto-zoom");
    if (azBtn) {
      azBtn.setAttribute("aria-pressed", state.autoZoom ? "true" : "false");
      azBtn.textContent = `Auto-zoom axes: ${state.autoZoom ? "ON" : "OFF"}`;
    }

    // Read-only telemetry handle for verification
    window.__actoBiMetrics = {
      dsId: state.dsId,
      rowCount: state.store.N,
      matchedLen: state.matchedLen,
      activeWindows: wc,
      initMs: +state.initMs.toFixed(3),
      lastFilterMs: +state.lastFilterMs.toFixed(3),
      lastSortMs: +state.lastSortMs.toFixed(3),
      lastIrMs: +state.lastIrMs.toFixed(3),
      autoZoom: state.autoZoom,
      sortCol: state.sortCol,
      sortDir: state.sortDir,
      layout: state.layout,
    };
  }

  function rebuildAndRender() {
    state.store = buildStore(state.dsId, state.rowCount);
    state.initMs = state.store.initMs;
    state.page = 0;
    renderNlExamples();
    loadDatasetPresets();
    renderAll();
  }

  function init() {
    applyTheme(document.documentElement.dataset.theme);
    loadStateFromUrl();
    applyLayout(state.layout, false);

    document.querySelectorAll(".ds-tab").forEach((b) => {
      b.addEventListener("click", () => {
        const next = b.dataset.ds;
        if (!DATASETS[next] || next === state.dsId) return;
        state.dsId = next;
        for (const dim of ["period", "region", "segment", "cohort", "status"]) state.filters[dim].clear();
        state.minM1 = null; state.maxM1 = null; state.minM2 = null; state.nlLimit = null; state.lastIr = null;
        const nlIn = document.getElementById("nl-input"); if (nlIn) nlIn.value = "";
        syncUrl();
        rebuildAndRender();
      });
    });

    document.querySelectorAll(".seg-btn").forEach((b) => {
      b.addEventListener("click", () => {
        const next = Number(b.dataset.scale);
        if (!ALLOWED_SCALES.includes(next) || next === state.rowCount) return;
        state.rowCount = next;
        syncUrl();
        rebuildAndRender();
        showToast(`Loaded ${fmtInt(next)} columnar rows in ${state.initMs.toFixed(1)} ms`);
      });
    });

    document.getElementById("theme-toggle").addEventListener("click", () => {
      applyTheme(document.documentElement.dataset.theme === "light" ? "dark" : "light");
      renderAll();
    });
    document.getElementById("btn-reset").addEventListener("click", resetFilters);
    document.getElementById("btn-share").addEventListener("click", async () => {
      const url = window.location.origin + window.location.pathname + "?" + buildShareParams().toString();
      try { await navigator.clipboard.writeText(url); showToast("Copied shareable $0/viewer link"); }
      catch (_) { showToast(url); }
    });
    document.getElementById("btn-copy-sql").addEventListener("click", async () => {
      const sql = compileParameterizedSql();
      try { await navigator.clipboard.writeText(sql); showToast("Copied parameterized SQL"); }
      catch (_) { showToast("SQL ready in bar"); }
    });
    document.getElementById("btn-export-svg").addEventListener("click", exportSvg);
    document.getElementById("btn-export-csv").addEventListener("click", exportCsv);
    document.getElementById("btn-export-json").addEventListener("click", exportJson);
    document.getElementById("btn-run-sql").addEventListener("click", executeSqlBox);
    document.getElementById("btn-page-prev").addEventListener("click", () => { if (state.page > 0) { state.page--; renderLedger(); } });
    document.getElementById("btn-page-next").addEventListener("click", () => { state.page++; renderLedger(); });
    document.getElementById("btn-close-inspector").addEventListener("click", closeInspector);
    document.getElementById("btn-auto-zoom").addEventListener("click", () => {
      state.autoZoom = !state.autoZoom;
      renderAll();
      showToast(state.autoZoom ? "Axis auto-zoom enabled" : "Axes locked to global scale");
    });
    document.getElementById("nl-form").addEventListener("submit", (ev) => {
      ev.preventDefault();
      applyNlQuery(document.getElementById("nl-input").value);
    });

    document.querySelectorAll(".layout-btn").forEach((b) => {
      b.addEventListener("click", () => {
        const next = b.dataset.layout;
        if (next === state.layout) return;
        applyLayout(next, true);
        syncUrl();
      });
    });

    const reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const finePointer = !window.matchMedia || window.matchMedia("(pointer: fine)").matches;
    if (!reduceMotion && finePointer) {
      document.querySelectorAll(".chart-card").forEach((card) => {
        card.addEventListener("pointermove", (ev) => {
          if (state.layout !== "3d") return;
          const rect = card.getBoundingClientRect();
          if (!rect.width || !rect.height) return;
          const px = (ev.clientX - rect.left) / rect.width - 0.5;
          const py = (ev.clientY - rect.top) / rect.height - 0.5;
          card.style.setProperty("--hover-rx", (-py * 8).toFixed(2) + "deg");
          card.style.setProperty("--hover-ry", (px * 8).toFixed(2) + "deg");
        });
        card.addEventListener("pointerleave", () => {
          card.style.removeProperty("--hover-rx");
          card.style.removeProperty("--hover-ry");
        });
      });
    }

    rebuildAndRender();
  }

  init();
})();
