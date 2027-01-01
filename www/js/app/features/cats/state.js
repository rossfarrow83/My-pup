/* The kitten's state, S.cat (the kitten trial, its best results, the games and "Which cat suits you?"), put right before
   every render, first of all (order 2), on a kitten page load. It was the first step of the Kitten tab's hook
   (cats/room.js); it is here so that it still runs before the first screen, now that the kitten course's screens
   (cats/trial.js, room.js, cert.js, reminders.js, main.js { screen: true }) load after it, as the puppy's do: the Road's
   kitten items, badges and skills (cats/games.js) read it. cats/trial.js re-exports these. */
import { onBeforeRender } from "../../core/registry.js";
import { S } from "../../core/state.js";
import { catMode } from "./species.js";

export const catNewTrial = () => ({ status: "idle", mode: "quick", day: 1, hour: 7, paused: false, abs: 0, m: { food: 70, water: 80, litter: 90, play: 60, rest: 80, calm: 70 }, ledger: [], log: [], st: { meals: 0, waters: 0, litters: 0, plays: 0, posts: 0, boxes: 0, misses: 0, scratches: 0, pounces: 0, cycles: 0, bedtimes: 0, nightOk: 0, nightBad: 0, hazOk: 0, hazBad: 0, okHours: 0, wakeHours: 0 }, insured: null, pending: null, result: null, fired: [], napUntil: null, hideUntil: null, playAt: -99, mealAt: -99, postAt: -99, petHour: -1, lastMiss: -99, lastPounce: -99, lastScratch: -99, decision: null, live: null, by: {} });
export const catBestDef = () => ({ meals: 0, litters: 0, plays: 0, nightOk: 0, nightBad: 0, misses: null, hideOk: false, bedtime: false, cycles: 0 });
export function catState() {
  if (!S.cat || typeof S.cat !== "object") S.cat = {};
  const C = S.cat;
  if (!C.trial || typeof C.trial !== "object" || !C.trial.m) C.trial = catNewTrial();
  else C.trial = Object.assign(catNewTrial(), C.trial, { m: Object.assign(catNewTrial().m, C.trial.m), st: Object.assign(catNewTrial().st, C.trial.st) });
  C.best = Object.assign(catBestDef(), C.best || {});
  if (!C.games || typeof C.games !== "object") C.games = {};
  if (!C.ctype || typeof C.ctype !== "object") C.ctype = { a: {}, done: false };
  if (C.trial.mode === "live" && !(C.trial.live && Array.isArray(C.trial.live.moments))) C.trial = catNewTrial();
  if (!C.trial.by || typeof C.trial.by !== "object") C.trial.by = {};
  if (C.trial.live && (!C.trial.live.cover || typeof C.trial.live.cover !== "object")) C.trial.live.cover = {};
  return C;
}
if (catMode) onBeforeRender(catState, 2);
