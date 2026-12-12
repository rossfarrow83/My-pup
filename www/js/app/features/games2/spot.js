/* Spot the signals (training games, second set; games2 flag; docs/games2-review.md). Short scenes, a moment at a time:
   for each moment, say what the puppy's body is telling you (relaxed, play, stress or fear). Reading signals as they
   appear is the skill, so by default each moment shows for a set time (stretched by the speed setting) and the answer
   must come while it is on screen; a moment with no answer counts as "relaxed".

   No time limit (pace().untimed, WCAG 2.2.1): nothing moves by itself. Each moment waits until you choose a sign and
   press Next moment. Scored the same way (moments read right), but kept apart as an untimed score, since it does not
   test reaction time; the badge and the skill accept either. Reduced motion (the system setting, or the simulation's
   Reduce motion setting): the moments change without the small fade-in. Nothing is told until the scene is over,
   then every moment is shown with its sign and why. */
import { t } from "../../core/i18n.js";
import { pace, paceHtml } from "../../core/pace.js";
import { noteLearning, onAfterRender, registerAction, registerClick, registerView } from "../../core/registry.js";
import { render } from "../../core/router.js";
import { S, addXp, save } from "../../core/state.js";
import { $, esc, focusView, fx } from "../../core/ui.js";
import { puppy } from "../puppy/drawing.js";
import { pupDog } from "../puppy/growth.js";
import { G2, g2CardLink, g2Dots, g2Finish, g2Head, g2Open, g2SceneHtml } from "./games.js";

export const G2_SIGNS = ["relaxed", "play", "stress", "fear"];
/* How long each moment is on screen at the Normal speed is G2_FRAME_MS times pace().m (Slow and Fast stretch it): a game
   setting, chosen to leave time to read the caption, not a measured reaction time. */
export const G2_FRAME_MS = 3200;
let timer = null;
const RUN = () => (S.g2 && S.g2.run && S.g2.run.id === "spot" ? S.g2.run : null);
export function g2ReducedMotion() {
  const m = S.sim && S.sim.settings && S.sim.settings.motion;
  if (m === "on") return true;
  if (m === "off") return false;
  try { return !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches); } catch (e) { return false; }
}

export function g2SpotStart() {
  const G = G2.spot; if (!G) return;
  S.g2.run = { id: "spot", i: 0, f: 0, phase: "intro", labels: G.scenes.map((sc) => sc.frames.map(() => null)), untimed: false };
  g2Open("g2spot");
}
const signWord = (s) => t("games2.sign." + s);
const given = (r, i, f) => r.labels[i][f] || "relaxed";
export const g2SceneRight = (r, i) => G2.spot.scenes[i].frames.filter((fr, f) => given(r, i, f) === fr.sign).length;
const totalFrames = () => G2.spot.scenes.reduce((n, sc) => n + sc.frames.length, 0);

function signButtons(r) {
  const cur = r.labels[r.i][r.f];
  return `<div class="g2-signs" role="group" aria-labelledby="g2s-q" aria-describedby="g2s-cap">${G2_SIGNS.map((s) => `<button class="btn opt g2-sign g2-${s}" data-g2sign="${s}" aria-pressed="${cur === s}">${signWord(s)}</button>`).join("")}</div>`;
}
function runHtml(G, r) {
  const sc = G.scenes[r.i], fr = sc.frames[r.f], untimed = pace().untimed;
  return `${g2Head(G, r.i + 1, G.scenes.length)}<h2 class="h3">${esc(sc.title)}</h2>${g2Dots(sc.frames.length, r.f)}
    <p class="small" id="g2s-moment">${t("games2.spot.moment", { n: r.f + 1, of: sc.frames.length })}</p>
    <div class="card stage"><div id="g2s-stage">${g2SceneHtml(fr.pose, fr.f, g2ReducedMotion() ? "" : "g2-pop")}</div><p class="cap" id="g2s-cap" aria-live="polite">${esc(fr.c)}</p></div>
    <p id="g2s-q"><b>${t("games2.spot.question")}</b></p>${signButtons(r)}
    <p class="small" id="g2s-msg" aria-live="polite">${untimed ? t("games2.spot.untimed_help") : t("games2.spot.timed_help")}</p>
    ${untimed ? `<button class="btn" data-act="g2snext">${t("a11y.next_moment")}</button>` : ""}${paceHtml(t("games2.spot.pace_note"))}`;
}
function reviewHtml(G, r) {
  const sc = G.scenes[r.i], n = g2SceneRight(r, r.i), all = n === sc.frames.length, pd = pupDog();
  return `<p class="small">${esc(t("games2.step_of", { title: G.title, n: r.i + 1, of: G.scenes.length }))}</p><h1 class="h2">${esc(t("games2.spot.scene_score", { title: sc.title, n, of: sc.frames.length }))}</h1>
    <div class="${all ? "ok" : "alert"}" role="status"><p>${esc(sc.after)}</p>${g2CardLink(sc.card, "train:spot:" + sc.id, all)}</div>
    <div class="card"><h3>${t("games2.spot.what_it_said")}</h3><ol class="g2-frames">${sc.frames.map((fr, f) => { const you = r.labels[r.i][f], ok = given(r, r.i, f) === fr.sign;
      return `<li class="row"><div class="puppy" style="width:48px">${puppy(pd, fr.f)}</div><p class="small grow">${esc(fr.c)} <b>${esc(t("games2.spot.sign_was", { sign: signWord(fr.sign), s: fr.s }))}</b> <span class="chip ${ok ? "good" : "warn"}">${esc(you ? t("games2.spot.you_said", { sign: signWord(you) }) : t("games2.spot.no_answer"))}: ${ok ? t("games2.spot.right") : t("games2.spot.wrong")}</span></p></li>`; }).join("")}</ol></div>
    <button class="btn" data-act="g2snext">${r.i + 1 < G.scenes.length ? t("games2.spot.next_scene") : t("games2.see_score")}</button>`;
}
function introHtml(G) {
  return `<button class="btn ghost" data-go="g2" style="align-self:flex-start">${t("games2.back_to_games")}</button><h1 class="h2">${esc(G.title)}</h1><p class="lede">${esc(G.intro)}</p>
    <div class="card"><h3>${t("games2.spot.signs")}</h3><ul class="rules-list">${G.legend.map((x) => `<li><b>${signWord(x.sign)}:</b> ${esc(x.text)}</li>`).join("")}</ul></div>
    ${paceHtml(t("games2.spot.pace_note"))}<button class="btn" data-act="g2sgo">${t("games2.spot.start")}</button><p class="note">${t("games2.draft")}</p>`;
}
function doneHtml(G, r) {
  const n = G.scenes.reduce((s, sc, i) => s + g2SceneRight(r, i), 0), of = totalFrames(), well = n >= Math.ceil(of * 0.75);
  return `<p class="small">${esc(G.title)}</p><h1 class="h2">${t("games2.spot.score", { n, of })}</h1><p class="small">${r.untimed ? t("games2.spot.mode_untimed") : t("games2.spot.mode_timed")}</p>
    <div class="${well ? "ok" : "alert"}" role="status"><p><b>${well ? t("games2.well_done") : t("games2.another_go")}</b> ${esc(G.end)}</p></div>
    <button class="btn" data-act="g2sagain">${t("games2.play_again")}</button><button class="btn ghost" data-go="g2">${t("games2.back_to_games")}</button><button class="btn ghost" data-go="road">${t("games2.road")}</button>`;
}
export function vG2Spot() {
  const r = RUN(), G = G2.spot;
  if (!r || !G) return `<h1 class="h2">${t("games2.title")}</h1><button class="btn" data-go="g2">${t("games2.back_to_games")}</button>`;
  if (r.phase === "intro") return introHtml(G);
  if (r.phase === "review") return reviewHtml(G, r);
  if (r.phase === "done") return doneHtml(G, r);
  return runHtml(G, r);
}
registerView("g2spot", vG2Spot, { tab: "trial" });

/* ---------- Moments ---------- */
/* The next moment, drawn in place (the rest of the screen, and keyboard focus, stay as they are). */
function showFrame() {
  const r = RUN(), sc = G2.spot.scenes[r.i], fr = sc.frames[r.f], stage = $("#g2s-stage"); if (!stage) return;
  stage.innerHTML = g2SceneHtml(fr.pose, fr.f, g2ReducedMotion() ? "" : "g2-pop");
  $("#g2s-cap").textContent = fr.c;
  $("#g2s-moment").textContent = t("games2.spot.moment", { n: r.f + 1, of: sc.frames.length });
  document.querySelectorAll("#view .dots i").forEach((n, k) => { n.className = k === r.f ? "on" : k < r.f ? "past" : ""; });
  document.querySelectorAll("[data-g2sign]").forEach((b) => b.setAttribute("aria-pressed", String(r.labels[r.i][r.f] === b.dataset.g2sign)));
  const m = $("#g2s-msg"); if (m) m.textContent = pace().untimed ? t("games2.spot.untimed_help") : t("games2.spot.timed_help");
}
function endScene() {
  const r = RUN(), sc = G2.spot.scenes[r.i];
  clearTimeout(timer); timer = null;
  sc.frames.forEach((fr, f) => noteLearning("train:spot:" + sc.id, given(r, r.i, f) === fr.sign));
  const n = g2SceneRight(r, r.i); if (n) addXp(n);
  fx(n === sc.frames.length ? "good" : "bad");
  r.phase = "review"; save(); render(); $("#view").scrollTop = 0; focusView();
}
export function g2NextMoment() {
  const r = RUN(); if (!r || r.phase !== "run") return;
  if (pace().untimed) r.untimed = true;
  r.f++;
  if (r.f >= G2.spot.scenes[r.i].frames.length) { r.f = G2.spot.scenes[r.i].frames.length - 1; return endScene(); }
  save(); showFrame(); g2SyncSpot();
}
export function g2SyncSpot() {
  clearTimeout(timer); timer = null;
  const r = RUN();
  if (S.view !== "g2spot" || !r || r.phase !== "run") return;
  if (pace().untimed) { r.untimed = true; return; }
  timer = setTimeout(g2NextMoment, G2_FRAME_MS * pace().m);
}
onAfterRender(g2SyncSpot, 34);

registerClick((d) => d.g2 === "spot", () => g2SpotStart(), 139);
registerClick((d) => d.g2sign != null, (d) => {
  const r = RUN(); if (!r || r.phase !== "run" || !G2_SIGNS.includes(d.g2sign)) return;
  const cur = r.labels[r.i][r.f], m = $("#g2s-msg");
  /* Timed: the first answer for a moment counts (no changing it once you have seen more). */
  if (!pace().untimed && cur) { if (m) m.textContent = t("games2.spot.already", { sign: signWord(cur) }); return; }
  r.labels[r.i][r.f] = d.g2sign; save();
  document.querySelectorAll("[data-g2sign]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.g2sign === d.g2sign)));
  if (m) m.textContent = t("games2.spot.noted", { sign: signWord(d.g2sign) });
}, 143);
registerAction("g2sgo", () => { const r = RUN(); if (!r) return; r.phase = "run"; r.i = 0; r.f = 0; r.untimed = !!pace().untimed; save(); render(); focusOn(); });
registerAction("g2snext", () => {
  const r = RUN(); if (!r) return;
  if (r.phase === "run") { g2NextMoment(); return; }
  if (r.phase !== "review") return;
  if (r.i + 1 < G2.spot.scenes.length) { r.i++; r.f = 0; r.phase = "run"; save(); render(); $("#view").scrollTop = 0; focusOn(); return; }
  const n = G2.spot.scenes.reduce((s, sc, i) => s + g2SceneRight(r, i), 0), mode = r.untimed ? "untimed" : "timed";
  g2Finish("spot", n, totalFrames(), () => { S.g2.spot[mode] = Math.max(S.g2.spot[mode], n); });
  r.phase = "done"; save(); render(); $("#view").scrollTop = 0; focusView();
});
registerAction("g2sagain", () => g2SpotStart());
/* At the start of a scene, keyboard focus goes to the first sign, so the answer is one key press away. */
function focusOn() { const b = $("[data-g2sign]"); if (b) b.focus(); }
