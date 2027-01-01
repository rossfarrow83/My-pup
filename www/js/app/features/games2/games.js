/* Training games, second set (games2 flag, off by default; puppy course only; docs/games2-review.md). Loaded by
   main.js with later(...) only when the flag is on, so with it off nothing here is fetched and every screen is as
   before.

   Five step-by-step games (content/en/games2.json): Come when called (recall), Loose lead: the next level, Settle on a
   mat, Leave it and Handling with consent. Each step is a scene (pose, mood, caption) with either a choice (every
   option graded best, ok or poor, with its reason) or an order puzzle (tap the steps in order). Scored for
   understanding, never for speed: best 2 points, ok 1, poor 0. Spot the signals, the timed body-language game, is in
   spot.js and shares the list, scores, road items, badges and skills kept here.

   Welfare rules, checked by tests/games2.js: an option marked aversive (punishment-based) is always graded poor, and
   the puppy is never drawn hurt (only the existing poses and moods). A number or rule of thumb with no source is shown
   as a game assumption (assume). Every step names the lesson card that explains it (card): after an answer it is
   linked, as "Why?" with the adaptive flag on (features/adaptive) or as a plain link to the card otherwise.

   Progress lives in S.g2 (saved with the rest): { run, games: { <id>: { best, of, done } }, spot: { timed, untimed } }. */
import { addStrings, onContent, plain } from "../../core/content.js";
import { t } from "../../core/i18n.js";
import { noteLearning, onAfterRender, onBeforeRender, onBoot, registerAction, registerBadge, registerClick, registerRoadItem, registerSkillSource, registerView, whyLink } from "../../core/registry.js";
import { render, setHash } from "../../core/router.js";
import { S, addXp, save } from "../../core/state.js";
import { $, esc, focusView, fx } from "../../core/ui.js";
import { shuffle, track } from "../../core/util.js";
import { screenMod } from "../screens-ext.js";
import { LESSONS } from "../learn/lessons.js";
import { dogBody, puppy } from "../puppy/drawing.js";
import { pupDog } from "../puppy/growth.js";
import { STOPS } from "../road.js";

addStrings("games2");

/* ---------- Content ---------- */
export const G2 = {};
export const G2_IDS = [];
onContent("games2", (c) => { for (const g of c.items) { G2[g.id] = plain(g); G2_IDS.push(g.id); } });

/* Points per grade, and the share of the points that counts as "played well" (badges, skills). Game settings, not
   behaviour claims. */
export const G2_PTS = { best: 2, ok: 1, poor: 0 };
export const G2_GOOD_SHARE = 0.75;
/* An order puzzle: all in place is best; at least this share in place is ok. */
const ORDER_OK = 0.6;
const STEP_GAMES = () => G2_IDS.filter((id) => G2[id].steps);

/* ---------- Progress in S.g2 ---------- */
const DEF2 = () => ({ run: null, games: {}, spot: { timed: -1, untimed: -1 } });
const int = (v, d) => (Number.isInteger(v) && v >= -1 && v < 1000 ? v : d);
/* A saved S.g2 is cleaned before use: anything that does not fit is dropped (the run) or reset. */
export function cleanG2() {
  const o = S.g2;
  if (!o || typeof o !== "object" || Array.isArray(o)) { S.g2 = DEF2(); return S.g2; }
  if (!o.games || typeof o.games !== "object" || Array.isArray(o.games)) o.games = {};
  for (const k of Object.keys(o.games)) { const r = o.games[k]; if (!G2[k] || !r || typeof r !== "object") { delete o.games[k]; continue; } o.games[k] = { best: Math.max(0, int(r.best, 0)), of: Math.max(0, int(r.of, 0)), done: r.done === true }; }
  if (!o.spot || typeof o.spot !== "object") o.spot = { timed: -1, untimed: -1 };
  o.spot = { timed: int(o.spot.timed, -1), untimed: int(o.spot.untimed, -1) };
  const r = o.run;
  if (r != null && !(r && typeof r === "object" && G2[r.id] && Number.isInteger(r.i) && r.i >= 0 && (G2[r.id].steps ? r.i <= G2[r.id].steps.length : true))) o.run = null;
  return o;
}
onBeforeRender(cleanG2, 12);
export const g2Result = (id) => (S.g2 && S.g2.games[id]) || null;
export const g2Played = (id) => !!(g2Result(id) && g2Result(id).done);
export const g2PlayedWell = (id) => { const r = g2Result(id); return !!r && r.done && r.of > 0 && r.best >= Math.ceil(r.of * G2_GOOD_SHARE); };
export const g2Max = (G) => G.steps.length * G2_PTS.best;

/* ---------- Lesson cards: "Why?" (adaptive) or a plain link to the card ---------- */
export const g2LessonOf = (card) => { const m = /^l(\d+)-(c\d+|eyes)$/.exec(card || ""); return m ? +m[1] : 0; };
/* The lesson cards (features/learn/cards.js) are one of the course's screens: in before any of these games is drawn (core/router.js). */
const cards = () => screenMod("learnCards");
export function g2CardTitle(card) { const n = g2LessonOf(card), c = n && LESSONS[n] && cards() ? cards().deck(n).find((x) => x.id === card) : null; return c ? c.t : ""; }
/* ref: the evidence name ("train:<game>:<step>", resolved by features/adaptive); right: the answer was the best one (the link then reads as "See"). */
export function g2CardLink(card, ref, right) {
  const w = whyLink(ref, right); if (w) return w;
  const n = g2LessonOf(card), title = g2CardTitle(card); if (!title) return "";
  return ` <button class="btn ghost g2-card" data-g2card="${esc(card)}">${esc(t("games2.read_card", { n, title }))}</button>`;
}
registerClick((d) => d.g2card, (d) => {
  const n = g2LessonOf(d.g2card), C = cards(); if (!LESSONS[n] || !C) return;
  const i = Math.max(0, C.deck(n).findIndex((c) => c.id === d.g2card));
  Object.assign(S.learn, { open: n, card: i, qi: 0, picked: null }); C.openLesson();
  S.view = "learn"; S.prac.on = false; save(); render(); $("#view").scrollTop = 0; setHash("learn"); focusView();
}, 110);

/* ---------- The scene: the whole puppy in a pose, and its face ---------- */
export function g2SceneHtml(pose, mood, cls) {
  const pd = pupDog();
  return `<div class="g2-scene ${cls || ""}"><div class="puppy g2-body">${dogBody(pd, pose)}</div><div class="puppy g2-face">${puppy(pd, mood)}</div></div>`;
}
export const g2Assume = (text) => (text ? `<p class="note g2-assume"><b>${t("games2.assumption")}</b> ${esc(text)}</p>` : "");

/* ---------- The list of games (the Puppy tab, the hub and the road) ---------- */
export function g2Chip(id) {
  if (id === "spot") { const s = S.g2.spot, r = g2Result(id); if (!r) return ""; return s.timed >= 0 ? t("games2.best", { n: s.timed, of: r.of }) : t("games2.best_untimed", { n: s.untimed, of: r.of }); }
  const r = g2Result(id); return r && r.done ? t("games2.best", { n: r.best, of: r.of }) : "";
}
export function g2ListHtml() {
  return `<ul class="items">${G2_IDS.map((id) => { const G = G2[id], chip = g2Chip(id);
    return `<li><span class="grow"><b>${esc(G.title)}</b><span class="small" style="display:block">${esc(G.blurb)}</span></span>${chip ? `<span class="chip good">${esc(chip)}</span>` : ""}<button class="btn ghost" data-g2="${id}" aria-label="${esc(t("games2.play_named", { title: G.title }))}">${t("games2.play")}</button></li>`; }).join("")}</ul>`;
}
const carryOn = () => { const r = S.g2.run; return r && G2[r.id] ? `<div class="card"><p>${esc(t("games2.in_progress", { title: G2[r.id].title }))}</p><button class="btn" data-act="g2carry">${t("games2.carry_on")}</button></div>` : ""; };
export function vG2Hub() {
  return `<button class="btn ghost" data-go="trial" style="align-self:flex-start">${t("games2.back_to_puppy")}</button><h1 class="h2">${t("games2.title")}</h1><p class="lede">${t("games2.lede")}</p>
    ${carryOn()}<div class="card">${g2ListHtml()}</div><p class="note">${t("games2.draft")}</p>`;
}
registerView("g2", vG2Hub, { tab: "trial" });
/* On the Puppy tab, a card after the first set of games (the hour-by-hour trial's and the simulation's screens). */
onAfterRender(() => {
  if (S.view !== "trial" || $("#g2-card")) return;
  const first = $('#view [data-act="gamewalk"]'), card = first && first.closest(".card"); if (!card) return;
  card.insertAdjacentHTML("afterend", `<div class="card" id="g2-card"><h3>${t("games2.title")}</h3><p class="small">${t("games2.lede")}</p>${g2ListHtml()}</div>`);
}, 60);

/* ---------- A run ---------- */
export function g2Open(view) { S.view = view; save(); render(); $("#view").scrollTop = 0; setHash(view); focusView(); }
export function g2Start(id) {
  const G = G2[id]; if (!G || !G.steps) return;
  S.g2.run = { id, i: 0, pick: null, o: null, seq: [], pts: 0, res: [] };
  g2Open("g2play");
}
const optOrder = (r, st) => { if (!r.o || r.o.length !== (st.opts || st.items).length) r.o = shuffle((st.opts || st.items).map((x, i) => i)); return r.o; };
/* How an order puzzle went: in place, and its grade. */
export function g2OrderGrade(st, seq) { const n = seq.filter((x, k) => x === k).length; return { n, grade: n === st.items.length ? "best" : n >= Math.ceil(st.items.length * ORDER_OK) ? "ok" : "poor" }; }
const gradeWord = (g) => t("games2.grade." + g);
const gradeCls = (g) => (g === "best" ? "ok" : g === "ok" ? "g2-mid" : "alert");

function stepHtml(G, r) {
  const st = G.steps[r.i], ref = "train:" + r.id + ":" + st.id;
  const dist = st.dist ? `<p class="chip g2-dist">${t("games2.dist." + st.dist)}</p>` : "";
  let body;
  if (st.kind === "order") {
    const done = r.seq.length === st.items.length, o = optOrder(r, st), left = o.filter((i) => !r.seq.includes(i));
    const res = done ? g2OrderGrade(st, r.seq) : null;
    body = `<h2 id="g2-q">${esc(st.q)}</h2><ol class="ordlist" aria-label="${esc(t("games2.your_order"))}">${r.seq.map((i, k) => `<li class="${done ? (i === k ? "right" : "wrong") : ""}">${esc(st.items[i])}${done ? ` <span class="sr-only">${i === k ? t("games2.in_place") : t("games2.not_in_place")}</span>` : ""}</li>`).join("")}</ol>
      ${done ? `<div class="${gradeCls(res.grade)}" role="status"><p><b>${gradeWord(res.grade)}</b> ${esc(t("games2.in_order", { n: res.n, of: st.items.length }))}</p><p class="small"><b>${t("games2.right_order")}</b></p><ol class="small">${st.items.map((x) => `<li>${esc(x)}</li>`).join("")}</ol><p>${esc(st.why)}</p>${g2CardLink(st.card, ref, res.grade === "best")}</div>${g2Assume(st.assume)}<button class="btn" data-act="g2next">${r.i + 1 < G.steps.length ? t("games2.next") : t("games2.see_score")}</button>`
        : `<p class="small">${t("games2.tap_next_step")}</p><div class="stack">${left.map((i) => `<button class="btn opt" data-g2ord="${i}">${esc(st.items[i])}</button>`).join("")}</div>${r.seq.length ? `<button class="btn ghost" data-act="g2redo">${t("games2.start_again")}</button>` : ""}`}`;
  } else {
    const o = optOrder(r, st), picked = r.pick != null ? st.opts[r.pick] : null;
    if (!picked) body = `<h2 id="g2-q">${esc(st.q)}</h2><div class="stack">${o.map((k) => `<button class="btn opt" data-g2o="${k}">${esc(st.opts[k].text)}</button>`).join("")}</div>`;
    else {
      const best = st.opts.find((x) => x.grade === "best");
      body = `<h2 id="g2-q">${esc(st.q)}</h2><div class="${gradeCls(picked.grade)}" role="status"><p><b>${gradeWord(picked.grade)}</b> ${esc(picked.why)}</p>${picked.grade === "best" ? "" : `<p><b>${t("games2.best_choice")}</b> ${esc(best.text)}</p>`}${g2CardLink(st.card, ref, picked.grade === "best")}</div>
        <h3 class="g2-why-h">${t("games2.every_choice")}</h3><ul class="g2-opts">${o.map((k) => { const x = st.opts[k]; return `<li class="g2-o g2-${x.grade}"><b>${gradeWord(x.grade)}${k === r.pick ? " " + t("games2.your_choice") : ""}</b> ${esc(x.text)}<span class="why">${esc(x.why)}</span></li>`; }).join("")}</ul>
        ${g2Assume(st.assume)}<button class="btn" data-act="g2next">${r.i + 1 < G.steps.length ? t("games2.next") : t("games2.see_score")}</button>`;
    }
  }
  return `${dist}<div class="card stage">${g2SceneHtml(st.pose, st.mood)}<p class="cap">${esc(st.c)}</p></div>${body}`;
}
export function g2Head(G, n, of) {
  return `<h1 class="sr-only">${esc(G.title)}</h1><div class="row"><p class="small grow">${esc(t("games2.step_of", { title: G.title, n, of }))}</p><button class="btn ghost g2-close" data-go="g2">${t("games2.close")}</button></div>`;
}
export function g2Dots(n, i) { return `<div class="dots" aria-hidden="true">${Array.from({ length: n }, (x, k) => `<i class="${k === i ? "on" : k < i ? "past" : ""}"></i>`).join("")}</div>`; }
export function vG2Play() {
  const r = S.g2.run, G = r && G2[r.id];
  if (!G || !G.steps) return vG2Hub();
  const total = G.steps.length;
  if (r.i >= total) {
    const max = g2Max(G), well = r.pts >= Math.ceil(max * G2_GOOD_SHARE);
    return `<p class="small">${esc(G.title)}</p><h1 class="h2">${t("games2.score", { n: r.pts, of: max })}</h1><div class="${well ? "ok" : "alert"}" role="status"><p><b>${well ? t("games2.well_done") : t("games2.another_go")}</b> ${esc(G.end)}</p></div>
      <div class="card"><h3>${t("games2.your_answers")}</h3><ul class="g2-opts">${G.steps.map((st, k) => `<li class="g2-o g2-${r.res[k] || "poor"}"><b>${gradeWord(r.res[k] || "poor")}</b> ${esc(st.q)}</li>`).join("")}</ul></div>
      <button class="btn" data-act="g2again">${t("games2.play_again")}</button><button class="btn ghost" data-go="g2">${t("games2.back_to_games")}</button><button class="btn ghost" data-go="road">${t("games2.road")}</button>`;
  }
  const st = G.steps[r.i];
  return `${g2Head(G, r.i + 1, total)}${g2Dots(total, r.i)}${r.i === 0 && r.pick == null && !r.seq.length ? `<p class="lede">${esc(G.intro)}</p>` : ""}${stepHtml(G, r)}<p class="note">${t("games2.draft")}</p>`;
}
registerView("g2play", vG2Play, { tab: "trial" });

/* Grading a step: points, XP, evidence for adaptive learning. */
function grade(r, st, g) {
  r.res[r.i] = g; r.pts += G2_PTS[g]; if (G2_PTS[g]) addXp(G2_PTS[g]);
  noteLearning("train:" + r.id + ":" + st.id, g !== "poor"); fx(g === "poor" ? "bad" : "good");
}
export function g2Finish(id, score, of, extra) {
  const R = S.g2.games[id] || { best: 0, of, done: false };
  R.best = Math.max(R.best, score); R.of = of; if (!R.done) addXp(15); R.done = true;
  S.g2.games[id] = R; if (extra) extra(R);
  track("game_finished", { game: "g2-" + id, score });
}
const focusOn = (sel) => { const n = $(sel); if (n) { if (!n.matches("button")) n.setAttribute("tabindex", "-1"); n.focus({ preventScroll: false }); } };

registerClick((d) => d.g2 != null && d.g2 !== "spot", (d) => g2Start(d.g2), 140);
registerClick((d) => d.g2o != null, (d) => {
  const r = S.g2.run, G = r && G2[r.id], st = G && G.steps[r.i]; if (!st || st.kind !== "choice" || r.pick != null) return;
  const k = +d.g2o; if (!st.opts[k]) return;
  r.pick = k; grade(r, st, st.opts[k].grade); save(); render(); focusOn("#view [role=status]");
}, 141);
registerClick((d) => d.g2ord != null, (d) => {
  const r = S.g2.run, G = r && G2[r.id], st = G && G.steps[r.i]; if (!st || st.kind !== "order") return;
  const k = +d.g2ord; if (!st.items[k] || r.seq.includes(k)) return;
  r.seq.push(k);
  if (r.seq.length === st.items.length) { grade(r, st, g2OrderGrade(st, r.seq).grade); save(); render(); focusOn("#view [role=status]"); return; }
  save(); render(); focusOn("#view [data-g2ord]");
}, 142);
registerAction("g2redo", () => { const r = S.g2.run; if (!r) return; r.seq = []; save(); render(); focusOn("#view [data-g2ord]"); });
registerAction("g2next", () => {
  const r = S.g2.run, G = r && G2[r.id]; if (!G) return;
  r.i++; r.pick = null; r.seq = []; r.o = null;
  if (r.i >= G.steps.length) g2Finish(r.id, r.pts, g2Max(G));
  save(); render(); $("#view").scrollTop = 0; focusView();
});
registerAction("g2again", () => { const r = S.g2.run; if (r) g2Start(r.id); });
registerAction("g2carry", () => { const r = S.g2.run; if (r) g2Open(r.id === "spot" ? "g2spot" : "g2play"); });

/* ---------- Road, badges and skills ---------- */
/* Two road items, added to the stops they belong with (road.json's stops 5 and 6) while the flag is on. Levels and
   stops already reached stay (features/skills.js, progress.js). */
const TRAINING = ["recall", "lead", "settle", "leave"], READING = ["handle", "spot"];
onBoot(() => {
  registerRoadItem("g2train", { title: t("games2.road_train"), done: () => TRAINING.every(g2Played), attrs: 'data-go="g2"' });
  registerRoadItem("g2read", { title: t("games2.road_read"), done: () => READING.every(g2Played), attrs: 'data-go="g2"' });
}, 4);
onBoot(() => {
  for (const [n, id] of [[5, "g2train"], [6, "g2read"]]) { const st = STOPS.find((x) => x.id === n); if (st && !st.items.includes(id)) st.items.push(id); }
}, 6);
registerBadge("g2recall", { ok: () => g2PlayedWell("recall"), title: () => t("games2.badge.recall_title"), description: () => t("games2.badge.recall_text") });
registerBadge("g2calm", { ok: () => g2PlayedWell("settle") && g2PlayedWell("handle"), title: () => t("games2.badge.calm_title"), description: () => t("games2.badge.calm_text") });
registerBadge("g2eyes", { ok: () => g2PlayedWell("spot"), title: () => t("games2.badge.eyes_title"), description: () => t("games2.badge.eyes_text") });
registerSkillSource("play", "g2-recall-lead", () => g2PlayedWell("recall") && g2PlayedWell("lead"), { label: () => t("games2.ev.recall_lead") });
registerSkillSource("play", "g2-leave-settle", () => g2PlayedWell("leave") && g2PlayedWell("settle"), { label: () => t("games2.ev.leave_settle") });
registerSkillSource("health", "g2-handle", () => g2PlayedWell("handle"), { label: () => t("games2.ev.handle") });
registerSkillSource("health", "g2-spot", () => g2PlayedWell("spot"), { label: () => t("games2.ev.spot") });
/* The step games' ids, for the tests. */
export const g2StepGames = STEP_GAMES;
