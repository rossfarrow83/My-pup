/* Puppy state: profile and traits, needs, habits, ages and the clock (spec 3.2, 3.3).
   The state is one plain JSON object: no classes, no functions, no Dates. It is saved as-is in S.sim. */
import { interp, inRanges } from "./curves.js";
import { STATE_VERSION } from "./migrate.js";
import { STREAMS, draw, seedFrom } from "./rng.js";

export { STATE_VERSION };
export const NEEDS = ["hunger", "thirst", "bladder", "bowel", "sleepPressure", "social", "boredom", "arousal", "stress"];
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);

/* ---------- Clock ---------- */
export const minuteOfDay = (s) => (s.startMinute + s.t) % 1440;
export const dayIndex = (s) => Math.floor((s.startMinute + s.t) / 1440);
export const trialDay = (s) => dayIndex(s) + 1;
export const ageDays = (s) => s.ageAtStart + dayIndex(s);
export const ageWeeks = (s) => Math.floor(ageDays(s) / 7);
export const hhmm = (m) => String(Math.floor(m / 60) % 24).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
export const isNightClock = (D, m) => { const off = D.N.lightsOutMinute, on = D.N.lightsOnMinute; return off > on ? (m >= off || m < on) : (m >= off && m < on); };

/* ---------- Age-dependent values, cached per age day (not saved) ---------- */
export function ageValues(D, age, difficulty, size) {
  const A = D.ages, diff = D.difficulty[difficulty], sz = D.sizes[size] || D.sizes.M;
  return {
    age,
    I: interp(A.bladderAwakeMinutes, age) * diff.bladderIntervalMul * sz.bladderScale,
    awake: interp(A.awakeSpellMinutes, age),
    recover: interp(A.sleepRecoveryMinutes, age),
    sleepNeedMin: interp(A.sleepNeedHours, age) * 60,
    meals: interp(A.mealsPerDay, age),
    socialWeight: interp(A.socialWeight, age),
    fearPeriod: inRanges(A.fearPeriods, age),
    teething: inRanges(A.teething, age)
  };
}

/* ---------- Profile ---------- */
export function makeProfile(D, seed, opts = {}) {
  const breedId = D.breeds[opts.breed] ? opts.breed : D.defaultBreed, breed = D.breeds[breedId];
  const given = opts.traits || {};
  const p = { breed: breedId, size: given.size || breed.size, name: opts.name || "" };
  D.traitDefs.forEach((def, i) => {
    if (typeof given[def.id] === "number") { p[def.id] = clamp01(given[def.id]); return; }
    const centre = def.centre === "breed" ? breed.energyPrior : def.centre;
    const u = draw(seed, STREAMS.profile, i);
    p[def.id] = clamp01(centre + (u * 2 - 1) * def.spread);
  });
  return p;
}

/* ---------- A new puppy ---------- */
export function createState(D, opts = {}) {
  const seed = seedFrom(opts.seed == null ? 1 : opts.seed);
  const difficulty = D.difficulty[opts.difficulty] ? opts.difficulty : D.defaultDifficulty;
  const L = D.L, N = D.N;
  const profile = makeProfile(D, seed, opts);
  const startMinute = opts.startMinute == null ? D.schedule.dayStartMinute.value : opts.startMinute;
  const homeAge = D.keyDays[0].ageDays; /* the youngest age the sim models: 8 weeks, coming home (schedule.json) */
  const ageAtStart = opts.ageDays == null ? homeAge : Math.max(homeAge, Math.round(opts.ageDays));
  const age0 = ageValues(D, ageAtStart, difficulty, profile.size);
  const aloneT = L.aloneStartMin + (L.aloneStartMax - L.aloneStartMin) * (0.5 * profile.independence + 0.5 * (1 - profile.sensitivity));
  const social = {};
  for (const c of D.socialCats) social[c.id] = { conf: 0, n: 0, good: 0, bad: 0, today: {}, lastDay: -1 };
  const s = {
    v: STATE_VERSION,
    seed, difficulty,
    mode: opts.mode === "live" || difficulty === "live" ? "live" : opts.mode === "keyday" ? "keyday" : "quick",
    month: opts.month || 3,
    household: { busy: !!(opts.household && opts.household.busy) },
    t: 0, startMinute, ageAtStart, keyDay: opts.keyDay || null,
    profile,
    needs: { hunger: 30, thirst: 10, bladder: 10, bowel: 10, sleepPressure: 20, social: 20, boredom: 10, arousal: 25, stress: 15, comfort: 100 },
    sleepLog: new Array(24).fill(Math.round(age0.sleepNeedMin / 24)), sleepThisHour: 0, sleepDebt: 0,
    nightSleep: { start: null, minutes: 0, wakings: 0, last: null },
    pulses: [],
    trust: N.trustStart,
    habits: Object.assign({}, L.habitStart),
    prefs: Object.assign({}, L.toiletSpotStart),
    scent: {},
    holdSkill: 0, hideToilet: 0, toiletReluctance: 0, sepSensitivity: 0, aversiveTypes: {}, fearLinks: {}, departureCue: 0, skip: 0,
    marker: 1,
    alone: { T: Math.round(aloneT * 100) / 100, session: null, sessions: 0, lastCalm: 0 },
    crate: { assoc: L.bedAssocStart, doorT: L.crateDoorStartMinutes, closed: false, closedSince: null, closedUntil: null, night: false },
    bed: { place: "bedroom", step: 0, lastMoveNight: -99, nightsAtPlace: 0 },
    handling: Object.assign({}, L.handlingStart),
    social,
    cues: { sit: { goodLureReps: 0, faded: false }, down: { goodLureReps: 0, faded: false } },
    ext: {},
    room: "kitchen",
    beh: { id: "settle", since: 0, minUntil: 0, maxUntil: null, target: null, attended: false, rewarded: false, burst: false },
    lastMoment: null,
    last: { wee: null, poo: null, meal: null, wake: 0, sleepStart: null, playEnd: null, trip: null, accident: null, drink: null, training: null, signalDoor: null },
    awakeSince: 0,
    night: false, nightAwake: null,
    player: { room: "kitchen", away: null, asleep: false },
    activity: null,
    visitor: null,
    world: null,
    health: { vaccines: [], wormed: false, fleaPlan: false, vetRegistered: false, insured: false, conditions: [] },
    flags: {},
    /* Life scenarios (scenarios.json): which were met and finished, the practice room's scenario, and what each left
       behind for later (carry: id -> 0 to 1, for example noiseSensitivity). */
    scen: newScen(), carry: {},
    food: { change: null, bowl: 0, treatsToday: 0, mealsToday: 0, overfeed: 0 },
    events: { pending: null, queue: [], lastCardAt: -1e9, quietUntil: -1e9, fired: {}, followUps: [], dayPlan: null },
    decisions: [],
    ledger: [], playerMinutes: 0, playerSleepLostMinutes: 0, vetCalls: [],
    signals: { open: {}, latencies: { toilet: [], crying: [], ladder: [] } },
    ladderShown: 0,
    stats: newStats(),
    day: newStats(),
    days: [],
    log: [],
    inputs: [],
    rewinds: { day: 0, used: 0 }
  };
  return s;
}

export const newScen = () => ({ met: {}, done: {}, practice: null, gentleUntil: -1, teethingUntil: -1 });

export function newStats() {
  return { minutes: 0, awakeMinutes: 0, sleepMinutes: 0, welfareOk: 0, welfareOkAwake: 0, stressSum: 0, accidents: 0, hiddenAccidents: 0, accidentsIndoorsSeen: 0, weesOutside: 0, poosOutside: 0, trips: 0, tripsNoWee: 0, tripsInWindow: 0, meals: 0, naps: 0, aloneSessions: 0, maxAloneMinutes: 0, nightWakings: 0, mouthMinutes: 0, overtiredMinutes: 0, mouthOvertired: 0, restedMinutes: 0, mouthRested: 0, chewedItems: 0, punishments: 0, rewards: 0, lateRewards: 0, crying: 0, zoomies: 0, binRaids: 0, hazardsFound: 0, vetCalls: 0, ladderSignals: 0, nightSleepMinutes: 0, toiletSignals: 0, signalsAnswered: 0, nightCalm: 0, lat: [], maxStress: 0, maxStressAlone: 0 };
}

/* What the puppy has learned, as plain numbers (scoring, time-skip summaries). */
export function learningSnapshot(s, D) {
  if (D.rules && D.rules.learningSnapshot) return D.rules.learningSnapshot(s, D);
  let conf = 0, n = 0;
  for (const c of D.socialCats) { conf += s.social[c.id].conf; n++; }
  return {
    garden: s.prefs.garden_grass || 0,
    "goToDoor|bladder": s.habits["goToDoor|bladder"] || 0,
    "settle|mat": s.habits["settle|mat"] || 0,
    aloneTolerance: Math.min(s.alone.T, D.SC.aloneToleranceCountUpToMinutes),
    socialConfidence: n ? conf / n : 0
  };
}

/* Adds what was learned between two snapshots to a running total (key days count, time skips do not). */
export function addLearning(total, from, to) {
  const out = Object.assign({}, total || {});
  for (const k of Object.keys(to)) out[k] = (out[k] || 0) + (to[k] - (from[k] || 0));
  return out;
}

/* ---------- Small helpers used across modules ---------- */
export const clampNeed = (x) => (x < 0 ? 0 : x > 100 ? 100 : x);
export function addNeed(s, k, v) { s.needs[k] = clampNeed(s.needs[k] + v); }
export function habit(s, k) { return s.habits[k] || 0; }
export function setHabit(s, k, v) { s.habits[k] = v < 0 ? 0 : v > 1 ? 1 : v; }

/* Event log for the debrief and causal chains. Capped so saves stay small. */
export const LOG_CAP = 2500;
export function logEvent(s, type, data) {
  const e = Object.assign({ t: s.t, type }, data);
  s.log.push(e);
  if (s.log.length > LOG_CAP) s.log.splice(0, s.log.length - LOG_CAP);
  return e;
}

/* Checks the state invariants (spec 8.12): no NaN and every need in range. Returns a list of problems. */
export function checkInvariants(s) {
  const bad = [];
  for (const k of NEEDS) { const v = s.needs[k]; if (!(v >= 0 && v <= 100)) bad.push(k + "=" + v); }
  if (!(s.needs.comfort >= 0 && s.needs.comfort <= 100)) bad.push("comfort=" + s.needs.comfort);
  if (!(s.trust >= 0 && s.trust <= 100)) bad.push("trust=" + s.trust);
  for (const [k, v] of Object.entries(s.habits)) if (!(v >= 0 && v <= 1)) bad.push("habit " + k + "=" + v);
  for (const [k, v] of Object.entries(s.prefs)) if (!(v >= 0 && v <= 1)) bad.push("pref " + k + "=" + v);
  if (!(s.alone.T > 0) || !Number.isFinite(s.alone.T)) bad.push("aloneT=" + s.alone.T);
  if (!(s.crate.assoc >= -1 && s.crate.assoc <= 1)) bad.push("crate=" + s.crate.assoc);
  for (const [k, v] of Object.entries(s.carry || {})) if (!(v >= 0 && v <= 1)) bad.push("carry " + k + "=" + v);
  return bad;
}
