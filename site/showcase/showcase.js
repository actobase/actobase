/* Actobase Vertical Capabilities Showcase — Zero-CDN, Zero-eval, XSS-safe */
(function () {
  "use strict";

  const SVG_NS = "http://www.w3.org/2000/svg";
  const ALLOWED_APPS = new Set(["propertyflow", "billingflow", "caregrid", "pipelineos", "supportdesk", "stockcore"]);
  const ALLOWED_ROLES = new Set(["Owner", "Manager", "Viewer"]);

  const state = {
    data: null,
    appId: "propertyflow",
    role: "Owner",
    filterField: null,
    filterValue: null,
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

  function showToast(msg) {
    const t = document.getElementById("sc-toast");
    if (!t) return;
    t.textContent = msg;
    t.classList.add("is-show");
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => t.classList.remove("is-show"), 2200);
  }

  function fmtMoney(n) {
    const v = Number(n) || 0;
    if (Math.abs(v) >= 1e6) return "$" + (v / 1e6).toFixed(2) + "M";
    if (Math.abs(v) >= 1e3) return "$" + (v / 1e3).toFixed(1) + "K";
    return "$" + v.toLocaleString("en-US");
  }

  function applyTheme(theme) {
    const next = theme === "light" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem("acto-theme", next); } catch (_) {}
    const btn = document.getElementById("theme-toggle");
    if (btn) btn.textContent = next === "light" ? "Dark mode" : "Light mode";
  }

  function currentTheme() {
    return document.documentElement.dataset.theme === "light" ? "light" : "dark";
  }

  function loadUrlState() {
    const params = new URLSearchParams(window.location.search);
    const app = params.get("app");
    const role = params.get("role");
    if (app && ALLOWED_APPS.has(app)) state.appId = app;
    if (role && ALLOWED_ROLES.has(role)) state.role = role;
  }

  function syncUrl() {
    const params = new URLSearchParams();
    params.set("app", state.appId);
    if (state.role !== "Owner") params.set("role", state.role);
    try {
      window.history.replaceState(null, "", window.location.pathname + "?" + params.toString());
    } catch (_) {}
  }

  function setFilter(field, value) {
    if (state.filterField === field && state.filterValue === String(value)) {
      state.filterField = null;
      state.filterValue = null;
    } else {
      state.filterField = field;
      state.filterValue = String(value);
    }
    render();
  }

  function maskValue(val) {
    const s = String(val || "");
    const at = s.indexOf("@");
    if (at > 1) return s.slice(0, 2) + "***" + s.slice(at);
    return "***masked***";
  }

  function paletteFor(v) {
    const cs = getComputedStyle(document.documentElement);
    const isLight = currentTheme() === "light";
    return {
      accent: isLight ? v.accent_light : v.accent_dark,
      accentSoft: isLight ? v.accent_soft_light : v.accent_soft_dark,
      text: cs.getPropertyValue("--text").trim() || "#f5f5f2",
      dim: cs.getPropertyValue("--text-dim").trim() || "#9c9caa",
      grid: cs.getPropertyValue("--grid").trim() || "rgba(255,255,255,0.08)",
    };
  }

  function buildLargeLogo(v, color) {
    const wrap = document.getElementById("app-logo-lg");
    clear(wrap);
    const svg = svgEl("svg", { width: 36, height: 36, viewBox: "0 0 28 28", role: "img", "aria-label": v.name + " logo" });
    svg.appendChild(svgEl("rect", { width: 28, height: 28, rx: 6, fill: color, "fill-opacity": "0.18" }));
    if (v.id === "propertyflow") {
      svg.appendChild(svgEl("path", { d: "M5 13.5L14 6l9 7.5v8.5a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-8.5z", fill: "none", stroke: color, "stroke-width": 2.2, "stroke-linejoin": "round" }));
      svg.appendChild(svgEl("rect", { x: 11, y: 15, width: 6, height: 8, rx: 1, fill: color }));
    } else if (v.id === "billingflow") {
      svg.appendChild(svgEl("rect", { x: 6, y: 7, width: 16, height: 14, rx: 2.5, fill: "none", stroke: color, "stroke-width": 2.2 }));
      svg.appendChild(svgEl("line", { x1: 6, y1: 12, x2: 22, y2: 12, stroke: color, "stroke-width": 2.2 }));
      svg.appendChild(svgEl("rect", { x: 9.5, y: 15.5, width: 5.5, height: 2.4, rx: 1, fill: color }));
    } else if (v.id === "caregrid") {
      svg.appendChild(svgEl("rect", { x: 11.5, y: 6, width: 5, height: 16, rx: 1.5, fill: color }));
      svg.appendChild(svgEl("rect", { x: 6, y: 11.5, width: 16, height: 5, rx: 1.5, fill: color }));
    } else if (v.id === "pipelineos") {
      svg.appendChild(svgEl("polyline", { points: "6,20 11,14 16,16.5 22,8", fill: "none", stroke: color, "stroke-width": 2.3, "stroke-linecap": "round", "stroke-linejoin": "round" }));
      svg.appendChild(svgEl("circle", { cx: 22, cy: 8, r: 2.2, fill: color }));
    } else if (v.id === "supportdesk") {
      svg.appendChild(svgEl("path", { d: "M7 8.5h14a1.5 1.5 0 0 1 1.5 1.5v7.5a1.5 1.5 0 0 1-1.5 1.5H12l-5 3.5V10A1.5 1.5 0 0 1 8.5 8.5z", fill: "none", stroke: color, "stroke-width": 2.1, "stroke-linejoin": "round" }));
      svg.appendChild(svgEl("circle", { cx: 11.5, cy: 13.8, r: 1.3, fill: color }));
      svg.appendChild(svgEl("circle", { cx: 16.5, cy: 13.8, r: 1.3, fill: color }));
    } else {
      svg.appendChild(svgEl("polygon", { points: "14,5.5 22.5,10.2 22.5,18.2 14,22.8 5.5,18.2 5.5,10.2", fill: "none", stroke: color, "stroke-width": 2.1, "stroke-linejoin": "round" }));
      svg.appendChild(svgEl("polyline", { points: "5.5,10.2 14,14.8 22.5,10.2", fill: "none", stroke: color, "stroke-width": 1.8 }));
      svg.appendChild(svgEl("line", { x1: 14, y1: 14.8, x2: 14, y2: 22.8, stroke: color, "stroke-width": 1.8 }));
    }
    wrap.appendChild(svg);
  }

  function renderHBar(svg, items, filterField, pal, fmtVal) {
    clear(svg);
    const W = 560, H = 220, pL = 122, pR = 72, pT = 16, pB = 16;
    const pw = W - pL - pR, ph = H - pT - pB;

    if (!items.length) {
      svg.appendChild(svgEl("text", { x: W / 2, y: H / 2, "text-anchor": "middle", fill: pal.dim, "font-size": 13 }, "No matching records"));
      return;
    }

    const sorted = items.slice().sort((a, b) => b[1] - a[1]);
    const maxVal = Math.max(...sorted.map((x) => x[1]), 1e-6);
    const rowH = ph / sorted.length;
    const bh = Math.min(30, Math.max(14, rowH * 0.62));

    sorted.forEach(([label, val], idx) => {
      const y = pT + idx * rowH + (rowH - bh) / 2;
      const bw = Math.max(6, (val / maxVal) * pw);
      const isSelected = state.filterField === filterField && state.filterValue === String(label);
      const opacity = state.filterField === filterField && !isSelected ? "0.35" : "1";

      const g = svgEl("g", { class: "svg-clickable", role: "button", tabindex: "0", "aria-label": `Filter by ${label}` });
      g.appendChild(svgEl("title", null, `${label}: ${fmtVal(val)} (click to cross-filter)`));
      g.appendChild(svgEl("text", { x: pL - 10, y: y + bh / 2 + 4, "text-anchor": "end", fill: isSelected ? pal.text : pal.dim, "font-size": 11.5, "font-weight": isSelected ? "700" : "500" }, label.length > 16 ? label.slice(0, 15) + "…" : label));
      g.appendChild(svgEl("rect", { x: pL, y, width: pw, height: bh, rx: 4, fill: pal.grid, "fill-opacity": "0.55" }));
      g.appendChild(svgEl("rect", { x: pL, y, width: bw, height: bh, rx: 4, fill: pal.accent, "fill-opacity": opacity, class: isSelected ? "svg-selected" : "" }));
      g.appendChild(svgEl("text", { x: pL + pw + 8, y: y + bh / 2 + 4, fill: pal.text, "font-size": 11, "font-family": "ui-monospace, monospace" }, fmtVal(val)));

      const act = () => setFilter(filterField, label);
      g.addEventListener("click", act);
      g.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); act(); } });
      svg.appendChild(g);
    });
  }

  function renderSchema(v) {
    const strip = document.getElementById("schema-strip");
    clear(strip);
    v.entities.forEach((ent, idx) => {
      if (idx > 0) strip.appendChild(el("div", { class: "schema-arrow", "aria-hidden": "true" }, "→"));
      const node = el("div", { class: "schema-node" });
      node.appendChild(el("strong", null, ent.name));
      const keyTxt = ent.fk ? `FK ${ent.fk}` : `PK ${ent.pk}`;
      node.appendChild(el("small", null, `${ent.rows} rows · ${keyTxt}`));
      strip.appendChild(node);
    });
  }

  function renderRbac(v) {
    const rule = v.rbac[state.role];
    document.getElementById("rbac-role-pill").textContent = state.role;
    document.getElementById("rbac-summary").textContent = rule.summary;
    const list = document.getElementById("rbac-list");
    clear(list);
    const items = [
      ["Create records", rule.create ? "Allowed" : "Blocked 403", rule.create ? "badge-ok" : "badge-bad"],
      ["Edit & update rows", rule.edit ? "Allowed" : "Blocked 403", rule.edit ? "badge-ok" : "badge-bad"],
      ["Delete records", rule.delete ? "Allowed" : "Blocked 403", rule.delete ? "badge-ok" : "badge-bad"],
      ["Export CSV / reports", rule.export ? "Allowed" : "Blocked 403", rule.export ? "badge-ok" : "badge-bad"],
      ["Sensitive contact column", rule.mask ? "Masked" : "Visible", rule.mask ? "badge-warn" : "badge-ok"],
    ];
    for (const [label, status, cls] of items) {
      const li = el("li");
      li.appendChild(el("span", null, label));
      li.appendChild(el("span", { class: "badge " + cls }, status));
      list.appendChild(li);
    }
  }

  function renderTable(v, rows) {
    const tbl = document.getElementById("records-table");
    const thead = tbl.querySelector("thead");
    const tbody = tbl.querySelector("tbody");
    clear(thead); clear(tbody);

    const htr = el("tr");
    v.columns.forEach((col, i) => htr.appendChild(el("th", { class: i >= 5 ? "num" : "" }, col)));
    thead.appendChild(htr);

    const shouldMask = Boolean(v.rbac[state.role].mask);
    if (!rows.length) {
      const tr = el("tr");
      tr.appendChild(el("td", { colspan: v.columns.length }, "No matching records."));
      tbody.appendChild(tr);
      return;
    }

    for (const r of rows) {
      const tr = el("tr", { class: "is-click" });
      tr.appendChild(el("td", null, r.id));
      tr.appendChild(el("td", null, r.group));
      tr.appendChild(el("td", null, r.name));
      tr.appendChild(el("td", { class: shouldMask ? "masked" : "" }, shouldMask ? maskValue(r.contact) : r.contact));
      tr.appendChild(el("td", null, r.status));
      tr.appendChild(el("td", { class: "num" }, Number(r.value_usd).toLocaleString("en-US")));
      tr.appendChild(el("td", { class: "num" }, Number(r.metric).toLocaleString("en-US")));
      tr.addEventListener("click", () => setFilter("status", r.status));
      tbody.appendChild(tr);
    }
  }

  function renderKpis(v, rows) {
    const totalVal = rows.reduce((a, r) => a + (Number(r.value_usd) || 0), 0);
    const totalMetric = rows.reduce((a, r) => a + (Number(r.metric) || 0), 0);
    const isAvg = v.secondary_metric_label.toLowerCase().includes("avg");
    const secVal = isAvg ? (rows.length ? (totalMetric / rows.length).toFixed(1) : "0.0") : totalMetric.toLocaleString("en-US");
    const rule = v.rbac[state.role];

    const wrap = document.getElementById("kpi-row");
    clear(wrap);
    const cards = [
      [v.primary_metric_label, fmtMoney(totalVal), `${rows.length} active record(s)`],
      [v.secondary_metric_label, secVal, "Updates live on cross-filter"],
      ["Schema Entities", String(v.entities.length), "Native FK & tenant isolation"],
      ["Role Mode", state.role, rule.mask ? "Read-only · contact masked" : (rule.delete ? "Full access · unmasked" : "Write access · no delete")],
    ];
    for (const [label, value, sub] of cards) {
      const c = el("div", { class: "kpi-card" });
      c.appendChild(el("div", { class: "kpi-label" }, label));
      c.appendChild(el("div", { class: "kpi-value" }, value));
      c.appendChild(el("div", { class: "kpi-sub" }, sub));
      wrap.appendChild(c);
    }
  }

  function render() {
    if (!state.data) return;
    const v = state.data.verticals.find((x) => x.id === state.appId) || state.data.verticals[0];
    const pal = paletteFor(v);
    document.documentElement.style.setProperty("--app-accent", pal.accent);
    document.documentElement.style.setProperty("--app-accent-soft", pal.accentSoft);

    document.querySelectorAll(".v-tab").forEach((b) => {
      const active = b.dataset.app === v.id;
      b.classList.toggle("is-active", active);
      b.setAttribute("aria-selected", active ? "true" : "false");
    });
    document.querySelectorAll(".role-btn").forEach((b) => {
      b.classList.toggle("is-active", b.dataset.role === state.role);
    });

    buildLargeLogo(v, pal.accent);
    document.getElementById("app-name").textContent = v.name;
    document.getElementById("app-tagline").textContent = v.tagline;
    document.getElementById("app-summary").textContent = v.summary;
    renderSchema(v);

    const rows = state.filterField
      ? v.rows.filter((r) => String(r[state.filterField]) === state.filterValue)
      : v.rows;

    const chips = document.getElementById("filter-chips");
    clear(chips);
    if (!state.filterField) {
      chips.appendChild(el("span", { class: "filter-empty" }, "None — click any bar or row to filter KPIs, charts & records"));
    } else {
      const chip = el("button", { class: "filter-chip", type: "button" }, `${state.filterField} = ${state.filterValue} ×`);
      chip.addEventListener("click", () => { state.filterField = null; state.filterValue = null; render(); });
      chips.appendChild(chip);
    }
    document.getElementById("row-pill").textContent = `${rows.length} / ${v.rows.length} records`;

    renderKpis(v, rows);

    document.getElementById("chart1-title").textContent = `${v.value_label} by ${v.group_label}`;
    document.getElementById("chart2-title").textContent = "Records by Status";
    document.getElementById("table-title").textContent = `${v.name} Records (Synthetic Sample)`;
    document.getElementById("table-hint").textContent = v.rbac[state.role].mask ? "Contact column masked" : "Click row to filter status";

    const byGrp = new Map();
    const bySt = new Map();
    for (const r of v.rows) {
      if (!state.filterField || state.filterField === "group" || String(r[state.filterField]) === state.filterValue) {
        byGrp.set(r.group, (byGrp.get(r.group) || 0) + (Number(r.value_usd) || 0));
      }
      if (!state.filterField || state.filterField === "status" || String(r[state.filterField]) === state.filterValue) {
        bySt.set(r.status, (bySt.get(r.status) || 0) + 1);
      }
    }
    renderHBar(document.getElementById("chart1-svg"), Array.from(byGrp.entries()), "group", pal, fmtMoney);
    renderHBar(document.getElementById("chart2-svg"), Array.from(bySt.entries()), "status", pal, (n) => `${n} row${n === 1 ? "" : "s"}`);

    renderTable(v, rows);
    renderRbac(v);

    document.getElementById("sql-code").textContent = v.sql;
    document.getElementById("cli-code").textContent = v.cli;
  }

  async function init() {
    applyTheme(document.documentElement.dataset.theme || "dark");
    loadUrlState();

    const resp = await fetch("./apps-data.json", { cache: "no-cache" });
    state.data = await resp.json();

    document.querySelectorAll(".v-tab").forEach((b) => {
      b.addEventListener("click", () => {
        const next = b.dataset.app;
        if (!ALLOWED_APPS.has(next) || next === state.appId) return;
        state.appId = next;
        state.filterField = null;
        state.filterValue = null;
        syncUrl();
        render();
      });
    });

    document.querySelectorAll(".role-btn").forEach((b) => {
      b.addEventListener("click", () => {
        const next = b.dataset.role;
        if (!ALLOWED_ROLES.has(next) || next === state.role) return;
        state.role = next;
        syncUrl();
        render();
      });
    });

    document.getElementById("btn-clear-filter").addEventListener("click", () => {
      state.filterField = null;
      state.filterValue = null;
      render();
    });

    document.getElementById("theme-toggle").addEventListener("click", () => {
      applyTheme(currentTheme() === "light" ? "dark" : "light");
      render();
    });

    document.getElementById("btn-copy-sql").addEventListener("click", async () => {
      const txt = document.getElementById("sql-code").textContent || "";
      try { await navigator.clipboard.writeText(txt); showToast("Copied SQL query"); }
      catch (_) { showToast("SQL ready to copy"); }
    });

    document.getElementById("btn-copy-cli").addEventListener("click", async () => {
      const txt = document.getElementById("cli-code").textContent || "";
      try { await navigator.clipboard.writeText(txt); showToast("Copied CLI quickstart"); }
      catch (_) { showToast("CLI ready to copy"); }
    });

    render();
  }

  init().catch((err) => {
    const s = document.getElementById("app-summary");
    if (s) s.textContent = "Unable to load showcase data: " + err.message;
  });
})();
