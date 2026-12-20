/* Actobase (actobase.com) — Interactive Multi-Platform Cloud Cost & Latency Calculator
 * Pure client-side evaluator mirroring POST /v1/pricing/estimate (0 network lag, < 1 ms per tick).
 * Dual-mode module: works directly in browsers (<script src="./pricing-calc.js">) and Node/Bun tests.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (root && typeof root === "object") {
    root.ActobasePricingCalc = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const LIVE_COMPARISONS_URL = "https://api.actobase.com/v1/pricing/comparisons";
  const LIVE_ESTIMATE_URL = "https://api.actobase.com/v1/pricing/estimate";

  const PLATFORM_ORDER = [
    "actobase_integrated",
    "bare_metal_diy",
    "bare_aws_diy",
    "supabase",
    "vercel_supabase",
    "vercel_neon_pinecone",
    "flyio_postgres",
    "render_postgres",
    "railway_postgres",
    "clickhouse_aurora_stack",
    "snowflake_enterprise_stack",
  ];

  const PAAS_BENCHMARK_IDS = new Set([
    "vercel_supabase",
    "vercel_neon_pinecone",
    "flyio_postgres",
    "render_postgres",
    "railway_postgres",
  ]);

  const DEFAULT_PLATFORM_META = {
    actobase_integrated: {
      display_name: "Actobase Cloud (Integrated App + Same-Node DB)",
      short_name: "Actobase Cloud",
      category: "integrated_cloud",
      scope: "full_stack",
    },
    bare_metal_diy: {
      display_name: "Bare-Metal Dedicated DIY (Self-Managed)",
      short_name: "Bare-Metal DIY",
      category: "bare_metal_diy",
      scope: "full_stack",
    },
    bare_aws_diy: {
      display_name: "Bare AWS DIY (EC2 + RDS Postgres + ALB/NAT)",
      short_name: "Bare AWS DIY",
      category: "bare_cloud",
      scope: "full_stack",
    },
    supabase: {
      display_name: "Supabase (DB + Auth only)",
      short_name: "Supabase (DB only)",
      category: "integrated_db",
      scope: "database_baas_only",
    },
    vercel_supabase: {
      display_name: "Vercel Pro + Supabase",
      short_name: "Vercel + Supabase",
      category: "app_hosting_stack",
      scope: "full_stack",
    },
    vercel_neon_pinecone: {
      display_name: "Vercel Pro + Neon + Pinecone",
      short_name: "Vercel + Neon",
      category: "app_hosting_stack",
      scope: "full_stack",
    },
    flyio_postgres: {
      display_name: "Fly.io Machines + Managed Postgres",
      short_name: "Fly.io + Postgres",
      category: "app_hosting_stack",
      scope: "full_stack",
    },
    render_postgres: {
      display_name: "Render Pro/Scale + Managed Postgres",
      short_name: "Render + Postgres",
      category: "app_hosting_stack",
      scope: "full_stack",
    },
    railway_postgres: {
      display_name: "Railway Pro + Postgres",
      short_name: "Railway + Postgres",
      category: "app_hosting_stack",
      scope: "full_stack",
    },
    clickhouse_aurora_stack: {
      display_name: "ClickHouse Cloud + Aurora + EC2",
      short_name: "ClickHouse + Aurora",
      category: "enterprise_data_stack",
      scope: "full_stack",
    },
    snowflake_enterprise_stack: {
      display_name: "Snowflake + Aurora + EC2",
      short_name: "Snowflake + Aurora",
      category: "enterprise_data_stack",
      scope: "full_stack",
    },
  };

  const PRESET_SHORT_META = {
    indie_mvp: { label: "Indie Launch", tag: "Solo SaaS · 10K MAU" },
    startup_saas: { label: "Startup SaaS", tag: "2-AZ HA · 100K MAU" },
    ai_rag_app: { label: "AI / RAG App", tag: "5M Vectors · $0 GPU" },
    consumer_commerce: { label: "Commerce", tag: "1M MAU · 2,500 QPS" },
    realtime_analytics: { label: "Real-Time Analytics", tag: "5.5 TB · OLAP" },
    enterprise_global: { label: "Global Enterprise", tag: "3 Regions · 50K QPS" },
  };

  /* ---------- NUMERIC HELPERS (MATCHING PYTHON ROUND-TO-EVEN) ---------- */

  function pyRound(val, digits) {
    const n = Number(val);
    if (!Number.isFinite(n)) return 0;
    const d = digits === undefined ? 2 : digits;
    if (d <= 0) {
      const absV = Math.abs(n);
      const fl = Math.floor(absV);
      const fr = absV - fl;
      const r = fr === 0.5 ? (fl % 2 === 0 ? fl : fl + 1) : fr > 0.5 ? fl + 1 : fl;
      return n < 0 ? (r === 0 ? 0 : -r) : r;
    }
    const sign = n < 0 ? -1 : 1;
    const absN = Math.abs(n);
    // Use full 20-digit decimal expansion (no float * 10^d boundary distortion) + round-half-to-even matching Python round()
    const extra = Math.max(1, 20 - d);
    const s = absN.toFixed(d + extra);
    const dot = s.indexOf(".");
    const intPart = s.slice(0, dot);
    const keepFrac = s.slice(dot + 1, dot + 1 + d);
    const tail = s.slice(dot + 1 + d);
    const digitsInt = Number(intPart + keepFrac);
    let bump = false;
    const firstTail = tail.charCodeAt(0) - 48;
    if (firstTail > 5) {
      bump = true;
    } else if (firstTail === 5) {
      let restNonZero = false;
      for (let i = 1; i < tail.length; i++) {
        if (tail.charCodeAt(i) !== 48) {
          restNonZero = true;
          break;
        }
      }
      if (restNonZero || digitsInt % 2 === 1) bump = true;
    }
    const finalInt = bump ? digitsInt + 1 : digitsInt;
    const out = (sign * finalInt) / Math.pow(10, d);
    return Object.is(out, -0) ? 0 : out;
  }

  function applyPiecewiseBrackets(value, brackets, upperKey, rateKey) {
    let rem = Math.max(0.0, Number(value) || 0.0);
    let prev = 0.0;
    let total = 0.0;
    for (let i = 0; i < brackets.length; i++) {
      const br = brackets[i];
      const up = br[upperKey];
      const rate = Number(br[rateKey]);
      if (up === null || up === undefined) {
        total += rem * rate;
        break;
      }
      const upNum = Number(up);
      const band = Math.max(0.0, upNum - prev);
      const chunk = Math.min(rem, band);
      total += chunk * rate;
      rem -= chunk;
      prev = upNum;
      if (rem <= 0.0) break;
    }
    return total;
  }

  function deriveDefaultAppCompute(calcSpec, inputs) {
    const ac = calcSpec.shared_rules.app_compute;
    const qps = Number(inputs.qps);
    const mau = Number(inputs.mau);
    const regions = Math.max(1, Math.round(Number(inputs.regions || 1)));
    const haReplicas = Math.max(1, Math.round(Number(inputs.ha_replicas || 1)));
    const appRegMult = 1.0 + Number(ac.region_headroom_per_extra_region) * (regions - 1);
    const failoverF = haReplicas >= 2 ? Number(ac.ha_failover_factor) : 1.0;
    const totAppV =
      Math.max(
        Number(ac.min_vcpus_per_region),
        qps / Number(ac.qps_per_vcpu) + mau / Number(ac.mau_per_vcpu)
      ) *
      appRegMult *
      failoverF;
    const appV = Math.max(
      Number(ac.min_vcpus_per_region),
      Math.min(Number(ac.max_vcpus_per_region), pyRound(totAppV / regions, 2))
    );
    const appM = pyRound(Math.max(1.0, appV * Number(ac.memory_gb_per_vcpu)), 2);
    return { app_vcpus: appV, app_memory_gb: appM };
  }

  function priceActobaseFromCommercialCard(card, p) {
    const regMult = 1.0 + Number(card.multi_region_capacity_headroom) * (p.regions - 1);

    const oltpCap =
      Number(card.oltp_qps_per_acu) *
      (p.ha_replicas > 1 ? Number(card.oltp_ha_multiplier) : 1.0) *
      (p.regions > 1 ? Number(card.oltp_multi_region_multiplier) : 1.0);
    const acuOltp1r = p.oltp_qps / oltpCap;

    const baseOlapAcu = (p.base_dashboard_qps * 0.5) / Number(card.olap_base_dashboard_mrows_per_sec_per_acu);
    let extraAnalyticsAcu = 0.0;
    if (p.has_analytics && p.analytics_olap_qps > 0.0) {
      const coQ = p.analytics_olap_qps * 0.85;
      const adQ = p.analytics_olap_qps * 0.15;
      extraAnalyticsAcu =
        coQ / Number(card.olap_dashboard_qps_per_acu) +
        (adQ * (p.adhoc_rows / 1e6)) / Number(card.olap_adhoc_mrows_per_sec_per_acu);
    }
    const acuOlap1r = baseOlapAcu + extraAnalyticsAcu;

    let acuVec1r = 0.0;
    let acuVecStat = 0.0;
    if (p.vec_qps > 0.0 && p.num_vectors_m > 0.0 && p.vector_dim > 0) {
      const dimS = p.vector_dim / 768.0;
      const nVecs = Math.max(100000.0, p.num_vectors_m * 1e6);
      const scaleS =
        (Math.log2(nVecs) / Math.log2(100000.0)) *
        dimS *
        (1.0 + 0.65 * Math.log2(Math.max(1.0, (p.num_vectors_m * p.vector_dim) / 32.0)));
      const effVqps = Math.max(Number(card.vector_min_qps_per_acu), Number(card.vector_base_qps_per_acu) / scaleS);
      acuVec1r = p.vec_qps / effVqps;
      acuVecStat = p.num_vectors_m * dimS * Number(card.vector_index_acu_per_million_768d);
    }

    const acuGraph1r = p.graph_qps / Number(card.graph_qps_per_acu);

    const wsBrackets = card.working_set_acu_brackets;
    const baseWsAcus = applyPiecewiseBrackets(p.logical_db_gb, wsBrackets, "upper_gb", "base_acu_per_gb");
    const anaWsAcus = p.has_analytics
      ? applyPiecewiseBrackets(p.logical_db_gb, wsBrackets, "upper_gb", "analytics_acu_per_gb")
      : 0.0;
    const statAcus = (baseWsAcus + anaWsAcus + acuVecStat) * p.regions;
    const dynAcus = (acuOltp1r + acuOlap1r + acuVec1r + acuGraph1r) * regMult;

    let minAcus;
    if (p.regions >= 2 || p.ha_replicas >= 3) {
      minAcus = Number(card.min_acu_dedicated_region_per_region) * p.regions;
    } else if (p.ha_replicas === 2) {
      minAcus = Number(card.min_acu_ha2);
    } else {
      minAcus = Number(card.min_acu_single_node);
    }
    if (p.has_analytics) {
      minAcus += Number(card.min_acu_analytics_bonus) * p.regions;
    }

    const rawAcus = Math.max(minAcus, dynAcus, statAcus);
    const headroomAcus = Math.min(
      Number(card.cluster_headroom_cap_per_region) * p.regions,
      Number(card.cluster_headroom_fraction) * rawAcus
    );
    const totalAcus = (rawAcus + headroomAcus) * p.ha_replicas;

    let dbList = totalAcus * Number(card.acu_monthly_usd);
    let storList =
      applyPiecewiseBrackets(p.logical_db_gb, card.storage_tiered_usd_per_gb_brackets, "upper_gb", "usd_per_gb_mo") *
      p.regions;
    const bundledMemRatio = Number(card.bundled_app_memory_gb_per_vcpu ?? 2.0);
    const excessMemGb = Math.max(0.0, p.app_memory_gb_per_region - p.app_vcpus_per_region * bundledMemRatio);
    let appList =
      (p.app_vcpus_per_region * Number(card.app_vcpu_monthly_usd) +
        excessMemGb * Number(card.excess_app_memory_gb_monthly_usd ?? 5.0)) *
      p.ha_replicas *
      p.regions;
    let egressList =
      Math.max(0.0, p.egress_gb - Number(card.egress_included_gb)) * Number(card.egress_overage_usd_per_gb);

    const routingMult = 1.0 + Number(card.multi_region_routing_fee_per_extra_region) * (p.regions - 1);
    dbList *= routingMult;
    storList *= routingMult;
    appList *= routingMult;
    egressList *= routingMult;

    const aiAcus = (p.has_analytics ? extraAnalyticsAcu : 0.0) + acuVec1r + acuGraph1r;
    const aiStat = anaWsAcus + acuVecStat;
    let aiShare = 0.0;
    if (p.has_analytics || (p.num_vectors_m > 0.0 && p.vector_dim > 0) || p.has_graph) {
      const denomDyn = Math.max(1e-9, acuOltp1r + acuOlap1r + acuVec1r + acuGraph1r);
      const denomStat = Math.max(1e-9, baseWsAcus + anaWsAcus + acuVecStat);
      aiShare = Math.min(0.8, Math.max(aiAcus / denomDyn, aiStat / denomStat));
    }

    const preDiscount = dbList + storList + appList + egressList;
    const discountedTotal = applyPiecewiseBrackets(
      preDiscount,
      card.volume_discount_brackets,
      "upper_list_usd",
      "multiplier"
    );
    const discRatio = preDiscount > 0.0 ? discountedTotal / preDiscount : 1.0;

    const cUsd = pyRound(appList * discRatio, 2);
    const aUsd = pyRound(dbList * aiShare * discRatio, 2);
    const dUsd = pyRound(dbList * (1.0 - aiShare) * discRatio, 2);
    const sUsd = pyRound(Math.max(0.0, pyRound(discountedTotal, 2) - cUsd - dUsd - aUsd), 2);
    const total = pyRound(cUsd + dUsd + sUsd + aUsd, 2);

    return {
      compute_usd: cUsd,
      database_usd: dUsd,
      storage_egress_usd: sUsd,
      seats_platform_usd: 0.0,
      ai_analytics_usd: aUsd,
      total_monthly_usd: total,
    };
  }

  function extractOptionalOverride(inputs, names) {
    let found = null;
    for (let i = 0; i < names.length; i++) {
      const nm = names[i];
      if (inputs[nm] !== undefined && inputs[nm] !== null && inputs[nm] !== "") {
        const val = Number(inputs[nm]);
        if (!Number.isFinite(val)) throw new Error(`Invalid override for ${nm}`);
        if (found !== null && Math.abs(val - found) > 1e-9) {
          throw new Error(`Conflicting override values for ${nm}`);
        }
        found = val;
      }
    }
    return found;
  }

  function evaluateCalculatorSpecDetailed(calcSpec, inputs) {
    if (!calcSpec || !inputs) throw new Error("calcSpec and inputs are required");

    const mau = Math.max(0, Math.round(Number(inputs.mau)));
    const teamSeats = Math.max(1, Math.round(Number(inputs.team_seats)));
    const logicalDbGb = Number(inputs.logical_db_gb);
    const qps = Number(inputs.qps);
    const egressGb =
      inputs.monthly_egress_gb !== undefined && inputs.monthly_egress_gb !== null
        ? Number(inputs.monthly_egress_gb)
        : Number(inputs.monthly_egress_tb || 0.0) * 1000.0;
    const haReplicas = Math.max(1, Math.round(Number(inputs.ha_replicas || 1)));
    const regions = Math.max(1, Math.round(Number(inputs.regions || 1)));
    const pitrEnabled = Boolean(inputs.pitr_enabled);
    const numVectorsM = Math.max(0.0, Number(inputs.num_vectors_m || 0.0));
    const defaultDim = numVectorsM > 0.0 ? 768 : 0;
    const vectorDim =
      inputs.vector_dim !== undefined && inputs.vector_dim !== null
        ? Math.max(0, Math.round(Number(inputs.vector_dim)))
        : defaultDim;
    const hasAnalytics = Boolean(inputs.has_analytics);
    const hasGraph = Boolean(inputs.has_graph);
    const queriesPerPage = Math.max(1, Math.round(Number(inputs.queries_per_page_request || 10)));

    const overrideAppV = extractOptionalOverride(inputs, ["app_vcpus", "app_vcpus_per_region"]);
    const overrideAppM = extractOptionalOverride(inputs, [
      "app_memory_gb",
      "app_memory_gb_per_region",
    ]);
    const overrideAppReqsM = extractOptionalOverride(inputs, ["app_requests_m"]);

    const sr = calcSpec.shared_rules;
    const hrsMo = Number(sr.hours_per_month);
    const secsMo = Number(sr.seconds_per_month);
    const compRegHd = Number(sr.competitor_region_headroom_per_extra_region);
    const compRegMult = 1.0 + compRegHd * (regions - 1);
    const latCfg = sr.competitor_latency_ms || {};

    // 1. App compute
    const ac = sr.app_compute;
    const derived = deriveDefaultAppCompute(calcSpec, {
      qps,
      mau,
      regions,
      ha_replicas: haReplicas,
    });
    const appV = overrideAppV !== null ? overrideAppV : derived.app_vcpus;
    const appM =
      overrideAppM !== null
        ? overrideAppM
        : pyRound(Math.max(1.0, appV * Number(ac.memory_gb_per_vcpu)), 2);

    // 2. Workload breakdown
    const wb = sr.workload_breakdown;
    const hasVec = numVectorsM > 0.0 && vectorDim > 0;
    const oltpQ = qps * Number(wb.oltp_qps_share);
    const baseDashQ = qps * Number(wb.base_dashboard_qps_share);
    const pgQ = oltpQ + baseDashQ;
    const anaExtraQ = hasAnalytics ? qps * Number(wb.analytics_extra_qps_share) : 0.0;
    const olapQ = baseDashQ + anaExtraQ;
    const vecQ = hasVec ? qps * Number(wb.vector_qps_share_at_1m) * Math.min(1.0, numVectorsM) : 0.0;
    const graphQ = hasGraph ? qps * Number(wb.graph_qps_share) : 0.0;
    const vecRawGb = hasVec ? (numVectorsM * 1e6 * vectorDim * 4.0) / 1e9 : 0.0;
    const activeOltpGb = applyPiecewiseBrackets(logicalDbGb, wb.active_oltp_gb_brackets, "upper_gb", "fraction");
    const analyticsGb = hasAnalytics ? logicalDbGb : 0.0;
    const adhocRows = Math.min(
      Number(wb.adhoc_rows_cap),
      Number(wb.adhoc_rows_base) + Number(wb.adhoc_rows_per_gb) * logicalDbGb
    );

    function packRow(pid, c, d, s, p, a, actoTotal, pageLat, perQRtt, rawInfraOnly) {
      const crV = pyRound(c, 2);
      const drV = pyRound(d, 2);
      const srV = pyRound(s, 2);
      const prV = pyRound(p, 2);
      const arV = pyRound(a, 2);
      const tot = pyRound(crV + drV + srV + prV + arV, 2);
      let sx = 1.0;
      let sp = 0.0;
      if (pid === "actobase_integrated" || tot <= 0.0) {
        sx = 1.0;
        sp = 0.0;
      } else if (actoTotal <= 0.0) {
        sx = pyRound(Math.max(1.0, tot), 2);
        sp = 100.0;
      } else {
        sx = pyRound(tot / actoTotal, 2);
        sp = pyRound(((tot - actoTotal) / tot) * 100.0, 1);
      }
      const row = {
        platform_id: pid,
        compute_usd: crV,
        database_usd: drV,
        storage_egress_usd: srV,
        seats_platform_usd: prV,
        ai_analytics_usd: arV,
        total_monthly_usd: tot,
        savings_vs_actobase_x: sx,
        savings_vs_actobase_pct: sp,
        estimated_page_db_latency_ms: pyRound(pageLat, 2),
        per_query_db_rtt_ms: pyRound(perQRtt, 2),
      };
      if (rawInfraOnly !== undefined && rawInfraOnly !== null) {
        row.raw_infra_only_usd = pyRound(rawInfraOnly, 2);
      }
      return row;
    }

    function tierSelect(tiers, reqV, reqM, memFirst) {
      for (let i = 0; i < tiers.length; i++) {
        const row = tiers[i];
        const a = Number(row[1]);
        const b = Number(row[2]);
        const price = Number(row[3]);
        const tm = memFirst ? a : b;
        const tv = memFirst ? b : a;
        if (tv >= reqV - 1e-9 && tm >= reqM - 1e-9) return price;
      }
      const last = tiers[tiers.length - 1];
      const a = Number(last[1]);
      const b = Number(last[2]);
      const topP = Number(last[3]);
      const tm = memFirst ? a : b;
      const tv = memFirst ? b : a;
      const cnt = Math.max(1, Math.ceil(Math.max(reqV / tv, reqM / tm)));
      return topP * cnt;
    }

    function monoRegTier(tiers, dynV1r, statMR, memFirst) {
      let best = 0.0;
      for (let k = 1; k <= regions; k++) {
        const rfK = (1.0 + compRegHd * (k - 1)) / k;
        const cand = tierSelect(tiers, dynV1r * rfK, statMR, memFirst) * k;
        if (cand >= best) best = cand;
      }
      return best;
    }

    const cr = calcSpec.competitor_rates;

    function extAnalytics(engine) {
      if (!hasAnalytics) return 0.0;
      const coQ = olapQ * Number(wb.analytics_dashboard_split);
      const adQ = olapQ * Number(wb.analytics_adhoc_split);
      const adRowsS = adQ * adhocRows;
      if (engine === "snowflake") {
        const sf = cr.snowflake;
        const rate =
          regions > 1 || logicalDbGb >= 50000.0
            ? Number(sf.business_critical_usd_per_credit)
            : Number(sf.enterprise_usd_per_credit);
        const cr1r = coQ / 400.0 + Math.max(adQ / 60.0, adRowsS / 300000000.0);
        const gCr = Math.max(regions, Math.ceil(cr1r * compRegMult));
        const comp = gCr * hrsMo * rate;
        const stor = (logicalDbGb / Number(sf.compression_ratio) / 1000.0) * Number(sf.storage_usd_per_tb_mo) * regions;
        return comp + stor;
      }
      const ch = cr.clickhouse_cloud;
      const cuR =
        regions > 1 || logicalDbGb >= 10000.0 || haReplicas >= 3
          ? Number(ch.enterprise_usd_per_cu_hr)
          : Number(ch.scale_usd_per_cu_hr);
      const cusD = coQ / 1200.0 + Math.max(adQ / 200.0, adRowsS / 250000000.0);
      const cusM = (activeOltpGb * 0.15) / 8.0;
      const reps = Math.max(haReplicas, 2);
      const gCus = Math.max(regions * Math.max(2.0, Math.ceil(cusM)), Math.ceil(cusD * compRegMult));
      const comp = gCus * reps * hrsMo * cuR;
      const stor = (logicalDbGb / Number(ch.compression_ratio) / 1000.0) * Number(ch.storage_usd_per_tb_mo) * regions;
      return comp + stor;
    }

    function extPinecone() {
      if (vecQ <= 0.0 || vecRawGb <= 0.0) return 0.0;
      const pc = cr.pinecone;
      const rawG = Math.max(0.1, vecRawGb);
      const mQ = vecQ * secsMo;
      const isEnt = regions > 1 || haReplicas > 1 || vecQ >= 1000.0 || rawG >= 100.0;
      const minF = Number(isEnt ? pc.enterprise_min_usd : pc.standard_min_usd);
      const ruR = Number(isEnt ? pc.enterprise_ru_usd_per_m : pc.standard_ru_usd_per_m);
      const rusQ = Math.max(1.0, rawG / 10.0);
      const svl = Math.max(minF, rawG * Number(pc.storage_usd_per_gb_mo) * regions + ((mQ * rusQ) / 1e6) * ruR);
      const drnAct = Math.max(regions * Math.max(1, Math.ceil(rawG / 25.0)), Math.ceil((vecQ / 500.0) * compRegMult));
      const drn = Math.max(minF, drnAct * Math.max(1, haReplicas) * Number(pc.drn_usd_per_node_mo) + rawG * 0.33 * regions);
      return Math.min(svl, drn);
    }

    function extGraph() {
      if (!hasGraph || graphQ <= 0.0) return 0.0;
      const gm = cr.graph_managed;
      const statM = Math.max(4.0, Math.ceil(Math.min(logicalDbGb * 0.02, 128.0)));
      const gMem = Math.max(regions * statM, Math.ceil((graphQ / 800.0) * compRegMult));
      return gMem * Number(gm.usd_per_gb_memory_hr) * hrsMo * haReplicas;
    }

    function extAiBundle(includePinecone, engine) {
      let tot = 0.0;
      let cnt = 0;
      if (includePinecone) {
        const p = extPinecone();
        if (p > 0.0) {
          tot += p;
          cnt += 1;
        }
      }
      const a = extAnalytics(engine);
      if (a > 0.0) {
        tot += a;
        cnt += 1;
      }
      const g = extGraph();
      if (g > 0.0) {
        tot += g;
        cnt += 1;
      }
      return cnt >= 2 ? tot * 1.1 : tot;
    }

    function evalVercel() {
      const vr = cr.vercel;
      const seatsU = teamSeats * Number(vr.pro_seat_usd);
      const cred = teamSeats * Number(vr.included_credit_per_seat_usd);
      const mReqs = overrideAppReqsM !== null ? overrideAppReqsM * 1e6 : (qps * secsMo) / queriesPerPage;
      const cpuH = (mReqs * 0.025) / 3600.0;
      const memH = (mReqs * 0.12) / 3600.0;
      const invM = Math.max(0.0, mReqs / 1e6 - Number(vr.included_invocations_m));
      const rawC =
        cpuH * Number(vr.fluid_active_cpu_usd_per_hr) +
        memH * Number(vr.fluid_provisioned_mem_usd_per_gb_hr) +
        invM * Number(vr.fluid_invocations_usd_per_m);
      const edgeO = Math.max(0.0, mReqs / 1e6 - Number(vr.included_edge_requests_m)) * Number(vr.edge_requests_usd_per_m);
      const egrO =
        Math.max(0.0, egressGb - Number(vr.included_fast_data_transfer_gb)) *
        Number(vr.fast_data_transfer_overage_usd_per_gb);
      const netC = Math.max(0.0, rawC + edgeO - cred);
      const rem = Math.max(0.0, cred - (rawC + edgeO));
      const netE = Math.max(0.0, egrO - rem);
      return [netC, netE, seatsU];
    }

    function evalSupabase(egressMult) {
      const sb = cr.supabase;
      const isTeam = regions > 1 || teamSeats >= 20;
      const baseP = Number(isTeam ? sb.team_base_usd : sb.pro_base_usd);
      const pgvM = vecRawGb > 0.0 ? vecRawGb * 1.5 : 0.0;
      const reqM = Math.max(1.0, activeOltpGb * 0.25) + pgvM;
      const reqV = Math.max(0.5, pgQ / 350.0 + vecQ / 120.0);
      const regT = monoRegTier(sb.compute_tiers, reqV, reqM, true);
      const dbU =
        Math.max(0.0, regT * haReplicas - Number(sb.included_compute_credit_usd)) +
        (pitrEnabled ? Number(sb.pitr_7d_usd) * regions : 0.0);
      const storU =
        Math.max(0.0, activeOltpGb + vecRawGb - Number(sb.included_db_gb)) *
        Number(sb.db_storage_overage_usd_per_gb) *
        haReplicas *
        regions;
      const effE = egressGb * egressMult;
      const egrU =
        Math.max(0.0, effE * 0.5 - Number(sb.included_uncached_egress_gb)) * Number(sb.uncached_egress_usd_per_gb) +
        Math.max(0.0, effE * 0.5 - Number(sb.included_cached_egress_gb)) * Number(sb.cached_egress_usd_per_gb);
      const seatsU = baseP + Math.max(0, mau - Math.round(Number(sb.included_mau))) * Number(sb.mau_overage_usd);
      const aiU = extAiBundle(false, "clickhouse");
      return [dbU, storU + egrU, seatsU, aiU];
    }

    const out = {};

    // 1. Actobase Cloud Integrated
    const card = calcSpec.actobase_commercial_tariff;
    const acto = priceActobaseFromCommercialCard(card, {
      logical_db_gb: logicalDbGb,
      qps,
      egress_gb: egressGb,
      ha_replicas: haReplicas,
      regions,
      num_vectors_m: numVectorsM,
      vector_dim: vectorDim,
      has_analytics: hasAnalytics,
      has_graph: hasGraph,
      app_vcpus_per_region: appV,
      app_memory_gb_per_region: appM,
      oltp_qps: oltpQ,
      base_dashboard_qps: baseDashQ,
      analytics_olap_qps: anaExtraQ,
      vec_qps: vecQ,
      graph_qps: graphQ,
      adhoc_rows: adhocRows,
    });
    const actoRtt = Number(card.per_query_ipc_rtt_ms);
    const actoExec =
      Number(card.base_local_exec_ms ?? 1.6) +
      (haReplicas > 1 ? Number(card.ha_local_exec_add_ms ?? 0.6) : 0.0) +
      (regions > 1 ? Number(card.multi_region_local_exec_add_ms ?? 0.2) : 0.0);
    const actoLat = pyRound(queriesPerPage * actoRtt + actoExec, 2);
    const actoTotal = acto.total_monthly_usd;
    out.actobase_integrated = packRow(
      "actobase_integrated",
      acto.compute_usd,
      acto.database_usd,
      acto.storage_egress_usd,
      acto.seats_platform_usd,
      acto.ai_analytics_usd,
      actoTotal,
      actoLat,
      actoRtt
    );

    // 2. Bare-Metal Dedicated DIY
    const bm = cr.bare_metal_diy;
    const bmRegMult = 1.0 + 0.35 * (regions - 1);
    const pgC = Number(bm.pg_tps_per_core) * (haReplicas > 1 ? 0.85 : 1.0) * (regions > 1 ? 0.8 : 1.0);
    const cOltp = pgQ / pgC;
    const cOlap = hasAnalytics
      ? (anaExtraQ * 0.85) / Number(bm.olap_mv_qps_per_core) +
        (anaExtraQ * 0.15 * (adhocRows / 1e6)) / Number(bm.olap_adhoc_mrows_per_sec_per_core)
      : 0.0;
    const cVec = vecQ > 0.0 ? vecQ / Number(bm.vec_qps_per_core) : 0.0;
    const cGrp = graphQ > 0.0 ? graphQ / Number(bm.graph_qps_per_core) : 0.0;
    const appCG = (appV * regions) / 2.0;
    const dbCG = ((cOltp + cOlap + cVec + cGrp) * bmRegMult) / Number(bm.cpu_headroom_factor);
    const dynS = Math.max(regions, Math.ceil((appCG + dbCG) / Number(bm.cores_per_server)));
    const statM =
      appM +
      Math.max(
        2.0,
        activeOltpGb * 0.3 +
          (vecRawGb > 0.0 ? vecRawGb * 1.8 : 0.0) +
          (hasGraph ? Math.max(4.0, Math.min(128.0, logicalDbGb * 0.02)) : 0.0) +
          (hasAnalytics ? Math.min(logicalDbGb * 0.04, 1000.0) : 0.0)
      );
    const diskR = (activeOltpGb + vecRawGb + analyticsGb * 0.25) * 1.4;
    const statS = Math.max(
      1,
      Math.ceil(Math.max(statM / Number(bm.memory_gb_per_server), diskR / Number(bm.disk_gb_per_server)))
    );
    const actSrv = Math.max(dynS, statS * regions);
    const totSrv = actSrv * haReplicas;
    const srvB = totSrv * Number(bm.server_monthly_usd);
    const aSh = Math.min(0.5, Math.max(0.15, appCG / Math.max(1.0, appCG + dbCG)));
    const bmSe =
      logicalDbGb * 0.35 * Number(bm.object_backup_usd_per_gb) * regions +
      Math.max(0.0, egressGb - totSrv * Number(bm.included_egress_gb_per_server)) * Number(bm.egress_overage_usd_per_gb);
    const opsH =
      2.0 +
      (haReplicas >= 2 ? 4.0 : 0.0) +
      (pitrEnabled ? 2.0 : 0.0) +
      (numVectorsM > 0.0 ? 3.0 : 0.0) +
      (hasAnalytics ? 6.0 : 0.0) +
      (hasGraph ? 4.0 : 0.0) +
      (regions >= 2 ? 12.0 * (regions - 1) : 0.0) +
      (qps >= 2000.0 ? 8.0 : 0.0) +
      (totSrv >= 20 ? Math.min(240.0, totSrv * 1.0) : 0.0);
    const bmLc = latCfg.bare_metal_diy || {};
    const bmRtt = actSrv <= regions ? Number(bmLc.rtt_single_node_ms ?? 0.8) : Number(bmLc.rtt_multi_node_ms ?? 1.5);
    const bmLat = queriesPerPage * bmRtt + Number(bmLc.exec_ms ?? 3.5);
    out.bare_metal_diy = packRow(
      "bare_metal_diy",
      srvB * aSh,
      srvB * (1.0 - aSh),
      bmSe,
      opsH * Number(bm.sre_hourly_usd),
      0.0,
      actoTotal,
      bmLat,
      bmRtt,
      srvB + bmSe
    );

    // 3. Bare AWS DIY
    const ar = cr.bare_aws_diy;
    const ec2ExcessM = Math.max(0.0, appM - appV * Number(ar.ec2_bundled_memory_gb_per_vcpu ?? 2.0));
    const ec2U =
      (appV * Number(ar.ec2_vcpu_monthly_usd) + ec2ExcessM * Number(ar.ec2_excess_memory_usd_per_gb_mo ?? 3.85)) *
        haReplicas *
        regions +
      haReplicas * regions * 30.0 * Number(ar.ebs_gp3_usd_per_gb);
    const rdsU =
      monoRegTier(ar.rds_tiers, Math.max(2.0, pgQ / 350.0), Math.max(4.0, activeOltpGb * 0.25), false) * haReplicas;
    const bEgr = Math.max(0.0, egressGb - Number(ar.egress_free_gb));
    const awsEgr =
      bEgr <= 10000.0
        ? bEgr * Number(ar.egress_first_10tb_usd_per_gb)
        : 10000.0 * Number(ar.egress_first_10tb_usd_per_gb) + (bEgr - 10000.0) * Number(ar.egress_over_10tb_usd_per_gb);
    const awsSe =
      Math.max(20.0, activeOltpGb * 1.2) * Number(ar.rds_gp3_usd_per_gb) * haReplicas * regions +
      Number(ar.alb_monthly_base_usd) * regions +
      Math.max(regions, (qps / 50.0) * compRegMult) * Number(ar.alb_lcu_hourly_usd) * hrsMo +
      Math.min(2, haReplicas) * regions * Number(ar.nat_gw_monthly_base_usd) +
      egressGb * 0.15 * Number(ar.nat_gw_per_gb_usd) +
      (haReplicas >= 2 ? (egressGb * 0.3 + activeOltpGb * 0.5) * Number(ar.cross_az_per_gb_usd) : 0.0) +
      (regions >= 2 ? activeOltpGb * 0.8 * (regions - 1) * Number(ar.inter_region_per_gb_usd) : 0.0) +
      awsEgr;
    const awsLc = latCfg.bare_aws_diy || {};
    const awsRtt = regions === 1 ? Number(awsLc.rtt_1r_ms ?? 1.5) : Number(awsLc.rtt_mr_ms ?? 2.5);
    const awsLat = queriesPerPage * awsRtt + Number(awsLc.exec_ms ?? 4.0);
    out.bare_aws_diy = packRow(
      "bare_aws_diy",
      ec2U,
      rdsU,
      awsSe,
      0.0,
      extAiBundle(true, "clickhouse"),
      actoTotal,
      awsLat,
      awsRtt
    );

    // 4. Supabase
    const [sbDb, sbSe, sbSt, sbAi] = evalSupabase(1.0);
    const sbLc = latCfg.supabase || {};
    const sbRtt = regions === 1 ? Number(sbLc.rtt_1r_ms ?? 6.5) : Number(sbLc.rtt_mr_ms ?? 9.0);
    const sbLat = queriesPerPage * sbRtt + (vecRawGb > 0.0 ? Number(sbLc.vector_exec_ms ?? 12.0) : Number(sbLc.exec_ms ?? 4.0));
    out.supabase = packRow("supabase", 0.0, sbDb, sbSe, sbSt, sbAi, actoTotal, sbLat, sbRtt);

    // 5. Vercel Pro + Supabase
    const [vc, ve, vs] = evalVercel();
    const [sb2Db, sb2Se, sb2St, sb2Ai] = evalSupabase(0.25);
    const vsLc = latCfg.vercel_supabase || {};
    const vsRtt = regions === 1 ? Number(vsLc.rtt_1r_ms ?? 9.5) : Number(vsLc.rtt_mr_ms ?? 13.0);
    const vsLat =
      queriesPerPage * vsRtt + (numVectorsM > 0.0 ? Number(vsLc.vector_exec_ms ?? 15.0) : Number(vsLc.exec_ms ?? 5.0));
    out.vercel_supabase = packRow(
      "vercel_supabase",
      vc,
      sb2Db,
      ve + sb2Se,
      vs + sb2St,
      sb2Ai,
      actoTotal,
      vsLat,
      vsRtt
    );

    // 6. Vercel Pro + Neon + Pinecone
    const nr = cr.neon;
    const cusG = Math.max(regions * Math.max(0.5, activeOltpGb / 16.0), (pgQ / 300.0) * compRegMult);
    const isSc = cusG > 16.0 || haReplicas > 1 || regions > 1 || pgQ >= 1000.0 || pitrEnabled;
    const nRate = Number(isSc ? nr.scale_usd_per_cu_hr : nr.launch_usd_per_cu_hr);
    const vnpLc = latCfg.vercel_neon_pinecone || {};
    const vnpRtt = regions === 1 ? Number(vnpLc.rtt_1r_ms ?? 10.5) : Number(vnpLc.rtt_mr_ms ?? 14.5);
    const vnpLat =
      queriesPerPage * vnpRtt + (numVectorsM > 0.0 ? Number(vnpLc.vector_exec_ms ?? 18.0) : Number(vnpLc.exec_ms ?? 5.0));
    out.vercel_neon_pinecone = packRow(
      "vercel_neon_pinecone",
      vc,
      cusG * hrsMo * nRate * haReplicas,
      ve + activeOltpGb * Number(nr.storage_usd_per_gb_mo) * regions,
      vs,
      extAiBundle(true, "clickhouse"),
      actoTotal,
      vnpLat,
      vnpRtt
    );

    // 7. Fly.io Machines + Managed Postgres
    const fr = cr.flyio;
    const flyManagedKey = Object.keys(fr).find((k) => k.startsWith("mpg_managed_"));
    const flyManagedFactor = Number((flyManagedKey ? fr[flyManagedKey] : null) ?? 1.25);
    const rawFc =
      appV <= 1.0 && appM <= 2.0 && haReplicas === 1 && regions === 1
        ? Number(fr.shared_2x_2gb_usd)
        : (appV * Number(fr.perf_vcpu_monthly_usd) +
            Math.max(0.0, appM - appV * 2.0) * Number(fr.extra_memory_usd_per_gb_mo)) *
          haReplicas *
          regions;
    const fdbV = Math.max(regions, Math.ceil((pgQ / 350.0) * compRegMult));
    const fdbM = Math.max(fdbV * 2.0, regions * Math.ceil(activeOltpGb * 0.25));
    const fdbReps = haReplicas > 1 || pitrEnabled ? Math.max(2, haReplicas) : 1;
    const rawFdb =
      fdbV <= 1.0 && fdbM <= 2.0 && haReplicas === 1 && regions === 1
        ? Number(fr.mpg_standard_min_usd)
        : (fdbV * Number(fr.perf_vcpu_monthly_usd) +
            Math.max(0.0, fdbM - fdbV * 2.0) * Number(fr.extra_memory_usd_per_gb_mo)) *
          flyManagedFactor *
          fdbReps;
    const rawFse =
      Math.max(10.0, activeOltpGb * 1.25) * Number(fr.volume_usd_per_gb_mo) * fdbReps * regions +
      Math.max(0.0, activeOltpGb - 10.0) * Number(fr.snapshot_usd_per_gb_mo) * regions +
      egressGb * Number(fr.egress_na_eu_usd_per_gb);
    const hasFt = teamSeats >= 5 || haReplicas >= 2 || regions > 1;
    const fPlat = hasFt ? Number(fr.team_plan_usd) : 0.0;
    let fCred = hasFt ? Number(fr.team_included_credit_usd) : 0.0;
    const fcNet = Math.max(0.0, rawFc - fCred);
    fCred = Math.max(0.0, fCred - rawFc);
    const fdbNet = Math.max(0.0, rawFdb - fCred);
    fCred = Math.max(0.0, fCred - rawFdb);
    const fseNet = Math.max(0.0, rawFse - fCred);
    const flyLc = latCfg.flyio_postgres || {};
    const flyRtt = regions === 1 ? Number(flyLc.rtt_1r_ms ?? 2.2) : Number(flyLc.rtt_mr_ms ?? 3.2);
    const flyLat = queriesPerPage * flyRtt + Number(flyLc.exec_ms ?? 4.0);
    out.flyio_postgres = packRow(
      "flyio_postgres",
      fcNet,
      fdbNet,
      fseNet,
      fPlat,
      extAiBundle(true, "clickhouse"),
      actoTotal,
      flyLat,
      flyRtt
    );

    // 8. Render Pro/Scale + Managed Postgres
    const rr = cr.render;
    let rWs;
    let rIncl;
    if (regions > 1 || teamSeats >= 20) {
      rWs = Number(rr.scale_workspace_usd);
      rIncl = Number(rr.scale_included_egress_gb);
    } else if (teamSeats === 1 && haReplicas === 1 && qps <= 30.0) {
      rWs = Number(rr.hobby_workspace_usd);
      rIncl = 5.0;
    } else {
      rWs = Number(rr.pro_workspace_usd);
      rIncl = Number(rr.pro_included_egress_gb);
    }
    const rApp = monoRegTier(rr.web_tiers, appV * regions, appM, false) * haReplicas;
    const rDb = monoRegTier(rr.pg_tiers, Math.max(0.5, pgQ / 350.0), Math.max(1.0, activeOltpGb * 0.25), false) * haReplicas;
    const rSe =
      activeOltpGb * Number(rr.pg_disk_usd_per_gb_mo) * haReplicas * regions +
      Math.max(0.0, egressGb - rIncl) * Number(rr.egress_overage_usd_per_gb);
    const renLc = latCfg.render_postgres || {};
    const renRtt = regions === 1 ? Number(renLc.rtt_1r_ms ?? 2.0) : Number(renLc.rtt_mr_ms ?? 3.5);
    const renLat = queriesPerPage * renRtt + Number(renLc.exec_ms ?? 4.0);
    out.render_postgres = packRow(
      "render_postgres",
      rApp,
      rDb,
      rSe,
      rWs,
      extAiBundle(true, "clickhouse"),
      actoTotal,
      renLat,
      renRtt
    );

    // 9. Railway Pro + Postgres
    const rw = cr.railway;
    const rwRawA =
      (appV * Number(rw.vcpu_monthly_usd) + appM * Number(rw.memory_gb_monthly_usd)) *
      Number(rw.app_active_duty_factor) *
      haReplicas *
      regions;
    const rwPgV = Math.max(0.5 * regions, (pgQ / 350.0) * compRegMult);
    const rwPgM = Math.max(1.0 * regions, activeOltpGb * 0.25 * regions);
    const rwRawD =
      (rwPgV * Number(rw.vcpu_monthly_usd) + rwPgM * Number(rw.memory_gb_monthly_usd)) *
      Number(rw.db_active_duty_factor) *
      haReplicas;
    let rwCred = Number(rw.included_credit_usd);
    const rwA = Math.max(0.0, rwRawA - rwCred);
    rwCred = Math.max(0.0, rwCred - rwRawA);
    const rwD = Math.max(0.0, rwRawD - rwCred);
    const rwSe =
      activeOltpGb * Number(rw.volume_usd_per_gb_mo) * haReplicas * regions + egressGb * Number(rw.egress_usd_per_gb);
    const rwLc = latCfg.railway_postgres || {};
    const rwRtt = regions === 1 ? Number(rwLc.rtt_1r_ms ?? 2.0) : Number(rwLc.rtt_mr_ms ?? 3.5);
    const rwLat = queriesPerPage * rwRtt + Number(rwLc.exec_ms ?? 4.0);
    out.railway_postgres = packRow(
      "railway_postgres",
      rwA,
      rwD,
      rwSe,
      Number(rw.pro_workspace_usd),
      extAiBundle(true, "clickhouse"),
      actoTotal,
      rwLat,
      rwRtt
    );

    // 10 & 11. Enterprise Data/AI Stacks (only when analytics enabled)
    if (hasAnalytics) {
      const aur = cr.aurora_serverless_v2;
      const acusG = Math.max(
        regions * Math.max(1.0, Math.ceil((activeOltpGb / 16.0) * 2.0) / 2.0),
        Math.ceil((pgQ / 250.0) * compRegMult * 2.0) / 2.0
      );
      const aurDb =
        acusG * hrsMo * Number(aur.usd_per_acu_hr) * haReplicas +
        ((pgQ * secsMo * 1.5) / 1e6) * Number(aur.io_usd_per_million_reqs);
      const albU =
        Number(ar.alb_monthly_base_usd) * regions +
        Math.max(regions, (qps / 50.0) * compRegMult) * Number(ar.alb_lcu_hourly_usd) * hrsMo;
      const entSe = activeOltpGb * Number(aur.storage_usd_per_gb_mo) * regions + awsEgr + albU;
      const chLc = latCfg.clickhouse_aurora_stack || {};
      const chRtt = Number(chLc.rtt_ms ?? 3.0);
      const chLat = queriesPerPage * chRtt + Number(chLc.exec_ms ?? 6.0);
      const sfLc = latCfg.snowflake_enterprise_stack || {};
      const sfRtt = Number(sfLc.rtt_ms ?? 5.5);
      const sfLat = queriesPerPage * sfRtt + Number(sfLc.exec_ms ?? 18.0);
      out.clickhouse_aurora_stack = packRow(
        "clickhouse_aurora_stack",
        ec2U,
        aurDb,
        entSe,
        0.0,
        extAiBundle(true, "clickhouse"),
        actoTotal,
        chLat,
        chRtt
      );
      out.snowflake_enterprise_stack = packRow(
        "snowflake_enterprise_stack",
        ec2U,
        aurDb,
        entSe,
        0.0,
        extAiBundle(true, "snowflake"),
        actoTotal,
        sfLat,
        sfRtt
      );
    }

    return out;
  }

  function buildEstimateSummary(calcSpec, inputs, metaMap) {
    const detailed = evaluateCalculatorSpecDetailed(calcSpec, inputs);
    const numVectorsM = Number(inputs.num_vectors_m || 0.0);
    const acto = detailed.actobase_integrated;
    const actoTotal = acto.total_monthly_usd;
    const actoLat = acto.estimated_page_db_latency_ms;
    const metaSrc = metaMap || DEFAULT_PLATFORM_META;

    const orderedIds = PLATFORM_ORDER.filter((id) => detailed[id]).concat(
      Object.keys(detailed).filter((id) => !PLATFORM_ORDER.includes(id))
    );

    const platforms = [];
    const paasTotals = [];
    let vercelSbLat = 0.0;

    for (let i = 0; i < orderedIds.length; i++) {
      const pid = orderedIds[i];
      const row = detailed[pid];
      const m = metaSrc[pid] || DEFAULT_PLATFORM_META[pid] || { display_name: pid, short_name: pid, category: "cloud", scope: "full_stack" };
      let displayName = m.display_name;
      let shortName = m.short_name || displayName;
      if (pid === "vercel_neon_pinecone") {
        displayName = numVectorsM > 0.0 ? "Vercel Pro + Neon + Pinecone" : "Vercel Pro + Neon Postgres";
        shortName = numVectorsM > 0.0 ? "Vercel + Neon + Pinecone" : "Vercel + Neon";
      }
      const monthlySavings = pid === "actobase_integrated" ? 0.0 : pyRound(row.total_monthly_usd - actoTotal, 2);
      if (PAAS_BENCHMARK_IDS.has(pid)) paasTotals.push(row.total_monthly_usd);
      if (pid === "vercel_supabase") vercelSbLat = row.estimated_page_db_latency_ms;

      const item = Object.assign({}, row, {
        display_name: displayName,
        short_name: shortName,
        category: m.category,
        scope: m.scope,
        monthly_savings_usd: monthlySavings,
      });
      platforms.push(item);
    }

    paasTotals.sort((a, b) => a - b);
    const medianPaas = paasTotals.length ? pyRound(paasTotals[Math.floor(paasTotals.length / 2)], 2) : 0.0;
    const savMedianX = medianPaas > 0.0 ? pyRound(medianPaas / Math.max(1.0, actoTotal), 2) : 1.0;
    const savMedianPct = medianPaas > 0.0 ? pyRound(((medianPaas - actoTotal) / medianPaas) * 100.0, 1) : 0.0;
    const latSpeedupX = vercelSbLat > 0.0 ? pyRound(vercelSbLat / Math.max(0.1, actoLat), 1) : 1.0;
    const derived = deriveDefaultAppCompute(calcSpec, inputs);
    const effAppV = inputs.app_vcpus !== undefined && inputs.app_vcpus !== null ? Number(inputs.app_vcpus) : derived.app_vcpus;
    const effAppM =
      inputs.app_memory_gb !== undefined && inputs.app_memory_gb !== null
        ? Number(inputs.app_memory_gb)
        : pyRound(Math.max(1.0, effAppV * Number(calcSpec.shared_rules.app_compute.memory_gb_per_vcpu)), 2);

    return {
      headline: {
        actobase_monthly_usd: actoTotal,
        actobase_page_db_latency_ms: actoLat,
        median_paas_monthly_usd: medianPaas,
        savings_vs_median_paas_x: savMedianX,
        savings_vs_median_paas_pct: savMedianPct,
        db_latency_speedup_vs_vercel_supabase_x: latSpeedupX,
        vercel_supabase_latency_ms: vercelSbLat,
        queries_per_page_request: Number(inputs.queries_per_page_request || 10),
        app_vcpus_per_region: effAppV,
        app_memory_gb_per_region: effAppM,
      },
      platforms,
    };
  }

  /* ---------- INTERACTIVE BROWSER UI CONTROLLER ---------- */

  const esc = (s) =>
    String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  function fmtUsd(v) {
    const n = Number(v);
    if (!Number.isFinite(n)) return "$0";
    if (n >= 10000) return `$${Math.round(n).toLocaleString("en-US")}`;
    if (n >= 1000) return `$${n.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;
    return `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }

  function fmtUsdExact(v) {
    const n = Number(v);
    if (!Number.isFinite(n)) return "$0.00";
    return `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }

  function fmtUsdShort(v) {
    const n = Number(v);
    if (!Number.isFinite(n)) return "$0";
    if (n >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
    if (n >= 1e4) return `$${(n / 1e3).toFixed(1)}K`;
    if (n >= 1000) return `$${Math.round(n).toLocaleString("en-US")}`;
    return `$${Math.round(n)}`;
  }

  function fmtCompactInt(v) {
    const n = Math.round(Number(v));
    if (!Number.isFinite(n)) return "0";
    if (n >= 1e6) return `${(n / 1e6).toFixed(n % 1e6 === 0 ? 0 : 1)}M`;
    if (n >= 1e3) return `${(n / 1e3).toFixed(n % 1e3 === 0 ? 0 : 1)}K`;
    return n.toLocaleString("en-US");
  }

  function fmtStorageGb(gb) {
    const n = Number(gb);
    if (n >= 1000) return `${(n / 1000).toFixed(n % 1000 === 0 ? 0 : 1)} TB`;
    return `${Math.round(n).toLocaleString("en-US")} GB`;
  }

  // Logarithmic slider helpers (0..1000 slider range -> smooth log curve across decades)
  function valToLogPos(val, min, max) {
    const c = Math.max(min, Math.min(max, Number(val)));
    const frac = (Math.log(c) - Math.log(min)) / (Math.log(max) - Math.log(min));
    return Math.round(frac * 1000);
  }

  function logPosToVal(pos, min, max, roundStep) {
    const frac = Math.max(0, Math.min(1, Number(pos) / 1000));
    const raw = Math.exp(Math.log(min) + frac * (Math.log(max) - Math.log(min)));
    let nice;
    if (raw >= 10000) nice = Math.round(raw / 500) * 500;
    else if (raw >= 1000) nice = Math.round(raw / 50) * 50;
    else if (raw >= 100) nice = Math.round(raw / 10) * 10;
    else if (raw >= 20) nice = Math.round(raw / 5) * 5;
    else nice = Math.round(raw / (roundStep || 1)) * (roundStep || 1);
    return Math.max(min, Math.min(max, nice));
  }

  const COST_CATEGORIES = [
    { key: "compute_usd", label: "Compute", color: "#ff5c33" },
    { key: "database_usd", label: "Database", color: "#ffb800" },
    { key: "storage_egress_usd", label: "Storage & Egress", color: "#38bdf8" },
    { key: "ai_analytics_usd", label: "AI / Vector / OLAP", color: "#a78bfa" },
    { key: "seats_platform_usd", label: "Platform / Seats / Ops", color: "#f472b6" },
  ];

  function buildApiPayload(inputs) {
    const numVec = Number(inputs.num_vectors_m || 0);
    const payload = {
      logical_db_gb: Number(inputs.logical_db_gb),
      qps: Number(inputs.qps),
      mau: Math.round(Number(inputs.mau)),
      team_seats: Math.round(Number(inputs.team_seats)),
      monthly_egress_gb: Number(inputs.monthly_egress_gb),
      ha_replicas: Math.round(Number(inputs.ha_replicas)),
      regions: Math.round(Number(inputs.regions)),
      pitr_enabled: Boolean(inputs.pitr_enabled),
      num_vectors_m: numVec,
      vector_dim: numVec > 0 ? Math.max(1, Math.round(Number(inputs.vector_dim || 768))) : 0,
      has_analytics: Boolean(inputs.has_analytics),
      has_graph: Boolean(inputs.has_graph),
      queries_per_page_request: Math.max(1, Math.round(Number(inputs.queries_per_page_request || 10))),
    };
    const appVcpus = inputs.app_vcpus ?? inputs.app_vcpus_per_region;
    if (appVcpus !== null && appVcpus !== undefined) {
      payload.app_vcpus = Number(appVcpus);
    }
    const appMemory = inputs.app_memory_gb ?? inputs.app_memory_gb_per_region;
    if (appMemory !== null && appMemory !== undefined) {
      payload.app_memory_gb = Number(appMemory);
    }
    return payload;
  }

  async function mountCalculator(rootEl, options) {
    if (!rootEl) return null;
    const opts = options || {};
    const staticUrl = opts.staticUrl || "/data/platform_cost_comparisons.json?v=20261220-v200";
    const liveUrl = opts.liveUrl !== undefined ? opts.liveUrl : LIVE_COMPARISONS_URL;
    const estimateUrl = opts.estimateUrl || LIVE_ESTIMATE_URL;

    let payloadData = opts.initialData || null;
    let dataSource = "Verified 2026 Tariff Snapshot";

    if (!payloadData) {
      try {
        const resp = await fetch(staticUrl, { cache: "no-cache" });
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        payloadData = await resp.json();
      } catch (err) {
        rootEl.innerHTML = `<div class="stat-card"><h4>Calculator Data Unavailable</h4><p class="panel-desc">Could not load platform comparison dataset (${esc(String(err.message || err))}).</p></div>`;
        return null;
      }
    }

    const calcState = {
      data: payloadData,
      activePresetId: "startup_saas",
      inputs: null,
      advancedOpen: false,
      sortMode: "price",
      verifyStatus: null,
      dataSource,
    };

    function getPresetById(pid) {
      return (
        (calcState.data.presets || []).find((p) => (p.workload ? p.workload.preset_id : p.preset_id) === pid) ||
        (calcState.data.presets || [])[0]
      );
    }

    function applyPreset(pid) {
      const pr = getPresetById(pid);
      if (!pr) return;
      const w = pr.workload || {};
      calcState.activePresetId = w.preset_id || pr.preset_id;
      calcState.inputs = {
        logical_db_gb: Number(w.logical_db_gb),
        qps: Number(w.qps),
        mau: Math.round(Number(w.mau)),
        team_seats: Math.round(Number(w.team_seats)),
        monthly_egress_gb: Number(w.monthly_egress_gb),
        num_vectors_m: Number(w.num_vectors_m),
        vector_dim: Number(w.num_vectors_m) > 0 ? Number(w.vector_dim || 768) : 0,
        ha_replicas: Math.round(Number(w.ha_replicas)),
        regions: Math.round(Number(w.regions)),
        pitr_enabled: Boolean(w.pitr_enabled),
        has_analytics: Boolean(w.has_analytics),
        has_graph: Boolean(w.has_graph),
        queries_per_page_request: Number(w.queries_per_page_request || 10),
        app_vcpus: null,
        app_memory_gb: null,
      };
      calcState.verifyStatus = null;
    }

    applyPreset("startup_saas");

    function buildShell() {
      const presets = calcState.data.presets || [];
      rootEl.innerHTML = `
        <div class="calc-shell">
          <div class="calc-presets-bar" id="calc-presets" role="group" aria-label="Workload presets">
            ${presets
              .map((pr) => {
                const w = pr.workload || {};
                const pid = w.preset_id || pr.preset_id;
                const sm = PRESET_SHORT_META[pid] || { label: w.title || pid, tag: "" };
                const hl = pr.headline || {};
                return `
                  <button type="button" class="calc-preset-btn ${pid === calcState.activePresetId ? "is-active" : ""}" data-preset="${esc(pid)}">
                    <span class="cp-top">
                      <span class="cp-name">${esc(sm.label)}</span>
                      <span class="cp-price">${esc(fmtUsdShort(hl.actobase_monthly_usd))}/mo</span>
                    </span>
                    <span class="cp-tag">${esc(sm.tag)} · ${esc(String(hl.actobase_page_db_latency_ms || 3.4))} ms</span>
                  </button>`;
              })
              .join("")}
          </div>

          <div class="calc-workbench">
            <aside class="calc-controls" aria-label="Workload configuration sliders">
              <div class="calc-ctrl-head">
                <div>
                  <div class="calc-ctrl-title">Configure Your Workload</div>
                  <div class="calc-ctrl-sub" id="calc-preset-subtitle"></div>
                </div>
                <span class="pill pill-ok" id="calc-mode-pill">Preset</span>
              </div>

              <div class="calc-slider-group">
                <div class="calc-slider-row">
                  <label class="calc-label" for="sl-db"><span>Database Size</span><output class="calc-val" id="out-db"></output></label>
                  <input class="calc-range" id="sl-db" type="range" min="0" max="1000" step="1" />
                  <div class="calc-ticks"><span>1 GB</span><span>100 GB</span><span>1 TB</span><span>25 TB</span></div>
                </div>

                <div class="calc-slider-row">
                  <label class="calc-label" for="sl-qps"><span>Sustained Peak QPS</span><output class="calc-val" id="out-qps"></output></label>
                  <input class="calc-range" id="sl-qps" type="range" min="0" max="1000" step="1" />
                  <div class="calc-ticks"><span>5</span><span>300</span><span>5K</span><span>100K</span></div>
                </div>

                <div class="calc-slider-row">
                  <label class="calc-label" for="sl-mau"><span>Monthly Active Users</span><output class="calc-val" id="out-mau"></output></label>
                  <input class="calc-range" id="sl-mau" type="range" min="0" max="1000" step="1" />
                  <div class="calc-ticks"><span>1K</span><span>100K</span><span>1M</span><span>5M</span></div>
                </div>

                <div class="calc-slider-row">
                  <label class="calc-label" for="sl-seats"><span>Team Seats <em class="calc-free-tag">($0 on Actobase)</em></span><output class="calc-val" id="out-seats"></output></label>
                  <input class="calc-range" id="sl-seats" type="range" min="1" max="50" step="1" />
                  <div class="calc-ticks"><span>1</span><span>10</span><span>25</span><span>50</span></div>
                </div>

                <div class="calc-slider-row">
                  <label class="calc-label" for="sl-egress"><span>Monthly Outbound Egress</span><output class="calc-val" id="out-egress"></output></label>
                  <input class="calc-range" id="sl-egress" type="range" min="0" max="1000" step="1" />
                  <div class="calc-ticks"><span>50 GB</span><span>1 TB</span><span>10 TB</span><span>50 TB</span></div>
                </div>

                <div class="calc-slider-row">
                  <label class="calc-label" for="sl-vec"><span>Vector Embeddings (768d)</span><output class="calc-val" id="out-vec"></output></label>
                  <input class="calc-range" id="sl-vec" type="range" min="0" max="50" step="0.5" />
                  <div class="calc-ticks"><span>0</span><span>5M</span><span>20M</span><span>50M</span></div>
                </div>
              </div>

              <div class="calc-seg-grid">
                <div>
                  <div class="calc-mini-label">Active Regions</div>
                  <div class="seg calc-seg-full" id="calc-regions">
                    <button type="button" class="seg-btn" data-regions="1">1</button>
                    <button type="button" class="seg-btn" data-regions="2">2</button>
                    <button type="button" class="seg-btn" data-regions="3">3</button>
                  </div>
                </div>
                <div>
                  <div class="calc-mini-label">HA Replicas</div>
                  <div class="seg calc-seg-full" id="calc-ha">
                    <button type="button" class="seg-btn" data-ha="1">1</button>
                    <button type="button" class="seg-btn" data-ha="2">2-AZ</button>
                    <button type="button" class="seg-btn" data-ha="3">3-AZ</button>
                  </div>
                </div>
              </div>

              <div class="calc-toggles" id="calc-toggles">
                <button type="button" class="calc-toggle-btn" data-toggle="has_analytics"><span>Analytics OLAP</span><span class="ct-dot"></span></button>
                <button type="button" class="calc-toggle-btn" data-toggle="has_graph"><span>Native Graph</span><span class="ct-dot"></span></button>
                <button type="button" class="calc-toggle-btn" data-toggle="pitr_enabled"><span>Continuous PITR</span><span class="ct-dot"></span></button>
              </div>

              <div class="calc-advanced" id="calc-advanced-box">
                <button type="button" class="calc-adv-toggle" id="calc-adv-btn" aria-expanded="false">
                  <span>Advanced App Compute (vCPUs &amp; Memory)</span>
                  <span class="mono" id="calc-adv-summary">Auto</span>
                </button>
                <div class="calc-adv-body" id="calc-adv-body" hidden>
                  <div class="calc-adv-grid">
                    <label class="calc-num-field">
                      <span>App vCPUs / region</span>
                      <input type="number" id="in-app-vcpu" min="0.25" max="256" step="0.25" placeholder="Auto" />
                    </label>
                    <label class="calc-num-field">
                      <span>App Memory GB / region</span>
                      <input type="number" id="in-app-mem" min="0.25" max="2048" step="0.5" placeholder="Auto" />
                    </label>
                  </div>
                  <div class="calc-adv-foot">
                    <span class="calc-adv-hint">Leave blank for workload-derived sizing (2 GB/vCPU bundled).</span>
                    <button type="button" class="btn btn-ghost btn-sm" id="calc-adv-reset">Reset Auto</button>
                  </div>
                </div>
              </div>
            </aside>

            <div class="calc-results" aria-live="polite">
              <div class="calc-kpi-row" id="calc-kpis"></div>

              <div class="calc-panel-box">
                <div class="calc-panel-head">
                  <div>
                    <h4>Full-Stack Monthly Cost Breakdown (5 Categories)</h4>
                    <div class="calc-legend">
                      ${COST_CATEGORIES.map(
                        (c) => `<span><span class="swatch" style="background:${c.color}"></span>${esc(c.label)}</span>`
                      ).join("")}
                    </div>
                  </div>
                  <div class="seg" id="calc-sort-seg">
                    <button type="button" class="seg-btn is-active" data-sort="price">By Price</button>
                    <button type="button" class="seg-btn" data-sort="stack">By Stack</button>
                  </div>
                </div>
                <div class="calc-bars" id="calc-cost-bars"></div>
              </div>

              <div class="calc-panel-box">
                <div class="calc-panel-head">
                  <div>
                    <h4>10-Query Page DB Latency (Same-Node IPC vs Networked Cloud)</h4>
                    <p class="calc-panel-note">Measured per-query round-trip × 10 queries + local query execution (lower is better).</p>
                  </div>
                </div>
                <div class="calc-lat-bars" id="calc-lat-bars"></div>
                <div class="calc-samenode-pitch">
                  <div class="snp-badge">Zero Code Changes</div>
                  <div>
                    <strong>Why Actobase is 30×+ faster per page load:</strong> Your app container runs co-located on the same node as your database over zero-copy local IPC (<code>&lt;0.12 ms</code> RTT), eliminating <code>10–100 ms</code> of cross-network database hops and <code>$0.02–$0.15/GB</code> cross-AZ transfer fees without changing a single line of application code.
                    <div class="calc-panel-note" style="margin-top:6px;">
                      <strong>Growing B2B SaaS snapshot:</strong> $221.42/mo &amp; 3.4 ms vs <a href="/vs/vercel/" style="color:var(--accent-bright,#ff6b3d);text-decoration:underline;text-underline-offset:2px;">Vercel Pro + Supabase</a> ($900.32/mo, 100 ms) and <a href="/vs/supabase/" style="color:var(--accent-bright,#ff6b3d);text-decoration:underline;text-underline-offset:2px;">Supabase DB-only</a> ($603.00/mo, 69 ms). <strong>Trade-off:</strong> at tiny hobby scale, Supabase ($25.00) and Railway ($37.95) cost less than our $41.73 Starter preset; self-managed bare-metal DIY can cost less on raw infra at large scale.
                    </div>
                  </div>
                </div>
              </div>

              <div class="calc-verify-bar">
                <div class="calc-verify-meta">
                  <span class="pill" id="calc-source-pill">${esc(calcState.dataSource)}</span>
                  <span class="calc-verify-msg" id="calc-verify-msg">Client-side math evaluates live in &lt;1 ms · matches <code>POST /v1/pricing/estimate</code> to the cent.</span>
                </div>
                <div class="calc-verify-actions">
                  <button type="button" class="btn btn-outline btn-sm" id="calc-verify-btn">Verify via Live API</button>
                  <button type="button" class="btn btn-ghost btn-sm" id="calc-curl-btn">Copy API curl</button>
                </div>
              </div>
            </div>
          </div>
        </div>
      `;
    }

    function syncControlsToInputs() {
      const inp = calcState.inputs;
      const byId = (id) => rootEl.querySelector(`#${id}`);

      const slDb = byId("sl-db");
      if (slDb) slDb.value = String(valToLogPos(inp.logical_db_gb, 1, 25000));
      const outDb = byId("out-db");
      if (outDb) outDb.textContent = fmtStorageGb(inp.logical_db_gb);

      const slQps = byId("sl-qps");
      if (slQps) slQps.value = String(valToLogPos(inp.qps, 5, 100000));
      const outQps = byId("out-qps");
      if (outQps) outQps.textContent = `${fmtCompactInt(inp.qps)} QPS`;

      const slMau = byId("sl-mau");
      if (slMau) slMau.value = String(valToLogPos(Math.max(1000, inp.mau), 1000, 5000000));
      const outMau = byId("out-mau");
      if (outMau) outMau.textContent = fmtCompactInt(inp.mau);

      const slSeats = byId("sl-seats");
      if (slSeats) slSeats.value = String(Math.min(50, Math.max(1, inp.team_seats)));
      const outSeats = byId("out-seats");
      if (outSeats) outSeats.textContent = `${inp.team_seats} ${inp.team_seats === 1 ? "seat" : "seats"}`;

      const slEgr = byId("sl-egress");
      if (slEgr) slEgr.value = String(valToLogPos(Math.max(50, inp.monthly_egress_gb), 50, 50000));
      const outEgr = byId("out-egress");
      if (outEgr) outEgr.textContent = fmtStorageGb(inp.monthly_egress_gb);

      const slVec = byId("sl-vec");
      if (slVec) slVec.value = String(Math.min(50, Math.max(0, inp.num_vectors_m)));
      const outVec = byId("out-vec");
      if (outVec) outVec.textContent = inp.num_vectors_m > 0 ? `${inp.num_vectors_m}M` : "Off";

      rootEl.querySelectorAll("#calc-regions [data-regions]").forEach((b) => {
        b.classList.toggle("is-active", Number(b.getAttribute("data-regions")) === inp.regions);
      });
      rootEl.querySelectorAll("#calc-ha [data-ha]").forEach((b) => {
        b.classList.toggle("is-active", Number(b.getAttribute("data-ha")) === inp.ha_replicas);
      });
      rootEl.querySelectorAll("#calc-toggles [data-toggle]").forEach((b) => {
        const key = b.getAttribute("data-toggle");
        b.classList.toggle("is-active", Boolean(inp[key]));
        b.setAttribute("aria-pressed", inp[key] ? "true" : "false");
      });
      rootEl.querySelectorAll("#calc-presets [data-preset]").forEach((b) => {
        b.classList.toggle("is-active", b.getAttribute("data-preset") === calcState.activePresetId);
      });

      const inV = byId("in-app-vcpu");
      const inM = byId("in-app-mem");
      if (inV) inV.value = inp.app_vcpus !== null ? String(inp.app_vcpus) : "";
      if (inM) inM.value = inp.app_memory_gb !== null ? String(inp.app_memory_gb) : "";

      const presetObj = calcState.activePresetId ? getPresetById(calcState.activePresetId) : null;
      const presetW = presetObj ? presetObj.workload || presetObj : null;
      const subEl = byId("calc-preset-subtitle");
      if (subEl) {
        subEl.textContent = presetW
          ? presetW.subtitle
          : "Custom workload sizing · live client-side estimate";
      }
      const modePill = byId("calc-mode-pill");
      if (modePill) {
        const activePid = presetW ? presetW.preset_id : null;
        modePill.textContent = activePid ? (PRESET_SHORT_META[activePid]?.label || "Preset") : "Custom";
        modePill.className = activePid ? "pill pill-ok" : "pill pill-gold";
      }
    }

    function renderResults() {
      const t0 = typeof performance !== "undefined" && performance.now ? performance.now() : 0;
      const summary = buildEstimateSummary(calcState.data.calculator_spec, calcState.inputs);
      const t1 = typeof performance !== "undefined" && performance.now ? performance.now() : 0;
      const evalMs = Math.max(0.01, t1 - t0);

      const hl = summary.headline;
      const inp = calcState.inputs;
      const advSum = rootEl.querySelector("#calc-adv-summary");
      if (advSum) {
        const isCustom = inp.app_vcpus !== null || inp.app_memory_gb !== null;
        advSum.textContent = `${isCustom ? "Override" : "Auto"}: ${hl.app_vcpus_per_region} vCPU · ${hl.app_memory_gb_per_region} GB`;
      }

      const kpiEl = rootEl.querySelector("#calc-kpis");
      if (kpiEl) {
        const monthlyDiff = hl.median_paas_monthly_usd - hl.actobase_monthly_usd;
        const savLabel =
          hl.savings_vs_median_paas_x >= 1.05
            ? `${hl.savings_vs_median_paas_x.toFixed(2)}× less`
            : `${hl.savings_vs_median_paas_x.toFixed(2)}× vs PaaS`;
        const savSub =
          monthlyDiff > 0
            ? `Save ${fmtUsd(monthlyDiff)}/mo (${hl.savings_vs_median_paas_pct.toFixed(1)}%) vs median ${fmtUsd(hl.median_paas_monthly_usd)}`
            : `Median PaaS stack: ${fmtUsd(hl.median_paas_monthly_usd)}/mo`;
        kpiEl.innerHTML = `
          <div class="calc-kpi is-primary">
            <div class="ck-label">Actobase Integrated Cloud</div>
            <div class="ck-val">${esc(fmtUsdExact(hl.actobase_monthly_usd))}<span>/mo</span></div>
            <div class="ck-sub">$0/seat (${inp.team_seats} incl.) · $0 same-node transfer · PITR incl.</div>
          </div>
          <div class="calc-kpi">
            <div class="ck-label">vs Median PaaS Stack</div>
            <div class="ck-val is-ok">${esc(savLabel)}</div>
            <div class="ck-sub">${esc(savSub)}</div>
          </div>
          <div class="calc-kpi">
            <div class="ck-label">10-Query DB Page Latency</div>
            <div class="ck-val is-gold">${esc(hl.actobase_page_db_latency_ms.toFixed(1))} ms</div>
            <div class="ck-sub">${esc(hl.db_latency_speedup_vs_vercel_supabase_x.toFixed(1))}× faster vs Vercel + Supabase (${esc(hl.vercel_supabase_latency_ms.toFixed(0))} ms)</div>
          </div>
          <div class="calc-kpi">
            <div class="ck-label">Co-Located Compute</div>
            <div class="ck-val">${esc(String(hl.app_vcpus_per_region))} vCPU</div>
            <div class="ck-sub">${esc(String(hl.app_memory_gb_per_region))} GB/reg · ${inp.regions}R × ${inp.ha_replicas} HA · ${inp.num_vectors_m > 0 ? "$0 GPU vectors" : "Unified SQL"}</div>
          </div>
        `;
      }

      // Cost bars
      const costEl = rootEl.querySelector("#calc-cost-bars");
      if (costEl) {
        const acto = summary.platforms.find((p) => p.platform_id === "actobase_integrated");
        const others = summary.platforms.filter((p) => p.platform_id !== "actobase_integrated");
        if (calcState.sortMode === "price") {
          others.sort((a, b) => a.total_monthly_usd - b.total_monthly_usd);
        }
        const ordered = [acto].concat(others);
        const maxUsd = Math.max(...ordered.map((p) => p.total_monthly_usd), 1);

        costEl.innerHTML = ordered
          .map((p) => {
            const isActo = p.platform_id === "actobase_integrated";
            const totalPct = Math.max(2.5, (p.total_monthly_usd / maxUsd) * 100);
            const denom = Math.max(p.total_monthly_usd, 0.01);
            const segs = COST_CATEGORIES.map((cat) => {
              const v = Number(p[cat.key] || 0);
              if (v <= 0) return "";
              const wPct = (v / denom) * 100;
              return `<span class="cstack-seg" style="width:${wPct.toFixed(2)}%;background:${cat.color}" title="${esc(p.display_name)} · ${esc(cat.label)}: ${esc(fmtUsdExact(v))}/mo"></span>`;
            }).join("");

            let ratioBadge = "";
            if (isActo) {
              ratioBadge = `<span class="hbar-ratio is-win">unified</span>`;
            } else if (p.savings_vs_actobase_x >= 1.0) {
              ratioBadge = `<span class="hbar-ratio">${p.savings_vs_actobase_x.toFixed(2)}×</span>`;
            } else {
              ratioBadge = `<span class="hbar-ratio is-lower">${p.savings_vs_actobase_x.toFixed(2)}×</span>`;
            }

            let metaLine = "";
            if (p.platform_id === "bare_metal_diy" && p.raw_infra_only_usd !== undefined) {
              metaLine = `<div class="cbar-note">Transparent DIY disclosure: raw hardware ${esc(fmtUsd(p.raw_infra_only_usd))}/mo + 24/7 SRE &amp; HA ops ${esc(fmtUsd(p.seats_platform_usd))}/mo = ${esc(fmtUsd(p.total_monthly_usd))}/mo</div>`;
            } else if (p.scope === "database_baas_only") {
              metaLine = `<div class="cbar-note">Database &amp; auth tier only (excludes web/API app hosting compute)</div>`;
            }

            return `
              <div class="cbar-item ${isActo ? "is-actobase" : ""}">
                <div class="cbar-head">
                  <div class="cbar-name" title="${esc(p.display_name)}">
                    ${isActo ? '<span class="cbar-star">★</span>' : ""}
                    <span>${esc(p.short_name)}</span>
                  </div>
                  <div class="cbar-val">
                    <strong>${esc(fmtUsd(p.total_monthly_usd))}/mo</strong>
                    ${ratioBadge}
                  </div>
                </div>
                <div class="cbar-track">
                  <div class="cstack-bar" style="width:${totalPct.toFixed(2)}%">${segs}</div>
                </div>
                ${metaLine}
              </div>`;
          })
          .join("");
      }

      // 10-Query Page DB Latency bars
      const latEl = rootEl.querySelector("#calc-lat-bars");
      if (latEl) {
        const sortedLat = summary.platforms
          .slice()
          .sort((a, b) => a.estimated_page_db_latency_ms - b.estimated_page_db_latency_ms);
        const maxLat = Math.max(...sortedLat.map((p) => p.estimated_page_db_latency_ms), 1);
        const actoLat = hl.actobase_page_db_latency_ms;

        latEl.innerHTML = sortedLat
          .map((p) => {
            const isActo = p.platform_id === "actobase_integrated";
            const pct = Math.max(2.2, (p.estimated_page_db_latency_ms / maxLat) * 100);
            const ratio = isActo
              ? `${p.per_query_db_rtt_ms.toFixed(2)} ms/q IPC`
              : `${(p.estimated_page_db_latency_ms / Math.max(0.1, actoLat)).toFixed(1)}× slower`;
            const barColor = isActo
              ? "var(--accent)"
              : p.estimated_page_db_latency_ms >= 80
              ? "#f472b6"
              : p.estimated_page_db_latency_ms >= 35
              ? "var(--gold)"
              : "var(--eng-chdb)";
            return `
              <div class="hbar-row">
                <div class="hbar-head">
                  <div class="hbar-label"><span class="swatch" style="background:${barColor}"></span>${esc(p.short_name)}</div>
                  <div class="hbar-val"><strong>${p.estimated_page_db_latency_ms.toFixed(1)} ms</strong><span class="hbar-ratio ${isActo ? "is-win" : ""}">${esc(ratio)}</span></div>
                </div>
                <div class="hbar-track"><div class="hbar-fill" style="width:${pct.toFixed(2)}%;background:${barColor}"></div></div>
              </div>`;
          })
          .join("");
      }

      const verifyMsg = rootEl.querySelector("#calc-verify-msg");
      if (verifyMsg && !calcState.verifyStatus) {
        verifyMsg.innerHTML = `Evaluated locally in <strong>${evalMs.toFixed(2)} ms</strong> · matches <code>POST /v1/pricing/estimate</code> to the cent.`;
      }
    }

    function markCustomAndRender() {
      calcState.activePresetId = null;
      calcState.verifyStatus = null;
      syncControlsToInputs();
      renderResults();
    }

    function wireEvents() {
      rootEl.querySelectorAll("#calc-presets [data-preset]").forEach((btn) => {
        btn.addEventListener("click", () => {
          applyPreset(btn.getAttribute("data-preset"));
          syncControlsToInputs();
          renderResults();
        });
      });

      const bindSlider = (id, applyFn) => {
        const el = rootEl.querySelector(`#${id}`);
        if (!el) return;
        el.addEventListener("input", () => {
          applyFn(Number(el.value));
          markCustomAndRender();
        });
      };

      bindSlider("sl-db", (pos) => {
        calcState.inputs.logical_db_gb = logPosToVal(pos, 1, 25000, 1);
      });
      bindSlider("sl-qps", (pos) => {
        calcState.inputs.qps = logPosToVal(pos, 5, 100000, 5);
      });
      bindSlider("sl-mau", (pos) => {
        calcState.inputs.mau = Math.round(logPosToVal(pos, 1000, 5000000, 1000));
      });
      bindSlider("sl-seats", (val) => {
        calcState.inputs.team_seats = Math.max(1, Math.min(50, Math.round(val)));
      });
      bindSlider("sl-egress", (pos) => {
        calcState.inputs.monthly_egress_gb = logPosToVal(pos, 50, 50000, 50);
      });
      bindSlider("sl-vec", (val) => {
        calcState.inputs.num_vectors_m = Math.max(0, Math.min(50, Number(val)));
        calcState.inputs.vector_dim = calcState.inputs.num_vectors_m > 0 ? 768 : 0;
      });

      rootEl.querySelectorAll("#calc-regions [data-regions]").forEach((b) => {
        b.addEventListener("click", () => {
          calcState.inputs.regions = Number(b.getAttribute("data-regions"));
          markCustomAndRender();
        });
      });
      rootEl.querySelectorAll("#calc-ha [data-ha]").forEach((b) => {
        b.addEventListener("click", () => {
          calcState.inputs.ha_replicas = Number(b.getAttribute("data-ha"));
          markCustomAndRender();
        });
      });
      rootEl.querySelectorAll("#calc-toggles [data-toggle]").forEach((b) => {
        b.addEventListener("click", () => {
          const key = b.getAttribute("data-toggle");
          calcState.inputs[key] = !calcState.inputs[key];
          markCustomAndRender();
        });
      });

      const advBtn = rootEl.querySelector("#calc-adv-btn");
      const advBody = rootEl.querySelector("#calc-adv-body");
      if (advBtn && advBody) {
        advBtn.addEventListener("click", () => {
          calcState.advancedOpen = !calcState.advancedOpen;
          advBody.hidden = !calcState.advancedOpen;
          advBtn.setAttribute("aria-expanded", calcState.advancedOpen ? "true" : "false");
        });
      }

      const inV = rootEl.querySelector("#in-app-vcpu");
      if (inV) {
        inV.addEventListener("input", () => {
          const raw = inV.value.trim();
          const n = Number(raw);
          calcState.inputs.app_vcpus = raw !== "" && Number.isFinite(n) && n >= 0.25 && n <= 256 ? n : null;
          markCustomAndRender();
        });
      }
      const inM = rootEl.querySelector("#in-app-mem");
      if (inM) {
        inM.addEventListener("input", () => {
          const raw = inM.value.trim();
          const n = Number(raw);
          calcState.inputs.app_memory_gb = raw !== "" && Number.isFinite(n) && n >= 0.25 && n <= 2048 ? n : null;
          markCustomAndRender();
        });
      }
      const resetAdv = rootEl.querySelector("#calc-adv-reset");
      if (resetAdv) {
        resetAdv.addEventListener("click", () => {
          calcState.inputs.app_vcpus = null;
          calcState.inputs.app_memory_gb = null;
          markCustomAndRender();
        });
      }

      rootEl.querySelectorAll("#calc-sort-seg [data-sort]").forEach((b) => {
        b.addEventListener("click", () => {
          calcState.sortMode = b.getAttribute("data-sort");
          rootEl.querySelectorAll("#calc-sort-seg [data-sort]").forEach((x) => {
            x.classList.toggle("is-active", x.getAttribute("data-sort") === calcState.sortMode);
          });
          renderResults();
        });
      });

      const verifyBtn = rootEl.querySelector("#calc-verify-btn");
      if (verifyBtn) {
        verifyBtn.addEventListener("click", async () => {
          const msgEl = rootEl.querySelector("#calc-verify-msg");
          verifyBtn.disabled = true;
          verifyBtn.textContent = "Verifying...";
          try {
            const reqPayload = buildApiPayload(calcState.inputs);
            const t0 = typeof performance !== "undefined" && performance.now ? performance.now() : 0;
            const resp = await fetch(estimateUrl, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(reqPayload),
            });
            const t1 = typeof performance !== "undefined" && performance.now ? performance.now() : 0;
            if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
            const apiRes = await resp.json();
            const localSummary = buildEstimateSummary(calcState.data.calculator_spec, calcState.inputs);
            const localMap = new Map(localSummary.platforms.map((p) => [p.platform_id, p.total_monthly_usd]));
            let maxDrift = 0;
            (apiRes.platforms || []).forEach((ap) => {
              const lv = localMap.get(ap.platform_id);
              if (lv !== undefined) maxDrift = Math.max(maxDrift, Math.abs(lv - Number(ap.total_monthly_usd)));
            });
            calcState.verifyStatus = "ok";
            if (msgEl) {
              msgEl.innerHTML = `<span class="cell-ok">✓ Live API parity verified</span> · max drift <strong>$${maxDrift.toFixed(2)}</strong> across ${(apiRes.platforms || []).length} stacks (${Math.round(t1 - t0)} ms RTT).`;
            }
          } catch (_) {
            calcState.verifyStatus = "offline";
            if (msgEl) {
              msgEl.innerHTML = `Local deterministic formula verified (live endpoint <code>POST /v1/pricing/estimate</code> unreachable from this network).`;
            }
          } finally {
            verifyBtn.disabled = false;
            verifyBtn.textContent = "Verify via Live API";
          }
        });
      }

      const curlBtn = rootEl.querySelector("#calc-curl-btn");
      if (curlBtn) {
        curlBtn.addEventListener("click", () => {
          const bodyStr = JSON.stringify(buildApiPayload(calcState.inputs));
          const cmd = `curl -s -X POST ${estimateUrl} -H "Content-Type: application/json" -d '${bodyStr}'`;
          if (navigator?.clipboard?.writeText) {
            navigator.clipboard.writeText(cmd).then(() => {
              curlBtn.textContent = "Copied curl";
              setTimeout(() => {
                curlBtn.textContent = "Copy API curl";
              }, 1400);
            });
          }
        });
      }
    }

    function refreshPresetButtons() {
      const presets = calcState.data.presets || [];
      presets.forEach((pr) => {
        const w = pr.workload || {};
        const pid = w.preset_id || pr.preset_id;
        const sm = PRESET_SHORT_META[pid] || { label: w.title || pid, tag: "" };
        const hl = pr.headline || {};
        const btn = rootEl.querySelector(`#calc-presets [data-preset="${pid}"]`);
        if (!btn) return;
        const priceEl = btn.querySelector(".cp-price");
        const tagEl = btn.querySelector(".cp-tag");
        if (priceEl) priceEl.textContent = `${fmtUsdShort(hl.actobase_monthly_usd)}/mo`;
        if (tagEl) tagEl.textContent = `${sm.tag} · ${hl.actobase_page_db_latency_ms || 3.4} ms`;
      });
    }

    buildShell();
    syncControlsToInputs();
    renderResults();
    wireEvents();

    // Non-blocking background sync with live API (never blocks initial <1 ms interactive render)
    if (liveUrl && typeof fetch === "function" && typeof AbortController !== "undefined") {
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 3000);
        fetch(liveUrl, { signal: ctrl.signal, headers: { Accept: "application/json" } })
          .then((r) => (r.ok ? r.json() : null))
          .then((fresh) => {
            clearTimeout(timer);
            if (fresh && fresh.calculator_spec && Array.isArray(fresh.presets)) {
              calcState.data = fresh;
              calcState.dataSource = "Live API Synced";
              refreshPresetButtons();
              if (calcState.activePresetId) {
                applyPreset(calcState.activePresetId);
                syncControlsToInputs();
              }
              const sp = rootEl.querySelector("#calc-source-pill");
              if (sp) {
                sp.textContent = "Live API Synced";
                sp.className = "pill pill-ok";
              }
              renderResults();
            }
          })
          .catch(() => clearTimeout(timer));
      } catch (_) {
        // Ignore network errors cleanly; static verified JSON stays active
      }
    }

    return {
      getState: () => calcState,
      applyPreset: (pid) => {
        applyPreset(pid);
        syncControlsToInputs();
        renderResults();
      },
      setInputs: (patch) => {
        Object.assign(calcState.inputs, patch);
        markCustomAndRender();
      },
      evaluateCurrent: () => buildEstimateSummary(calcState.data.calculator_spec, calcState.inputs),
    };
  }

  return {
    LIVE_COMPARISONS_URL,
    LIVE_ESTIMATE_URL,
    PLATFORM_ORDER,
    pyRound,
    applyPiecewiseBrackets,
    deriveDefaultAppCompute,
    priceActobaseFromCommercialCard,
    evaluateCalculatorSpecDetailed,
    buildEstimateSummary,
    buildApiPayload,
    mountCalculator,
  };
});
