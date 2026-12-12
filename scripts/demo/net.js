/* The demo's network (docs/demo.md): loaded by every page of the demo build (scripts/demo.mjs) before anything else,
   after demo-kit/standins.js (tests/lib/standin-answers.js, the same answers tests/all-flags.js uses) and
   demo-kit/sample-data.js. Never part of www/.
   - fetch() to any other origin is answered here, in the page, by the stand-ins: nothing leaves the browser. Requests
     to the demo's own files go through as usual. The page's Content-Security-Policy (connect-src 'self') blocks
     anything that slips past, so a miss shows up as an error rather than a request.
   - window.__cloud(name, args) answers the stand-in TRCloud (js/cloud.js in the demo, tests/lib/standins.js
     cloudStub()).
   - navigator.sendBeacon() to another origin is dropped (answered true).
   - Storage: every key is kept under "trialrun-demo:", so on a site that also serves the real app (GitHub Pages
     /demo/), the demo never reads or overwrites real progress, and "Reset demo" clears only the demo's keys.
   window.TRDemoLog holds what was answered (calls) and what nothing answered (unanswered), for tests/demo.js. */
(function () {
  "use strict";
  var A = window.TRStandIns;
  if (!A) { console.error("Demo: the stand-ins did not load"); return; }
  if (window.TRDemoSample) A.overlay(window.TRDemoSample);
  var log = window.TRDemoLog = { calls: [], unanswered: [] };
  var here = location.origin;
  var note = function (what, miss) {
    log.calls.push(what);
    if (miss) { log.unanswered.push(miss); console.warn("Demo: no sample answer for " + miss); }
  };

  /* ---- fetch ---- */
  var realFetch = window.fetch.bind(window);
  var parse = function (raw) {
    if (raw === undefined || raw === null || raw === "") return null;
    if (typeof raw !== "string") return raw;   /* FormData, a Blob (an upload): kept as it is */
    try { return JSON.parse(raw); } catch (e) { return raw; }
  };
  window.fetch = function (input, init) {
    var req = typeof Request === "function" && input instanceof Request ? input : null;
    var url;
    try { url = new URL(req ? req.url : String(input), location.href); } catch (e) { return realFetch(input, init); }
    if (url.origin === here || url.protocol === "data:" || url.protocol === "blob:") return realFetch(input, init);
    var method = String((init && init.method) || (req && req.method) || "GET").toUpperCase();
    var raw = init && init.body !== undefined ? Promise.resolve(init.body) : req && method !== "GET" && method !== "HEAD" ? req.clone().text() : Promise.resolve(null);
    return raw.then(function (b) {
      var headers = new Headers((init && init.headers) || (req && req.headers) || {});
      var a = A.answer({ method: method, url: url.href, body: parse(b), auth: headers.get("authorization") || "" });
      note(method + " " + url.href.split("?")[0], a.unanswered);
      var h = Object.assign({}, a.headers || {}, { "content-type": a.contentType || "application/json" });
      var body = a.status === 204 || a.status === 304 || a.body === undefined ? null : a.contentType ? a.body : JSON.stringify(a.body);
      /* a moment's wait, as a network would have: screens show their loading state as they do for real */
      return new Promise(function (res) { setTimeout(function () { res(new Response(body, { status: a.status, headers: h })); }, 60); });
    });
  };

  /* ---- the stand-in TRCloud ---- */
  window.__cloud = function (name, args) {
    var a = A.cloud(name, args);
    note("cloud " + name, a.unanswered);
    return new Promise(function (res) { setTimeout(function () { res(a.result); }, 40); });
  };

  /* ---- the live connection (live households) ----
     The stand-in TRCloud hands no functions to the answers (they are copied as data), so its liveConnect could never
     say the connection was up: the app waited its connect timeout (10 s, features/live/sync.js), said "Live sharing is
     not available right now" and tried again, over and over, so the household panel showed it after anything that
     took a while, such as the puppy game's clock being run on. Here the demo's connection says it is live straight
     away, with the sample household's people who are online (TRDemoSample.ONLINE), and closes quietly. Called on the
     stand-in TRCloud by js/cloud.js in the demo (scripts/demo.mjs). */
  /* A shared trial's actions (TRDemoSample.LIVE): each new log row goes to the open connection, as Realtime would
     send it to every phone, so the panel's diary and the rota follow at once. */
  window.TRDemoCloud = function (C) {
    if (!C || typeof C.liveConnect !== "function" || C.demoLive) return;
    var connect = C.liveConnect, current = null;
    C.liveConnect = function (h, meta, handlers) {
      return connect(h, meta).then(function (r) {
        if (!r || !r.ok) return r;
        var open = true;
        var say = function (k, v) { if (open && handlers && typeof handlers[k] === "function") handlers[k](v); };
        current = say;
        setTimeout(function () { say("status", "live"); say("presence", ((window.TRDemoSample && window.TRDemoSample.ONLINE) || []).slice()); }, 40);
        note("live connected");
        return { ok: true, close: function () { open = false; if (current === say) current = null; }, retrack: function () {} };
      });
    };
    var echo = function (send) {
      return function (tid, a) {
        return send(tid, a).then(function (r) {
          var L = window.TRDemoSample && window.TRDemoSample.LIVE, row = r && r.ok && r.result && r.result.status === "applied" && L ? L.row(r.result.seq) : null;
          if (row && current) { var say = current; setTimeout(function () { say("action", row); }, 30); }
          return r;
        });
      };
    };
    ["liveAct", "liveReplay"].forEach(function (k) { if (typeof C[k] === "function") C[k] = echo(C[k]); });
    C.demoLive = true;
  };

  /* ---- beacons ---- */
  if (navigator.sendBeacon) {
    var beacon = navigator.sendBeacon.bind(navigator);
    navigator.sendBeacon = function (u, data) {
      try { if (new URL(u, location.href).origin === here) return beacon(u, data); } catch (e) { /* not an address */ }
      note("beacon " + String(u).split("?")[0]);
      return true;
    };
  }

  /* ---- storage, kept apart from the real app's ---- */
  var P = "trialrun-demo:", SP = Storage.prototype;
  var get = SP.getItem, set = SP.setItem, del = SP.removeItem, key = SP.key, len = Object.getOwnPropertyDescriptor(SP, "length").get;
  var mine = function (st) {
    var out = [];
    for (var i = 0; i < len.call(st); i++) { var k = key.call(st, i); if (k && k.indexOf(P) === 0) out.push(k.slice(P.length)); }
    return out;
  };
  SP.getItem = function (k) { return get.call(this, P + k); };
  SP.setItem = function (k, v) { return set.call(this, P + k, v); };
  SP.removeItem = function (k) { return del.call(this, P + k); };
  SP.key = function (i) { var m = mine(this); return i >= 0 && i < m.length ? m[i] : null; };
  SP.clear = function () { var st = this; mine(st).forEach(function (k) { del.call(st, P + k); }); };
  Object.defineProperty(SP, "length", { configurable: true, get: function () { return mine(this).length; } });
})();
