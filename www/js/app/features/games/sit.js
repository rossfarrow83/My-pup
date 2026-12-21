/* Training game: say "Yes!" the moment the puppy sits. */
import { t } from "../../core/i18n.js";
import { pace } from "../../core/pace.js";
import { RENDER, noteLearning, onAfterRender, registerAction } from "../../core/registry.js";
import { go, render } from "../../core/router.js";
import { S, addXp, save } from "../../core/state.js";
import { $, floatFx, fx } from "../../core/ui.js";
import { gameDone } from "../progress.js";
import { puppy } from "../puppy/drawing.js";
import { pupDog } from "../puppy/growth.js";
import { TR_REPS } from "../screens.js";
import { cost, credit, logLine } from "../trial/quick.js";
import { walkSchedule, walkShow } from "./walk.js";

export let trTimer = null;

/* Training game: say "Yes!" the moment the puppy sits. Marker timing is the core skill of reward-based training. */
export { TR_REPS };
export function trSchedule() {
  clearTimeout(trTimer); trTimer = null;
  const t = S.trial, tr = t.tr; if (S.view !== "trial" || !tr) return;
  const m = pace().m;
  if (tr.phase === "wait") trTimer = setTimeout(() => { tr.phase = "sit"; tr.at = Date.now(); trShow(); trSchedule(); }, (900 + Math.random() * 1600) * m);
  else if (tr.phase === "sit") trTimer = setTimeout(() => { tr.phase = "up"; trShow(); trSchedule(); }, 900 * m);
  else if (tr.phase === "up") trTimer = setTimeout(() => trResult("missed"), 900 * m);
}
export function trShow() {
  const tr = S.trial.tr, face = document.getElementById("tr-face"), cap = document.getElementById("tr-cap"); if (!tr || !face) return;
  const mood = tr.phase === "sit" ? "happy" : tr.phase === "up" ? "hyper" : "needy";
  face.innerHTML = puppy(pupDog(), mood); face.classList.toggle("sit", tr.phase === "sit");
  cap.textContent = tr.phase === "sit" ? t("games.sit.sitting") : tr.phase === "up" ? t("games.sit.up_again_and_bouncing") : t("games.sit.sniffing_about_nose_to_the");
}
export function trMark() {
  const tr = S.trial.tr; if (!tr) return;
  if (tr.phase === "wait") return trResult("early");
  if (tr.phase === "sit") return trResult("hit");
  if (tr.phase === "up") return trResult("late");
}
export function trResult(kind) {
  clearTimeout(trTimer); trTimer = null;
  const tr = S.trial.tr; tr.res.push(kind); if (kind === "hit") tr.hits++; noteLearning("sit", kind === "hit");
  tr.fb = { hit: t("games.sit.perfect_timing_you_marked_the"), early: t("games.sit.too_early_you_said_yes"), late: t("games.sit.too_late_it_had_already"), missed: t("games.sit.missed_watch_for_the_bottom") }[kind];
  fx(kind === "hit" ? "good" : "bad");
  tr.rep++; tr.phase = tr.rep >= TR_REPS ? "done" : "between"; save(); render();
}
export function trFinish() {
  const tt = S.trial, m = tt.m, tr = tt.tr; if (!tr) return;
  gameDone("sit", tr.hits);
  if (tt.status !== "running") { addXp(3 + tr.hits * 2); tt.tr = null; save(); return render(); }
  addXp(3 + tr.hits * 2); m.company = Math.min(100, m.company + 15); tt.st.trains++; credit("acts", tr.who); cost(t("games.sit.training_treats"), 0.1);
  logLine(t("games.sit.training_of_sits_marked_on", { hits: tr.hits, count: TR_REPS }));
  tt.tr = null; save(); render(); floatFx(t("games.sit.company_15_on_time", { hits: tr.hits, TR_REPS }), tr.hits < 2);
}
registerAction("gamesit", (d, b, e) => {
  S.trial.tr = { rep: 0, hits: 0, phase: "ready", fb: null, res: [] }; return go("trial");
});
registerAction("trgo", (d, b, e) => {
  const t = S.trial;
  if (t.tr) t.tr.phase = "wait"; return RENDER;
});
registerAction("mark", (d, b, e) => {
  return trMark();
});
/* "Not now" on a practice game (not during a trial): back to the Puppy tab, focus on that game's Play button. */
registerAction("gamequit", () => {
  const tt = S.trial; if (tt.status === "running") return;
  const was = tt.walk ? "gamewalk" : "gamesit";
  clearTimeout(trTimer); trTimer = null; tt.tr = null; tt.walk = null; save(); render();
  const b = $(`[data-act="${was}"]`); if (b) b.focus();
});
registerAction("trdone", (d, b, e) => {
  return trFinish();
});
/* The two games share one timer: restart whichever is running on the Trial screen, otherwise stop it. */
onAfterRender(() => {
  if (S.view === "trial" && S.trial.tr && ["ready", "between", "done"].indexOf(S.trial.tr.phase) < 0) { S.trial.tr.phase = "wait"; trShow(); trSchedule(); }
  else if (S.view === "trial" && S.trial.walk && S.trial.walk.phase === "run") { walkShow(); walkSchedule(); }
  else { clearTimeout(trTimer); trTimer = null; }
}, 40);
/* Other modules cannot assign to an imported binding, so they call these. */
export function setTrTimer(v) { trTimer = v; }

/* Its tick-box on the road is registered in features/screens.js (the Road is built before this module loads). */
