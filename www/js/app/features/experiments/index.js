/* Experiments (A/B tests): the engine, behind the experiments flag (off: this module is not fetched and every
   experiment point shows its control). docs/experiments.md has the rules and the reasons.

   - Definitions: the "experiments" list in the remote switches file (www/flags.json), from the copy the app kept at
     its previous start (core/remote-flags.js), like the switches themselves; none (an empty list) when there is no
     copy. Each is checked strictly (model.js); one that breaks a rule is ignored, with a note in the console.
   - Who takes part: only people who agreed to usage statistics (js/telemetry.js). Everyone else sees the control:
     nothing is worked out, stored or sent about them. Consent first: putting someone in a variant and recording it
     is part of measuring how the app is used, which needs their agreement (PECR regulation 6, GDPR consent), and an
     experiment nobody can measure is not worth showing a different screen for.
   - The variant: from a hash of the experiment id and the usage statistics install id (the random id made when the
     person agreed; never an account id), so it is the same every time, then kept on the phone
     (trialrun.experiments.v1, only while they agree) so a later change of weights does not move them. Withdrawing
     deletes the record and puts them back on the control; agreeing again makes a new install id, so a new draw.
   - Exposure: the first time a point in a running experiment is actually shown to someone taking part,
     experiment_exposure { experiment, variant } is sent once (the control included, so the groups compare).
   - The audience: the targeting (course, language, new people only) decides who is drawn; once drawn, a person keeps
     their variant until the experiment stops or ends. Then everyone is back on the control. */
import { addStrings } from "../../core/content.js";
import { POINTS, setExperimentChooser } from "../../core/experiment-points.js";
import { LOCALE } from "../../core/i18n.js";
import { onAfterRender } from "../../core/registry.js";
import { defaultStorage, readRemoteCache } from "../../core/remote-flags.js";
import { S } from "../../core/state.js";
import { track } from "../../core/util.js";
import { ANALYTICS_EVENTS } from "../analytics/catalogue.js";
import { assignVariant, eligible, stateOf, validateExperiments } from "./model.js";

export const EXPERIMENTS_KEY = "trialrun.experiments.v1";
addStrings("experiments");

/* The definitions, checked once at start-up (points are registered by then: features/experiments/points.js loads
   with the first run). */
const REMOTE = readRemoteCache(defaultStorage());
const given = REMOTE && REMOTE.data && Array.isArray(REMOTE.data.experiments) ? REMOTE.data.experiments : [];
const checked = validateExperiments(REMOTE && REMOTE.data ? REMOTE.data.experiments : [], { points: POINTS, events: ANALYTICS_EVENTS });
for (const r of checked.rejected) console.info("Pawprentice: experiment " + (r.id || "list") + " ignored (" + r.why + ")");
const started = Date.now();
const byPoint = {};
for (const e of checked.experiments) if (stateOf(e, started) === "running") byPoint[e.point] = e;

/* ---------- Consent and the record on the phone ---------- */
const tel = () => window.TRTelemetry || null;
/* The install id, only while the person agrees to usage statistics (and something is set up to receive them). */
function consentedId() {
  const T = tel();
  try { return T && T.available && T.available() && T.consent() === "granted" ? T.installId() || null : null; } catch (e) { return null; }
}
function read() {
  try { const v = JSON.parse(localStorage.getItem(EXPERIMENTS_KEY) || "null"); return v && typeof v === "object" && !Array.isArray(v) && v.a && typeof v.a === "object" ? v : null; } catch (e) { return null; }
}
function write(rec) { try { localStorage.setItem(EXPERIMENTS_KEY, JSON.stringify(rec)); } catch (e) { /* this visit only */ } }
function forget() { try { localStorage.removeItem(EXPERIMENTS_KEY); } catch (e) { /* nothing kept */ } for (const k of Object.keys(mem)) delete mem[k]; }
const mem = {};   // this page load: { experimentId: { v, x } }, for when the phone's storage is blocked

const course = () => (S && S.species === "cat" ? "kitten" : S && S.track === "rescue" ? "rescue" : "puppy");

/* The variant to show at a point: null (the control, nothing recorded) unless a running experiment uses it and the
   person agrees to usage statistics and is in its audience (or was already drawn). */
function choose(pointId) {
  const exp = byPoint[pointId];
  const id = consentedId();
  if (!id) { if (read() || Object.keys(mem).length) forget(); return null; }
  if (!exp || stateOf(exp) !== "running") return null;
  const t = exp.targeting || {};
  if (t.course && !t.course.includes(course())) return null;   // a course switched since: the control, as for anyone outside
  let rec = read();
  if (!rec || rec.by !== id) rec = { by: id, a: {} };
  const known = new Set(checked.experiments.map((e) => e.id));
  for (const k of Object.keys(rec.a)) if (!known.has(k)) delete rec.a[k];   // experiments taken out of the file
  let a = rec.a[exp.id] || (mem[exp.id] && mem.by === id ? mem[exp.id] : null);
  if (!a || !exp.variants.some((v) => v.id === a.v)) {
    if (!eligible(exp, { course: course(), locale: LOCALE.id, firstUse: (S && S.onboard && S.onboard.t0) || 0 })) return null;
    a = { v: assignVariant(id, exp), x: false };
  }
  if (!a.x) { track("experiment_exposure", { experiment: exp.id, variant: a.v }); a.x = true; }
  rec.a[exp.id] = a; mem[exp.id] = a; mem.by = id;
  write(rec);
  return a.v;
}
setExperimentChooser(choose);
/* Withdrawing in Me (or "No thanks"): the record goes at once, not only when a point is next drawn. */
if (!consentedId() && read()) forget();
onAfterRender(() => { if ((Object.keys(mem).length || read()) && !consentedId()) forget(); }, 610);

/* For the console and the tests (TR.experimentsState()): what this start-up found, and this phone's draws. */
export function experimentsState() {
  return { given: given.length, valid: checked.experiments.map((e) => ({ id: e.id, point: e.point, state: stateOf(e) })), rejected: checked.rejected.slice(),
    running: Object.values(byPoint).map((e) => e.id), assigned: Object.assign({}, (read() || {}).a || {}) };
}
