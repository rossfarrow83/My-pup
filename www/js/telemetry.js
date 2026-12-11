/* Usage analytics (PostHog, EU hosting, and the optional first-party store) and error reports (Sentry).
   Each stays off until it is set up (config.js keys, or flags.analytics for the first-party store), so the prototype
   sends nothing anywhere. Event list and privacy rules: docs/analytics.md.

   Consent (PECR and GDPR): nothing about how someone uses the app is sent until they agree. The choice is asked on
   the Road and can be changed in Me (features/analytics); it is kept on this device (trialrun.analytics.v1, with the
   version of the wording and the time). Until they answer, events from the current page load wait in memory only
   (at most 50; never written to the device) and are sent only if they agree on that page load; "No thanks" or
   closing the page throws them away. After "No thanks" nothing is kept or sent.
   - Only events in the catalogue (features/analytics/catalogue.js) leave the device, with only their listed
     properties. Until the app has loaded the catalogue, a strict fallback lets through numbers, true/false and short
     codes with no spaces.
   - The only identifier is a random install id, made when someone agrees and deleted when they withdraw. It is never
     linked to an account.
   - PostHog loads only after consent, keeps its id in memory (no cookies), and has the page address, referrer and
     other automatic properties removed before anything is sent (links can carry invite codes). Session recording
     and autocapture are off. Turn on "Discard client IP data" in the PostHog project settings as well.
   - Sentry (errors only) sends no IP address or personal data (sendDefaultPii: false) and is not covered by the
     usage consent; see docs/analytics.md. */
(function () {
  "use strict";
  var cfg = window.TR_CONFIG || {};
  var KEY = "trialrun.analytics.v1";
  var VERSION = "analytics-1";   // change to ask everyone again (new wording, new purposes)
  var HOLD_MAX = 50;
  var held = [];      // events while the person has not answered yet: this page load, memory only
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

  if (cfg.sentryDsn) {
    load("https://browser.sentry-cdn.com/11.24.0/bundle.min.js", function () {
      if (!window.Sentry || typeof window.Sentry.init !== "function") return;
      window.Sentry.init({ dsn: cfg.sentryDsn, sendDefaultPii: false, tracesSampleRate: 0 });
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
      if (st === "unset") { if (held.length < HOLD_MAX) held.push(ev); return; }
      dispatch(ev);
    },
    // Whether anything is set up to receive events (PostHog's key, or a first-party store): only then is consent asked.
    available: available,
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
      if (granted) { startPosthog(rec.id); held.splice(0).forEach(dispatch); }
      else {
        held = []; stopPosthog();
        if (oldId) sinks.forEach(function (s) { try { if (s.forget) s.forget(oldId); } catch (e) { /* best effort */ } });
      }
      return consent();
    },
    // Set by the app (features/analytics): the catalogue filter, the context, and the first-party store.
    configure: function (o) {
      if (o && typeof o.clean === "function") clean = o.clean;
      if (o && typeof o.context === "function") context = o.context;
      if (o && o.sink && typeof o.sink.send === "function") sinks.push(o.sink);
    }
  };
})();
