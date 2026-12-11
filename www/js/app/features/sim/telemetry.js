/* Telemetry summaries (spec 10). Per-minute data is never sent: these build the end-of-scene events as
   plain objects of numbers, booleans and short strings, using simulated time only (no wall-clock times,
   no names, no free text). The app passes them to the existing TRTelemetry.track() when that is on. */
import { ageWeeks } from "./state.js";

/* sim_scene_summary for a finished day record (an entry of sim.s.days) or today's running record. */
export function sceneSummary(sim, day) {
  const d = day || sim.s.day;
  return {
    event: "sim_scene_summary",
    props: {
      accidents: d.accidents, hiddenAccidents: d.hiddenAccidents, trips: d.trips, tripsInWindow: d.tripsInWindow,
      meals: d.meals, naps: d.naps, aloneSessions: d.aloneSessions, maxAloneMinutes: d.maxAloneMinutes,
      nightWakings: d.nightWakings, nightCalm: d.nightCalm || 0, minutes: d.minutes
    }
  };
}

/* sim_accident events from the log since a given simulated minute. */
export function accidentEvents(sim, sinceT = 0) {
  const s = sim.s, out = [];
  for (const e of s.log) {
    if (e.t < sinceT || (e.type !== "accident" && e.type !== "accidentHidden")) continue;
    const punished = s.log.some((p) => p.type === "punished" && p.t >= e.t && p.t - e.t <= sim.D.T.punishTargetWithinMinutes);
    out.push({ event: "sim_accident", props: { ageWeeks: e.ageWeeks, minutesSinceTrip: e.minutesSinceTrip, signalled: !!e.signalled, cause: e.cause, punished, hidden: e.type === "accidentHidden" } });
  }
  return out;
}

/* sim_decision events (grade only, never the free text). */
export function decisionEvents(sim, sinceT = 0) {
  return sim.s.decisions.filter((d) => d.t >= sinceT && !d.auto).map((d) => ({ event: "sim_decision", props: { id: d.card, grade: d.grade, expired: !!d.expired } }));
}

/* sim_vet_call events. */
export function vetCallEvents(sim, sinceT = 0) {
  return sim.s.vetCalls.filter((v) => v.t >= sinceT && !v.auto).map((v) => ({ event: "sim_vet_call", props: { situation: v.card || v.condition || "none", needed: !!v.needed } }));
}

export function sessionStart(sim, extra = {}) {
  return { event: "sim_session_start", props: Object.assign({ mode: sim.s.mode, difficulty: sim.s.difficulty, keyDay: sim.s.keyDay || 0, ageWeeks: ageWeeks(sim.s) }, extra) };
}
