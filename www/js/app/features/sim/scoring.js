/* Scoring (spec 9): the player is compared with the careful carer on the same seed, difficulty and
   scripted events. Four parts (welfare, decisions, responsiveness, learning), each turned into a plain
   line. No single number is shown and nothing here depends on luck: the carer faces the same dice,
   decisions are graded on the choice (not the outcome), and "Phone the vet" is never counted against
   anyone. Accessibility settings never reach this module. */
import { createSim } from "./engine.js";
import { carerPolicy, runPolicy, DEFAULT_PLAN, enterKeyDay, nextKeyDay, startQuickTrial } from "./schedule.js";
import { ageDays, learningSnapshot, addLearning } from "./state.js";

export { learningSnapshot };

export function learningValue(D, from, to) {
  const W = D.SC.learningHabits;
  let v = 0;
  for (const k of Object.keys(W)) {
    const d = (to[k] || 0) - (from[k] || 0);
    v += W[k] * (k === "aloneTolerance" ? d / D.SC.aloneToleranceScaleMinutes : d);
  }
  return v;
}

const median = (xs) => { if (!xs.length) return null; const a = xs.slice().sort((x, y) => x - y), m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };
const ratio = (num, den, floor) => Math.max(0, Math.min(1, (num + floor) / (den + floor)));

export function band(D, r) {
  for (const b of D.SC.gradeBands) if (r >= b.atLeast) return b;
  return D.SC.gradeBands[D.SC.gradeBands.length - 1];
}

/* What was learned in played time only: key days in a quick trial (time skips run on the plan and are
   not the player's own play), or everything since the start in a live trial. */
export function playedLearning(s, D) {
  const now = learningSnapshot(s, D);
  if (s.keyDayAges && s.keyDayAges.length) return s.keyDayLearnMark ? addLearning(s.learnPlayed, s.keyDayLearnMark, now) : (s.learnPlayed || {});
  return addLearning({}, s.learningStart || now, now);
}

/* ---------- The parts ---------- */
export function decisionsPart(sim) {
  const D = sim.D, V = D.SC.decisionGradeValues;
  const ds = sim.s.decisions.filter((d) => !d.auto);
  let sum = 0, goodOrBest = 0;
  /* "Phone the vet" is never penalised (spec 5.4): it scores as well as the best option. */
  for (const d of ds) { sum += d.phoneVet ? V.best : V[d.grade]; if (d.phoneVet || d.grade === "best" || d.grade === "good") goodOrBest++; }
  return { n: ds.length, goodOrBest, score: ds.length ? sum / ds.length : 1, byGrade: countBy(ds, "grade") };
}
function countBy(xs, k) { const o = {}; for (const x of xs) o[x[k]] = (o[x[k]] || 0) + 1; return o; }

/* Share of awake minutes with no urgent need and stress under 40 (spec 9.1). Asleep minutes are left out:
   both puppies sleep well most of the night, and counting them would hide the differences. */
export function welfareShare(stats) { return stats.awakeMinutes ? stats.welfareOkAwake / stats.awakeMinutes : 1; }

/* The days the player actually played: key days in a quick trial (each closes at the next lights-on,
   so its record carries the next day's age), otherwise every finished day plus today. */
export function playedDays(s) {
  const all = s.days.concat(s.day.minutes ? [Object.assign({ ageDays: null, open: true }, s.day)] : []);
  if (!s.keyDayAges || !s.keyDayAges.length) return all;
  return s.days.filter((d) => s.keyDayAges.includes(d.ageDays - 1));
}

function sumDays(days) {
  const o = { minutes: 0, awakeMinutes: 0, welfareOkAwake: 0, lat: [], nightWakings: 0, nightCalm: 0, accidents: 0 };
  for (const d of days) { o.minutes += d.minutes; o.awakeMinutes += d.awakeMinutes; o.welfareOkAwake += d.welfareOkAwake; o.nightWakings += d.nightWakings; o.nightCalm += d.nightCalm || 0; o.accidents += d.accidents; for (const x of d.lat || []) o.lat.push(x); }
  return o;
}

/* Runs the careful carer through the same trial shape as the player (same options, same key days and
   skips, same length). Deterministic and quick: a few hundred milliseconds for a key-day trial. */
export function carerBaseline(player) {
  const s = player.s;
  const sim = createSim(Object.assign({}, s.origin || {}, { data: player.rawData }));
  sim.muted++;
  const policy = sim.D.rules && sim.D.rules.carerPolicy ? sim.D.rules.carerPolicy() : carerPolicy();
  for (const seg of s.trialShape || []) {
    if (seg.kind === "keyDay") { enterKeyDay(sim, seg.index); sim.s.trialShape = []; }
    else if (seg.kind === "skip") {
      const c = sim.s;
      if (c.keyDayLearnMark) { c.learnPlayed = addLearning(c.learnPlayed, c.keyDayLearnMark, learningSnapshot(c, sim.D)); c.keyDayLearnMark = null; }
      c.keyDay = null; runPolicy(sim, policy, seg.minutes);
    }
    else if (seg.kind === "play") runPolicy(sim, policy, seg.minutes);
  }
  if (sim.s.t < s.t) runPolicy(sim, policy, s.t - sim.s.t);
  sim.muted--;
  return sim;
}

/* The trial result: plain lines for the certificate (spec 9.5) and the parts for the debrief. */
export function scoreTrial(player, carer) {
  const D = player.D, sp = player.s;
  carer = carer || carerBaseline(player);
  const sc = carer.s;
  const F = D.SC;
  const pd = playedDays(sp), cd = sc.keyDayAges && sc.keyDayAges.length ? playedDays(sc) : sc.days.filter((d) => pd.some((x) => x.ageDays === d.ageDays)).concat(pd.some((x) => x.open) && sc.day.minutes ? [sc.day] : []);
  const P = sumDays(pd), C = sumDays(cd);
  const pw = welfareShare(P), cw = welfareShare(C);
  const welfare = { player: pw, carer: cw, ratio: ratio(pw, cw, F.welfareFloor) };
  const decisions = decisionsPart(player);
  const pm = median(P.lat), cm = median(C.lat);
  const responsiveness = { player: pm, carer: cm, ratio: pm == null ? 1 : ratio(cm == null ? 0 : cm, pm, F.responsivenessFloorMinutes) };
  const lp = learningValue(D, {}, playedLearning(sp, D));
  const lc = learningValue(D, {}, playedLearning(sc, D));
  const learning = { player: lp, carer: lc, ratio: lc <= 0 ? 1 : ratio(Math.max(0, lp), lc, F.learningFloor) };

  /* Per-day welfare, matched by the puppy's age. */
  const days = [];
  for (const d of pd) {
    if (d.open) continue;
    const c = sc.days.find((x) => x.ageDays === d.ageDays);
    if (!c || !d.minutes) continue;
    const r = ratio(welfareShare(d), welfareShare(c), F.welfareFloor);
    days.push({ ageDays: d.ageDays - 1, ratio: r, band: band(D, r).id, accidents: d.accidents, carerAccidents: c.accidents, nightWakings: d.nightWakings });
  }
  const nights = P.nightWakings, calm = P.nightCalm;
  const parts = { welfare, decisions, responsiveness, learning };
  const grades = {};
  for (const k of Object.keys(parts)) grades[k] = band(D, k === "decisions" ? decisions.score : parts[k].ratio).id;
  const T = F.lines;
  const fill = (t, v) => t.replace(/\{(\w+)\}/g, (m, k) => (v[k] != null ? v[k] : m));
  const asGoodDays = days.filter((d) => d.band === F.gradeBands[0].id).length;
  const lines = [
    fill(T.decisions, { good: decisions.goodOrBest, n: decisions.n }),
    days.length ? fill(T.welfareDays, { k: asGoodDays, n: days.length }) : fill(T.welfare, { band: band(D, welfare.ratio).text }),
    fill(T.responsiveness, { band: band(D, responsiveness.ratio).text }),
    fill(T.learning, { band: band(D, learning.ratio).text })
  ];
  if (nights > 0) lines.push(fill(T.nights, { k: Math.min(calm, nights), n: nights }));
  if (sp.vetCalls.some((v) => !v.auto)) lines.push(T.vetCalls);
  return { parts, grades, days, lines, carerWelfareShare: cw, mode: sp.difficulty };
}

/* A whole quick trial for bots and tests: each key day played by one policy, the skips by the plan. */
export function runQuickTrial(opts, policy, plan = DEFAULT_PLAN) {
  const sim = startQuickTrial(opts);
  sim.muted++;
  for (;;) {
    runPolicy(sim, policy, 1440);
    if (!nextKeyDay(sim, plan)) break;
  }
  sim.muted--;
  return sim;
}
