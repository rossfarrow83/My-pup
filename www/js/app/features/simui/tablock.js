/* The simulation in two tabs or windows at once (docs/robustness.md): one tab plays it at a time (features/tablock.js,
   shared with the hour-by-hour trials and the kitten's). The running game lives in memory (store.js) and saves about
   every two seconds; while another tab holds it, this tab never saves it (store.js SAVE_GUARD), and while this tab
   holds it, progress coming in from the other tab (a lesson done there) keeps this tab's game. */
import { S } from "../../core/state.js";
import { blockedHtml, gameBlocked, heldElsewhere, lockGame } from "../tablock.js";
import { SAVE_GUARD, dropSim } from "./store.js";
import { stopLoop } from "./play.js";

export { blockedHtml, gameBlocked };
const UNDER_WAY = ["play", "planner", "skip", "debrief"];
export const simUnderWay = () => !!(S && S.sim && typeof S.sim === "object" && UNDER_WAY.includes(S.sim.phase));

lockGame({
  underWay: simUnderWay,
  stop: stopLoop,
  keep: (next, cur) => { if (cur.sim) next.sim = cur.sim; },
  drop: dropSim
});
SAVE_GUARD.blocked = () => simUnderWay() && heldElsewhere();
