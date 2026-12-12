/* Experiments (A/B tests; docs/experiments.md): the rules, with no browser and no imports, so the app's engine
   (index.js), the admin console (js/admin/experiments.js) and the Node tests (tests/experiments.test.mjs) share them.

   - validateExperiments: the strict check of the definitions in www/flags.json ("experiments"). Anything unexpected
     (an unknown key, a weight that is not a whole number or does not add up to 100, a variant the point does not
     ship, an event that is not in the analytics catalogue, a denied point, a bad date) and that experiment is
     ignored; the rest still count.
   - stateOf: draft, stopped, scheduled, running or ended, from the status and the dates (UTC days).
   - bucket and assignVariant: the variant from a hash of the experiment id and the person's random install id, so
     the same phone always gets the same variant for an experiment, and different experiments split independently.
   - eligible: the targeting (course, language, new people only).
   - twoProportion: a two-proportion z-test of each variant against the control, for the admin console.
   - sampleSize: roughly how many people each variant needs to see a given change.
   - proposeExperiment: a new or changed definition merged into the live file, checked, as the file to commit. */

export const EXPERIMENT_STATUSES = ["draft", "running", "stopped"];
export const EXPERIMENT_COURSES = ["puppy", "kitten", "rescue"];
export const MAX_EXPERIMENTS = 20;
export const MAX_DAYS = 120;
/* Below these, the admin console warns that a result means little (docs/experiments.md, "How many people"). */
export const SMALL_SAMPLE = { exposed: 200, converted: 20 };
const EXP_KEYS = ["id", "status", "point", "variants", "targeting", "start", "end", "metric"];
const TARGET_KEYS = ["course", "locale", "newUsersOnly"];
export const EXPERIMENT_ID = /^[a-z0-9][a-z0-9-]{2,39}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const own = (o, k) => o != null && Object.prototype.hasOwnProperty.call(o, k);
const plain = (o) => !!o && typeof o === "object" && !Array.isArray(o);
const dayMs = (s) => (typeof s === "string" && DAY.test(s) && !isNaN(Date.parse(s + "T00:00:00Z")) && new Date(s + "T00:00:00Z").toISOString().slice(0, 10) === s ? Date.parse(s + "T00:00:00Z") : NaN);

/* One definition: { ok: true, exp } (a clean copy) or { ok: false, why }. ctx: { points, events }. */
export function checkExperiment(e, { points = {}, events = {} } = {}) {
  const bad = (why) => ({ ok: false, why });
  if (!plain(e)) return bad("not_an_object");
  const extra = Object.keys(e).filter((k) => !EXP_KEYS.includes(k));
  if (extra.length) return bad("unknown_key:" + extra[0]);
  for (const k of ["id", "status", "point", "variants", "start", "end", "metric"]) if (!own(e, k)) return bad("missing:" + k);
  if (typeof e.id !== "string" || !EXPERIMENT_ID.test(e.id)) return bad("bad_id");
  if (!EXPERIMENT_STATUSES.includes(e.status)) return bad("bad_status");
  const point = typeof e.point === "string" && own(points, e.point) ? points[e.point] : null;
  if (!point) return bad("unknown_point");
  if (!Array.isArray(e.variants) || e.variants.length < 2 || e.variants.length > 4) return bad("bad_variants");
  const seen = new Set();
  let sum = 0;
  for (const v of e.variants) {
    if (!plain(v) || Object.keys(v).some((k) => k !== "id" && k !== "weight")) return bad("bad_variant");
    if (typeof v.id !== "string" || !point.variants.includes(v.id)) return bad("unknown_variant");
    if (seen.has(v.id)) return bad("duplicate_variant");
    if (!Number.isInteger(v.weight) || v.weight < 1 || v.weight > 99) return bad("bad_weight");
    seen.add(v.id); sum += v.weight;
  }
  if (!seen.has("control")) return bad("no_control");
  if (sum !== 100) return bad("weights_not_100");
  let targeting = {};
  if (own(e, "targeting")) {
    const t = e.targeting;
    if (!plain(t)) return bad("bad_targeting");
    const tx = Object.keys(t).filter((k) => !TARGET_KEYS.includes(k));
    if (tx.length) return bad("unknown_key:targeting." + tx[0]);
    if (own(t, "course")) {
      if (!Array.isArray(t.course) || !t.course.length || !t.course.every((c) => EXPERIMENT_COURSES.includes(c)) || new Set(t.course).size !== t.course.length) return bad("bad_course");
      targeting.course = t.course.slice();
    }
    if (own(t, "locale")) {
      if (!Array.isArray(t.locale) || !t.locale.length || t.locale.length > 10 || !t.locale.every((l) => typeof l === "string" && /^[a-z]{2}$/.test(l)) || new Set(t.locale).size !== t.locale.length) return bad("bad_locale");
      targeting.locale = t.locale.slice();
    }
    if (own(t, "newUsersOnly")) {
      if (typeof t.newUsersOnly !== "boolean") return bad("bad_new_users");
      if (t.newUsersOnly) targeting.newUsersOnly = true;
    }
  }
  if (point.courses && !(targeting.course && targeting.course.every((c) => point.courses.includes(c)))) return bad("course_not_supported");
  const s = dayMs(e.start), f = dayMs(e.end);
  if (isNaN(s) || isNaN(f)) return bad("bad_date");
  if (f < s) return bad("end_before_start");
  if ((f - s) / 864e5 + 1 > MAX_DAYS) return bad("too_long");
  if (typeof e.metric !== "string" || e.metric === "experiment_exposure" || !own(events, e.metric)) return bad("unknown_metric");
  const exp = { id: e.id, status: e.status, point: e.point, variants: e.variants.map((v) => ({ id: v.id, weight: v.weight })), targeting, start: e.start, end: e.end, metric: e.metric };
  return { ok: true, exp };
}

/* The whole list: { experiments: [clean definitions], rejected: [{ id, why }] }. A list that is not a list, or is too
   long, is ignored entirely. Two definitions with the same id are both ignored (which one was meant?). Two running on
   the same point with overlapping dates: the later one in the list is ignored. */
export function validateExperiments(list, ctx = {}) {
  const out = { experiments: [], rejected: [] };
  if (list === undefined || list === null) return out;
  if (!Array.isArray(list)) { out.rejected.push({ id: "", why: "not_a_list" }); return out; }
  if (list.length > MAX_EXPERIMENTS) { out.rejected.push({ id: "", why: "too_many" }); return out; }
  const ids = list.map((e) => (plain(e) && typeof e.id === "string" ? e.id : ""));
  list.forEach((e, i) => {
    const id = ids[i];
    if (id && ids.indexOf(id) !== ids.lastIndexOf(id)) { out.rejected.push({ id, why: "duplicate_id" }); return; }
    const r = checkExperiment(e, ctx);
    if (!r.ok) { out.rejected.push({ id, why: r.why }); return; }
    const clash = r.exp.status === "running" && out.experiments.find((x) => x.status === "running" && x.point === r.exp.point && x.start <= r.exp.end && r.exp.start <= x.end);
    if (clash) { out.rejected.push({ id, why: "point_taken:" + clash.id }); return; }
    out.experiments.push(r.exp);
  });
  return out;
}

/* draft | stopped | scheduled | running | ended. The dates are whole UTC days, both included. */
export function stateOf(exp, now = Date.now()) {
  if (exp.status !== "running") return exp.status;
  if (now < dayMs(exp.start)) return "scheduled";
  if (now >= dayMs(exp.end) + 864e5) return "ended";
  return "running";
}

/* cyrb53: a fast 53-bit string hash with good mixing (public domain, bryc). */
function hash53(str, seed = 0) {
  let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) { const ch = str.charCodeAt(i); h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677); }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}
/* A number in [0, 1) for this install and experiment: always the same for the pair. */
export const bucket = (installId, experimentId) => hash53(String(experimentId) + ":" + String(installId)) / 9007199254740992;
/* The variant for this install: the weights in order, as shares of 100. */
export function assignVariant(installId, exp) {
  const x = bucket(installId, exp.id) * 100;
  let acc = 0;
  for (const v of exp.variants) { acc += v.weight; if (x < acc) return v.id; }
  return exp.variants[exp.variants.length - 1].id;
}

/* Is this person in the experiment's audience? ctx: { course, locale, firstUse (ms, 0 when not started yet) }.
   "New people only" means their first run started on or after the experiment's first day. */
export function eligible(exp, ctx = {}) {
  const t = exp.targeting || {};
  if (t.course && !t.course.includes(ctx.course)) return false;
  if (t.locale && !t.locale.includes(ctx.locale)) return false;
  if (t.newUsersOnly && ctx.firstUse && ctx.firstUse < dayMs(exp.start)) return false;
  return true;
}

/* ---------- Statistics, for the admin console ---------- */

/* The standard normal distribution function (Abramowitz and Stegun 7.1.26, error under 1.5e-7). */
export function normalCdf(z) {
  if (z === 0) return 0.5;
  const x = Math.abs(z) / Math.SQRT2, t = 1 / (1 + 0.3275911 * x);
  const erf = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return z >= 0 ? (1 + erf) / 2 : (1 - erf) / 2;
}
/* Two-proportion z-test of b against a (each { n: exposed, x: converted }), two-sided. Returns { pa, pb, diff (b - a),
   z, p, low, high } with a 95% interval for the difference, or z and p null when there is nothing to compare. */
export function twoProportion(a, b) {
  const na = Math.max(0, Math.floor(+a.n || 0)), nb = Math.max(0, Math.floor(+b.n || 0));
  const xa = Math.min(na, Math.max(0, Math.floor(+a.x || 0))), xb = Math.min(nb, Math.max(0, Math.floor(+b.x || 0)));
  const pa = na ? xa / na : null, pb = nb ? xb / nb : null;
  const out = { pa, pb, diff: pa === null || pb === null ? null : pb - pa, z: null, p: null, low: null, high: null };
  if (!na || !nb) return out;
  const pool = (xa + xb) / (na + nb), se = Math.sqrt(pool * (1 - pool) * (1 / na + 1 / nb));
  const seU = Math.sqrt((pa * (1 - pa)) / na + (pb * (1 - pb)) / nb);
  out.low = out.diff - 1.959964 * seU; out.high = out.diff + 1.959964 * seU;
  if (se > 0) { out.z = out.diff / se; out.p = Math.min(1, 2 * (1 - normalCdf(Math.abs(out.z)))); }
  return out;
}
/* People needed in EACH variant to detect a change from rate p1 to rate p2 (two-sided 5% test, 80% power). */
export function sampleSize(p1, p2) {
  if (!(p1 > 0 && p1 < 1 && p2 > 0 && p2 < 1) || p1 === p2) return null;
  const za = 1.959964, zb = 0.841621;
  return Math.ceil(((za + zb) ** 2 * (p1 * (1 - p1) + p2 * (1 - p2))) / (p1 - p2) ** 2);
}

/* ---------- The proposal builder (admin console) ---------- */

export const WHY_TEXT = {
  not_an_object: "is not an object", missing: "is missing a field", unknown_key: "has a field the app does not know", bad_id: "needs an id of 3 to 40 lower-case letters, digits and dashes",
  bad_status: "needs a status of draft, running or stopped", unknown_point: "names a point that is not in the app (features/experiments/points.js)",
  bad_variants: "needs 2 to 4 variants", bad_variant: "has a variant with fields other than id and weight", unknown_variant: "names a variant its point does not ship",
  duplicate_variant: "lists a variant twice", bad_weight: "needs whole-number weights from 1 to 99", no_control: "must include the control", weights_not_100: "needs weights that add up to 100",
  bad_targeting: "has targeting that is not an object", bad_course: "needs courses from puppy, kitten and rescue", bad_locale: "needs two-letter language codes",
  bad_new_users: "needs newUsersOnly true or false", course_not_supported: "targets a course its point does not support", bad_date: "needs dates like 2027-02-01",
  end_before_start: "ends before it starts", too_long: "runs for more than " + MAX_DAYS + " days", unknown_metric: "needs a primary metric from the analytics catalogue",
  duplicate_id: "has the same id as another experiment", point_taken: "overlaps another experiment on the same point", not_a_list: "is not a list", too_many: "is more than " + MAX_EXPERIMENTS + " experiments"
};
export const whyText = (why) => { const [k, x] = String(why).split(":"); return (WHY_TEXT[k] || k) + (x ? " (" + x + ")" : ""); };

/* live: the live flags file (an object; its about, flags and expires are kept as they are). experiment: the new or
   changed definition; one with the same id is replaced, else it is added. Returns { ok, errors: [text], notes: [text],
   text, list }: errors are about this experiment (its own rules, or a clash with another on its point); notes are
   other entries the app already ignores, which do not block it. Writes nothing. */
export function proposeExperiment({ live, experiment, points, events, now = Date.now() }) {
  const errors = [], notes = [];
  const base = plain(live) ? live : {};
  const current = Array.isArray(base.experiments) ? base.experiments.slice() : [];
  const r = checkExperiment(experiment, { points, events });
  if (!r.ok) errors.push("This experiment " + whyText(r.why) + ".");
  const list = current.filter((e) => !(plain(e) && e.id === (experiment && experiment.id)));
  const at = current.findIndex((e) => plain(e) && e.id === (experiment && experiment.id));
  const exp = r.ok ? r.exp : experiment;
  if (r.ok && !Object.keys(exp.targeting).length) delete exp.targeting;
  if (at >= 0) list.splice(at, 0, exp); else list.push(exp);
  if (r.ok) {
    const all = validateExperiments(list, { points, events });
    for (const x of all.rejected) {
      const text = (x.id ? "Experiment " + x.id : "The list") + " " + whyText(x.why) + ".";
      if (x.id === exp.id || String(x.why).endsWith(":" + exp.id)) errors.push(text); else notes.push(text + " The app ignores it already.");
    }
    if (exp.status === "running" && stateOf(exp, now) === "ended") errors.push("It is marked running but its end date has passed. Mark it stopped instead.");
  }
  const file = {};
  for (const k of Object.keys(base)) if (k !== "experiments") file[k] = base[k];
  if (!("flags" in file)) file.flags = {};
  file.experiments = list;
  return { ok: errors.length === 0, errors, notes, list, text: JSON.stringify(file, null, 2) + "\n" };
}
