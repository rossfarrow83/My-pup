/* Shared helpers for the public pages (join.html, verify.html). Plain fetch, no SDK, nothing stored in the browser. */
(function () {
  "use strict";
  // Same places, ids and names as www/content/en/places.json. Keep the two lists in step (tests/pages.js checks).
  var PLACES = [
    ["United Kingdom", [["eng", "England"], ["sco", "Scotland"], ["wal", "Wales"], ["ni", "Northern Ireland"]]],
    ["Europe", [["ie", "Republic of Ireland"], ["fr", "France"], ["nl", "Netherlands"], ["es", "Spain"], ["at", "Austria"]]],
    ["Germany", [["de-ni", "Lower Saxony"], ["de-hb", "Bremen"], ["de-be", "Berlin"], ["de-nw", "North Rhine-Westphalia"]]],
    ["Switzerland", [["ch-zh", "Canton Zurich"], ["ch-fr", "Canton Fribourg"], ["ch-ne", "Canton Neuchâtel"], ["ch-bs", "Canton Basel-Stadt"]]],
    ["North America", [["us", "United States"]]],
    ["Oceania", [["nz", "New Zealand"]]],
    ["Other", [["other", "Somewhere else"]]]
  ];
  var NAMES = {};
  PLACES.forEach(function (g) { g[1].forEach(function (p) { NAMES[p[0]] = p[1]; }); });

  // Settings come from config.js (window.TR_CONFIG). Empty values mean "not set up yet".
  function config() {
    var c = window.TR_CONFIG || {};
    var url = typeof c.supabaseUrl === "string" ? c.supabaseUrl.trim().replace(/\/+$/, "") : "";
    var key = typeof c.supabaseAnonKey === "string" ? c.supabaseAnonKey.trim() : "";
    var ts = typeof c.turnstileSiteKey === "string" ? c.turnstileSiteKey.trim() : "";
    var site = typeof c.siteUrl === "string" ? c.siteUrl.trim() : "";
    // https only, or a Supabase on this computer (supabase start; tests/integration), never plain http over a network.
    var ok = (/^https:\/\/[^\s/]+$/.test(url) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(url)) && key.length > 0;
    // waitlistUrl (the email Worker's /forms/waitlist) is used only together with a Turnstile site key: the Worker
    // checks the token on the server before it saves the row (docs/store-review.md).
    var wl = typeof c.waitlistUrl === "string" ? c.waitlistUrl.trim() : "";
    if (!/^https:\/\/[^\s"<>]+$/.test(wl)) wl = "";
    return { ready: ok, supabaseUrl: ok ? url : "", anonKey: ok ? key : "", turnstileSiteKey: ts, siteUrl: site, waitlistUrl: ts ? wl : "" };
  }

  // POST JSON to one of our Workers (no keys). Resolves to the Response; rejects on network failure or timeout.
  function workerPost(url, body) {
    var ctl = typeof AbortController === "function" ? new AbortController() : null;
    var timer = ctl ? setTimeout(function () { ctl.abort(); }, 15000) : 0;
    return fetch(url, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), credentials: "omit", cache: "no-store", signal: ctl ? ctl.signal : undefined
    }).finally(function () { clearTimeout(timer); });
  }

  // POST JSON to Supabase REST. Resolves to the Response; rejects on network failure or timeout.
  function supabasePost(cfg, path, body, extraHeaders) {
    var ctl = typeof AbortController === "function" ? new AbortController() : null;
    var timer = ctl ? setTimeout(function () { ctl.abort(); }, 15000) : 0;
    var headers = { "apikey": cfg.anonKey, "Authorization": "Bearer " + cfg.anonKey, "Content-Type": "application/json" };
    for (var k in extraHeaders || {}) headers[k] = extraHeaders[k];
    return fetch(cfg.supabaseUrl + path, {
      method: "POST", headers: headers, body: JSON.stringify(body), credentials: "omit", cache: "no-store", signal: ctl ? ctl.signal : undefined
    }).finally(function () { clearTimeout(timer); });
  }

  // "9 Dec 2026", in UK time, without relying on the browser's month names.
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function ukDate(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    try {
      var parts = {};
      new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", day: "numeric", month: "numeric", year: "numeric" })
        .formatToParts(d).forEach(function (p) { parts[p.type] = p.value; });
      return Number(parts.day) + " " + MONTHS[Number(parts.month) - 1] + " " + parts.year;
    } catch (e) {
      return d.getUTCDate() + " " + MONTHS[d.getUTCMonth()] + " " + d.getUTCFullYear();
    }
  }

  window.TRPages = { PLACES: PLACES, placeName: function (id) { return NAMES[id] || ""; }, config: config, supabasePost: supabasePost, workerPost: workerPost, ukDate: ukDate };
})();
