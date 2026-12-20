/* Actobase (actobase.com) — Unified Model D Pricing & Interactive Calculator (v2.3.0) */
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

  const esc = (s) =>
    String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  const fmtUsd = (v) =>
    "$" + Number(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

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

  function mount(rootEl) {
    if (!rootEl) return;
    let state = { ...PRESETS.growth };
    let activeProfile = "growth_saas";

    function render() {
      const tier = MODEL_D.tiers.find((t) => t.id === state.tier) || MODEL_D.tiers[2];
      const bill = computeBill(state, tier);
      const tco = MODEL_D.competitor_tco[activeProfile] || MODEL_D.competitor_tco.growth_saas;
      const maxUsd = Math.max(bill.total, ...tco.rows.map((r) => r.usd), 1);

      const presetButtons = Object.entries(PRESETS)
        .map(
          ([k, p]) =>
            `<button type="button" class="seg-btn ${state.tier === p.tier && activeProfile === p.profile ? "is-active" : ""}" data-md-preset="${esc(k)}">${esc(p.label)}</button>`
        )
        .join("");

      const tierOptions = MODEL_D.tiers
        .map(
          (t) =>
            `<option value="${esc(t.id)}" ${t.id === state.tier ? "selected" : ""}>${esc(t.name)} (${esc(t.price_label)}${t.overage_discount_pct ? ` · ${t.overage_discount_pct}% off overage` : ""})</option>`
        )
        .join("");

      const itemRows = bill.items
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

      const tcoBars = tco.rows
        .map((row) => {
          const dispUsd = row.cls === "is-acto" ? bill.total : row.usd;
          const pct = Math.max(2, (dispUsd / maxUsd) * 100).toFixed(1);
          return `<div class="md-tco-row ${row.cls}">
            <div class="md-tco-head">
              <span class="md-tco-name">${esc(row.name)} <small>${esc(row.note)}</small></span>
              <span class="md-tco-val mono">${esc(fmtUsd(dispUsd))}/mo</span>
            </div>
            <div class="md-tco-track"><span class="md-tco-fill" style="width:${pct}%"></span></div>
          </div>`;
        })
        .join("");

      const capWarning = tier.hard_cap && bill.items.some((i) => i.over > 0)
        ? `<div class="md-note"><strong>Free tier is hard-capped:</strong> usage above included limits stops cleanly instead of generating surprise bills. Switch to <strong>Starter $19/mo</strong> for pay-as-you-go headroom.</div>`
        : "";

      rootEl.innerHTML = `
        <div class="md-calc-shell">
          <div class="md-calc-top">
            <div class="seg" role="group" aria-label="Workload presets">${presetButtons}</div>
            <label class="md-tier-pick">
              <span>Selected Plan</span>
              <select id="md-tier-select">${tierOptions}</select>
            </label>
          </div>

          <div class="md-calc-grid">
            <div class="md-inputs">
              <label class="md-field"><span>SQL &amp; API Queries <strong>${esc(state.queriesM.toLocaleString("en-US"))}M / mo</strong></span><input type="range" data-md-field="queriesM" min="0" max="1500" step="1" value="${esc(state.queriesM)}"></label>
              <label class="md-field"><span>OLAP Scan Volume <strong>${esc(state.scanGb.toLocaleString("en-US"))} GB / mo</strong></span><input type="range" data-md-field="scanGb" min="0" max="16000" step="10" value="${esc(state.scanGb)}"></label>
              <label class="md-field"><span>Hot Storage <strong>${esc(state.hotGb.toLocaleString("en-US"))} GB</strong></span><input type="range" data-md-field="hotGb" min="1" max="1500" step="1" value="${esc(state.hotGb)}"></label>
              <label class="md-field"><span>Warm Storage <strong>${esc(state.warmGb.toLocaleString("en-US"))} GB</strong></span><input type="range" data-md-field="warmGb" min="0" max="3000" step="5" value="${esc(state.warmGb)}"></label>
              <label class="md-field"><span>Archive Storage <strong>${esc(state.archiveGb.toLocaleString("en-US"))} GB</strong></span><input type="range" data-md-field="archiveGb" min="0" max="5000" step="10" value="${esc(state.archiveGb)}"></label>
              <label class="md-field"><span>External Egress <strong>${esc(state.egressGb.toLocaleString("en-US"))} GB / mo</strong></span><input type="range" data-md-field="egressGb" min="0" max="8000" step="10" value="${esc(state.egressGb)}"></label>
              <label class="md-field"><span>BI Viewers (always $0/seat) <strong>${esc(state.viewers.toLocaleString("en-US"))} viewers</strong></span><input type="range" data-md-field="viewers" min="1" max="5000" step="10" value="${esc(state.viewers)}"></label>
              <label class="md-field"><span>PPTX Deck Exports <strong>${esc(state.pptx.toLocaleString("en-US"))} decks / mo</strong></span><input type="range" data-md-field="pptx" min="0" max="1500" step="5" value="${esc(state.pptx)}"></label>
              <label class="md-field"><span>Optional GPU Compute <strong>${esc(state.gpuHrs.toLocaleString("en-US"))} hrs / mo</strong></span><input type="range" data-md-field="gpuHrs" min="0" max="100" step="1" value="${esc(state.gpuHrs)}"></label>
            </div>

            <div class="md-summary">
              <div class="md-total-box">
                <div class="md-total-k">Exact Monthly Estimate (${esc(tier.name)})</div>
                <div class="md-total-v mono">${esc(fmtUsd(bill.total))}<span>/mo</span></div>
                <div class="md-total-sub mono">Base ${esc(fmtUsd(bill.base))} + Usage Overage ${esc(fmtUsd(bill.overageTotal))}${tier.overage_discount_pct ? ` (${tier.overage_discount_pct}% tier discount)` : ""} · BI Viewers (${esc(state.viewers)}): <strong>$0.00</strong></div>
              </div>
              ${capWarning}
              <div class="md-table-wrap">
                <table class="md-tbl">
                  <thead><tr><th>Line Item</th><th>Usage</th><th>Included</th><th>Overage</th><th>Charge</th></tr></thead>
                  <tbody>${itemRows}</tbody>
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
              <span class="md-tco-scope">${esc(tco.label)}</span>
            </div>
            <div class="md-tco-bars">${tcoBars}</div>
            <p class="md-tco-disclaimer">Illustrative 2026 published list rates (non-contractual estimates). <strong>Honest DIY note:</strong> raw bare-metal compute can cost less on cash spend if you already manage Linux, PostgreSQL, backups, TLS, and dashboards yourself. Note: the legacy full-stack 100K-user B2B SaaS calculator preset ($900.32 Vercel + Supabase vs $221.42 Actobase) models Multi-AZ HA + 1.5 TB egress separately from the Growth SaaS baseline above.</p>
          </div>
        </div>
      `;

      rootEl.querySelectorAll("[data-md-preset]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const p = PRESETS[btn.getAttribute("data-md-preset")];
          if (p) {
            state = { ...p };
            activeProfile = p.profile;
            render();
          }
        });
      });
      const sel = rootEl.querySelector("#md-tier-select");
      if (sel) {
        sel.addEventListener("change", () => {
          state.tier = sel.value;
          render();
        });
      }
      rootEl.querySelectorAll("[data-md-field]").forEach((inp) => {
        inp.addEventListener("input", () => {
          const k = inp.getAttribute("data-md-field");
          state[k] = Number(inp.value);
          render();
        });
      });
    }

    render();
    // Refresh metadata asynchronously if site/data/model_d_pricing.json is present (exact parity => 0px shift)
    fetch("/data/model_d_pricing.json", { cache: "no-cache" }).catch(() => null);
  }

  window.ActobaseModelDCalc = { mount, MODEL_D, computeBill };
})();
