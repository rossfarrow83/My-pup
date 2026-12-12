/* The security tooling (docs/security-review.md): the dependency audit's threshold and allow-list rules
   (scripts/security/audit.mjs) and the secret scanner's patterns (scripts/security/secrets.mjs).
   Run with: node --test tests/security-tools.test.js
   Sample keys are put together at run time, so this file does not itself look like it holds a key. */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const load = (f) => import(path.join(__dirname, "..", "scripts", "security", f));
const vuln = (name, severity, ghsa, extra = {}) => ({ name, severity, via: [{ source: 1, name, title: name + " problem", url: "https://github.com/advisories/" + ghsa, severity, range: "<2" }], ...extra });
const report = (...vs) => ({ auditReportVersion: 2, vulnerabilities: Object.fromEntries(vs.map((v) => [v.name, v])) });

test("audit: production high fails, production moderate is a warning", async () => {
  const { evaluate } = await load("audit.mjs");
  const prod = report(vuln("a", "high", "GHSA-aaaa-aaaa-aaaa"), vuln("b", "moderate", "GHSA-bbbb-bbbb-bbbb"));
  const r = evaluate([{ dir: ".", prod, all: prod }], { advisories: [] }, "2026-12-12");
  assert.deepEqual(r.failures.map((x) => x.id), ["GHSA-aaaa-aaaa-aaaa"]);
  assert.deepEqual(r.warnings.map((x) => x.id), ["GHSA-bbbb-bbbb-bbbb"]);
});

test("audit: development-only high is a warning, development-only critical fails", async () => {
  const { evaluate } = await load("audit.mjs");
  const all = report(vuln("vitest", "high", "GHSA-cccc-cccc-cccc"), vuln("wrangler", "critical", "GHSA-dddd-dddd-dddd"));
  const r = evaluate([{ dir: "worker/ask", prod: report(), all }], { advisories: [] }, "2026-12-12");
  assert.deepEqual(r.failures.map((x) => [x.id, x.scope]), [["GHSA-dddd-dddd-dddd", "dev"]]);
  assert.deepEqual(r.warnings.map((x) => x.id), ["GHSA-cccc-cccc-cccc"]);
});

test("audit: a transitive advisory is counted once, on the package that has it", async () => {
  const { advisoriesOf } = await load("audit.mjs");
  const r = report(vuln("tar", "high", "GHSA-eeee-eeee-eeee"), { name: "@capacitor/cli", severity: "high", via: ["tar"] });
  assert.deepEqual(advisoriesOf(r).map((a) => [a.id, a.package]), [["GHSA-eeee-eeee-eeee", "tar"]]);
});

test("audit: the allow-list accepts a failing advisory until it expires, only where it says", async () => {
  const { evaluate } = await load("audit.mjs");
  const prod = report(vuln("a", "critical", "GHSA-aaaa-aaaa-aaaa"));
  const entry = { id: "GHSA-aaaa-aaaa-aaaa", package: "a", where: ["worker/ask"], reason: "Only reachable from the CLI, which we never run in the Worker", expires: "2027-01-31" };
  const reports = [{ dir: "worker/ask", prod, all: prod }, { dir: "worker/email", prod, all: prod }];
  const ok = evaluate(reports, { advisories: [entry] }, "2026-12-12");
  assert.deepEqual(ok.accepted.map((x) => x.dir), ["worker/ask"]);
  assert.deepEqual(ok.failures.map((x) => x.dir), ["worker/email"], "not accepted in another folder");
  assert.deepEqual(ok.errors, []);
  const late = evaluate(reports, { advisories: [entry] }, "2027-02-01");
  assert.equal(late.accepted.length, 0, "an expired entry accepts nothing");
  assert.match(late.errors.join(" "), /expired on 2027-01-31/);
});

test("audit: allow-list entries need a reason and an expiry within 180 days; unused ones are listed", async () => {
  const { checkAllowlist, evaluate } = await load("audit.mjs");
  const errs = checkAllowlist({ advisories: [{ id: "GHSA-x" }, { id: "GHSA-y", reason: "a long enough reason", expires: "2028-01-01" }] }, "2026-12-12");
  assert.equal(errs.length, 3, errs.join("\n"));
  const r = evaluate([{ dir: ".", prod: report(), all: report() }], { advisories: [{ id: "GHSA-zzzz-zzzz-zzzz", reason: "accepted for testing only", expires: "2027-01-01" }] }, "2026-12-12");
  assert.deepEqual(r.unused, ["GHSA-zzzz-zzzz-zzzz"]);
});

test("audit and Dependabot: every Worker is audited and kept up to date", async () => {
  const fs = require("node:fs");
  const { packageDirs } = await load("audit.mjs");
  const dirs = packageDirs(), root = path.join(__dirname, "..");
  const workers = fs.readdirSync(path.join(root, "worker")).filter((d) => fs.existsSync(path.join(root, "worker", d, "package.json")));
  const dependabot = fs.readFileSync(path.join(root, ".github", "dependabot.yml"), "utf8");
  for (const w of workers) {
    assert.ok(fs.existsSync(path.join(root, "worker", w, "package-lock.json")), "worker/" + w + " has a lockfile (npm ci, npm audit)");
    assert.ok(dirs.includes("worker/" + w), "worker/" + w + " is audited");
    assert.ok(dependabot.includes('"/worker/' + w + '"'), "worker/" + w + " is in .github/dependabot.yml");
  }
  assert.ok(dirs.includes(".") && dirs.includes("tests/integration"));
});

const SAMPLES = () => ({
  stripe: ["sk", "live", "4eC39HqLyjWDarjtT1zdp7dc"].join("_"),
  anthropic: "sk-" + "ant-api03-" + "A".repeat(90),
  github: "gh" + "p_" + "a1B2c3D4".repeat(5),
  aws: "AK" + "IA" + "IOSFODNN7EXAMPLE",
  webhook: "wh" + "sec_" + "MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw",
  supabase: "sb_" + "secret_" + "abcdefghijklmnopqrstuvwxyz",
  pem: "-----BEGIN " + "PRIVATE KEY-----\n" + "MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC7".repeat(2),
});

test("secrets: each documented key format is found, with a fingerprint and never the value", async () => {
  const { scanText } = await load("secrets.mjs");
  for (const [name, value] of Object.entries(SAMPLES())) {
    const found = scanText("const x = \"" + value + "\";\n");
    assert.equal(found.length, 1, name + " found once: " + JSON.stringify(found));
    assert.match(found[0].fingerprint, /^[0-9a-f]{12}$/);
    assert.ok(!JSON.stringify(found).includes(value.slice(8, 20)), name + ": the value is not repeated");
  }
});

test("secrets: a service role JWT is found, the public anon key is not", async () => {
  const { scanText } = await load("secrets.mjs");
  const jwt = (role) => [{ alg: "HS256", typ: "JWT" }, { iss: "supabase", ref: "abcdefghijklmnop", role, iat: 1700000000, exp: 2000000000 }].map((o) => Buffer.from(JSON.stringify(o)).toString("base64url")).join(".") + "." + "s".repeat(43);
  assert.equal(scanText("supabaseAnonKey: \"" + jwt("anon") + "\"").length, 0, "the anon key is public by design");
  assert.equal(scanText("SERVICE=" + jwt("service_role")).length, 1);
});

test("secrets: public keys, placeholders and code that only builds a PEM header are not findings", async () => {
  const { scanText, scanName } = await load("secrets.mjs");
  const fine = [
    'posthogKey: "phc_' + "a".repeat(40) + '"', 'revenuecatIosKey: "appl_' + "a".repeat(20) + '"', "STRIPE_SECRET_KEY = \"\"",
    'pem: "-----BEGIN ' + 'PRIVATE KEY-----\\n" + btoa(der)', "sk_" + "test_123", "npx wrangler secret put RESEND_API_KEY",
  ];
  for (const t of fine) assert.deepEqual(scanText(t), [], t);
  assert.ok(scanName("worker/email/.dev.vars") && scanName(".env") && scanName("android/app/release.jks") && scanName("ios/dist.p12"));
  assert.equal(scanName(".env.example"), null);
  assert.equal(scanName("www/index.html"), null);
});

test("secrets: an allow-list entry hides exactly that finding", async () => {
  const { scanFiles, scanText } = await load("secrets.mjs");
  const v = SAMPLES().stripe, fp = scanText(v)[0].fingerprint;
  const files = { "a.js": "x=" + v, "b.js": "y=" + v };
  const found = scanFiles(Object.keys(files), (f) => files[f], [{ fingerprint: fp, path: "a.js", reason: "test" }]);
  assert.deepEqual(found.map((x) => x.file), ["b.js"]);
});
