/* Progress across the app: best results, stops completed, skill levels and badges, with their toasts. */
import { midSentence, t } from "../core/i18n.js";
import { onBeforeRender } from "../core/registry.js";
import { S, save } from "../core/state.js";
import { toast } from "../core/ui.js";
import { track } from "../core/util.js";
import { badgeCheck } from "./badges.js";
import { Pname, ageText, pupWeeks } from "./puppy/growth.js";
import { ITEMS, STOPS } from "./road.js";
import { LEVELS, LEVEL_IDS, SKILLS, SK_NAMES, skillLevel } from "./skills.js";

export function bestFromTrial(B, t) {
  const st = t.st || {};
  B.toilets = Math.max(B.toilets || 0, st.toilets || 0); B.feeds = Math.max(B.feeds || 0, st.feeds || 0);
  B.acc = B.acc == null ? st.accidents || 0 : Math.min(B.acc, st.accidents || 0);
  B.nightOk = Math.max(B.nightOk || 0, st.nightOk || 0);
  if ((st.nightOk || 0) > 0 && !st.nightBad) B.nightClean = true;
}
export function gameDone(kind, score) { S.best[kind] = Math.max(S.best[kind] == null ? -1 : S.best[kind], score); }
/* Stops are marked done once (so the puppy never gets younger), with an event and a toast. Saves loaded for the first time are marked quietly. */
export function progressCheck() {
  let changed = false;
  const quiet = !S.road.seeded;
  STOPS.forEach((st) => {
    if (S.road.done[st.id] || !st.items.every((k) => ITEMS[k].done())) return;
    S.road.done[st.id] = Date.now(); changed = true;
    if (!quiet) { track("stop_completed", { stop: st.id }); toast(stopToast(st)); }
  });
  if (quiet) { S.road.seeded = true; changed = true; }
  progressMore(quiet) && (changed = true);
  if (changed) save();
}
/* A stop title that is a question keeps its own mark: "…right for you?" then the next sentence, not "you?." */
export function stopToast(st) { return t("progress.stop_done_is_now", { id: st.id, t: st.t, v1: Pname(), v2: ageText(pupWeeks()) }).replace(/([?!])\./g, "$1"); }
export function progressMore(quiet) {
  const q = quiet || !S.skillSeeded; let changed = !S.skillSeeded || !S.badgesSeeded; S.skillSeeded = true;
  /* no badge messages during the first run: its own celebration is enough */
  if (badgeCheck(quiet || !S.badgesSeeded || S.view === "intro")) changed = true; S.badgesSeeded = true;
  SKILLS.forEach((x) => {
    const lv = skillLevel(x.id), was = S.skillLv[x.id] || 0;
    if (lv > was) { S.skillLv[x.id] = lv; changed = true; if (!q) { track("skill_level", { skill: x.id, level: LEVEL_IDS[lv] }); toast(t("progress.skill_level", { skill: SK_NAMES[x.id], level: midSentence(LEVELS[lv]) })); } }
  });
  return changed;
}
onBeforeRender(progressCheck, 20);
