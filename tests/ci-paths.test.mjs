/* Which test jobs a change runs (scripts/ci-paths.mjs, docs/ci.md): sample lists of changed files against the real
   repository (what its suites and Workers read today) and against a small made-up one. Without a browser.
   Run with: node --test tests/ci-paths.test.mjs */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { classify, context, referencedPaths, workerDeps, covers, appJobFiles, WORKERS } from "../scripts/ci-paths.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const ctx = context(ROOT);
const run = (...files) => classify(files, ctx);
const workersOn = (r) => WORKERS.filter((w) => r[`worker_${w}`]);
const EVERYTHING = { browser: true, integration: true, database: true, ...Object.fromEntries(WORKERS.map((w) => [`worker_${w}`, true])) };
const answers = (r) => Object.fromEntries(Object.entries(r).filter(([k]) => k !== "reason"));

test("no list, '*' or an empty push: everything runs", () => {
  for (const files of [[], [""], ["*"]]) assert.deepEqual(answers(classify(files, ctx)), EVERYTHING, JSON.stringify(files));
});

test("docs only (a feature's doc, a business note, the README, the changelog): no browser, no database, no Worker", () => {
  const r = run("docs/art2.md", "docs/launch-capacity.md", "README.md", "docs/ux-review/notes.md");
  assert.equal(r.browser, false, r.reason);
  assert.equal(r.integration, false);
  assert.equal(r.database, false);
  assert.deepEqual(workersOn(r), []);
  assert.match(r.reason, /no browser suite reads the 4 changed file\(s\); running: checks only/);
});

test("a doc a browser suite reads keeps the browser jobs on", () => {
  for (const f of ["docs/analytics.md", "docs/legal-review-list.md", "docs/lesson-clips.md", "docs/ARCHITECTURE.md", "docs/video.md", "docs/i18n/tm-baseline.json"]) {
    const r = run("docs/art2.md", f);
    assert.equal(r.browser, true, `${f}: ${r.reason}`);
    assert.match(r.reason, new RegExp(f.replace(/[./]/g, "\\$&")));
  }
});

test("app code, content, tests and scripts run the browser jobs and the integration job", () => {
  for (const f of ["www/js/app/main.js", "www/content/en/strings.json", "tests/smoke.js", "tests/lib/ready.js", "scripts/sw-list.mjs", "www/vendor/README.md", "android/app/src/main/AndroidManifest.xml", "deploy/app-links.json", "capacitor.config.json", "some-new-folder/file.txt"]) {
    const r = run(f);
    assert.equal(r.browser, true, f);
    assert.equal(r.integration, true, f);
  }
});

test("the database job runs only for supabase/; migrations also run the browser jobs (suites read them)", () => {
  assert.equal(run("www/js/app/main.js").database, false);
  assert.equal(run("scripts/loadtest/seed.sql").database, true, "launch_scale_check.sql seeds with the load test's seed");
  assert.equal(run("scripts/byhand/bundle.mjs").database, true, "supabase/tests/bundle.sh builds the SQL Editor bundle with it");
  const checks = run("supabase/tests/retention_check.sql", "supabase/tests/run.sh");
  assert.deepEqual([checks.integration, checks.database], [true, true], checks.reason);
  /* the database checks alone run the app jobs only while something there reads all of supabase/ (today
     tests/golive.test.mjs, in an app job, copies it for setup:supabase) */
  assert.equal(checks.browser, [...ctx.browserRefs].some((r) => covers(r, "supabase/tests/run.sh")), checks.reason);
  const mig = run("supabase/migrations/0099_example.sql");
  assert.deepEqual([mig.browser, mig.integration, mig.database], [true, true, true]);
  assert.equal(run("supabase/word-filter.json").browser, true, "tests/admin.js reads the word filter");
  assert.deepEqual(workersOn(mig), []);
});

test("each Worker job runs for its own folder, the shared folder and the app files it imports", () => {
  assert.deepEqual(workersOn(run("worker/ask/src/index.ts")), ["ask"]);
  assert.deepEqual(workersOn(run("worker/payments/test/x.test.ts")), ["payments"]);
  assert.deepEqual(workersOn(run("worker/shared/security-headers.ts")), WORKERS);
  assert.deepEqual(workersOn(run("www/content/en/prices.json")), ["payments", "email"], "prices: payments imports it; email builds from all of www/");
  assert.deepEqual(workersOn(run("www/js/app/features/qa/screen.js")), ["ask", "email"]);
  assert.deepEqual(workersOn(run("www/brand.json")), ["email", "push"]);
  assert.deepEqual(workersOn(run("www/content/en/strings-insurer.json")), ["email", "insurer"]);
  assert.deepEqual(workersOn(run("tests/smoke.js")), []);
  assert.deepEqual(workersOn(run("docs/payments.md")), []);
  /* tests/pages.js reads every Worker's source (the privacy page names each outside service), so the browser jobs run too */
  assert.equal(run("worker/ask/src/index.ts").browser, true);
  assert.equal(run("worker/ask/src/index.ts").integration, true);
});

test("what each Worker reaches outside its folder is found by following its paths", () => {
  const ask = workerDeps("ask", ROOT), push = workerDeps("push", ROOT), email = workerDeps("email", ROOT);
  assert.ok(ask.has("worker/shared/security-headers.ts"));
  assert.ok(ask.has("www/js/app/features/qa/screen.js"));
  assert.ok(push.has("www/brand.json") && push.has("www/content/en/live-schedule.json"));
  assert.ok(email.has("www/"), "scripts/build-templates.mjs joins __dirname with ../../../www");
  for (const w of WORKERS) for (const d of workerDeps(w, ROOT)) assert.ok(!d.startsWith(`worker/${w}/`) && !d.startsWith(".."), `${w}: ${d}`);
});

test("a change to the test set-up runs everything", () => {
  for (const f of [".github/workflows/tests.yml", "scripts/ci-test.sh", "scripts/ci-paths.mjs", "scripts/ci-balance.mjs", "tests/ci-timings.json", "tests/lib/ci-shard.js", "package-lock.json", "package.json"]) {
    const r = run("docs/art2.md", f);
    assert.deepEqual(answers(r), EVERYTHING, f);
    assert.match(r.reason, /the test set-up changed/);
  }
});

test("other workflows and the integration suite alone do not run the browser jobs", () => {
  const wf = run(".github/workflows/release.yml", ".github/dependabot.yml");
  assert.equal(wf.browser, false, wf.reason);
  assert.equal(wf.integration, false);
  const it = run("tests/integration/journeys.mjs");
  assert.deepEqual([it.browser, it.integration, it.database], [false, true, false]);
  assert.equal(run(".github/workflows/pages.yml").browser, true, "tests/store-polish.js reads pages.yml");
});

test("paths named in code: quoted paths, path.join pieces, a whole folder, root Markdown; comments without quotes do not count", () => {
  const src = `
    /* docs/not-read.md is only mentioned here */
    const a = fs.readFileSync(path.join(REPO, 'docs/analytics.md'), 'utf8');
    const b = path.join(REPO, 'supabase', 'migrations');
    const c = path.join(REPO, "worker", w, "src");
    const d = read("CHANGELOG.md");
    const e = path.join(REPO, 'deploy');
    const f = \`worker/\${w}\`;`;
  const refs = referencedPaths(src);
  assert.deepEqual([...refs].sort(), ["CHANGELOG.md", "deploy/", "docs/analytics.md", "supabase/migrations", "worker/", "worker/"].filter((x, i, a) => a.indexOf(x) === i).sort());
  assert.ok(covers("supabase/migrations", "supabase/migrations/0001.sql"));
  assert.ok(!covers("supabase/migrations", "supabase/migrations-old/0001.sql"));
  assert.ok(covers("worker/", "worker/ask/src/index.ts"));
  assert.ok(covers("docs/analytics.md", "docs/analytics.md"));
});

test("a made-up repository: the rules, not today's files", () => {
  const fake = { browserRefs: new Set(["docs/read-by-a-suite.md"]), workerDeps: { ask: new Set(["www/data/"]), payments: new Set(), email: new Set(), insurer: new Set(), push: new Set() } };
  const r = classify(["docs/other.md", "worker/README.md"], fake);
  assert.equal(r.browser, false);
  assert.equal(r.integration, true, "anything under worker/ runs the integration job");
  assert.deepEqual(workersOn(r), []);
  assert.equal(classify(["docs/read-by-a-suite.md"], fake).browser, true);
  assert.deepEqual(workersOn(classify(["www/data/x.json"], fake)), ["ask"]);
  const db = classify(["supabase/tests/retention_check.sql"], fake);
  assert.deepEqual([db.browser, db.integration, db.database], [false, true, true], "database checks alone: database and integration only");
});

test("only what the app and accessibility jobs run counts: the checks job's own tests do not keep a doc on", () => {
  const files = appJobFiles(ROOT);
  assert.ok(files.includes("tests/smoke.js") && files.includes("tests/sim/properties-scoring.test.mjs") && files.includes("tests/golive.test.mjs"), "steps, globs and unit tests in app jobs");
  assert.ok(files.includes("tests/cy.js") && files.includes("tests/all-flags.js"), "a11y SUITES and the all-flags parts");
  assert.ok(!files.includes("tests/content-lint.test.mjs") && !files.includes("tests/structure.js") && !files.includes("tests/ci-paths.test.mjs"), "checks job");
  assert.equal(run("docs/content-glossary.md").browser, false, "read by the content lint, which runs in the checks job");
});

test("the command line: a file list in, name=value lines and $GITHUB_OUTPUT out", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ci-paths-"));
  const list = path.join(dir, "files.txt"), out = path.join(dir, "out.txt");
  fs.writeFileSync(list, "docs/art2.md\nREADME.md\n");
  const r = spawnSync(process.execPath, [path.join(ROOT, "scripts/ci-paths.mjs"), "--files", list, "--github-output"], { encoding: "utf8", env: { ...process.env, GITHUB_OUTPUT: out, GITHUB_STEP_SUMMARY: "" } });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^browser=false$/m);
  assert.match(r.stdout, /^worker_ask=false$/m);
  const written = fs.readFileSync(out, "utf8");
  for (const k of ["browser", "integration", "database", ...WORKERS.map((w) => `worker_${w}`)]) assert.match(written, new RegExp(`^${k}=false$`, "m"));
  const all = spawnSync(process.execPath, [path.join(ROOT, "scripts/ci-paths.mjs")], { encoding: "utf8", input: "*\n", env: { ...process.env, GITHUB_OUTPUT: "", GITHUB_STEP_SUMMARY: "" } });
  assert.match(all.stdout, /^browser=true$/m);
  fs.rmSync(dir, { recursive: true, force: true });
});
