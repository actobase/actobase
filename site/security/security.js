/* Actobase Stage-0 Trust Center (/security/) — Theme Toggle & CAIQ-Lite Filter */
(() => {
  "use strict";

  const themeBtn = document.getElementById("theme-toggle");
  function applyTheme(t) {
    const next = t === "light" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    if (themeBtn) themeBtn.textContent = next === "dark" ? "Light" : "Dark";
  }

  let saved = null;
  try {
    saved = localStorage.getItem("acto-theme");
  } catch (_) {}
  applyTheme(saved === "light" ? "light" : "dark");

  if (themeBtn) {
    themeBtn.addEventListener("click", () => {
      const cur = document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark";
      const next = cur === "dark" ? "light" : "dark";
      applyTheme(next);
      try {
        localStorage.setItem("acto-theme", next);
      } catch (_) {}
    });
  }

  const buttons = Array.from(document.querySelectorAll("[data-caiq-filter]"));
  const rows = Array.from(document.querySelectorAll("tr[data-caiq-status]"));
  const countEl = document.getElementById("caiq-visible-count");

  function setFilter(status) {
    let visible = 0;
    rows.forEach((row) => {
      const match = status === "all" || row.getAttribute("data-caiq-status") === status;
      row.hidden = !match;
      if (match) visible += 1;
    });
    buttons.forEach((b) => {
      const active = b.getAttribute("data-caiq-filter") === status;
      b.classList.toggle("is-active", active);
      b.setAttribute("aria-pressed", active ? "true" : "false");
    });
    if (countEl) {
      countEl.textContent = `Showing ${visible} of ${rows.length} controls`;
    }
  }

  buttons.forEach((btn) => {
    btn.addEventListener("click", () => {
      setFilter(btn.getAttribute("data-caiq-filter") || "all");
    });
  });
})();
