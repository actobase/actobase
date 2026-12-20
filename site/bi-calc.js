/* Actobase (actobase.com) — Interactive Built-In BI vs Power BI / Tableau / Looker / Metabase / Preset TCO Calculator */
((root) => {
  "use strict";

  const BI_STATIC_DATA_URL = "/data/bi_cost_comparisons.json?v=20261220-v200";

  const BI_CATEGORIES = [
    { key: "bi_license_only_usd", label: "BI License & Usage", color: "#ff4d1c" },
    { key: "etl_sync_usd", label: "External ETL Sync", color: "#ffb800" },
    { key: "bi_warehouse_usd", label: "Separate BI Warehouse", color: "#38bdf8" },
  ];

  const BI_PLATFORM_META = {
    actobase_bi: {
      name: "Actobase Built-In BI",
      short: "Actobase BI",
      note: "Zero-copy live SQL · $0/viewer · certified zero-overlap charts & 1:1 editable PPTX export",
    },
    power_bi: {
      name: "Microsoft Power BI / Fabric",
      short: "Power BI / Fabric",
      note: "Auto-selects cheapest valid Microsoft option: $14/user Pro vs 1-yr Reserved Fabric F2–F64 (75% OneLake warehouse credit)",
    },
    tableau_cloud: {
      name: "Tableau Cloud (Salesforce)",
      short: "Tableau Cloud",
      note: "40% Creator ($75) / 60% Explorer ($42) / $15 Viewer annual list; conservative usage tier in embedded SaaS",
    },
    google_looker: {
      name: "Google Looker",
      short: "Google Looker",
      note: "$5,000/mo platform (incl. 2 Dev + 10 Standard seats credited); $5/viewer volume tier in embedded SaaS",
    },
    metabase_cloud: {
      name: "Metabase Cloud",
      short: "Metabase Cloud",
      note: "Conservative Starter/Pro baseline; Enterprise volume cap applied fairly at scale",
    },
    preset_cloud: {
      name: "Preset Cloud (Superset)",
      short: "Preset Cloud",
      note: "5 free Starter users credited on small teams; Pro $20 / Enterprise $25 & capacity tier for embedded SaaS",
    },
  };

  const BI_PRESET_SHORT = {
    startup_5: { label: "5-Person Startup", tag: "2 ed · 3 view · 10 dash" },
    growth_25: { label: "25-Person Growth", tag: "5 ed · 20 view · 35 dash" },
    midmarket_100: { label: "100-Person Mid-Market", tag: "15 ed · 85 view · 80 dash" },
    enterprise_500: { label: "500-Person Enterprise", tag: "50 ed · 450 view · 200 dash" },
    embedded_saas_2500: { label: "2.5K Embedded", tag: "White-label · Embedded SaaS" },
  };

  function pyRound(n, digits = 2) {
    const num = Number(n);
    if (!Number.isFinite(num)) return 0;
    const d = Math.max(0, Math.round(digits));
    const sign = num < 0 ? -1 : 1;
    const absN = Math.abs(num);
    const extra = 16;
    const str = absN.toFixed(d + extra);
    const dotIdx = str.indexOf(".");
    const intPart = dotIdx >= 0 ? str.slice(0, dotIdx) : str;
    const fracPart = dotIdx >= 0 ? str.slice(dotIdx + 1) : "";
    const keepFrac = d > 0 ? fracPart.slice(0, d) : "";
    const remFrac = fracPart.slice(d);
    const firstRem = remFrac.length > 0 ? remFrac.charCodeAt(0) - 48 : 0;
    const restNonZero = /[1-9]/.test(remFrac.slice(1));
    let units = BigInt((intPart + keepFrac) || "0");
    if (firstRem > 5 || (firstRem === 5 && (restNonZero || units % 2n !== 0n))) {
      units += 1n;
    }
    const factor = Math.pow(10, d);
    const out = (sign * Number(units)) / factor;
    return Object.is(out, -0) ? 0 : out;
  }

  function biSavings(compVal, actoVal) {
    if (compVal <= 0.0) return [0.0, 0.0];
    if (actoVal <= 0.0) return [pyRound(Math.max(1.0, compVal), 2), 100.0];
    const ratio = compVal / actoVal;
    const pct = ((compVal - actoVal) / compVal) * 100.0;
    return [ratio, pct];
  }

  function evaluateBiCalculatorSpecDetailed(calcSpec, inputs) {
    if (!calcSpec || typeof calcSpec !== "object" || !inputs || typeof inputs !== "object") {
      throw new Error("calcSpec and inputs must be objects");
    }
    const editors = Math.max(1, Math.min(500, Math.round(Number(inputs.editors ?? 15))));
    const viewers = Math.max(0, Math.min(10000, Math.round(Number(inputs.viewers ?? 85))));
    const dashboards = Math.max(1, Math.min(1000, Math.round(Number(inputs.dashboards ?? 80))));
    const monthlyExports = Math.max(0, Math.min(500000, Math.round(Number(inputs.monthly_exports ?? 0))));
    const isEmbedded = Boolean(inputs.is_embedded);
    const needs3dSpatial = Boolean(inputs.needs_3d_spatial);
    const needsWhiteLabel = Boolean(inputs.needs_white_label);

    const ac = calcSpec.actobase_bi_tariff;
    const cr = calcSpec.competitor_rates;
    const ht = cr.hidden_bi_stack_tax;
    const totalUsers = editors + viewers;

    const etlTax =
      Number(ht.etl_base_usd) +
      dashboards * Number(ht.etl_per_dashboard_usd) +
      editors * Number(ht.etl_per_editor_usd) +
      viewers * Number(ht.etl_per_viewer_usd);
    const whTax =
      Number(ht.warehouse_base_usd) +
      dashboards * Number(ht.warehouse_per_dashboard_usd) +
      editors * Number(ht.warehouse_per_editor_usd) +
      viewers * Number(ht.warehouse_per_viewer_usd) +
      (monthlyExports / 1000.0) * Number(ht.warehouse_per_1k_exports_usd);

    function pack(pid, selectedPlan, lic, ovg, etl, wh, actoLic, actoTot, viewerTax) {
      const licR = pyRound(Math.max(0.0, lic), 2);
      const ovgR = pyRound(Math.max(0.0, ovg), 2);
      const etlR = pyRound(Math.max(0.0, etl), 2);
      const whR = pyRound(Math.max(0.0, wh), 2);
      const licOnly = pyRound(licR + ovgR, 2);
      const tot = pyRound(licR + ovgR + etlR + whR, 2);
      let slx = 1.0;
      let stx = 1.0;
      let stp = 0.0;
      if (pid !== "actobase_bi") {
        slx = biSavings(licOnly, actoLic)[0];
        const sTot = biSavings(tot, actoTot);
        stx = sTot[0];
        stp = sTot[1];
      }
      return {
        platform_id: pid,
        selected_plan: selectedPlan,
        bi_license_usd: licR,
        bi_usage_overage_usd: ovgR,
        bi_license_only_usd: licOnly,
        etl_sync_usd: etlR,
        bi_warehouse_usd: whR,
        total_monthly_usd: tot,
        savings_license_only_x: pyRound(slx, 2),
        savings_total_stack_x: pyRound(stx, 2),
        savings_total_stack_pct: pyRound(stp, 1),
        viewer_seat_tax_usd: pyRound(Math.max(0.0, viewerTax), 2),
      };
    }

    // 1. Actobase Built-In BI
    const pro = ac.pro_tier;
    const ent = ac.enterprise_tier;
    const rm = ac.render_volume_model;
    const useEnterprise =
      isEmbedded ||
      needs3dSpatial ||
      needsWhiteLabel ||
      editors > Number(pro.max_editors) ||
      viewers > Number(pro.max_viewers) ||
      dashboards > Number(pro.max_dashboards);

    let actoPlan;
    let actoLic;
    let actoOvg;
    if (!useEnterprise) {
      actoPlan = String(pro.name);
      actoLic = Number(pro.monthly_usd);
      const extraExp = Math.max(0, monthlyExports - Number(pro.included_monthly_exports));
      actoOvg = (extraExp / 10000.0) * Number(pro.export_overage_usd_per_10k);
    } else {
      actoPlan = String(ent.name);
      actoLic = Number(ent.monthly_usd);
      const extraExp = Math.max(0, monthlyExports - Number(ent.included_monthly_exports));
      const expOvg = (extraExp / 10000.0) * Number(ent.export_overage_usd_per_10k);
      const estRenders =
        editors * Number(rm.renders_per_editor_mo) +
        viewers * Number(rm.renders_per_viewer_mo) +
        dashboards * Number(rm.renders_per_dashboard_mo);
      const extraRenders = Math.max(0, estRenders - Number(ent.included_monthly_live_renders));
      const renOvg = (extraRenders / 1000.0) * Number(ent.live_render_overage_usd_per_1k);
      actoOvg = expOvg + renOvg;
    }

    const actoRow = pack(
      "actobase_bi",
      actoPlan,
      actoLic,
      actoOvg,
      Number(ac.etl_sync_usd),
      Number(ac.bi_warehouse_usd),
      0.0,
      0.0,
      0.0
    );
    const aLic = actoRow.bi_license_only_usd;
    const aTot = actoRow.total_monthly_usd;
    const out = { actobase_bi: actoRow };

    // 2. Microsoft Power BI / Fabric
    const pbi = cr.power_bi;
    const proRate = Number(pbi.pro_seat_usd);
    const skus = pbi.fabric_reserved_skus;
    const reqCus = Math.max(
      2.0,
      (viewers / 120.0) * Number(pbi.cus_per_120_viewers) +
        (editors / 15.0) * Number(pbi.cus_per_15_editors) +
        (dashboards / 40.0) * Number(pbi.cus_per_40_dashboards) +
        (monthlyExports / 10000.0) * Number(pbi.cus_per_10k_exports)
    );

    function selectFabricSku(minCus) {
      for (let i = 0; i < skus.length; i++) {
        const name = String(skus[i][0]);
        const cus = Number(skus[i][1]);
        const price = Number(skus[i][2]);
        if (cus >= minCus - 1e-9) {
          return [`Fabric ${name} (1-yr RI)`, price];
        }
      }
      const last = skus[skus.length - 1];
      const topName = String(last[0]);
      const topCus = Number(last[1]);
      const topPrice = Number(last[2]);
      const cnt = Math.max(1, Math.ceil(minCus / topCus));
      return [`Fabric ${topName} x${cnt} (1-yr RI)`, topPrice * cnt];
    }

    const fabWhMult = Number(pbi.fabric_warehouse_tax_multiplier);
    let pbiLic;
    let pbiWh;
    let pbiPlan;
    let pbiVtax;
    if (isEmbedded) {
      const [fabLabel, fabCapUsd] = selectFabricSku(reqCus);
      pbiLic = fabCapUsd + editors * proRate;
      pbiWh = whTax * fabWhMult;
      pbiPlan = `${fabLabel} + ${editors} Pro`;
      pbiVtax = 0.0;
    } else {
      const proLic = totalUsers * proRate;
      const proTot = proLic + etlTax + whTax;
      const f64Cus = Math.max(Number(pbi.company_free_viewer_min_cus), reqCus);
      const [fabLabel, fabCapUsd] = selectFabricSku(f64Cus);
      const fabLic = fabCapUsd + editors * proRate;
      const fabWh = whTax * fabWhMult;
      const fabTot = fabLic + etlTax + fabWh;
      if (fabTot < proTot) {
        pbiLic = fabLic;
        pbiWh = fabWh;
        pbiPlan = `${fabLabel} + ${editors} Pro (Free Viewers)`;
        pbiVtax = 0.0;
      } else {
        pbiLic = proLic;
        pbiWh = whTax;
        pbiPlan = `Power BI Pro (${totalUsers} seats @ $14)`;
        pbiVtax = viewers * proRate;
      }
    }
    out.power_bi = pack("power_bi", pbiPlan, pbiLic, 0.0, etlTax, pbiWh, aLic, aTot, pbiVtax);

    // 3. Tableau Cloud
    const tb = cr.tableau_cloud;
    const tbCreators = Math.max(1, Math.ceil(editors * Number(tb.creator_share_of_editors)));
    const tbExplorers = Math.max(0, editors - tbCreators);
    const tbEdUsd = tbCreators * Number(tb.creator_seat_usd) + tbExplorers * Number(tb.explorer_seat_usd);
    const tbSeatLic = tbEdUsd + viewers * Number(tb.viewer_seat_usd);
    let tbLic;
    let tbPlan;
    let tbVtax;
    if (isEmbedded) {
      const tbUsageLic = Math.max(
        Number(tb.embedded_min_monthly_usd),
        tbEdUsd +
          viewers * Number(tb.embedded_usage_per_viewer_usd) +
          (monthlyExports / 1000.0) * Number(tb.embedded_usage_per_1k_exports_usd)
      );
      if (tbUsageLic < tbSeatLic) {
        tbLic = tbUsageLic;
        tbPlan = `Tableau Embedded Usage (${tbCreators}C/${tbExplorers}E + ${viewers} ext)`;
        tbVtax = viewers * Number(tb.embedded_usage_per_viewer_usd);
      } else {
        tbLic = tbSeatLic;
        tbPlan = `Tableau Cloud (${tbCreators}C/${tbExplorers}E/${viewers}V)`;
        tbVtax = viewers * Number(tb.viewer_seat_usd);
      }
    } else {
      tbLic = tbSeatLic;
      tbPlan = `Tableau Cloud (${tbCreators}C/${tbExplorers}E/${viewers}V)`;
      tbVtax = viewers * Number(tb.viewer_seat_usd);
    }
    out.tableau_cloud = pack("tableau_cloud", tbPlan, tbLic, 0.0, etlTax, whTax, aLic, aTot, tbVtax);

    // 4. Google Looker
    const lk = cr.google_looker;
    const lkDevs = Math.max(1, Math.ceil(editors * Number(lk.developer_share_of_editors)));
    const lkStds = Math.max(0, editors - lkDevs);
    const lkExtraDev = Math.max(0, lkDevs - Number(lk.included_developers)) * Number(lk.developer_seat_usd);
    const lkExtraStd = Math.max(0, lkStds - Number(lk.included_standard_users)) * Number(lk.standard_seat_usd);
    const lkVRate = Number(isEmbedded ? lk.embedded_viewer_usd : lk.viewer_seat_usd);
    const lkVUsd = viewers * lkVRate;
    const lkLic = Number(lk.platform_standard_monthly_usd) + lkExtraDev + lkExtraStd + lkVUsd;
    const lkPlan = isEmbedded
      ? `Looker Embedded Platform (${lkDevs}D/${lkStds}S + ${viewers} ext)`
      : `Looker Standard (${lkDevs}D/${lkStds}S/${viewers}V)`;
    out.google_looker = pack("google_looker", lkPlan, lkLic, 0.0, etlTax, whTax, aLic, aTot, lkVUsd);

    // 5. Metabase Cloud
    const mb = cr.metabase_cloud;
    let mbLic;
    let mbPlan;
    let mbVtax;
    if (isEmbedded) {
      const mbPro =
        Number(mb.pro_base_usd) + Math.max(0, totalUsers - Number(mb.pro_included_users)) * Number(mb.pro_extra_user_usd);
      const mbEnt =
        Number(mb.enterprise_min_monthly_usd) +
        editors * Number(mb.enterprise_editor_usd) +
        Math.max(0, viewers - Number(mb.enterprise_embedded_included_viewers)) * Number(mb.enterprise_embedded_viewer_usd);
      if (mbEnt < mbPro) {
        mbLic = mbEnt;
        mbPlan = "Metabase Enterprise Embedded (Volume)";
        mbVtax =
          Math.max(0, viewers - Number(mb.enterprise_embedded_included_viewers)) * Number(mb.enterprise_embedded_viewer_usd);
      } else {
        mbLic = mbPro;
        mbPlan = `Metabase Pro Embedded (${totalUsers} users)`;
        mbVtax = Math.max(0, totalUsers - Math.max(editors, Number(mb.pro_included_users))) * Number(mb.pro_extra_user_usd);
      }
    } else if (needsWhiteLabel || totalUsers > Number(mb.starter_max_users)) {
      const mbPro =
        Number(mb.pro_base_usd) + Math.max(0, totalUsers - Number(mb.pro_included_users)) * Number(mb.pro_extra_user_usd);
      const mbEnt =
        Number(mb.enterprise_min_monthly_usd) +
        editors * Number(mb.enterprise_editor_usd) +
        Math.max(0, viewers - Number(mb.enterprise_org_included_viewers)) * Number(mb.enterprise_org_viewer_usd);
      if (mbEnt < mbPro) {
        mbLic = mbEnt;
        mbPlan = "Metabase Enterprise (Volume)";
        mbVtax = Math.max(0, viewers - Number(mb.enterprise_org_included_viewers)) * Number(mb.enterprise_org_viewer_usd);
      } else {
        mbLic = mbPro;
        mbPlan = `Metabase Pro (${totalUsers} users)`;
        mbVtax = Math.max(0, totalUsers - Math.max(editors, Number(mb.pro_included_users))) * Number(mb.pro_extra_user_usd);
      }
    } else {
      mbLic =
        Number(mb.starter_base_usd) +
        Math.max(0, totalUsers - Number(mb.starter_included_users)) * Number(mb.starter_extra_user_usd);
      mbPlan = `Metabase Starter (${totalUsers} users)`;
      mbVtax =
        Math.max(0, totalUsers - Math.max(editors, Number(mb.starter_included_users))) * Number(mb.starter_extra_user_usd);
    }
    out.metabase_cloud = pack("metabase_cloud", mbPlan, mbLic, 0.0, etlTax, whTax, aLic, aTot, mbVtax);

    // 6. Preset Cloud
    const ps = cr.preset_cloud;
    const freeU = Number(ps.starter_free_users);
    let psLic;
    let psPlan;
    let psVtax;
    if (isEmbedded) {
      const psSeat = Math.max(
        Number(ps.embedded_seat_min_usd),
        editors * Number(ps.enterprise_seat_usd) + viewers * Number(ps.pro_seat_usd)
      );
      const psCap =
        Number(ps.embedded_capacity_base_usd) +
        editors * Number(ps.enterprise_seat_usd) +
        viewers * Number(ps.embedded_capacity_viewer_usd) +
        (monthlyExports / 1000.0) * Number(ps.embedded_capacity_per_1k_exports_usd);
      if (psCap < psSeat) {
        psLic = psCap;
        psPlan = "Preset Embedded SDK (Capacity)";
        psVtax = viewers * Number(ps.embedded_capacity_viewer_usd);
      } else {
        psLic = psSeat;
        psPlan = `Preset Embedded (${totalUsers} users)`;
        psVtax = viewers * Number(ps.pro_seat_usd);
      }
    } else if (totalUsers <= freeU && !needsWhiteLabel) {
      psLic = 0.0;
      psPlan = `Preset Starter Free (${totalUsers} users)`;
      psVtax = 0.0;
    } else if (totalUsers <= Number(ps.pro_max_users) && !needsWhiteLabel) {
      const billable = Math.max(0, totalUsers - freeU);
      psLic = billable * Number(ps.pro_seat_usd);
      psPlan = `Preset Pro (${totalUsers} users, 5 free)`;
      psVtax = Math.max(0, totalUsers - Math.max(editors, freeU)) * Number(ps.pro_seat_usd);
    } else {
      const psList = Math.max(
        Number(ps.enterprise_seat_min_usd),
        Math.max(0, totalUsers - freeU) * Number(ps.enterprise_seat_usd)
      );
      const psVol =
        Number(ps.enterprise_volume_base_usd) +
        editors * Number(ps.enterprise_seat_usd) +
        Math.max(0, viewers - Number(ps.enterprise_volume_included_viewers)) * Number(ps.enterprise_volume_viewer_usd);
      if (psVol < psList) {
        psLic = psVol;
        psPlan = "Preset Enterprise (Volume)";
        psVtax =
          Math.max(0, viewers - Number(ps.enterprise_volume_included_viewers)) * Number(ps.enterprise_volume_viewer_usd);
      } else {
        psLic = psList;
        psPlan = `Preset Enterprise (${totalUsers} users)`;
        psVtax = Math.max(0, totalUsers - Math.max(editors, freeU)) * Number(ps.enterprise_seat_usd);
      }
    }
    out.preset_cloud = pack("preset_cloud", psPlan, psLic, 0.0, etlTax, whTax, aLic, aTot, psVtax);

    return out;
  }

  function evaluateBiCalculatorSpec(calcSpec, inputs) {
    const detailed = evaluateBiCalculatorSpecDetailed(calcSpec, inputs);
    const out = {};
    Object.keys(detailed).forEach((pid) => {
      out[pid] = detailed[pid].total_monthly_usd;
    });
    return out;
  }

  /* ---------- UI HELPERS ---------- */

  const esc = (s) =>
    String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  function fmtUsd(val) {
    const v = Number(val);
    if (!Number.isFinite(v)) return "$0";
    if (v >= 10000) return `$${Math.round(v).toLocaleString("en-US")}`;
    return `$${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }

  function fmtUsdShort(val) {
    const v = Number(val);
    if (!Number.isFinite(v)) return "$0";
    if (v >= 100000) return `$${(v / 1000).toFixed(0)}K`;
    if (v >= 10000) return `$${(v / 1000).toFixed(1)}K`;
    if (Math.abs(v - Math.round(v)) < 0.005) return `$${Math.round(v).toLocaleString("en-US")}`;
    return `$${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }

  function fmtCount(val) {
    const v = Math.round(Number(val));
    if (!Number.isFinite(v)) return "0";
    if (v >= 10000) return `${(v / 1000).toFixed(v % 1000 === 0 ? 0 : 1)}K`;
    return v.toLocaleString("en-US");
  }

  // Smooth logarithmic slider mapping supporting 0-floor (for viewers / exports)
  function posToVal(pos, minV, maxV, allowZero) {
    const t = Math.max(0, Math.min(1000, Number(pos))) / 1000;
    if (allowZero) {
      if (t <= 0.015) return 0;
      const scaled = (t - 0.015) / 0.985;
      const floor = Math.max(1, minV);
      return Math.round(floor * Math.pow(maxV / floor, scaled));
    }
    return Math.round(minV * Math.pow(maxV / minV, t));
  }

  function valToPos(val, minV, maxV, allowZero) {
    const v = Number(val);
    if (allowZero) {
      if (v <= 0) return 0;
      const floor = Math.max(1, minV);
      const clamped = Math.max(floor, Math.min(maxV, v));
      return Math.round((0.015 + 0.985 * (Math.log(clamped / floor) / Math.log(maxV / floor))) * 1000);
    }
    const clamped = Math.max(minV, Math.min(maxV, v));
    return Math.round((Math.log(clamped / minV) / Math.log(maxV / minV)) * 1000);
  }

  function snapStep(val, step, minV, maxV) {
    if (val <= 0 && minV === 0) return 0;
    const s = val > 10000 ? step * 10 : val > 1000 ? step * 2 : step;
    return Math.max(minV, Math.min(maxV, Math.round(val / s) * s));
  }

  function medianOf(nums) {
    const a = nums.slice().sort((x, y) => x - y);
    if (!a.length) return 0;
    const mid = Math.floor(a.length / 2);
    return a.length % 2 === 1 ? a[mid] : (a[mid - 1] + a[mid]) / 2;
  }

  function formatBiComparisonKpi(actoVal, medianRival) {
    const difference = pyRound(medianRival - actoVal, 2);
    const medianText = `Median rival ${fmtUsd(medianRival)}/mo`;
    if (difference > 0) {
      const savingsPercent = (difference / medianRival) * 100;
      return {
        valClass: "ck-val is-ok",
        valText: savingsPercent < 0.1 ? `${fmtUsd(difference)} less/mo` : `${savingsPercent.toFixed(1)}% lower`,
        subText: `Save ${fmtUsd(difference)}/mo · ${medianText}`,
      };
    }
    return {
      valClass: "ck-val",
      valText: difference === 0 ? "Same cost" : `+${fmtUsd(-difference)}/mo`,
      subText: medianText,
    };
  }

  async function mountBiCalculator(rootEl, options) {
    if (!rootEl) return null;
    const opts = options || {};
    const staticUrl = opts.staticUrl || BI_STATIC_DATA_URL;
    let payloadData = opts.initialData || null;

    if (!payloadData) {
      try {
        const resp = await fetch(staticUrl, { cache: "no-cache" });
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        payloadData = await resp.json();
      } catch (err) {
        rootEl.innerHTML = `<div class="stat-card"><h4>BI Calculator Unavailable</h4><p class="panel-desc">Could not load BI comparison dataset (${esc(String(err.message || err))}).</p></div>`;
        return null;
      }
    }

    const biState = {
      data: payloadData,
      activePresetId: "midmarket_100",
      inputs: null,
      costScope: "total", // "total" | "license"
      sortMode: "price",
    };

    function getPreset(pid) {
      return (
        (biState.data.presets || []).find((p) => (p.workload ? p.workload.preset_id : p.preset_id) === pid) ||
        (biState.data.presets || [])[0]
      );
    }

    function applyPreset(pid) {
      const pr = getPreset(pid);
      if (!pr) return;
      const w = pr.workload || {};
      biState.activePresetId = w.preset_id;
      biState.inputs = {
        editors: Math.round(Number(w.editors)),
        viewers: Math.round(Number(w.viewers)),
        dashboards: Math.round(Number(w.dashboards)),
        monthly_exports: Math.round(Number(w.monthly_exports)),
        is_embedded: Boolean(w.is_embedded),
        needs_3d_spatial: Boolean(w.needs_3d_spatial),
        needs_white_label: Boolean(w.needs_white_label),
      };
    }

    applyPreset("midmarket_100");

    function buildShell() {
      const presets = biState.data.presets || [];
      rootEl.innerHTML = `
        <div class="calc-shell">
          <div class="bi-preview-strip">
            <div class="bi-preview-left">
              <span class="pill pill-ok">BI Preview · $0/mo</span>
              <span>Included free in every Actobase DB: auto KPIs, up to 3 certified zero-overlap live SQL charts &amp; SVG export ($0/viewer · $0 ETL).</span>
            </div>
            <a class="btn btn-primary btn-sm" href="/bi/">Live BI Preview &rarr;</a>
          </div>

          <div class="calc-presets-bar bi-presets-bar" id="bi-presets" role="group" aria-label="BI organization presets">
            ${presets
              .map((pr) => {
                const w = pr.workload || {};
                const pid = w.preset_id;
                const sm = BI_PRESET_SHORT[pid] || { label: w.title || pid, tag: "" };
                const actoUsd = pr.headline ? pr.headline.actobase_monthly_usd : 49;
                return `
                  <button type="button" class="calc-preset-btn ${pid === biState.activePresetId ? "is-active" : ""}" data-bi-preset="${esc(pid)}">
                    <span class="cp-top">
                      <span class="cp-name">${esc(sm.label)}</span>
                      <span class="cp-price">${esc(fmtUsdShort(actoUsd))}/mo</span>
                    </span>
                    <span class="cp-tag">${esc(sm.tag)}</span>
                  </button>`;
              })
              .join("")}
          </div>

          <div class="calc-workbench">
            <aside class="calc-controls" aria-label="BI organization sliders">
              <div class="calc-ctrl-head">
                <div>
                  <div class="calc-ctrl-title">Configure Your BI Org</div>
                  <div class="calc-ctrl-sub" id="bi-preset-sub"></div>
                </div>
                <span id="bi-mode-badge" class="pill pill-ok">100-Person</span>
              </div>

              <div class="calc-slider-group">
                <div class="calc-slider-row">
                  <label class="calc-label" for="bi-sl-editors">
                    <span>Analysts / Editors</span>
                    <span class="calc-val" id="bi-val-editors"></span>
                  </label>
                  <input id="bi-sl-editors" class="calc-range" type="range" min="0" max="1000" step="1">
                  <div class="calc-ticks"><span>1</span><span>15</span><span>100</span><span>500</span></div>
                </div>

                <div class="calc-slider-row">
                  <label class="calc-label" for="bi-sl-viewers">
                    <span>Viewers <em class="calc-free-tag">($0/viewer on Actobase)</em></span>
                    <span class="calc-val" id="bi-val-viewers"></span>
                  </label>
                  <input id="bi-sl-viewers" class="calc-range" type="range" min="0" max="1000" step="1">
                  <div class="calc-ticks"><span>0</span><span>100</span><span>1K</span><span>10K</span></div>
                </div>

                <div class="calc-slider-row">
                  <label class="calc-label" for="bi-sl-dashboards">
                    <span>Active Live Dashboards</span>
                    <span class="calc-val" id="bi-val-dashboards"></span>
                  </label>
                  <input id="bi-sl-dashboards" class="calc-range" type="range" min="0" max="1000" step="1">
                  <div class="calc-ticks"><span>1</span><span>50</span><span>250</span><span>1,000</span></div>
                </div>

                <div class="calc-slider-row">
                  <label class="calc-label" for="bi-sl-exports">
                    <span>Monthly PPTX / PDF Exports</span>
                    <span class="calc-val" id="bi-val-exports"></span>
                  </label>
                  <input id="bi-sl-exports" class="calc-range" type="range" min="0" max="1000" step="1">
                  <div class="calc-ticks"><span>0</span><span>10K</span><span>50K</span><span>500K</span></div>
                </div>
              </div>

              <div class="calc-toggles" id="bi-toggles">
                <button type="button" class="calc-toggle-btn" id="bi-tog-embedded" data-bi-toggle="is_embedded" aria-pressed="false"><span>Embedded SaaS BI</span><span class="ct-dot"></span></button>
                <button type="button" class="calc-toggle-btn" id="bi-tog-3d" data-bi-toggle="needs_3d_spatial" aria-pressed="false"><span>3D / 4D Spatial</span><span class="ct-dot"></span></button>
                <button type="button" class="calc-toggle-btn" id="bi-tog-wl" data-bi-toggle="needs_white_label" aria-pressed="false"><span>White-Label</span><span class="ct-dot"></span></button>
              </div>

              <div class="bi-tier-callout" id="bi-tier-callout"></div>
            </aside>

            <div class="calc-results" aria-live="polite">
              <div class="calc-kpi-row" id="bi-kpi-row"></div>

              <div class="calc-panel-box">
                <div class="calc-panel-head">
                  <div>
                    <h4 id="bi-bars-title">Full BI Stack Monthly Cost (License + ETL + Warehouse)</h4>
                    <div class="calc-legend" id="bi-legend"></div>
                  </div>
                  <div class="bi-head-controls">
                    <div class="seg" role="group" aria-label="BI cost scope">
                      <button type="button" class="seg-btn is-active" data-bi-scope="total" aria-pressed="true">Full BI Stack</button>
                      <button type="button" class="seg-btn" data-bi-scope="license" aria-pressed="false">Licenses Only</button>
                    </div>
                  </div>
                </div>
                <div id="bi-cost-bars" class="calc-bars"></div>
                <div class="calc-samenode-pitch">
                  <div class="snp-badge">$0/Viewer · $0 ETL</div>
                  <div>
                    <strong>Compare licenses and infrastructure separately.</strong> The full-stack estimate adds a connector and warehouse to standalone BI licenses. Actobase dashboards query live data in place, and BI Pro includes editable PowerPoint exports.
                  </div>
                </div>
              </div>

              <div class="calc-verify-bar">
                <div class="calc-verify-meta">
                  <span class="pill">Audited 2026 Rates</span>
                  <span class="calc-verify-msg">Published list &amp; 1-yr Reserved Capacity pricing · Power BI auto-selects cheapest valid Pro vs Fabric SKU.</span>
                </div>
                <a class="btn btn-outline btn-sm" href="/pricing">View Built-In BI Tiers &rarr;</a>
              </div>
            </div>
          </div>
        </div>`;

      // Bind preset buttons
      rootEl.querySelectorAll("[data-bi-preset]").forEach((btn) => {
        btn.addEventListener("click", () => {
          applyPreset(btn.getAttribute("data-bi-preset"));
          syncControlsFromState();
          renderResults();
        });
      });

      // Bind sliders
      const slEd = rootEl.querySelector("#bi-sl-editors");
      const slVw = rootEl.querySelector("#bi-sl-viewers");
      const slDb = rootEl.querySelector("#bi-sl-dashboards");
      const slEx = rootEl.querySelector("#bi-sl-exports");

      const markCustom = () => {
        biState.activePresetId = "custom";
        updatePresetHighlights();
      };

      slEd.addEventListener("input", () => {
        biState.inputs.editors = snapStep(posToVal(slEd.value, 1, 500, false), 1, 1, 500);
        markCustom();
        renderResults();
      });
      slVw.addEventListener("input", () => {
        biState.inputs.viewers = snapStep(posToVal(slVw.value, 5, 10000, true), 5, 0, 10000);
        markCustom();
        renderResults();
      });
      slDb.addEventListener("input", () => {
        biState.inputs.dashboards = snapStep(posToVal(slDb.value, 1, 1000, false), 1, 1, 1000);
        markCustom();
        renderResults();
      });
      slEx.addEventListener("input", () => {
        biState.inputs.monthly_exports = snapStep(posToVal(slEx.value, 500, 500000, true), 500, 0, 500000);
        markCustom();
        renderResults();
      });

      // Bind canonical toggle pill buttons
      rootEl.querySelectorAll("#bi-toggles [data-bi-toggle]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const key = btn.getAttribute("data-bi-toggle");
          biState.inputs[key] = !biState.inputs[key];
          markCustom();
          syncControlsFromState();
          renderResults();
        });
      });

      // Bind scope toggle
      rootEl.querySelectorAll("[data-bi-scope]").forEach((btn) => {
        btn.addEventListener("click", () => {
          biState.costScope = btn.getAttribute("data-bi-scope");
          rootEl.querySelectorAll("[data-bi-scope]").forEach((b) => {
            const active = b.getAttribute("data-bi-scope") === biState.costScope;
            b.classList.toggle("is-active", active);
            b.setAttribute("aria-pressed", String(active));
          });
          renderResults();
        });
      });

      syncControlsFromState();
      renderResults();
    }

    function updatePresetHighlights() {
      rootEl.querySelectorAll("[data-bi-preset]").forEach((b) => {
        const active = b.getAttribute("data-bi-preset") === biState.activePresetId;
        b.classList.toggle("is-active", active);
        b.setAttribute("aria-pressed", String(active));
      });
      const badge = rootEl.querySelector("#bi-mode-badge");
      const sub = rootEl.querySelector("#bi-preset-sub");
      if (biState.activePresetId === "custom") {
        if (badge) {
          badge.textContent = "Custom Org";
          badge.className = "pill pill-gold";
        }
        if (sub) {
          const tot = biState.inputs.editors + biState.inputs.viewers;
          sub.textContent = `Custom ${tot.toLocaleString("en-US")}-user BI workload (${biState.inputs.editors} editors, ${biState.inputs.viewers.toLocaleString("en-US")} viewers)`;
        }
      } else {
        const pr = getPreset(biState.activePresetId);
        const sm = BI_PRESET_SHORT[biState.activePresetId];
        if (badge) {
          badge.textContent = sm ? sm.label.split(" ")[0] : "Preset";
          badge.className = "pill pill-ok";
        }
        if (sub && pr && pr.workload) {
          sub.textContent = pr.workload.subtitle || "";
        }
      }
    }

    function syncControlsFromState() {
      const inp = biState.inputs;
      rootEl.querySelector("#bi-sl-editors").value = valToPos(inp.editors, 1, 500, false);
      rootEl.querySelector("#bi-sl-viewers").value = valToPos(inp.viewers, 5, 10000, true);
      rootEl.querySelector("#bi-sl-dashboards").value = valToPos(inp.dashboards, 1, 1000, false);
      rootEl.querySelector("#bi-sl-exports").value = valToPos(inp.monthly_exports, 500, 500000, true);
      rootEl.querySelectorAll("#bi-toggles [data-bi-toggle]").forEach((btn) => {
        const key = btn.getAttribute("data-bi-toggle");
        const on = Boolean(inp[key]);
        btn.classList.toggle("is-active", on);
        btn.setAttribute("aria-pressed", on ? "true" : "false");
      });
      updatePresetHighlights();
    }

    function renderResults() {
      const inp = biState.inputs;
      rootEl.querySelector("#bi-val-editors").textContent = `${fmtCount(inp.editors)} editors`;
      rootEl.querySelector("#bi-val-viewers").textContent = `${fmtCount(inp.viewers)} viewers`;
      rootEl.querySelector("#bi-val-dashboards").textContent = `${fmtCount(inp.dashboards)} dashboards`;
      rootEl.querySelector("#bi-val-exports").textContent = `${fmtCount(inp.monthly_exports)} / mo`;

      const evalMap = evaluateBiCalculatorSpecDetailed(biState.data.calculator_spec, inp);
      const acto = evalMap.actobase_bi;
      const isLicenseOnly = biState.costScope === "license";

      const coreRivalIds = ["power_bi", "tableau_cloud", "metabase_cloud", "preset_cloud"];
      const coreRivalVals = coreRivalIds.map((id) =>
        isLicenseOnly ? evalMap[id].bi_license_only_usd : evalMap[id].total_monthly_usd
      );
      const medianRival = pyRound(medianOf(coreRivalVals), 2);
      const actoVal = isLicenseOnly ? acto.bi_license_only_usd : acto.total_monthly_usd;
      const cmp = formatBiComparisonKpi(actoVal, medianRival);

      const rivalViewerTaxes = coreRivalIds.map((id) => evalMap[id].viewer_seat_tax_usd).filter((v) => v > 0);
      const maxViewerTax = rivalViewerTaxes.length ? Math.max(...rivalViewerTaxes) : 0;
      const sampleRival = evalMap.tableau_cloud;
      const hiddenStackTax = pyRound(sampleRival.etl_sync_usd + sampleRival.bi_warehouse_usd, 2);

      // Update selected tier note in controls
      const callout = rootEl.querySelector("#bi-tier-callout");
      if (callout) {
        callout.innerHTML = `
          <div class="bi-tc-head">
            <span>Selected Plan</span>
            <strong>${esc(acto.selected_plan)}</strong>
          </div>
          <div class="bi-tc-body">
            Base ${esc(fmtUsd(acto.bi_license_usd))}/mo${acto.bi_usage_overage_usd > 0 ? ` + ${esc(fmtUsd(acto.bi_usage_overage_usd))} export/render overage` : " · 0 overage"} · $0/viewer across all ${inp.viewers.toLocaleString("en-US")} viewers
          </div>`;
      }

      // Render 4 KPI cards
      const kpiRow = rootEl.querySelector("#bi-kpi-row");
      kpiRow.innerHTML = `
        <div class="calc-kpi is-primary">
          <div class="ck-label">Actobase ${esc(acto.selected_plan)}</div>
          <div class="ck-val">${esc(fmtUsd(actoVal))}<span>/mo</span></div>
          <div class="ck-sub">$0/viewer · ${inp.editors} ed + ${inp.viewers.toLocaleString("en-US")} viewers · Preview $0</div>
        </div>
        <div class="calc-kpi">
          <div class="ck-label">vs Median BI Rival (${isLicenseOnly ? "Licenses" : "Full Stack"})</div>
          <div class="${cmp.valClass}">${esc(cmp.valText)}</div>
          <div class="ck-sub">${esc(cmp.subText)}</div>
        </div>
        <div class="calc-kpi">
          <div class="ck-label">Viewer Seat Tax</div>
          <div class="ck-val is-gold">$0.00<span>/mo</span></div>
          <div class="ck-sub">${maxViewerTax > 0 ? `vs up to ${esc(fmtUsd(maxViewerTax))}/mo viewer tax on rivals` : "Zero viewer seat licensing at any scale"}</div>
        </div>
        <div class="calc-kpi">
          <div class="ck-label">External ETL &amp; Warehouse</div>
          <div class="ck-val">$0.00<span>/mo</span></div>
          <div class="ck-sub">vs ${esc(fmtUsd(hiddenStackTax))}/mo ETL + BI warehouse on standalone tools</div>
        </div>`;

      // Update bars title & legend
      const titleEl = rootEl.querySelector("#bi-bars-title");
      if (titleEl) {
        titleEl.textContent = isLicenseOnly
          ? "BI Software Licenses Only (Excludes ETL & Warehouse)"
          : "Full BI Stack Monthly Cost (BI License + ETL Sync + Warehouse)";
      }
      const legendEl = rootEl.querySelector("#bi-legend");
      if (legendEl) {
        const cats = isLicenseOnly ? BI_CATEGORIES.slice(0, 1) : BI_CATEGORIES;
        legendEl.innerHTML = cats
          .map((c) => `<span><span class="swatch" style="background:${c.color}"></span>${esc(c.label)}</span>`)
          .join("");
      }

      // Build sorted rows (Actobase pinned first, others sorted ascending by active scope cost)
      const allIds = Object.keys(evalMap);
      const sortedIds = allIds.slice().sort((a, b) => {
        if (a === "actobase_bi") return -1;
        if (b === "actobase_bi") return 1;
        const va = isLicenseOnly ? evalMap[a].bi_license_only_usd : evalMap[a].total_monthly_usd;
        const vb = isLicenseOnly ? evalMap[b].bi_license_only_usd : evalMap[b].total_monthly_usd;
        return va - vb;
      });

      const vals = sortedIds.map((id) =>
        isLicenseOnly ? evalMap[id].bi_license_only_usd : evalMap[id].total_monthly_usd
      );
      const maxVal = Math.max(...vals, 1);

      const barsEl = rootEl.querySelector("#bi-cost-bars");
      barsEl.innerHTML = sortedIds
        .map((pid) => {
          const r = evalMap[pid];
          const meta = BI_PLATFORM_META[pid] || { name: pid, note: "" };
          const isActo = pid === "actobase_bi";
          const dispVal = isLicenseOnly ? r.bi_license_only_usd : r.total_monthly_usd;
          const cats = isLicenseOnly ? BI_CATEGORIES.slice(0, 1) : BI_CATEGORIES;
          const totalPct = (dispVal / maxVal) * 100;
          const segs =
            dispVal > 0
              ? cats
                  .map((c) => {
                    const v = Number(r[c.key] || 0);
                    if (v <= 0) return "";
                    const sharePct = (v / dispVal) * 100;
                    return `<span class="cstack-seg" style="width:${sharePct.toFixed(2)}%;background:${c.color}" title="${esc(meta.name)} · ${esc(c.label)}: ${esc(fmtUsd(v))}"></span>`;
                  })
                  .join("")
              : "";

          const ratioLabel = isActo
            ? "built-in"
            : dispVal === 0
            ? "free tier"
            : actoVal === 0
            ? ""
            : `${(dispVal / actoVal).toFixed(2)}× Actobase`;

          const breakdown = isLicenseOnly
            ? `${r.selected_plan}${r.viewer_seat_tax_usd > 0 ? ` · ${fmtUsd(r.viewer_seat_tax_usd)} viewer tax` : ""}`
            : `${r.selected_plan} · Lic ${fmtUsd(r.bi_license_only_usd)} + ETL ${fmtUsd(r.etl_sync_usd)} + WH ${fmtUsd(r.bi_warehouse_usd)}`;

          return `
            <div class="cbar-item ${isActo ? "is-actobase" : ""}">
              <div class="cbar-head">
                <div class="cbar-name">${isActo ? '<span class="cbar-star">★</span>' : ""}${esc(meta.name)}</div>
                <div class="cbar-val">
                  <strong>${esc(fmtUsd(dispVal))}/mo</strong>
                  ${ratioLabel ? `<span class="cbar-ratio ${isActo ? "is-win" : ""}">${esc(ratioLabel)}</span>` : ""}
                </div>
              </div>
              <div class="cbar-track"><div class="cstack-bar" style="width:${totalPct.toFixed(2)}%">${segs}</div></div>
              <div class="cbar-note">${esc(breakdown)}</div>
            </div>`;
        })
        .join("");
    }

    buildShell();
    return {
      getState: () => biState,
      applyPreset: (pid) => {
        applyPreset(pid);
        syncControlsFromState();
        renderResults();
      },
    };
  }

  root.ActobaseBiCalc = {
    BI_STATIC_DATA_URL,
    BI_CATEGORIES,
    pyRound,
    formatBiComparisonKpi,
    evaluateBiCalculatorSpecDetailed,
    evaluateBiCalculatorSpec,
    mountBiCalculator,
  };
})(typeof window !== "undefined" ? window : globalThis);
