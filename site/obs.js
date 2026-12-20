/* Actobase lightweight zero-PII client diagnostics (<2 KB, no 3rd-party calls) */
(function (w, d) {
  "use strict";
  var MAX = 50, buf = [], vitals = { cls: 0, inp_ms: 0, lcp_ms: 0 };
  var rel = (d.currentScript && d.currentScript.getAttribute("data-release")) || "v2.4.5";
  function clean(s) {
    return String(s || "").replace(/[\u0000-\u001f\u007f]/g, " ").slice(0, 180);
  }
  function push(type, msg, extra) {
    var ev = {
      event_type: clean(type),
      route: clean(w.location ? w.location.pathname : "/"),
      message: clean(msg),
      cls: +vitals.cls.toFixed(6),
      inp_ms: Math.round(vitals.inp_ms),
      release: clean(rel),
      ts: Date.now()
    };
    if (extra && extra.lcp_ms) ev.lcp_ms = Math.round(extra.lcp_ms);
    if (buf.length >= MAX) buf.shift();
    buf.push(ev);
  }
  w.addEventListener("error", function (e) {
    push("error", (e && e.message) || "script_error");
  });
  w.addEventListener("unhandledrejection", function (e) {
    var r = e && e.reason;
    push("unhandledrejection", (r && r.message) || r || "promise_rejection");
  });
  if (w.PerformanceObserver) {
    var obs = function (type, opts, fn) {
      try {
        var po = new w.PerformanceObserver(function (list) {
          list.getEntries().forEach(fn);
        });
        po.observe(Object.assign({ type: type, buffered: true }, opts || {}));
      } catch (_) {}
    };
    obs("layout-shift", null, function (e) {
      if (!e.hadRecentInput) vitals.cls += e.value || 0;
    });
    obs("largest-contentful-paint", null, function (e) {
      vitals.lcp_ms = e.startTime || 0;
    });
    obs("event", { durationThreshold: 40 }, function (e) {
      if ((e.duration || 0) > vitals.inp_ms) vitals.inp_ms = e.duration;
    });
  }
  w.__actoObs = {
    release: rel,
    vitals: vitals,
    events: buf,
    snapshot: function () {
      return { release: rel, vitals: Object.assign({}, vitals), count: buf.length, events: buf.slice() };
    }
  };
})(window, document);
