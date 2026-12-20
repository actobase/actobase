/* Shared theme toggle for static pages using the canonical Actobase topbar. */
(function () {
  "use strict";
  var KEY = "acto-theme";
  var root = document.documentElement;
  function currentTheme() {
    return root.dataset.theme === "light" ? "light" : "dark";
  }
  function sync(btn) {
    if (!btn) return;
    var light = currentTheme() === "light";
    btn.textContent = light ? "Dark" : "Light";
    btn.setAttribute("aria-label", light ? "Switch to dark theme" : "Switch to light theme");
  }
  var btn = document.getElementById("theme-toggle");
  if (!btn || btn.dataset.actoThemeBound === "1") return;
  btn.dataset.actoThemeBound = "1";
  sync(btn);
  btn.addEventListener("click", function () {
    var next = currentTheme() === "light" ? "dark" : "light";
    root.dataset.theme = next;
    try { localStorage.setItem(KEY, next); } catch (_) {}
    sync(btn);
  });
})();
