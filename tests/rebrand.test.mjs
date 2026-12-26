/* npm run rebrand (scripts/rebrand.mjs; docs/rebrand.md), run on a throwaway copy of this repository: never on the
   repository itself. The old name and app id are read from www/brand.json, so the test still works after the real rebrand.
     1. the input checks and the text rules on their own;
     2. on a copy (its own git repository, on a branch feat/test): a dry run changes nothing; main and unsaved edits are
        refused; the real run with the made-up name "Example Pets" (app id com.example.pets, domain
        examplepets.example) changes every place a person sees the name, and none of the names that must stay (storage
        keys, caches, formats, calendar UIDs, webhook headers, the database); the generated copies, the native ids and
        the final scan all agree; a second run changes nothing;
     3. the structure browser suite on the renamed copy, when Playwright is installed (NODE_PATH=$(npm root -g));
        REBRAND_SMOKE=1 also runs the click-through smoke suite there (about 2 minutes).
   Run with: NODE_PATH=$(npm root -g) node --test tests/rebrand.test.mjs */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import { execFileSync, spawnSync } from "child_process";
import { createRequire } from "module";
import { fileURLToPath } from "url";
import * as RB from "../scripts/rebrand.mjs";

const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const NAME = "Example Pets", APP_ID = "com.example.pets", DOMAIN = "examplepets.example";
/* The name being replaced, in each of its forms, as the command itself works them out from www/brand.json and
   capacitor.config.json: "Trial Run" before the real rebrand, the real name after it. */
const CTX0 = RB.makeContext(RB.validate({ name: NAME, short: "Pets", appId: APP_ID, domain: DOMAIN }).value, REPO);
const OLD = CTX0.oldName, OLD_HYPHENED = OLD.replace(/ /g, "-"), OLD_SLUG = CTX0.oldSlug, OLD_PKG = CTX0.oldAppId.replace(/\./g, "/"), OLD_ICON = CTX0.oldIcon;
const esc = (t) => t.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
let COPY;
const git = (...a) => execFileSync("git", a, { cwd: COPY, encoding: "utf8" }).trim();
const rebrand = (...a) => spawnSync(process.execPath, ["scripts/rebrand.mjs", ...a], { cwd: COPY, encoding: "utf8" });
const read = (rel, root = COPY) => fs.readFileSync(path.join(root, rel), "utf8");
const exists = (rel) => fs.existsSync(path.join(COPY, rel));
const ARGS = ["--name", NAME, "--short", "Pets", "--app-id", APP_ID, "--domain", DOMAIN];

/* ---------- 1. input and rules ---------- */

test("input checks: the app id, the domain, the name's length and characters", () => {
  const v = (o) => RB.validate(o);
  assert.deepEqual(v({ name: NAME, appId: APP_ID, domain: DOMAIN }).errors, []);
  assert.match(v({ name: NAME, appId: "Com.Example" }).errors.join(), /reverse DNS/);
  assert.match(v({ name: NAME, appId: "com.new.app" }).errors.join(), /Java keyword/);
  assert.match(v({ name: NAME, appId: "pets" }).errors.join(), /reverse DNS/);
  assert.match(v({ name: NAME, domain: "https://examplepets.example/" }).errors.join(), /domain only/);
  assert.match(v({ name: NAME, domain: "not a domain" }).errors.join(), /not a domain/);
  assert.match(v({ name: "A".repeat(31) }).errors.join(), /at most 30/);
  assert.match(v({ name: "Rover's Permit" }).errors.join(), /apostrophes/);
  assert.match(v({ name: "Trial Run Two" }).errors.join(), /working name/);
  assert.match(v({}).errors.join(), /--name is required/);
  assert.match(v({ name: "Pawprentice Academy" }).warnings.join(), /about 12/);
  assert.equal(v({ name: "Pawprentice Academy", short: "Pawprentice" }).warnings.length, 0);
  assert.match(v({ name: NAME, appId: APP_ID }).warnings.join(), /com\.example/);
  assert.match(v({ name: NAME, logo: "/no/such/logo.svg" }).errors.join(), /no such file/);
  assert.equal(v({ name: "Paw Permit" }).value.slug, "paw-permit");
  assert.equal(RB.slugify("Pâw Pérmit!"), "paw-permit");
});

test("text rules: the name, articles, possessives, German compounds, download names; kept names untouched", () => {
  const ctx = { name: NAME, slug: "example-pets", oldName: "Trial Run", oldSlug: "trial-run", appId: APP_ID, oldAppId: "com.example.trialrun", icon: "ic_stat_example_pets", oldIcon: "ic_stat_trialrun", domain: DOMAIN };
  const apply = (s) => RB.textRules(ctx).reduce((t, [, rx, fn]) => t.replace(rx, fn), s);
  assert.equal(apply("A Trial Run admin checks it; Trial Run's note."), "An Example Pets admin checks it; Example Pets' note.");
  assert.equal(apply('"Hello,\\nTrial Run support"'), '"Hello,\\nExample Pets support"');
  assert.equal(apply("auf der Trial-Run-Website"), "auf der Example-Pets-Website");
  assert.equal(apply("TRIAL RUN"), "EXAMPLE PETS");
  assert.equal(apply('a.download = "trial-run-my-data.json"; "trial-run-" + x'), 'a.download = "example-pets-my-data.json"; "example-pets-" + x');
  assert.equal(apply("'file:///cache/trial-run-progress.png' /trial-run-my-data\\.json/"), "'file:///cache/example-pets-progress.png' /example-pets-my-data\\.json/");
  assert.equal(apply("support@trialrun.example, see trialrun.example"), `support@${DOMAIN}, see ${DOMAIN}`);
  assert.equal(apply("package com.example.trialrun.widgets; java/com/example/trialrun/"), "package com.example.pets.widgets; java/com/example/pets/");
  const kept = 'localStorage "trialrun.v1" trialrun.companion.v1 "trialrun-shell-93" "trialrun-media" trial-run-my-data-v1 trialrun-sim UID:x@trialrun X-TrialRun-Signature TrialRunWidgets trial-run-ask https://trial-run-ask.x.workers.dev ../trial-run-business/docs dist/trial-run-demo.zip a trial run ada@trialrun.example';
  assert.equal(apply(kept), kept);
  const ctx2 = { ...ctx, name: "Paw Permit" };
  assert.equal(RB.textRules(ctx2).reduce((t, [, rx, fn]) => t.replace(rx, fn), "a Trial Run admin, Trial Run's"), "a Paw Permit admin, Paw Permit's");
  /* A second rename, from a one-word name: its German compounds keep their hyphens too. */
  const ctx3 = { ...ctx, oldName: "Pawsome", oldSlug: "pawsome", oldAppId: "com.pawsome.app", oldIcon: "ic_stat_pawsome" };
  const apply3 = (t) => RB.textRules(ctx3).reduce((x, [, rx, fn]) => x.replace(rx, fn), t);
  assert.equal(apply3("auf der Pawsome-Website, Pawsome's note, a Pawsome admin"), "auf der Example-Pets-Website, Example Pets' note, an Example Pets admin");
  assert.equal(apply3('a.download = "pawsome-my-data.json"; com.pawsome.app java/com/pawsome/app/ ic_stat_pawsome'), 'a.download = "example-pets-my-data.json"; com.example.pets java/com/example/pets/ ic_stat_example_pets');
  /* And from this repository's own name, whatever it is now. */
  const applyNow = (t) => RB.textRules(CTX0).reduce((x, [, rx, fn]) => x.replace(rx, fn), t);
  assert.equal(applyNow(`auf der ${OLD_HYPHENED}-Website; ${OLD} support; "${OLD_SLUG}-my-data.json"`), 'auf der Example-Pets-Website; Example Pets support; "example-pets-my-data.json"');
});

test("the scan sorts what may stay from what a person could see", () => {
  const r = RB.scan([
    { path: "www/js/app/core/state.js", text: 'const KEY = "trialrun.v1";' },
    { path: "www/sw.js", text: 'const CACHE = "trialrun-shell-93";' },
    { path: "www/privacy.html", text: "<h1>Trial Run privacy</h1>" },
    { path: "www/js/app/features/daily.js", text: 'a.download = "trial-run-daily.ics";' },
    { path: "supabase/migrations/0001_init.sql", text: "-- Trial Run: first database migration." },
    { path: "www/config.js", text: 'supportEmail: "support@trialrun.example",' },
    { path: "www/js/app/features/sim/words.js", text: "// a trial run of the puppy's day" }
  ]);
  assert.deepEqual(r.failing.map((f) => f.path), ["www/privacy.html", "www/js/app/features/daily.js"]);
  assert.ok(r.byRule.storage && r.byRule.caches && r.byRule.database && r.byRule.words);
  assert.equal(r.pending.length, 1);
  assert.equal(RB.scan([{ path: "www/config.js", text: 'supportEmail: "support@trialrun.example",' }], { domain: true }).failing.length, 1, "a placeholder left after --domain fails");
  /* A second rename (from the made-up "Pawsome"): the app id chosen the first time may stay unless --app-id is given. */
  const second = [{ path: "android/app/build.gradle", text: 'applicationId "com.pawsome.app"' }, { path: "android/app/src/main/java/com/pawsome/app/MainActivity.java", text: "package com.pawsome.app;" }, { path: "www/privacy.html", text: "<h1>Pawsome privacy</h1> <p>PAWSOME</p>" }];
  const kept2 = RB.scan(second, { extraNames: ["Pawsome"], keptAppId: "com.pawsome.app" });
  assert.deepEqual(kept2.failing.map((f) => f.match), ["Pawsome", "PAWSOME"]);
  assert.equal(kept2.byRule["app-id"].count, 3);
  assert.deepEqual(RB.scan(second, { extraNames: ["Pawsome"], appId: true }).failing.map((f) => f.path), ["android/app/build.gradle", "android/app/src/main/java/com/pawsome/app/MainActivity.java", "android/app/src/main/java/com/pawsome/app/MainActivity.java", "www/privacy.html", "www/privacy.html"], "an app id left after --app-id fails");
  for (const x of RB.SCAN_RULES) assert.ok(x.reason && x.reason.length > 40, `${x.id} has a reason`);
});

/* ---------- 2. on a copy ---------- */

before(() => {
  COPY = fs.mkdtempSync(path.join(os.tmpdir(), "rebrand-"));
  const files = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: REPO, encoding: "utf8" }).split("\0").filter(Boolean);
  for (const rel of files) {
    const from = path.join(REPO, rel);
    let st; try { st = fs.lstatSync(from); } catch { continue; }
    const to = path.join(COPY, rel);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    if (st.isSymbolicLink()) fs.symlinkSync(fs.readlinkSync(from), to); else if (st.isFile()) fs.copyFileSync(from, to);
  }
  for (const a of [["init", "-q", "-b", "main"], ["config", "user.email", "rebrand-test@example.test"], ["config", "user.name", "Rebrand test"], ["config", "commit.gpgsign", "false"], ["add", "-A"], ["commit", "-q", "-m", "base"], ["switch", "-q", "-c", "feat/test"]]) git(...a);
  /* The browser suites need the repo's packages (esbuild for the single-file build); kept out of git's sight. */
  if (fs.existsSync(path.join(REPO, "node_modules"))) { fs.symlinkSync(path.join(REPO, "node_modules"), path.join(COPY, "node_modules")); fs.appendFileSync(path.join(COPY, ".git/info/exclude"), "node_modules\n"); }
});
after(() => { if (COPY && !process.env.REBRAND_KEEP) fs.rmSync(COPY, { recursive: true, force: true }); else if (COPY) console.log("kept " + COPY); });

const snapshot = () => ({ head: git("rev-parse", "HEAD"), branch: git("rev-parse", "--abbrev-ref", "HEAD"), branches: git("branch", "--list"), status: git("status", "--porcelain"), brand: read("www/brand.json") });
/* Every device storage key and cache name the app code uses, so the test can prove none changes. */
const keptNames = () => {
  const out = new Set();
  const walk = (d) => { for (const e of fs.readdirSync(path.join(COPY, d), { withFileTypes: true })) { const r = d + "/" + e.name; if (e.isDirectory()) walk(r); else if (/\.(js|html|swift|java)$/.test(e.name)) for (const m of read(r).matchAll(/(?<=["'`@])(trialrun(?:[.\-:_][\w.\-]*)?|trial-run-[a-z-]+-v\d)/g)) if (!/^trialrun\.(example|app|test)\b/.test(m[1])) out.add(m[1].replace(/^trialrun-shell-\d+$/, "trialrun-shell-<n>")); } };
  for (const d of ["www", "ios", "android"]) walk(d);
  return [...out].sort();
};
let before0;

test("a dry run changes nothing, and lists what would change", () => {
  before0 = { snap: snapshot(), kept: keptNames(), supabase: git("rev-parse", "HEAD:supabase"), flags: read("www/js/app/core/flags.js"), catalogue: read("www/js/app/features/analytics/catalogue.js") };
  const r = rebrand(...ARGS, "--dry-run");
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /files change/);
  assert.match(r.stdout, new RegExp(esc(`move android/app/src/main/java/${OLD_PKG}/MainActivity.java -> android/app/src/main/java/com/example/pets/MainActivity.java`)));
  assert.match(r.stdout, /Dry run: nothing was changed/);
  assert.deepEqual(snapshot(), before0.snap);
  /* Without --domain and --app-id the placeholders may stay (pending), and the dry run still passes. */
  const r2 = rebrand("--name", NAME, "--dry-run");
  assert.equal(r2.status, 0, r2.stdout + r2.stderr);
  if (/trialrun\.example/.test(read("www/config.js"))) assert.match(r2.stdout, /pending .*until --domain is given/);
  assert.deepEqual(snapshot(), before0.snap);
});

test("refuses on main, with unsaved edits, and with bad input; changes nothing", () => {
  git("switch", "-q", "main");
  let r = rebrand(...ARGS);
  assert.equal(r.status, 2); assert.match(r.stderr, /refusing to run on main/);
  git("switch", "-q", "feat/test");
  fs.appendFileSync(path.join(COPY, "README.md"), "\nan unsaved edit\n");
  r = rebrand(...ARGS);
  assert.equal(r.status, 2); assert.match(r.stderr, /unsaved edits/);
  git("checkout", "--", "README.md");
  r = rebrand("--name", NAME, "--app-id", "com.Example");
  assert.equal(r.status, 2); assert.match(r.stderr, /reverse DNS/);
  assert.deepEqual(snapshot(), before0.snap);
});

test("the real run: one commit on rebrand/example-pets, every place a person sees the name changed", () => {
  const r = rebrand(...ARGS);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(git("rev-parse", "--abbrev-ref", "HEAD"), "rebrand/example-pets");
  assert.equal(git("rev-parse", "HEAD~1"), before0.snap.head, "one commit on top of the branch it started from");
  assert.equal(git("rev-parse", "feat/test"), before0.snap.head, "the starting branch is untouched");
  assert.equal(git("status", "--porcelain"), "", "everything committed");
  assert.equal(git("log", "-1", "--format=%s"), `Rebrand: ${OLD} is now Example Pets`);

  /* The brand file and its copies */
  const brand = JSON.parse(read("www/brand.json"));
  assert.deepEqual([brand.name, brand.shortName, brand.title, brand.appId, brand.siteUrl], [NAME, "Pets", NAME, APP_ID, `https://${DOMAIN}/`]);
  const man = JSON.parse(read("www/manifest.webmanifest"));
  assert.deepEqual([man.name, man.short_name], [NAME, "Pets"]);
  assert.match(read("www/index.html"), /<title>Example Pets<\/title>/);
  assert.match(read("www/index.html"), /apple-mobile-web-app-title" content="Pets"/);
  const cap = JSON.parse(read("capacitor.config.json"));
  assert.deepEqual([cap.appId, cap.appName, cap.plugins.LocalNotifications.smallIcon], [APP_ID, NAME, "ic_stat_example_pets"]);

  /* iOS */
  assert.equal([...read("ios/App/App.xcodeproj/project.pbxproj").matchAll(/PRODUCT_BUNDLE_IDENTIFIER = ([^;]+);/g)].map((m) => m[1]).join(), `${APP_ID},${APP_ID}`);
  assert.match(read("ios/App/App/Info.plist"), /<key>CFBundleDisplayName<\/key>\s*<string>Pets<\/string>/);
  assert.match(read("ios/App/TrialRunWidgets/Extension/TrialRunHomeWidget.swift"), /Text\("Example Pets"\)/);
  assert.match(read("ios/App/TrialRunWidgets/Shared/TRWidgetState.swift"), /appGroup = "group\.com\.example\.pets"/);
  /* Android: ids, names, the Java package moved and consistent, the notification icon renamed */
  const gradle = read("android/app/build.gradle");
  assert.match(gradle, /namespace = "com\.example\.pets"/); assert.match(gradle, /applicationId "com\.example\.pets"/);
  const strings = read("android/app/src/main/res/values/strings.xml");
  assert.match(strings, /name="app_name">Pets</); assert.match(strings, /name="title_activity_main">Example Pets</); assert.match(strings, /name="package_name">com\.example\.pets</);
  assert.ok(!exists(`android/app/src/main/java/${OLD_PKG}`), "the old package folder is gone");
  assert.match(read("android/app/src/main/java/com/example/pets/MainActivity.java"), /^package com\.example\.pets;/m);
  assert.match(read("android/app/src/main/java/com/example/pets/widgets/TrialRunWidget.java"), /^import com\.example\.pets\.R;/m);
  assert.ok(exists("android/app/src/main/res/drawable/ic_stat_example_pets.xml") && !exists(`android/app/src/main/res/drawable/${OLD_ICON}.xml`));
  assert.match(read("android/app/src/main/AndroidManifest.xml"), /@drawable\/ic_stat_example_pets/);
  assert.deepEqual(RB.nativeCheck(COPY), []);
  /* App links */
  assert.match(read("www/.well-known/apple-app-site-association"), /"TEAMID\.com\.example\.pets"/);
  assert.match(read("www/.well-known/assetlinks.json"), /"package_name": "com\.example\.pets"/);

  /* The static pages, the app's wording in three languages, emails, Workers, docs */
  for (const page of ["privacy", "terms", "join", "verify", "support", "delete-account", "back", "security"]) {
    const html = read(`www/${page}.html`);
    assert.ok(!html.includes(OLD) && /Example Pets/.test(html), `${page}.html names Example Pets only`);
  }
  assert.match(read("www/content/en/strings-backers.json"), /Backed Example Pets on Kickstarter/);
  assert.match(read("www/content/en/strings-council.json"), /An Example Pets admin checks/);
  assert.match(read("www/content/de/strings-backers.json"), /Example-Pets-Website/);
  assert.match(read("www/content/cy/strings-referrals.json"), /Example Pets/);
  assert.match(read("www/content/en/strings-privacy.json"), /example-pets-my-data\.json/);
  assert.match(read("www/js/app/features/privacy.js"), /a\.download = "example-pets-my-data\.json"/);
  assert.match(read("www/js/admin/ops-lib.js"), /\\nExample Pets support/);
  assert.equal(JSON.parse(read("worker/email/src/templates.gen.json")).brand.name, NAME);
  assert.match(read("worker/email/auth-templates/magic_link.html"), /<title>Your Example Pets sign-in link<\/title>/);
  assert.match(read("worker/email/auth-templates/subjects.txt"), /Your Example Pets sign-in link/);
  assert.match(read("worker/insurer/src/adapters.ts"), /Example Pets referral/);
  assert.match(read("worker/ask/src/prompt.ts"), /questions in "Example Pets"/);
  assert.match(read("worker/email/wrangler.toml"), /^SITE_URL = "https:\/\/examplepets\.example\/"$/m);
  assert.match(read("worker/email/wrangler.toml"), /^ALLOWED_ORIGINS = "https:\/\/examplepets\.example,https:\/\/rossfarrow83\.github\.io/m);
  const config = read("www/config.js");
  assert.match(config, /siteUrl: "https:\/\/examplepets\.example\/"/); assert.match(config, /supportEmail: "support@examplepets\.example"/); assert.match(config, /appLinkHosts: \["examplepets\.example"\]/);
  assert.match(read("www/.well-known/security.txt"), /^Contact: mailto:security@examplepets\.example$/m);
  assert.match(read("docs/partner-guide.md"), /Example Pets/);
  assert.match(read("deploy/cloudflare/github-forward.html"), /NEW_SITE = "https:\/\/examplepets\.example\/"/);

  /* What must never change */
  assert.deepEqual(keptNames(), before0.kept, "storage keys, caches, tags, calendar UIDs and formats are the same");
  const cacheNo = (t) => Number(/^const CACHE = "trialrun-shell-(\d+)";$/m.exec(t)[1]);
  assert.equal(cacheNo(read("www/sw.js")), cacheNo(read("www/sw.js", REPO)) + 1, "the offline copy is renewed, under the same cache prefix"); assert.match(read("www/sw.js"), /const MEDIA = "trialrun-media"/);
  assert.match(read("www/js/app/core/state.js"), /trialrun\.v1/);
  assert.match(read("www/content/en/strings-partners2.json"), /X-TrialRun-Signature/);
  assert.equal(git("rev-parse", "HEAD:supabase"), before0.supabase, "the database folder is untouched");
  assert.equal(read("www/js/app/core/flags.js").replace(/Example Pets/g, OLD), before0.flags, "flag names are unchanged (only the console messages name the product)");
  assert.equal(read("www/js/app/features/analytics/catalogue.js"), before0.catalogue, "analytics event names are unchanged");
  assert.match(read("worker/payments/src/index.ts"), /const APP = "trial-run";/);
  assert.match(read("worker/email/wrangler.toml"), /^name = "trial-run-email"$/m);
  assert.equal(read("CHANGELOG.md"), read("CHANGELOG.md", REPO), "the release history is as it was written");
  assert.match(read("CHANGELOG.md"), /Trial Run/);

  /* The generated copies agree, and the scan finds nothing a person could see */
  for (const c of [["scripts/brand.mjs", "--check"], ["scripts/seo-pages.mjs", "--check"], ["scripts/site-pages.mjs", "--check"], ["scripts/sw-list.mjs", "--check"], ["scripts/app-links.mjs", "--check"], ["worker/email/scripts/build-templates.mjs", "--check"], ["scripts/tm.mjs", "check"], ["scripts/content-lint.mjs"]]) {
    const x = spawnSync(process.execPath, c, { cwd: COPY, encoding: "utf8" });
    assert.equal(x.status, 0, c.join(" ") + "\n" + x.stdout + x.stderr);
  }
  const scan = rebrand("--scan", "--json");
  assert.equal(scan.status, 0, scan.stdout.slice(0, 3000));
  const s = JSON.parse(scan.stdout);
  assert.deepEqual(s.failing, []);
  assert.deepEqual(s.pending, []);
  assert.deepEqual(s.followUp.map((f) => f.path), [], "nothing left for later: the research dictionary's heading was replaced by 0053");
  assert.equal(s.byRule["database-replaced"].count, 1);
  assert.ok(s.byRule.storage.count > 100 && s.byRule.caches.count > 0 && s.byRule.calendar.count > 0);
  assert.equal(spawnSync("git", ["grep", "-l", OLD, "--", "www", "ios", "android", "worker/*/src", "docs", ":!docs/rebrand.md"], { cwd: COPY, encoding: "utf8" }).stdout, "", `no ${OLD} left where people read it`);
});

test("a second run changes nothing", () => {
  const head = git("rev-parse", "HEAD");
  const r = rebrand(...ARGS);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /Nothing to change/);
  assert.equal(git("rev-parse", "HEAD"), head);
  assert.equal(git("status", "--porcelain"), "");
});

/* ---------- 3. the browser suites on the renamed copy ---------- */

const hasPlaywright = (() => { try { createRequire(path.join(COPY || REPO, "x.js")).resolve("playwright"); return true; } catch { try { createRequire(import.meta.url).resolve("playwright"); return true; } catch { return !!process.env.NODE_PATH && fs.existsSync(path.join(process.env.NODE_PATH, "playwright")); } } })();
const suite = (name) => spawnSync(process.execPath, [`tests/${name}.js`], { cwd: COPY, encoding: "utf8", env: process.env, timeout: 15 * 60 * 1000 });

test("the structure suite passes on the renamed copy", { skip: !hasPlaywright && "Playwright is not installed (NODE_PATH=$(npm root -g))" }, () => {
  let r = suite("structure");
  if (r.status !== 0 && /EADDRINUSE|detached/.test(r.stdout + r.stderr)) r = suite("structure");
  assert.equal(r.status, 0, (r.stdout + r.stderr).split("\n").filter((l) => !/^ok /.test(l)).join("\n").slice(-4000));
});

test("the smoke suite passes on the renamed copy (REBRAND_SMOKE=1)", { skip: !(hasPlaywright && process.env.REBRAND_SMOKE) && "set REBRAND_SMOKE=1 (about 2 minutes)" }, () => {
  let r = suite("smoke");
  if (r.status !== 0 && /EADDRINUSE|detached/.test(r.stdout + r.stderr)) r = suite("smoke");
  assert.equal(r.status, 0, (r.stdout + r.stderr).slice(-4000));
  assert.match(r.stdout, /errors \[\]/);
});
