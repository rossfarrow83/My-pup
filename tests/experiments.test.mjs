/* Unit tests for experiments (docs/experiments.md): the strict check of definitions, the deterministic and sticky
   assignment and its spread over many install ids (chi-square), the targeting, the denylist of experiment points,
   the z-test and sample size maths, the proposal builder, and that the Feature switches proposal keeps the
   experiments list. No browser, no network.
   Run with: node --test tests/experiments.test.mjs */
import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DENIED_PREFIXES, DENIED_WORDS, POINTS, deniedPoint, experimentPoint, setExperimentChooser } from "../www/js/app/core/experiment-points.js";
import { INTRO_POINT, PAYWALL_POINT } from "../www/js/app/features/experiments/points.js";
import { ANALYTICS_EVENTS } from "../www/js/app/features/analytics/catalogue.js";
import { MAX_DAYS, assignVariant, bucket, checkExperiment, eligible, normalCdf, proposeExperiment, sampleSize, stateOf, twoProportion, validateExperiments, whyText } from "../www/js/app/features/experiments/model.js";
import { proposeFlags } from "../www/js/admin/ops-lib.js";
import { REMOTE_POLICY } from "../www/js/app/core/remote-flags.js";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const CTX = { points: POINTS, events: ANALYTICS_EVENTS };
const EXP = (o = {}) => Object.assign({ id: "intro-headline-1", status: "running", point: "onboarding.intro", variants: [{ id: "control", weight: 50 }, { id: "b", weight: 50 }],
  targeting: { course: ["puppy"], locale: ["en", "de", "cy"], newUsersOnly: true }, start: "2027-01-11", end: "2027-02-07", metric: "onboarding_done" }, o);
const PAY = (o = {}) => Object.assign({ id: "paywall-free-first", status: "running", point: "paywall.explainer", variants: [{ id: "control", weight: 50 }, { id: "b", weight: 50 }],
  start: "2027-01-11", end: "2027-02-07", metric: "purchase_started" }, o);
const why = (e) => checkExperiment(e, CTX).why;
const uuid = () => crypto.randomUUID();

/* ---------- The points shipped, and the denylist ---------- */
test("the shipped points are registered, each with a control and its variants in code", () => {
  assert.deepEqual(Object.keys(POINTS).sort(), ["onboarding.intro", "paywall.explainer"]);
  assert.deepEqual([...INTRO_POINT.variants], ["control", "b"]);
  assert.deepEqual([...PAYWALL_POINT.variants], ["control", "b"]);
  assert.deepEqual([...INTRO_POINT.courses], ["puppy"]);
  assert.equal(PAYWALL_POINT.courses, null);
  for (const p of Object.values(POINTS)) assert.equal(deniedPoint(p.id), "", p.id + " must not be on the denylist");
});

test("with no engine every point shows its control", () => {
  setExperimentChooser(null);
  assert.equal(INTRO_POINT.value(), "");
  assert.equal(PAYWALL_POINT.value(), "free_last");
});

test("a chooser can only pick among the variants shipped in code; anything else is the control", () => {
  try {
    setExperimentChooser((id) => (id === "paywall.explainer" ? "b" : "<b>hi</b>"));
    assert.equal(PAYWALL_POINT.value(), "free_first");
    assert.equal(INTRO_POINT.value(), "", "an unknown variant name gives the control, never the name itself");
    setExperimentChooser(() => { throw new Error("boom"); });
    assert.equal(PAYWALL_POINT.value(), "free_last", "a chooser that throws gives the control");
    setExperimentChooser(() => "toString");
    assert.equal(PAYWALL_POINT.value(), "free_last", "inherited names are not variants");
  } finally { setExperimentChooser(null); }
});

test("the denylist: the test, pass marks, certificate, safety and health content, consent and prices can never be a point", () => {
  for (const id of ["test.theory.questions", "theory.passmark", "certificate.title", "safety.hazards", "health.vaccines", "vet.call", "price.learner", "prices.gbp",
    "checkout.button", "consent.analytics", "privacy.notice", "paywall.price_box", "road.test_card", "learn.safety", "trial.pass_mark", "me.certificate_card",
    "onboarding.vet_tip", "paywall.amount", "paywall.charge", "learn.health_tips"]) {
    assert.notEqual(deniedPoint(id), "", id + " should be denied");
  }
  for (const p of DENIED_PREFIXES) assert.notEqual(deniedPoint(p + "x"), "");
  for (const w of DENIED_WORDS) assert.notEqual(deniedPoint("road." + w), "");
  for (const id of ["onboarding.intro", "paywall.explainer", "road.next_button", "me.layout"]) assert.equal(deniedPoint(id), "", id);
  const errors = [];
  const orig = console.error; console.error = (m) => errors.push(m);
  try {
    const bad = experimentPoint("test.theory.order", { control: "a", b: "b" });
    assert.equal("test.theory.order" in POINTS, false, "a denied point is not registered");
    setExperimentChooser(() => "b");
    assert.equal(bad.value(), "a", "and always shows its control");
    const price = experimentPoint("paywall.price_shown", { control: 1, b: 2 });
    assert.equal(price.value(), 1);
    experimentPoint("onboarding.nocontrol", { a: 1, b: 2 });
    experimentPoint("onboarding.intro", { control: "", b: "x" });   // a second point with the same id
    assert.equal(POINTS["onboarding.intro"], INTRO_POINT);
  } finally { setExperimentChooser(null); console.error = orig; }
  assert.equal(errors.length, 4, "each refusal is logged as an error (the structure test fails on it)");
});

test("every point used in the app's code is declared in points.js, and none is on the denylist", () => {
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : e.name.endsWith(".js") ? [path.join(d, e.name)] : []));
  const declared = [];
  for (const f of walk(path.join(ROOT, "www/js/app")).filter((f) => !f.endsWith("core/experiment-points.js"))) {
    const src = fs.readFileSync(f, "utf8");
    for (const m of src.matchAll(/experimentPoint\(\s*"([^"]+)"/g)) declared.push([m[1], path.relative(ROOT, f)]);
  }
  assert.deepEqual(declared.map((d) => d[1]).filter((f) => !f.endsWith("features/experiments/points.js")), [], "points are declared in features/experiments/points.js only");
  assert.deepEqual(declared.map((d) => d[0]).filter((id) => deniedPoint(id)), []);
});

/* ---------- Validation ---------- */
test("a well-formed definition passes, and is copied clean", () => {
  const r = checkExperiment(EXP(), CTX);
  assert.equal(r.ok, true, r.why);
  assert.deepEqual(r.exp.targeting, { course: ["puppy"], locale: ["en", "de", "cy"], newUsersOnly: true });
  assert.equal(checkExperiment(PAY(), CTX).ok, true);
  assert.equal(checkExperiment(PAY({ variants: [{ id: "control", weight: 10 }, { id: "b", weight: 90 }], targeting: {} }), CTX).ok, true);
});

test("strict validation: anything unexpected and that experiment is ignored", () => {
  const cases = [
    [EXP({ html: "<b>Hi</b>" }), "unknown_key:html"],
    [EXP({ text: "Name your puppy now!" }), "unknown_key:text"],
    [EXP({ targeting: { course: ["puppy"], country: ["gb"] } }), "unknown_key:targeting.country"],
    [EXP({ variants: [{ id: "control", weight: 50 }, { id: "b", weight: 50, text: "x" }] }), "bad_variant"],
    [EXP({ variants: [{ id: "control", weight: 60 }, { id: "b", weight: 50 }] }), "weights_not_100"],
    [EXP({ variants: [{ id: "control", weight: 50.5 }, { id: "b", weight: 49.5 }] }), "bad_weight"],
    [EXP({ variants: [{ id: "control", weight: 100 }, { id: "b", weight: 0 }] }), "bad_weight"],
    [EXP({ variants: [{ id: "control", weight: "50" }, { id: "b", weight: 50 }] }), "bad_weight"],
    [EXP({ variants: [{ id: "control", weight: -50 }, { id: "b", weight: 150 }] }), "bad_weight"],
    [EXP({ variants: [{ id: "control", weight: 50 }, { id: "c", weight: 50 }] }), "unknown_variant"],
    [EXP({ variants: [{ id: "b", weight: 50 }, { id: "b", weight: 50 }] }), "duplicate_variant"],
    [EXP({ variants: [{ id: "control", weight: 100 }] }), "bad_variants"],
    [EXP({ metric: "made_up_event" }), "unknown_metric"],
    [EXP({ metric: "experiment_exposure" }), "unknown_metric"],
    [EXP({ point: "onboarding.outro" }), "unknown_point"],
    [EXP({ point: "test.theory" }), "unknown_point"],
    [EXP({ status: "live" }), "bad_status"],
    [EXP({ id: "Intro Headline" }), "bad_id"],
    [EXP({ id: "ab" }), "bad_id"],
    [EXP({ start: "2027-02-30" }), "bad_date"],
    [EXP({ start: "11/01/2027" }), "bad_date"],
    [EXP({ start: "2027-03-01", end: "2027-02-01" }), "end_before_start"],
    [EXP({ start: "2027-01-01", end: "2027-12-31" }), "too_long"],
    [EXP({ targeting: { course: ["puppy", "dragon"] } }), "bad_course"],
    [EXP({ targeting: { course: ["kitten"] } }), "course_not_supported"],
    [EXP({ targeting: { locale: ["en"] } }), "course_not_supported"],
    [EXP({ targeting: { course: ["puppy"], locale: ["en-GB"] } }), "bad_locale"],
    [EXP({ targeting: { course: ["puppy"], newUsersOnly: "yes" } }), "bad_new_users"],
    [EXP({ targeting: "everyone" }), "bad_targeting"],
    [Object.fromEntries(Object.entries(EXP()).filter(([k]) => k !== "metric")), "missing:metric"],
    ["intro", "not_an_object"]
  ];
  for (const [e, w] of cases) assert.equal(why(e), w, JSON.stringify(e).slice(0, 120));
  assert.equal(checkExperiment(PAY({ end: "2027-01-11", start: "2027-01-11" }), CTX).ok, true, "one day is fine");
  assert.equal(MAX_DAYS, 120);
});

test("the list: bad entries are dropped and the rest kept; duplicates and clashes on one point", () => {
  const r = validateExperiments([EXP(), PAY({ weight: 3 }), PAY({ id: "paywall-2" })], CTX);
  assert.deepEqual(r.experiments.map((e) => e.id), ["intro-headline-1", "paywall-2"]);
  assert.deepEqual(r.rejected, [{ id: "paywall-free-first", why: "unknown_key:weight" }]);
  const dup = validateExperiments([EXP(), EXP({ status: "draft" })], CTX);
  assert.deepEqual(dup.experiments, []);
  assert.deepEqual(dup.rejected.map((x) => x.why), ["duplicate_id", "duplicate_id"]);
  const clash = validateExperiments([PAY(), PAY({ id: "paywall-2", start: "2027-02-01", end: "2027-02-20" }), PAY({ id: "paywall-3", start: "2027-03-01", end: "2027-03-20" }), PAY({ id: "paywall-4", status: "stopped" })], CTX);
  assert.deepEqual(clash.experiments.map((e) => e.id), ["paywall-free-first", "paywall-3", "paywall-4"]);
  assert.deepEqual(clash.rejected, [{ id: "paywall-2", why: "point_taken:paywall-free-first" }]);
  assert.deepEqual(validateExperiments({ id: "x" }, CTX).rejected, [{ id: "", why: "not_a_list" }]);
  assert.deepEqual(validateExperiments(Array.from({ length: 21 }, (_, i) => PAY({ id: "p-" + i, status: "draft" })), CTX).rejected, [{ id: "", why: "too_many" }]);
  assert.deepEqual(validateExperiments(undefined, CTX), { experiments: [], rejected: [] });
  assert.deepEqual(validateExperiments([], CTX), { experiments: [], rejected: [] });
});

test("state from the status and the dates (whole UTC days, both included)", () => {
  const e = checkExperiment(PAY(), CTX).exp, at = (s) => Date.parse(s);
  assert.equal(stateOf(e, at("2027-01-10T23:59:59Z")), "scheduled");
  assert.equal(stateOf(e, at("2027-01-11T00:00:00Z")), "running");
  assert.equal(stateOf(e, at("2027-02-07T23:59:59Z")), "running");
  assert.equal(stateOf(e, at("2027-02-08T00:00:00Z")), "ended");
  assert.equal(stateOf(Object.assign({}, e, { status: "stopped" }), at("2027-01-20T00:00:00Z")), "stopped");
  assert.equal(stateOf(Object.assign({}, e, { status: "draft" }), at("2027-01-20T00:00:00Z")), "draft");
});

/* ---------- Assignment ---------- */
test("assignment is deterministic and sticky: the same install and experiment always get the same variant", () => {
  const e = checkExperiment(PAY(), CTX).exp;
  for (let i = 0; i < 200; i++) {
    const id = uuid(), v = assignVariant(id, e);
    assert.equal(assignVariant(id, e), v);
    assert.equal(assignVariant(id, structuredClone(e)), v);
    assert.ok(bucket(id, e.id) >= 0 && bucket(id, e.id) < 1);
  }
  assert.equal(bucket("11111111-2222-4333-8444-555555555555", "paywall-free-first"), bucket("11111111-2222-4333-8444-555555555555", "paywall-free-first"));
});

/* Pearson's chi-square with k - 1 degrees of freedom; the critical values at p = 0.001. */
const chi2 = (counts, shares) => { const n = counts.reduce((a, b) => a + b, 0); return counts.reduce((s, c, i) => s + (c - n * shares[i]) ** 2 / (n * shares[i]), 0); };
const CRIT = { 1: 10.828, 2: 13.816, 3: 16.266 };
test("the split follows the weights across many install ids (chi-square, p > 0.001)", () => {
  const ids = Array.from({ length: 20000 }, uuid);
  for (const weights of [[50, 50], [10, 90], [34, 33, 33]]) {
    const vars = weights.map((w, i) => ({ id: i ? "v" + i : "control", weight: w }));
    const e = { id: "split-" + weights.join("-"), variants: vars };
    const counts = vars.map(() => 0);
    for (const id of ids) counts[vars.findIndex((v) => v.id === assignVariant(id, e))]++;
    const x = chi2(counts, weights.map((w) => w / 100));
    assert.ok(x < CRIT[weights.length - 1], `weights ${weights}: counts ${counts}, chi-square ${x.toFixed(2)}`);
  }
});

test("experiments split independently: a person's variant in one says nothing about another", () => {
  const a = { id: "exp-one", variants: [{ id: "control", weight: 50 }, { id: "b", weight: 50 }] }, b = Object.assign({}, a, { id: "exp-two" });
  const t = [[0, 0], [0, 0]];
  for (let i = 0; i < 20000; i++) { const id = uuid(); t[assignVariant(id, a) === "b" ? 1 : 0][assignVariant(id, b) === "b" ? 1 : 0]++; }
  const n = 20000, rows = t.map((r) => r[0] + r[1]), cols = [t[0][0] + t[1][0], t[0][1] + t[1][1]];
  let x = 0; for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) { const ex = (rows[i] * cols[j]) / n; x += (t[i][j] - ex) ** 2 / ex; }
  assert.ok(x < CRIT[1], `chi-square of independence ${x.toFixed(2)} (${JSON.stringify(t)})`);
});

test("targeting: course, language and new people only", () => {
  const e = checkExperiment(EXP(), CTX).exp, start = Date.parse("2027-01-11T00:00:00Z");
  assert.equal(eligible(e, { course: "puppy", locale: "en", firstUse: 0 }), true, "not started yet: new");
  assert.equal(eligible(e, { course: "puppy", locale: "cy", firstUse: start + 1000 }), true);
  assert.equal(eligible(e, { course: "puppy", locale: "en", firstUse: start - 1000 }), false, "started before the experiment");
  assert.equal(eligible(e, { course: "kitten", locale: "en", firstUse: 0 }), false);
  assert.equal(eligible(e, { course: "puppy", locale: "fr", firstUse: 0 }), false);
  const all = checkExperiment(PAY(), CTX).exp;
  assert.equal(eligible(all, { course: "rescue", locale: "de", firstUse: 1 }), true, "no targeting: everyone who agreed");
});

/* ---------- Statistics ---------- */
test("the normal distribution function", () => {
  for (const [z, p] of [[0, 0.5], [1.959964, 0.975], [-1.959964, 0.025], [1, 0.841345], [2.575829, 0.995], [-3, 0.00135]]) assert.ok(Math.abs(normalCdf(z) - p) < 2e-6, `${z}: ${normalCdf(z)}`);
});

test("two-proportion z-test", () => {
  /* 200 of 1000 against 250 of 1000: pooled p 0.225, se 0.018675, z 2.6774, p 0.00742 (worked by hand). */
  const r = twoProportion({ n: 1000, x: 200 }, { n: 1000, x: 250 });
  assert.ok(Math.abs(r.diff - 0.05) < 1e-12);
  assert.ok(Math.abs(r.z - 2.6774) < 1e-3, String(r.z));
  assert.ok(Math.abs(r.p - 0.00742) < 1e-4, String(r.p));
  assert.ok(r.low > 0.012 && r.low < 0.014 && r.high > 0.086 && r.high < 0.088, `${r.low} ${r.high}`);
  const same = twoProportion({ n: 500, x: 100 }, { n: 500, x: 100 });
  assert.equal(same.z, 0); assert.equal(same.p, 1);
  const neg = twoProportion({ n: 1000, x: 250 }, { n: 1000, x: 200 });
  assert.ok(Math.abs(neg.z + r.z) < 1e-12 && Math.abs(neg.p - r.p) < 1e-12, "symmetric");
  assert.deepEqual(twoProportion({ n: 0, x: 0 }, { n: 10, x: 3 }).z, null);
  assert.equal(twoProportion({ n: 10, x: 0 }, { n: 10, x: 0 }).z, null, "no conversions anywhere: nothing to test");
  assert.equal(twoProportion({ n: 10, x: 50 }, { n: 10, x: 5 }).pa, 1, "converted is capped at exposed");
});

test("sample size per variant (5% two-sided, 80% power)", () => {
  assert.equal(sampleSize(0.4, 0.5), 385);
  assert.equal(sampleSize(0.2, 0.25), 1091);
  assert.equal(sampleSize(0.5, 0.5), null);
  assert.equal(sampleSize(0, 0.1), null);
});

/* ---------- The proposal builder ---------- */
test("proposeExperiment: adds or replaces one definition, keeps the rest of the live file, checks the whole list", () => {
  const live = { about: "Live switches", flags: { cats: true }, expires: "2027-06-01", experiments: [PAY()] };
  const now = Date.parse("2027-01-20T00:00:00Z");
  const add = proposeExperiment({ live, experiment: EXP({ status: "draft" }), points: POINTS, events: ANALYTICS_EVENTS, now });
  assert.equal(add.ok, true, add.errors.join());
  const file = JSON.parse(add.text);
  assert.deepEqual(Object.keys(file), ["about", "flags", "expires", "experiments"]);
  assert.deepEqual(file.flags, { cats: true });
  assert.deepEqual(file.experiments.map((e) => e.id), ["paywall-free-first", "intro-headline-1"]);
  const stop = proposeExperiment({ live, experiment: PAY({ status: "stopped" }), points: POINTS, events: ANALYTICS_EVENTS, now });
  assert.equal(stop.ok, true);
  assert.deepEqual(JSON.parse(stop.text).experiments.map((e) => [e.id, e.status]), [["paywall-free-first", "stopped"]]);
  assert.equal(JSON.parse(stop.text).experiments[0].targeting, undefined, "empty targeting is left out");
  const bad = proposeExperiment({ live, experiment: PAY({ id: "paywall-2", variants: [{ id: "control", weight: 70 }, { id: "b", weight: 70 }] }), points: POINTS, events: ANALYTICS_EVENTS, now });
  assert.equal(bad.ok, false);
  assert.match(bad.errors[0], /add up to 100/);
  const broken = proposeExperiment({ live: Object.assign({}, live, { experiments: [PAY(), PAY({ id: "old-broken", html: "<b>x</b>" })] }), experiment: EXP({ status: "draft" }), points: POINTS, events: ANALYTICS_EVENTS, now });
  assert.equal(broken.ok, true, "an entry the app already ignores does not block a new proposal");
  assert.match(broken.notes.join(), /old-broken .*ignores it already/);
  const clash = proposeExperiment({ live, experiment: PAY({ id: "paywall-2" }), points: POINTS, events: ANALYTICS_EVENTS, now });
  assert.equal(clash.ok, false);
  assert.match(clash.errors.join(), /overlaps another experiment/);
  const late = proposeExperiment({ live: {}, experiment: PAY({ start: "2026-01-01", end: "2026-02-01" }), points: POINTS, events: ANALYTICS_EVENTS, now });
  assert.equal(late.ok, false);
  assert.match(late.errors.join(), /end date has passed/);
  assert.deepEqual(JSON.parse(late.text).flags, {}, "a file with no flags gets an empty flags object");
  assert.match(whyText("unknown_key:html"), /field the app does not know \(html\)/);
});

test("the Feature switches proposal keeps the live file's experiments list", () => {
  const base = { cats: false, experiments: false, locales: ["en"] };
  const list = [PAY()];
  const r = proposeFlags({ base, wanted: { cats: true }, cfg: {}, about: "x", keep: { about: "y", flags: { meetups: false }, experiments: list } });
  assert.equal(r.ok, true);
  const file = JSON.parse(r.text);
  assert.deepEqual(file.flags, { cats: true });
  assert.deepEqual(file.experiments, list);
  assert.equal(JSON.parse(proposeFlags({ base, wanted: {}, cfg: {} }).text).experiments, undefined);
});

test("REMOTE_POLICY: the experiments flag can be switched off remotely, never on", () => {
  assert.deepEqual(REMOTE_POLICY.experiments, { off: true, on: false });
  const flags = fs.readFileSync(path.join(ROOT, "www/js/app/core/flags.js"), "utf8"), cfg = fs.readFileSync(path.join(ROOT, "www/config.js"), "utf8");
  assert.match(flags, /^\s+experiments: false,/m);
  assert.match(cfg, /^\s+experiments: false\b/m);
  const shipped = JSON.parse(fs.readFileSync(path.join(ROOT, "www/flags.json"), "utf8"));
  assert.deepEqual(shipped.experiments, [], "the shipped file runs no experiment");
  assert.deepEqual(validateExperiments(shipped.experiments, CTX), { experiments: [], rejected: [] });
});

test("the exposure event is in the catalogue, the migration and docs/analytics.md, with its two short codes", () => {
  assert.deepEqual(ANALYTICS_EVENTS.experiment_exposure, { experiment: "id", variant: "id" });
  const sql = fs.readFileSync(path.join(ROOT, "supabase/migrations/0029_experiments.sql"), "utf8");
  assert.match(sql, /\('experiment_exposure', '\{"experiment":"id","variant":"id"\}'\)/);
  assert.match(fs.readFileSync(path.join(ROOT, "docs/analytics.md"), "utf8"), /^\| `experiment_exposure` \| `experiment` id, `variant` id \|/m);
});
