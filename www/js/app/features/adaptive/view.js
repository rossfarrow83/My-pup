/* "Your learning" (adaptive flag; docs/adaptive-learning.md): how sure we are about each skill, in plain words, what
   to practise next, and a one-tap "Practise my weakest skill" session. A card in Me leads here. */
import { midSentence, t } from "../../core/i18n.js";
import { onAfterRender, registerAction, registerClick, registerMeCard, registerView, whyLink } from "../../core/registry.js";
import { render } from "../../core/router.js";
import { S, save } from "../../core/state.js";
import { $, esc, focusView, fx, meHead } from "../../core/ui.js";
import { shuffle } from "../../core/util.js";
import { noteAnswer, qOf, reviewDue } from "../learn/review.js";
import { SKILLS, SK_NAMES } from "../skills.js";
import { cardTitle, model, practiceSet, skillQuestions } from "./index.js";
import { lessonOfCard } from "./map.js";
import * as M from "./model.js";
registerMeCard("ad-me", "progress");   /* which part of Me the card belongs to (meGroups flag; core/registry.js) */

const skillIds = () => SKILLS.map((x) => x.id);
const name = (id) => SK_NAMES[id] || id;
/* The skill to practise: the weakest one that has questions. */
export function weakestSkill() {
  const m = model(), withQs = skillIds().filter((id) => skillQuestions(id).length);
  return M.weakest(m, withQs)[0] || null;
}
const readBtn = (card) => { const n = lessonOfCard(card); return `<button class="btn ghost why-link" data-why="${esc(card)}">${esc(t("adaptive.read_again", { n, title: cardTitle(card) }))}</button>`; };

function skillHtml(id) {
  const k = M.mastery(model(), id), pct = Math.round(k.p * 100), card = M.readAgain(model(), id);
  const band = t("adaptive.band." + k.band), say = t("adaptive.say." + k.band, { skill: midSentence(name(id)) });
  const facts = k.n ? t("adaptive.answers", { count: k.n, right: k.right }) : t("adaptive.no_answers");
  return `<li class="card ad-skill" id="ad-sk-${id}"><h2 class="ad-h">${esc(name(id))}</h2><p><b>${esc(band)}.</b> ${esc(say)}</p>
    <div class="ad-bar" aria-hidden="true"><i style="width:${pct}%"></i></div>
    <p class="small">${esc(facts)}${k.n ? " " + esc(t("adaptive.next_level." + k.level)) : ""}</p>${card ? readBtn(card) : ""}</li>`;
}
export function vLearning() {
  const weak = weakestSkill(), due = reviewDue().length;
  const known = weak && M.mastery(model(), weak).band !== "unknown";
  const next = weak ? `<p>${esc(known ? t("adaptive.next_why", { skill: midSentence(name(weak)) }) : t("adaptive.next_why_unknown", { skill: midSentence(name(weak)) }))}</p><button class="btn" data-act="adpractise" data-skill="${weak}">${esc(t("adaptive.practise_weakest", { skill: name(weak) }))}</button>` : `<p>${esc(t("adaptive.next_none"))}</p>`;
  const rev = due ? `<p class="small">${esc(t("adaptive.due", { count: due }))}</p><button class="btn ghost" data-act="revgo">${t("learn.review.look_again")}</button>` : "";
  return `<h1 class="h2">${t("adaptive.title")}</h1><p class="lede">${t("adaptive.lede")}</p>
    <div class="card" id="ad-next"><h2 class="ad-h">${t("adaptive.next_title")}</h2>${next}${rev}</div>
    <ul class="ad-skills">${skillIds().map(skillHtml).join("")}</ul>
    <div class="card"><details><summary>${t("adaptive.how_title")}</summary><p class="small">${t("adaptive.how")}</p><p class="small">${t("adaptive.never")}</p><p class="small">${t("adaptive.privacy")}</p></details></div>
    <button class="btn ghost" data-go="me" data-me="ad-me">${t("adaptive.back_to_me")}</button>`;
}
registerView("learning", vLearning, { tab: "me" });

/* ---------- Practise my weakest skill: five questions, picked near the person's level ---------- */
let SES = null;
export const practiseSession = () => SES;
export function startSession(skill) {
  const ids = practiceSet(skill, 5);
  SES = { skill, ids, i: 0, picked: null, right: 0, o: ids.length ? shuffle(qOf(ids[0]).opts.map((x, k) => k)) : [] };
  S.view = "practise"; save(); render(); $("#view").scrollTop = 0; focusView();
}
export function vPractise() {
  const V = SES;
  if (!V || !V.ids.length) return `<h1 class="h2">${t("adaptive.practise_title")}</h1><p>${t("adaptive.next_none")}</p><button class="btn" data-go="learning">${t("adaptive.back_to_learning")}</button>`;
  const sk = name(V.skill);
  if (V.i >= V.ids.length) {
    const k = M.mastery(model(), V.skill);
    return `<h1 class="h2">${esc(t("adaptive.practise_skill", { skill: sk }))}</h1><div class="ok" role="status"><p><b>${esc(t("learn.review.of_right", { right: V.right, length: V.ids.length }))}</b> ${esc(t("adaptive.say." + k.band, { skill: midSentence(sk) }))}</p></div>
      <button class="btn" data-act="adpractise" data-skill="${V.skill}">${t("adaptive.again")}</button><button class="btn ghost" data-go="learning">${t("adaptive.back_to_learning")}</button>`;
  }
  const id = V.ids[V.i], q = qOf(id), wrong = V.picked != null && V.picked !== q.a;
  return `<div class="row"><h1 class="h2 grow">${esc(t("adaptive.practise_skill", { skill: sk }))}</h1><span class="chip">${t("learn.review.of", { v1: V.i + 1, length: V.ids.length })}</span></div><p class="small">${t("adaptive.picked_for_you")}</p>
    <div class="card"><h2 class="ad-h">${esc(q.q)}</h2><div class="stack">${V.o.map((oi) => `<button class="btn opt ${V.picked == null ? "" : oi === q.a ? "right" : oi === V.picked ? "wrong" : ""}" data-adq="${oi}" ${V.picked == null ? "" : "disabled"}>${esc(q.opts[oi])}${V.picked != null && oi === q.a ? t("learn.review.correct") : ""}</button>`).join("")}</div>
    ${V.picked == null ? "" : `<div class="${wrong ? "alert" : "ok"}" role="status"><p><b>${wrong ? t("learn.review.not_quite") : t("learn.review.correct_2")}</b> ${esc(q.why)}</p>${wrong ? whyLink("q:" + id) : ""}</div><button class="btn" data-act="adnext">${V.i + 1 < V.ids.length ? t("learn.review.next") : t("learn.review.finish")}</button>`}</div>
    <button class="btn ghost" data-go="learning">${t("adaptive.stop")}</button>`;
}
registerView("practise", vPractise, { tab: "me" });
registerAction("adpractise", (d) => startSession(d.skill || weakestSkill()));
registerClick((d) => d.adq != null, (d) => {
  const V = SES; if (!V || V.picked != null) return; const id = V.ids[V.i], q = qOf(id); if (!q) return;
  V.picked = +d.adq; const ok = V.picked === q.a; if (ok) V.right++;
  noteAnswer(id, ok); fx(ok ? "good" : "bad"); save(); render();
  const f = $("#view [role=status]"); if (f) { f.setAttribute("tabindex", "-1"); f.focus(); }
}, 290);
registerAction("adnext", () => {
  const V = SES; if (!V) return; V.i++; V.picked = null;
  if (V.i < V.ids.length) V.o = shuffle(qOf(V.ids[V.i]).opts.map((x, k) => k));
  save(); render(); $("#view").scrollTop = 0; focusView();
});

/* ---------- The card in Me ---------- */
function meCard() {
  const weak = weakestSkill(), k = weak && M.mastery(model(), weak);
  return `<div class="card" id="ad-me">${meHead(t("adaptive.title"))}<p class="small">${weak ? esc(t("adaptive.me_line", { skill: name(weak), band: midSentence(t("adaptive.band." + k.band)) })) : esc(t("adaptive.next_none"))}</p>
    ${weak ? `<button class="btn" data-act="adpractise" data-skill="${weak}">${esc(t("adaptive.practise_weakest", { skill: name(weak) }))}</button>` : ""}<button class="btn ghost" data-go="learning">${t("adaptive.see_learning")}</button></div>`;
}
onAfterRender(() => {
  if (S.view !== "me" || $("#ad-me")) return;
  const at = $("#skills"); if (at) at.insertAdjacentHTML("afterend", meCard());
});
