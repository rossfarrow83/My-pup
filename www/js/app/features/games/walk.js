/* Walk game: a quick call at each moment. Stop when it pulls, let it sniff, turn away from trouble. */
import { onContent, plain } from "../../core/content.js";
import { t } from "../../core/i18n.js";
import { pace } from "../../core/pace.js";
import { RENDER, noteLearning, registerAction, registerClick, registerRoadItem, whyLink } from "../../core/registry.js";
import { go, render } from "../../core/router.js";
import { S, addXp, save } from "../../core/state.js";
import { esc, floatFx, fx } from "../../core/ui.js";
import { shuffle } from "../../core/util.js";
import { gameDone } from "../progress.js";
import { dogBody } from "../puppy/drawing.js";
import { pupDog } from "../puppy/growth.js";
import { setLastAct } from "../puppy/room.js";
import { clockText, credit, logLine } from "../trial/quick.js";
import { setTrTimer, trTimer } from "./sit.js";

/* Walk game: a quick call at each moment. Stop when it pulls, let it sniff, turn away from trouble. */
export const WALK = {};
export const WALK_CALLS = [];
onContent("game-walk", (c) => {
  for (const x of c.items) { const o = plain(x); delete o.id; WALK[x.id] = o; }
  WALK_CALLS.push(...c.calls.map((x) => [x.id, x.label]));
});
export const walkCues = () => ["loose"].concat(shuffle(["pull", "sniff", "dog", "bone", "pull"]));
export function walkShow() {
  const w = S.trial.walk; if (!w || w.phase !== "run") return;
  const cue = WALK[w.cues[w.i]], st = document.getElementById("street"); if (!st) return;
  const k = w.cues[w.i], tight = k === "pull" && !w.answered;
  st.classList.toggle("stopped", !!w.answered && w.answered !== "keep");
  document.getElementById("walk-dog").innerHTML = dogBody(pupDog(), w.answered === "stop" ? "sit" : cue.pose);
  document.getElementById("walk-dog").style.left = tight ? "74%" : "60%";
  document.getElementById("walk-lead").innerHTML = tight ? `<line x1="0" y1="40" x2="${74 - 6}" y2="78" stroke="#C8202F" stroke-width="2.5"/>` : `<path d="M0 40 Q 34 98 ${60 - 6} 78" stroke="#8A5A2B" stroke-width="2.5" fill="none"/>`;
  document.getElementById("walk-other").classList.toggle("in", !!cue.other);
  const sp = document.getElementById("walk-spot"); sp.textContent = cue.spot || (k === "sniff" ? t("games.walk.lamp_post") : ""); sp.style.display = cue.spot || k === "sniff" ? "" : "none";
  document.getElementById("walk-cap").textContent = cue.cap;
  document.getElementById("walk-head").textContent = t("games.walk.moment_of", { v1: clockText(), v2: w.i + 1, length: w.cues.length });
  document.getElementById("walk-dots").innerHTML = w.cues.map((x, i) => `<span class="chip ${w.res[i] === true ? "good" : w.res[i] === false ? "warn" : ""}">${i + 1}</span>`).join(" ");
  document.getElementById("walk-fb").innerHTML = w.answered ? `<div class="${w.answered === cue.good ? "ok" : "alert"}"><p>${esc(cue.fb[w.answered])}${w.answered === cue.good ? "" : whyLink("walk:" + k)}</p></div>${pace().untimed ? `<button class="btn" data-act="walknext">${t("a11y.next_moment")}</button>` : ""}` : "";
  /* aria-disabled, not disabled: the pressed button keeps keyboard focus while the feedback shows (walkCall ignores repeats). */
  document.querySelectorAll("[data-call]").forEach((n) => { n.setAttribute("aria-disabled", String(!!w.answered)); });
}
export function walkSchedule() {
  clearTimeout(trTimer); setTrTimer(null);
  const w = S.trial.walk; if (S.view !== "trial" || !w || w.phase !== "run") return;
  const m = pace().m;
  /* No time limit: no call is made for you, and the next moment comes when you ask for it. */
  if (pace().untimed) return;
  setTrTimer(setTimeout(() => w.answered ? walkNext() : walkCall("keep", true), (w.answered ? 1700 : 2600) * m));
}
export function walkCall(k, timedOut) {
  const w = S.trial.walk; if (!w || w.phase !== "run" || w.answered) return;
  const cue = WALK[w.cues[w.i]]; w.answered = k; w.res.push(k === cue.good); noteLearning("walk:" + w.cues[w.i], k === cue.good);
  fx(k === cue.good ? "good" : "bad");
  if (timedOut && k !== cue.good) w.res[w.res.length - 1] = false;
  walkShow(); walkSchedule(); save();
}
export function walkNext() {
  const w = S.trial.walk; w.answered = null; w.i++;
  if (w.i >= w.cues.length) { w.phase = "done"; clearTimeout(trTimer); save(); render(); return; }
  walkShow(); walkSchedule(); save();
}
export function walkFinish() {
  const tt = S.trial, m = tt.m, w = tt.walk; if (!w) return;
  const good = w.res.filter(Boolean).length;
  if (tt.status !== "running") { addXp(3 + good * 2); gameDone("walk", good); tt.walk = null; save(); return render(); }
  gameDone("walk", good);
  addXp(3 + good * 2); m.play = Math.min(100, m.play + 40); m.company = Math.min(100, m.company + 20); m.rest = Math.max(0, m.rest - 20); m.toilet = 100; m.food = Math.max(0, m.food - 5);
  tt.st.plays++; tt.st.walks = (tt.st.walks || 0) + 1; credit("acts", w.who);
  logLine(t("games.walk.walk_of_calls_right_and", { good, count: w.cues.length }));
  tt.walk = null; setLastAct({ kind: "toilet", until: Date.now() + 1500 }); save(); render(); floatFx(t("games.walk.play_40_toilet_done"), good < 4);
}
registerClick((d) => d.call, (d, b, e) => {
  return walkCall(d.call);
}, 140);
registerAction("gamewalk", (d, b, e) => {
  S.trial.walk = { phase: "ready", i: 0, cues: walkCues(), res: [], fb: null }; return go("trial");
});
registerAction("walkgo", (d, b, e) => {
  const t = S.trial;
  if (t.walk) { t.walk.phase = "run"; t.walk.i = 0; t.walk.answered = null; } return RENDER;
});
registerAction("walknext", (d, b, e) => {
  const w = S.trial.walk; if (!w || w.phase !== "run" || !w.answered) return;
  walkNext(); const c = document.querySelector("[data-call]"); if (c) c.focus();
});
registerAction("walkdone", (d, b, e) => {
  return walkFinish();
});

/* Its tick-box on the road (title: content/en/road.json roadItems). */
registerRoadItem("walk", { done: () => S.best.walk >= 0, attrs: 'data-act="gamewalk"' });
