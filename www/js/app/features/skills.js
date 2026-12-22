/* Six skills, each bronze, silver and gold from lessons, games, the trial and right answers. */
import { onContent } from "../core/content.js";
import { t } from "../core/i18n.js";
import { SKILL_EXTRA, SKILL_SOURCES, onBoot, registerMeCard, registerSkillSource } from "../core/registry.js";
import { S } from "../core/state.js";
import { esc, meHead } from "../core/ui.js";
import { qRight } from "./learn/review.js";
registerMeCard("skills", "progress");   /* which part of Me the card belongs to (meGroups flag; core/registry.js) */

/* Skill areas. Lesson check questions and question-bank questions are tagged so wrong answers can come back. */
/* Skill tags: which skill a lesson (by number) or a bank question (by id) counts towards. From lessons.json and question-bank.json. */
export const LSK = {};
onContent("lessons", (c) => { c.items.forEach((l) => { LSK[l.n] = l.skill; }); });
export const QSK = {};
onContent("question-bank", (c) => { c.items.forEach((x) => { if (x.skill) QSK[x.id] = x.skill; }); });
export const SK_NAMES = {};
export const LEVELS = [];
export const LEVEL_IDS = [];
/* What earns each level: bronze at a third of the list, silver at two thirds, gold for all of it. Only understanding counts, never time spent. */
export const SKILLS = [];
onContent("skills", (c) => { LEVELS.push(...c.levels.map((x) => x.title)); LEVEL_IDS.push(...c.levels.map((x) => x.id)); for (const x of c.items) SK_NAMES[x.id] = x.name; SKILL_WORDS = c.items; });
let SKILL_WORDS = [];
/* What counts as evidence for each skill, by the evidence ids in content/en/skills.json. Other features add theirs
   with registerSkillSource(skill, id, fn) from their own module. */
const ev = (skill, list) => Object.entries(list).forEach(([id, fn]) => registerSkillSource(skill, id, fn));
ev("toilet", { "lesson-5": () => !!S.learn.done[5], "first-wee": () => !!S.onboard.wee || S.best.toilets > 0, "toilet-question": () => !!(S.qr["L5.0"] || S.qr["L5.1"]), "trial-6-toilets": () => S.best.toilets >= 6, "trial-few-accidents": () => S.best.acc != null && S.best.acc <= 1 });
ev("feeding", { "lesson-6": () => !!S.learn.done[6], "played-food": () => !!S.snack.done, "food-9-right": () => S.snack.best >= 9, "food-questions": () => qRight("feeding") >= 3, "trial-6-meals": () => S.best.feeds >= 6 });
ev("sleep", { "lesson-5": () => !!S.learn.done[5], "night-calm": () => S.best.nightOk > 0, "night-clean": () => !!S.best.nightClean, "night-live": () => !!S.best.nightLive });
ev("play", { "lesson-8": () => !!S.learn.done[8], "lesson-10": () => !!S.learn.done[10], "sit-2": () => S.best.sit >= 2, "walk-5": () => S.best.walk >= 5, "play-questions": () => qRight("play") >= 3 });
ev("health", { "lesson-7": () => !!S.learn.done[7], "lesson-9": () => !!S.learn.done[9], "lesson-11": () => !!S.learn.done[11], "hazards-passed": () => !!S.test.hz.passed, "reading-passed": () => !!S.test.rd.passed, "health-questions": () => qRight("health") >= 4 });
ev("law", { "lesson-3": () => !!S.learn.done[3], "lesson-4": () => !!S.learn.done[4], "advert-all": () => !!S.ad.best, "theory-passed": () => !!S.test.mc.passed, "law-questions": () => qRight("law") >= 4 });
/* Built once everything has registered: each skill's evidence, in content order, as [label, done]; then evidence
   other modules add with their own words (registerSkillSource opts.label), which may replace content items. */
onBoot(() => {
  for (const x of SKILL_WORDS) {
    const src = SKILL_SOURCES[x.id] || {}, extra = SKILL_EXTRA[x.id] || {};
    const gone = new Set(Object.values(extra).flatMap((o) => o.replaces || []));
    const items = x.evidence.filter((e) => src[e.id] && !gone.has(e.id)).map((e) => [() => e.label, src[e.id]]);
    for (const [id, o] of Object.entries(extra)) if (o.label && src[id]) items.push([o.label, src[id]]);
    /* replaced: evidence was taken away or added, so the count changed and a level reached is kept (below). */
    SKILLS.push({ id: x.id, replaced: gone.size > 0 || Object.values(extra).some((o) => o.label), ev: () => items.map(([label, fn]) => [label(), !!fn()]) });
  }
}, 5);
export function skillEv(sk) { return SKILLS.find((x) => x.id === sk).ev(); }
/* When evidence was replaced (the simulation, sim2) or added (the training games' second set, games2), a level already
   reached (S.skillLv, kept by progress.js) is never lost: someone who earned silver with the old trial's evidence keeps
   silver, and gold is not lost because two more games now count. */
export function skillLevel(sk) {
  const ev = skillEv(sk), n = ev.length, k = ev.filter((x) => x[1]).length;
  const lv = k >= n ? 3 : k >= Math.ceil((2 * n) / 3) ? 2 : k >= Math.ceil(n / 3) ? 1 : 0;
  return SKILLS.find((x) => x.id === sk).replaced ? Math.max(lv, (S.skillLv && S.skillLv[sk]) || 0) : lv;
}
export function skillNeed(sk, lv) { const n = skillEv(sk).length; return [0, Math.ceil(n / 3), Math.ceil((2 * n) / 3), n][lv]; }
/* Tricks still locked, each with what unlocks it ("Sit: bronze in Play and training"), set by puppy/tricks.js (or the
   kitten's, cats/room.js). The Puppy tab only says that tricks unlock as you learn; the detail is here. */
export const TRICKS_LOCKED = { list: () => [] };
const tricksLockedHtml = () => { const l = TRICKS_LOCKED.list(); return l.length ? `<p class="small" id="skills-tricks">${t("skills.tricks_to_unlock", { list: l.map(esc).join(" · ") })}</p>` : ""; };
export const medal = (lv, big) => `<span class="medal l${lv} ${big ? "big" : ""}" aria-hidden="true">${["–", "B", "S", "G"][lv]}</span>`;
export function skillBoardHtml() {
  return `<div class="card" id="skills">${meHead(t("skills.skill_board"))}<p class="small">${t("skills.bronze_silver_and_gold_come")}</p>
    <ul class="skills">${SKILLS.map((x) => { const ev = x.ev(), lv = skillLevel(x.id), k = ev.filter((e) => e[1]).length;
      return `<li><details><summary>${medal(lv)}<span class="grow"><b>${SK_NAMES[x.id]}</b><span class="small" style="display:block">${t("skills.of", { v1: LEVELS[lv], k, length: ev.length })}</span></span></summary>
        <ul class="ev">${ev.map((e) => `<li class="${e[1] ? "got" : ""}"><span class="sr">${e[1] ? t("skills.done") : t("skills.not_yet")}</span>${esc(e[0])}</li>`).join("")}</ul>
        <p class="small">${lv < 3 ? t("skills.at_of", { v1: LEVELS[lv + 1], v2: skillNeed(x.id, lv + 1), length: ev.length }) : t("skills.gold_well_done")}</p></details></li>`; }).join("")}</ul>${tricksLockedHtml()}</div>`;
}
export function skillSumHtml() {
  return `<div class="card"><div class="row"><h3 class="grow">${t("skills.skills")}</h3><button class="btn ghost" data-go="me" data-me="skills" style="min-height:44px;padding:6px 12px">${t("skills.skill_board")}</button></div>
    <div class="skillsum">${SKILLS.map((x) => { const lv = skillLevel(x.id); return `<div>${medal(lv)}<span><b>${SK_NAMES[x.id]}</b><span class="small" style="display:block">${LEVELS[lv]}</span></span></div>`; }).join("")}</div></div>`;
}
