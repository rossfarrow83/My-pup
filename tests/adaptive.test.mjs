/* The adaptive learner model (www/js/app/features/adaptive/model.js) and the mistake -> lesson card mapping.
   1. BKT steps, weights, bands, levels, item choice, seeding from old progress, cleaning a saved model, the
      simulation's difficulty suggestion.
   2. Every question (theory bank and lesson checks, puppy and kitten), game item, hazard, reading clip and kitten game
      step names a card that exists in its course's lessons, with a level of 1 to 3; every lesson tag the simulation
      uses (events.json, debrief.js) and every coaching step (hints.js) maps to a card. A new question or simulation
      moment without a card fails here.
   Run with: node --test tests/adaptive.test.mjs */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const WWW = path.join(REPO, "www"), EN = path.join(WWW, "content/en");
const M = await import(pathToFileURL(path.join(WWW, "js/app/features/adaptive/model.js")).href);
const MAP = await import(pathToFileURL(path.join(WWW, "js/app/features/adaptive/map.js")).href);
const json = (f) => JSON.parse(fs.readFileSync(path.join(EN, f), "utf8"));
const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} is not ${b}`);
const ev = (o) => Object.assign({ ref: "q:x", skill: "toilet", card: "l5-c3", level: 2, src: "question", right: true }, o);

/* ---------- 1. The model ---------- */
test("one BKT step matches the formula, with the documented parameters", () => {
  const P = M.PARAMS, p = P.prior, g = P.guess[2], s = P.slip[2];
  const post = (p * (1 - s)) / (p * (1 - s) + (1 - p) * g);
  near(M.posterior(p, true, 2), post);
  near(M.step(p, true, 2, "question"), post + (1 - post) * P.learn);
  const postW = (p * s) / (p * s + (1 - p) * (1 - g));
  near(M.step(p, false, 2, "question"), postW + (1 - postW) * P.learn);
});

test("right answers raise the estimate, wrong ones lower it, and it stays between 0 and 1", () => {
  let p = M.PARAMS.prior;
  for (let i = 0; i < 40; i++) { const q = M.step(p, true, 2); assert.ok(q > p || q >= 0.998); p = q; }
  assert.ok(p > 0.95 && p < 1);
  /* wrong answers pull it down towards a floor set by the learning chance (never 0: each explanation teaches a bit) */
  for (let i = 0; i < 40; i++) { const q = M.step(p, false, 2); assert.ok(q <= p + 1e-12); p = q; }
  assert.ok(p > 0.05 && p < 0.2);
});

test("a hard item right counts for more than an easy one; games and the simulation count for less than questions", () => {
  const p = 0.4;
  assert.ok(M.step(p, true, 3) > M.step(p, true, 1));
  assert.ok(M.step(p, true, 2, "question") > M.step(p, true, 2, "game"));
  assert.ok(M.step(p, true, 2, "game") > M.step(p, true, 2, "sim"));
  assert.ok(M.step(p, false, 2, "question") < M.step(p, false, 2, "sim"));
});

test("update keeps per skill, per card and per item counts; mastery says unknown until there is enough evidence", () => {
  const m = M.emptyModel("2026-12-12");
  M.update(m, ev({ right: true }), "2026-12-12");
  M.update(m, ev({ right: false, ref: "q:y" }), "2026-12-12");
  assert.equal(m.sk.toilet.n, 2); assert.equal(m.sk.toilet.r, 1);
  assert.equal(m.cards["l5-c3"].n, 2); assert.equal(m.cards["l5-c3"].s, "toilet");
  assert.deepEqual(m.items["q:x"], { n: 1, r: 1, t: "2026-12-12", last: true });
  assert.equal(M.mastery(m, "toilet").band, "unknown");
  M.update(m, ev({ ref: "q:z" }), "2026-12-12");
  assert.notEqual(M.mastery(m, "toilet").band, "unknown");
  assert.equal(M.mastery(m, "law").n, 0); near(M.mastery(m, "law").p, M.PARAMS.prior);
  assert.equal(M.readAgain(m, "toilet"), "l5-c3");
  assert.equal(M.readAgain(m, "law"), null);
});

test("bands and the item level that suits each estimate", () => {
  assert.deepEqual([0.1, 0.5, 0.8, 0.95].map((p) => M.bandOf(p)), ["starting", "growing", "solid", "strong"]);
  assert.deepEqual([0.1, 0.5, 0.8].map((p) => M.targetLevel(p)), [1, 2, 3]);
});

test("choosing: due reviews first, then weak skills, then items near the person's level; no repeats in a day", () => {
  const m = M.emptyModel(), day = "2026-12-12";
  for (let i = 0; i < 6; i++) M.update(m, ev({ skill: "law", ref: "q:l" + i, right: true }), "");
  for (let i = 0; i < 6; i++) M.update(m, ev({ skill: "health", ref: "q:h" + i, right: false }), "");
  const c = (o) => Object.assign({ ref: "q:" + o.id, level: 2, due: false, right: false }, o);
  const fixed = () => 0.5;
  assert.deepEqual(M.weakest(m, ["law", "health", "sleep"]), ["health", "sleep", "law"], "weakest first; no evidence counts at the prior");
  assert.equal(M.pick([c({ id: "a", skill: "health" }), c({ id: "b", skill: "law", due: true })], m, day, fixed).id, "b", "a due review comes first");
  assert.equal(M.pick([c({ id: "a", skill: "law" }), c({ id: "b", skill: "health" })], m, day, fixed).id, "b", "the weak skill comes first");
  /* health is weak (starting): easy items suit it best */
  assert.equal(M.pick([c({ id: "hard", skill: "health", level: 3 }), c({ id: "easy", skill: "health", level: 1 })], m, day, fixed).id, "easy");
  /* law is strong: harder items suit it */
  assert.equal(M.pick([c({ id: "easy", skill: "law", level: 1 }), c({ id: "hard", skill: "law", level: 3 })], m, day, fixed).id, "hard");
  M.update(m, ev({ skill: "health", ref: "q:easy" }), day);
  assert.equal(M.pick([c({ id: "easy", skill: "health", level: 1 }), c({ id: "other", skill: "health", level: 1 })], m, day, fixed).id, "other", "not the one answered today");
  assert.equal(M.pick([], m, day), null);
});

test("seeding from old progress is deterministic and wrong-then-right", () => {
  const evs = [ev({ ref: "q:a", right: false }), ev({ ref: "q:a", right: true }), ev({ ref: "q:b", skill: "law", card: "l4-c2" })];
  const a = M.seed(evs, "2026-12-12"), b = M.seed(evs, "2026-12-12");
  assert.deepEqual(a, b);
  assert.equal(a.seeded, 3);
  assert.equal(a.items["q:a"].last, true);
  assert.equal(a.items["q:a"].t, "", "seeded evidence is not counted as answered today");
  assert.equal(M.seed([], "2026-12-12").seeded, 0);
});

test("a saved model is cleaned: junk dropped, good values kept", () => {
  assert.equal(M.cleanModel(null), null);
  assert.equal(M.cleanModel({ v: 2 }), null);
  const m = M.cleanModel({ v: 1, since: "x", sk: { toilet: { p: 0.5, n: 2, r: 1, t: "d" }, bad: { p: 7, n: 1, r: 1 } }, cards: { "l5-c3": { p: 0.4, n: 1, r: 0, s: "toilet" }, x: { p: 0.4, n: 1, r: 0, s: "nope" } }, items: { "q:a": { n: 1, r: 1, last: true }, z: "no" }, simSeen: ["a", 3], __proto__: { polluted: true } });
  assert.deepEqual(Object.keys(m.sk), ["toilet"]);
  assert.equal(m.cards["l5-c3"].s, "toilet"); assert.equal(m.cards.x.s, undefined);
  assert.deepEqual(Object.keys(m.items), ["q:a"]);
  assert.deepEqual(m.simSeen, ["a"]);
});

test("the simulation's difficulty is a suggestion from the skills it tests", () => {
  const m = M.emptyModel();
  assert.equal(M.simSuggestion(m).id, "gentle");
  const add = (skill, right, n) => { for (let i = 0; i < n; i++) M.update(m, ev({ skill, ref: skill + i, right }), ""); };
  add("toilet", true, 2); add("toilet", false, 2); add("feeding", true, 3);
  assert.equal(M.simSuggestion(m).id, "gentle", "toilet is still just starting");
  add("toilet", true, 6);
  assert.equal(M.simSuggestion(m).id, "realistic");
  add("toilet", true, 10); add("feeding", true, 10);
  assert.equal(M.simSuggestion(m).id, "realistic", "real-life only after a quick trial");
  assert.equal(M.simSuggestion(m, { finishedQuick: true }).id, "live");
});

/* ---------- 2. Every mistake has a card ---------- */
const deckIds = (file) => new Set(json(file).items.flatMap((l) => l.cards.map((c) => c.id).concat(l.eyes.id)));
const COURSES = [
  { lessons: "lessons.json", files: ["question-bank.json", "check-questions.json", "game-food.json", "game-advert.json", "game-walk.json", "hazards.json", "reading-clips.json"] },
  { lessons: "cat-lessons.json", files: ["cat-question-bank.json", "cat-check-questions.json", "cat-game-food.json", "cat-game-advert.json", "cat-hazards.json", "cat-reading-clips.json"] }
];

test("every question, game item, hazard and reading clip names a card in its course, with a level of 1 to 3", () => {
  let n = 0;
  for (const c of COURSES) {
    const ids = deckIds(c.lessons), bad = [];
    for (const f of c.files) for (const it of json(f).items) { n++; if (!ids.has(it.card)) bad.push(f + "#" + it.id + " card " + it.card); if (![1, 2, 3].includes(it.level)) bad.push(f + "#" + it.id + " level " + it.level); }
    assert.deepEqual(bad, [], "items without a card that exists, or without a level");
  }
  const kg = deckIds("cat-lessons.json"), bad = [];
  for (const g of json("cat-games.json").items) for (const s of g.steps) { n++; if (!kg.has(s.card) || ![1, 2, 3].includes(s.level)) bad.push(g.id + ":" + s.id); }
  assert.deepEqual(bad, [], "kitten game steps without a card or level");
  /* The training games' second set (games2 flag): each step and Spot the signals scene, as "train:<game>:<id>". */
  const pg = deckIds("lessons.json"), bad2 = [];
  for (const g of json("games2.json").items) for (const s of g.steps || g.scenes) { n++; if (!pg.has(s.card) || ![1, 2, 3].includes(s.level)) bad2.push(g.id + ":" + s.id); }
  assert.deepEqual(bad2, [], "games2 steps and scenes without a puppy lesson card or level");
  assert.ok(n > 200, n + " items checked");
});

test("every lesson card has a level", () => {
  for (const f of ["lessons.json", "cat-lessons.json"]) for (const l of json(f).items) for (const c of l.cards.concat(l.eyes)) assert.ok([1, 2, 3].includes(c.level), f + " " + c.id);
});

test("every simulation lesson tag, coaching step and game in the map points at a puppy lesson card", () => {
  const ids = deckIds("lessons.json");
  const ev = JSON.parse(fs.readFileSync(path.join(EN, "sim/events.json"), "utf8"));
  const tags = new Set(Object.keys(ev.lessonMap || {}));
  const walk = (o) => { if (Array.isArray(o)) o.forEach(walk); else if (o && typeof o === "object") { if (typeof o.lesson === "string") tags.add(o.lesson); Object.values(o).forEach(walk); } };
  walk(ev);
  /* every sim content file, in case a new one carries lesson tags too */
  for (const f of fs.readdirSync(path.join(EN, "sim"))) walk(JSON.parse(fs.readFileSync(path.join(EN, "sim", f), "utf8")));
  const ui = (f) => fs.readFileSync(path.join(WWW, "js/app/features/simui", f), "utf8");
  for (const m of ui("debrief.js").matchAll(/"(L\d+-[\w-]+)"/g)) tags.add(m[1]);
  const missing = [...tags].filter((tg) => !MAP.SIM_TAGS[tg] || !ids.has(MAP.SIM_TAGS[tg].card));
  assert.deepEqual(missing, [], "simulation lesson tags without a card in features/adaptive/map.js");
  assert.ok(tags.size >= 18, tags.size + " tags");
  const coach = [...ui("hints.js").matchAll(/\{ id: "(\w+)", when:/g)].map((m) => m[1]);
  assert.ok(coach.length >= 9);
  assert.deepEqual(coach.filter((id) => !MAP.SIM_TAGS[MAP.COACH_TAGS[id]]), [], "coaching steps without a card");
  for (const g of Object.values(MAP.GAME_CARDS)) assert.ok(ids.has(g.card));
  for (const v of Object.values(MAP.SIM_TAGS)) { assert.ok(M.SKILL_IDS.includes(v.skill)); assert.ok([1, 2, 3].includes(v.level)); }
});

test("lessonOfCard reads deck card ids", () => {
  assert.equal(MAP.lessonOfCard("l5-c3"), 5); assert.equal(MAP.lessonOfCard("l10-eyes"), 10);
  assert.equal(MAP.lessonOfCard("l5-try"), 0); assert.equal(MAP.lessonOfCard(""), 0);
});

test("every seasonal quick-check question and tip card (seasons.json) names a card in its course; the map matches", () => {
  const dog = deckIds("lessons.json"), cat = deckIds("cat-lessons.json"), bad = [];
  const S = json("seasons.json");
  const tags = (x) => ({ dog: x.only === "cat" ? null : { card: x.card, level: x.level }, cat: x.only === "dog" ? null : x.only === "cat" ? { card: x.card, level: x.level } : x.kitten && { card: x.kitten.card, level: x.kitten.level } });
  let n = 0;
  for (const e of S.items) {
    for (const q of e.questions) {
      n++;
      const want = tags(q), have = MAP.SEASON_TAGS[q.id] || {};
      for (const sp of ["dog", "cat"]) {
        const w = want[sp];
        if (!w) { if (have[sp]) bad.push(q.id + " " + sp + " is mapped but not in that course"); continue; }
        if (!(sp === "dog" ? dog : cat).has(w.card) || ![1, 2, 3].includes(w.level)) bad.push(q.id + " " + sp + " card " + w.card + " level " + w.level);
        if (!have[sp] || have[sp].card !== w.card || have[sp].level !== w.level) bad.push(q.id + " " + sp + ": map.js SEASON_TAGS does not match seasons.json");
      }
    }
    for (const c of e.cards) {
      n++;
      if (c.only !== "cat" && !dog.has(c.card)) bad.push(c.id + " dog card " + c.card);
      if (c.only === "cat" && !cat.has(c.card)) bad.push(c.id + " cat card " + c.card);
      if (!c.only && !(c.kitten && cat.has(c.kitten.card))) bad.push(c.id + " kitten card " + (c.kitten && c.kitten.card));
    }
  }
  for (const id of Object.keys(MAP.SEASON_TAGS)) if (!S.items.some((e) => e.questions.some((q) => q.id === id))) bad.push(id + " is in SEASON_TAGS but not in seasons.json");
  assert.deepEqual(bad, [], "seasonal items without a card that exists, or a map out of step");
  assert.ok(n >= 25, n + " seasonal items checked");
});
