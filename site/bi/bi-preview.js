/* Actobase Built-In BI Preview — Zero-CDN, Zero-eval, XSS-safe, <5ms Interactive */
(function () {
  "use strict";

  const SVG_NS = "http://www.w3.org/2000/svg";
  const ALLOWED_DS = new Set(["saas_revenue", "ecommerce_fulfillment", "cloud_telemetry"]);

  const state = {
    data: null,
    dsId: "saas_revenue",
    filters: {}, // { field: value }
    layout: "2d", // "2d" | "3d"
    lastChartSvgId: "chart1-svg",
    filteredRows: [],
  };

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

  let themePalette = null;

  function readThemePalette() {
    const cs = getComputedStyle(document.documentElement);
    const get = (name) => cs.getPropertyValue(name).trim() || "#888";
    themePalette = {
      "--grid": get("--grid"),
      "--text-dim": get("--text-dim"),
      "--text": get("--text"),
      "--bad": get("--bad"),
      "--surface": get("--surface"),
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

  function fmtMoney(n) {
    const v = Number(n) || 0;
    if (Math.abs(v) >= 1e6) return "$" + (v / 1e6).toFixed(2) + "M";
    if (Math.abs(v) >= 1e3) return "$" + (v / 1e3).toFixed(1) + "K";
    return "$" + v.toFixed(0);
  }

  function fmtNum(n) {
    const v = Number(n) || 0;
    if (Math.abs(v) >= 1e6) return (v / 1e6).toFixed(2) + "M";
    if (Math.abs(v) >= 1e3) return (v / 1e3).toFixed(1) + "K";
    return v.toLocaleString("en-US");
  }

  function showToast(msg) {
    const t = document.getElementById("bi-toast");
    if (!t) return;
    t.textContent = msg;
    t.classList.add("is-show");
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => t.classList.remove("is-show"), 2400);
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
   * URL State Sync ($0/viewer shareable filtered link)
   * ----------------------------------------------------------------------- */
  function loadStateFromUrl() {
    const params = new URLSearchParams(window.location.search);
    const ds = params.get("ds");
    if (ds && ALLOWED_DS.has(ds)) state.dsId = ds;
    const view = params.get("view");
    state.layout = view === "3d" ? "3d" : "2d";
    state.filters = {};
    for (const [k, v] of params.entries()) {
      if (k.startsWith("f_") && v && v.length <= 80) {
        const field = k.slice(2);
        if (/^[a-z0-9_]+$/.test(field)) state.filters[field] = v;
      }
    }
  }

  function buildShareUrl() {
    const params = new URLSearchParams();
    params.set("ds", state.dsId);
    if (state.layout === "3d") params.set("view", "3d");
    for (const [k, v] of Object.entries(state.filters)) {
      if (v) params.set("f_" + k, String(v));
    }
    return window.location.origin + window.location.pathname + "?" + params.toString();
  }

  function syncUrl() {
    const params = new URLSearchParams();
    params.set("ds", state.dsId);
    if (state.layout === "3d") params.set("view", "3d");
    for (const [k, v] of Object.entries(state.filters)) {
      if (v) params.set("f_" + k, String(v));
    }
    const qs = params.toString();
    try {
      window.history.replaceState(null, "", window.location.pathname + (qs ? "?" + qs : ""));
    } catch (_) {}
  }

  function toggleFilter(field, value) {
    if (state.filters[field] === String(value)) {
      delete state.filters[field];
    } else {
      state.filters[field] = String(value);
    }
    syncUrl();
    renderAll();
  }

  function filterRows(rows) {
    const entries = Object.entries(state.filters);
    if (entries.length === 0) return rows;
    return rows.filter((r) => entries.every(([f, val]) => String(r[f]) === val));
  }

  function groupSum(rows, keyField, valField) {
    const m = new Map();
    for (const r of rows) {
      const k = String(r[keyField]);
      m.set(k, (m.get(k) || 0) + (Number(r[valField]) || 0));
    }
    return Array.from(m.entries());
  }

  function groupAvg(rows, keyField, valField) {
    const m = new Map();
    for (const r of rows) {
      const k = String(r[keyField]);
      const cur = m.get(k) || [0, 0];
      cur[0] += Number(r[valField]) || 0;
      cur[1] += 1;
      m.set(k, cur);
    }
    return Array.from(m.entries()).map(([k, [sum, cnt]]) => [k, cnt ? sum / cnt : 0]);
  }

  /* -----------------------------------------------------------------------
   * Reusable Accessible SVG Charts (explicit viewBox 600x260)
   * ----------------------------------------------------------------------- */
  function renderLineChart(svg, labels, seriesList, opts) {
    clear(svg);
    const W = 600, H = 260, pL = 56, pR = 16, pT = 20, pB = 34;
    const pw = W - pL - pR, ph = H - pT - pB;
    const gridCol = cssVar("--grid"), dimCol = cssVar("--text-dim"), txtCol = cssVar("--text");

    if (!labels.length) {
      svg.appendChild(svgEl("text", { x: W / 2, y: H / 2, "text-anchor": "middle", fill: dimCol, "font-size": 13 }, "No matching rows"));
      return;
    }

    let maxVal = 0;
    for (const s of seriesList) for (const v of s.values) if (v > maxVal) maxVal = v;
    if (opts.sloLine && opts.sloLine > maxVal) maxVal = opts.sloLine * 1.1;
    maxVal = maxVal > 0 ? maxVal * 1.12 : 10;

    for (let i = 0; i <= 4; i++) {
      const y = pT + ph - (ph * i) / 4;
      const val = (maxVal * i) / 4;
      svg.appendChild(svgEl("line", { x1: pL, y1: y, x2: W - pR, y2: y, stroke: gridCol, "stroke-width": 1 }));
      svg.appendChild(svgEl("text", { x: pL - 8, y: y + 4, "text-anchor": "end", fill: dimCol, "font-size": 10.5, "font-family": "ui-monospace, monospace" }, opts.fmtY ? opts.fmtY(val) : val.toFixed(0)));
    }

    const xOf = (i) => labels.length === 1 ? pL + pw / 2 : pL + (pw * i) / (labels.length - 1);
    const yOf = (v) => pT + ph - (ph * Math.max(0, v)) / maxVal;

    if (opts.sloLine) {
      const sy = yOf(opts.sloLine);
      svg.appendChild(svgEl("line", { x1: pL, y1: sy, x2: W - pR, y2: sy, stroke: cssVar("--bad"), "stroke-width": 1.5, "stroke-dasharray": "5,4" }));
      svg.appendChild(svgEl("text", { x: W - pR, y: Math.max(pT + 10, sy - 5), "text-anchor": "end", fill: cssVar("--bad"), "font-size": 10, "font-family": "ui-monospace, monospace" }, opts.sloLabel || ("SLO " + opts.sloLine)));
    }

    const step = Math.max(1, Math.ceil(labels.length / 6));
    for (let i = 0; i < labels.length; i += step) {
      svg.appendChild(svgEl("text", { x: xOf(i), y: H - 10, "text-anchor": "middle", fill: dimCol, "font-size": 10, "font-family": "ui-monospace, monospace" }, labels[i]));
    }

    for (const s of seriesList) {
      const pts = s.values.map((v, i) => xOf(i).toFixed(1) + "," + yOf(v).toFixed(1)).join(" ");
      if (s.fill) {
        const area = `${xOf(0).toFixed(1)},${(pT + ph).toFixed(1)} ${pts} ${xOf(labels.length - 1).toFixed(1)},${(pT + ph).toFixed(1)}`;
        svg.appendChild(svgEl("polygon", { points: area, fill: s.color, "fill-opacity": "0.14" }));
      }
      svg.appendChild(svgEl("polyline", { points: pts, fill: "none", stroke: s.color, "stroke-width": s.width || 2.3, "stroke-linejoin": "round" }));
    }

    // Legend top-left inside safe margin
    let lx = pL;
    for (const s of seriesList) {
      svg.appendChild(svgEl("rect", { x: lx, y: 4, width: 10, height: 10, rx: 2, fill: s.color }));
      svg.appendChild(svgEl("text", { x: lx + 14, y: 12.5, fill: txtCol, "font-size": 10.5, "font-family": "ui-monospace, monospace" }, s.name));
      lx += 14 + s.name.length * 6.8 + 14;
    }
  }

  function renderHBarChart(svg, items, filterField, colorVar, fmtVal) {
    clear(svg);
    const W = 600, H = 260, pL = 128, pR = 72, pT = 16, pB = 16;
    const pw = W - pL - pR, ph = H - pT - pB;
    const dimCol = cssVar("--text-dim"), txtCol = cssVar("--text"), barCol = cssVar(colorVar || "--s1");

    if (!items.length) {
      svg.appendChild(svgEl("text", { x: W / 2, y: H / 2, "text-anchor": "middle", fill: dimCol, "font-size": 13 }, "No matching rows"));
      return;
    }

    const sorted = items.slice().sort((a, b) => b[1] - a[1]).slice(0, 8);
    const maxVal = Math.max(...sorted.map((x) => x[1]), 1e-6);
    const rowH = ph / sorted.length;
    const bh = Math.min(28, Math.max(12, rowH * 0.62));
    const active = state.filters[filterField];

    sorted.forEach(([label, val], idx) => {
      const y = pT + idx * rowH + (rowH - bh) / 2;
      const bw = Math.max(4, (val / maxVal) * pw);
      const isSelected = active && active === String(label);
      const opacity = active && !isSelected ? "0.35" : "1";

      const g = svgEl("g", { class: "svg-clickable", role: "button", tabindex: "0", "aria-label": `Filter ${filterField} by ${label}` });
      g.appendChild(svgEl("title", null, `${label}: ${fmtVal ? fmtVal(val) : val.toFixed(1)} (click to filter)`));
      g.appendChild(svgEl("text", { x: pL - 10, y: y + bh / 2 + 4, "text-anchor": "end", fill: isSelected ? txtCol : dimCol, "font-size": 11.5, "font-weight": isSelected ? "700" : "500" }, label.length > 16 ? label.slice(0, 15) + "…" : label));
      g.appendChild(svgEl("rect", { x: pL, y, width: pw, height: bh, rx: 4, fill: cssVar("--grid"), "fill-opacity": "0.45" }));
      g.appendChild(svgEl("rect", { x: pL, y, width: bw, height: bh, rx: 4, fill: barCol, "fill-opacity": opacity, class: isSelected ? "svg-selected" : "" }));
      g.appendChild(svgEl("text", { x: pL + pw + 8, y: y + bh / 2 + 4, fill: txtCol, "font-size": 11, "font-family": "ui-monospace, monospace" }, fmtVal ? fmtVal(val) : val.toFixed(1)));

      const handler = () => toggleFilter(filterField, label);
      g.addEventListener("click", handler);
      g.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); handler(); } });
      svg.appendChild(g);
    });
  }

  function renderCohortHeatmap(svg, cohorts) {
    clear(svg);
    const W = 600, H = 260, pL = 104, pR = 12, pT = 26, pB = 12;
    const periods = ["M0", "M1", "M2", "M3", "M4", "M5"];
    const cw = (W - pL - pR) / periods.length;
    const ch = (H - pT - pB) / cohorts.length;
    const dimCol = cssVar("--text-dim");

    periods.forEach((p, c) => {
      svg.appendChild(svgEl("text", { x: pL + c * cw + cw / 2, y: 17, "text-anchor": "middle", fill: dimCol, "font-size": 11, "font-family": "ui-monospace, monospace" }, p));
    });

    cohorts.forEach((row, r) => {
      const y = pT + r * ch;
      svg.appendChild(svgEl("text", { x: pL - 8, y: y + ch / 2 + 4, "text-anchor": "end", fill: dimCol, "font-size": 10.5, "font-family": "ui-monospace, monospace" }, row.cohort));
      row.periods.forEach((pct, c) => {
        const norm = Math.max(0, Math.min(1, (pct - 62) / 38));
        const fill = norm > 0.65 ? "#0f766e" : norm > 0.4 ? "#155e75" : "#334155";
        const g = svgEl("g");
        g.appendChild(svgEl("title", null, `${row.cohort} ${periods[c]}: ${pct.toFixed(1)}% retained`));
        g.appendChild(svgEl("rect", { x: pL + c * cw + 2, y: y + 2, width: cw - 4, height: ch - 4, rx: 3, fill, "fill-opacity": (0.42 + norm * 0.58).toFixed(2) }));
        g.appendChild(svgEl("text", { x: pL + c * cw + cw / 2, y: y + ch / 2 + 4, "text-anchor": "middle", fill: "#f5f5f2", "font-size": 10.5, "font-family": "ui-monospace, monospace" }, pct.toFixed(0) + "%"));
        svg.appendChild(g);
      });
    });
  }

  function renderScatterChart(svg, rows, xField, yField, colorField, filterField) {
    clear(svg);
    const W = 600, H = 260, pL = 54, pR = 18, pT = 22, pB = 34;
    const pw = W - pL - pR, ph = H - pT - pB;
    const gridCol = cssVar("--grid"), dimCol = cssVar("--text-dim"), txtCol = cssVar("--text");
    const palette = [cssVar("--s1"), cssVar("--s2"), cssVar("--s3"), cssVar("--s4"), cssVar("--s5"), cssVar("--s6")];

    if (!rows.length) {
      svg.appendChild(svgEl("text", { x: W / 2, y: H / 2, "text-anchor": "middle", fill: dimCol, "font-size": 13 }, "No matching rows"));
      return;
    }

    const xs = rows.map((r) => Number(r[xField]) || 0);
    const ys = rows.map((r) => Number(r[yField]) || 0);
    const minX = Math.min(...xs), maxX = Math.max(...xs, minX + 1);
    const minY = Math.min(...ys), maxY = Math.max(...ys, minY + 1);

    for (let i = 0; i <= 4; i++) {
      const y = pT + ph - (ph * i) / 4;
      const yv = minY + ((maxY - minY) * i) / 4;
      svg.appendChild(svgEl("line", { x1: pL, y1: y, x2: W - pR, y2: y, stroke: gridCol }));
      svg.appendChild(svgEl("text", { x: pL - 7, y: y + 4, "text-anchor": "end", fill: dimCol, "font-size": 10, "font-family": "ui-monospace, monospace" }, yv.toFixed(0) + "%"));
    }

    const groups = Array.from(new Set(rows.map((r) => String(r[colorField]))));
    const colorMap = new Map(groups.map((g, i) => [g, palette[i % palette.length]]));

    const sample = rows.slice(0, 180);
    for (const r of sample) {
      const cx = pL + ((Number(r[xField]) - minX) / (maxX - minX)) * pw;
      const cy = pT + ph - ((Number(r[yField]) - minY) / (maxY - minY)) * ph;
      const grp = String(r[colorField]);
      const c = svgEl("circle", { cx: cx.toFixed(1), cy: cy.toFixed(1), r: 4.6, fill: colorMap.get(grp), "fill-opacity": "0.78", class: "svg-clickable" });
      c.appendChild(svgEl("title", null, `${grp}: SLA ${r[xField]}d, Margin ${r[yField]}% (click to filter)`));
      c.addEventListener("click", () => toggleFilter(filterField, grp));
      svg.appendChild(c);
    }

    svg.appendChild(svgEl("text", { x: pL + pw / 2, y: H - 8, "text-anchor": "middle", fill: dimCol, "font-size": 10.5, "font-family": "ui-monospace, monospace" }, "Delivery SLA p95 (days) — lower is faster"));
    let lx = pL;
    for (const g of groups.slice(0, 4)) {
      svg.appendChild(svgEl("circle", { cx: lx + 4, cy: 10, r: 4, fill: colorMap.get(g) }));
      svg.appendChild(svgEl("text", { x: lx + 12, y: 13.5, fill: txtCol, "font-size": 10, "font-family": "ui-monospace, monospace" }, g));
      lx += 16 + g.length * 6.5 + 8;
    }
  }

  /* -----------------------------------------------------------------------
   * Safe Client-Side Read-Only SQL Explorer (Zero eval / Zero innerHTML)
   * ----------------------------------------------------------------------- */
  function splitTopCommas(s) {
    const out = [];
    let depth = 0, cur = "", quote = null;
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (quote) {
        cur += ch;
        if (ch === quote) quote = null;
      } else if (ch === "'" || ch === '"') {
        quote = ch; cur += ch;
      } else if (ch === "(") {
        depth++; cur += ch;
      } else if (ch === ")") {
        depth = Math.max(0, depth - 1); cur += ch;
      } else if (ch === "," && depth === 0) {
        out.push(cur.trim()); cur = "";
      } else {
        cur += ch;
      }
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
  }

  function runSafeSql(sqlText, rows) {
    const clean = sqlText.trim().replace(/;+\s*$/, "");
    const m = clean.match(/^SELECT\s+(.+?)\s+FROM\s+[a-zA-Z0-9_]+(?:\s+WHERE\s+(.+?))?(?:\s+GROUP\s+BY\s+(.+?))?(?:\s+ORDER\s+BY\s+(.+?))?(?:\s+LIMIT\s+(\d+))?$/is);
    if (!m) {
      throw new Error("Supported: SELECT <cols|aggs> FROM <table> [WHERE ...] [GROUP BY ...] [ORDER BY ...] [LIMIT n]");
    }
    const [, selRaw, whereRaw, groupRaw, orderRaw, limitRaw] = m;

    // 1. WHERE (AND-separated comparisons)
    let work = rows.slice();
    if (whereRaw) {
      const preds = whereRaw.split(/\s+AND\s+/i);
      for (const pred of preds) {
        const pm = pred.trim().match(/^([a-zA-Z_][a-zA-Z0-9_]*)\s*(=|<>|!=|<=|>=|<|>)\s*(?:'([^']*)'|(-?\d+(?:\.\d+)?))$/);
        if (!pm) throw new Error("Unsupported WHERE predicate: " + pred.trim());
        const [, col, op, strVal, numVal] = pm;
        const rhs = strVal !== undefined ? strVal : Number(numVal);
        work = work.filter((r) => {
          const lv = r[col];
          if (lv === undefined) return false;
          const a = typeof rhs === "number" ? Number(lv) : String(lv);
          if (op === "=") return a === rhs;
          if (op === "<>" || op === "!=") return a !== rhs;
          if (op === "<") return a < rhs;
          if (op === "<=") return a <= rhs;
          if (op === ">") return a > rhs;
          if (op === ">=") return a >= rhs;
          return false;
        });
      }
    }

    // 2. Parse SELECT items
    const selectItems = splitTopCommas(selRaw).map((expr) => {
      const am = expr.match(/^(.+?)\s+AS\s+([a-zA-Z_][a-zA-Z0-9_]*)$/i);
      const raw = (am ? am[1] : expr).trim();
      const alias = am ? am[2] : raw.replace(/[^a-zA-Z0-9_]+/g, "_").replace(/^_|_$/g, "") || "col";
      return { raw, alias };
    });

    function evalAgg(expr, grpRows) {
      const rm = expr.match(/^ROUND\((.+),\s*(\d+)\)$/i);
      if (rm) return Number(evalAgg(rm[1].trim(), grpRows).toFixed(Math.min(6, Number(rm[2]))));
      if (/^COUNT\(\s*\*\s*\)$/i.test(expr)) return grpRows.length;
      const fn = expr.match(/^(SUM|AVG|MIN|MAX|COUNT)\(([a-zA-Z_][a-zA-Z0-9_]*)\)$/i);
      if (fn) {
        const [, op, col] = fn;
        const vals = grpRows.map((r) => Number(r[col])).filter((v) => Number.isFinite(v));
        if (!vals.length) return 0;
        const u = op.toUpperCase();
        if (u === "COUNT") return vals.length;
        if (u === "SUM") return vals.reduce((a, b) => a + b, 0);
        if (u === "AVG") return vals.reduce((a, b) => a + b, 0) / vals.length;
        if (u === "MIN") return Math.min(...vals);
        if (u === "MAX") return Math.max(...vals);
      }
      if (/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(expr)) return grpRows[0] ? grpRows[0][expr] : null;
      throw new Error("Unsupported SELECT expression: " + expr);
    }

    let columns = [];
    let outRows = [];
    const hasAgg = selectItems.some((s) => /\b(COUNT|SUM|AVG|MIN|MAX)\s*\(/i.test(s.raw));

    if (selRaw.trim() === "*") {
      columns = work.length ? Object.keys(work[0]) : [];
      outRows = work.map((r) => columns.map((c) => r[c]));
    } else if (groupRaw || hasAgg) {
      const grpCols = groupRaw ? groupRaw.split(",").map((x) => x.trim()) : [];
      const groups = new Map();
      if (grpCols.length === 0) {
        groups.set("__all__", work);
      } else {
        for (const r of work) {
          const k = JSON.stringify(grpCols.map((c) => r[c]));
          let arr = groups.get(k);
          if (!arr) { arr = []; groups.set(k, arr); }
          arr.push(r);
        }
      }
      columns = selectItems.map((s) => s.alias);
      for (const grpRows of groups.values()) {
        if (!grpRows.length && grpCols.length > 0) continue;
        outRows.push(selectItems.map((s) => evalAgg(s.raw, grpRows)));
      }
    } else {
      columns = selectItems.map((s) => s.alias);
      outRows = work.map((r) => selectItems.map((s) => r[s.raw]));
    }

    // 3. ORDER BY
    if (orderRaw) {
      const parts = orderRaw.trim().split(/\s+/);
      const colName = parts[0];
      const desc = parts[1] && parts[1].toUpperCase() === "DESC";
      const idx = columns.indexOf(colName);
      if (idx >= 0) {
        outRows.sort((a, b) => {
          const av = a[idx], bv = b[idx];
          if (typeof av === "number" && typeof bv === "number") return desc ? bv - av : av - bv;
          return desc ? String(bv).localeCompare(String(av)) : String(av).localeCompare(String(bv));
        });
      }
    }

    // 4. LIMIT
    const lim = limitRaw ? Math.min(200, Number(limitRaw)) : 50;
    return { columns, rows: outRows.slice(0, lim) };
  }

  function renderTable(tableEl, columns, rows, onRowClick) {
    const thead = tableEl.querySelector("thead");
    const tbody = tableEl.querySelector("tbody");
    clear(thead); clear(tbody);
    const htr = el("tr");
    const isNumCol = columns.map((_, ci) => rows.length > 0 && typeof rows[0][ci] === "number");
    const colHasFloat = columns.map((_, ci) => isNumCol[ci] && rows.some((r) => typeof r[ci] === "number" && !Number.isInteger(r[ci])));
    columns.forEach((c, ci) => htr.appendChild(el("th", { class: isNumCol[ci] ? "num" : "" }, c)));
    thead.appendChild(htr);

    if (!rows.length) {
      const tr = el("tr");
      const td = el("td", { colspan: Math.max(1, columns.length) }, "No matching rows.");
      tr.appendChild(td);
      tbody.appendChild(tr);
      return;
    }

    for (const r of rows) {
      const tr = el("tr", onRowClick ? { class: "is-row-click" } : null);
      r.forEach((v, ci) => {
        const txt = typeof v === "number"
          ? (colHasFloat[ci] ? v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : v.toLocaleString("en-US"))
          : String(v ?? "");
        tr.appendChild(el("td", { class: isNumCol[ci] ? "num" : "" }, txt));
      });
      if (onRowClick) tr.addEventListener("click", () => onRowClick(r));
      tbody.appendChild(tr);
    }
  }

  /* -----------------------------------------------------------------------
   * Exports (Standalone SVG + Formula-Safe RFC 4180 CSV)
   * ----------------------------------------------------------------------- */
  function csvCell(v) {
    let s = String(v ?? "");
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // neutralize spreadsheet formula injection
    if (/[",\n\r]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  function exportCsv() {
    const rows = state.filteredRows;
    if (!rows.length) { showToast("No rows to export"); return; }
    const cols = Object.keys(rows[0]);
    const lines = [cols.map(csvCell).join(",")];
    for (const r of rows) lines.push(cols.map((c) => csvCell(r[c])).join(","));
    const blob = new Blob([lines.join("\n") + "\n"], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = el("a", { href: url, download: `actobase-${state.dsId}.csv` });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast(`Exported ${rows.length} rows CSV`);
  }

  function exportSvg() {
    const svg = document.getElementById(state.lastChartSvgId);
    if (!svg) return;
    const clone = svg.cloneNode(true);
    clone.setAttribute("xmlns", SVG_NS);
    clone.setAttribute("style", `background:${cssVar("--surface")};font-family:sans-serif`);
    const blob = new Blob([new XMLSerializer().serializeToString(clone)], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = el("a", { href: url, download: `actobase-${state.dsId}-chart.svg` });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast("Exported standalone SVG");
  }

  /* -----------------------------------------------------------------------
   * Main Render Cycle
   * ----------------------------------------------------------------------- */
  function renderKpis(cards) {
    const strip = document.getElementById("kpi-strip");
    clear(strip);
    for (const c of cards) {
      const card = el("div", { class: "kpi-card" });
      card.appendChild(el("div", { class: "kpi-label" }, c.label));
      card.appendChild(el("div", { class: "kpi-value" }, c.value));
      card.appendChild(el("div", { class: "kpi-sub" }, c.sub));
      strip.appendChild(card);
    }
  }

  function renderFilterChips() {
    const wrap = document.getElementById("filter-chips");
    clear(wrap);
    const entries = Object.entries(state.filters);
    if (!entries.length) {
      wrap.appendChild(el("span", { class: "filter-empty" }, "None — click any bar, cell, or row to cross-filter"));
      return;
    }
    for (const [k, v] of entries) {
      const chip = el("button", { class: "filter-chip", type: "button", "aria-label": `Remove filter ${k} = ${v}` }, `${k} = ${v} ×`);
      chip.addEventListener("click", () => toggleFilter(k, v));
      wrap.appendChild(chip);
    }
  }

  function executeSqlBox() {
    const editor = document.getElementById("sql-editor");
    const status = document.getElementById("sql-status");
    const pill = document.getElementById("sql-time-pill");
    const tbl = document.getElementById("sql-result-table");
    const t0 = performance.now();
    try {
      const res = runSafeSql(editor.value, state.filteredRows);
      const ms = performance.now() - t0;
      renderTable(tbl, res.columns, res.rows);
      status.classList.remove("is-err");
      status.textContent = `${res.rows.length} row(s) returned over ${state.filteredRows.length} filtered rows`;
      pill.textContent = ms.toFixed(2) + " ms";
    } catch (err) {
      status.classList.add("is-err");
      status.textContent = err.message;
      pill.textContent = "error";
    }
  }

  function renderAll() {
    const t0 = performance.now();
    readThemePalette();
    const ds = state.data.datasets[state.dsId];
    const rows = filterRows(ds.rows);
    state.filteredRows = rows;

    document.querySelectorAll(".ds-tab").forEach((b) => {
      const active = b.dataset.ds === state.dsId;
      b.classList.toggle("is-active", active);
      b.setAttribute("aria-selected", active ? "true" : "false");
    });

    document.getElementById("dataset-desc").textContent = `${ds.description} (${ds.subtitle}).`;
    document.getElementById("row-count-pill").textContent = `${rows.length} / ${ds.rows.length} rows`;
    renderFilterChips();

    const c1 = document.getElementById("chart1-svg");
    const c2 = document.getElementById("chart2-svg");
    const c3 = document.getElementById("chart3-svg");
    const c4 = document.getElementById("chart4-svg");
    const drillTbl = document.getElementById("drill-table");

    if (state.dsId === "saas_revenue") {
      const latestMonth = rows.length ? rows.map((r) => r.month).sort().slice(-1)[0] : "—";
      const latestRows = rows.filter((r) => r.month === latestMonth);
      const mrr = latestRows.reduce((a, r) => a + r.mrr_usd, 0);
      const avgNrr = rows.length ? rows.reduce((a, r) => a + r.nrr_pct, 0) / rows.length : 0;
      const exp = rows.reduce((a, r) => a + r.expansion_usd, 0);
      const churn = rows.reduce((a, r) => a + r.churn_usd, 0);

      renderKpis([
        { label: `MRR (${latestMonth})`, value: fmtMoney(mrr), sub: `ARR ${fmtMoney(mrr * 12)}` },
        { label: "Avg NRR", value: avgNrr.toFixed(1) + "%", sub: "Net revenue retention" },
        { label: "Expansion (Total)", value: fmtMoney(exp), sub: "Upsell + seat growth" },
        { label: "Churn (Total)", value: fmtMoney(churn), sub: "Contraction + logos" },
      ]);

      document.getElementById("chart1-title").textContent = "Monthly MRR Trend";
      document.getElementById("chart2-title").textContent = "MRR by Region (Cumulative)";
      document.getElementById("chart3-title").textContent = "MRR by Plan Tier";
      document.getElementById("chart4-title").textContent = "Cohort Retention Heatmap";
      document.getElementById("chart4-hint").textContent = "Hover cell for %";
      document.getElementById("drill-title").textContent = "Sample Accounts (Click to Filter)";

      const byMo = groupSum(rows, "month", "mrr_usd").sort((a, b) => a[0].localeCompare(b[0]));
      const expMo = groupSum(rows, "month", "expansion_usd").sort((a, b) => a[0].localeCompare(b[0]));
      renderLineChart(c1, byMo.map((x) => x[0].slice(2)), [
        { name: "MRR", values: byMo.map((x) => x[1]), color: cssVar("--s1"), fill: true },
        { name: "Expansion", values: expMo.map((x) => x[1]), color: cssVar("--s3") },
      ], { fmtY: fmtMoney });
      renderHBarChart(c2, groupSum(rows, "region", "mrr_usd"), "region", "--s2", fmtMoney);
      renderHBarChart(c3, groupSum(rows, "plan_tier", "mrr_usd"), "plan_tier", "--s3", fmtMoney);
      renderCohortHeatmap(c4, ds.cohorts);

      const accts = ds.accounts.filter((a) => (!state.filters.region || a.region === state.filters.region) && (!state.filters.plan_tier || a.plan_tier === state.filters.plan_tier));
      renderTable(drillTbl, ["Account", "Region", "Tier", "ARR ($)", "NRR (%)", "Health"], accts.map((a) => [a.account, a.region, a.plan_tier, a.arr_usd, a.nrr_pct, a.health]), (r) => toggleFilter("region", r[1]));
    } else if (state.dsId === "ecommerce_fulfillment") {
      const rev = rows.reduce((a, r) => a + r.revenue_usd, 0);
      const marginUsd = rows.reduce((a, r) => a + r.margin_usd, 0);
      const marginPct = rev > 0 ? (marginUsd / rev) * 100 : 0;
      const orders = rows.reduce((a, r) => a + r.orders, 0);
      const avgSla = rows.length ? rows.reduce((a, r) => a + r.sla_p95_days, 0) / rows.length : 0;

      renderKpis([
        { label: "Total Revenue", value: fmtMoney(rev), sub: "12-month catalog total" },
        { label: "Retail Margin", value: marginPct.toFixed(1) + "%", sub: fmtMoney(marginUsd) + " retail profit" },
        { label: "Total Orders", value: fmtNum(orders), sub: rev > 0 && orders > 0 ? `AOV ${fmtMoney(rev / orders)}` : "—" },
        { label: "Delivery SLA p95", value: avgSla.toFixed(2) + " d", sub: "Lower is faster" },
      ]);

      document.getElementById("chart1-title").textContent = "Monthly Revenue & Retail Profit";
      document.getElementById("chart2-title").textContent = "Revenue by Category";
      document.getElementById("chart3-title").textContent = "Revenue by Region";
      document.getElementById("chart4-title").textContent = "SLA p95 vs Retail Margin (%)";
      document.getElementById("chart4-hint").textContent = "Click dot to filter region";
      document.getElementById("drill-title").textContent = "Top Category × Region Rows";

      const byMo = groupSum(rows, "month", "revenue_usd").sort((a, b) => a[0].localeCompare(b[0]));
      const gpMo = groupSum(rows, "month", "margin_usd").sort((a, b) => a[0].localeCompare(b[0]));
      renderLineChart(c1, byMo.map((x) => x[0].slice(2)), [
        { name: "Revenue", values: byMo.map((x) => x[1]), color: cssVar("--s1"), fill: true },
        { name: "Retail Profit", values: gpMo.map((x) => x[1]), color: cssVar("--s3") },
      ], { fmtY: fmtMoney });
      renderHBarChart(c2, groupSum(rows, "category", "revenue_usd"), "category", "--s4", fmtMoney);
      renderHBarChart(c3, groupSum(rows, "region", "revenue_usd"), "region", "--s2", fmtMoney);
      renderScatterChart(c4, rows, "sla_p95_days", "margin_pct", "region", "region");

      const top = rows.slice().sort((a, b) => b.revenue_usd - a.revenue_usd).slice(0, 10);
      renderTable(drillTbl, ["Month", "Region", "Category", "Revenue ($)", "Margin (%)", "Orders", "SLA p95 (d)"], top.map((r) => [r.month, r.region, r.category, r.revenue_usd, r.margin_pct, r.orders, r.sla_p95_days]), (r) => toggleFilter("category", r[2]));
    } else {
      const avgP50 = rows.length ? rows.reduce((a, r) => a + r.p50_ms, 0) / rows.length : 0;
      const avgP99 = rows.length ? rows.reduce((a, r) => a + r.p99_ms, 0) / rows.length : 0;
      const avgErr = rows.length ? rows.reduce((a, r) => a + r.error_pct, 0) / rows.length : 0;
      const totalSpend = rows.reduce((a, r) => a + r.compute_usd, 0);

      renderKpis([
        { label: "Avg p50 Latency", value: avgP50.toFixed(1) + " ms", sub: "Across filtered services" },
        { label: "Avg p99 Latency", value: avgP99.toFixed(1) + " ms", sub: "SLO target <= 100 ms" },
        { label: "Avg Error Rate", value: avgErr.toFixed(2) + "%", sub: "HTTP 5xx percentage" },
        { label: "24h Compute Spend", value: fmtMoney(totalSpend), sub: "Filtered services/regions" },
      ]);

      document.getElementById("chart1-title").textContent = "Hourly Latency (p50 / p95 / p99 ms)";
      document.getElementById("chart2-title").textContent = "Avg p99 by Service";
      document.getElementById("chart3-title").textContent = "Compute Spend by Region";
      document.getElementById("chart4-title").textContent = "Avg Error Rate (%) by Service";
      document.getElementById("chart4-hint").textContent = "Click bar to filter";
      document.getElementById("drill-title").textContent = "Recent Incidents (Click to Filter Service)";

      const byH50 = groupAvg(rows, "hour", "p50_ms").sort((a, b) => Number(a[0]) - Number(b[0]));
      const byH95 = groupAvg(rows, "hour", "p95_ms").sort((a, b) => Number(a[0]) - Number(b[0]));
      const byH99 = groupAvg(rows, "hour", "p99_ms").sort((a, b) => Number(a[0]) - Number(b[0]));
      renderLineChart(c1, byH50.map((x) => x[0].padStart(2, "0") + "h"), [
        { name: "p50", values: byH50.map((x) => x[1]), color: cssVar("--s3") },
        { name: "p95", values: byH95.map((x) => x[1]), color: cssVar("--s4") },
        { name: "p99", values: byH99.map((x) => x[1]), color: cssVar("--s1"), fill: true },
      ], { fmtY: (v) => v.toFixed(0) + "ms", sloLine: ds.slo_p99_ms || 100, sloLabel: "SLO 100 ms" });
      renderHBarChart(c2, groupAvg(rows, "service", "p99_ms"), "service", "--s1", (v) => v.toFixed(1) + " ms");
      renderHBarChart(c3, groupSum(rows, "region", "compute_usd"), "region", "--s2", fmtMoney);
      renderHBarChart(c4, groupAvg(rows, "service", "error_pct"), "service", "--s5", (v) => v.toFixed(2) + "%");

      const incs = ds.incidents.filter((ic) => (!state.filters.service || ic.service === state.filters.service) && (!state.filters.region || ic.region === state.filters.region));
      renderTable(drillTbl, ["Time", "Service", "Region", "Severity", "Peak p99 (ms)", "Summary"], incs.map((ic) => [ic.time, ic.service, ic.region, ic.severity, ic.peak_p99_ms, ic.summary]), (r) => toggleFilter("service", r[1]));
    }

    executeSqlBox();
    const ms = performance.now() - t0;
    document.getElementById("query-latency").textContent = `Query: ${ms.toFixed(2)} ms`;
  }

  function loadDatasetPresets() {
    const ds = state.data.datasets[state.dsId];
    const editor = document.getElementById("sql-editor");
    editor.value = ds.default_sql;
    const pWrap = document.getElementById("sql-presets");
    clear(pWrap);
    for (const pr of ds.sql_presets) {
      const b = el("button", { class: "btn btn-sm", type: "button" }, pr.label);
      b.addEventListener("click", () => {
        editor.value = pr.sql;
        executeSqlBox();
      });
      pWrap.appendChild(b);
    }
  }

  async function init() {
    applyTheme(document.documentElement.dataset.theme || "dark");
    loadStateFromUrl();

    const resp = await fetch("./sample-datasets.json", { cache: "no-cache" });
    state.data = await resp.json();

    document.querySelectorAll(".ds-tab").forEach((b) => {
      b.addEventListener("click", () => {
        const next = b.dataset.ds;
        if (!ALLOWED_DS.has(next) || next === state.dsId) return;
        state.dsId = next;
        state.filters = {};
        loadDatasetPresets();
        syncUrl();
        renderAll();
      });
    });

    document.getElementById("theme-toggle").addEventListener("click", () => {
      applyTheme(document.documentElement.dataset.theme === "light" ? "dark" : "light");
      renderAll();
    });
    document.getElementById("btn-reset").addEventListener("click", () => {
      state.filters = {};
      syncUrl();
      renderAll();
    });
    document.getElementById("btn-share").addEventListener("click", async () => {
      const url = buildShareUrl();
      try { await navigator.clipboard.writeText(url); showToast("Copied $0/viewer share link"); }
      catch (_) { showToast(url); }
    });
    document.getElementById("btn-export-svg").addEventListener("click", exportSvg);
    document.getElementById("btn-export-csv").addEventListener("click", exportCsv);
    document.getElementById("btn-run-sql").addEventListener("click", executeSqlBox);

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

    applyLayout(state.layout, false);
    loadDatasetPresets();
    renderAll();
  }

  init().catch((err) => {
    const s = document.getElementById("sql-status");
    if (s) { s.classList.add("is-err"); s.textContent = "Failed to load sample datasets: " + err.message; }
  });
})();
