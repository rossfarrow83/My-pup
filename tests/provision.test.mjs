/* The provisioning scripts (docs/provision.md): npm run provision:supabase, provision:cloudflare, provision:resend,
   provision:stripe and provision:all. Nothing here contacts a real service: every request goes to a stand-in fetch that
   plays Supabase's Management API, Cloudflare, Resend and Stripe from memory and records what it was asked. Each test
   works in a scratch folder with copies of the files the scripts read and write.
   Checked: dry runs contact nothing and change nothing; each script makes what is missing and, run again, makes
   nothing; secrets go from one service to another in memory and never appear in the output or in a file; the
   database password is strong and never shown; one call per migration, recorded in schema_migrations, rolled back on
   failure, refused when the endpoint is not one transaction; GitHub Pages records are DNS only; the redirect rule;
   kill switches and flags never changed; prices exactly 699 and 300 cents a month, never changed; a live key needs
   --live. Run with: node --test tests/provision.test.mjs */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";
import { spawnSync } from "child_process";
import { Secrets, makeOut, client, splitSql, transactionProblems, withoutOuterTransaction, readWorkerToml, ApiError, Stop, launchBrand, redirectDomains, senderFrom, senderAddress } from "../scripts/provision/lib.mjs";
import { provisionSupabase, migrationCall, wantedAuth, redirects } from "../scripts/provision/supabase.mjs";
import { provisionCloudflare, bundleWorker, GITHUB_A, GITHUB_AAAA, redirectRule } from "../scripts/provision/cloudflare.mjs";
import { provisionResend, fullName, wantedRecords } from "../scripts/provision/resend.mjs";
import { provisionStripe, EVENTS } from "../scripts/provision/stripe.mjs";
import { provisionAll } from "../scripts/provision/all.mjs";
import { parseConfig } from "../scripts/golive/lib.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const REF = "abcdefghijklmnopqrst";
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const jwt = (payload) => b64({ alg: "HS256", typ: "JWT" }) + "." + b64(payload) + ".c2lnbmF0dXJlLXN0YW5kLWlu";
const ANON = jwt({ iss: "supabase", ref: REF, role: "anon" });
const SERVICE = jwt({ iss: "supabase", ref: REF, role: "service_role" });
const RESEND_KEYS = ["re_StandInWorkerKey_0001", "re_StandInSmtpKey_00002"];
const RESEND_WHSEC = "whsec_StandInResendSigning000";
const STRIPE_WHSEC = "whsec_StandInStripeSigning000";
/* A made-up brand (the scratch copy's www/brand.json), so nothing here names the real product or its domain. */
const BRAND = { name: "Example Pets", slug: "example-pets", domain: "examplepets.example" };
const L = { name: BRAND.name, domain: BRAND.domain, site: "https://" + BRAND.domain };

/* ---------- a scratch copy of what the scripts read and write ---------- */
function scratch() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "provision-test-"));
  const copy = (rel) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.copyFileSync(path.join(ROOT, rel), path.join(root, rel)); };
  const brand = JSON.parse(fs.readFileSync(path.join(ROOT, "www/brand.json"), "utf8"));
  fs.mkdirSync(path.join(root, "www"), { recursive: true });
  fs.writeFileSync(path.join(root, "www/brand.json"), JSON.stringify(Object.assign(brand, { name: BRAND.name, shortName: BRAND.name, title: BRAND.name, siteUrl: "https://" + BRAND.domain + "/" }), null, 2));
  for (const rel of ["www/config.js", "www/content/en/prices.json", "worker/payments/wrangler.toml", "worker/email/wrangler.toml",
    "worker/email/auth-templates/subjects.txt", "worker/email/auth-templates/magic_link.html", "worker/email/auth-templates/confirm_signup.html"]) copy(rel);
  const mig = path.join(root, "supabase/migrations");
  fs.mkdirSync(mig, { recursive: true });
  fs.writeFileSync(path.join(mig, "0001_init.sql"), "create table public.profiles (id uuid primary key);\ncreate function public.f() returns int language plpgsql as $$ begin return 1; end; $$;\n");
  fs.writeFileSync(path.join(mig, "0005_admin.sql"), "create table public.word_filter_terms (term text primary key);\n");
  fs.writeFileSync(path.join(mig, "0017_server_marking.sql"), "create table public.test_answer_key (id text);\n");
  fs.writeFileSync(path.join(root, "supabase/word-filter.sql"), "-- terms\nbegin;\ninsert into public.word_filter_terms values ('x') on conflict do nothing;\ncommit;\n");
  fs.writeFileSync(path.join(root, "supabase/answer-key.sql"), "begin;\ninsert into public.test_answer_key values ('q1');\ncommit;\n");
  return root;
}
const snapshot = (root) => {
  const out = {};
  const walk = (d) => { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p); else out[path.relative(root, p)] = fs.readFileSync(p, "utf8"); } };
  walk(root);
  return out;
};

/* ---------- the stand-in services ---------- */
function json(status, body) { return new Response(body === undefined ? "" : JSON.stringify(body), { status, headers: { "content-type": "application/json" } }); }
const cfOk = (result, status = 200) => json(status, { success: true, errors: [], messages: [], result });
const cfErr = (status, code, message) => json(status, { success: false, errors: [{ code, message }], result: null });

function world() {
  const w = {
    calls: [],
    sb: { orgs: [{ slug: "example-org", name: "Example Org" }], projects: [], statusSeq: ["COMING_UP", "ACTIVE_HEALTHY"], migs: new Set(), probeKept: false, failOn: null,
      tablesWithoutRecords: false, auth: { uri_allow_list: "http://localhost:5173/**" }, keys: null, created: null },
    cf: { zones: [{ id: "z-com", name: "examplepets.example", status: "active", account: { id: "acct1" } }, { id: "z-couk", name: "examplepets.co.uk", status: "active", account: { id: "acct1" } }],
      records: [], rulesets: {}, subdomain: null, scripts: {}, secrets: {}, schedules: {}, enabled: {}, nextId: 1 },
    rs: { domains: [], keys: [], webhooks: [], verifyAfter: 1, polls: 0 },
    st: { livemode: false, products: [], prices: [], hooks: [], nextId: 1 }
  };
  w.sb.keys = [{ name: "anon", api_key: ANON, type: "legacy" }, { name: "service_role", api_key: SERVICE, type: "legacy" }];
  return w;
}
async function bodyOf(init) {
  if (!init || init.body == null) return null;
  if (typeof init.body === "string") { try { return JSON.parse(init.body); } catch (e) { return Object.fromEntries(new URLSearchParams(init.body)); } }
  if (init.body instanceof FormData) { const o = {}; for (const [k, v] of init.body.entries()) o[k] = typeof v === "string" ? v : await v.text(); return o; }
  return init.body;
}
function fetcher(w) {
  return async (url, init = {}) => {
    const u = new URL(url);
    const method = init.method || "GET";
    const body = await bodyOf(init);
    const call = { host: u.host, method, path: u.pathname, query: u.search, body, headers: init.headers || {} };
    w.calls.push(call);
    if (u.host === "api.supabase.com") return supabaseApi(w, call, u);
    if (u.host === "api.cloudflare.com") return cloudflareApi(w, call, u);
    if (u.host === "api.resend.com") return resendApi(w, call);
    if (u.host === "api.stripe.com") return stripeApi(w, call, u);
    if (u.host.endsWith(".workers.dev")) return json(200, { ok: true, version: "t", configured: false });
    throw new Error("the test tried to reach " + u.host);
  };
}
function supabaseApi(w, c, u) {
  const s = w.sb, p = c.path.replace(/^\/v1/, "");
  if (p === "/organizations") return json(200, s.orgs);
  if (p === "/projects" && c.method === "GET") return json(200, s.projects);
  if (p === "/projects" && c.method === "POST") {
    s.created = c.body;
    const pr = { ref: REF, name: c.body.name, region: (c.body.region_selection || {}).code || c.body.region, status: "COMING_UP", organization_slug: c.body.organization_slug };
    s.projects.push(pr);
    return json(201, pr);
  }
  const m = /^\/projects\/([a-z]{20})(\/.*)?$/.exec(p);
  if (!m) return json(404, { message: "no such path" });
  const pr = s.projects.find((x) => x.ref === m[1]);
  if (!pr) return json(404, { message: "no project" });
  const rest = m[2] || "";
  if (!rest) { if (pr.status !== "ACTIVE_HEALTHY") pr.status = s.statusSeq.shift() || "ACTIVE_HEALTHY"; return json(200, pr); }
  if (rest === "/health") return json(200, ["auth", "db", "rest"].map((n) => ({ name: n, status: "ACTIVE_HEALTHY", healthy: true })));
  if (rest === "/api-keys") return json(200, u.searchParams.get("reveal") === "true" ? s.keys : s.keys.map((k) => k.name === "service_role" ? Object.assign({}, k, { api_key: "eyJhbGci...masked" }) : k));
  if (rest === "/config/auth") { if (c.method === "PATCH") Object.assign(s.auth, c.body); return json(200, s.auth); }
  if (rest === "/database/query") {
    const q = c.body.query;
    if (/provision_probe[\s\S]*1\/0/.test(q)) { if (s.probeKept) s.probeLeft = true; return json(400, { message: "Failed to run sql query: division by zero" }); }
    if (/to_regclass\('supabase_migrations.provision_probe'\)/.test(q)) return json(201, [{ kept: !!s.probeLeft }]);
    if (/to_regclass\('public.profiles'\)/.test(q)) return json(201, [{ has: s.tablesWithoutRecords }]);
    if (/^select version from supabase_migrations/.test(q)) return json(201, [...s.migs].sort().map((v) => ({ version: v })));
    if (/^select count\(\*\)::int as n/.test(q)) return json(201, [{ n: 0 }]);
    const ins = /insert into supabase_migrations\.schema_migrations \(version, name\) values \('(\d+)'/.exec(q);
    if (ins && s.failOn === ins[1]) return json(400, { message: "Failed to run sql query: ERROR: relation \"x\" already exists" });
    if (/^\s*begin\s*;|\ncommit\s*;/i.test(q)) return json(400, { message: "explicit transaction sent" });
    s.queries = (s.queries || []).concat(q);
    if (ins) s.migs.add(ins[1]);
    return json(201, []);
  }
  return json(404, { message: "no such path " + rest });
}
function cloudflareApi(w, c, u) {
  const s = w.cf, p = c.path.replace(/^\/client\/v4/, "");
  if (p === "/zones") return cfOk(s.zones.filter((z) => z.name === u.searchParams.get("name")));
  let m = /^\/zones\/([\w-]+)\/dns_records(?:\/([\w-]+))?$/.exec(p);
  if (m) {
    const [, zone, id] = m;
    if (c.method === "GET") return cfOk(s.records.filter((r) => r.zone === zone && r.name === u.searchParams.get("name")));
    if (c.method === "POST") { const r = Object.assign({ id: "r" + s.nextId++, zone }, c.body); s.records.push(r); return cfOk(r); }
    const r = s.records.find((x) => x.id === id);
    if (c.method === "PATCH") { Object.assign(r, c.body); return cfOk(r); }
    if (c.method === "DELETE") { s.records = s.records.filter((x) => x.id !== id); return cfOk({ id }); }
  }
  m = /^\/zones\/([\w-]+)\/rulesets\/phases\/http_request_dynamic_redirect\/entrypoint$/.exec(p);
  if (m) {
    if (c.method === "GET") return s.rulesets[m[1]] ? cfOk(s.rulesets[m[1]]) : cfErr(404, 10003, "Could not find entrypoint ruleset");
    s.rulesets[m[1]] = { id: "rs-" + m[1], rules: c.body.rules.map((r, i) => Object.assign({ id: "rule" + i }, r)) };
    return cfOk(s.rulesets[m[1]]);
  }
  m = /^\/zones\/([\w-]+)\/rulesets\/([\w-]+)\/rules(?:\/([\w-]+))?$/.exec(p);
  if (m) {
    const rs = s.rulesets[m[1]];
    if (c.method === "POST") { rs.rules.push(Object.assign({ id: "rule" + rs.rules.length }, c.body)); return cfOk(rs); }
    if (c.method === "PATCH") { const i = rs.rules.findIndex((r) => r.id === m[3]); rs.rules[i] = Object.assign({ id: m[3] }, c.body); return cfOk(rs); }
  }
  m = /^\/accounts\/(\w+)\/workers\/subdomain$/.exec(p);
  if (m) { if (c.method === "PUT") { s.subdomain = c.body.subdomain; return cfOk({ subdomain: s.subdomain }); } return s.subdomain ? cfOk({ subdomain: s.subdomain }) : cfErr(404, 10007, "workers.dev subdomain not found"); }
  m = /^\/accounts\/(\w+)\/workers\/scripts\/([\w-]+)(\/\w+)?$/.exec(p);
  if (m) {
    const [, , name, sub] = m;
    if (!sub && c.method === "PUT") { s.scripts[name] = { metadata: JSON.parse(c.body.metadata), code: c.body["index.js"] }; return cfOk({ id: name }); }
    if (!s.scripts[name]) return cfErr(404, 10007, "This Worker does not exist");
    if (sub === "/schedules") { s.schedules[name] = c.body; return cfOk({ schedules: c.body }); }
    if (sub === "/subdomain") { s.enabled[name] = c.body.enabled; return cfOk(c.body); }
    if (sub === "/secrets" && c.method === "GET") return cfOk(Object.keys(s.secrets[name] || {}).map((n) => ({ name: n, type: "secret_text" })));
    if (sub === "/secrets" && c.method === "PUT") { (s.secrets[name] = s.secrets[name] || {})[c.body.name] = c.body.text; return cfOk({ name: c.body.name, type: "secret_text" }); }
  }
  return cfErr(404, 7003, "no route " + c.method + " " + p);
}
function resendApi(w, c) {
  const s = w.rs;
  if (c.path === "/domains" && c.method === "GET") return json(200, { object: "list", data: s.domains.map(({ records, ...d }) => d) });
  if (c.path === "/domains" && c.method === "POST") {
    const d = { id: "dom1", name: c.body.name, region: c.body.region, status: "not_started", records: [
      { record: "SPF", name: "send", type: "MX", ttl: "Auto", status: "not_started", value: "feedback-smtp.eu-west-1.amazonses.com", priority: 10 },
      { record: "SPF", name: "send", type: "TXT", ttl: "Auto", status: "not_started", value: "v=spf1 include:amazonses.com ~all" },
      { record: "DKIM", name: "resend._domainkey", type: "TXT", ttl: "Auto", status: "not_started", value: "p=MIGfMA0GCSqGSIb3DQEBAQUAA4GNADstandin" },
      { record: "Receiving", name: "@", type: "MX", ttl: "Auto", status: "not_started", value: "inbound-smtp.eu-west-1.amazonaws.com", priority: 10 }] };
    s.domains.push(d); return json(200, d);
  }
  let m = /^\/domains\/(\w+)(\/verify)?$/.exec(c.path);
  if (m) {
    const d = s.domains.find((x) => x.id === m[1]);
    if (m[2]) { d.status = "pending"; return json(200, { object: "domain", id: d.id }); }
    if (d.status === "pending" && ++s.polls >= s.verifyAfter) d.status = "verified";
    return json(200, d);
  }
  if (c.path === "/api-keys" && c.method === "POST") { const token = RESEND_KEYS[s.keys.length]; s.keys.push({ id: "k" + s.keys.length, name: c.body.name, permission: c.body.permission, domain_id: c.body.domain_id }); return json(201, { id: "k" + (s.keys.length - 1), token }); }
  if (c.path === "/api-keys") return json(200, { object: "list", data: s.keys.map(({ id, name }) => ({ id, name })) });
  if (c.path === "/webhooks" && c.method === "POST") { const h = { id: "wh" + s.webhooks.length, endpoint: c.body.endpoint, events: c.body.events }; s.webhooks.push(h); return json(201, { object: "webhook", id: h.id, signing_secret: RESEND_WHSEC }); }
  if (c.path === "/webhooks") return json(200, { object: "list", data: s.webhooks });
  m = /^\/webhooks\/(\w+)$/.exec(c.path);
  if (m && c.method === "DELETE") { s.webhooks = s.webhooks.filter((h) => h.id !== m[1]); return json(200, { object: "webhook", id: m[1], deleted: true }); }
  return json(404, { name: "not_found", message: "no route" });
}
function stripeApi(w, c, u) {
  const s = w.st;
  if (c.path === "/v1/balance") return json(200, { object: "balance", livemode: s.livemode });
  if (c.path === "/v1/products" && c.method === "GET") return json(200, { object: "list", data: s.products, has_more: false });
  if (c.path === "/v1/products" && c.method === "POST") { const p = { id: "prod_" + s.nextId++, active: true, name: c.body.name, metadata: { provision_product: c.body["metadata[provision_product]"] } }; s.products.push(p); return json(200, p); }
  if (c.path === "/v1/prices" && c.method === "GET") { const keys = u.searchParams.getAll("lookup_keys[]"); return json(200, { object: "list", data: s.prices.filter((p) => keys.includes(p.lookup_key)), has_more: false }); }
  if (c.path === "/v1/prices" && c.method === "POST") {
    const b = c.body;
    const p = { id: "price_" + s.nextId++, object: "price", active: true, product: b.product, unit_amount: Number(b.unit_amount), currency: b.currency, type: "recurring", recurring: { interval: b["recurring[interval]"], interval_count: 1 }, lookup_key: b.lookup_key, tax_behavior: b.tax_behavior };
    s.prices.push(p); return json(200, p);
  }
  if (c.path === "/v1/webhook_endpoints" && c.method === "GET") return json(200, { object: "list", data: s.hooks.map(({ secret, ...h }) => h) });
  if (c.path === "/v1/webhook_endpoints" && c.method === "POST") {
    const events = Object.keys(c.body).filter((k) => k.startsWith("enabled_events[")).map((k) => c.body[k]);
    const h = { id: "we_" + s.nextId++, url: c.body.url, enabled_events: events, status: "enabled", secret: STRIPE_WHSEC };
    s.hooks.push(h); return json(200, h);
  }
  const m = /^\/v1\/webhook_endpoints\/(\w+)$/.exec(c.path);
  if (m && c.method === "DELETE") { s.hooks = s.hooks.filter((h) => h.id !== m[1]); return json(200, { id: m[1], deleted: true }); }
  if (m && c.method === "POST") { const h = s.hooks.find((x) => x.id === m[1]); h.enabled_events = Object.keys(c.body).filter((k) => k.startsWith("enabled_events[")).map((k) => c.body[k]); return json(200, h); }
  return json(404, { error: { message: "no route " + c.path } });
}

/* deps for one run: the stand-in fetch, a fresh secrets list, the output collected. */
function run(w, root, env = {}) {
  const secrets = new Secrets();
  const lines = [];
  const out = makeOut(secrets, (s) => lines.push(s));
  return { deps: { fetch: fetcher(w), env, root, secrets, out, sleep: async () => {}, allowReservedDomain: true, bundle: async (r, name) => "export default { fetch() { return new Response('" + name + "'); } };" }, lines, text: () => lines.join("\n") };
}
const noFetch = async () => { throw new Error("a dry run tried to contact something"); };
const mutating = (w, host) => w.calls.filter((c) => c.host === host && c.method !== "GET");

/* ---------- the shared parts ---------- */

test("SQL splitter: every real migration splits and joins back exactly, and none has transaction control", () => {
  const dir = path.join(ROOT, "supabase/migrations");
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".sql"))) {
    const sql = fs.readFileSync(path.join(dir, f), "utf8");
    assert.equal(splitSql(sql).join(""), sql, f);
    assert.deepEqual(transactionProblems(sql), [], f);
  }
  for (const f of ["word-filter.sql", "answer-key.sql"]) {
    const sql = fs.readFileSync(path.join(ROOT, "supabase", f), "utf8");
    assert.ok(transactionProblems(sql).length === 2, f + " has its own begin/commit");
    assert.deepEqual(transactionProblems(withoutOuterTransaction(sql)), [], f + " without them");
  }
});
test("SQL splitter: quotes, comments and $ bodies are not split; transaction control and CONCURRENTLY are found", () => {
  const sql = "create function f() returns int language plpgsql as $body$ begin; commit; end; $body$;\n-- a comment; begin;\n/* commit; */ select 'it''s; fine', E'a\\'; b', \"x;y\";\ndo $$ begin perform 1; end $$;";
  assert.equal(splitSql(sql).length, 3);
  assert.deepEqual(transactionProblems(sql), []);
  assert.match(transactionProblems("create table t (x int);\nbegin;\nselect 1;\ncommit;").join(), /BEGIN.*COMMIT/);
  assert.match(transactionProblems("create index concurrently i on t (x);").join(), /cannot run inside a transaction/);
  assert.match(transactionProblems("vacuum t;").join(), /cannot run inside a transaction/);
  assert.throws(() => withoutOuterTransaction("select 1;\nbegin;\nselect 2;\ncommit;"), Stop);
  assert.match(migrationCall("create table t (x int);", { version: "0007", name: "seven" }), /;\n;\ninsert into supabase_migrations\.schema_migrations \(version, name\) values \('0007', 'seven'\);$/);
});
test("HTTP client: a stand-in bearer through the proxy, retries only where safe, Cloudflare errors, secrets kept out of errors", async () => {
  const seen = [];
  let n = 0;
  const f = async (url, init) => { seen.push([init.method, init.headers.Authorization]); n++; return n === 1 ? json(429, {}) : json(500, { message: "boom sk_test_ABCDEFGH12345678 failed" }); };
  const secrets = new Secrets();
  const sb = client("supabase", { fetch: f, env: {}, secrets, sleep: async () => {} });
  await assert.rejects(sb.get("/v1/projects"), (e) => e instanceof ApiError && e.status === 500 && !/sk_test_/.test(e.message));
  assert.equal(seen[0][1], "Bearer proxy");
  assert.equal(seen.length, 5, "GET: tried again after 429 and 5xx, five tries in all");
  seen.length = 0; n = 1;
  await assert.rejects(sb.post("/v1/projects", { json: {} }), ApiError);
  assert.equal(seen.length, 1, "POST without an idempotency key is never sent twice after a 5xx");
  const cf = client("cloudflare", { fetch: async () => json(200, { success: false, errors: [{ code: 9109, message: "Invalid access token" }] }), env: { CLOUDFLARE_API_TOKEN: "real-token-value-123" }, secrets, sleep: async () => {} });
  await assert.rejects(cf.get("/zones"), /9109 Invalid access token/);
  assert.equal(secrets.redact("x real-token-value-123 y"), "x [secret] y", "a real token from the environment is never printed");
});
test("wrangler.toml reader: the payments and email Workers' name, date, crons, rate limits and settings", () => {
  const e = readWorkerToml(fs.readFileSync(path.join(ROOT, "worker/email/wrangler.toml"), "utf8"));
  assert.equal(e.name, "trial-run-email");
  assert.match(e.compatibilityDate, /^\d{4}-\d\d-\d\d$/);
  assert.deepEqual(e.crons, ["* * * * *", "17 9 * * *"]);
  assert.deepEqual(e.ratelimits, [{ name: "REVIEW_LIMITER", namespace_id: "1001", simple: { limit: 10, period: 60 } }]);
  assert.equal(e.vars.SENDING, "off");
  assert.equal(e.observability, true);
  assert.deepEqual(e.unknown, []);
  const p = readWorkerToml(fs.readFileSync(path.join(ROOT, "worker/payments/wrangler.toml"), "utf8"));
  assert.equal(p.name, "trial-run-payments");
  assert.deepEqual(p.crons, []);
  assert.equal(p.ratelimits[0].name, "CODE_LIMITER");
  assert.deepEqual(readWorkerToml("name = \"x\"\n[[kv_namespaces]]\nbinding = \"K\"\n").unknown, ["kv_namespaces"]);
});

/* ---------- dry runs ---------- */

test("provision:all --dry-run: the whole order and every step's needs, nothing contacted, nothing changed", async () => {
  const root = scratch();
  const before = snapshot(root);
  const r = run(world(), root);
  r.deps.fetch = noFetch;
  await provisionAll({ dry: true, emailFrom: "hello", smtpFrom: "hello" }, r.deps);
  const t = r.text();
  assert.match(t, /Order: 1 supabase -> 2 cloudflare -> 3 resend -> 4 stripe/);
  for (const s of ["eu-west-2", "185.199.108.153", "2606:50c0:8003::153", "rossfarrow83.github.io", "examplepets.co.uk", "Example Pets <hello@examplepets.example>", "\"Example Pets monthly\"", "eu-west-1", "699 US cents", "300 US cents", "checkout.session.completed", "Zone Single Redirect Edit", "Left for a person", "[checked]", "[known]"]) assert.ok(t.includes(s), "dry run mentions " + s);
  assert.deepEqual(snapshot(root), before, "nothing changed on disk");
  fs.rmSync(root, { recursive: true, force: true });
});

test("never on main: in a checkout on main the scripts stop before contacting anything", async () => {
  const root = scratch();
  const g = (...a) => spawnSync("git", a, { cwd: root, encoding: "utf8" });
  g("init", "-q", "-b", "main");
  const r = run(world(), root);
  r.deps.fetch = noFetch;
  await assert.rejects(provisionSupabase({}, r.deps), /on main[\s\S]*git switch -c provision\/launch/);
  await assert.rejects(provisionCloudflare({}, r.deps), /on main/);
  await assert.rejects(provisionStripe({}, r.deps), /on main/);
  g("switch", "-q", "-c", "provision/launch");
  await assert.rejects(provisionSupabase({}, r.deps), /a dry run tried to contact|tried to contact/, "on another branch it goes on (here to the stand-in that refuses)");
  fs.rmSync(root, { recursive: true, force: true });
});

/* ---------- the brand and the domain come from www/brand.json ---------- */

test("the name, slug and domain: from www/brand.json, or --domain; a clear stop without one, or with a different one", async () => {
  const root = scratch();
  const file = path.join(root, "www/brand.json");
  const brand = JSON.parse(fs.readFileSync(file, "utf8"));
  const set = (o) => fs.writeFileSync(file, JSON.stringify(Object.assign({}, brand, o)));
  let b = launchBrand(root, {}, { allowReservedDomain: true });
  assert.deepEqual([b.name, b.slug, b.domain, b.site, b.projectName], [BRAND.name, BRAND.slug, BRAND.domain, "https://" + BRAND.domain, BRAND.slug]);
  assert.deepEqual(b.redirectDomains, ["examplepets.co.uk", "examplepets.uk"]);
  assert.deepEqual(redirectDomains("examplepets.co.uk"), ["examplepets.uk"]);
  /* Before a rebrand with --domain: the site is still on GitHub Pages, so --domain is needed. */
  set({ siteUrl: "https://rossfarrow83.github.io/My-pup/" });
  assert.throws(() => launchBrand(root, {}), /Which domain\?[\s\S]*--domain <your domain>[\s\S]*Nothing was contacted/);
  const r = run(world(), root);
  r.deps.fetch = noFetch;
  await assert.rejects(provisionAll({ dry: true }, r.deps), /Which domain\?/, "even a dry run says so first");
  assert.equal(launchBrand(root, { domain: "Pets-Fixture.Example", dry: true }).domain, "pets-fixture.example");
  assert.throws(() => launchBrand(root, { domain: "https://pets-fixture.example/" }), /not a domain name/);
  assert.throws(() => launchBrand(root, { domain: "someone.github.io" }), /github\.io/);
  /* The placeholder in the docs is refused in a real run (not in a dry run). */
  assert.throws(() => launchBrand(root, { domain: "trialrun.example" }), /example domain/);
  assert.equal(launchBrand(root, { domain: "trialrun.example", dry: true }).domain, "trialrun.example");
  /* brand.json's own domain and slug win over the ones made from siteUrl and the name; --domain must agree. */
  set({ domain: "petsfixture.example", slug: "pets-fixture" });
  b = launchBrand(root, { dry: true });
  assert.deepEqual([b.domain, b.slug], ["petsfixture.example", "pets-fixture"]);
  assert.throws(() => launchBrand(root, { domain: "other.example", dry: true }), /not the domain in www\/brand\.json \(petsfixture\.example\)/);
  /* Senders: "hello" is at the domain; full addresses are kept. */
  assert.equal(senderAddress("hello", L), "hello@examplepets.example");
  assert.equal(senderAddress("a@b.example", L), "a@b.example");
  assert.equal(senderFrom("hello", L), "Example Pets <hello@examplepets.example>");
  assert.equal(senderFrom("Pets <a@b.example>", L), "Pets <a@b.example>");
  fs.rmSync(root, { recursive: true, force: true });
});

test("after a rebrand nothing is made twice: the project from config.js, the redirect rule updated, products found by their fixed key", async () => {
  const root = scratch(), w = world();
  await provisionSupabase({}, run(w, root).deps);
  await provisionCloudflare({ skipDns: true }, run(w, root).deps);
  await provisionStripe({}, run(w, root).deps);
  /* A rule from an earlier run under another name. */
  w.cf.rulesets["z-couk"].rules[0].description = "Old Name: send examplepets.co.uk to https://old.example";
  /* The rebrand: new name and slug (the domain stays). Stripe has the products, but their prices are gone. */
  const file = path.join(root, "www/brand.json");
  fs.writeFileSync(file, JSON.stringify(Object.assign(JSON.parse(fs.readFileSync(file, "utf8")), { name: "Other Pets" })));
  w.st.prices = [];
  const n = w.calls.length;
  const r = run(w, root);
  await provisionSupabase({}, r.deps);
  await provisionCloudflare({ skipDns: true }, run(w, root).deps);
  await provisionStripe({}, run(w, root).deps);
  const later = w.calls.slice(n);
  assert.ok(!later.some((c) => c.method === "POST" && c.path === "/v1/projects"), "no second Supabase project (the one www/config.js points at)");
  assert.match(r.text(), /the one www\/config\.js points at/);
  assert.equal(w.sb.projects.length, 1);
  assert.equal(w.cf.rulesets["z-couk"].rules.length, 1, "the redirect rule is updated, not added again");
  assert.equal(w.cf.rulesets["z-couk"].rules[0].description, "provision: send examplepets.co.uk to " + L.site);
  assert.equal(w.st.products.length, 2, "the products are found by provision_product, not made again");
  assert.equal(later.filter((c) => c.host === "api.stripe.com" && c.method === "POST" && c.path === "/v1/prices").length, 2, "only the missing prices are made");
  fs.rmSync(root, { recursive: true, force: true });
});

/* ---------- Supabase ---------- */

test("provision:supabase: makes the London project, waits, runs each migration once and records it, sets sign-in; a second run changes nothing", async () => {
  const root = scratch(), w = world();
  const r = run(w, root);
  const res = await provisionSupabase({}, r.deps);
  assert.equal(res.ref, REF);
  const made = w.sb.created;
  assert.equal(made.name, "example-pets", "named with the brand's slug");
  assert.deepEqual(made.region_selection, { type: "specific", code: "eu-west-2" });
  assert.equal(made.organization_slug, "example-org");
  assert.ok(made.db_pass.length >= 30 && /^[A-Za-z0-9_-]+$/.test(made.db_pass), "a long random password");
  assert.ok(!r.text().includes(made.db_pass), "the password is never printed");
  assert.match(r.text(), /reset it in the dashboard/);
  assert.deepEqual([...w.sb.migs].sort(), ["0001", "0005", "0017"]);
  const mq = w.sb.queries.filter((q) => /insert into supabase_migrations\.schema_migrations \(version, name\) values/.test(q));
  assert.equal(mq.length, 3, "one call per migration, with its record in the same call");
  assert.ok(mq[0].startsWith("create table public.profiles"));
  assert.ok(w.sb.queries.some((q) => /word_filter_terms/.test(q) && /begin taken out/.test(q)), "word filter run without its own begin/commit");
  const cfg = parseConfig(fs.readFileSync(path.join(root, "www/config.js"), "utf8"));
  assert.equal(cfg.supabaseUrl, "https://" + REF + ".supabase.co");
  assert.equal(cfg.supabaseAnonKey, ANON);
  assert.ok(!fs.readFileSync(path.join(root, "www/config.js"), "utf8").includes(SERVICE), "the service key never goes into config.js");
  assert.equal(JSON.stringify(cfg.flags), JSON.stringify(parseConfig(fs.readFileSync(path.join(ROOT, "www/config.js"), "utf8")).flags), "no flag changed");
  const a = w.sb.auth;
  assert.equal(a.site_url, "https://examplepets.example");
  for (const u of redirects(L).concat("http://localhost:5173/**")) assert.ok(a.uri_allow_list.split(",").includes(u), u);
  assert.equal(a.uri_allow_list.split(",").filter((x) => x === "http://localhost:5173/**").length, 1, "existing addresses kept, not repeated");
  const subjects = Object.fromEntries(fs.readFileSync(path.join(root, "worker/email/auth-templates/subjects.txt"), "utf8").split("\n").map((l) => /^(\w+):\s*(.+)$/.exec(l.trim())).filter(Boolean).map((m) => [m[1], m[2].trim()]));
  assert.equal(a.mailer_subjects_magic_link, subjects.magic_link);
  assert.equal(a.mailer_subjects_confirmation, subjects.confirm_signup);
  assert.equal(a.external_email_enabled, true);
  assert.equal(a.mailer_autoconfirm, false);
  assert.match(a.mailer_templates_magic_link_content, /\{\{ \.Token \}\}/);
  /* Again: nothing new. */
  const calls = w.calls.length;
  const r2 = run(w, root);
  await provisionSupabase({}, r2.deps);
  const again = w.calls.slice(calls);
  assert.ok(!again.some((c) => c.method === "POST" && c.path === "/v1/projects"), "no second project");
  assert.ok(!again.some((c) => c.method === "PATCH"), "sign-in settings already right");
  assert.ok(!again.some((c) => c.body && /insert into supabase_migrations\.schema_migrations \(version, name\) values/.test(c.body.query || "")), "no migration run twice");
  assert.match(r2.text(), /3 already run, 0 to run/);
  fs.rmSync(root, { recursive: true, force: true });
});
test("provision:supabase: stops on a failed migration (rolled back), a non-transactional endpoint, another region, unrecorded tables", async () => {
  let root = scratch(), w = world();
  w.sb.projects.push({ ref: REF, name: "example-pets", region: "eu-west-2", status: "ACTIVE_HEALTHY" });
  w.sb.failOn = "0005";
  await assert.rejects(provisionSupabase({}, run(w, root).deps), /0005_admin\.sql failed and was rolled back[\s\S]*Run before it and kept: 0001[\s\S]*config\.js was not changed/);
  assert.equal(parseConfig(fs.readFileSync(path.join(root, "www/config.js"), "utf8")).supabaseUrl, "");

  w = world(); w.sb.projects.push({ ref: REF, name: "example-pets", region: "eu-west-2", status: "ACTIVE_HEALTHY" }); w.sb.probeKept = true;
  await assert.rejects(provisionSupabase({}, run(w, root).deps), /did not run one call as one transaction/);
  assert.equal(w.sb.migs.size, 0, "no migration run when the endpoint is not one transaction");

  w = world(); w.sb.projects.push({ ref: REF, name: "example-pets", region: "us-east-1", status: "ACTIVE_HEALTHY" });
  await assert.rejects(provisionSupabase({}, run(w, root).deps), /us-east-1, not eu-west-2/);

  w = world(); w.sb.projects.push({ ref: REF, name: "example-pets", region: "eu-west-2", status: "ACTIVE_HEALTHY" }); w.sb.tablesWithoutRecords = true;
  await assert.rejects(provisionSupabase({}, run(w, root).deps), /--mark-applied-through/);
  await provisionSupabase({ markAppliedThrough: "0005" }, run(w, root).deps);
  assert.deepEqual([...w.sb.migs].sort(), ["0001", "0005", "0017"]);

  w = world(); w.sb.projects.push({ ref: REF, name: "example-pets", region: "eu-west-2", status: "ACTIVE_HEALTHY" }); w.sb.keys = [{ name: "anon", api_key: SERVICE, type: "legacy" }];
  await assert.rejects(provisionSupabase({ skipMigrations: true }, run(w, root).deps), /service_role/);
  fs.rmSync(root, { recursive: true, force: true });
  root = null;
});
test("sign-in settings: only what differs is sent", () => {
  const root = scratch();
  const full = wantedAuth({}, root, L);
  const patch = wantedAuth(Object.assign({}, full), root, L);
  assert.deepEqual(patch, {});
  fs.rmSync(root, { recursive: true, force: true });
});

/* ---------- Cloudflare ---------- */

test("provision:cloudflare: GitHub Pages DNS (DNS only), the .co.uk redirect, both Workers with their settings and secrets; a second run makes nothing", async () => {
  const root = scratch(), w = world();
  const cfgSrc = fs.readFileSync(path.join(root, "www/config.js"), "utf8").replace('supabaseUrl: ""', 'supabaseUrl: "https://' + REF + '.supabase.co"').replace('supabaseAnonKey: ""', 'supabaseAnonKey: "' + ANON + '"');
  fs.writeFileSync(path.join(root, "www/config.js"), cfgSrc);
  const flagsBefore = parseConfig(cfgSrc).flags;
  w.sb.projects.push({ ref: REF, name: "example-pets", region: "eu-west-2", status: "ACTIVE_HEALTHY" });
  const r = run(w, root, { STRIPE_SECRET_KEY: "sk_test_StandInStripeSecret01", RESEND_API_KEY: "re_FullAccessKeyNotForWorker" });
  const res = await provisionCloudflare({ emailFrom: "hello" }, r.deps);
  const com = w.cf.records.filter((x) => x.zone === "z-com");
  assert.deepEqual(com.filter((x) => x.type === "A").map((x) => x.content).sort(), GITHUB_A);
  assert.deepEqual(com.filter((x) => x.type === "AAAA").map((x) => x.content).sort(), GITHUB_AAAA);
  const www = com.find((x) => x.type === "CNAME");
  assert.equal(www.name, "www.examplepets.example"); assert.equal(www.content, "rossfarrow83.github.io");
  assert.ok(com.every((x) => x.proxied === false), "GitHub Pages records are DNS only");
  const uk = w.cf.records.filter((x) => x.zone === "z-couk");
  assert.equal(uk.length, 4); assert.ok(uk.every((x) => x.proxied === true), "the redirect zone's placeholders are proxied");
  assert.deepEqual(w.cf.rulesets["z-couk"].rules[0].action_parameters, redirectRule("examplepets.co.uk", L.site).action_parameters);
  assert.match(w.cf.rulesets["z-couk"].rules[0].expression, /"examplepets\.co\.uk" "www\.examplepets\.co\.uk"/);
  assert.match(r.text(), /examplepets\.uk is not in this account/);
  /* Workers. */
  assert.equal(w.cf.subdomain, "example-pets", "a new workers.dev subdomain is the brand's slug");
  const pay = w.cf.scripts["trial-run-payments"].metadata, em = w.cf.scripts["trial-run-email"].metadata;
  const v = (md) => Object.fromEntries(md.bindings.filter((b) => b.type === "plain_text").map((b) => [b.name, b.text]));
  assert.equal(pay.main_module, "index.js");
  assert.deepEqual(pay.keep_bindings, ["secret_text", "secret_key"], "secrets survive an upload");
  assert.equal(v(pay).SUPABASE_URL, "https://" + REF + ".supabase.co");
  assert.equal(v(pay).SITE_URL, "https://examplepets.example/");
  assert.match(v(pay).ALLOWED_ORIGINS, /https:\/\/examplepets\.example,https:\/\/www\.examplepets\.example/);
  for (const k of ["PRICE_TEST", "GIFTS", "PARTNER_CODES"]) assert.equal(v(pay)[k], "off", k + " untouched");
  for (const k of ["SENDING", "LIFECYCLE_EMAILS", "REVIEW_DEMO"]) assert.equal(v(em)[k], "off", k + " untouched");
  assert.equal(v(em).EMAIL_PROVIDER, "log");
  assert.equal(v(em).WORKER_URL, "https://trial-run-email.example-pets.workers.dev");
  assert.equal(v(em).EMAIL_FROM, "Example Pets <hello@examplepets.example>", "\"hello\" is hello@ the domain, with the brand's name");
  assert.equal(v(em).SUPABASE_ANON_KEY, ANON);
  assert.ok(pay.bindings.some((b) => b.type === "ratelimit" && b.name === "CODE_LIMITER" && b.simple.limit === 20));
  assert.deepEqual(w.cf.schedules["trial-run-email"], [{ cron: "* * * * *" }, { cron: "17 9 * * *" }]);
  assert.equal(w.cf.enabled["trial-run-payments"], true);
  /* Secrets: in memory, never printed or saved. */
  const ps = w.cf.secrets["trial-run-payments"], es = w.cf.secrets["trial-run-email"];
  assert.equal(ps.SUPABASE_SERVICE_ROLE_KEY, SERVICE);
  assert.equal(ps.STRIPE_SECRET_KEY, "sk_test_StandInStripeSecret01");
  assert.equal(es.SUPABASE_SERVICE_ROLE_KEY, SERVICE);
  assert.ok(es.UNSUBSCRIBE_SECRET.length >= 60);
  assert.ok(!("STRIPE_WEBHOOK_SECRET" in ps) && !("RESEND_API_KEY" in es), "the full-access Resend key in the environment never goes into the Worker");
  assert.deepEqual(res.workers.payments.missing, ["STRIPE_WEBHOOK_SECRET"]);
  assert.deepEqual(res.workers.email.missing, ["RESEND_API_KEY", "RESEND_WEBHOOK_SECRET"]);
  const files = Object.values(snapshot(root)).join("\n");
  for (const s of [SERVICE, es.UNSUBSCRIBE_SECRET, "sk_test_StandInStripeSecret01"]) { assert.ok(!r.text().includes(s), "secret not printed"); assert.ok(!files.includes(s), "secret not in a file"); }
  /* Files: wrangler.toml keeps the public settings, config.js the addresses, no flag changed. */
  const etoml = fs.readFileSync(path.join(root, "worker/email/wrangler.toml"), "utf8");
  assert.match(etoml, /^WORKER_URL = "https:\/\/trial-run-email\.example-pets\.workers\.dev"/m);
  assert.match(etoml, /^SENDING = "off"/m);
  const cfg = parseConfig(fs.readFileSync(path.join(root, "www/config.js"), "utf8"));
  assert.equal(cfg.paymentsUrl, "https://trial-run-payments.example-pets.workers.dev");
  assert.equal(cfg.emailUrl, "https://trial-run-email.example-pets.workers.dev");
  assert.equal(JSON.stringify(cfg.flags), JSON.stringify(flagsBefore), "no flag changed");
  /* Again: no new records, rules or secrets; the unsubscribe secret is never replaced. */
  const unsub = es.UNSUBSCRIBE_SECRET, n = w.calls.length;
  await provisionCloudflare({ emailFrom: "Example Pets <hello@examplepets.example>" }, run(w, root, {}).deps);
  const again = w.calls.slice(n).filter((c) => c.method !== "GET" && !/workers\/scripts\/[\w-]+(\/(schedules|subdomain))?$/.test(c.path));
  assert.deepEqual(again.map((c) => c.method + " " + c.path), [], "only the Worker code and its triggers are uploaded again");
  assert.equal(w.cf.secrets["trial-run-email"].UNSUBSCRIBE_SECRET, unsub);
  fs.rmSync(root, { recursive: true, force: true });
});
test("provision:cloudflare: a record in the way stops it (or is deleted with --replace); kill switches cannot be set", async () => {
  const root = scratch(), w = world();
  w.cf.records.push({ id: "old1", zone: "z-com", type: "A", name: "examplepets.example", content: "203.0.113.7", proxied: true });
  await assert.rejects(provisionCloudflare({ skipWorkers: true, skipRedirects: true }, run(w, root).deps), /in the way: A 203\.0\.113\.7[\s\S]*--replace/);
  assert.equal(w.cf.records.length, 1, "nothing made before stopping");
  const r = run(w, root);
  await provisionCloudflare({ skipWorkers: true, skipRedirects: true, replace: true }, r.deps);
  assert.ok(!w.cf.records.some((x) => x.id === "old1"));
  assert.match(r.text(), /deleted A examplepets\.example -> 203\.0\.113\.7/);
  await assert.rejects(provisionCloudflare({ vars: ["SENDING=on"] }, run(w, root).deps), /never changes it/);
  await assert.rejects(provisionCloudflare({ dry: true, vars: ["NOT_A_SETTING=1"] }, run(w, root).deps), /not a setting/);
  fs.rmSync(root, { recursive: true, force: true });
});

test("the Workers build here as one ES module each (esbuild, as wrangler does), the email templates checked first", () => {
  for (const name of ["payments", "email"]) {
    const code = bundleWorker(ROOT, name);
    assert.match(code, /export\s*\{[^}]*default/, name + " exports its handler");
    assert.ok(!/\bimport\s.*from\s*["']\.\.?\//.test(code), name + " has no relative imports left");
  }
});

/* ---------- Resend ---------- */

async function deployedWorld(root) {
  const w = world();
  w.sb.projects.push({ ref: REF, name: "example-pets", region: "eu-west-2", status: "ACTIVE_HEALTHY" });
  fs.writeFileSync(path.join(root, "www/config.js"), fs.readFileSync(path.join(root, "www/config.js"), "utf8").replace('supabaseUrl: ""', 'supabaseUrl: "https://' + REF + '.supabase.co"'));
  await provisionCloudflare({ skipDns: true, skipRedirects: true }, run(w, root).deps);
  return w;
}
test("provision:resend: the domain in eu-west-1, its records in Cloudflare, verified, the Worker's key and webhook secret and Supabase SMTP from memory; again changes nothing", async () => {
  const root = scratch(), w = await deployedWorld(root);
  const r = run(w, root);
  const res = await provisionResend({ smtpFrom: "hello" }, r.deps);
  assert.equal(w.rs.domains[0].region, "eu-west-1");
  assert.equal(res.status, "verified");
  const recs = w.cf.records.filter((x) => x.zone === "z-com");
  assert.ok(recs.some((x) => x.type === "MX" && x.name === "send.examplepets.example" && x.priority === 10));
  assert.ok(recs.some((x) => x.type === "TXT" && x.name === "send.examplepets.example" && /v=spf1/.test(x.content)));
  assert.ok(recs.some((x) => x.type === "TXT" && x.name === "resend._domainkey.examplepets.example"));
  assert.ok(recs.some((x) => x.type === "TXT" && x.name === "_dmarc.examplepets.example" && x.content === "v=DMARC1; p=none;"));
  assert.ok(!recs.some((x) => x.type === "MX" && x.name === "examplepets.example"), "the receiving MX is not made");
  const es = w.cf.secrets["trial-run-email"];
  assert.equal(es.RESEND_API_KEY, RESEND_KEYS[0]);
  assert.equal(es.RESEND_WEBHOOK_SECRET, RESEND_WHSEC);
  assert.deepEqual(w.rs.keys.map((k) => k.permission), ["sending_access", "sending_access"]);
  assert.equal(w.rs.webhooks[0].endpoint, "https://trial-run-email.example-pets.workers.dev/webhooks/resend");
  assert.deepEqual(w.rs.webhooks[0].events, ["email.delivered", "email.delivery_delayed", "email.bounced", "email.complained"]);
  assert.equal(w.sb.auth.smtp_host, "smtp.resend.com");
  assert.equal(w.sb.auth.smtp_port, "465");
  assert.equal(w.sb.auth.smtp_user, "resend");
  assert.equal(w.sb.auth.smtp_pass, RESEND_KEYS[1]);
  assert.equal(w.sb.auth.smtp_admin_email, "hello@examplepets.example");
  assert.equal(w.sb.auth.smtp_sender_name, "Example Pets");
  const files = Object.values(snapshot(root)).join("\n");
  for (const s of RESEND_KEYS.concat(RESEND_WHSEC)) { assert.ok(!r.text().includes(s), "not printed"); assert.ok(!files.includes(s), "not in a file"); }
  const n = w.calls.length;
  await provisionResend({ smtpFrom: "hello@examplepets.example" }, run(w, root).deps);
  assert.deepEqual(w.calls.slice(n).filter((c) => c.method !== "GET").map((c) => c.method + " " + c.host + c.path), [], "nothing made or changed the second time");
  const d = BRAND.domain;
  assert.deepEqual([fullName("send", d), fullName("@", d), fullName(d, d), fullName("x." + d + ".", d)], ["send." + d, d, d, "x." + d]);
  assert.equal(wantedRecords([{ record: "Tracking", name: "links", type: "CNAME", value: "x" }], d).length, 0);
  await assert.rejects(provisionResend({ smtpFrom: "someone@example.test" }, run(w, root).deps), /must be an address at examplepets\.example/);
  fs.rmSync(root, { recursive: true, force: true });
});
test("provision:resend: before the Workers exist it stops, before touching Resend", async () => {
  const root = scratch(), w = world();
  w.cf.subdomain = "example-pets";
  await assert.rejects(provisionResend({}, run(w, root).deps), /run npm run provision:cloudflare first/);
  assert.equal(w.calls.filter((c) => c.host === "api.resend.com").length, 0);
  fs.rmSync(root, { recursive: true, force: true });
});

/* ---------- Stripe ---------- */

test("provision:stripe: the two monthly prices exactly, the webhook with its secret straight into the Worker, public ids saved; again makes nothing", async () => {
  const root = scratch(), w = await deployedWorld(root);
  const r = run(w, root, { STRIPE_PUBLISHABLE_KEY: "pk_test_StandInPublishable01" });
  const res = await provisionStripe({}, r.deps);
  assert.equal(res.mode, "test");
  const posts = w.calls.filter((c) => c.host === "api.stripe.com" && c.method === "POST" && c.path === "/v1/prices");
  assert.equal(posts.length, 2);
  for (const [c, lookup, amount] of [[posts[0], "plan_monthly", "699"], [posts[1], "second_person_monthly", "300"]]) {
    assert.equal(c.body.lookup_key, lookup); assert.equal(c.body.unit_amount, amount); assert.equal(c.body.currency, "usd");
    assert.equal(c.body["recurring[interval]"], "month"); assert.equal(c.body.tax_behavior, "inclusive");
    assert.ok(c.headers["Idempotency-Key"], "made with an idempotency key");
  }
  assert.deepEqual(w.st.products.map((p) => p.name), ["Example Pets monthly", "Second person monthly"], "the plan is named after the brand");
  assert.deepEqual(posts.map((c) => c.body["metadata[provision_product]"]), ["plan_monthly", "second_person_monthly"], "found again by a fixed key, not the brand's name");
  assert.ok(posts.every((c) => /^provision-price-/.test(c.headers["Idempotency-Key"])));
  assert.equal(w.st.hooks[0].url, "https://trial-run-payments.example-pets.workers.dev/webhooks/stripe");
  assert.deepEqual(w.st.hooks[0].enabled_events, EVENTS);
  assert.equal(w.cf.secrets["trial-run-payments"].STRIPE_WEBHOOK_SECRET, STRIPE_WHSEC);
  assert.match(r.text(), /STRIPE_SECRET_KEY, paste the key/, "says how to add the Worker's Stripe key");
  const ids = JSON.parse(fs.readFileSync(path.join(root, "deploy/stripe.json"), "utf8"));
  assert.deepEqual(Object.keys(ids.test.prices), ["plan_monthly", "second_person_monthly"]);
  assert.equal(ids.test.publishableKey, "pk_test_StandInPublishable01");
  const files = Object.values(snapshot(root)).join("\n");
  assert.ok(!r.text().includes(STRIPE_WHSEC) && !files.includes(STRIPE_WHSEC), "the signing secret is never printed or saved");
  const n = w.calls.length;
  await provisionStripe({}, run(w, root, { STRIPE_PUBLISHABLE_KEY: "pk_test_StandInPublishable01" }).deps);
  assert.deepEqual(w.calls.slice(n).filter((c) => c.method !== "GET").map((c) => c.method + " " + c.path), [], "nothing made the second time");
  fs.rmSync(root, { recursive: true, force: true });
});
test("provision:stripe: never changes a price that differs, a live key needs --live, keys must match the mode", async () => {
  const root = scratch(), w = await deployedWorld(root);
  w.st.prices.push({ id: "price_old", active: true, lookup_key: "plan_monthly", unit_amount: 999, currency: "usd", type: "recurring", recurring: { interval: "month", interval_count: 1 }, product: "prod_old" });
  await assert.rejects(provisionStripe({}, run(w, root).deps), /price_old[\s\S]*999 usd every month, not 699[\s\S]*never changes or deletes/);
  assert.equal(mutating(w, "api.stripe.com").length, 0, "nothing made or changed");
  w.st.prices = []; w.st.livemode = true;
  await assert.rejects(provisionStripe({}, run(w, root).deps), /LIVE Stripe key[\s\S]*--live/);
  await assert.rejects(provisionStripe({ live: true }, run(w, root, { STRIPE_SECRET_KEY: "sk_test_StandInStripeSecret01" }).deps), /test key, but this run is in live mode/);
  assert.equal(mutating(w, "api.stripe.com").length, 0);
  fs.rmSync(root, { recursive: true, force: true });
});
test("provision:stripe: prices.json and the script must agree on the amounts", async () => {
  const root = scratch();
  const p = JSON.parse(fs.readFileSync(path.join(root, "www/content/en/prices.json"), "utf8"));
  p.items[0].plan = 799;
  fs.writeFileSync(path.join(root, "www/content/en/prices.json"), JSON.stringify(p));
  await assert.rejects(provisionStripe({ dry: true }, run(world(), root).deps), /not 699/);
  fs.rmSync(root, { recursive: true, force: true });
});
