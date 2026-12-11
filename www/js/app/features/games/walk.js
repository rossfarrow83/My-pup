/* Walk game: a quick call at each moment. Stop when it pulls, let it sniff, turn away from trouble. */
import { pace } from "../../core/pace.js";
import { RENDER, registerAction, registerClick } from "../../core/registry.js";
import { go, render } from "../../core/router.js";
import { S, addXp, save } from "../../core/state.js";
import { esc, floatFx, fx } from "../../core/ui.js";
import { shuffle } from "../../core/util.js";
import { setTrTimer, trTimer } from "./sit.js";
import { gameDone } from "../progress.js";
import { dogBody } from "../puppy/drawing.js";
import { pupDog } from "../puppy/growth.js";
import { setLastAct } from "../puppy/room.js";
import { clockText, credit, logLine } from "../trial/quick.js";

/* Walk game: a quick call at each moment. Stop when it pulls, let it sniff, turn away from trouble. */
export const WALK = {
  loose: { cap: "Trotting beside you, lead loose.", good: "keep", pose: "walk", fb: { keep: "Good. Keep walking and praise the loose lead.", stop: "No need to stop. Walking on rewards the loose lead.", sniff: "It was not asking to sniff. Keep walking while the lead is loose.", away: "Nothing to avoid. Keep walking and praise it." } },
  pull: { cap: "It lunges ahead. The lead goes tight.", good: "stop", pose: "walk", fb: { stop: "Right. Stand still until the lead goes slack, then walk on. Pulling stops working.", keep: "Walking on while it pulls teaches it that pulling gets it there faster.", sniff: "Letting it sniff now rewards the pulling.", away: "Turning can help, but first stop: the lead must be slack before you move on." } },
  sniff: { cap: "It finds a lamp post and wants a good sniff.", good: "sniff", pose: "sniff", fb: { sniff: "Yes. Sniffing is how dogs read the world, and it tires them out in a good way.", keep: "Dragging it on misses the best part of a walk for a dog. Give it time to sniff.", stop: "Stopping is fine, but let it actually sniff.", away: "There is nothing to avoid here. Let it sniff." } },
  dog: { cap: "Another dog is coming. Your puppy goes stiff and stares.", good: "away", pose: "stand", other: true, fb: { away: "Right. Calmly turn and walk away to give it space. A stiff stare is a warning sign.", keep: "Walking straight on towards a stiff, staring puppy risks a scuffle.", stop: "Standing still lets the tension build. Turn and move away calmly.", sniff: "Not now. A stiff stare means it is uncomfortable, not curious." } },
  bone: { cap: "It is nosing at a chicken bone on the pavement.", good: "away", pose: "sniff", spot: "Chicken bone", fb: { away: "Right. Move it on before it grabs it. Cooked bones splinter.", keep: "It may snatch the bone as you pass. Move it away first.", stop: "Stopping gives it time to eat the bone.", sniff: "Not this time. Cooked bones are dangerous." } }
};
export const WALK_CALLS = [["keep", "Keep walking"], ["stop", "Stop and wait"], ["sniff", "Let it sniff"], ["away", "Turn away"]];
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
  const sp = document.getElementById("walk-spot"); sp.textContent = cue.spot || (k === "sniff" ? "Lamp post" : ""); sp.style.display = cue.spot || k === "sniff" ? "" : "none";
  document.getElementById("walk-cap").textContent = cue.cap;
  document.getElementById("walk-head").textContent = clockText() + " · moment " + (w.i + 1) + " of " + w.cues.length;
  document.getElementById("walk-dots").innerHTML = w.cues.map((x, i) => `<span class="chip ${w.res[i] === true ? "good" : w.res[i] === false ? "warn" : ""}">${i + 1}</span>`).join(" ");
  document.getElementById("walk-fb").innerHTML = w.answered ? `<div class="${w.answered === cue.good ? "ok" : "alert"}"><p>${esc(cue.fb[w.answered])}</p></div>` : "";
  document.querySelectorAll("[data-call]").forEach((n) => { n.disabled = !!w.answered; });
}
export function walkSchedule() {
  clearTimeout(trTimer); setTrTimer(null);
  const w = S.trial.walk; if (S.view !== "trial" || !w || w.phase !== "run") return;
  const m = pace().m;
  setTrTimer(setTimeout(() => w.answered ? walkNext() : walkCall("keep", true), (w.answered ? 1700 : 2600) * m));
}
export function walkCall(k, timedOut) {
  const w = S.trial.walk; if (!w || w.phase !== "run" || w.answered) return;
  const cue = WALK[w.cues[w.i]]; w.answered = k; w.res.push(k === cue.good);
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
  const t = S.trial, m = t.m, w = t.walk; if (!w) return;
  const good = w.res.filter(Boolean).length;
  if (t.status !== "running") { addXp(3 + good * 2); gameDone("walk", good); t.walk = null; save(); return render(); }
  gameDone("walk", good);
  addXp(3 + good * 2); m.play = Math.min(100, m.play + 40); m.company = Math.min(100, m.company + 20); m.rest = Math.max(0, m.rest - 20); m.toilet = 100; m.food = Math.max(0, m.food - 5);
  t.st.plays++; t.st.walks = (t.st.walks || 0) + 1; credit("acts", w.who);
  logLine("Walk: " + good + " of " + w.cues.length + " calls right, and a toilet stop on the way.");
  t.walk = null; setLastAct({ kind: "toilet", until: Date.now() + 1500 }); save(); render(); floatFx("Play +40 · Toilet done", good < 4);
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
registerAction("walkdone", (d, b, e) => {
  return walkFinish();
});
