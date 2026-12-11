/* Remote switches (www/js/app/core/remote-flags.js): the allow-list and its prerequisites, the locales rule, the
   background refresh (time limit, cache-busting, error statuses, bad files, expiry) and the copy kept on the device.
   Run with: node --test tests/remote-flags.test.js */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

/* Loaded as a data: URL so Node treats it as the ES module it is (it imports nothing), without a package.json type. */
const SRC = fs.readFileSync(path.join(__dirname, "../www/js/app/core/remote-flags.js"), "utf8");
let mod = null;
const load = () => mod || (mod = import("data:text/javascript;base64," + Buffer.from(SRC).toString("base64")));

/* The defaults as flags.js has them, read from the file (it reads window at the top level, so it is not imported). */
function defaults() {
  const src = fs.readFileSync(path.join(__dirname, "../www/js/app/core/flags.js"), "utf8");
  const body = /const DEFAULTS = \{([\s\S]*?)\n\};/.exec(src)[1];
  const out = {};
  for (const m of body.matchAll(/^\s*([A-Za-z0-9_]+):\s*(true|false|\[[^\]]*\])/gm)) out[m[1]] = JSON.parse(m[2].replace(/'/g, '"'));
  return out;
}
const CFG = { supabaseUrl: "https://x.supabase.co", supabaseAnonKey: "anon", paymentsUrl: "https://pay.example", emailUrl: "" };
const memory = (init) => { const m = new Map(Object.entries(init || {})); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m }; };
const res = (status, body) => ({ ok: status >= 200 && status < 300, status, text: async () => (typeof body === "string" ? body : JSON.stringify(body)) });

test("every flag in REMOTE_POLICY exists in flags.js, and the policy entries are well formed", async () => {
  const { REMOTE_POLICY } = await load();
  const d = defaults();
  for (const [k, p] of Object.entries(REMOTE_POLICY)) {
    assert.ok(k in d, k + " is in REMOTE_POLICY but not in flags.js DEFAULTS");
    if (p.narrow) { assert.ok(Array.isArray(d[k]), k + ": narrow is for list flags"); continue; }
    assert.equal(typeof p.off, "boolean", k + ": off");
    assert.ok(p.on === false || (p.on && typeof p.on === "object"), k + ": on");
    for (const f of (p.on && p.on.flags) || []) assert.ok(f in d, k + " needs unknown flag " + f);
  }
  const notCovered = Object.keys(d).filter((k) => !(k in REMOTE_POLICY));
  if (notCovered.length) console.log("# not switchable remotely (no REMOTE_POLICY entry): " + notCovered.join(", "));
});

test("switching off: allowed for kill switches, refused for aiConsent", async () => {
  const { applyRemote } = await load();
  const base = Object.assign(defaults(), { payments: true, aiConsent: true, pilot: true });
  const r = applyRemote(base, { payments: false, aiConsent: false, pilot: false }, CFG);
  assert.equal(r.flags.payments, false);
  assert.equal(r.flags.pilot, false);
  assert.equal(r.flags.aiConsent, true, "the AI consent can never be switched off remotely");
  assert.deepEqual(r.applied, { payments: false, pilot: false });
  assert.deepEqual(r.refused, [{ flag: "aiConsent", why: "off_not_allowed" }]);
  assert.equal(base.payments, true, "base is not changed");
});

test("switching on: only allowed flags, and only with their prerequisites", async () => {
  const { applyRemote } = await load();
  const base = defaults();
  const r = applyRemote(base, { pilot: true, insurer: true, meetups: true, reviewerDemo: true, reviewMode: true, payments: true, emails: true, serverMarking: true }, CFG);
  assert.equal(r.flags.pilot, true);
  assert.equal(r.flags.payments, true, "payments: paymentsUrl and Supabase are set");
  assert.equal(r.flags.serverMarking, true);
  for (const k of ["insurer", "meetups", "reviewerDemo", "reviewMode"]) {
    assert.equal(r.flags[k], false, k + " stays off");
    assert.ok(r.refused.some((x) => x.flag === k && x.why === "on_not_allowed"), k + " refused");
  }
  assert.equal(r.flags.emails, false, "emails needs emailUrl");
  assert.deepEqual(r.refused.find((x) => x.flag === "emails"), { flag: "emails", why: "needs_config", missing: ["emailUrl"] });
  const none = applyRemote(base, { payments: true, liveHouseholds: true, backers: true, analytics: true }, {});
  assert.deepEqual(none.applied, {}, "nothing that needs accounts switches on without Supabase");
  assert.equal(none.refused.length, 4);
});

test("flags that build on other flags: priceTest needs payments on, from config.js or the same file", async () => {
  const { applyRemote } = await load();
  const base = defaults();
  assert.equal(applyRemote(base, { priceTest: true }, CFG).flags.priceTest, false);
  assert.deepEqual(applyRemote(base, { priceTest: true }, CFG).refused, [{ flag: "priceTest", why: "needs_flags", missing: ["payments"] }]);
  const both = applyRemote(base, { payments: true, priceTest: true }, CFG);
  assert.equal(both.flags.priceTest, true);
  assert.deepEqual(both.applied, { payments: true, priceTest: true });
  const payOn = Object.assign({}, base, { payments: true });
  assert.equal(applyRemote(payOn, { priceTest: true }, CFG).flags.priceTest, true);
  const offAndOn = applyRemote(payOn, { payments: false, priceTest: true }, CFG);
  assert.equal(offAndOn.flags.payments, false);
  assert.equal(offAndOn.flags.priceTest, false, "a dependant is not switched on by the file that switches its base off");
  const noUrl = applyRemote(base, { payments: true, priceTest: true }, { supabaseUrl: "x", supabaseAnonKey: "y" });
  assert.equal(noUrl.flags.payments, false);
  assert.equal(noUrl.flags.priceTest, false);
});

test("unknown flags, wrong types and non-flag settings are ignored", async () => {
  const { applyRemote } = await load();
  const base = defaults();
  const r = applyRemote(base, { brandNewFlag: true, pilot: "yes", sim2: 0, supabaseUrl: "https://evil.example", launchMode: false, __proto__: { pilot: true } }, CFG);
  assert.deepEqual(r.applied, {});
  assert.equal(r.flags.pilot, false);
  assert.equal(r.flags.sim2, true);
  assert.ok(!("supabaseUrl" in r.flags) && !("launchMode" in r.flags));
  assert.deepEqual(r.refused.map((x) => x.why).sort(), ["not_switchable", "not_switchable", "not_switchable", "wrong_type", "wrong_type"]);
  for (const bad of [null, [], "x", 5]) assert.deepEqual(applyRemote(base, bad, CFG).applied, {});
});

test("locales can only be narrowed to languages config.js offers, and English stays", async () => {
  const { applyRemote } = await load();
  const base = Object.assign(defaults(), { locales: ["en", "de", "cy"] });
  assert.deepEqual(applyRemote(base, { locales: ["en", "de"] }, CFG).flags.locales, ["en", "de"]);
  assert.deepEqual(applyRemote(base, { locales: [] }, CFG).flags.locales, ["en"], "English always stays");
  const add = applyRemote(base, { locales: ["en", "de", "cy", "fr"] }, CFG);
  assert.deepEqual(add.flags.locales, ["en", "de", "cy"]);
  assert.deepEqual(add.refused, [{ flag: "locales", why: "not_offered" }]);
  assert.deepEqual(applyRemote(base, { locales: "de" }, CFG).refused, [{ flag: "locales", why: "wrong_type" }]);
});

test("validRemote: plain object, optional flags object, optional future expires", async () => {
  const { validRemote } = await load();
  const now = Date.parse("2026-12-11T12:00:00Z");
  assert.ok(validRemote({ flags: {} }, now));
  assert.ok(validRemote({ about: "x" }, now));
  assert.ok(validRemote({ flags: { pilot: false }, expires: "2026-12-12" }, now));
  for (const bad of [null, [], "x", { flags: [] }, { flags: null }, { flags: {}, expires: "2026-12-01" }, { flags: {}, expires: "soon" }]) assert.ok(!validRemote(bad, now), JSON.stringify(bad));
});

test("refresh: nothing is fetched while remoteFlagsUrl is empty", async () => {
  const { refreshRemoteFlags } = await load();
  let calls = 0;
  const r = await refreshRemoteFlags({ remoteFlagsUrl: "" }, "https://site.example/app/", { fetch: async () => { calls++; return res(200, {}); }, storage: memory() });
  assert.deepEqual(r, { ok: false, why: "off" });
  assert.equal(calls, 0);
});

test("refresh: cache-busting address, no-store, no cookies; a good file becomes the copy the next start uses", async () => {
  const { refreshRemoteFlags, readRemoteCache, REMOTE_CACHE_KEY } = await load();
  const storage = memory(), seen = [];
  const r = await refreshRemoteFlags({ remoteFlagsUrl: "flags.json" }, "https://site.example/app/", {
    fetch: async (u, o) => { seen.push([u, o]); return res(200, { flags: { pilot: false } }); }, storage, now: () => 1000,
  });
  assert.deepEqual(r, { ok: true, kept: true });
  assert.equal(seen[0][0], "https://site.example/app/flags.json?t=1000");
  assert.equal(seen[0][1].cache, "no-store");
  assert.equal(seen[0][1].credentials, "omit");
  assert.deepEqual(JSON.parse(storage.getItem(REMOTE_CACHE_KEY)), { at: 1000, data: { flags: { pilot: false } } });
  assert.deepEqual(readRemoteCache(storage, 2000), { source: "cache", data: { flags: { pilot: false } } });
  const abs = []; await refreshRemoteFlags({ remoteFlagsUrl: "https://live.example/flags.json?x=1" }, "capacitor://localhost/", { fetch: async (u) => { abs.push(u); return res(200, {}); }, storage: memory(), now: () => 5 });
  assert.equal(abs[0], "https://live.example/flags.json?x=1&t=5");
});

test("refresh: errors, bad files and a slow server keep the last good copy", async () => {
  const { refreshRemoteFlags, readRemoteCache, REMOTE_CACHE_KEY } = await load();
  const good = JSON.stringify({ at: 1000, data: { flags: { payments: false } } });
  const cases = [
    ["status", async () => res(404, "")],
    ["status", async () => res(500, "{}")],
    ["network", async () => { throw new TypeError("Failed to fetch"); }],
    ["invalid", async () => res(200, "not json")],
    ["invalid", async () => res(200, [1, 2])],
    ["invalid", async () => res(200, { flags: [] })],
    ["too_large", async () => res(200, JSON.stringify({ flags: {}, pad: "x".repeat(20000) }))],
    ["timeout", () => new Promise(() => {})],
  ];
  for (const [why, fetch] of cases) {
    const storage = memory({ [REMOTE_CACHE_KEY]: good });
    const t0 = Date.now();
    const r = await refreshRemoteFlags({ remoteFlagsUrl: "flags.json", remoteFlagsTimeout: 50 }, "https://s.example/", { fetch, storage, now: () => 2000 });
    assert.deepEqual(r, { ok: false, why }, why);
    assert.ok(Date.now() - t0 < 1000, "gives up within the time limit");
    assert.equal(storage.getItem(REMOTE_CACHE_KEY), good, why + ": the last good copy is kept");
    assert.deepEqual(readRemoteCache(storage, 3000).data, { flags: { payments: false } });
  }
});

test("refresh: a file past its expires date clears the copy on the device", async () => {
  const { refreshRemoteFlags, readRemoteCache, REMOTE_CACHE_KEY } = await load();
  const storage = memory({ [REMOTE_CACHE_KEY]: JSON.stringify({ at: 1000, data: { flags: { payments: false } } }) });
  const r = await refreshRemoteFlags({ remoteFlagsUrl: "flags.json" }, "https://s.example/", { fetch: async () => res(200, { flags: { payments: false }, expires: "2026-01-01" }), storage, now: () => Date.parse("2026-06-01") });
  assert.deepEqual(r, { ok: true, kept: false, why: "expired" });
  assert.equal(storage.getItem(REMOTE_CACHE_KEY), null);
  assert.equal(readRemoteCache(storage), null);
});

test("readRemoteCache: old, expired, broken or missing copies give nothing (the built-in flags apply)", async () => {
  const { readRemoteCache, REMOTE_CACHE_KEY, REMOTE_MAX_AGE_DAYS } = await load();
  const now = Date.parse("2026-12-11T12:00:00Z");
  const at = (days) => now - days * 864e5;
  assert.equal(readRemoteCache(memory(), now), null);
  assert.equal(readRemoteCache(null, now), null);
  assert.equal(readRemoteCache(memory({ [REMOTE_CACHE_KEY]: "{broken" }), now), null);
  assert.equal(readRemoteCache(memory({ [REMOTE_CACHE_KEY]: JSON.stringify({ at: at(REMOTE_MAX_AGE_DAYS + 1), data: { flags: {} } }) }), now), null);
  assert.equal(readRemoteCache(memory({ [REMOTE_CACHE_KEY]: JSON.stringify({ at: at(1), data: { flags: {}, expires: "2026-12-10" } }) }), now), null);
  assert.deepEqual(readRemoteCache(memory({ [REMOTE_CACHE_KEY]: JSON.stringify({ at: at(1), data: { flags: { pilot: false } } }) }), now), { source: "cache", data: { flags: { pilot: false } } });
  const throwing = { getItem: () => { throw new Error("denied"); } };
  assert.equal(readRemoteCache(throwing, now), null);
});

test("the shipped www/flags.json is valid and switches nothing", async () => {
  const { validRemote, applyRemote } = await load();
  const f = JSON.parse(fs.readFileSync(path.join(__dirname, "../www/flags.json"), "utf8"));
  assert.ok(validRemote(f));
  assert.deepEqual(applyRemote(defaults(), f.flags, CFG).applied, {});
});
