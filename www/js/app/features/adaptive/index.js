/* Adaptive learning (adaptive flag, off by default; docs/adaptive-learning.md). Loaded by main.js with later(...) only
   when the flag is on; with it off none of this is fetched, the learning hooks in core/registry.js stay empty and
   every screen is exactly as before.

   - The learner model (model.js), kept in S.learner, so it is saved and synced with the rest of the progress. The
     first time the flag is on it is built from the progress someone already has; medals never depend on it.
   - Evidence: every answer and game call (noteLearning in the existing code), and the simulation's choices.
   - "Why?": a wrong answer links to the exact lesson card that explains it (content card fields, map.js), and #card=
     opens that card. A "Back" button returns to where the person was.
   - Practice and the daily question are picked near the person's level, weak skills and due reviews first. The theory
     test never is: it draws and marks the same way for everyone (test/theory.js, test/marking.js).
   - The simulation's set-up shows a suggested difficulty. It is only a suggestion. */
import { addStrings, onContent } from "../../core/content.js";
import { t } from "../../core/i18n.js";
import { onAfterRender, onBeforeRender, registerAction, registerClick, registerLearning, registerLinkRoute } from "../../core/registry.js";
import { render, setHash } from "../../core/router.js";
import { S, save } from "../../core/state.js";
import { $, esc, focusView } from "../../core/ui.js";
import { today } from "../../core/util.js";
import { flag } from "../../core/flags.js";
import { catMode } from "../cats/species.js";
import { screenMod, whenScreen } from "../screens-ext.js";
import { LESSONS } from "../learn/lessons.js";
import { qOf, skOfQ } from "../learn/review.js";
import { LSK } from "../skills.js";
import { simLoaded } from "../simui/load.js";
import { COACH_TAGS, GAME_CARDS, SEASON_TAGS, SIM_TAGS, lessonOfCard } from "./map.js";
import * as M from "./model.js";

addStrings("adaptive");

/* ---------- What each item is: its card, level and skill, from the content ---------- */
const QTAG = {}, FOOD = [], ADVERT = [], WALK = {}, HZ = {}, CLIPS = [], CATGAMES = {}, CARDS = {}, TRAIN = {};
const tagOf = (x) => ({ card: x.card || "", level: x.level || 2 });
onContent("question-bank", (c) => { for (const x of c.items) QTAG[x.id] = tagOf(x); });
onContent("check-questions", (c) => { for (const x of c.items) QTAG[x.id] = tagOf(x); });
onContent("game-food", (c) => { FOOD.push(...c.items.map(tagOf)); });
onContent("game-advert", (c) => { ADVERT.push(...c.items.map(tagOf)); });
onContent("game-walk", (c) => { for (const x of c.items) WALK[x.id] = tagOf(x); });
onContent("hazards", (c) => { for (const x of c.items) HZ[x.id] = tagOf(x); });
onContent("reading-clips", (c) => { CLIPS.push(...c.items.map(tagOf)); });
onContent("lessons", (c) => { for (const l of c.items) { for (const k of l.cards) CARDS[k.id] = { title: k.title, level: k.level || 2 }; CARDS[l.eyes.id] = { title: "", level: l.eyes.level || 1 }; } });
if (catMode) onContent("cat-games", (c) => { for (const g of c.items) CATGAMES[g.id] = g.steps.map(tagOf); });
/* The training games' second set (games2 flag): "train:<game>:<step or scene>". */
if (flag("games2") === true && !catMode) onContent("games2", (c) => { for (const g of c.items) TRAIN[g.id] = Object.fromEntries((g.steps || g.scenes).map((x) => [x.id, tagOf(x)])); });

/* A ref (core/registry.js) as a piece of evidence: { ref, skill, card, level, src }, or null if it is not known. */
const cardSkill = (card) => LSK[lessonOfCard(card)] || null;
export function resolve(ref) {
  const m = /^([a-z]+):?(.*)$/.exec(ref || ""); if (!m) return null;
  const [, kind, key] = m;
  let tag = null, src = "game", skill = null;
  if (kind === "q") { tag = qOf(key) ? QTAG[key] : null; src = "question"; skill = skOfQ(key); }
  else if (kind === "food") tag = FOOD[+key];
  else if (kind === "advert") tag = ADVERT[+key];
  else if (kind === "walk") tag = WALK[key];
  else if (kind === "hz") tag = HZ[key];
  else if (kind === "rd") tag = CLIPS[+key];
  else if (kind === "sit") tag = GAME_CARDS.sit;
  else if (kind === "train") { const [g, i] = key.split(":"); tag = TRAIN[g] && TRAIN[g][i]; }
  else if (kind === "catgame") { const [g, i] = key.split(":"); tag = CATGAMES[g] && CATGAMES[g][+i]; }
  else if (kind === "season") tag = SEASON_TAGS[key] && SEASON_TAGS[key][catMode ? "cat" : "dog"];
  else if (kind === "sim" || kind === "coach") { tag = SIM_TAGS[kind === "coach" ? COACH_TAGS[key] : key]; src = "sim"; skill = tag && tag.skill; }
  if (!tag || !tag.card) return null;
  return { ref, card: tag.card, level: tag.level, src, skill: skill || tag.skill || cardSkill(tag.card) };
}

/* ---------- The model in S.learner ---------- */
/* Existing progress, as evidence: wrong answers first (Puppy remembers), then right ones, then the games' best runs
   and the last test parts. Approximate for the games (we know the best score, not which items), so they count as
   games do, for less. */
export function progressEvidence(P) {
  const out = [], add = (ref, right) => { const ev = resolve(ref); if (ev) out.push(Object.assign(ev, { right })); };
  for (const id of Object.keys(P.review || {})) add("q:" + id, false);
  const right = new Set(Object.keys(P.qr || {}).concat(Object.keys((P.prac && P.prac.right) || {})));
  for (const id of right) add("q:" + id, true);
  const best = P.snack && P.snack.best;
  if (best > 0) FOOD.forEach((x, i) => add("food:" + i, i < best));
  if (P.ad && P.ad.best) ADVERT.forEach((x, i) => add("advert:" + i, true));
  if (P.best && P.best.sit >= 0) for (let i = 0; i < 3; i++) add("sit", i < P.best.sit);
  const hz = P.test && P.test.hz;
  if (hz && hz.status === "done") { for (const id of hz.found || []) add("hz:" + id, true); for (const id of hz.wrong || []) add("hz:" + id, false); }
  const rd = P.test && P.test.rd;
  if (rd && rd.status === "done") (rd.scores || []).forEach((sc, i) => { if (typeof sc === "number") add("rd:" + i, sc >= 4); });
  return out;
}
export function model() {
  if (!S) return null;
  if (!S.learner || S.learner.v !== 1 || !S.learner.sk) {
    const kept = M.cleanModel(S.learner);
    S.learner = kept || M.seed(progressEvidence(S), today());
  }
  return S.learner;
}
onBeforeRender(model, 15);

function note(ref, right) {
  const ev = resolve(ref), m = model(); if (!ev || !m) return;
  M.update(m, Object.assign(ev, { right: !!right }), today());
}

/* ---------- "Why?": straight to the card that explains it ---------- */
export function cardTitle(card) {
  const c = CARDS[card];
  return c && c.title ? c.title : t("learn.cards.through_your_puppys_eyes");
}
/* plain: the same link without "Why?", next to something that went well. */
function why(ref, plain) {
  const ev = resolve(ref); if (!ev) return "";
  const n = lessonOfCard(ev.card), title = cardTitle(ev.card); if (!LESSONS[n]) return "";
  return ` <button class="btn ghost why-link" data-why="${esc(ev.card)}">${esc(plain ? t("adaptive.see", { n, title }) : t("adaptive.why", { n, title }))}</button>`;
}
/* Where the person was when they asked why, so "Back" can take them there. Only for this visit to that card's lesson. */
let BACK = null;
/* The lesson cards are one of the course's screens (features/learn/cards.js), which may load after the first screen:
   a "Why?" tapped before they are in waits for them; a #card= link that starts the app loads them first (main.js). */
export function openCard(card, { from = true } = {}) {
  const n = lessonOfCard(card), C = screenMod("learnCards"); if (!LESSONS[n] || !C) return false;
  const D = C.deck(n), i = Math.max(0, D.findIndex((c) => c.id === card)), L = S.learn;
  BACK = from ? { n, view: S.view, open: L.open, card: L.card, picked: L.picked, tr: L.tr, prac: S.prac.on } : null;
  Object.assign(L, { open: n, card: i, qi: 0, picked: null }); C.openLesson();
  S.view = "learn";
  return true;
}
registerClick((d) => d.why, (d, b) => whenScreen("learnCards", () => {
  if (!openCard(d.why)) return;
  save(); render(); $("#view").scrollTop = 0; setHash("card=" + d.why); focusView();
}, b), 100);
registerLinkRoute("card", (v) => {
  /* a link followed while the screens are still loading: Learn (its loading state), then the card once they are in */
  if (!screenMod("learnCards")) whenScreen("learnCards", () => { if (S.view === "learn" && openCard(v, { from: false })) render(); });
  if (!openCard(v, { from: false })) S.view = "learn";
});
registerAction("adback", () => {
  const b = BACK; if (!b) return; BACK = null;
  Object.assign(S.learn, { open: b.open, card: b.card, picked: b.picked, tr: b.tr });
  S.prac.on = b.prac; S.view = b.view;
  save(); render(); $("#view").scrollTop = 0; setHash(b.view); focusView();
});
onBeforeRender(() => { if (BACK && (S.view !== "learn" || S.learn.open !== BACK.n)) BACK = null; }, 16);
onAfterRender(() => {
  if (!BACK || S.view !== "learn" || S.learn.open !== BACK.n || $("#ad-back")) return;
  const row = $("#view .row"); if (row) row.insertAdjacentHTML("afterend", `<button class="btn ghost" id="ad-back" data-act="adback">${t("adaptive.back")}</button>`);
});

/* ---------- Choosing practice and daily questions ---------- */
const level = (id) => (QTAG[id] && QTAG[id].level) || 2;
function cand(id) {
  const it = S.review[id];
  return { ref: "q:" + id, id, skill: skOfQ(id), level: level(id), due: !!(it && it.due <= today() && it.last !== today()), right: !!S.qr[id] };
}
function pick(kind, o) {
  const m = model(); if (!m) return null;
  if (kind === "practice") { const c = M.pick(o.map((q) => cand(q.id)), m, today()); return c ? o.find((q) => q.id === c.id) : null; }
  if (kind === "daily") { const ids = o.due.length ? o.due : o.ids, c = M.pick(ids.map(cand), m, today(), o.r); return c ? c.id : null; }
  return null;
}
/* Questions about one skill, for "Practise my weakest skill": the bank (as practice uses it) and the lessons' check
   questions, which have the only toilet questions. */
export function skillQuestions(skill) {
  const ids = Object.keys(QTAG).filter((id) => qOf(id) && skOfQ(id) === skill && (!/^[a-z]/.test(id) || !qOf(id).n || qOf(id).n === S.nation));
  return ids;
}
export function practiceSet(skill, n = 5) {
  const m = model();
  return M.rank(skillQuestions(skill).map(cand), m, today()).slice(0, n).map((c) => c.id);
}

registerLearning({ note, why, pick });

/* ---------- The simulation: its choices as evidence, and a suggested difficulty ---------- */
simLoaded.then((ok) => {
  if (!ok) return;
  Promise.all([import("../simui/play.js"), import("../simui/store.js")]).then(([play, store]) => {
    play.onAct((action, r) => {
      const m = store.sim(); if (!m || !r || !r.ok) return;
      let ref = null, right = null;
      if (action.type === "decide") { const d = m.s.decisions[m.s.decisions.length - 1]; if (d && r.lesson && !d.auto) { ref = "sim:" + r.lesson; right = d.grade === "best" || d.grade === "good" ? true : d.grade === "poor" || d.grade === "harmful" ? false : null; } }
      else if (action.type === "tellOff" || action.type === "pushAway") { ref = "sim:L8-rewards"; right = false; }
      if (!ref || right == null) return;
      const L = model(), key = (S.sim && S.sim.seed) + ":" + m.s.t + ":" + action.type + ":" + (action.option || action.id || "");
      if (!L || L.simSeen.includes(key)) return;
      L.simSeen = L.simSeen.concat(key).slice(-200);
      note(ref, right); save();
    });
  });
});
export function simSuggestionNow() {
  const m = model(), st = S.sim;
  return M.simSuggestion(m, { finishedQuick: !!(st && st.result && st.result.mode !== "live") });
}
onAfterRender(() => {
  if (S.view !== "trial" || $("#ad-simsug")) return;
  const h = $("#sim-mode-h"); if (!h) return;
  const s = simSuggestionNow(), name = { gentle: t("sim.ui.diff.gentle"), realistic: t("sim.ui.diff.realistic"), live: t("sim.ui.mode_live") }[s.id];
  h.closest(".card").insertAdjacentHTML("beforebegin", `<div class="card ad-sug" id="ad-simsug"><h3>${esc(t("adaptive.sim_suggest", { mode: name }))}</h3><p class="small">${esc(t("adaptive.sim_why." + s.why))}</p><p class="small">${esc(t("adaptive.sim_choice"))}</p></div>`);
});

export { M, QTAG, CARDS };
