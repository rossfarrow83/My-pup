/* The Learn tab and the twelve lessons. */
import { onContent, plain } from "../../core/content.js";
import { t } from "../../core/i18n.js";
import { onAfterRender, registerClick, registerRoadItem, registerView } from "../../core/registry.js";
import { render, setHash } from "../../core/router.js";
import { S, save } from "../../core/state.js";
import { $, esc, focusView } from "../../core/ui.js";
import { vAd } from "../games/advert.js";
import { SNACKS, vSnack } from "../games/food.js";
import { jur } from "../places.js";
import { LSK, SK_NAMES } from "../skills.js";
import { pool } from "../test/theory.js";
import { deck, openLesson, vDeck } from "./cards.js";
import { listenHtml } from "./media.js";
import { reviewCardHtml, vReview } from "./review.js";

/* Lesson titles, by number (from 1), and each lesson's idea cards and check questions. */
export const MODULES = [];
export const LESSONS = {};
onContent("lessons", (c) => {
  c.items.forEach((l) => {
    MODULES[l.n - 1] = l.title; LESSONS[l.n] = { cards: l.cards.map((x) => [x.title, x.text]), quiz: [] };
    registerRoadItem("l" + l.n, { title: t("learn.road_item_lesson", { t: l.title }), done: () => !!S.learn.done[l.n], attrs: `data-lesson="${l.n}"` });
  });
});
onContent("check-questions", (c) => { c.items.forEach((q) => { const o = plain(q); delete o.id; delete o.lesson; LESSONS[q.lesson].quiz.push(o); }); });
export const lessonsDone = () => MODULES.filter((m, i) => S.learn.done[i + 1]).length;
export function vLearn() {
  const L = S.learn;
  if (L.open === "ad") return vAd();
  if (L.open === "snack") return vSnack();
  if (L.open === "review") return vReview();
  if (L.open && LESSONS[L.open]) { if (!L.tr || L.tr.n !== L.open) openLesson(); return vDeck(L.open); }
  const done = lessonsDone();
  const adCard = `<div class="card"><div class="row"><div class="step-n" style="font-size:20px">★</div><div class="grow"><h3>${t("learn.lessons.exercise_spot_the_dodgy_advert")}</h3><p class="small">${t("learn.lessons.find_the_warning_signs_in")}</p></div>${S.ad.done ? `<span class="chip good">${t("learn.lessons.done")}</span>` : ""}</div><button class="btn ${S.ad.done ? "ghost" : ""}" data-lesson="ad">${S.ad.done ? t("learn.lessons.review") : t("learn.lessons.start")}</button></div>`;
  const snackCard = `<div class="card"><div class="row"><div class="step-n" style="font-size:20px">★</div><div class="grow"><h3>${t("learn.lessons.game_safe_to_eat")}</h3><p class="small">${t("learn.lessons.sort_ten_foods_by_tapping", { v1: S.snack.best ? t("learn.lessons.best_of", { best: S.snack.best, length: SNACKS.length }) : "" })}</p></div>${S.snack.done ? `<span class="chip good">${t("learn.lessons.done")}</span>` : ""}</div><button class="btn ${S.snack.done ? "ghost" : ""}" data-lesson="snack">${S.snack.done ? t("learn.lessons.play_again") : t("learn.lessons.start")}</button></div>`;
  const J = jur(), rulesCard = `<div class="card"><div class="row"><h3 class="grow">${t("learn.lessons.rules_where_you_live", { name: esc(J.name) })}</h3><button class="btn ghost" data-stop="7">${t("learn.lessons.change")}</button></div><ul class="rules">${J.rules.map(([tt, ok]) => `<li><span class="chip ${ok ? "good" : ""}">${ok ? t("learn.lessons.checked") : t("learn.lessons.to_check")}</span> ${esc(tt)}</li>`).join("")}</ul><p class="small">${t("learn.lessons.from_the_prototype_research_december")}</p></div>`;
  const pracCard = `<div class="card"><div class="row"><div class="grow"><h3>${t("learn.lessons.practice_questions")}</h3><p class="small">${t("learn.lessons.every_test_question_is_public")}</p></div><span class="chip ${pool().filter((x) => S.prac.right[x.id]).length ? "good" : ""}">${t("learn.lessons.of", { length: pool().filter((x) => S.prac.right[x.id]).length, length2: pool().length })}</span></div><button class="btn ghost" data-act="pracgo">${t("learn.lessons.practise")}</button></div>`;
  return `<h1 class="h2">${t("learn.lessons.learn")}</h1><p class="lede">${t("learn.lessons.twelve_short_lessons_of_about")}</p>${reviewCardHtml()}
    <div class="progress" role="img" aria-label="${t("learn.lessons.of_12_lessons_done", { done })}"><i style="width:${Math.round(100 * done / 12)}%"></i></div>
    <div class="stack">${MODULES.map((m, i) => { const n = i + 1, d = S.learn.done[n]; return `<div class="card"><div class="row"><div class="step-n" style="font-size:20px">${n}</div><div class="grow"><h3>${esc(m)}</h3><p class="small">${t("learn.lessons.cards", { v1: esc(SK_NAMES[LSK[n]]), count: deck(n).length })}</p></div>${d ? `<span class="chip good">${t("learn.lessons.done")}</span>` : ""}</div><button class="btn ${d ? "ghost" : ""}" data-lesson="${n}">${d ? t("learn.lessons.review") : t("learn.lessons.start")}</button></div>${n === 3 ? adCard : n === 6 ? snackCard : ""}`; }).join("")}</div>
    ${pracCard}${rulesCard}<div id="ask-box"></div>${listenHtml()}
    <p class="note">${t("learn.lessons.draft_content_a_vet_and")}</p>`;
}
registerClick((d) => d.lesson, (d, b, e) => {
  if (d.lesson === "snack") S.snack.order = null; S.learn = Object.assign(S.learn, { open: d.lesson === "ad" || d.lesson === "snack" ? d.lesson : +d.lesson, card: 0, qi: 0, picked: null }); openLesson(); S.view = "learn"; S.prac.on = false; save(); render(); $("#view").scrollTop = 0; setHash("learn"); focusView(); return;
}, 270);
registerView("learn", vLearn, { tab: "learn" });
/* The AI question box (www/js/ask.js) mounts itself in the Learn view, or the box is removed. */
onAfterRender(() => { const askBox = $("#ask-box"); if (askBox && !(window.TRAsk && TRAsk.mount(askBox, { nation: S.nation }))) askBox.remove(); }, 10);
