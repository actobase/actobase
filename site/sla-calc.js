/* Interactive SLA Credit & Error-Budget Calculator (unified 9990/9950/9900 bps curve) */
(function () {
  "use strict";

  const MONTH_MINUTES = 30 * 24 * 60; // 43,200 minutes per 30-day billing month

  function computeSla(monthlyUsd, targetPct, downtimeMin) {
    const fee = Math.max(0, Number(monthlyUsd) || 0);
    const target = Number(targetPct) || 99.9;
    const down = Math.min(MONTH_MINUTES, Math.max(0, Number(downtimeMin) || 0));

    const budgetMin = MONTH_MINUTES * (1 - target / 100);
    const uptimePct = Math.max(0, Math.min(100, ((MONTH_MINUTES - down) / MONTH_MINUTES) * 100));
    const uptimeBps = Math.floor(uptimePct * 100 + 1e-9);
    const budgetUsedPct = budgetMin > 0 ? (down / budgetMin) * 100 : 0;

    let creditPct = 0;
    let tierLabel = "Within SLA";
    if (uptimeBps >= 9990) {
      creditPct = 0;
      tierLabel = "Within SLA (>= 99.90%)";
    } else if (uptimeBps >= 9950) {
      creditPct = 10;
      tierLabel = "Tier 1 credit (99.50%–<99.90%)";
    } else if (uptimeBps >= 9900) {
      creditPct = 25;
      tierLabel = "Tier 2 credit (99.00%–<99.50%)";
    } else {
      creditPct = 50;
      tierLabel = "Tier 3 cap (< 99.00%)";
    }

    const creditUsd = (fee * creditPct) / 100;
    return {
      budgetMin,
      uptimePct,
      budgetUsedPct,
      creditPct,
      creditUsd,
      tierLabel,
      netUsd: Math.max(0, fee - creditUsd),
    };
  }

  function formatDuration(mins) {
    const totalSec = Math.round(Math.max(0, mins) * 60);
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    if (m >= 60) {
      const h = Math.floor(m / 60);
      const rm = m % 60;
      return h + "h " + rm + "m";
    }
    return m + "m " + String(s).padStart(2, "0") + "s";
  }

  function init() {
    const root = document.getElementById("sla-calc-root");
    if (!root) return;

    const planEl = document.getElementById("sla-plan");
    const targetEl = document.getElementById("sla-target");
    const rangeEl = document.getElementById("sla-down-range");
    const numEl = document.getElementById("sla-down-num");
    const outUptime = document.getElementById("sla-out-uptime");
    const outBudget = document.getElementById("sla-out-budget");
    const outRate = document.getElementById("sla-out-rate");
    const outCredit = document.getElementById("sla-out-credit");
    const outTier = document.getElementById("sla-out-tier");
    const outBar = document.getElementById("sla-budget-bar");

    if (!planEl || !targetEl || !rangeEl || !numEl) return;

    function update(fromNum) {
      const rawDown = fromNum ? Number(numEl.value) : Number(rangeEl.value);
      const clampedDown = Number.isFinite(rawDown) ? Math.min(720, Math.max(0, rawDown)) : 0;
      rangeEl.value = String(clampedDown);
      numEl.value = String(clampedDown);

      const res = computeSla(planEl.value, targetEl.value, clampedDown);
      outUptime.textContent = res.uptimePct.toFixed(3) + "%";
      outBudget.textContent =
        Math.round(res.budgetUsedPct) + "% (" + formatDuration(clampedDown) + " / " + formatDuration(res.budgetMin) + ")";
      outRate.textContent = res.creditPct + "%";
      outCredit.textContent = "$" + res.creditUsd.toFixed(2);
      outTier.textContent = res.tierLabel;

      const pctWidth = Math.min(100, Math.max(0, res.budgetUsedPct));
      outBar.style.width = pctWidth.toFixed(1) + "%";
      outBar.classList.toggle("is-warn", res.budgetUsedPct > 75 && res.creditPct === 0);
      outBar.classList.toggle("is-breach", res.creditPct > 0);
    }

    planEl.addEventListener("change", () => update(false));
    targetEl.addEventListener("change", () => update(false));
    rangeEl.addEventListener("input", () => update(false));
    numEl.addEventListener("input", () => update(true));
    update(false);
  }

  const api = { computeSla, formatDuration, MONTH_MINUTES };
  if (typeof globalThis !== "undefined") {
    globalThis.ActobaseSlaCalc = api;
  }
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  if (typeof document !== "undefined") {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", init);
    } else {
      init();
    }
  }
})();
