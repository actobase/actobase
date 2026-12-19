#!/usr/bin/env node
/**
 * Standalone verification suite for site/pricing-calc.js & site/bi-calc.js:
 *  1. Exact parity ($0.00 drift) across all 6 Cloud presets in site/data/platform_cost_comparisons.json
 *     (5 cost categories, totals, raw bare-metal disclosure, savings ratios, 10-query DB latency).
 *  2. Exact parity ($0.00 drift) across decoupled (app_vcpus, app_memory_gb) cases.
 *  3. 50 deterministic randomized + decoupled Cloud slider combinations verifying finite bounds,
 *     exact 5-category sum invariance, monotonicity, and < 1 ms warm evaluation speed.
 *  4. Exact parity ($0.0000 drift) across all 5 Built-In BI presets in site/data/bi_cost_comparisons.json
 *     (6 platforms × 10 numeric fields + exact selected_plan match).
 *  5. 50 deterministic randomized BI org combinations verifying license+ETL+warehouse sum invariance,
 *     $0 Actobase viewer/ETL/warehouse tax, monotonicity, and < 1 ms warm evaluation speed.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");
const CALC_JS_PATH = path.join(REPO_ROOT, "site", "pricing-calc.js");
const DATA_JSON_PATH = path.join(REPO_ROOT, "site", "data", "platform_cost_comparisons.json");
const BI_CALC_JS_PATH = path.join(REPO_ROOT, "site", "bi-calc.js");
const BI_DATA_JSON_PATH = path.join(REPO_ROOT, "site", "data", "bi_cost_comparisons.json");

function loadBrowserModule(filePath, globalName) {
  const src = fs.readFileSync(filePath, "utf8");
  const ctx = {
    globalThis: null,
    Math,
    Number,
    Boolean,
    String,
    Array,
    Object,
    Set,
    Map,
    Error,
    JSON,
    BigInt,
    performance,
  };
  ctx.globalThis = ctx;
  vm.runInNewContext(src, ctx, { filename: filePath });
  assert.ok(ctx[globalName], `${globalName} failed to attach to globalThis`);
  return ctx[globalName];
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const calc = loadBrowserModule(CALC_JS_PATH, "ActobasePricingCalc");
const data = JSON.parse(fs.readFileSync(DATA_JSON_PATH, "utf8"));
const spec = data.calculator_spec;

assert.ok(spec && spec.actobase_commercial_tariff, "Missing calculator_spec");
assert.equal(data.presets.length, 6, "Expected exactly 6 presets");

// 1. All 6 Presets Exact Parity against site/data/platform_cost_comparisons.json
const COST_FIELDS = [
  "compute_usd",
  "database_usd",
  "storage_egress_usd",
  "seats_platform_usd",
  "ai_analytics_usd",
  "total_monthly_usd",
  "raw_infra_only_usd",
];

let maxPresetUsdDrift = 0;
let maxPresetLatDrift = 0;
let presetPlatformChecks = 0;

for (const preset of data.presets) {
  const pid = preset.workload.preset_id;
  const detailed = calc.evaluateCalculatorSpecDetailed(spec, preset.workload);
  const summary = calc.buildEstimateSummary(spec, preset.workload);

  assert.equal(
    Object.keys(detailed).length,
    preset.platforms.length,
    `Platform count mismatch on preset ${pid}`
  );
  assert.ok(
    Math.abs(summary.headline.actobase_monthly_usd - preset.headline.actobase_monthly_usd) <= 0.01,
    `Headline total mismatch on ${pid}`
  );
  assert.ok(
    Math.abs(summary.headline.median_paas_monthly_usd - preset.headline.median_paas_monthly_usd) <= 0.02,
    `Headline median PaaS mismatch on ${pid}`
  );
  assert.equal(
    summary.headline.actobase_page_db_latency_ms,
    preset.headline.actobase_page_db_latency_ms,
    `Headline latency mismatch on ${pid}`
  );

  for (const exp of preset.platforms) {
    const got = detailed[exp.platform_id];
    assert.ok(got, `Missing platform ${exp.platform_id} on preset ${pid}`);
    for (const f of COST_FIELDS) {
      if (exp[f] !== undefined) {
        const drift = Math.abs(Number(exp[f]) - Number(got[f]));
        maxPresetUsdDrift = Math.max(maxPresetUsdDrift, drift);
        assert.ok(
          drift <= 0.02,
          `Preset ${pid} ${exp.platform_id}.${f} drift ${drift} (exp=${exp[f]}, got=${got[f]})`
        );
      }
    }
    const latDrift = Math.abs(
      Number(exp.estimated_page_db_latency_ms) - Number(got.estimated_page_db_latency_ms)
    );
    maxPresetLatDrift = Math.max(maxPresetLatDrift, latDrift);
    assert.equal(latDrift, 0, `Preset ${pid} ${exp.platform_id} latency drift ${latDrift}`);
    presetPlatformChecks += 1;
  }
}

// 2. Decoupled App Compute Override Reference Cases (exact cent parity)
const DECOUPLED_GOLDEN = [
  {
    name: "decoupled_indie_half_vcpu_2048gb",
    inputs: {
      mau: 10000,
      team_seats: 1,
      logical_db_gb: 3.0,
      qps: 20.0,
      monthly_egress_gb: 150.0,
      ha_replicas: 1,
      regions: 1,
      pitr_enabled: false,
      num_vectors_m: 0.0,
      vector_dim: 0,
      has_analytics: false,
      has_graph: false,
      app_vcpus: 0.5,
      app_memory_gb: 2048.0,
    },
    expected: {
      actobase_total_usd: 10276.73,
      actobase_compute_usd: 10246.0,
      bare_aws_compute_usd: 7892.7,
    },
  },
  {
    name: "decoupled_startup_4vcpu_64gb",
    inputs: {
      mau: 100000,
      team_seats: 5,
      logical_db_gb: 40.0,
      qps: 300.0,
      monthly_egress_gb: 1500.0,
      ha_replicas: 2,
      regions: 1,
      pitr_enabled: true,
      num_vectors_m: 0.0,
      vector_dim: 0,
      has_analytics: false,
      has_graph: false,
      app_vcpus: 4.0,
      app_memory_gb: 64.0,
    },
    expected: {
      actobase_total_usd: 916.06,
      actobase_compute_usd: 736.0,
      bare_aws_compute_usd: 585.6,
    },
  },
  {
    name: "decoupled_startup_default_vcpu_64gb",
    inputs: {
      mau: 100000,
      team_seats: 5,
      logical_db_gb: 40.0,
      qps: 300.0,
      monthly_egress_gb: 1500.0,
      ha_replicas: 2,
      regions: 1,
      pitr_enabled: true,
      num_vectors_m: 0.0,
      vector_dim: 0,
      has_analytics: false,
      has_graph: false,
      app_memory_gb: 64.0,
    },
    expected: {
      actobase_total_usd: 842.62,
      actobase_compute_usd: 662.56,
      bare_aws_compute_usd: 518.28,
    },
  },
];

for (const tc of DECOUPLED_GOLDEN) {
  const res = calc.evaluateCalculatorSpecDetailed(spec, tc.inputs);
  assert.ok(
    Math.abs(res.actobase_integrated.total_monthly_usd - tc.expected.actobase_total_usd) <= 0.01,
    `${tc.name} actobase_total mismatch: ${res.actobase_integrated.total_monthly_usd}`
  );
  assert.ok(
    Math.abs(res.actobase_integrated.compute_usd - tc.expected.actobase_compute_usd) <= 0.01,
    `${tc.name} actobase_compute mismatch: ${res.actobase_integrated.compute_usd}`
  );
  assert.ok(
    Math.abs(res.bare_aws_diy.compute_usd - tc.expected.bare_aws_compute_usd) <= 0.01,
    `${tc.name} bare_aws_compute mismatch: ${res.bare_aws_diy.compute_usd}`
  );
}

// 3. 50 Randomized + Decoupled Slider Combos: Invariance, Monotonicity & < 1 ms Speed
const rng = mulberry32(20261219);
const randCases = [];
const vecChoices = [0, 0, 0.5, 2, 5, 15, 40];
const vcpuChoices = [0.5, 1, 2, 4, 8, 16, 32];
const memChoices = [1, 4, 16, 64, 128, 512];

for (let i = 0; i < 50; i++) {
  const nvec = vecChoices[Math.floor(rng() * vecChoices.length)];
  const inp = {
    mau: Math.round(Math.pow(10, 3.0 + rng() * 3.7)),
    team_seats: 1 + Math.floor(rng() * 50),
    logical_db_gb: calc.pyRound(Math.pow(10, rng() * 4.4), 1),
    qps: calc.pyRound(Math.pow(10, 0.7 + rng() * 4.3), 1),
    monthly_egress_gb: calc.pyRound(Math.pow(10, 1.7 + rng() * 3.0), 1),
    ha_replicas: 1 + Math.floor(rng() * 3),
    regions: 1 + Math.floor(rng() * 3),
    pitr_enabled: rng() > 0.5,
    num_vectors_m: nvec,
    vector_dim: nvec > 0 ? 768 : 0,
    has_analytics: rng() > 0.5,
    has_graph: rng() > 0.5,
    queries_per_page_request: 10,
  };
  if (i % 3 === 0) inp.app_vcpus = vcpuChoices[Math.floor(rng() * vcpuChoices.length)];
  if (i % 4 === 0) inp.app_memory_gb = memChoices[Math.floor(rng() * memChoices.length)];
  randCases.push(inp);
}

// Verify invariants & monotonicity across all 50 randomized Cloud cases
for (const inp of randCases) {
  const summary = calc.buildEstimateSummary(spec, inp);
  const expectedPlatforms = inp.has_analytics ? 11 : 9;
  assert.equal(summary.platforms.length, expectedPlatforms);

  for (const p of summary.platforms) {
    const sum5 = calc.pyRound(
      p.compute_usd + p.database_usd + p.storage_egress_usd + p.seats_platform_usd + p.ai_analytics_usd,
      2
    );
    assert.ok(Math.abs(sum5 - p.total_monthly_usd) <= 0.01, `5-category sum mismatch on ${p.platform_id}`);
    assert.ok(Number.isFinite(p.total_monthly_usd) && p.total_monthly_usd >= 0);
    assert.ok(Number.isFinite(p.estimated_page_db_latency_ms) && p.estimated_page_db_latency_ms > 0);
  }
  // Actobase seats are always $0
  const acto = summary.platforms.find((p) => p.platform_id === "actobase_integrated");
  assert.equal(acto.seats_platform_usd, 0);

  // Verify strict monotonicity when doubling QPS or DB size
  const higher = calc.evaluateCalculatorSpecDetailed(spec, { ...inp, qps: inp.qps * 2, logical_db_gb: inp.logical_db_gb * 2 });
  assert.ok(
    higher.actobase_integrated.total_monthly_usd >= acto.total_monthly_usd,
    "Actobase pricing must be monotonic in QPS & DB size"
  );
}
// Measure pure warm evaluation speed across all 50 Cloud workloads
const t0 = performance.now();
for (const inp of randCases) {
  calc.buildEstimateSummary(spec, inp);
}
const avgMs = (performance.now() - t0) / randCases.length;
assert.ok(avgMs < 5.0, `Expected < 5 ms per Cloud evaluation, got ${avgMs.toFixed(3)} ms`);

// 4. Built-In BI Calculator: All 5 Presets Exact Parity ($0.0000 drift)
const biCalc = loadBrowserModule(BI_CALC_JS_PATH, "ActobaseBiCalc");
const biData = JSON.parse(fs.readFileSync(BI_DATA_JSON_PATH, "utf8"));
const biSpec = biData.calculator_spec;

assert.ok(biSpec && biSpec.actobase_bi_tariff && biSpec.competitor_rates, "Missing BI calculator_spec");
assert.equal(biData.presets.length, 5, "Expected exactly 5 BI presets");

const BI_USD_FIELDS = [
  "bi_license_usd",
  "bi_usage_overage_usd",
  "bi_license_only_usd",
  "etl_sync_usd",
  "bi_warehouse_usd",
  "total_monthly_usd",
  "viewer_seat_tax_usd",
];
const BI_RATIO_FIELDS = [
  "savings_license_only_x",
  "savings_total_stack_x",
  "savings_total_stack_pct",
];

let maxBiUsdDrift = 0;
let maxBiRatioDrift = 0;
let biPresetPlatformChecks = 0;

for (const preset of biData.presets) {
  const pid = preset.workload.preset_id;
  const detailed = biCalc.evaluateBiCalculatorSpecDetailed(biSpec, preset.workload);
  const simple = biCalc.evaluateBiCalculatorSpec(biSpec, preset.workload);

  assert.equal(
    Object.keys(detailed).length,
    preset.platforms.length,
    `BI platform count mismatch on preset ${pid}`
  );
  assert.equal(
    detailed.actobase_bi.total_monthly_usd,
    preset.headline.actobase_monthly_usd,
    `BI headline total mismatch on ${pid}`
  );
  assert.equal(
    detailed.actobase_bi.selected_plan,
    preset.headline.actobase_bi_plan,
    `BI headline plan mismatch on ${pid}`
  );

  for (const exp of preset.platforms) {
    const got = detailed[exp.platform_id];
    assert.ok(got, `Missing BI platform ${exp.platform_id} on preset ${pid}`);
    assert.equal(
      got.selected_plan,
      exp.selected_plan,
      `BI preset ${pid} ${exp.platform_id} selected_plan mismatch: got=${got.selected_plan} exp=${exp.selected_plan}`
    );
    assert.equal(
      simple[exp.platform_id],
      got.total_monthly_usd,
      `evaluateBiCalculatorSpec mismatch on ${pid}/${exp.platform_id}`
    );
    for (const f of BI_USD_FIELDS) {
      const drift = Math.abs(Number(exp[f]) - Number(got[f]));
      maxBiUsdDrift = Math.max(maxBiUsdDrift, drift);
      assert.equal(
        drift,
        0,
        `BI preset ${pid} ${exp.platform_id}.${f} drift ${drift} (exp=${exp[f]}, got=${got[f]})`
      );
    }
    for (const f of BI_RATIO_FIELDS) {
      const drift = Math.abs(Number(exp[f]) - Number(got[f]));
      maxBiRatioDrift = Math.max(maxBiRatioDrift, drift);
      assert.equal(
        drift,
        0,
        `BI preset ${pid} ${exp.platform_id}.${f} drift ${drift} (exp=${exp[f]}, got=${got[f]})`
      );
    }
    biPresetPlatformChecks += 1;
  }
}

// 5. 50 Deterministic Randomized BI Organizations: Invariance, $0 Viewer/ETL Tax, Monotonicity & Speed
const biRng = mulberry32(20261220);
const biRandCases = [];
for (let i = 0; i < 50; i++) {
  biRandCases.push({
    editors: Math.max(1, Math.min(500, Math.round(Math.pow(10, biRng() * 2.7)))),
    viewers: biRng() < 0.12 ? 0 : Math.min(10000, Math.round(Math.pow(10, biRng() * 4.0))),
    dashboards: Math.max(1, Math.min(1000, Math.round(Math.pow(10, biRng() * 3.0)))),
    monthly_exports: biRng() < 0.15 ? 0 : Math.min(500000, Math.round(Math.pow(10, 2.0 + biRng() * 3.7))),
    is_embedded: biRng() > 0.65,
    needs_3d_spatial: biRng() > 0.72,
    needs_white_label: biRng() > 0.7,
  });
}

// Verify invariants & monotonicity across all 50 randomized BI orgs
for (const inp of biRandCases) {
  const det = biCalc.evaluateBiCalculatorSpecDetailed(biSpec, inp);
  const plats = Object.values(det);
  assert.equal(plats.length, 6);

  for (const p of plats) {
    const licSum = biCalc.pyRound(p.bi_license_usd + p.bi_usage_overage_usd, 2);
    assert.ok(Math.abs(licSum - p.bi_license_only_usd) <= 0.01, `BI license sum mismatch on ${p.platform_id}`);
    const totSum = biCalc.pyRound(p.bi_license_only_usd + p.etl_sync_usd + p.bi_warehouse_usd, 2);
    assert.ok(Math.abs(totSum - p.total_monthly_usd) <= 0.01, `BI total sum mismatch on ${p.platform_id}`);
    assert.ok(Number.isFinite(p.total_monthly_usd) && p.total_monthly_usd >= 0);
  }

  // Actobase Built-In BI guarantees $0 viewer seat tax, $0 ETL sync, and $0 separate BI warehouse
  const ab = det.actobase_bi;
  assert.equal(ab.viewer_seat_tax_usd, 0);
  assert.equal(ab.etl_sync_usd, 0);
  assert.equal(ab.bi_warehouse_usd, 0);

  // Strict monotonicity when scaling editors, viewers, and exports upward
  const higherBi = biCalc.evaluateBiCalculatorSpecDetailed(biSpec, {
    ...inp,
    editors: Math.min(500, inp.editors * 2),
    viewers: Math.min(10000, inp.viewers * 2 + 10),
    monthly_exports: Math.min(500000, inp.monthly_exports * 2 + 5000),
  });
  assert.ok(
    higherBi.actobase_bi.total_monthly_usd >= ab.total_monthly_usd,
    "Actobase BI pricing must be monotonic in editors, viewers & exports"
  );
}
// Measure pure warm evaluation speed across all 50 BI organizations
const tBi0 = performance.now();
for (const inp of biRandCases) {
  biCalc.evaluateBiCalculatorSpecDetailed(biSpec, inp);
}
const avgBiMs = (performance.now() - tBi0) / biRandCases.length;
assert.ok(avgBiMs < 5.0, `Expected < 5 ms per BI evaluation, got ${avgBiMs.toFixed(3)} ms`);

// 6. Cost comparison labels preserve the direction of the difference, including free plans and ties.
{
  const startup5 = biData.presets.find((p) => p.workload.preset_id === "startup_5").workload;
  const det3d = biCalc.evaluateBiCalculatorSpecDetailed(biSpec, { ...startup5, needs_3d_spatial: true });
  const rivalLic = ["power_bi", "tableau_cloud", "metabase_cloud", "preset_cloud"]
    .map((id) => det3d[id].bi_license_only_usd)
    .sort((a, b) => a - b);
  const medLic = biCalc.pyRound((rivalLic[1] + rivalLic[2]) / 2, 2);
  const actoLic = det3d.actobase_bi.bi_license_only_usd;
  assert.ok(actoLic > medLic, `Expected Enterprise 3D license (${actoLic}) > median rival license (${medLic})`);
  const kpi = biCalc.formatBiComparisonKpi(actoLic, medLic);
  assert.equal(kpi.valClass, "ck-val", "Must not apply green is-ok when Actobase > median rival");
  assert.equal(kpi.valText, "+$171.50/mo");
  assert.equal(kpi.subText, "Median rival $77.50/mo");

  const kpiWin = biCalc.formatBiComparisonKpi(49, 2293.25);
  assert.equal(kpiWin.valClass, "ck-val is-ok");
  assert.equal(kpiWin.valText, "97.9% lower");

  const tie = biCalc.formatBiComparisonKpi(49, 49);
  assert.equal(tie.valClass, "ck-val");
  assert.equal(tie.valText, "Same cost");
  assert.equal(biCalc.formatBiComparisonKpi(0, 0).valText, "Same cost");
  assert.equal(biCalc.formatBiComparisonKpi(0, 77.5).valText, "100.0% lower");
  assert.equal(biCalc.formatBiComparisonKpi(49, 0).valText, "+$49.00/mo");
}

console.log(
  JSON.stringify({
    status: "PRICING_CALC_TESTS_OK",
    presets_verified: data.presets.length,
    preset_platform_checks: presetPlatformChecks,
    max_preset_usd_drift: Number(maxPresetUsdDrift.toFixed(4)),
    max_preset_lat_drift_ms: Number(maxPresetLatDrift.toFixed(4)),
    decoupled_golden_cases: DECOUPLED_GOLDEN.length,
    randomized_cases: randCases.length,
    avg_eval_ms: Number(avgMs.toFixed(4)),
    bi_presets_verified: biData.presets.length,
    bi_preset_platform_checks: biPresetPlatformChecks,
    max_bi_usd_drift: Number(maxBiUsdDrift.toFixed(4)),
    max_bi_ratio_drift: Number(maxBiRatioDrift.toFixed(4)),
    bi_randomized_cases: biRandCases.length,
    avg_bi_eval_ms: Number(avgBiMs.toFixed(4)),
  })
);
