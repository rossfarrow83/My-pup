/* Usage analytics (PostHog, EU hosting, and the optional first-party store) and error reports (Sentry).
   Each stays off until it is set up (config.js keys, or flags.analytics for the first-party store), so the prototype
   sends nothing anywhere. Event list and privacy rules: docs/analytics.md.

   Consent (PECR and GDPR): nothing about how someone uses the app is sent until they agree. The choice is asked on
   the Road and can be changed in Me (features/analytics); it is kept on this device (trialrun.analytics.v1, with the
   version of the wording and the time). Until they answer, events wait (at most 50, for at most an hour) in memory
   and in this tab's session storage (trialrun.analytics.held.v1), so a page reload such as the course choice's does
   not lose them, and are sent only if they agree; "No thanks", closing the tab or an hour without an answer throws
   them away. They are never sent without consent. After "No thanks" nothing is kept or sent.
   - Only events in the catalogue (features/analytics/catalogue.js) leave the device, with only their listed
     properties. Until the app has loaded the catalogue, a strict fallback lets through numbers, true/false and short
     codes with no spaces.
   - The only identifier is a random install id, made when someone agrees and deleted when they withdraw. It is never
     linked to an account.
   - PostHog loads only after consent, keeps its id in memory (no cookies), and has the page address, referrer and
     other automatic properties removed before anything is sent (links can carry invite codes). Session recording
     and autocapture are off. Turn on "Discard client IP data" in the PostHog project settings as well.
   - Sentry (errors only) is not covered by the usage consent; see docs/analytics.md. Each report is rebuilt from an
     allow-list and scrubbed before it is sent (below, "Error reports"): no IP address, no address query or #fragment,
     no email, code, name or anything typed. */
(function () {
  "use strict";
  var cfg = window.TR_CONFIG || {};
  var KEY = "trialrun.analytics.v1";
  var VERSION = "analytics-1";   // change to ask everyone again (new wording, new purposes)
  var HOLD_MAX = 50;
  var HOLD_KEY = "trialrun.analytics.held.v1", HOLD_FOR = 60 * 60 * 1000;
  var held = [];      // events while the person has not answered yet (also in this tab's session storage)
  var heldSince = 0;  // when the first of them was held
  var sinks = [];     // other destinations: { send(name, props, context, installId), forget(installId) }
  var clean = null;   // the catalogue filter, set by the app: (name, props) -> { name, props } or null
  var context = null; // () -> { species, place, locale }, set by the app
  var ph = null, phStarted = false, phQueue = [];

  function load(src, onload) {
    var s = document.createElement("script");
    s.src = src; s.async = true; s.crossOrigin = "anonymous"; s.onload = onload;
    s.onerror = function () { /* blocked or offline: carry on silently */ };
    document.head.appendChild(s);
  }

  /* ---------- The consent record ---------- */
  function readRecord() {
    try { var v = JSON.parse(localStorage.getItem(KEY) || "null"); return v && typeof v === "object" && !Array.isArray(v) ? v : null; } catch (e) { return null; }
  }
  function writeRecord(v) { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch (e) { /* kept for this visit only */ } }
  var memRecord = null;   // if storage is blocked, the choice still holds for this visit
  function record() { return readRecord() || memRecord; }
  function consent() { var r = record(); if (!r || r.version !== VERSION) return "unset"; return r.granted === true && r.id ? "granted" : "declined"; }
  function randomId() {
    try { if (window.crypto && crypto.randomUUID) return crypto.randomUUID(); } catch (e) { /* fall through */ }
    var b = new Uint8Array(16); (window.crypto || window.msCrypto).getRandomValues(b);
    b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
    var h = Array.prototype.map.call(b, function (x) { return (x + 256).toString(16).slice(1); }).join("");
    return h.slice(0, 8) + "-" + h.slice(8, 12) + "-" + h.slice(12, 16) + "-" + h.slice(16, 20) + "-" + h.slice(20);
  }

  /* ---------- Events waiting for an answer: this tab only ----------
     Kept in sessionStorage (gone when the tab closes) so that a reload, such as the one the course choice makes,
     does not lose them; dropped after an hour, on "No thanks", and as soon as an answer is recorded. Never sent
     without consent: restored only while the answer is still unset. */
  function saveHeld() {
    try {
      if (held.length) sessionStorage.setItem(HOLD_KEY, JSON.stringify({ since: heldSince, events: held }));
      else sessionStorage.removeItem(HOLD_KEY);
    } catch (e) { /* memory only */ }
  }
  function dropHeld() { held = []; heldSince = 0; saveHeld(); }
  function shortCode(v) { return typeof v === "string" && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,39}$/.test(v); }
  function restoreHeld() {
    var v = null;
    try { v = JSON.parse(sessionStorage.getItem(HOLD_KEY) || "null"); } catch (e) { v = null; }
    var now = Date.now();
    if (!v || !Array.isArray(v.events) || typeof v.since !== "number" || consent() !== "unset" || !(now - v.since < HOLD_FOR) || v.since > now + 60000) return dropHeld();
    heldSince = v.since;
    v.events.slice(0, HOLD_MAX).forEach(function (e) {
      var ev = e && fallbackClean(e.name, e.props && typeof e.props === "object" ? e.props : {});
      if (!ev) return;
      var ctx = {}, c = (e.context && typeof e.context === "object") ? e.context : {};
      ["species", "place", "locale"].forEach(function (k) { if (shortCode(c[k])) ctx[k] = c[k]; });
      held.push({ name: ev.name, props: ev.props, context: ctx });
    });
    saveHeld();
  }

  /* ---------- PostHog: only after consent ---------- */
  var AUTO = /^\$(current_url|pathname|host|referrer|referring_domain|initial_|search_engine|raw_user_agent|session_entry|prev_pageview|ip|geoip)/;
  function scrub(props) {
    var out = {};
    for (var k in props || {}) if (!AUTO.test(k) && k !== "$set" && k !== "$set_once" && k !== "title") out[k] = props[k];
    return out;
  }
  function startPosthog(id) {
    if (!cfg.posthogKey || phStarted) return;
    phStarted = true;
    var host = cfg.posthogHost || "https://eu.i.posthog.com";
    load(host.replace(".i.posthog.com", "-assets.i.posthog.com") + "/static/array.js", function () {
      if (!window.posthog || typeof window.posthog.init !== "function" || consent() !== "granted") return;
      window.posthog.init(cfg.posthogKey, {
        api_host: host,
        persistence: "memory",
        bootstrap: { distinctID: id },
        autocapture: false,
        capture_pageview: false,
        capture_pageleave: false,
        disable_session_recording: true,
        disable_surveys: true,
        mask_all_text: true,
        ip: false,
        property_denylist: ["$current_url", "$pathname", "$host", "$referrer", "$referring_domain", "$initial_current_url", "$initial_referrer", "$initial_referring_domain", "title"],
        sanitize_properties: function (p) { return scrub(p); },
        before_send: function (ev) { if (!ev) return ev; ev.properties = scrub(ev.properties); delete ev.$set; delete ev.$set_once; return ev; }
      });
      ph = window.posthog;
      phQueue.splice(0).forEach(function (e) { ph.capture(e[0], e[1]); });
    });
  }
  function stopPosthog() {
    phQueue = [];
    if (ph) { try { ph.opt_out_capturing(); ph.reset(); } catch (e) { /* nothing more to do */ } }
    ph = null; phStarted = false;
  }

  /* ---------- Sending ---------- */
  function available() { return !!cfg.posthogKey || sinks.length > 0; }
  function fallbackClean(name, props) {
    if (typeof name !== "string" || !/^[a-z][a-z0-9_]{1,39}$/.test(name)) return null;
    var out = {};
    for (var k in props || {}) {
      var v = props[k];
      if ((typeof v === "number" && isFinite(v)) || typeof v === "boolean" || (typeof v === "string" && /^([A-Za-z0-9][A-Za-z0-9_.:-]{0,39})?$/.test(v))) out[k] = v;
    }
    return { name: name, props: out };
  }
  function dispatch(ev) {
    var id = (record() || {}).id;
    if (cfg.posthogKey) {
      var p = {}; for (var k in ev.props) p[k] = ev.props[k]; for (var c in ev.context) p[c] = ev.context[c];
      if (ph) ph.capture(ev.name, p); else if (phQueue.length < 100) phQueue.push([ev.name, p]);
    }
    sinks.forEach(function (s) { try { s.send(ev.name, ev.props, ev.context, id); } catch (e) { /* never break the app */ } });
  }

  if (consent() === "granted") startPosthog(record().id);
  restoreHeld();

  /* ---------- Error reports (Sentry): nothing personal leaves the device ----------
     An allow-list, not a deny-list: a report is rebuilt from the few parts listed here (the error's type, message and
     stack, the page without its query or #fragment, the browser and a short trail of navigation, taps and requests),
     and everything else the SDK adds (user, IP, tags, extra data, headers, cookies, console messages, form values) is
     dropped. The text that is kept is scrubbed too:
     - addresses lose their query and fragment: hand-over links (#take=), invite, partner, pilot and backer codes,
       sign-in links (?code=, token_hash, access_token) become "#take=[redacted]" and so on;
     - email addresses, long tokens, codes such as ABCD2345XY, values after "name=" and long numbers are replaced;
     - anything typed in a field on the page, and the names the app knows (yours, your household's, your puppy's,
       your area, your account's email; set by features/privacy.js), is replaced wherever it appears.
     Sentry SDK 11 no longer reads sendDefaultPii: its dataCollection option says what is collected, and is set to
     nothing below (and infer_ip "never" is forced on each report). tests/privacy.js checks the reports really sent. */
  var REDACTED = "[redacted]";
  var sensitiveFns = [];
  function textFields() {
    var out = [];
    try {
      var els = document.querySelectorAll("input, textarea, [contenteditable]");
      for (var i = 0; i < els.length; i++) {
        var el = els[i], t = (el.type || "").toLowerCase();
        if (/^(checkbox|radio|button|submit|reset|range|color|file|hidden|image)$/.test(t)) continue;
        out.push(el.isContentEditable ? el.textContent : el.value);
      }
    } catch (e) { /* no document */ }
    return out;
  }
  function knownValues() {
    var vals = textFields();
    sensitiveFns.forEach(function (fn) { try { vals = vals.concat(fn() || []); } catch (e) { /* skip */ } });
    try { var u = window.TRCloud && window.TRCloud.user && window.TRCloud.user(); if (u && u.email) vals.push(u.email); } catch (e) { /* skip */ }
    var seen = {}, out = [];
    vals.forEach(function (v) {
      if (typeof v !== "string") return;
      v = v.trim();
      if (v.length < 2 || v.length > 200 || seen[v.toLowerCase()]) return;
      seen[v.toLowerCase()] = true; out.push(v);
      // each word of a name as well ("Zelda Quartermaine" -> "Zelda", "Quartermaine"), but not of addresses
      if (/\s/.test(v) && v.length <= 80 && !/:\/\/|@/.test(v)) v.split(/[^0-9A-Za-zÀ-ɏͰ-ϿЀ-ӿ'-]+/).forEach(function (w) {
        if (w.length >= 3 && !seen[w.toLowerCase()]) { seen[w.toLowerCase()] = true; out.push(w); }
      });
    });
    return out.sort(function (a, b) { return b.length - a.length; });
  }
  function escRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
  // A route without its value: "#me" stays, "#invite=ABCD2345XY" becomes "#invite=[redacted]", anything else goes.
  function cleanHash(h) {
    var m = /^#?([A-Za-z][A-Za-z0-9_-]{0,30})(=?)/.exec(h || "");
    if (!m) return h ? "#" + REDACTED : "";
    return "#" + m[1] + (m[2] || h.length > m[0].length + 1 ? "=" + REDACTED : "");
  }
  function cleanPath(p) {
    return String(p || "").split("/").map(function (seg) {
      return /@|%40/.test(seg) || /[A-Za-z0-9_-]{20,}/.test(seg) || /\d{6,}/.test(seg) || /^(?=.*\d)(?=.*[A-Z])[A-Z0-9]{6,}$/.test(seg) ? REDACTED : seg;
    }).join("/");
  }
  // An address keeps its origin and path; query values and the fragment's value are removed.
  function cleanUrl(u) {
    if (typeof u !== "string" || !u) return u;
    var m = /^([a-z][a-z0-9+.-]*:\/\/[^/?#]*)?([^?#]*)(\?[^#]*)?(#.*)?$/i.exec(u);
    if (!m) return REDACTED;
    var q = m[3] ? "?" + m[3].slice(1).split("&").map(function (kv) { var k = kv.split("=")[0]; return /^[A-Za-z0-9_.-]{1,40}$/.test(k) ? k + "=" + REDACTED : REDACTED; }).join("&") : "";
    return (m[1] || "").replace(/\/\/[^@/]*@/, "//") + cleanPath(m[2]) + q + (m[4] ? cleanHash(m[4]) : "");
  }
  function scrubText(s, known) {
    if (s == null) return s;
    s = String(s).slice(0, 2000);
    s = s.replace(/\b(?:https?|capacitor|file|blob|wss?):\/\/[^\s"'<>()`]+/gi, function (u) { return cleanUrl(u); });
    s = s.replace(/(^|[\s"'(])((?:\.{0,2}\/)?[\w./-]*)(\?[^\s"'<>()#]*)?(#[^\s"'<>()]*)/g, function (all, pre, path, q, h) {
      return pre + path + (q ? cleanUrl("x" + q).slice(1) : "") + cleanHash(h);
    });
    s = s.replace(/[?&][A-Za-z0-9_.-]{1,40}=[^&\s"'<>()#]*/g, function (kv) { return kv.split("=")[0] + "=" + REDACTED; });
    s = s.replace(/[^\s@"'<>()[\]:;,]+@[^\s@"'<>()[\]:;,]+\.[A-Za-z]{2,}/g, "[email]");
    s = s.replace(/\b([A-Za-z_][\w.-]{0,40})=(?!\[)[^\s&#"'<>(),;]+/g, "$1=" + REDACTED);   // refresh=..., code=... outside an address
    s = s.replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*/g, "[token]");
    s = s.replace(/[A-Za-z0-9_-]{24,}/g, "[token]");
    s = s.replace(/\b(?=[A-Z0-9-]*\d)(?=[A-Z0-9-]*[A-Z])[A-Z0-9]{3,}(?:-[A-Z0-9]{3,})+\b|\b(?=[A-Z0-9]*\d)(?=[A-Z0-9]*[A-Z])[A-Z0-9]{6,}\b/g, "[code]");
    s = s.replace(/\b(?=[\w-]*\d[\w-]*\d)(?=[\w-]*[A-Za-z])[A-Za-z0-9_-]{10,}\b/g, "[code]");
    s = s.replace(/\+?\d[\d ()-]{5,}\d/g, "[number]");
    (known || []).forEach(function (v) {
      try { s = s.replace(new RegExp("(^|[^\\p{L}\\p{N}])" + escRe(v) + "(?=$|[^\\p{L}\\p{N}])", "giu"), "$1" + REDACTED); }
      catch (e) { s = s.split(v).join(REDACTED); }
    });
    return s.slice(0, 500);
  }
  var IDENT = /^[A-Za-z_$<][\w$.<>\[\]\/ -]{0,99}$/;
  function scrubFrame(f, known) {
    var o = {};
    if (typeof f.filename === "string") o.filename = cleanUrl(f.filename);
    if (typeof f.abs_path === "string") o.abs_path = cleanUrl(f.abs_path);
    if (typeof f.function === "string") o["function"] = IDENT.test(f["function"]) ? scrubText(f["function"], known) : "?";
    ["lineno", "colno"].forEach(function (k) { if (typeof f[k] === "number") o[k] = f[k]; });
    if (typeof f.in_app === "boolean") o.in_app = f.in_app;
    return o;
  }
  function scrubException(x, known) {
    var o = { type: typeof x.type === "string" && /^[A-Za-z_$][\w$.]{0,60}$/.test(x.type) ? x.type : "Error", value: scrubText(x.value, known) };
    if (x.mechanism) o.mechanism = { type: String(x.mechanism.type || "generic").slice(0, 40), handled: x.mechanism.handled !== false };
    if (x.stacktrace && Array.isArray(x.stacktrace.frames)) o.stacktrace = { frames: x.stacktrace.frames.slice(-50).map(function (f) { return scrubFrame(f || {}, known); }) };
    return o;
  }
  // Breadcrumbs: only these kinds, with only these details. Console messages are never kept.
  function scrubCrumb(b, known) {
    if (!b || typeof b !== "object") return null;
    var c = String(b.category || ""), o = { timestamp: b.timestamp, category: c };
    if (b.level) o.level = String(b.level).slice(0, 10);
    if (b.type) o.type = String(b.type).slice(0, 20);
    var d = b.data || {};
    if (c === "navigation") { o.data = { from: cleanUrl(String(d.from || "")), to: cleanUrl(String(d.to || "")) }; return o; }
    if (c === "fetch" || c === "xhr") {
      o.data = { method: String(d.method || "").slice(0, 10), url: cleanUrl(String(d.url || "")) };
      if (typeof d.status_code === "number") o.data.status_code = d.status_code;
      return o;
    }
    if (/^ui\./.test(c)) {
      // "div#acct > button.btn[aria-label="Remove Ada"]": keep the tags, ids and classes, drop every attribute value
      o.message = scrubText(String(b.message || "").replace(/\[[^\]]*\]/g, ""), known);
      return o;
    }
    if (c === "sentry.event" || c === "sentry.transaction") { o.message = scrubText(b.message, known); return o; }
    return null;
  }
  var KEEP = ["event_id", "timestamp", "level", "platform", "release", "environment", "dist", "logger"];
  function scrubEvent(ev) {
    if (!ev || typeof ev !== "object" || ev.type === "transaction") return null;
    var known = knownValues(), out = {};
    KEEP.forEach(function (k) { if (ev[k] !== undefined) out[k] = ev[k]; });
    if (ev.sdk) out.sdk = { name: ev.sdk.name, version: ev.sdk.version, settings: { infer_ip: "never" } };
    if (ev.message != null) out.message = scrubText(typeof ev.message === "string" ? ev.message : ev.message.formatted || ev.message.message, known);
    if (ev.exception && Array.isArray(ev.exception.values)) out.exception = { values: ev.exception.values.slice(-5).map(function (x) { return scrubException(x || {}, known); }) };
    var href = (ev.request && ev.request.url) || (window.location && location.href) || "";
    out.request = { url: cleanUrl(href) };
    var ua = ev.request && ev.request.headers && ev.request.headers["User-Agent"];
    if (typeof ua === "string") out.request.headers = { "User-Agent": ua.slice(0, 300) };
    if (ev.contexts && ev.contexts.trace) out.contexts = { trace: { trace_id: ev.contexts.trace.trace_id, span_id: ev.contexts.trace.span_id } };
    if (Array.isArray(ev.breadcrumbs)) out.breadcrumbs = ev.breadcrumbs.map(function (b) { return scrubCrumb(b, known); }).filter(Boolean).slice(-30);
    if (typeof ev.transaction === "string") out.transaction = cleanUrl(scrubText(ev.transaction, known));
    return out;
  }
  if (cfg.sentryDsn) {
    load("https://browser.sentry-cdn.com/11.24.0/bundle.min.js", function () {
      if (!window.Sentry || typeof window.Sentry.init !== "function") return;
      var S = window.Sentry;
      S.init({
        dsn: cfg.sentryDsn,
        sendDefaultPii: false,   // read by SDKs before 11
        dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false,
          graphQL: { document: false, variables: false }, genAI: { inputs: false, outputs: false }, mcp: { inputs: false, outputs: false },
          databaseQueryData: false, queues: false, stackFrameVariables: false, frameContextLines: 0 },
        tracesSampleRate: 0,
        maxBreadcrumbs: 30,
        // No session pings (they would carry an IP address marker); crash reports only.
        integrations: function (list) { return list.filter(function (i) { return !/^(BrowserSession|Replay|Feedback)/.test(i.name); }); },
        beforeBreadcrumb: function (b) { return scrubCrumb(b, knownValues()); },
        beforeSend: function (ev) { try { return scrubEvent(ev); } catch (e) { return null; } },
        beforeSendTransaction: function () { return null; }
      });
    });
  }

  window.TRTelemetry = {
    enabled: !!cfg.posthogKey,
    VERSION: VERSION,
    // Record a product event, e.g. track("trial_finished", { days: 3 }). Sent only with consent; see the top of this file.
    track: function (name, props) {
      if (!available()) return;
      var st = consent();
      if (st === "declined") return;
      var ev = (clean || fallbackClean)(name, props || {});
      if (!ev) return;
      var ctx = {}; try { ctx = context ? context() || {} : {}; } catch (e) { ctx = {}; }
      ev = { name: ev.name, props: ev.props, context: ctx };
      if (st === "unset") {
        if (heldSince && !(Date.now() - heldSince < HOLD_FOR)) dropHeld();
        if (held.length < HOLD_MAX) { if (!held.length) heldSince = Date.now(); held.push(ev); saveHeld(); }
        return;
      }
      dispatch(ev);
    },
    // Whether anything is set up to receive events (PostHog's key, or a first-party store): only then is consent asked.
    available: available,
    // Whether an event of that name is waiting for the answer (features/analytics: a milestone already waiting is not
    // counted again after a reload, since its once-only marks are kept on the device only after a Yes).
    waiting: function (name) { return held.some(function (e) { return e.name === name; }); },
    // "granted", "declined" or "unset" (never asked, or asked with older wording).
    consent: consent,
    record: function () { var r = record(); return r ? { granted: r.granted === true, version: r.version, at: r.at || 0 } : null; },
    installId: function () { return consent() === "granted" ? record().id : null; },
    // The person's answer. Agreeing makes a new random install id and sends what is waiting; saying no or withdrawing
    // deletes the id, throws away anything waiting and asks each destination to forget that id.
    setConsent: function (granted) {
      var before = record(), oldId = before && before.id;
      var rec = granted ? { granted: true, version: VERSION, at: Date.now(), id: oldId && before.granted ? oldId : randomId() } : { granted: false, version: VERSION, at: Date.now() };
      memRecord = rec; writeRecord(rec);
      var waiting = held.splice(0); dropHeld();
      if (granted) { startPosthog(rec.id); waiting.forEach(dispatch); }
      else {
        stopPosthog();
        if (oldId) sinks.forEach(function (s) { try { if (s.forget) s.forget(oldId); } catch (e) { /* best effort */ } });
      }
      return consent();
    },
    // Set by the app (features/analytics): the catalogue filter, the context, and the first-party store.
    // features/privacy.js adds sensitive: () => [names and other values to keep out of error reports].
    configure: function (o) {
      if (o && typeof o.clean === "function") clean = o.clean;
      if (o && typeof o.context === "function") context = o.context;
      if (o && o.sink && typeof o.sink.send === "function") sinks.push(o.sink);
      if (o && typeof o.sensitive === "function") sensitiveFns.push(o.sensitive);
    },
    // The error report scrubber, for tests/privacy.js: scrub.event(sentryEvent), scrub.text("..."), scrub.url("...").
    scrub: {
      event: function (ev) { return scrubEvent(ev); },
      crumb: function (b) { return scrubCrumb(b, knownValues()); },
      text: function (s) { return scrubText(s, knownValues()); },
      url: cleanUrl
    }
  };
})();

/* Start-up watchdog (docs/robustness.md): if the app never starts because a file of it did not arrive (a first visit
   on a bad connection, before the service worker has kept a copy), say so with Try again instead of leaving
   "Loading…" on the screen for ever. Here, in a classic script, because a module that cannot be fetched stops
   main.js and everything it imports. Fixed English, as main.js loadFailed: the wording files may be what is missing.
   It only replaces the start-up "Loading…" (#view .loading), never a screen the app has drawn. */
(function () {
  "use strict";
  var shown = false;
  function stuck(slow) {
    var v = document.getElementById("view");
    if (shown || !v || !document.getElementById("app") || !v.querySelector(".loading") || (window.TR && (window.TR.interactive || window.TR.ready))) return;
    shown = true;
    v.innerHTML = '<div class="card"><h1 class="h2">' + (slow ? "This is taking a long time" : "Could not load the course") + '</h1><p>Check your connection and try again.</p><button class="btn" type="button" data-retry>Try again</button></div>';
    v.querySelector("[data-retry]").addEventListener("click", function () { location.reload(); });
  }
  window.addEventListener("error", function (e) {
    var s = e && e.target;
    if (s && s.tagName === "SCRIPT" && /\/js\/app\/main\.js(\?|$)/.test(s.src || "")) stuck(false);
  }, true);
  window.addEventListener("load", function () { setTimeout(function () { stuck(true); }, 20000); });
})();
