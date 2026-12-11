/* Skills evidence from a finished trial (spec 9.2). Pure: reads the player's sim (and the careful carer's, as
   scoring.js runs it) and returns the evidence ids earned in this trial. Each is earned once, from any trial at any
   difficulty; the app keeps them (features/simui/skills.js). Only the player's own played time counts: key days in a
   quick trial (time skips run on the plan), everything in a live trial.

   toilet-outdoor   a key day with the outdoor (garden) preference learned at least as well as the careful carer's
   toilet-kind      no punished accidents in the trial
   food-gradual     the food was changed gradually
   meals-on-time    every meal of one key day given at the time on the food pack (within the plan slip)
   first-night      the first night's wakings all handled calmly
   sleep-need       a key day with the puppy's sleep need met (or as much sleep as the careful carer's puppy had)
   lure-faded       the lure for sit faded to a hand signal
   mouth-redirect   mouthing redirected to a toy three times, never told off or pushed away
   puppy-proof      every hazard in the home fixed by the player
   health-cards     every health card answered "best" or "good" (or by phoning the vet)
   phone-vet        "Phone the vet" used when it was needed */
import { mealTimes } from "./schedule.js";
import { playedDays, playedLearning } from "./scoring.js";
import { ageValues } from "./state.js";

export const EVIDENCE = {
  toilet: ["toilet-outdoor", "toilet-kind"],
  feeding: ["food-gradual", "meals-on-time"],
  sleep: ["first-night", "sleep-need"],
  play: ["lure-faded", "mouth-redirect"],
  health: ["puppy-proof", "health-cards", "phone-vet"]
};
const PUNISH = { tellOff: true, pushAway: true };

export function simEvidence(player, carer) {
  const s = player.s, D = player.D, out = new Set();
  const days = playedDays(s).filter((d) => d.minutes > 0);
  if (!days.length) return [];
  const ranges = days.map((d) => { const end = d.endT != null ? d.endT : s.t; return [end - d.minutes, end, d]; });
  const played = (t) => ranges.some(([a, b]) => t >= a && t <= b);
  const inputs = s.inputs.filter((r) => played(r.t));
  const closed = ranges.filter(([, , d]) => !d.open);

  /* Toilet */
  if (carer) { const pg = playedLearning(s, D).garden || 0, cg = playedLearning(carer.s, carer.D).garden || 0; if (pg > 0 && pg >= cg - 1e-9) out.add("toilet-outdoor"); }
  const accidents = s.log.filter((e) => (e.type === "accident" || e.type === "accidentHidden") && played(e.t));
  const punishedAcc = accidents.some((e) => s.log.some((p) => p.type === "punished" && p.t >= e.t && p.t - e.t <= D.T.punishTargetWithinMinutes));
  if (!punishedAcc && !inputs.some((r) => PUNISH[r.a.type])) out.add("toilet-kind");

  /* Feeding */
  if (s.decisions.some((d) => d.card === "foodChange" && d.option === "gradual")) out.add("food-gradual");
  /* Meals at the times on the food pack for the puppy's age (schedule.json mealTimes), each given no more than the
     plan's "late" slip (mealLateMinutes) either side of its time. */
  for (const [a, b, d] of closed) {
    const meals = Math.round(ageValues(D, Math.max(0, d.ageDays - 1), s.difficulty, s.profile && s.profile.size).meals);
    const late = D.schedule.planSlips ? D.schedule.planSlips.mealLateMinutes : 30;
    const at = mealTimes(D, meals).map((mt) => a + ((((mt - (s.startMinute + a)) % 1440) + 1440) % 1440)).filter((tt) => tt <= b);
    if (at.length >= 2 && at.every((tt) => inputs.some((r) => r.a.type === "feed" && Math.abs(r.t - tt) <= late))) { out.add("meals-on-time"); break; }
  }

  /* Sleep */
  const firstNight = days.find((d) => d.nightWakings > 0);
  if (firstNight && firstNight === days[0] && (firstNight.nightCalm || 0) >= firstNight.nightWakings) out.add("first-night");
  /* The sleep a puppy of that age needs (ages.json sleepNeedHours), or at least as much as the careful carer's puppy
     slept on the same day. */
  for (const [, , d] of closed) {
    if (d.minutes < 1380) continue;
    const need = ageValues(D, Math.max(0, d.ageDays - 1), s.difficulty, s.profile && s.profile.size).sleepNeedMin;
    const c = carer && carer.s.days.find((x) => x.ageDays === d.ageDays);
    if (d.sleepMinutes >= Math.min(need, c ? c.sleepMinutes : need)) { out.add("sleep-need"); break; }
  }

  /* Play and training */
  if (s.log.some((e) => e.type === "training" && e.cue === "sit" && e.faded && played(e.t)) || (s.cues.sit && s.cues.sit.faded && inputs.some((r) => r.a.type === "train"))) out.add("lure-faded");
  if (inputs.filter((r) => r.a.type === "redirect").length >= 3 && !inputs.some((r) => PUNISH[r.a.type])) out.add("mouth-redirect");

  /* Health and safety */
  const fixed = new Set(inputs.filter((r) => r.a.type === "fixHazard").map((r) => r.a.hazard || r.a.id));
  const hz = s.world.hazards.map((h) => h.id);
  if (hz.length && hz.every((id) => fixed.has(id))) out.add("puppy-proof");
  const health = s.decisions.filter((d) => !d.auto && D.cards[d.card] && D.cards[d.card].health);
  if (health.length && health.every((d) => d.phoneVet || d.grade === "best" || d.grade === "good")) out.add("health-cards");
  if (s.vetCalls.some((v) => v.needed && !v.auto && played(v.t))) out.add("phone-vet");
  return [...out];
}
