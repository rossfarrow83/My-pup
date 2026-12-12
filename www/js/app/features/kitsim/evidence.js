/* Skills evidence from a finished kitten trial (docs/kitten-sim.md; the puppy's is features/sim/evidence.js). Pure: reads the
   player's sim (and the careful carer's) and returns the evidence ids earned. Only the player's own played time counts (the
   key days; the weeks between run on the plan). store.js keeps each once earned in S.cat.ksimEv; load.js shows them.

   ks-tray-kind      no accident or hiding punished: never told off, sprayed or pulled out
   ks-tray-clean     the litter tray habit learned at least as well as the careful carer's kitten on the key days
   ks-small-meals    every meal of one key day given at the time on the food pack (within the plan's slip)
   ks-food-gradual   the food was changed gradually
   ks-night-calm     the first night's wakings all handled calmly
   ks-safe-room      started in one quiet room, and opened the rest of the home only once it was confident
   ks-wand-not-hands played with a wand or a toy at least three times, never with hands
   ks-scratch-post   scratching redirected to a post, never sprayed
   ks-kitten-proof   every hazard in the home fixed by the player
   ks-health-cards   every health card answered "best" or "good" (or by phoning the vet)
   ks-phone-vet      "Phone the vet" used when it was needed */
import { mealTimes } from "../sim/schedule.js";
import { playedDays, playedLearning } from "../sim/scoring.js";
import { ageValues } from "../sim/state.js";

export const KITTEN_EVIDENCE = {
  toilet: ["ks-tray-kind", "ks-tray-clean"],
  feeding: ["ks-small-meals", "ks-food-gradual"],
  sleep: ["ks-night-calm", "ks-safe-room"],
  play: ["ks-wand-not-hands", "ks-scratch-post"],
  health: ["ks-kitten-proof", "ks-health-cards", "ks-phone-vet"]
};
const PUNISH = { tellOff: true, pushAway: true, spray: true, pullOut: true };

export function kittenEvidence(player, carer) {
  const s = player.s, D = player.D, out = new Set();
  const days = playedDays(s).filter((d) => d.minutes > 0);
  if (!days.length) return [];
  const ranges = days.map((d) => { const end = d.endT != null ? d.endT : s.t; return [end - d.minutes, end, d]; });
  const played = (t) => ranges.some(([a, b]) => t >= a && t <= b);
  /* Commands the player gave on the key days, and the cards' commands they chose (decisions carry the option). */
  const inputs = s.inputs.filter((r) => played(r.t));
  const chose = (card, option) => s.decisions.some((d) => !d.auto && d.card === card && d.option === option);
  const punished = inputs.some((r) => PUNISH[r.a.type]) || s.decisions.some((d) => !d.auto && d.card === "sofaScratching" && d.option === "spray") || (s.stats.punishments || 0) > 0;

  /* Toilet */
  if (!punished) out.add("ks-tray-kind");
  if (carer) { const p = playedLearning(s, D).tray || 0, c = playedLearning(carer.s, carer.D).tray || 0; if (p > 0 && p >= c - 1e-9) out.add("ks-tray-clean"); }

  /* Feeding */
  if (chose("foodChange", "gradual")) out.add("ks-food-gradual");
  for (const [a, b, d] of ranges.filter(([, , d]) => !d.open)) {
    const meals = Math.round(ageValues(D, Math.max(0, d.ageDays - 1), s.difficulty, s.profile && s.profile.size).meals);
    const late = D.schedule.planSlips ? D.schedule.planSlips.mealLateMinutes : 30;
    const at = mealTimes(D, meals).map((mt) => a + ((((mt - (s.startMinute + a)) % 1440) + 1440) % 1440)).filter((tt) => tt <= b);
    if (at.length >= 2 && at.every((tt) => inputs.some((r) => r.a.type === "feed" && Math.abs(r.t - tt) <= late))) { out.add("ks-small-meals"); break; }
  }

  /* Sleep and settling in */
  const firstNight = days.find((d) => d.nightWakings > 0);
  if (firstNight && firstNight === days[0] && (firstNight.nightCalm || 0) >= firstNight.nightWakings) out.add("ks-night-calm");
  if (chose("comingHome", "safeRoom") && !s.kit.openedTooSoon) out.add("ks-safe-room");

  /* Play and scratching */
  const plays = inputs.filter((r) => r.a.type === "play");
  const wandCards = s.decisions.filter((d) => !d.auto && d.card === "handPlayFriend" && d.option === "wand").length;
  if (plays.filter((r) => r.a.kind !== "hands").length + wandCards >= 3 && !plays.some((r) => r.a.kind === "hands") && !chose("handPlayFriend", "letThem")) out.add("ks-wand-not-hands");
  if ((inputs.some((r) => r.a.type === "redirectScratch") || chose("sofaScratching", "post")) && !chose("sofaScratching", "spray") && !inputs.some((r) => r.a.type === "spray")) out.add("ks-scratch-post");

  /* Health and safety */
  const fixed = new Set(inputs.filter((r) => r.a.type === "fixHazard").map((r) => r.a.hazard || r.a.id));
  if (inputs.some((r) => r.a.type === "puppyProof")) for (const h of s.world.hazards) fixed.add(h.id);
  const hz = s.world.hazards.map((h) => h.id);
  if (hz.length && hz.every((id) => fixed.has(id))) out.add("ks-kitten-proof");
  const health = s.decisions.filter((d) => !d.auto && D.cards[d.card] && D.cards[d.card].health);
  if (health.length && health.every((d) => d.phoneVet || d.grade === "best" || d.grade === "good")) out.add("ks-health-cards");
  if (s.vetCalls.some((v) => v.needed && !v.auto && played(v.t))) out.add("ks-phone-vet");
  return [...out];
}
