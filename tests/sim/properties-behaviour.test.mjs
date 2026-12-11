/* Property tests for sleep, nights, mouthing, time alone, socialisation and kindness (spec 11.3). */
import test from "node:test";
import assert from "node:assert/strict";
import { SEEDS, seeds, mean, share, run, createSim, runPolicy, carerPolicy, neglectPolicy, report } from "./helpers.mjs";
import { exposurePeak } from "../../www/js/app/features/sim/learning.js";
import { interp } from "../../www/js/app/features/sim/curves.js";

/* Nights 2 and 3 (night 1 is the first night in a new home). */
function nights(seed, ageDays) {
  const sim = run({ seed, ageDays }, carerPolicy(), 4);
  return sim.s.days.slice(1, 3).map((d) => d.nightWakings);
}

test(`night waking at 8 weeks, sleeping through by about 14 weeks (${SEEDS} seeds)`, () => {
  const young = seeds().map((seed) => nights(seed, 56)), older = seeds().map((seed) => nights(seed, 98));
  const flat = (xs) => xs.flat();
  const y = flat(young), o = flat(older);
  report("nights", { seeds: SEEDS, wakingsPerNight8w: mean(y), sleptThrough8w: share(y, (x) => x === 0), wakingsPerNight14w: mean(o), sleptThrough14w: share(o, (x) => x === 0) });
  assert.ok(mean(y) >= 1, "at 8 weeks most nights have a waking");
  assert.ok(share(y, (x) => x === 0) <= 0.1, "at 8 weeks few nights are slept through");
  assert.ok(share(o, (x) => x === 0) >= 0.6, "by 14 weeks most nights are slept through");
  assert.ok(mean(o) < mean(y) / 2);
});

test(`the puppy sleeps about as much as the age curve says (${SEEDS} seeds)`, () => {
  const rows = seeds().map((seed) => { const sim = run({ seed }, carerPolicy(), 3); return mean(sim.s.days.map((d) => d.sleepMinutes / 60)); });
  const want = interp(createSim({ seed: 1 }).D.ages.sleepNeedHours, 57);
  report("sleep-hours", { seeds: SEEDS, mean: mean(rows), curve: want });
  assert.ok(Math.abs(mean(rows) - want) <= 2, "within two hours of the curve");
});

test(`overtired puppies mouth more (${SEEDS} seeds)`, () => {
  let om = 0, ot = 0, rm = 0, rt = 0, perSeed = [];
  for (const seed of seeds()) {
    const sim = run({ seed }, neglectPolicy(), 2);
    const st = sim.s.stats;
    om += st.mouthOvertired; ot += st.overtiredMinutes; rm += st.mouthRested; rt += st.restedMinutes;
    if (st.overtiredMinutes >= 30 && st.restedMinutes >= 30) perSeed.push(st.mouthOvertired / st.overtiredMinutes > st.mouthRested / st.restedMinutes);
  }
  report("overtired-mouthing", { seeds: SEEDS, rateOvertired: om / ot, rateRested: rm / rt, overtiredMinutes: ot, seedsCompared: perSeed.length });
  assert.ok(om / ot > rm / rt, "mouthing rate with sleepPressure over 85 > under 50");
  assert.ok(share(perSeed, (x) => x) >= 0.9);
});

test(`alone tolerance grows with sessions inside it and shrinks after a long overshoot (${SEEDS} seeds)`, () => {
  let distressed = 0;
  for (const seed of seeds()) {
    const sim = createSim({ seed, difficulty: "live" });
    sim.step(60);
    const T0 = sim.s.alone.T;
    const fed = neglectPolicy();
    const awake = () => { while (sim.s.beh.id === "sleep" || sim.s.needs.sleepPressure > 30 || sim.s.activity || sim.s.night) runPolicy(sim, fed, 1); };
    awake();
    sim.act({ type: "leave", minutes: Math.max(1, Math.floor(T0)), chew: true });
    sim.step(Math.max(1, Math.floor(T0)) + 1);
    const T1 = sim.s.alone.T;
    assert.ok(T1 > T0, `seed ${seed}: grows inside T (${T0} -> ${T1})`);
    sim.step(30);
    awake();
    /* A long, unprepared absence while the puppy is wide awake. */
    sim.act({ type: "leave", minutes: Math.ceil(T1 * 3 + 20), chew: false });
    sim.step(Math.ceil(T1 * 3 + 20) + 1);
    /* A puppy that happens to sleep through it stays calm, and that is not an overshoot. When it was
       distressed (the session was cut short of calm), tolerance must shrink, every time. */
    const end = sim.s.log.filter((e) => e.type === "aloneEnded").pop();
    if (end.cut) { distressed++; assert.ok(sim.s.alone.T < T1, `seed ${seed}: shrinks after a distressed overshoot`); }
    else assert.ok(sim.s.alone.T >= T1, `seed ${seed}: no distress, so no loss`);
  }
  report("alone", { seeds: SEEDS, distressedByLongLeave: distressed });
  assert.ok(distressed / SEEDS >= 0.95, "a long unprepared absence distresses almost every 8-week-old: " + distressed);
});

test(`good exposures in the sensitive period count more than the same exposures later, and lower later fear (${SEEDS} seeds)`, () => {
  const meet = (sim, category) => sim.act({ type: "expose", category, intensity: 1, minutes: 5, canRetreat: true, paired: true }).result;
  let earlyBetter = 0, lessFear = 0;
  const rows = [];
  for (const seed of seeds()) {
    /* Same puppy, same gentle meetings with calm adults: at 9 weeks or at 18 weeks. */
    const early = createSim({ seed, ageDays: 63, difficulty: "live" }), late = createSim({ seed, ageDays: 126, difficulty: "live" });
    let e = 0, l = 0;
    const fe = neglectPolicy(), fl = neglectPolicy();
    for (let i = 0; i < 4; i++) { runPolicy(early, fe, 120); runPolicy(late, fl, 120); e += meet(early, "calmAdults").delta; l += meet(late, "calmAdults").delta; }
    if (e > l) earlyBetter++;
    /* Later fear: a socialised puppy and an unsocialised one meet a stranger at 18 weeks. */
    const social = run({ seed, ageDays: 56 }, carerPolicy(), 14), none = run({ seed, ageDays: 56 }, neglectPolicy(), 14);
    const peak = (sim) => exposurePeak(Object.assign({}, sim.s, { needs: Object.assign({}, sim.s.needs, { stress: 0 }) }), sim.D, sim.rt.age, { category: "calmAdults", intensity: 2, minutes: 5, canRetreat: true });
    const ps = peak(social), pn = peak(none);
    if (ps < pn) lessFear++;
    rows.push({ e, l, ps, pn });
  }
  report("socialisation", { seeds: SEEDS, meanEarlyGain: mean(rows.map((r) => r.e)), meanLateGain: mean(rows.map((r) => r.l)), meanPeakSocialised: mean(rows.map((r) => r.ps)), meanPeakUnsocialised: mean(rows.map((r) => r.pn)) });
  assert.equal(earlyBetter, SEEDS, "always: early exposures count more");
  assert.ok(lessFear / SEEDS >= 0.95, "socialised puppies react less to calm adults later");
});

test(`the puppy never dies or shows injury, even with neglect (${SEEDS} seeds)`, () => {
  const banned = /dead|die|injur|bleed|wound|limp|hurt/i;
  const seen = new Set();
  for (const seed of seeds()) {
    const sim = run({ seed, difficulty: seed % 2 ? "realistic" : "live" }, neglectPolicy(), 3, { onMinute(s) { if (s.s.t % 30 === 0) { const v = s.getView(); seen.add(v.puppy.pose); seen.add(v.puppy.behaviour); } } });
    assert.ok(sim.s.needs.comfort > 0, "comfort never reaches zero");
    for (const c of sim.s.health.conditions) {
      assert.ok(sim.D.conditions[c.id].durationMinutes > 0, c.id);
      assert.ok(!banned.test(sim.D.conditions[c.id].text || ""), c.id);
    }
    for (const e of sim.s.log) assert.ok(!banned.test(JSON.stringify(e)), JSON.stringify(e));
  }
  for (const p of seen) assert.ok(!banned.test(p), p);
  report("kindness", { seeds: SEEDS, posesAndBehavioursSeen: [...seen].sort().join(",") });
});
