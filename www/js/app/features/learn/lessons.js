/* The Learn tab and the twelve lessons. */
import { onContent, plain } from "../../core/content.js";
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
    registerRoadItem("l" + l.n, { title: "Lesson: " + l.title, done: () => !!S.learn.done[l.n], attrs: `data-lesson="${l.n}"` });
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
  const adCard = `<div class="card"><div class="row"><div class="step-n" style="font-size:20px">★</div><div class="grow"><h3>Exercise: spot the dodgy advert</h3><p class="small">Find the warning signs in a puppy advert.</p></div>${S.ad.done ? `<span class="chip good">Done</span>` : ""}</div><button class="btn ${S.ad.done ? "ghost" : ""}" data-lesson="ad">${S.ad.done ? "Review" : "Start"}</button></div>`;
  const snackCard = `<div class="card"><div class="row"><div class="step-n" style="font-size:20px">★</div><div class="grow"><h3>Game: safe to eat?</h3><p class="small">Sort ten foods, by tapping or swiping.${S.snack.best ? " Best: " + S.snack.best + " of " + SNACKS.length + "." : ""}</p></div>${S.snack.done ? `<span class="chip good">Done</span>` : ""}</div><button class="btn ${S.snack.done ? "ghost" : ""}" data-lesson="snack">${S.snack.done ? "Play again" : "Start"}</button></div>`;
  const J = jur(), rulesCard = `<div class="card"><div class="row"><h3 class="grow">Rules where you live: ${esc(J.name)}</h3><button class="btn ghost" data-stop="7">Change</button></div><ul class="rules">${J.rules.map(([t, ok]) => `<li><span class="chip ${ok ? "good" : ""}">${ok ? "Checked" : "To check"}</span> ${esc(t)}</li>`).join("")}</ul><p class="small">From the prototype research, December 2026. Laws change: the full version shows who checked each rule and when.</p></div>`;
  const pracCard = `<div class="card"><div class="row"><div class="grow"><h3>Practice questions</h3><p class="small">Every test question is public, with the answer explained. Practice does not count towards your result.</p></div><span class="chip ${pool().filter((x) => S.prac.right[x.id]).length ? "good" : ""}">${pool().filter((x) => S.prac.right[x.id]).length} of ${pool().length}</span></div><button class="btn ghost" data-act="pracgo">Practise</button></div>`;
  return `<h2>Learn</h2><p class="lede">Twelve short lessons of about 90 seconds each: a few cards, something to try, and one question.</p>${reviewCardHtml()}
    <div class="progress" role="img" aria-label="${done} of 12 lessons done"><i style="width:${Math.round(100 * done / 12)}%"></i></div>
    <div class="stack">${MODULES.map((m, i) => { const n = i + 1, d = S.learn.done[n]; return `<div class="card"><div class="row"><div class="step-n" style="font-size:20px">${n}</div><div class="grow"><h3>${esc(m)}</h3><p class="small">${esc(SK_NAMES[LSK[n]])} · ${deck(n).length} cards</p></div>${d ? `<span class="chip good">Done</span>` : ""}</div><button class="btn ${d ? "ghost" : ""}" data-lesson="${n}">${d ? "Review" : "Start"}</button></div>${n === 3 ? adCard : n === 6 ? snackCard : ""}`; }).join("")}</div>
    ${pracCard}${rulesCard}<div id="ask-box"></div>${listenHtml()}
    <p class="note">Draft content. A vet and a clinical animal behaviourist would review every card before launch.</p>`;
}
registerClick((d) => d.lesson, (d, b, e) => {
  if (d.lesson === "snack") S.snack.order = null; S.learn = Object.assign(S.learn, { open: d.lesson === "ad" || d.lesson === "snack" ? d.lesson : +d.lesson, card: 0, qi: 0, picked: null }); openLesson(); S.view = "learn"; S.prac.on = false; save(); render(); $("#view").scrollTop = 0; setHash("learn"); focusView(); return;
}, 270);
registerView("learn", vLearn, { tab: "learn" });
/* The AI question box (www/js/ask.js) mounts itself in the Learn view, or the box is removed. */
onAfterRender(() => { const askBox = $("#ask-box"); if (askBox && !(window.TRAsk && TRAsk.mount(askBox, { nation: S.nation }))) askBox.remove(); }, 10);
