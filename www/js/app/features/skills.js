/* Six skills, each bronze, silver and gold from lessons, games, the trial and right answers. */
import { S } from "../core/state.js";
import { esc } from "../core/ui.js";
import { qRight } from "./learn/review.js";

/* Skill areas. Lesson check questions and question-bank questions are tagged so wrong answers can come back. */
export const LSK = { 1: "play", 2: "health", 3: "law", 4: "law", 5: "toilet", 6: "feeding", 7: "health", 8: "play", 9: "health", 10: "play", 11: "health", 12: "health" };
export const QSK = { h1: "feeding", h2: "feeding", h4: "feeding", h3: "health", h5: "health", h6: "health", h7: "health", h8: "health", b1: "health", b4: "health", b5: "health", b7: "health", b2: "play", b3: "play", b6: "play", b8: "play" };
export const SK_NAMES = { toilet: "Toilet", feeding: "Feeding", sleep: "Sleep", play: "Play and training", health: "Health and safety", law: "Law" };
export const LEVELS = ["Not started", "Bronze", "Silver", "Gold"];
/* What earns each level: bronze at a third of the list, silver at two thirds, gold for all of it. Only understanding counts, never time spent. */
export const SKILLS = [
  { id: "toilet", ev: () => [["Lesson: Home and first weeks", !!S.learn.done[5]], ["Took your puppy out for its first wee", !!S.onboard.wee || S.best.toilets > 0], ["Answered a toilet question right", !!(S.qr["L5.0"] || S.qr["L5.1"])], ["Finished a trial with 6 or more toilet trips", S.best.toilets >= 6], ["Finished a trial with no more than one accident", S.best.acc != null && S.best.acc <= 1]] },
  { id: "feeding", ev: () => [["Lesson: Food and dangers", !!S.learn.done[6]], ["Played Safe to eat?", !!S.snack.done], ["Safe to eat?: 9 or more right", S.snack.best >= 9], ["3 food questions right", qRight("feeding") >= 3], ["Finished a trial with 6 or more meals given", S.best.feeds >= 6]] },
  { id: "sleep", ev: () => [["Lesson: Home and first weeks", !!S.learn.done[5]], ["Handled a night waking calmly in a trial", S.best.nightOk > 0], ["Finished a trial without leaving the puppy to cry", !!S.best.nightClean], ["Did the 2am trip in a live trial", !!S.best.nightLive]] },
  { id: "play", ev: () => [["Lesson: How your pet learns", !!S.learn.done[8]], ["Lesson: Daily life", !!S.learn.done[10]], ["Catch the sit: 2 or more on time", S.best.sit >= 2], ["A short walk: 5 or more calls right", S.best.walk >= 5], ["3 training and behaviour questions right", qRight("play") >= 3]] },
  { id: "health", ev: () => [["Lesson: Health basics", !!S.learn.done[7]], ["Lesson: Reading your pet", !!S.learn.done[9]], ["Lesson: When something is wrong", !!S.learn.done[11]], ["Passed Spot the hazards", !!S.test.hz.passed], ["Passed Reading your dog", !!S.test.rd.passed], ["4 health and safety questions right", qRight("health") >= 4]] },
  { id: "law", ev: () => [["Lesson: Getting your pet safely and legally", !!S.learn.done[3]], ["Lesson: The law and your duty of care", !!S.learn.done[4]], ["Found every warning sign in the dodgy advert", !!S.ad.best], ["Passed the theory questions", !!S.test.mc.passed], ["4 law and buying questions right", qRight("law") >= 4]] }
];
export function skillEv(sk) { return SKILLS.find((x) => x.id === sk).ev(); }
export function skillLevel(sk) {
  const ev = skillEv(sk), n = ev.length, k = ev.filter((x) => x[1]).length;
  return k >= n ? 3 : k >= Math.ceil((2 * n) / 3) ? 2 : k >= Math.ceil(n / 3) ? 1 : 0;
}
export function skillNeed(sk, lv) { const n = skillEv(sk).length; return [0, Math.ceil(n / 3), Math.ceil((2 * n) / 3), n][lv]; }
export const medal = (lv, big) => `<span class="medal l${lv} ${big ? "big" : ""}" aria-hidden="true">${["–", "B", "S", "G"][lv]}</span>`;
export function skillBoardHtml() {
  return `<div class="card" id="skills"><h3>Skill board</h3><p class="small">Bronze, silver and gold come from what you understand: lessons, games, the trial and right answers. Never from time spent. Tap a skill to see what counts.</p>
    <ul class="skills">${SKILLS.map((x) => { const ev = x.ev(), lv = skillLevel(x.id), k = ev.filter((e) => e[1]).length;
      return `<li><details><summary>${medal(lv)}<span class="grow"><b>${SK_NAMES[x.id]}</b><span class="small" style="display:block">${LEVELS[lv]} · ${k} of ${ev.length}</span></span></summary>
        <ul class="ev">${ev.map((e) => `<li class="${e[1] ? "got" : ""}"><span class="sr">${e[1] ? "Done: " : "Not yet: "}</span>${esc(e[0])}</li>`).join("")}</ul>
        <p class="small">${lv < 3 ? LEVELS[lv + 1] + " at " + skillNeed(x.id, lv + 1) + " of " + ev.length + "." : "Gold. Well done."}</p></details></li>`; }).join("")}</ul></div>`;
}
export function skillSumHtml() {
  return `<div class="card"><div class="row"><h3 class="grow">Skills</h3><button class="btn ghost" data-go="me" style="min-height:40px;padding:6px 12px">Skill board</button></div>
    <div class="skillsum">${SKILLS.map((x) => { const lv = skillLevel(x.id); return `<div>${medal(lv)}<span><b>${SK_NAMES[x.id]}</b><span class="small" style="display:block">${LEVELS[lv]}</span></span></div>`; }).join("")}</div></div>`;
}
