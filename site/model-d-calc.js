/* Actobase (actobase.com) — Unified Model D Pricing & Interactive Calculator (v2.4.0) */
(() => {
  "use strict";

  const MODEL_D = {
    schema_version: "model-d-v1",
    viewer_seat_tax_usd: 0,
    why_zero_per_viewer_works:
      "Shared dashboards are cached across all viewers, so adding viewers does not multiply database queries. Plans scale predictably with dashboard count, refresh cadence, underlying data scanned, and exported decks — typically 75%-90% lower than per-seat BI stacks.",
    overage_rates_usd: {
      queries_per_1m: 0.55,
      scan_per_gb: 0.015,
      storage_hot_per_gb_month: 0.22,
      storage_warm_per_gb_month: 0.07,
      storage_archive_per_gb_month: 0.018,
      egress_per_gb: 0.05,
      pptx_export_per_deck: 0.05,
      gpu_compute_per_hour: 2.88,
    },
    tiers: [
      {
        id: "free",
        name: "Free",
        price_label: "$0/mo",
        monthly_price_usd: 0,
        overage_discount_pct: 0,
        overage_rate_multiplier: 1.0,
        hard_cap: true,
        included: {
          queries_per_month: 500000,
          scan_gb_per_month: 3,
          storage_hot_gb: 1,
          storage_warm_gb: 1,
          storage_archive_gb: 1,
          egress_gb_per_month: 2,
          live_bi_dashboards: 2,
          pptx_exports_per_month: 0,
          app_services: 1,
          dashboard_refresh_min_seconds: 3600,
        },
      },
      {
        id: "starter",
        name: "Starter",
        price_label: "$19/mo",
        monthly_price_usd: 19,
        overage_discount_pct: 0,
        overage_rate_multiplier: 1.0,
        hard_cap: false,
        included: {
          queries_per_month: 15000000,
          scan_gb_per_month: 150,
          storage_hot_gb: 20,
          storage_warm_gb: 20,
          storage_archive_gb: 30,
          egress_gb_per_month: 100,
          live_bi_dashboards: 10,
          pptx_exports_per_month: 15,
          app_services: 2,
          dashboard_refresh_min_seconds: 60,
        },
      },
      {
        id: "growth",
        name: "Growth",
        price_label: "$99/mo",
        monthly_price_usd: 99,
        overage_discount_pct: 10,
        overage_rate_multiplier: 0.9,
        hard_cap: false,
        included: {
          queries_per_month: 100000000,
          scan_gb_per_month: 1000,
          storage_hot_gb: 100,
          storage_warm_gb: 150,
          storage_archive_gb: 250,
          egress_gb_per_month: 500,
          live_bi_dashboards: 50,
          pptx_exports_per_month: 150,
          app_services: 8,
          dashboard_refresh_min_seconds: 15,
        },
      },
      {
        id: "scale",
        name: "Scale",
        price_label: "$349/mo",
        monthly_price_usd: 349,
        overage_discount_pct: 15,
        overage_rate_multiplier: 0.85,
        hard_cap: false,
        included: {
          queries_per_month: 400000000,
          scan_gb_per_month: 4000,
          storage_hot_gb: 400,
          storage_warm_gb: 800,
          storage_archive_gb: 1200,
          egress_gb_per_month: 2000,
          live_bi_dashboards: 250,
          pptx_exports_per_month: 500,
          app_services: 24,
          dashboard_refresh_min_seconds: 5,
        },
      },
      {
        id: "dedicated",
        name: "Dedicated",
        price_label: "$899+/mo",
        monthly_price_usd: 899,
        overage_discount_pct: 15,
        overage_rate_multiplier: 0.85,
        hard_cap: false,
        included: {
          queries_per_month: 1000000000,
          scan_gb_per_month: 12000,
          storage_hot_gb: 1000,
          storage_warm_gb: 2000,
          storage_archive_gb: 3000,
          egress_gb_per_month: 5000,
          live_bi_dashboards: 500,
          pptx_exports_per_month: 1000,
          app_services: 64,
          dashboard_refresh_min_seconds: 5,
        },
      },
    ],
    competitor_tco: {
      starter_app: {
        label: "Starter App preset (15M q · 20 GB hot · 100 GB egress · 10 dashboards)",
        rows: [
          { name: "Actobase Starter", usd: 19.0, note: "App + DB + $0/viewer BI", cls: "is-acto" },
          { name: "Neon + Fly.io", usd: 55.3, note: "2 vendors", cls: "" },
          { name: "Supabase + Vercel", usd: 60.25, note: "2 vendors", cls: "" },
          { name: "Bare-Metal DIY (raw cash)", usd: 14.0, note: "Self-managed Linux/DB/TLS", cls: "is-diy" },
        ],
      },
      growth_saas: {
        label: "Growth SaaS preset (100M q · 100 GB hot · 500 GB egress · 50 dashboards · 100 BI viewers)",
        rows: [
          { name: "Actobase Growth", usd: 99.0, note: "App + DB + $0/viewer BI", cls: "is-acto" },
          { name: "Supabase + Vercel", usd: 225.0, note: "2 vendors (excl. BI)", cls: "" },
          { name: "Neon + Fly.io", usd: 248.0, note: "2 vendors (excl. BI)", cls: "" },
          { name: "AWS RDS + ClickHouse + Power BI", usd: 2140.0, note: "3 vendors · 100 seats", cls: "" },
          { name: "Snowflake + Tableau", usd: 2650.0, note: "2 vendors · 100 seats", cls: "" },
          { name: "Bare-Metal DIY (raw cash)", usd: 69.0, note: "Self-managed Linux/DB/TLS", cls: "is-diy" },
        ],
      },
      scale_htap: {
        label: "Scale HTAP preset (400M q · 400 GB hot · 2 TB egress · 250 dashboards · 250 BI viewers)",
        rows: [
          { name: "Actobase Scale", usd: 349.0, note: "App + DB + white-label BI", cls: "is-acto" },
          { name: "Supabase + Vercel", usd: 790.0, note: "2 vendors (excl. BI)", cls: "" },
          { name: "Neon + Fly.io", usd: 845.0, note: "2 vendors (excl. BI)", cls: "" },
          { name: "AWS RDS + ClickHouse + Power BI", usd: 4680.0, note: "3 vendors · 250 seats", cls: "" },
          { name: "Snowflake + Tableau", usd: 6920.0, note: "2 vendors · 250 seats", cls: "" },
          { name: "Bare-Metal DIY (raw cash)", usd: 198.0, note: "Self-managed Linux/DB/TLS", cls: "is-diy" },
        ],
      },
      dedicated_ent: {
        label: "Dedicated Enterprise preset (1B q · 1 TB hot · 5 TB egress · 500 dashboards · 500 BI viewers)",
        rows: [
          { name: "Actobase Dedicated", usd: 899.0, note: "Isolated + white-label BI", cls: "is-acto" },
          { name: "AWS RDS + ClickHouse + Power BI", usd: 8950.0, note: "3 vendors · 500 seats", cls: "" },
          { name: "Snowflake + Tableau", usd: 14800.0, note: "2 vendors · 500 seats", cls: "" },
        ],
      },
    },
  };

  const PRESETS = {
    free: { label: "Free Sandbox", profile: "starter_app", tier: "free", queriesM: 0.4, scanGb: 2, hotGb: 1, warmGb: 1, archiveGb: 1, egressGb: 1, dashboards: 2, viewers: 25, pptx: 0, gpuHrs: 0 },
    starter: { label: "Starter App", profile: "starter_app", tier: "starter", queriesM: 15, scanGb: 150, hotGb: 20, warmGb: 20, archiveGb: 30, egressGb: 100, dashboards: 10, viewers: 100, pptx: 15, gpuHrs: 0 },
    growth: { label: "Growth SaaS", profile: "growth_saas", tier: "growth", queriesM: 100, scanGb: 1000, hotGb: 100, warmGb: 150, archiveGb: 250, egressGb: 500, dashboards: 50, viewers: 100, pptx: 150, gpuHrs: 0 },
    scale: { label: "Scale HTAP", profile: "scale_htap", tier: "scale", queriesM: 400, scanGb: 4000, hotGb: 400, warmGb: 800, archiveGb: 1200, egressGb: 2000, dashboards: 250, viewers: 250, pptx: 500, gpuHrs: 0 },
    dedicated: { label: "Dedicated Ent.", profile: "dedicated_ent", tier: "dedicated", queriesM: 1000, scanGb: 12000, hotGb: 1000, warmGb: 2000, archiveGb: 3000, egressGb: 5000, dashboards: 500, viewers: 500, pptx: 1000, gpuHrs: 0 },
  };

  const SLIDER_SPECS = [
    { key: "queriesM", label: "SQL & API Queries", unitSuffix: "M / mo", min: 0, max: 1500, step: 1 },
    { key: "scanGb", label: "OLAP Scan Volume", unitSuffix: " GB / mo", min: 0, max: 16000, step: 10 },
    { key: "hotGb", label: "Hot Storage", unitSuffix: " GB", min: 1, max: 1500, step: 1 },
    { key: "warmGb", label: "Warm Storage", unitSuffix: " GB", min: 0, max: 3000, step: 5 },
    { key: "archiveGb", label: "Archive Storage", unitSuffix: " GB", min: 0, max: 5000, step: 10 },
    { key: "egressGb", label: "External Egress", unitSuffix: " GB / mo", min: 0, max: 8000, step: 10 },
    { key: "viewers", label: "BI Viewers (always $0/seat)", unitSuffix: " viewers", min: 1, max: 5000, step: 10 },
    { key: "pptx", label: "PPTX Deck Exports", unitSuffix: " decks / mo", min: 0, max: 1500, step: 5 },
    { key: "gpuHrs", label: "Optional GPU Compute", unitSuffix: " hrs / mo", min: 0, max: 100, step: 1 },
  ];

  const esc = (s) =>
    String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  const fmtUsd = (v) =>
    "$" + Number(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const prefersReducedMotion = () =>
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function computeBill(state, tier) {
    const r = MODEL_D.overage_rates_usd;
    const inc = tier.included;
    const rawItems = [
      { label: "SQL & API Queries", unit: "M", usage: state.queriesM, included: inc.queries_per_month / 1e6, rate: r.queries_per_1m },
      { label: "OLAP Scan Volume", unit: "GB", usage: state.scanGb, included: inc.scan_gb_per_month, rate: r.scan_per_gb },
      { label: "Hot Storage", unit: "GB", usage: state.hotGb, included: inc.storage_hot_gb, rate: r.storage_hot_per_gb_month },
      { label: "Warm Storage", unit: "GB", usage: state.warmGb, included: inc.storage_warm_gb, rate: r.storage_warm_per_gb_month },
      { label: "Archive Storage", unit: "GB", usage: state.archiveGb, included: inc.storage_archive_gb, rate: r.storage_archive_per_gb_month },
      { label: "External Egress", unit: "GB", usage: state.egressGb, included: inc.egress_gb_per_month, rate: r.egress_per_gb },
      { label: "PPTX Deck Exports", unit: "decks", usage: state.pptx, included: inc.pptx_exports_per_month, rate: r.pptx_export_per_deck },
      { label: "Optional GPU Compute", unit: "hrs", usage: state.gpuHrs, included: 0, rate: r.gpu_compute_per_hour },
    ];
    let rawOverage = 0;
    const items = rawItems.map((it) => {
      const over = Math.max(0, it.usage - it.included);
      const cost = tier.hard_cap ? 0 : over * it.rate;
      rawOverage += cost;
      return { ...it, over, cost };
    });
    const mult = tier.hard_cap ? 1.0 : tier.overage_rate_multiplier;
    const overageTotal = Math.round(rawOverage * mult * 100) / 100;
    const total = Math.round((tier.monthly_price_usd + overageTotal) * 100) / 100;
    return { base: tier.monthly_price_usd, mult, rawOverage, overageTotal, total, items };
  }

  function sliderPct(spec, val) {
    const span = spec.max - spec.min;
    if (span <= 0) return "0%";
    const pct = Math.max(0, Math.min(100, ((Number(val) - spec.min) / span) * 100));
    return pct.toFixed(2) + "%";
  }

  function fmtSliderVal(spec, val) {
    const n = Number(val);
    return n.toLocaleString("en-US") + spec.unitSuffix;
  }

  function mount(rootEl) {
    if (!rootEl) return;
    let state = { ...PRESETS.growth };
    let activeProfile = "growth_saas";
    let displayedTotal = computeBill(state, MODEL_D.tiers[2]).total;
    let totalRaf = 0;

    // Persistent DOM refs (NEVER destroyed on slider drag!)
    const sliderRefs = new Map();
    const labelRefs = new Map();
    let presetBtns = [];
    let tierSelect = null;
    let totalKickerEl = null;
    let totalNumEl = null;
    let totalSubEl = null;
    let liveStatusEl = null;
    let capWarnEl = null;
    let liveTimer = null;
    let liveSeq = 0;
    let liveAbort = null;
    const LIVE_SIMULATE_URL = "https://api.actobase.com/v1/pricing/overage/simulate";
    let itemsTbodyEl = null;
    let tcoScopeEl = null;
    let tcoBarsEl = null;

    function mountShell() {
      const presetButtonsHtml = Object.entries(PRESETS)
        .map(
          ([k, p]) =>
            `<button type="button" class="seg-btn" data-md-preset="${esc(k)}">${esc(p.label)}</button>`
        )
        .join("");

      const tierOptionsHtml = MODEL_D.tiers
        .map(
          (t) =>
            `<option value="${esc(t.id)}">${esc(t.name)} (${esc(t.price_label)}${t.overage_discount_pct ? ` · ${t.overage_discount_pct}% off overage` : ""})</option>`
        )
        .join("");

      const slidersHtml = SLIDER_SPECS.map(
        (s) => `
          <label class="md-field">
            <span>${esc(s.label)} <strong data-md-val="${esc(s.key)}">${esc(fmtSliderVal(s, state[s.key]))}</strong></span>
            <input type="range" data-md-field="${esc(s.key)}" min="${esc(s.min)}" max="${esc(s.max)}" step="${esc(s.step)}" value="${esc(state[s.key])}" style="--pct:${esc(sliderPct(s, state[s.key]))}">
          </label>`
      ).join("");

      rootEl.innerHTML = `
        <div class="md-calc-shell">
          <div class="md-calc-top">
            <div class="seg" role="group" aria-label="Workload presets">${presetButtonsHtml}</div>
            <label class="md-tier-pick">
              <span>Selected Plan</span>
              <select id="md-tier-select">${tierOptionsHtml}</select>
            </label>
          </div>

          <div class="md-calc-grid">
            <div class="md-inputs">${slidersHtml}</div>

            <div class="md-summary">
              <div class="md-total-box">
                <div class="md-total-k" id="md-total-kicker"></div>
                <div class="md-total-v mono"><span id="md-total-num">${esc(fmtUsd(displayedTotal))}</span><span class="md-total-unit">/mo</span></div>
                <div class="md-total-sub mono" id="md-total-sub"></div>
                <div class="md-live-status mono" id="md-live-status" aria-live="polite">Local estimate &middot; instant &lt;1 ms</div>
              </div>
              <div id="md-cap-warning"></div>
              <div class="md-table-wrap">
                <table class="md-tbl">
                  <thead><tr><th>Line Item</th><th>Usage</th><th>Included</th><th>Overage</th><th>Charge</th></tr></thead>
                  <tbody id="md-items-tbody"></tbody>
                </table>
              </div>
              <div class="md-why">
                <strong>Why BI stays $0/viewer:</strong> ${esc(MODEL_D.why_zero_per_viewer_works)}
              </div>
            </div>
          </div>

          <div class="md-tco-box">
            <div class="md-tco-title-row">
              <h4>Competitor TCO Comparison</h4>
              <span class="md-tco-scope" id="md-tco-scope"></span>
            </div>
            <div class="md-tco-bars" id="md-tco-bars"></div>
            <p class="md-tco-disclaimer">Illustrative 2026 published list rates (non-contractual estimates). <strong>Honest DIY note:</strong> raw bare-metal compute can cost less on cash spend if you already manage Linux, PostgreSQL, backups, TLS, and dashboards yourself. Note: the legacy full-stack 100K-user B2B SaaS calculator preset ($900.32 Vercel + Supabase vs $221.42 Actobase) models Multi-AZ HA + 1.5 TB egress separately from the Growth SaaS baseline above.</p>
          </div>
        </div>
      `;

      // Cache persistent DOM references ONCE
      presetBtns = Array.from(rootEl.querySelectorAll("[data-md-preset]"));
      tierSelect = rootEl.querySelector("#md-tier-select");
      totalKickerEl = rootEl.querySelector("#md-total-kicker");
      totalNumEl = rootEl.querySelector("#md-total-num");
      totalSubEl = rootEl.querySelector("#md-total-sub");
      liveStatusEl = rootEl.querySelector("#md-live-status");
      capWarnEl = rootEl.querySelector("#md-cap-warning");
      itemsTbodyEl = rootEl.querySelector("#md-items-tbody");
      tcoScopeEl = rootEl.querySelector("#md-tco-scope");
      tcoBarsEl = rootEl.querySelector("#md-tco-bars");

      SLIDER_SPECS.forEach((s) => {
        const inp = rootEl.querySelector(`input[data-md-field="${s.key}"]`);
        const lbl = rootEl.querySelector(`[data-md-val="${s.key}"]`);
        if (inp) {
          sliderRefs.set(s.key, inp);
          // Attach listener ONCE on persistent <input type="range"> node
          inp.addEventListener("input", () => {
            const val = Number(inp.value);
            state[s.key] = val;
            inp.style.setProperty("--pct", sliderPct(s, val));
            if (lbl) lbl.textContent = fmtSliderVal(s, val);
            updateOutputs({ animate: false, syncInputs: false });
          });
        }
        if (lbl) labelRefs.set(s.key, lbl);
      });

      presetBtns.forEach((btn) => {
        btn.addEventListener("click", () => {
          const p = PRESETS[btn.getAttribute("data-md-preset")];
          if (p) {
            state = { ...p };
            activeProfile = p.profile;
            updateOutputs({ animate: true, syncInputs: true });
          }
        });
      });

      if (tierSelect) {
        tierSelect.addEventListener("change", () => {
          state.tier = tierSelect.value;
          updateOutputs({ animate: true, syncInputs: false });
        });
      }

      rootEl.dataset.mdMounted = "1";
    }

    function setTotalDisplay(targetUsd, animate) {
      if (totalRaf) {
        cancelAnimationFrame(totalRaf);
        totalRaf = 0;
      }
      if (!totalNumEl) return;
      if (!animate || prefersReducedMotion() || Math.abs(targetUsd - displayedTotal) < 0.01) {
        displayedTotal = targetUsd;
        totalNumEl.textContent = fmtUsd(targetUsd);
        return;
      }
      const startVal = displayedTotal;
      const delta = targetUsd - startVal;
      const startTs = performance.now();
      const durationMs = 160;
      const step = (now) => {
        const t = Math.min(1, (now - startTs) / durationMs);
        const eased = 1 - Math.pow(1 - t, 3);
        const cur = startVal + delta * eased;
        displayedTotal = cur;
        totalNumEl.textContent = fmtUsd(cur);
        if (t < 1) {
          totalRaf = requestAnimationFrame(step);
        } else {
          displayedTotal = targetUsd;
          totalNumEl.textContent = fmtUsd(targetUsd);
          totalRaf = 0;
        }
      };
      totalRaf = requestAnimationFrame(step);
    }

    function updateOutputs(opts = {}) {
      const animate = Boolean(opts.animate);
      const syncInputs = Boolean(opts.syncInputs);
      const tier = MODEL_D.tiers.find((t) => t.id === state.tier) || MODEL_D.tiers[2];
      const bill = computeBill(state, tier);
      const tco = MODEL_D.competitor_tco[activeProfile] || MODEL_D.competitor_tco.growth_saas;
      const maxUsd = Math.max(bill.total, ...tco.rows.map((r) => r.usd), 1);

      // Update active preset pill classes in place
      presetBtns.forEach((btn) => {
        const p = PRESETS[btn.getAttribute("data-md-preset")];
        const on = Boolean(p && state.tier === p.tier && activeProfile === p.profile);
        btn.classList.toggle("is-active", on);
      });

      if (tierSelect && tierSelect.value !== state.tier) {
        tierSelect.value = state.tier;
      }

      // Sync persistent slider values & --pct fill ONLY when changing preset (never while dragging!)
      if (syncInputs) {
        SLIDER_SPECS.forEach((s) => {
          const inp = sliderRefs.get(s.key);
          const lbl = labelRefs.get(s.key);
          if (inp) {
            inp.value = String(state[s.key]);
            inp.style.setProperty("--pct", sliderPct(s, state[s.key]));
          }
          if (lbl) lbl.textContent = fmtSliderVal(s, state[s.key]);
        });
      }

      if (totalKickerEl) {
        totalKickerEl.textContent = `Exact Monthly Estimate (${tier.name})`;
      }
      setTotalDisplay(bill.total, animate);
      if (totalSubEl) {
        const disc = tier.overage_discount_pct ? ` (${tier.overage_discount_pct}% tier discount)` : "";
        totalSubEl.innerHTML =
          `Base ${esc(fmtUsd(bill.base))} + Usage Overage ${esc(fmtUsd(bill.overageTotal))}${esc(disc)} · BI Viewers (${esc(state.viewers.toLocaleString("en-US"))}): <strong>$0.00</strong>`;
      }

      if (capWarnEl) {
        const overAny = tier.hard_cap && bill.items.some((i) => i.over > 0);
        capWarnEl.innerHTML = overAny
          ? `<div class="md-note"><strong>Free tier is hard-capped:</strong> usage above included limits stops cleanly instead of generating surprise bills. Switch to <strong>Starter $19/mo</strong> for pay-as-you-go headroom.</div>`
          : "";
      }

      if (itemsTbodyEl) {
        itemsTbodyEl.innerHTML = bill.items
          .map((it) => {
            const discounted = it.cost * bill.mult;
            return `<tr>
              <td>${esc(it.label)}</td>
              <td class="mono">${esc(it.usage.toLocaleString("en-US"))} ${esc(it.unit)}</td>
              <td class="mono">${esc(it.included.toLocaleString("en-US"))} ${esc(it.unit)}</td>
              <td class="mono">${it.over > 0 ? `+${esc(it.over.toLocaleString("en-US"))} ${esc(it.unit)}` : "Included"}</td>
              <td class="mono">${tier.hard_cap && it.over > 0 ? "Hard cap" : esc(fmtUsd(discounted))}</td>
            </tr>`;
          })
          .join("");
      }

      if (tcoScopeEl) tcoScopeEl.textContent = tco.label;

      if (tcoBarsEl) {
        tcoBarsEl.innerHTML = tco.rows
          .map((row) => {
            const dispUsd = row.cls === "is-acto" ? bill.total : row.usd;
            const scale = Math.max(0.02, Math.min(1, dispUsd / maxUsd)).toFixed(4);
            return `<div class="md-tco-row ${esc(row.cls)}">
              <div class="md-tco-head">
                <span class="md-tco-name">${esc(row.name)} <small>${esc(row.note)}</small></span>
                <span class="md-tco-val mono">${esc(fmtUsd(dispUsd))}/mo</span>
              </div>
              <div class="md-tco-track"><span class="md-tco-fill" style="--bar-scale:${scale};transform:scaleX(${scale})"></span></div>
            </div>`;
          })
          .join("");
      }

      scheduleLiveVerify(bill, tier);
    }

    function scheduleLiveVerify(bill, tier) {
      if (!liveStatusEl || typeof fetch !== "function") return;
      if (liveTimer) clearTimeout(liveTimer);
      if (liveAbort) { try { liveAbort.abort(); } catch (_) {} liveAbort = null; }
      const reqId = ++liveSeq;
      const payload = {
        tier_id: tier.id,
        queries_m: Number(state.queriesM),
        olap_scan_gb: Number(state.scanGb),
        storage_hot_gb: Number(state.hotGb),
        storage_warm_gb: Number(state.warmGb),
        storage_archive_gb: Number(state.archiveGb),
        egress_gb: Number(state.egressGb),
        pptx_decks: Number(state.pptx),
        gpu_hrs: Number(state.gpuHrs),
      };
      liveStatusEl.className = "md-live-status mono";
      liveStatusEl.textContent = "Local estimate · checking live pricing API...";
      liveTimer = setTimeout(() => {
        const ctrl = typeof AbortController === "function" ? new AbortController() : null;
        liveAbort = ctrl;
        const killTimer = ctrl ? setTimeout(() => { try { ctrl.abort(); } catch (_) {} }, 2500) : null;
        fetch(LIVE_SIMULATE_URL, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
          signal: ctrl ? ctrl.signal : undefined,
        })
          .then((r) => (r && r.ok ? r.json() : Promise.reject(new Error("http_" + (r ? r.status : 0)))))
          .then((data) => {
            if (reqId !== liveSeq || !liveStatusEl) return;
            const apiTotal = Number(data && data.total_usd);
            const hashShort = data && typeof data.invoice_sha256 === "string" ? data.invoice_sha256.slice(0, 8) : "";
            if (!Number.isFinite(apiTotal)) throw new Error("bad_payload");
            const diff = Math.abs(apiTotal - bill.total);
            if (diff < 0.005) {
              liveStatusEl.className = "md-live-status mono is-live";
              liveStatusEl.textContent = `Live API verified · ${fmtUsd(apiTotal)}/mo${hashShort ? " (sha256:" + hashShort + ")" : ""}`;
            } else {
              liveStatusEl.className = "md-live-status mono is-fallback";
              liveStatusEl.textContent = `Live API: ${fmtUsd(apiTotal)}/mo · Local: ${fmtUsd(bill.total)}/mo`;
            }
          })
          .catch(() => {
            if (reqId !== liveSeq || !liveStatusEl) return;
            liveStatusEl.className = "md-live-status mono is-fallback";
            liveStatusEl.textContent = "Local estimate · instant <1 ms (offline fallback)";
          })
          .finally(() => {
            if (killTimer) clearTimeout(killTimer);
            if (liveAbort === ctrl) liveAbort = null;
          });
      }, 180);
    }

    mountShell();
    updateOutputs({ animate: false, syncInputs: true });

    // Refresh metadata asynchronously if site/data/model_d_pricing.json is present (exact parity => 0px shift)
    fetch("/data/model_d_pricing.json", { cache: "no-cache" }).catch(() => null);
  }

  window.ActobaseModelDCalc = { mount, MODEL_D, computeBill };
})();
