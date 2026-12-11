/* Training game: say "Yes!" the moment the puppy sits. */
import { pace } from "../../core/pace.js";
import { RENDER, onAfterRender, registerAction, registerRoadItem } from "../../core/registry.js";
import { go, render } from "../../core/router.js";
import { S, addXp, save } from "../../core/state.js";
import { floatFx, fx } from "../../core/ui.js";
import { gameDone } from "../progress.js";
import { puppy } from "../puppy/drawing.js";
import { pupDog } from "../puppy/growth.js";
import { cost, credit, logLine } from "../trial/quick.js";
import { walkSchedule, walkShow } from "./walk.js";

export let trTimer = null;

/* Training game: say "Yes!" the moment the puppy sits. Marker timing is the core skill of reward-based training. */
export const TR_REPS = 3;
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
  cap.textContent = tr.phase === "sit" ? "Sitting!" : tr.phase === "up" ? "Up again and bouncing" : "Sniffing about, nose to the floor…";
}
export function trMark() {
  const tr = S.trial.tr; if (!tr) return;
  if (tr.phase === "wait") return trResult("early");
  if (tr.phase === "sit") return trResult("hit");
  if (tr.phase === "up") return trResult("late");
}
export function trResult(kind) {
  clearTimeout(trTimer); trTimer = null;
  const tr = S.trial.tr; tr.res.push(kind); if (kind === "hit") tr.hits++;
  tr.fb = { hit: "Perfect timing. You marked the sit, so the sit is what earns the treat.", early: "Too early. You said “Yes!” while it was sniffing, so you rewarded sniffing.", late: "Too late. It had already stood up, so the treat rewards standing up.", missed: "Missed. Watch for the bottom touching the floor, then say “Yes!” straight away." }[kind];
  fx(kind === "hit" ? "good" : "bad");
  tr.rep++; tr.phase = tr.rep >= TR_REPS ? "done" : "between"; save(); render();
}
export function trFinish() {
  const t = S.trial, m = t.m, tr = t.tr; if (!tr) return;
  gameDone("sit", tr.hits);
  if (t.status !== "running") { addXp(3 + tr.hits * 2); t.tr = null; save(); return render(); }
  addXp(3 + tr.hits * 2); m.company = Math.min(100, m.company + 15); t.st.trains++; credit("acts", tr.who); cost("Training treats", 0.1);
  logLine("Training: " + tr.hits + " of " + TR_REPS + " sits marked on time.");
  t.tr = null; save(); render(); floatFx("Company +15 · " + tr.hits + "/" + TR_REPS + " on time", tr.hits < 2);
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

/* Its tick-box on the road (title: content/en/road.json roadItems). */
registerRoadItem("sit", { done: () => S.best.sit >= 0, attrs: 'data-act="gamesit"' });
