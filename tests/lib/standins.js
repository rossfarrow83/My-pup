/* Stand-ins for every outside service at once, for suites that run the app with many features switched on together
   (tests/all-flags.js). Nothing here reaches a real service: every address is on example.test or the Supabase
   stand-in host, and each request is answered in the browser context by installStandIns()'s routes.
   - everyFlagOn(): the feature flags of www/js/app/core/flags.js (read from its DEFAULTS, so a new flag is picked up
     without changing this file), each boolean set to true, locales set to every language in www/content.
   - SERVICES: the config.js settings the features need to run (accounts, payments, emails, insurer, AI helper,
     reports, push, podcasts feed), all pointing at stand-ins.
   - cloudStub(): window.TRCloud for the browser. The real js/cloud.js is run switched off (no accounts), so its
     constants and pure helpers (VENUE_TYPES, looksLikeAddress, partnerLink...) are the real ones; every call that
     would reach Supabase goes to window.__cloud(name, args) instead, answered by CLOUD below.
   - CLOUD, RPC and HTTP, and the answer to each request: tests/lib/standin-answers.js, one file shared with the demo
     build (scripts/demo.mjs, which answers the same calls inside the page). A call not listed there gets a "could not
     reach the server" error (TRCloud) or a 404 (anything else), and is recorded in log.unanswered, so a suite can fail
     on it.
   - installStandIns(ctx): routes a browser context through all of the above. */
const fs = require('fs'), path = require('path');
const WWW = path.join(__dirname, '..', '..', 'www');

/* The DEFAULTS object of core/flags.js, evaluated as the object literal it is (comments and all). */
function flagDefaults() {
  const src = fs.readFileSync(path.join(WWW, 'js', 'app', 'core', 'flags.js'), 'utf8');
  const m = /const DEFAULTS = (\{[\s\S]*?\n\});/.exec(src);
  if (!m) throw new Error('flags.js: DEFAULTS not found');
  return Function('"use strict"; return (' + m[1] + ');')();
}
const LOCALES = fs.readdirSync(path.join(WWW, 'content')).filter((d) => fs.statSync(path.join(WWW, 'content', d)).isDirectory()).sort((a, b) => (a === 'en' ? -1 : b === 'en' ? 1 : a.localeCompare(b)));
function everyFlagOn() {
  const out = {};
  for (const [k, v] of Object.entries(flagDefaults())) {
    if (typeof v === 'boolean') out[k] = true;
    else if (k === 'locales') out[k] = LOCALES.slice();
    else out[k] = v;   /* other lists (seasonEvents) already hold every choice */
  }
  return out;
}

const A = require('./standin-answers');
const { SUPA, SERVICES, USER, ORG, ORGS, CLOUD, RPC, HTTP, CORS } = A;
/* config.js with the given settings and flags over the shipped ones. */
function configJs(config = {}, flags = {}) {
  const base = fs.readFileSync(path.join(WWW, 'config.js'), 'utf8');
  return base + `\nObject.assign(window.TR_CONFIG, ${JSON.stringify(config)}); window.TR_CONFIG.flags = Object.assign({}, window.TR_CONFIG.flags, ${JSON.stringify(flags)});`;
}

/* Pure helpers of TRCloud that never reach the network: kept as the real ones. */
const PURE = ['user', 'onChange', 'setSyncHooks', 'looksLikeAddress', 'hasContactDetails', 'areaKey', 'partnerLink', 'colleagueLink', 'contrastWithWhite', 'partnerColourOk'];
function cloudStub() {
  const real = fs.readFileSync(path.join(WWW, 'js', 'cloud.js'), 'utf8');
  return `(function () {
  var cfg = window.TR_CONFIG;
  window.TR_CONFIG = Object.assign({}, cfg, { supabaseUrl: "", supabaseAnonKey: "" });
  ${real}
  window.TR_CONFIG = cfg;
  var real = window.TRCloud, PURE = ${JSON.stringify(PURE)}, u = null, subs = [];
  var notify = function (ev) { subs.forEach(function (f) { try { f(u, ev); } catch (e) { console.error(e); } }); };
  var call = function (name) { return function () { var a = [].slice.call(arguments).map(function (x) { return typeof x === "function" ? null : x; });
    return window.__cloud(name, JSON.parse(JSON.stringify(a))); }; };
  var C = {};
  Object.keys(real).forEach(function (k) { C[k] = typeof real[k] === "function" && PURE.indexOf(k) < 0 ? call(k) : real[k]; });
  C.enabled = true;
  C.init = function () { return call("init")().then(function (r) { var had = !!u; u = r.user || null; if (u && !had) setTimeout(function () { notify("INITIAL_SESSION"); }, 0); return r; }); };
  C.user = function () { return u; };
  C.onChange = function (f) { subs.push(f); return function () { subs = subs.filter(function (x) { return x !== f; }); }; };
  C.accessToken = function () { return Promise.resolve(u ? { ok: true, token: "tok-" + u.id } : { ok: false, error: { code: "signed_out", message: "Please sign in first." } }); };
  C.signOut = function () { return call("signOut")().then(function (r) { u = null; notify("SIGNED_OUT"); return r; }); };
  window.TRCloud = C;
})();`;
}

/* Routes the browser context through the stand-ins: config.js with flags and services, TRCloud, every outside host. */
async function installStandIns(ctx, { config = SERVICES, flags = everyFlagOn(), files = true, log = { calls: [], unanswered: [] } } = {}) {
  const cfg = configJs(config, flags), stub = cloudStub();
  await ctx.exposeFunction('__cloud', (name, args) => {
    log.calls.push('cloud ' + name);
    const a = A.cloud(name, args);
    if (a.unanswered) log.unanswered.push(a.unanswered);
    return a.result;
  });
  /* files: false when the server itself serves these two (tests/lib/perf-load.js, so they are timed like the rest) */
  if (files) await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: cfg }));
  if (files) await ctx.route('**/js/cloud.js', (r) => r.fulfill({ contentType: 'text/javascript', body: stub }));
  await ctx.route(/^https?:\/\/(?!localhost[:/]|127\.0\.0\.1[:/])/, (r) => {
    const req = r.request();
    const a = A.answer({ method: req.method(), url: req.url(), body: (() => { try { return JSON.parse(req.postData() || 'null'); } catch (e) { return req.postData(); } })(), auth: req.headers().authorization || '' });
    log.calls.push(req.method() + ' ' + req.url().split('?')[0]);
    if (a.unanswered) log.unanswered.push(a.unanswered);
    /* JSON, unless the answer gives its own contentType (then body is sent as it is) */
    r.fulfill({ status: a.status, headers: Object.assign({}, CORS, a.headers || {}), contentType: a.contentType || 'application/json', body: a.body === undefined ? '' : a.contentType ? a.body : JSON.stringify(a.body) });
  });
  return log;
}

module.exports = { WWW, SUPA, SERVICES, USER, ORG, ORGS, CLOUD, RPC, HTTP, LOCALES, flagDefaults, everyFlagOn, configJs, cloudStub, installStandIns };
