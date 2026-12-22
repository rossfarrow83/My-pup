/* The CI tools (docs/ci.md), without a browser or GitHub: the split by measured time (tests/lib/ci-shard.js), the
   accessibility and all-flags parts, scripts/ci-balance.mjs's workflow reader and rebalancing, and the one retry of
   scripts/ci-test.sh (infrastructure errors only, never an assertion failure).
   Run with: node --test tests/ci-tools.test.mjs */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { parseWorkflow, stepKey, isBrowserStep, isTestStep, rebalance, a11yTimes } from "../scripts/ci-balance.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const SHARD = require("./lib/ci-shard.js");
const PLAN = require("./lib/all-flags-plan.js");

test("lpt: longest first to the least loaded part; deterministic; unknown names weigh the median; preload", () => {
  const w = { a: 10, b: 8, c: 5, d: 4, e: 3 };
  const r = SHARD.lpt(["a", "b", "c", "d", "e"], 2, { weight: w });
  assert.deepEqual(r.bins, [["a", "d"], ["b", "c", "e"]]);
  assert.deepEqual(r.loads, [14, 16]);
  assert.deepEqual(SHARD.lpt(["a", "b", "c", "d", "e"], 2, { weight: w }), r, "same input, same split");
  const u = SHARD.lpt(["a", "x", "b"], 3, { weight: { a: 10, b: 2 } });
  assert.deepEqual(u.loads.slice().sort((p, q) => p - q), [2, 10, 10], "x weighs the median of the known (10)");
  const p = SHARD.lpt(["a", "b", "c"], 2, { weight: { a: 5, b: 5, c: 5 }, preload: [Infinity] });
  assert.deepEqual(p.bins, [[], ["a", "b", "c"]], "a part preloaded with Infinity takes nothing");
  for (const n of [1, 2, 3, 6]) assert.deepEqual(SHARD.lpt(["a", "b", "c", "d", "e"], n, { weight: w }).bins.flat().sort(), ["a", "b", "c", "d", "e"], `every item once (${n})`);
  assert.deepEqual(SHARD.parseShard("2/6"), [2, 6]);
  for (const bad of ["", "0/3", "4/3", "x", undefined]) assert.equal(SHARD.parseShard(bad), null, String(bad));
});

test("accessibility parts: every suite in exactly one part, part 1 also has sections 1 to 7, a new suite at the end of SUITES is placed", () => {
  const src = fs.readFileSync(path.join(ROOT, "tests/a11y.js"), "utf8");
  const SUITES = JSON.parse(/const SUITES = (\[[^\]]*\])/.exec(src)[1].replace(/'/g, '"'));
  const t = SHARD.timings().a11y || {};
  for (const n of [2, 6, 7]) {
    const plus = [...SUITES, "a-suite-added-later"];
    const { bins } = SHARD.lpt(plus, n, { weight: t.suites || {}, preload: [t["sections-1-7"] ?? Infinity] });
    assert.deepEqual(bins.flat().sort(), plus.slice().sort(), `${n} parts`);
  }
  /* the shipped timings file is readable and has a time for most suites */
  assert.ok(typeof t["sections-1-7"] === "number" && t["sections-1-7"] > 60, "tests/ci-timings.json has sections 1-7");
  assert.ok(SUITES.filter((s) => typeof (t.suites || {})[s] === "number").length >= SUITES.length - 3, "most suites are timed");
});

test("all-flags parts: the parts together walk every combination once; part 1 carries the extra checks", () => {
  const all = PLAN.combos().map(PLAN.key).sort();
  for (const n of [1, 2, 3, 4]) {
    const parts = Array.from({ length: n }, (_, i) => PLAN.shard(i + 1, n).map(PLAN.key));
    assert.deepEqual(parts.flat().sort(), all, `${n} parts`);
    const shares = Array.from({ length: n }, (_, i) => PLAN.share(i + 1, n));
    assert.ok(Math.abs(shares.reduce((s, x) => s + x, 0) - 1) < 1e-9);
    if (n === 3) assert.ok(Math.max(...shares) < 0.37, `three parts within a few per cent of a third each (${shares.map((x) => x.toFixed(2))})`);
  }
  assert.equal(PLAN.shard(1, 1).length, 12);
});

test("ci-balance reads tests.yml: jobs, browser steps, shard keys", () => {
  const wf = parseWorkflow(fs.readFileSync(path.join(ROOT, ".github/workflows/tests.yml"), "utf8"));
  const ids = wf.map((j) => j.id);
  for (const id of ["changes", "checks", "app", "app2", "app3", "app4", "app5", "app6", "a11y", "summary"]) assert.ok(ids.includes(id), id);
  const app = wf.filter((j) => /^app\d*$/.test(j.id));
  const keys = app.flatMap((j) => j.steps.filter(isBrowserStep).map(stepKey));
  assert.equal(new Set(keys).size, keys.length, "no suite twice");
  assert.deepEqual(keys.filter((k) => k.startsWith("tests/all-flags.js")).sort(), ["tests/all-flags.js ALLFLAGS_SHARD=1/3", "tests/all-flags.js ALLFLAGS_SHARD=2/3", "tests/all-flags.js ALLFLAGS_SHARD=3/3"]);
  for (const j of app) {
    const first = j.steps.findIndex(isTestStep);
    assert.ok(first > 0 && j.steps.slice(first).every(isTestStep), `${j.id}: set-up first, then only tests`);
    assert.ok(j.steps.some(isBrowserStep), `${j.id}: at least one browser suite`);
  }
  /* every browser suite file the app jobs name exists */
  for (const k of keys) assert.ok(fs.existsSync(path.join(ROOT, k.split(" ")[0])), k);
  /* the summary waits for every other job; every job but changes, checks and summary waits for changes */
  const text = fs.readFileSync(path.join(ROOT, ".github/workflows/tests.yml"), "utf8");
  const needs = /^  summary:[\s\S]*?^    needs: \[([^\]]+)\]/m.exec(text)[1].split(",").map((x) => x.trim());
  assert.deepEqual(needs.slice().sort(), ids.filter((id) => id !== "summary").sort());
  assert.match(/^  summary:[\s\S]*?^    if: (.*)$/m.exec(text)[1], /always\(\)/);
  for (const id of ids.filter((x) => !["changes", "checks", "summary"].includes(x))) {
    const jobsText = text.slice(text.indexOf("\njobs:\n"));
    const block = jobsText.slice(jobsText.indexOf(`\n  ${id}:\n`) + 1).split(/\n {2}(?=[a-z0-9-]+:\n)/)[0];
    assert.match(block, /^ {4}needs: changes\b/m, id);
    assert.match(block, /^ {4}if: needs\.changes\.outputs\.\w+ == 'true'$/m, id);
  }
  /* the a11y job runs without the outer retry (tests/a11y.js retries per suite) */
  const a11y = wf.find((j) => j.id === "a11y");
  assert.equal(a11y.steps.find(isBrowserStep).env.CI_TEST_RETRY, "0");
});

test("a made-up workflow: names, runs (one line and blocks), env", () => {
  const wf = parseWorkflow(["name: X", "on: push", "jobs:", "  one:", "    name: First", "    runs-on: ubuntu-latest", "    steps:",
    "      - uses: actions/checkout@abc # v4", "        with:", "          persist-credentials: false",
    "      - name: A suite", "        run: bash scripts/ci-test.sh tests/a.js", "        env:", "          ALLFLAGS_SHARD: 2/3",
    "      - name: Several", "        run: |", "          npm ci", "          node x.js", "",
    "  two:", "    name: Second", "    steps:", "      - run: node --test tests/x.test.mjs"].join("\n"));
  assert.deepEqual(wf.map((j) => [j.id, j.name, j.steps.length]), [["one", "First", 3], ["two", "Second", 1]]);
  assert.equal(wf[0].steps[0].uses, "actions/checkout@abc");
  assert.equal(stepKey(wf[0].steps[1]), "tests/a.js ALLFLAGS_SHARD=2/3");
  assert.equal(wf[0].steps[2].run, "npm ci\nnode x.js");
  assert.equal(isBrowserStep(wf[1].steps[0]), false);
});

test("rebalance: moves and swaps from the slowest job while that helps; pinned steps stay", () => {
  const w = { a: 600, b: 300, c: 200, d: 100, e: 50, f: 40, z: 10 };
  const r = rebalance([["a", "b", "c", "d"], ["e", "z"], []], (k) => w[k], { pinned: new Set(["d", "z"]) });
  assert.ok(Math.max(...r.loads) <= 650, JSON.stringify(r));
  assert.ok(r.bins[0].includes("d") && r.bins[1].includes("z"), "pinned steps did not move");
  assert.deepEqual(r.bins.flat().sort(), ["a", "b", "c", "d", "e", "z"]);
  const even = rebalance([["a"], ["b", "c", "d"]], (k) => w[k]);
  assert.deepEqual(even.moves, [], "already as even as single moves allow");
});

test("per-suite accessibility times from a log", () => {
  const T = (s) => `2026-12-22T17:${s}.0000000Z`;
  const log = [`${T("14:27")} ##[group]Run bash scripts/ci-test.sh tests/a11y.js`, `${T("15:43")} admin: checked, 0 violation results`, `${T("16:35")} payments: checked, 0 violation results`, `${T("27:45")} art2: failed while being checked, trying again`, `${T("29:00")} art2: checked, 0 violation results`, `${T("29:01")} 0 distinct axe violations`].join("\n");
  const one = [`${T("14:27")} ##[group]Run bash scripts/ci-test.sh tests/a11y.js`, `${T("22:27")} part 1 of 6: section 8 suites store`, `${T("23:00")} store: checked, 0 violation results`, `${T("23:01")} 0 distinct axe violations`].join("\n");
  const runs = [{ jobs: [{ id: 1, name: "Accessibility (part 3 of 6)", conclusion: "success" }, { id: 2, name: "Accessibility (part 1 of 6)", conclusion: "success" }], logs: { 1: log, 2: one } }];
  const t = a11yTimes(runs);
  assert.deepEqual(t.suites, { admin: 76, payments: 52, art2: 745, store: 33 });
  assert.equal(t.sections, 480);
});

/* scripts/ci-test.sh with stand-in suites */
function ciTest(body, env = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ci-test-"));
  const suite = path.join(dir, "suite.js"), count = path.join(dir, "count"), summary = path.join(dir, "summary.md");
  fs.writeFileSync(suite, `const fs = require('fs'); const n = (fs.existsSync(${JSON.stringify(count)}) ? +fs.readFileSync(${JSON.stringify(count)}, 'utf8') : 0) + 1; fs.writeFileSync(${JSON.stringify(count)}, String(n));\n${body}`);
  const r = spawnSync("bash", [path.join(ROOT, "scripts/ci-test.sh"), suite], { encoding: "utf8", env: { ...process.env, GITHUB_STEP_SUMMARY: summary, ...env } });
  const out = { status: r.status, out: r.stdout + r.stderr, runs: +fs.readFileSync(count, "utf8"), summary: fs.existsSync(summary) ? fs.readFileSync(summary, "utf8") : "" };
  fs.rmSync(dir, { recursive: true, force: true });
  return out;
}

test("ci-test.sh: a pass runs once; an assertion failure is never retried", () => {
  assert.deepEqual((({ status, runs }) => ({ status, runs }))(ciTest("console.log('ok all')")), { status: 0, runs: 1 });
  const f = ciTest("console.error('FAIL the card is shown'); process.exit(1)");
  assert.deepEqual([f.status, f.runs], [1, 1]);
  assert.match(f.out, /::error title=suite\.js failed::FAIL the card is shown/);
  assert.doesNotMatch(f.out, /retried/);
  /* an infrastructure message next to an assertion failure: still not retried */
  const both = ciTest("console.error('FAIL x'); console.error('Error: page.click: Target page, context or browser has been closed'); process.exit(1)");
  assert.deepEqual([both.status, both.runs], [1, 1]);
  const assertion = ciTest("console.error('AssertionError [ERR_ASSERTION]: frame detached expected'); process.exit(1)");
  assert.equal(assertion.runs, 1);
});

test("ci-test.sh: one retry on EADDRINUSE, a closed browser or a detached frame, logged; never a second", () => {
  for (const msg of ["Error: listen EADDRINUSE: address already in use :::5173", "page.goto: Target page, context or browser has been closed", "Error: frame.click: Frame was detached"]) {
    const flaky = ciTest(`if (n === 1) { console.error(${JSON.stringify(msg)}); process.exit(1); } console.log('ok second time');`);
    assert.deepEqual([flaky.status, flaky.runs], [0, 2], msg);
    assert.match(flaky.out, /::warning title=suite\.js retried::exit 1 on an infrastructure error/);
    assert.match(flaky.summary, /retried `.*suite\.js` once/);
  }
  const always = ciTest("console.error('Error: listen EADDRINUSE'); process.exit(1)");
  assert.deepEqual([always.status, always.runs], [1, 2], "a second infrastructure failure fails the step");
  const off = ciTest("console.error('Error: listen EADDRINUSE'); process.exit(1)", { CI_TEST_RETRY: "0" });
  assert.deepEqual([off.status, off.runs], [1, 1], "CI_TEST_RETRY=0: no retry");
});
