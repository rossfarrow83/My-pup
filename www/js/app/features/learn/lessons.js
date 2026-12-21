/* The twelve lessons: their titles, idea cards and check questions (content/en/lessons.json, check-questions.json),
   and their tick-boxes on the road. The Learn tab itself is learn/view.js, one of the course's screens, which load after
   the Road (main.js); this stays up front because the Road, Puppy remembers and the daily question read it. */
import { onContent, plain } from "../../core/content.js";
import { t } from "../../core/i18n.js";
import { registerRoadItem } from "../../core/registry.js";
import { S } from "../../core/state.js";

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
