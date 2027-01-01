/* The launch-by-hand scripts (docs/launch-by-hand.md): npm run connect:supabase, npm run supabase:bundle and
   npm run byhand:guide. Nothing here contacts anything: each test works in a scratch folder (a git repository on a
   branch, with copies of the files the scripts read and write) and a made-up brand, so nothing names the real product.
   The bundle's SQL is run against PostgreSQL by supabase/tests/bundle.sh, not here.
   Run with: node --test tests/byhand.test.mjs */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";
import { spawnSync } from "child_process";
import { checkUrl, checkKey, connectSupabase, dashboardSteps } from "../scripts/byhand/connect.mjs";
import { makeBundle, writeBundle, wrapMigration, tagFor } from "../scripts/byhand/bundle.mjs";
import { makeGuide, guideDomain, domainOf, DOC } from "../scripts/byhand/guide.mjs";
import { parseConfig } from "../scripts/golive/lib.mjs";
import { Stop } from "../scripts/provision/lib.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const REF = "abcdefghijklmnopqrst";
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const jwt = (payload) => b64({ alg: "HS256", typ: "JWT" }) + "." + b64(payload) + ".c2lnbmF0dXJlLXN0YW5kLWlu";
const ANON = jwt({ iss: "supabase", ref: REF, role: "anon", exp: 4102444800 });
const SERVICE = jwt({ iss: "supabase", ref: REF, role: "service_role" });
const PUBLISHABLE = "sb_publishable_StandInKey0123456789";
const BRAND = { name: "Example Pets", domain: "examplepets.example" };

function scratch({ branch = "work", domain = true } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "byhand-test-"));
  const copy = (rel) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.copyFileSync(path.join(ROOT, rel), path.join(root, rel)); };
  for (const rel of ["www/config.js", "www/content/en/prices.json", "worker/email/auth-templates/subjects.txt", "supabase/word-filter.sql", "supabase/answer-key.sql"]) copy(rel);
  const brand = JSON.parse(fs.readFileSync(path.join(ROOT, "www/brand.json"), "utf8"));
  Object.assign(brand, { name: BRAND.name, shortName: BRAND.name, title: BRAND.name, siteUrl: domain ? "https://" + BRAND.domain + "/" : brand.siteUrl });
  fs.writeFileSync(path.join(root, "www/brand.json"), JSON.stringify(brand, null, 2));
  fs.writeFileSync(path.join(root, "worker/email/auth-templates/subjects.txt"), "magic_link: Your Example Pets sign-in link\nconfirm_signup: Confirm your email for Example Pets\n");
  const mig = path.join(root, "supabase/migrations");
  fs.mkdirSync(mig, { recursive: true });
  fs.writeFileSync(path.join(mig, "0001_init.sql"), "create table public.profiles (id uuid primary key);\ncreate function public.f() returns int language plpgsql as $$ begin return 1; end; $$;\n");
  fs.writeFileSync(path.join(mig, "0002_tags.sql"), "-- mentions $tr_sql_0002$ and $tr_do_0002$ on purpose\nselect '$tr_sql_0002$';\n" + "-- padding\n".repeat(3000));
  fs.writeFileSync(path.join(mig, "0003_more.sql"), "create table public.more (x int);\n" + "-- padding\n".repeat(3000));
  const git = (...a) => spawnSync("git", a, { cwd: root, encoding: "utf8" });
  git("init", "-q", "-b", branch); git("-c", "user.email=t@example.test", "-c", "user.name=t", "commit", "-q", "--allow-empty", "-m", "start");
  return root;
}
const lines = () => { const out = []; const f = (s) => out.push(String(s)); f.lines = out; return f; };

/* ---------- connect:supabase: the shapes ---------- */

test("checkUrl takes the Project URL and refuses everything else with a plain reason", () => {
  assert.deepEqual(checkUrl(" https://" + REF + ".supabase.co/ "), { url: "https://" + REF + ".supabase.co", ref: REF });
  assert.throws(() => checkUrl("https://supabase.com/dashboard/project/" + REF), (e) => e instanceof Stop && e.message.includes("https://" + REF + ".supabase.co"));
  assert.throws(() => checkUrl("postgresql://postgres:pw@db." + REF + ".supabase.co:5432/postgres"), (e) => e instanceof Stop && /connection string/.test(e.message) && !e.message.includes("pw@"));
  for (const bad of ["http://" + REF + ".supabase.co", "https://" + REF + ".supabase.co.evil.example", "https://short.supabase.co", "https://" + REF + ".supabase.co/rest/v1", "", "https://ABCDEFGHIJKLMNOPQRST.supabase.co"]) {
    assert.throws(() => checkUrl(bad), Stop, bad);
  }
});

test("checkKey takes the anon and publishable keys, and refuses every secret without repeating it", () => {
  assert.deepEqual(checkKey(ANON, REF), { key: ANON, type: "anon" });
  assert.deepEqual(checkKey(" " + PUBLISHABLE + "\n", REF), { key: PUBLISHABLE, type: "publishable" });
  const secrets = [SERVICE, "sb_secret_StandInSecret0123456789", "sk_live_StandIn0123456789", "rk_test_StandIn0123456789", "whsec_StandIn0123456789",
    "postgresql://postgres:hunter2@db.example.test:5432/postgres"];
  for (const s of secrets) {
    assert.throws(() => checkKey(s, REF), (e) => e instanceof Stop && /secret|password/i.test(e.message) && !e.message.includes(s), s.slice(0, 12));
  }
  assert.throws(() => checkKey(SERVICE, REF), /make a new one/, "a secret key: says to replace it");
  assert.throws(() => checkKey(jwt({ ref: REF, role: "authenticated" }), REF), /not anon/);
  assert.throws(() => checkKey(jwt({ ref: "zzzzzzzzzzzzzzzzzzzz", role: "anon" }), REF), /another project/);
  assert.throws(() => checkKey(jwt({ ref: REF, role: "anon", exp: 1000 }), REF), /expired/);
  for (const bad of ["", "hello", "sb_something_else_key", "eyJnot.a.jwt", "sb_publishable_x"]) assert.throws(() => checkKey(bad, REF), Stop, bad);
});

/* ---------- connect:supabase: the file ---------- */

test("connect:supabase writes exactly supabaseUrl and supabaseAnonKey, masks the key, and lists the dashboard clicks", () => {
  const root = scratch();
  const file = path.join(root, "www/config.js"), before = fs.readFileSync(file, "utf8");
  const out = lines();
  const r = connectSupabase({ url: "https://" + REF + ".supabase.co/", key: ANON }, { root, out, allowReservedDomain: true });
  assert.equal(r.changed, true);
  const after = fs.readFileSync(file, "utf8");
  const a = parseConfig(after), b = parseConfig(before);
  assert.equal(a.supabaseUrl, "https://" + REF + ".supabase.co");
  assert.equal(a.supabaseAnonKey, ANON);
  for (const k of Object.keys(b)) if (!["supabaseUrl", "supabaseAnonKey"].includes(k)) assert.equal(JSON.stringify(a[k]), JSON.stringify(b[k]), k + " unchanged");
  assert.equal(JSON.stringify(a.flags), JSON.stringify(b.flags), "no flag changed");
  const changed = before.split("\n").filter((l, i) => l !== after.split("\n")[i]);
  assert.equal(changed.length, 2, "two lines changed");
  const text = out.lines.join("\n");
  assert.ok(!text.includes(ANON), "the key is never printed in full");
  for (const want of ["Site URL  https://" + BRAND.domain, "https://" + BRAND.domain + "/**", "https://www." + BRAND.domain + "/**", "http://localhost:5173/**",
    "\"Confirm email\" on", "Your Example Pets sign-in link", "Confirm your email for Example Pets", "worker/email/auth-templates/magic_link.html", "SMTP Settings", "Before inviting anyone else"]) {
    assert.ok(text.includes(want), "prints: " + want);
  }
  /* again: nothing to change */
  const out2 = lines();
  assert.equal(connectSupabase({ url: "https://" + REF + ".supabase.co", key: ANON }, { root, out: out2, allowReservedDomain: true }).changed, false);
  assert.match(out2.lines.join("\n"), /already has this project's address and key/);
  assert.equal(fs.readFileSync(file, "utf8"), after);
});

test("connect:supabase: a dry run changes nothing; a secret changes nothing; main is refused", () => {
  const root = scratch();
  const file = path.join(root, "www/config.js"), before = fs.readFileSync(file, "utf8");
  const out = lines();
  connectSupabase({ url: "https://" + REF + ".supabase.co", key: PUBLISHABLE, dry: true }, { root, out, allowReservedDomain: true });
  assert.equal(fs.readFileSync(file, "utf8"), before);
  assert.match(out.lines.join("\n"), /DRY RUN/);
  assert.throws(() => connectSupabase({ url: "https://" + REF + ".supabase.co", key: SERVICE }, { root, out: lines() }), Stop);
  assert.equal(fs.readFileSync(file, "utf8"), before);
  const main = scratch({ branch: "main" });
  const mainBefore = fs.readFileSync(path.join(main, "www/config.js"), "utf8");
  assert.throws(() => connectSupabase({ url: "https://" + REF + ".supabase.co", key: ANON }, { root: main, out: lines(), allowReservedDomain: true }), /main/);
  assert.equal(fs.readFileSync(path.join(main, "www/config.js"), "utf8"), mainBefore);
});

test("connect:supabase from the command line: exit 1 and \"Stopped\" for the service_role key, the key not echoed", () => {
  const root = scratch();
  const before = fs.readFileSync(path.join(root, "www/config.js"), "utf8");
  const r = spawnSync(process.execPath, [path.join(ROOT, "scripts/byhand/connect.mjs"), "--root", root, "--url", "https://" + REF + ".supabase.co", "--key", SERVICE], { encoding: "utf8" });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Stopped: That key looks like the Supabase service_role key/);
  assert.ok(!(r.stdout + r.stderr).includes(SERVICE));
  assert.equal(fs.readFileSync(path.join(root, "www/config.js"), "utf8"), before);
});

test("connect:supabase --local: a Supabase on this computer only with --local, and only a loopback address", () => {
  const LOCAL_ANON = jwt({ iss: "supabase-demo", role: "anon", exp: 4102444800 });
  assert.deepEqual(checkUrl("http://127.0.0.1:55321/", { local: true }), { url: "http://127.0.0.1:55321", ref: "", local: true });
  assert.deepEqual(checkUrl("http://localhost:54321", { local: true }), { url: "http://localhost:54321", ref: "", local: true });
  assert.throws(() => checkUrl("http://127.0.0.1:55321"), (e) => e instanceof Stop && /--local/.test(e.message));
  for (const bad of ["https://" + REF + ".supabase.co", "http://192.168.1.5:54321", "http://127.0.0.1", "http://localhost:54321/rest/v1", "https://127.0.0.1:54321", "http://user@127.0.0.1:54321"]) {
    assert.throws(() => checkUrl(bad, { local: true }), Stop, bad);
  }
  const root = scratch(), out = lines();
  const r = connectSupabase({ url: "http://127.0.0.1:55321", key: LOCAL_ANON, local: true }, { root, out });
  const cfg = parseConfig(fs.readFileSync(path.join(root, "www/config.js"), "utf8"));
  assert.equal(r.changed, true);
  assert.equal(cfg.supabaseUrl, "http://127.0.0.1:55321");
  assert.equal(cfg.supabaseAnonKey, LOCAL_ANON);
  assert.ok(!out.lines.join("\n").includes(LOCAL_ANON), "the key is masked");
  assert.ok(!/Redirect URLs/.test(out.lines.join("\n")), "no dashboard steps for a local rehearsal");
  /* the service_role key is still refused, local or not */
  assert.throws(() => connectSupabase({ url: "http://127.0.0.1:55321", key: jwt({ role: "service_role" }), local: true }, { root, out: lines() }), Stop);
});

test("connect:supabase without a domain yet: the GitHub Pages address, and a note to give --domain", () => {
  const root = scratch({ domain: false });
  const out = lines();
  connectSupabase({ url: "https://" + REF + ".supabase.co", key: ANON, dry: true }, { root, out });
  const text = out.lines.join("\n");
  assert.match(text, /github\.io\/My-pup\/\*\*/);
  assert.match(text, /--domain <your domain>/);
  assert.ok(dashboardSteps(root, null).length > 5);
});

/* ---------- supabase:bundle ---------- */

test("the bundle wraps each migration so it is skipped once recorded, with tags that cannot clash", () => {
  const root = scratch();
  const b = makeBundle(root, { partKb: 32 });
  assert.equal(b.migrations.length, 3);
  for (const m of b.migrations) {
    assert.ok(b.all.includes("where version = '" + m.version + "') then"), m.version + " checks the list first");
    assert.ok(b.all.includes("insert into supabase_migrations.schema_migrations (version, name) values ('" + m.version + "', '" + m.name + "');"), m.version + " is recorded");
  }
  assert.ok(b.all.indexOf("create table if not exists supabase_migrations.schema_migrations") < b.all.indexOf("-- 0001_init.sql"), "the list is made first");
  const at = (s) => b.all.indexOf("\n-- " + s);
  assert.ok(at("0001_init.sql") < at("0002_tags.sql") && at("0002_tags.sql") < at("0003_more.sql") && at("0003_more.sql") < at("supabase/word-filter.sql (adds") && at("supabase/word-filter.sql (adds") < at("supabase/answer-key.sql (adds"), "in order, then the filters");
  /* 0002 mentions the default tags on purpose: others are used */
  const w = wrapMigration(fs.readFileSync(path.join(root, "supabase/migrations/0002_tags.sql"), "utf8"), { version: "0002", name: "tags" });
  assert.ok(w.includes("$tr_sql_0002_1$") && w.includes("$tr_do_0002_1$"));
  assert.equal(tagFor("x $a$ y", "a"), "$a_1$");
  /* the filters lose their own begin/commit */
  const tail = b.all.slice(b.all.indexOf("-- supabase/word-filter.sql"));
  assert.ok(!/^\s*(begin|commit)\s*;/im.test(tail), "no begin/commit left in the filters");
  assert.equal(makeBundle(root, { partKb: 32 }).all, b.all, "the same files give the same bytes");
});

test("the bundle's parts: whole migrations, in order, each guarded by the one before, together the same SQL", () => {
  const root = scratch();
  const b = makeBundle(root, { partKb: 32 });
  assert.ok(b.parts.length >= 2, "split at 32 KB");
  assert.equal(b.parts[0].name, "supabase-part-01-of-0" + b.parts.length + ".sql");
  for (const [i, p] of b.parts.entries()) {
    if (i) assert.match(p.sql, new RegExp("Run part " + i + " first: migration " + b.parts[i - 1].to + " is not in the database yet"));
    else assert.match(p.sql, /no record of which migrations made them/);
  }
  const blocks = (s) => s.split(/(?=^-- \d{4}_)/m).slice(1).map((x) => x.split("\n-- supabase/")[0].trim());
  assert.deepEqual(b.parts.flatMap((p) => blocks(p.sql)), blocks(b.all), "the parts hold the same migrations as the one file");
  assert.ok(b.parts[b.parts.length - 1].sql.includes("-- supabase/answer-key.sql"), "the filters come last");
});

test("the bundle refuses a migration with its own transaction control; writeBundle replaces old parts", () => {
  const root = scratch();
  const out = path.join(root, "dist");
  fs.mkdirSync(out); fs.writeFileSync(path.join(out, "supabase-part-09-of-09.sql"), "old");
  const w = writeBundle(root, { partKb: 32 });
  assert.ok(!fs.existsSync(path.join(out, "supabase-part-09-of-09.sql")));
  assert.equal(fs.readFileSync(path.join(out, "supabase-all-in-one.sql"), "utf8"), w.all);
  fs.writeFileSync(path.join(root, "supabase/migrations/0004_tx.sql"), "begin;\ncreate table t (x int);\ncommit;\n");
  assert.throws(() => makeBundle(root), /transaction control/);
});

test("the bundle of this repository: every migration once, the word filter and the answer key, a stable fingerprint", () => {
  const b = makeBundle(ROOT);
  const files = fs.readdirSync(path.join(ROOT, "supabase/migrations")).filter((f) => f.endsWith(".sql"));
  assert.equal(b.migrations.length, files.length);
  for (const f of files) assert.equal(b.all.split("\n-- " + f + "\n").length, 2, f + " once");
  assert.ok(b.all.includes("-- supabase/word-filter.sql") && b.all.includes("-- supabase/answer-key.sql"));
  assert.equal(makeBundle(ROOT).fingerprint, b.fingerprint);
  for (const p of b.parts) assert.ok(Buffer.byteLength(p.sql) < 300 * 1024, p.name + " is under 300 KB");
});

/* ---------- byhand:guide ---------- */

test("the guide is written from brand.json: the domain's records, redirects, sign-in settings and prices", () => {
  const root = scratch();
  const g = makeGuide(root);
  assert.equal(g.domain, BRAND.domain);
  assert.equal(g.assumed, false);
  assert.equal(domainOf(g.text), BRAND.domain);
  for (const want of ["185.199.108.153", "185.199.111.153", "2606:50c0:8000::153", "2606:50c0:8003::153", "| CNAME | `www` (www." + BRAND.domain + ") | `rossfarrow83.github.io` | DNS only |",
    "`examplepets.co.uk`", "`examplepets.uk`", "concat(\"https://" + BRAND.domain + "\", http.request.uri.path)",
    "Site URL: `https://" + BRAND.domain + "`", "`https://www." + BRAND.domain + "/**`", "`Your Example Pets sign-in link`", "**$6.99**", "**$3**", "$9.99 a month",
    "West EU (London)", "`npm run connect:supabase -- --url <Project URL> --key <public key>`", "Enforce HTTPS", "npm run launch -- --domain " + BRAND.domain, "npm run golive:check",
    "client_reference_id", "(to check)"]) {
    assert.ok(g.text.includes(want), "has: " + want);
  }
  assert.ok(!/pawprentice/i.test(g.text), "nothing of the real brand in a renamed copy");
});

test("the guide's domain: --domain, else brand.json, else the name + .com marked as an assumption", () => {
  const root = scratch({ domain: false });
  assert.deepEqual(guideDomain(root), { domain: "example-pets.com", assumed: true });
  assert.match(makeGuide(root).text, /The domain here is an assumption/);
  assert.equal(makeGuide(root, { domain: "examplepets.example" }).domain, "examplepets.example");
  assert.throws(() => makeGuide(root, { domain: "https://x.example/" }), Stop);
});

test("docs/launch-by-hand.md is what npm run byhand:guide makes (--check)", () => {
  const r = spawnSync(process.execPath, [path.join(ROOT, "scripts/byhand/guide.mjs"), "--check"], { cwd: ROOT, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(fs.readFileSync(path.join(ROOT, DOC), "utf8").startsWith("<!-- GENERATED by npm run byhand:guide"));
  const root = scratch();
  fs.mkdirSync(path.join(root, "docs"));
  fs.writeFileSync(path.join(root, DOC), "stale");
  const r2 = spawnSync(process.execPath, [path.join(ROOT, "scripts/byhand/guide.mjs"), "--check", "--root", root], { encoding: "utf8" });
  assert.equal(r2.status, 1);
  assert.match(r2.stderr, /out of date/);
});
