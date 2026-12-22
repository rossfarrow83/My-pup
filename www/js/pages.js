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

  // Campaign updates and stretch goals (data/campaign-updates.json; edited in the admin console's Campaign tab) for
  // back.html and supporters.html. Only with the backers flag on; nothing shows when the file is empty or missing.
  // Built with textContent only: the file is ours, but nothing in it can add markup.
  function campaignUpdates(section) {
    var raw = window.TR_CONFIG || {};
    if (!section || !(raw.flags && raw.flags.backers === true)) return;
    fetch("data/campaign-updates.json", { cache: "no-cache", credentials: "same-origin" }).then(function (r) {
      return r.ok ? r.json() : null;
    }).then(function (d) {
      var items = (d && Array.isArray(d.items) ? d.items : []).filter(function (u) { return u && typeof u.title === "string" && u.title; }).slice(0, 30);
      if (!items.length) return;
      var list = section.querySelector(".updates");
      items.forEach(function (u) {
        var li = document.createElement("li"), h = document.createElement("h3"), meta = document.createElement("p");
        li.className = "card update" + (u.kind === "stretch" ? " stretch" : "");
        h.textContent = String(u.title).slice(0, 120);
        meta.className = "small";
        var when = /^\d{4}-\d{2}-\d{2}$/.test(String(u.date)) ? ukDate(u.date + "T12:00:00Z") : "";
        if (u.kind === "stretch") {
          var goal = typeof u.goal === "number" && u.goal > 0 ? "£" + u.goal.toLocaleString("en-GB") : "";
          meta.textContent = "Stretch goal" + (goal ? " at " + goal : "") + ": " + (u.reached ? "reached" : "not reached yet") + (when ? " · " + when : "");
        } else meta.textContent = when;
        li.appendChild(h); if (meta.textContent) li.appendChild(meta);
        if (typeof u.text === "string" && u.text) { var p = document.createElement("p"); p.textContent = u.text.slice(0, 1000); li.appendChild(p); }
        list.appendChild(li);
      });
      section.hidden = false;
    }).catch(function () { /* no updates: nothing to show */ });
  }

  // "Issued with <organisation>" on the certificate check (verify.html), only with the partners2 flag on in config.js
  // (docs/partners2.md). With it off, nothing more is loaded.
  (function partners2Verify() {
    var raw = window.TR_CONFIG || {};
    if (!(raw.flags && raw.flags.partners2 === true) || !document.getElementById("out") || !document.querySelector("form#check input#code")) return;
    var s = document.createElement("script"); s.type = "module"; s.src = "partners/verify-brand.js";
    document.head.appendChild(s);
  })();

  // The launch kit on join.html (docs/launch-kit.md), only with the launchKit flag on in config.js: its styles and
  // js/launch/join.js, which the page's own script then calls (window.TRLaunchJoin). With it off, nothing more loads.
  // The address is noted now, before the page's script tidies it, for the invite code and campaign tags.
  (function launchKitJoin() {
    var raw = window.TR_CONFIG || {};
    if (!(raw.flags && raw.flags.launchKit === true) || !document.querySelector("form#join") || !document.getElementById("confirm")) return;
    window.TRLaunchArrival = location.search;
    var l = document.createElement("link"); l.rel = "stylesheet"; l.href = "launch.css"; document.head.appendChild(l);
    var s = document.createElement("script"); s.type = "module"; s.src = "js/launch/join.js"; document.head.appendChild(s);
  })();

  window.TRPages = { PLACES: PLACES, placeName: function (id) { return NAMES[id] || ""; }, config: config, supabasePost: supabasePost, workerPost: workerPost, ukDate: ukDate,
    campaignUpdates: campaignUpdates };
})();
