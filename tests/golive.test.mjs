/* The go-live tools (docs/switch-on.md): npm run golive:check, setup:supabase, setup:worker and switch-on.
   Nothing here contacts a real service: a local stand-in HTTP server answers the Workers' /health, Supabase's auth
   health and the certificate check, and the website's config.js; stand-in psql and wrangler commands record what they
   were asked to do. Every change happens in a temporary git repository with a copy of www/config.js.
   Checked: keys masked and secrets refused (in config.js and wrangler.toml), the table's states and the exit codes, the
   branch and commit (never main, only the named files), dry runs that print but change nothing, the database password
   kept out of command lines, secrets never passed to wrangler as arguments, kill switches never changed.
   Run with: node --test tests/golive.test.mjs */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import http from "http";
import { spawn, spawnSync } from "child_process";
import { fileURLToPath } from "url";
import { healthUrl as consoleHealthUrl } from "../www/js/admin/ops-lib.js";
import { healthUrl, mask, maskDbUrl, secretKind, jwtRole, setConfig, parseConfig, readToml, setTomlVar, setKvId, checkBranch, commitFiles, Stop } from "../scripts/golive/lib.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const CONFIG = fs.readFileSync(path.join(ROOT, "www/config.js"), "utf8");
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const jwt = (payload) => b64({ alg: "HS256", typ: "JWT" }) + "." + b64(payload) + ".c2lnbmF0dXJlLXN0YW5kLWlu";
const ANON = jwt({ iss: "supabase", ref: "abcdefghijklmnopqrst", role: "anon" });
const SERVICE = jwt({ iss: "supabase", ref: "abcdefghijklmnopqrst", role: "service_role" });

/* ---------- the stand-in server ---------- */
let server, PORT, DEAD_PORT;
const mode = { tables: true, askConfigured: true };
test.before(async () => {
  server = http.createServer((req, res) => {
    const u = new URL(req.url, "http://x");
    const json = (code, body, headers = {}) => { res.writeHead(code, Object.assign({ "Content-Type": "application/json" }, headers)); res.end(JSON.stringify(body)); };
    if (u.pathname === "/sb/auth/v1/health") return req.headers.apikey === ANON ? json(200, { name: "GoTrue" }) : json(401, { msg: "bad key" });
    if (u.pathname === "/sb/rest/v1/rpc/verify_certificate") return mode.tables ? json(200, { ok: true, valid: false }) : json(404, { code: "PGRST202" });
    const w = /^\/w\/(\w+)\/health$/.exec(u.pathname);
    if (w) return json(200, w[1] === "ask" ? { ok: true, version: "t", configured: mode.askConfigured, helper: "answering", today_pct: 3 } : w[1] === "email" ? { ok: true, version: "t", sending: false, provider: "log" } : { ok: true, version: "t", configured: true });
    if (u.pathname === "/site/config.js") { res.writeHead(200, { "Cache-Control": "no-cache" }); return res.end("window.TR_CONFIG={}"); }
    /* GitHub Pages at a custom domain answers with Server: GitHub.com and a 10-minute cache; another host without no-cache */
    if (u.pathname === "/gh/config.js") { res.writeHead(200, { "Cache-Control": "max-age=600", Server: "GitHub.com" }); return res.end("window.TR_CONFIG={}"); }
    if (u.pathname === "/plain/config.js") { res.writeHead(200, { "Cache-Control": "max-age=600" }); return res.end("window.TR_CONFIG={}"); }
    if (u.pathname === "/ph/") return json(200, {});
    json(404, {});
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  PORT = server.address().port;
  const s2 = http.createServer(); await new Promise((r) => s2.listen(0, "127.0.0.1", r)); DEAD_PORT = s2.address().port; await new Promise((r) => s2.close(r));
});
test.after(() => server.close());
const at = (p) => "http://127.0.0.1:" + PORT + p;

/* ---------- helpers ---------- */
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "golive-"));
test.after(() => fs.rmSync(TMP, { recursive: true, force: true }));
let n = 0;
function tmpConfig(values = {}, flags = {}) {
  const f = path.join(TMP, "config-" + (++n) + ".js");
  fs.writeFileSync(f, setConfig(CONFIG, { values: Object.assign({ siteUrl: "https://rossfarrow83.github.io/My-pup/" }, values), flags }));
  return f;
}
const GIT_ENV = { GIT_AUTHOR_NAME: "Owner", GIT_AUTHOR_EMAIL: "owner@example.test", GIT_COMMITTER_NAME: "Owner", GIT_COMMITTER_EMAIL: "owner@example.test" };
/* A scratch repository on main with config.js, the migrations and two Workers' wrangler.toml. */
function tmpRepo(values = {}) {
  const r = path.join(TMP, "repo-" + (++n));
  for (const d of ["www", "supabase/migrations", "worker/payments", "worker/ask", "worker/email"]) fs.mkdirSync(path.join(r, d), { recursive: true });
  /* On the GitHub Pages address, as shipped before a domain is chosen (npm run rebrand --domain changes config.js). */
  fs.writeFileSync(path.join(r, "www/config.js"), setConfig(CONFIG, { values: Object.assign({ siteUrl: "https://rossfarrow83.github.io/My-pup/" }, values) }));
  for (const f of fs.readdirSync(path.join(ROOT, "supabase/migrations"))) fs.copyFileSync(path.join(ROOT, "supabase/migrations", f), path.join(r, "supabase/migrations", f));
  for (const f of ["word-filter.sql", "answer-key.sql"]) fs.copyFileSync(path.join(ROOT, "supabase", f), path.join(r, "supabase", f));
  for (const w of ["payments", "ask", "email"]) fs.copyFileSync(path.join(ROOT, "worker", w, "wrangler.toml"), path.join(r, "worker", w, "wrangler.toml"));
  const g = (...a) => assert.equal(spawnSync("git", a, { cwd: r, env: Object.assign({}, process.env, GIT_ENV) }).status, 0, "git " + a.join(" "));
  g("init", "-q", "-b", "main"); g("add", "-A"); g("commit", "-q", "-m", "start");
  return r;
}
const gitOut = (r, ...a) => spawnSync("git", a, { cwd: r, encoding: "utf8" }).stdout.trim();
const mainConfig = (r) => spawnSync("git", ["show", "main:www/config.js"], { cwd: r, encoding: "utf8" }).stdout;

/* Stand-in commands: psql and wrangler that log what they were asked, with the environment they could see. */
const BIN = path.join(TMP, "bin");
fs.mkdirSync(BIN);
const LOG = path.join(TMP, "calls.log");
fs.writeFileSync(path.join(BIN, "psql"), `#!/usr/bin/env node
const fs = require("fs"); const a = process.argv.slice(2);
if (a[0] === "--version") { console.log("psql (stand-in) 16"); process.exit(0); }
fs.appendFileSync(${JSON.stringify(LOG)}, JSON.stringify({ cmd: "psql", args: a, pass: process.env.PGPASSWORD, host: process.env.PGHOST, ssl: process.env.PGSSLMODE, root: process.env.PGSSLROOTCERT }) + "\\n");
const f = a[a.indexOf("-f") + 1] || "";
if (process.env.FAKE_PSQL_FAIL && f.includes(process.env.FAKE_PSQL_FAIL)) { console.error("ERROR:  relation already exists"); process.exit(3); }
if (a.join(" ").includes("to_regclass")) console.log("f");
`);
fs.writeFileSync(path.join(BIN, "wrangler"), `#!/usr/bin/env node
const fs = require("fs"); const a = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(LOG)}, JSON.stringify({ cmd: "wrangler", args: a, cwd: process.cwd() }) + "\\n");
const j = a.join(" ");
if (j === "whoami") { console.log(process.env.FAKE_LOGGED_OUT ? "You are not authenticated. Please run wrangler login." : "You are logged in with an OAuth Token."); process.exit(0); }
if (j.startsWith("kv namespace create")) { console.log('{ binding = "' + a[3] + '", id = "0123456789abcdef0123456789abcdef" }'); process.exit(0); }
if (j === "deploy") { console.log("Uploaded trial-run\\nDeployed trial-run triggers\\n  https://trial-run-x.stand-in.workers.dev"); process.exit(0); }
if (j === "secret list") { console.log(JSON.stringify((process.env.FAKE_SECRETS || "").split(",").filter(Boolean).map((name) => ({ name, type: "secret_text" })))); process.exit(0); }
process.exit(0);
`);
fs.chmodSync(path.join(BIN, "psql"), 0o755); fs.chmodSync(path.join(BIN, "wrangler"), 0o755);
const calls = () => (fs.existsSync(LOG) ? fs.readFileSync(LOG, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);

function runScript(script, args, env = {}) {
  return new Promise((resolve) => {
    fs.rmSync(LOG, { force: true });
    const p = spawn(process.execPath, [path.join(ROOT, "scripts", script)].concat(args), {
      env: Object.assign({}, process.env, GIT_ENV, { PATH: BIN + path.delimiter + process.env.PATH, CI: "1", SUPABASE_DB_URL: "", SUPABASE_URL: "", SUPABASE_ANON_KEY: "", SUPABASE_SERVICE_ROLE_KEY: "" }, env),
      stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    p.stdout.on("data", (d) => (out += d)); p.stderr.on("data", (d) => (out += d));
    p.on("close", (code) => resolve({ code, out }));
  });
}

/* ---------- masking, secrets, config.js edits ---------- */

test("keys are masked; database passwords are hidden", () => {
  assert.equal(mask("phc_abcdefghijklmnopqrstuvwxyz"), "phc_...wxyz");
  assert.equal(mask("short"), "****");
  assert.equal(mask(""), "");
  assert.ok(!mask(ANON).includes(ANON.slice(4, -4)));
  assert.equal(maskDbUrl("postgresql://postgres.abcdefghijklmnopqrst:p%40ss-w0rd@aws-0-eu-west-2.pooler.supabase.com:5432/postgres"),
    "postgresql://postgres.abcdefghijklmnopqrst:****@aws-0-eu-west-2.pooler.supabase.com:5432/postgres");
  /* docs/security-review-2.md #33: a password typed with a raw "@" (or "/" or ":") must not show its tail. The URL
     parser, and so setup:supabase, reads the password up to the last "@". */
  for (const [raw, pw] of [["postgresql://postgres.abcdefghijklmnopqrst:Kx7@Qz9:Wv4@db.abcdefghijklmnopqrst.supabase.co:5432/postgres", "Kx7@Qz9:Wv4"],
    ["postgresql://u:Pq4/Rt8@db.example.test:5432/postgres", "Pq4/Rt8"], ["postgres://u:Jh2@Lm5@Nb6@db.example.test/postgres?sslmode=require", "Jh2@Lm5@Nb6"]]) {
    const shown = maskDbUrl(raw);
    assert.ok(shown.includes(":****@"), shown);
    for (const part of pw.split(/[@/:]/).filter((x) => x.length > 1)) assert.ok(!shown.includes(part), `"${part}" of the password shows in ${shown}`);
  }
});

test("secrets are recognised: Supabase service role and sb_secret_, Stripe, Anthropic, webhook, private key, database URL", () => {
  assert.equal(jwtRole(ANON), "anon");
  assert.equal(jwtRole(SERVICE), "service_role");
  assert.match(secretKind(SERVICE), /service_role/);
  for (const s of ["sb_secret_abc123", "sk_live_123456789", "sk_test_123456789", "rk_live_abc", "sk-ant-api03-xyz", "whsec_abc", "-----BEGIN PRIVATE KEY-----\nabc", "postgresql://u:pw@db.example.test:5432/postgres", "sk_abcdefghijkl"]) assert.ok(secretKind(s), s);
  for (const s of [ANON, "sb_publishable_abc", "https://abcdefghijklmnopqrst.supabase.co", "appl_abc", "goog_abc", "phc_abc", "0x4AAAAAAAAAAAAA", ""]) assert.equal(secretKind(s), "", s);
});

test("setConfig changes only the named settings and flags, and refuses secrets", () => {
  const out = setConfig(CONFIG, { values: { supabaseUrl: "https://abcdefghijklmnopqrstuvwx.supabase.co", supabaseAnonKey: ANON }, flags: { pilot: true } });
  const before = parseConfig(CONFIG), after = parseConfig(out);
  assert.equal(after.supabaseAnonKey, ANON);
  assert.equal(after.flags.pilot, true);
  for (const k of Object.keys(before)) if (!["supabaseUrl", "supabaseAnonKey", "flags"].includes(k)) assert.equal(JSON.stringify(after[k]), JSON.stringify(before[k]), k);
  for (const k of Object.keys(before.flags)) if (k !== "pilot") assert.equal(JSON.stringify(after.flags[k]), JSON.stringify(before.flags[k]), k);
  assert.equal(out.split("\n").length, CONFIG.split("\n").length, "comments and lines kept");
  assert.throws(() => setConfig(CONFIG, { values: { supabaseAnonKey: SERVICE } }), (e) => e instanceof Stop && /service_role/.test(e.message) && !e.message.includes(SERVICE));
  assert.throws(() => setConfig(CONFIG, { values: { revenuecatIosKey: "sk_live_abcdef" } }), Stop);
  assert.throws(() => setConfig(CONFIG, { values: { notASetting: "x" } }), Stop);
  assert.throws(() => setConfig(CONFIG, { flags: { notAFlag: true } }), Stop);
});

test("wrangler.toml: [vars] and KV ids read and changed; secrets refused", () => {
  const src = fs.readFileSync(path.join(ROOT, "worker/ask/wrangler.toml"), "utf8");
  const t = readToml(src);
  assert.equal(t.vars.RATE_LIMIT_PER_HOUR, "20");
  assert.deepEqual(t.kv, [{ binding: "RATE_LIMIT", id: "PASTE_KV_NAMESPACE_ID_HERE" }]);
  assert.equal(readToml(setKvId(src, "RATE_LIMIT", "0123456789abcdef0123456789abcdef")).kv[0].id, "0123456789abcdef0123456789abcdef");
  assert.equal(readToml(setTomlVar(src, "EFFORT", "low")).vars.EFFORT, "low");
  assert.throws(() => setTomlVar(src, "EFFORT", "sk-ant-api03-secret"), Stop);
});

test("git: never on main, never over unsaved changes, only the named files are committed", () => {
  const r = tmpRepo();
  assert.throws(() => checkBranch(r, "main", ["www/config.js"]), /never on main/);
  assert.throws(() => checkBranch(r, "master", ["www/config.js"]), /never on main/);
  assert.throws(() => commitFiles(r, ["www/config.js"], "x"), /Refusing to commit on main/);
  fs.appendFileSync(path.join(r, "www/config.js"), "\n// edited\n");
  assert.throws(() => checkBranch(r, "switch-on/x", ["www/config.js"]), /not saved in git yet/);
  spawnSync("git", ["checkout", "--", "www/config.js"], { cwd: r });
  spawnSync("git", ["branch", "switch-on/x"], { cwd: r });
  assert.throws(() => checkBranch(r, "switch-on/x", ["www/config.js"]), /already exists/);
});

test("Worker health addresses match the admin console's Service health screen", () => {
  for (const u of ["https://trial-run-ask.x.workers.dev/ask", "https://trial-run-ask.x.workers.dev/ask/", "https://w.example.test/", "https://w.example.test", "http://localhost:8787",
    "http://evil.example.test/", "ftp://x", "", "not a url", "https://w.example.test/sub/?q=1#h"]) assert.equal(healthUrl(u), consoleHealthUrl(u), u);
});

/* ---------- golive:check ---------- */

test("golive:check: nothing set up and nothing switched on passes, without contacting anything", async () => {
  const { code, out } = await runScript("golive-check.mjs", ["--config", tmpConfig(), "--timeout", "800"]);
  assert.equal(code, 0, out);
  assert.match(out, /Supabase \(accounts, database\)\s+Not set up/);
  assert.match(out, /Cloudflare Pages \(website\)\s+Not set up/);
  assert.match(out, /still on GitHub Pages/);
  assert.match(out, /PASS: everything that is switched on is healthy/);
});

test("golive:check: a flag on without its service fails with a plain Next step", async () => {
  const { code, out } = await runScript("golive-check.mjs", ["--config", tmpConfig({}, { payments: true }), "--timeout", "800"]);
  assert.equal(code, 1, out);
  assert.match(out, /Payments Worker\s+! Reachable, NOT healthy/);
  assert.match(out, /Next step: Payments Worker: Either set it up \(npm run setup:worker -- payments\) or switch payments off/);
  assert.match(out, /Next step: Supabase .*npm run setup:supabase/);
  assert.match(out, /FAIL: 2 things/);
});

test("golive:check: everything set up and healthy passes; keys are masked; --json", async () => {
  const cfg = tmpConfig({ supabaseUrl: at("/sb"), supabaseAnonKey: ANON, askUrl: at("/w/ask/ask"), emailUrl: at("/w/email"), paymentsUrl: at("/w/payments"),
    pushUrl: at("/w/push"), insurerUrl: at("/w/insurer"), cspReportUrl: at("/w/reports/csp"), siteUrl: at("/site/"),
    posthogKey: "phc_standinstandinstandin1234", posthogHost: at("/ph/"), turnstileSiteKey: "0x4AAAAAAAstandin", waitlistUrl: at("/w/email/forms/waitlist") },
    { pilot: true, analytics: true, payments: true, emails: true, insurer: true, cspReports: true });
  const t = await runScript("golive-check.mjs", ["--config", cfg, "--timeout", "2000"]);
  assert.equal(t.code, 0, t.out);
  for (const name of ["Supabase", "AI helper Worker", "Email Worker", "Payments Worker", "Push Worker", "Insurer Worker", "CSP reports Worker", "Cloudflare Pages", "PostHog", "Turnstile"])
    assert.match(t.out, new RegExp(name + "[^\\n]*\\s+Healthy"), name);
  assert.match(t.out, /payments, emails, analytics, pilot ON/);
  assert.match(t.out, /helper answering, 3% of today's cap/);
  assert.ok(!t.out.includes(ANON) && !t.out.includes("phc_standinstandinstandin1234"), "no key printed in full");
  assert.match(t.out, /key: eyJh\.\.\./);
  const j = await runScript("golive-check.mjs", ["--config", cfg, "--json", "--timeout", "2000"]);
  assert.equal(j.code, 0);
  const data = JSON.parse(j.out);
  assert.equal(data.ok, true);
  assert.equal(data.services.find((s) => s.id === "supabase").state, "healthy");
  assert.deepEqual(data.services.find((s) => s.id === "payments").flags.find((f) => f.name === "payments"), { name: "payments", on: true, needed: true });
  assert.ok(!j.out.includes(ANON));
});

test("golive:check: unreachable, not configured, missing tables and a secret key in config.js all fail", async () => {
  let r = await runScript("golive-check.mjs", ["--config", tmpConfig({ askUrl: "http://127.0.0.1:" + DEAD_PORT + "/ask" }), "--timeout", "800"]);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /AI helper Worker\s+! Set up, can't reach/);
  mode.askConfigured = false;
  r = await runScript("golive-check.mjs", ["--config", tmpConfig({ askUrl: at("/w/ask/ask") }), "--timeout", "2000"]);
  mode.askConfigured = true;
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /configured: false/);
  assert.match(r.out, /Next step: AI helper Worker: Set its secret keys: npm run setup:worker -- ask/);
  mode.tables = false;
  r = await runScript("golive-check.mjs", ["--config", tmpConfig({ supabaseUrl: at("/sb"), supabaseAnonKey: ANON }), "--timeout", "2000"]);
  mode.tables = true;
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /the app's tables are missing/);
  assert.match(r.out, /Next step: Supabase \(accounts, database\): Run npm run setup:supabase/);
  const f = tmpConfig();
  fs.writeFileSync(f, fs.readFileSync(f, "utf8").replace('supabaseAnonKey: ""', "supabaseAnonKey: " + JSON.stringify(SERVICE)).replace('supabaseUrl: ""', "supabaseUrl: " + JSON.stringify(at("/sb"))));
  r = await runScript("golive-check.mjs", ["--config", f, "--timeout", "800"]);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /holds the Supabase service_role key/);
  assert.ok(!r.out.includes(SERVICE), "the secret is not printed");
});

test("golive:check: after npm run launch, the site on GitHub Pages at its own domain is healthy; another host still needs the cache rules", async () => {
  let r = await runScript("golive-check.mjs", ["--config", tmpConfig({ siteUrl: at("/gh/") }), "--timeout", "2000"]);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /Cloudflare Pages \(website\)\s+Healthy/);
  assert.match(r.out, /GitHub Pages at its own domain/);
  r = await runScript("golive-check.mjs", ["--config", tmpConfig({ siteUrl: at("/plain/") }), "--timeout", "2000"]);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /not sent with Cache-Control: no-cache/);
});

test("golive:check: a mistake in the command exits 2", async () => {
  assert.equal((await runScript("golive-check.mjs", ["--nonsense"])).code, 2);
});

/* ---------- setup:supabase ---------- */

const DB = "postgresql://postgres.abcdefghijklmnopqrst:s3cret-pass@aws-0-eu-west-2.pooler.supabase.com:5432/postgres";

test("setup:supabase --dry-run prints the plan and changes nothing", async () => {
  const r = tmpRepo();
  const head = gitOut(r, "rev-parse", "HEAD");
  const { code, out } = await runScript("setup-supabase.mjs", ["--root", r, "--dry-run", "--url", "https://abcdefghijklmnopqrst.supabase.co", "--anon-key", ANON], { SUPABASE_DB_URL: DB });
  assert.equal(code, 0, out);
  assert.match(out, /DRY RUN/);
  assert.match(out, /psql -1 -f supabase\/migrations\/0001_init\.sql/);
  assert.match(out, /region eu-west-2/);
  assert.match(out, /\+ supabaseUrl: "https:\/\/abcdefghijklmnopqrst\.supabase\.co"/);
  assert.ok(!out.includes("s3cret-pass") && !out.includes(ANON), "no password or full key printed");
  assert.deepEqual(calls(), [], "no command run");
  assert.equal(gitOut(r, "rev-parse", "HEAD"), head);
  assert.equal(gitOut(r, "branch", "--show-current"), "main");
  assert.equal(gitOut(r, "status", "--porcelain"), "");
  assert.equal(gitOut(r, "branch", "--list", "switch-on/*"), "");
});

test("setup:supabase refuses a service key, another project's key, a wrong address and branch main", async () => {
  const r = tmpRepo();
  const base = ["--root", r, "--url", "https://abcdefghijklmnopqrst.supabase.co", "--yes", "--skip-migrations", "--no-health"];
  let x = await runScript("setup-supabase.mjs", base.concat(["--anon-key", SERVICE]));
  assert.equal(x.code, 1); assert.match(x.out, /service_role key, not the public anon key/); assert.ok(!x.out.includes(SERVICE));
  x = await runScript("setup-supabase.mjs", base.concat(["--anon-key", "sb_secret_abcdefghijklmnop"]));
  assert.equal(x.code, 1); assert.match(x.out, /Supabase secret key/);
  x = await runScript("setup-supabase.mjs", base.concat(["--anon-key", jwt({ role: "anon", ref: "zzzzzzzzzzzzzzzzzzzz" })]));
  assert.equal(x.code, 1); assert.match(x.out, /belongs to another project/);
  x = await runScript("setup-supabase.mjs", ["--root", r, "--url", "https://example.test", "--anon-key", ANON, "--yes", "--skip-migrations"]);
  assert.equal(x.code, 1); assert.match(x.out, /does not look like a Supabase project address/);
  x = await runScript("setup-supabase.mjs", base.concat(["--anon-key", ANON, "--branch", "main"]));
  assert.equal(x.code, 1); assert.match(x.out, /never on main/);
  x = await runScript("setup-supabase.mjs", ["--root", r, "--url", "https://abcdefghijklmnopqrst.supabase.co", "--yes", "--anon-key", ANON], { SUPABASE_DB_URL: DB.replace("abcdefghijklmnopqrst", "zzzzzzzzzzzzzzzzzzzz") });
  assert.equal(x.code, 1); assert.match(x.out, /connection string is for project zzzzzzzzzzzzzzzzzzzz/); assert.deepEqual(calls(), [], "no database contacted");
  assert.equal(gitOut(r, "status", "--porcelain"), "");
  assert.equal(gitOut(r, "branch", "--list", "switch-on/*"), "", "nothing created by any refusal");
  assert.equal(fs.readFileSync(path.join(r, "www/config.js"), "utf8"), mainConfig(r));
});

test("setup:supabase applies migrations in order with psql (password only in the environment), then commits config.js on switch-on/supabase", async () => {
  const r = tmpRepo();
  const { code, out } = await runScript("setup-supabase.mjs", ["--root", r, "--url", at("/sb"), "--custom-domain", "--anon-key", ANON, "--yes"],
    { SUPABASE_DB_URL: DB, SUPABASE_SERVICE_ROLE_KEY: SERVICE });
  assert.equal(code, 0, out);
  const ps = calls().filter((c) => c.cmd === "psql");
  assert.ok(ps.length > 40, "tracking table, list, each migration, the word filter and the answer key");
  for (const c of ps) { assert.equal(c.pass, "s3cret-pass"); assert.ok(!c.args.join(" ").includes("s3cret-pass"), "password never an argument"); assert.equal(c.host, "aws-0-eu-west-2.pooler.supabase.com"); }
  assert.ok(ps.every((c) => c.ssl === "require" && !c.root), "no sslmode in the string: encrypted (require), as before");
  const warn = out.split("\n").filter((l) => /^WARNING: TLS/.test(l));
  assert.equal(warn.length, 1, "one warning line"); assert.match(warn[0], /does not check the server's certificate.*--verify-ca <file>.*sslmode=verify-full&sslrootcert=<file>/);
  const files = ps.filter((c) => c.args.includes("-1")).map((c) => path.basename(c.args[c.args.indexOf("-f") + 1]));
  const want = fs.readdirSync(path.join(ROOT, "supabase/migrations")).filter((f) => f.endsWith(".sql")).sort();
  assert.deepEqual(files, want, "every migration, in order, each in one transaction");
  assert.ok(ps.every((c) => !c.args.includes("-1") || c.args.join(" ").includes("insert into supabase_migrations.schema_migrations")), "each recorded in the same transaction");
  assert.deepEqual(ps.slice(-2).map((c) => path.basename(c.args[c.args.indexOf("-f") + 1])), ["word-filter.sql", "answer-key.sql"]);
  assert.match(out, /Health: Sign-in service and database answer/);
  assert.match(out, /Redirect URLs:\n\s+https:\/\/rossfarrow83\.github\.io\/My-pup\/\*\*/);
  assert.match(out, /\{\{ \.Token \}\}/);
  assert.ok(!out.includes(ANON) && !out.includes(SERVICE) && !out.includes("s3cret-pass"));
  assert.equal(gitOut(r, "branch", "--show-current"), "switch-on/supabase");
  assert.equal(gitOut(r, "log", "-1", "--format=%s"), "Switch on Supabase: project address and public key in www/config.js");
  assert.equal(gitOut(r, "diff", "--name-only", "main", "HEAD"), "www/config.js");
  assert.equal(gitOut(r, "log", "-1", "--format=%s", "main"), "start", "main unchanged");
  const cfg = parseConfig(fs.readFileSync(path.join(r, "www/config.js"), "utf8"));
  assert.equal(cfg.supabaseUrl, at("/sb")); assert.equal(cfg.supabaseAnonKey, ANON);
  assert.ok(!spawnSync("git", ["log", "-p", "--all"], { cwd: r, encoding: "utf8" }).stdout.includes(SERVICE), "the service key is in no commit");
  for (const f of gitOut(r, "ls-files").split("\n")) assert.ok(!fs.readFileSync(path.join(r, f), "utf8").includes(SERVICE), f);
});

test("setup:supabase --verify-ca FILE checks the server's certificate (verify-full with that CA); a missing or wrong file stops before anything", async () => {
  const r = tmpRepo();
  const ca = path.join(TMP, "supabase-ca.crt");
  fs.writeFileSync(ca, "-----BEGIN CERTIFICATE-----\nc3RhbmQtaW4=\n-----END CERTIFICATE-----\n");
  const args = ["--root", r, "--url", at("/sb"), "--custom-domain", "--anon-key", ANON, "--yes"];
  let x = await runScript("setup-supabase.mjs", args.concat(["--verify-ca", ca]), { SUPABASE_DB_URL: DB });
  assert.equal(x.code, 0, x.out);
  const ps = calls().filter((c) => c.cmd === "psql");
  assert.ok(ps.length > 40 && ps.every((c) => c.ssl === "verify-full" && c.root === ca), "every psql call checks the certificate against the CA");
  assert.match(x.out, /^TLS: verify-full with .*supabase-ca\.crt \(the server's certificate is checked\)\.$/m);
  assert.ok(!/WARNING: TLS/.test(x.out), "no warning");
  /* the same from the connection string itself (sslrootcert is passed on: psql reads only the PG* variables here) */
  const r2 = tmpRepo();
  fs.rmSync(LOG, { force: true });
  x = await runScript("setup-supabase.mjs", ["--root", r2, "--url", at("/sb"), "--custom-domain", "--anon-key", ANON, "--yes"], { SUPABASE_DB_URL: DB + "?sslmode=verify-full&sslrootcert=" + encodeURIComponent(ca) });
  assert.equal(x.code, 0, x.out);
  assert.ok(calls().filter((c) => c.cmd === "psql").every((c) => c.ssl === "verify-full" && c.root === ca), "sslmode and sslrootcert from the string");
  assert.ok(!/WARNING: TLS/.test(x.out));
  /* refusals: no such file, not a certificate */
  const r3 = tmpRepo();
  fs.rmSync(LOG, { force: true });
  x = await runScript("setup-supabase.mjs", ["--root", r3, "--url", "https://abcdefghijklmnopqrst.supabase.co", "--anon-key", ANON, "--yes", "--verify-ca", path.join(TMP, "nope.crt")], { SUPABASE_DB_URL: DB });
  assert.equal(x.code, 1); assert.match(x.out, /--verify-ca needs the CA certificate file.*Not found/);
  const notCert = path.join(TMP, "not-a-cert.txt"); fs.writeFileSync(notCert, "hello");
  x = await runScript("setup-supabase.mjs", ["--root", r3, "--url", "https://abcdefghijklmnopqrst.supabase.co", "--anon-key", ANON, "--yes", "--verify-ca", notCert], { SUPABASE_DB_URL: DB });
  assert.equal(x.code, 1); assert.match(x.out, /is not a PEM certificate/);
  assert.deepEqual(calls(), [], "no database contacted");
  assert.equal(gitOut(r3, "branch", "--list", "switch-on/*"), "");
  /* a dry run says which it would use */
  x = await runScript("setup-supabase.mjs", ["--root", r3, "--dry-run", "--url", "https://abcdefghijklmnopqrst.supabase.co", "--anon-key", ANON, "--verify-ca", ca], { SUPABASE_DB_URL: DB });
  assert.equal(x.code, 0, x.out); assert.match(x.out, /TLS: verify-full with/);
});

test("setup:supabase stops on a failing migration and leaves config.js alone", async () => {
  const r = tmpRepo();
  const { code, out } = await runScript("setup-supabase.mjs", ["--root", r, "--url", at("/sb"), "--custom-domain", "--anon-key", ANON, "--yes"],
    { SUPABASE_DB_URL: DB, FAKE_PSQL_FAIL: "0003_" });
  assert.equal(code, 1, out);
  assert.match(out, /0003_entitlements\.sql failed and was rolled back/);
  assert.match(out, /These ran before it and are kept: 0001, 0002/);
  assert.equal(gitOut(r, "branch", "--show-current"), "main");
  assert.equal(fs.readFileSync(path.join(r, "www/config.js"), "utf8"), mainConfig(r));
});

/* ---------- setup:worker ---------- */

test("setup:worker --dry-run prints the wrangler commands (KV namespace, secrets) and changes nothing", async () => {
  const r = tmpRepo();
  const { code, out } = await runScript("setup-worker.mjs", ["ask", "--root", r, "--dry-run"], { GOLIVE_WRANGLER: path.join(BIN, "wrangler") });
  assert.equal(code, 0, out);
  assert.match(out, /npx wrangler kv namespace create RATE_LIMIT/);
  assert.match(out, /npx wrangler secret put ANTHROPIC_API_KEY/);
  assert.match(out, /npx wrangler deploy/);
  assert.match(out, /askUrl = "<address>\/ask"/);
  assert.deepEqual(calls(), []);
  assert.equal(gitOut(r, "status", "--porcelain"), "");
  assert.equal(gitOut(r, "branch", "--show-current"), "main");
  const e = await runScript("setup-worker.mjs", ["email", "--root", r, "--dry-run"], { GOLIVE_WRANGLER: path.join(BIN, "wrangler") });
  assert.equal(e.code, 1); assert.match(e.out, /needs Supabase first/);
  assert.equal((await runScript("setup-worker.mjs", ["nope", "--root", r])).code, 2);
});

test("setup:worker payments: deploys, checks /health, commits paymentsUrl and SUPABASE_URL on switch-on/payments", async () => {
  const r = tmpRepo({ supabaseUrl: "https://abcdefghijklmnopqrst.supabase.co", supabaseAnonKey: ANON });
  const env = { GOLIVE_WRANGLER: path.join(BIN, "wrangler"), FAKE_SECRETS: "STRIPE_SECRET_KEY,STRIPE_WEBHOOK_SECRET,SUPABASE_SERVICE_ROLE_KEY" };
  const { code, out } = await runScript("setup-worker.mjs", ["payments", "--root", r, "--url", at("/w/payments")], env);
  assert.equal(code, 0, out);
  const w = calls().filter((c) => c.cmd === "wrangler").map((c) => c.args.join(" "));
  assert.deepEqual(w, ["whoami", "deploy", "secret list"]);
  assert.equal(gitOut(r, "branch", "--show-current"), "switch-on/payments");
  assert.deepEqual(gitOut(r, "diff", "--name-only", "main", "HEAD").split("\n").sort(), ["worker/payments/wrangler.toml", "www/config.js"]);
  assert.equal(parseConfig(fs.readFileSync(path.join(r, "www/config.js"), "utf8")).paymentsUrl, at("/w/payments"));
  const t = readToml(fs.readFileSync(path.join(r, "worker/payments/wrangler.toml"), "utf8")).vars;
  assert.equal(t.SUPABASE_URL, "https://abcdefghijklmnopqrst.supabase.co");
  for (const k of ["PRICE_TEST", "GIFTS", "PARTNER_CODES", "STRIPE_AUTOMATIC_TAX"]) assert.equal(t[k], "off", k + " untouched");
  assert.equal(gitOut(r, "log", "-1", "--format=%s", "main"), "start");
});

test("setup:worker: missing secrets stop it (named, as wrangler commands), never as arguments; kill switches refused", async () => {
  const r = tmpRepo({ supabaseUrl: "https://abcdefghijklmnopqrst.supabase.co", supabaseAnonKey: ANON });
  const env = { GOLIVE_WRANGLER: path.join(BIN, "wrangler"), FAKE_SECRETS: "SUPABASE_SERVICE_ROLE_KEY" };
  const { code, out } = await runScript("setup-worker.mjs", ["payments", "--root", r, "--url", at("/w/payments")], env);
  assert.equal(code, 1, out);
  assert.match(out, /npx wrangler secret put STRIPE_SECRET_KEY/);
  assert.match(out, /www\/config\.js was not changed/);
  assert.equal(parseConfig(fs.readFileSync(path.join(r, "www/config.js"), "utf8")).paymentsUrl, "");
  for (const c of calls()) assert.ok(c.args.length <= 3 && !c.args.some((x) => /^(sk_|whsec_|eyJ)/.test(x)), "no secret value in wrangler's arguments: " + c.args.join(" "));
  const r2 = tmpRepo({ supabaseUrl: "https://abcdefghijklmnopqrst.supabase.co", supabaseAnonKey: ANON });
  let x = await runScript("setup-worker.mjs", ["email", "--root", r2, "--var", "SENDING=on", "--dry-run"], env);
  assert.equal(x.code, 1); assert.match(x.out, /SENDING is a switch for what the Worker sends/);
  x = await runScript("setup-worker.mjs", ["email", "--root", r2, "--var", "EMAIL_FROM=re_abcdefghijklmnopqrstu", "--dry-run"], env);
  assert.equal(x.code, 1); assert.match(x.out, /Resend API key/);
  x = await runScript("setup-worker.mjs", ["payments", "--root", r2, "--url", at("/w/payments")], Object.assign({}, env, { FAKE_LOGGED_OUT: "1" }));
  assert.equal(x.code, 1); assert.match(x.out, /not logged in to Cloudflare/);
});

/* ---------- switch-on ---------- */

test("switch-on pilot: refuses without Supabase; --dry-run changes nothing; a real run commits only the flags on switch-on/pilot", async () => {
  let r = tmpRepo();
  let x = await runScript("switch-on.mjs", ["pilot", "--root", r]);
  assert.equal(x.code, 1); assert.match(x.out, /Set these up first: Supabase/);
  r = tmpRepo({ supabaseUrl: at("/sb"), supabaseAnonKey: ANON });
  x = await runScript("switch-on.mjs", ["pilot", "--root", r, "--with", "cats", "--dry-run"]);
  assert.equal(x.code, 0, x.out);
  assert.match(x.out, /\+ pilot: true/); assert.match(x.out, /\+ analytics: true/); assert.match(x.out, /\+ cats: true/);
  assert.match(x.out, /NODE_PATH=\$\(npm root -g\) node tests\/pilot\.js/);
  assert.match(x.out, /node tests\/cats\.js/);
  assert.equal(gitOut(r, "status", "--porcelain"), ""); assert.equal(gitOut(r, "branch", "--show-current"), "main");
  x = await runScript("switch-on.mjs", ["pilot", "--root", r, "--with", "insurer"]);
  assert.equal(x.code, 1); assert.match(x.out, /cannot be added to the pilot preset/);
  x = await runScript("switch-on.mjs", ["pilot", "--root", r, "--support-email", "help@example.test", "--timeout", "2000"]);
  assert.equal(x.code, 0, x.out);
  assert.match(x.out, /PASS: everything that is switched on is healthy/);
  assert.match(x.out, /Undo: git switch main && git branch -D switch-on\/pilot/);
  assert.equal(gitOut(r, "branch", "--show-current"), "switch-on/pilot");
  const before = parseConfig(gitOut(r, "show", "main:www/config.js")), after = parseConfig(fs.readFileSync(path.join(r, "www/config.js"), "utf8"));
  assert.equal(after.flags.pilot, true); assert.equal(after.flags.analytics, true); assert.equal(after.flags.cats, false);
  assert.equal(after.supportEmail, "help@example.test");
  for (const k of ["launchMode", "askUrl", "posthogKey"]) assert.equal(JSON.stringify(after[k]), JSON.stringify(before[k]), k + " unchanged (checklist C)");
  for (const k of Object.keys(before.flags)) if (!["pilot", "analytics"].includes(k)) assert.equal(JSON.stringify(after.flags[k]), JSON.stringify(before.flags[k]), k);
  assert.equal(gitOut(r, "log", "-1", "--format=%s", "main"), "start");
  assert.deepEqual(calls(), [], "never pushes (no stand-in command run at all)");
});

test("switch-on pilot --langs de,cy: adds the languages to flags.locales (English kept first), notes the drafts; default stays English only", async () => {
  const r = tmpRepo({ supabaseUrl: at("/sb"), supabaseAnonKey: ANON });
  for (const l of ["en", "de", "cy"]) fs.mkdirSync(path.join(r, "www/content", l), { recursive: true });
  let x = await runScript("switch-on.mjs", ["pilot", "--root", r, "--langs", "de,cy", "--dry-run"]);
  assert.equal(x.code, 0, x.out);
  assert.match(x.out, /\+ locales: \["en", "de", "cy"\]/);
  assert.match(x.out, /German and Welsh wording is a draft that needs native-speaker review/);
  assert.match(x.out, /node tests\/de\.js/); assert.match(x.out, /node tests\/cy\.js/);
  assert.equal(gitOut(r, "status", "--porcelain"), "");
  x = await runScript("switch-on.mjs", ["pilot", "--root", r, "--langs", "fr"]);
  assert.equal(x.code, 1); assert.match(x.out, /"fr" is not a language the app has/);
  x = await runScript("switch-on.mjs", ["accounts", "--root", r, "--langs", "de"]);
  assert.equal(x.code, 1); assert.match(x.out, /--langs goes with the pilot preset/);
  x = await runScript("switch-on.mjs", ["pilot", "--root", r, "--langs", "cy", "--timeout", "2000"]);
  assert.equal(x.code, 0, x.out);
  const before = parseConfig(gitOut(r, "show", "main:www/config.js")), after = parseConfig(fs.readFileSync(path.join(r, "www/config.js"), "utf8"));
  assert.equal(JSON.stringify(before.flags.locales), '["en"]');
  assert.equal(JSON.stringify(after.flags.locales), '["en","cy"]');
  assert.equal(after.flags.pilot, true);
  for (const k of Object.keys(before.flags)) if (!["pilot", "analytics", "locales"].includes(k)) assert.equal(JSON.stringify(after.flags[k]), JSON.stringify(before.flags[k]), k);
  assert.match(x.out, /locales back to \["en"\]/);
  /* without --langs, the pilot preset leaves English only (the default is unchanged) */
  const r2 = tmpRepo({ supabaseUrl: at("/sb"), supabaseAnonKey: ANON });
  x = await runScript("switch-on.mjs", ["pilot", "--root", r2, "--timeout", "2000"]);
  assert.equal(x.code, 0, x.out);
  assert.equal(JSON.stringify(parseConfig(fs.readFileSync(path.join(r2, "www/config.js"), "utf8")).flags.locales), '["en"]');
  assert.doesNotMatch(x.out, /locales/);
});

test("switch-on payments and ai: need their Workers; refuses a RevenueCat secret key; unknown preset exits 2", async () => {
  const r = tmpRepo({ supabaseUrl: at("/sb"), supabaseAnonKey: ANON });
  let x = await runScript("switch-on.mjs", ["payments", "--root", r]);
  assert.equal(x.code, 1); assert.match(x.out, /Payments Worker \(npm run setup:worker -- payments\)/);
  x = await runScript("switch-on.mjs", ["ai", "--root", r]);
  assert.equal(x.code, 1); assert.match(x.out, /AI helper Worker/);
  const r2 = tmpRepo({ supabaseUrl: at("/sb"), supabaseAnonKey: ANON, paymentsUrl: at("/w/payments") });
  x = await runScript("switch-on.mjs", ["payments", "--root", r2, "--revenuecat-ios", "sk_abcdefghijklmnop"]);
  assert.equal(x.code, 1); assert.match(x.out, /PUBLIC app key/);
  x = await runScript("switch-on.mjs", ["payments", "--root", r2, "--with", "priceTest", "--timeout", "2000"]);
  assert.equal(x.code, 0, x.out);
  assert.match(x.out, /PRICE_TEST = "on"/);
  assert.match(x.out, /cd worker\/payments && npx tsc --noEmit && npx vitest run/);
  const cfg = parseConfig(fs.readFileSync(path.join(r2, "www/config.js"), "utf8"));
  assert.equal(cfg.flags.payments, true); assert.equal(cfg.flags.priceTest, true);
  assert.equal((await runScript("switch-on.mjs", ["everything", "--root", r2])).code, 2);
});
