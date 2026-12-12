/* The save format's version and its upgrade step, on their own so that core/state.js can check a saved sim trial
   at start-up without loading the engine and its data (the engine is loaded only when the sim2 flag is on:
   features/simui/load.js). */
export const STATE_VERSION = 1;

/* Saves from older engine versions are upgraded here (handled like migrate() in core/state.js). */
export function migrateSimState(s) {
  if (!s || typeof s !== "object" || !s.needs) throw new Error("Not a sim save");
  if (s.v > STATE_VERSION) throw new Error("Save is from a newer version");
  s.v = STATE_VERSION;
  /* Added with the life scenarios: older saves start with none met and nothing carried forward. */
  if (!s.scen) s.scen = { met: {}, done: {}, practice: null, gentleUntil: -1, teethingUntil: -1 };
  if (!s.carry) s.carry = {};
  return s;
}
