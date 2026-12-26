/* scripts/stage.mjs: the staging and preview copies of the web app (docs/release.md).
   Run with: node --test tests/stage.test.js */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const { spawnSync } = require("node:child_process");

const REPO = path.join(__dirname, "..");
const stage = (args, env) => spawnSync(process.execPath, [path.join(REPO, "scripts/stage.mjs"), ...args], { encoding: "utf8", env: Object.assign({}, process.env, env || {}) });
/* Each staged copy is about 90 MB: every folder made here is removed when the file's tests end, or runs fill the disk. */
const made = [];
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), "tr-stage-")); made.push(d); return d; };
test.after(() => { for (const d of made) fs.rmSync(d, { recursive: true, force: true }); });
/* Runs the staged config.js and returns window.TR_CONFIG. */
const configOf = (dir) => { const w = {}; vm.runInNewContext(fs.readFileSync(path.join(dir, "config.js"), "utf8"), { window: w }); return w.TR_CONFIG; };

test("the shipped staging overlay: staging flags on, services off until their variables are set, own flags.json", () => {
  const out = path.join(tmp(), "staging");
  const r = stage(["--out", out, "--label", "main abc1234"], { STAGING_SUPABASE_URL: "", STAGING_PAYMENTS_URL: "" });
  assert.equal(r.status, 0, r.stderr);
  const c = configOf(out);
  assert.equal(c.flags.pilot, true);
  assert.equal(c.flags.reviewMode, true);
  assert.equal(JSON.stringify(c.flags.locales), JSON.stringify(["en", "de", "cy"]));
  assert.equal(c.flags.payments, false, "no payments Worker: payments stays off");
  assert.equal(c.flags.serverMarking, false);
  assert.equal(c.supabaseUrl, "");
  assert.equal(c.remoteFlagsUrl, "flags.json");
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(out, "flags.json"), "utf8")).flags, {});
  const html = fs.readFileSync(path.join(out, "index.html"), "utf8");
  const ver = JSON.parse(fs.readFileSync(path.join(REPO, "package.json"), "utf8")).version;
  assert.match(html, new RegExp(`<body>\\n<div id="staging-label" role="note"[^>]*>Staging · v${ver.replace(/\./g, "\\.")} · main abc1234</div>`));
  assert.match(fs.readFileSync(path.join(out, "verify.html"), "utf8"), /id="staging-label"/);
  assert.equal(fs.readFileSync(path.join(REPO, "www/index.html"), "utf8").includes("staging-label"), false, "www/ itself is untouched");
});

test("variables switch services and their flags on; --set overrides one setting", () => {
  const out = path.join(tmp(), "s");
  const r = stage(["--out", out, "--set", "askUrl=", "--set", "siteUrl=https://x.example/staging/"], {
    STAGING_SUPABASE_URL: "https://stage.supabase.co", STAGING_SUPABASE_ANON_KEY: "anon-public", STAGING_PAYMENTS_URL: "https://pay.example", STAGING_ASK_URL: "https://ask.example",
  });
  assert.equal(r.status, 0, r.stderr);
  const c = configOf(out);
  assert.equal(c.supabaseUrl, "https://stage.supabase.co");
  assert.equal(c.paymentsUrl, "https://pay.example");
  assert.equal(c.siteUrl, "https://x.example/staging/");
  assert.equal(c.askUrl, "", "--set wins over the variable");
  assert.equal(c.flags.payments, true);
  assert.equal(c.flags.serverMarking, true);
  assert.equal(c.flags.liveHouseholds, true);
  assert.equal(c.flags.aiConsent, false, "askUrl ended up empty, so its flags stay as they were");
  assert.equal(c.flags.emails, false);
});

test("the staging service worker has its own caches and never deletes the live app's", () => {
  const out = path.join(tmp(), "s");
  assert.equal(stage(["--out", out]).status, 0);
  const sw = fs.readFileSync(path.join(out, "sw.js"), "utf8");
  assert.match(sw, /const CACHE = "trialrun-staging-shell-\d+";/);
  assert.match(sw, /const MEDIA = "trialrun-staging-media"/);
  assert.match(sw, /keys\.filter\(\(k\) => k\.startsWith\("trialrun-staging-"\) && k !== CACHE && k !== MEDIA\)/);
  const live = fs.readFileSync(path.join(REPO, "www/sw.js"), "utf8");
  assert.equal(sw.replace(/trialrun-staging-/g, "trialrun-").replace('k.startsWith("trialrun-") && ', ""), live, "nothing else changes");
});

test("search pages in a staging copy are never indexable, even when the live copy's are (docs/seo.md)", () => {
  const dir = tmp(), from = path.join(dir, "www"), out = path.join(dir, "s");
  fs.cpSync(path.join(REPO, "www"), from, { recursive: true, filter: (f) => !/[\\/](media|vendor)$/.test(f) });
  const page = path.join(from, "guides", "de", "wales.html");
  fs.writeFileSync(page, fs.readFileSync(page, "utf8").replace(/<meta name="robots" content="[^"]*">/, '<meta name="robots" content="index, follow">'));
  assert.equal(stage(["--from", from, "--out", out]).status, 0);
  const pages = fs.readdirSync(path.join(out, "guides"), { recursive: true }).map(String).filter((f) => f.endsWith(".html"));
  assert.ok(pages.length > 20);
  for (const f of pages) assert.match(fs.readFileSync(path.join(out, "guides", f), "utf8"), /<meta name="robots" content="noindex, nofollow">/, f);
});

test("an overlay with banner false adds no label; bad arguments stop", () => {
  const dir = tmp(), ov = path.join(dir, "o.json");
  fs.writeFileSync(ov, JSON.stringify({ banner: false, config: { supabaseUrl: "http://127.0.0.1:54321" } }));
  const out = path.join(dir, "s");
  assert.equal(stage(["--out", out, "--overlay", ov]).status, 0);
  assert.doesNotMatch(fs.readFileSync(path.join(out, "index.html"), "utf8"), /staging-label/);
  assert.equal(configOf(out).supabaseUrl, "http://127.0.0.1:54321");
  assert.equal(stage([]).status, 1);
  assert.equal(stage(["--out", path.join(REPO, "www", "x")]).status, 1, "never writes inside www/");
});
