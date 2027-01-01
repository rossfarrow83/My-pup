/* Seasons and weekly challenges (seasons flag, off by default; docs/seasons.md). Loaded by main.js with later(...) only
   when the flag is on: with it off nothing here is fetched, S.seasons is never made, and every screen is as before.

   - The weekly challenge: one of a small set (calendar.js WEEKLY_CHALLENGES), the same for everyone in a week, built from
     things already in the course. Progress is noticed by watching the progress those activities already save (the daily
     question, Safe to eat?, Spot the dodgy advert, the lessons' Try it, the practice room's fireworks scenario) and by
     the seasonal quick checks here: no existing code is changed. A finished challenge gives a sticker and adds a week to
     the challenge streak, which only ever grows: a missed week pauses it.
   - Seasonal events (fireworks, Christmas, summer heat): open in their windows on the learner's own date and place
     (calendar.js), each with draft tip cards and a three-question quick check (content/<locale>/seasons.json).
   - Rewards are stickers and one badge, nothing else: no points, no skill levels, no road or certificate changes.
   - S.seasons belongs to the person, not to one animal (features/cats/species.js keeps fields outside DEF() shared), so
     a kitten and a puppy course share one set of stickers; what is watched is kept per species.
   - TR.setSeasonDate("2026-11-05") (or TR.seasonDate = "...") sets the date for testing, kept for this tab;
     TR.setSeasonDate(null) goes back to the real date. TR.seasonsInfo() says what is on. */
import { addStrings, onContent, plain } from "../../core/content.js";
import { flag } from "../../core/flags.js";
import { t } from "../../core/i18n.js";
import { noteLearning, onBeforeRender, onBoot, registerBadge } from "../../core/registry.js";
import { render } from "../../core/router.js";
import { S, save } from "../../core/state.js";
import { toast } from "../../core/ui.js";
import { ymd } from "../../core/util.js";
import { catMode } from "../cats/species.js";
import { screenMod } from "../screens-ext.js";
import { simExpected, simLoaded } from "../simui/load.js";
import * as C from "./calendar.js";

addStrings("seasons");

/* ---------- Content ---------- */
const RAW = { events: [], challenges: [] };
onContent("seasons", (c) => { RAW.events = plain(c.items || []); RAW.challenges = plain(c.challenges || []); });
/* Lesson cards behind the daily question, so "Three daily questions" can link to today's lesson. */
const QCARD = {};
onContent("question-bank", (c) => { for (const x of c.items) if (x.card) QCARD[x.id] = x.card; });

export const SPECIES = catMode ? "cat" : "dog";
/* An item as this course sees it: null if it is for the other course; the kitten wording over the puppy's. */
export function forCourse(x) {
  if (!x || (x.only && x.only !== SPECIES)) return null;
  const o = Object.assign({}, x, SPECIES === "cat" && x.kitten ? x.kitten : {});
  delete o.kitten;
  return o;
}
export const eventOf = (id) => { const e = RAW.events.find((x) => x.id === id); if (!e) return null; const o = forCourse(e); o.cards = e.cards.map(forCourse).filter(Boolean); o.questions = e.questions.map(forCourse).filter(Boolean); return o; };
export const challengeOf = (id) => forCourse(RAW.challenges.find((x) => x.id === id));
const lessonOfCard = (card) => { const m = /^l(\d+)-/.exec(card || ""); return m ? +m[1] : 0; };

/* ---------- The date (and the test hook) ---------- */
const DATE_KEY = "trialrun.seasons.date";
let DEBUG_DATE = (() => { try { const v = sessionStorage.getItem(DATE_KEY); return C.validYmd(v) ? v : null; } catch (e) { return null; } })();
export function seasonDate() { return DEBUG_DATE || ymd(new Date()); }
export function setSeasonDate(v) {
  DEBUG_DATE = C.validYmd(v) ? v : null;
  try { if (DEBUG_DATE) sessionStorage.setItem(DATE_KEY, DEBUG_DATE); else sessionStorage.removeItem(DATE_KEY); } catch (e) { /* this tab only */ }
  console.info("Pawprentice: seasons date " + (DEBUG_DATE ? "set to " + DEBUG_DATE + " for this tab" : "back to the real date"));
  if (S && window.TR && window.TR.ready === true) render();
  return seasonDate();
}

/* ---------- What is on ---------- */
/* Events switched on: the seasonEvents flag (the remote switches can narrow it to switch one off). */
export const EVENTS_ON = (() => { const v = flag("seasonEvents"); return Array.isArray(v) ? C.SEASON_EVENTS.filter((e) => v.includes(e)) : C.SEASON_EVENTS.slice(); })();
export const seasonPlace = () => ({ nation: S ? S.nation : "eng", locale: S ? S.locale : "en" });
export const activeEvents = () => C.activeEvents(seasonDate(), seasonPlace(), EVENTS_ON);
export const thisWeek = () => C.weekNo(seasonDate());
export const weekChallenge = () => C.challengeFor(thisWeek());
export function seasonsInfo() {
  const d = seasonDate();
  return { date: d, debug: !!DEBUG_DATE, week: C.isoWeek(d), challenge: weekChallenge(), events: activeEvents(), eventsOn: EVENTS_ON.slice(), course: SPECIES };
}

/* ---------- Saved state: S.seasons ----------
   { v: 1, wk: { no, daily: [dates], tries: [lessons], food, advert, scenario, quick: [events] } (this week's progress),
     done: { <week>: <challenge id> }, stickers: [{ kind: "challenge" | "season", ref, key, at }],
     qc: { <check key>: { <question id>: <option picked> } }, seen: { dog: {...}, cat: {...} } (what was last noticed) } */
const blankWeek = (no) => ({ no, daily: [], tries: [], food: false, advert: false, scenario: false, quick: [] });
const isObj = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const strs = (a, ok) => (Array.isArray(a) ? a.filter((x) => typeof x === "string" && (!ok || ok(x))) : []);
function clean(x) {
  const o = { v: 1, wk: null, done: {}, stickers: [], qc: {}, seen: {} };
  if (!isObj(x) || x.v !== 1) return o;
  if (isObj(x.wk) && Number.isInteger(x.wk.no)) {
    const w = x.wk;
    o.wk = Object.assign(blankWeek(w.no), { daily: strs(w.daily, C.validYmd).slice(-7), tries: (Array.isArray(w.tries) ? w.tries : []).filter((n) => Number.isInteger(n) && n > 0 && n < 50).slice(-20), food: w.food === true, advert: w.advert === true, scenario: w.scenario === true, quick: strs(w.quick, (e) => C.SEASON_EVENTS.includes(e)) });
  }
  if (isObj(x.done)) for (const k of Object.keys(x.done)) if (/^-?\d+$/.test(k) && C.WEEKLY_CHALLENGES.includes(x.done[k])) o.done[k] = x.done[k];
  if (Array.isArray(x.stickers)) o.stickers = x.stickers.filter((s) => isObj(s) && ["challenge", "season"].includes(s.kind) && typeof s.ref === "string" && typeof s.key === "string" && C.validYmd(s.at)).map((s) => ({ kind: s.kind, ref: s.ref, key: s.key, at: s.at })).slice(-200);
  if (isObj(x.qc)) for (const k of Object.keys(x.qc).slice(-12)) if (/^[\w-]+$/.test(k) && isObj(x.qc[k])) { const a = {}; for (const q of Object.keys(x.qc[k])) if (/^[\w-]+$/.test(q) && Number.isInteger(x.qc[k][q])) a[q] = x.qc[k][q]; o.qc[k] = a; }
  if (isObj(x.seen)) for (const sp of ["dog", "cat"]) if (isObj(x.seen[sp])) { const s = x.seen[sp], c = {}; for (const k of ["daily", "food", "ad", "tr"]) if (typeof s[k] === "string" || s[k] === null) c[k] = s[k]; c.init = s.init === true; o.seen[sp] = c; }
  return o;
}
let cleaned = null;
/* The state, made or cleaned on first use, with this week's progress (a new week starts empty). */
export function seasonsState() {
  if (!S) return null;
  if (S.seasons !== cleaned) { S.seasons = clean(S.seasons); cleaned = S.seasons; }
  const x = S.seasons, week = thisWeek();
  if (!x.wk || x.wk.no !== week) x.wk = blankWeek(week);
  return x;
}

/* ---------- Challenge rules ---------- */
export const CHALLENGE_NEED = { "daily-three": 3, "try-three": 3 };
export function ruleDone(id, wk) {
  switch (id) {
    case "food-perfect": return wk.food;
    case "advert-perfect": return wk.advert;
    case "daily-three": return wk.daily.length >= CHALLENGE_NEED[id];
    case "try-three": return wk.tries.length >= CHALLENGE_NEED[id];
    case "fireworks-calm": return wk.scenario || wk.quick.includes("fireworks");
    default: return false;
  }
}
/* { have, need } for the challenges that count something; null for the others. */
export function ruleCount(id, wk) {
  if (id === "daily-three") return { have: Math.min(wk.daily.length, CHALLENGE_NEED[id]), need: CHALLENGE_NEED[id] };
  if (id === "try-three") return { have: Math.min(wk.tries.length, CHALLENGE_NEED[id]), need: CHALLENGE_NEED[id] };
  return null;
}
/* The fireworks challenge can be done in the practice room only by a puppy with the simulation. */
export const scenarioOn = () => SPECIES === "dog" && simExpected();
/* The lesson a challenge practises: its own, or chosen now (today's daily question, the next Try it to get right). */
export function challengeLesson(ch) {
  if (ch.lesson > 0) return ch.lesson;
  if (ch.id === "daily-three") {
    const q = S.daily && S.daily.q, m = /^L(\d+)\./.exec(q || "");
    return m ? +m[1] : lessonOfCard(QCARD[q]) || 1;
  }
  const TRY = (screenMod("learnTry") || {}).TRY || {};   // drawn once the course's screens are in (core/router.js)
  for (let n = 1; n <= 12; n++) if (TRY[n] && !S.learn.tryOk[n]) return n;
  return 1;
}
export const weeksDone = () => Object.keys(seasonsState().done).map(Number);
export const challengeStreakNow = () => C.challengeStreak(weeksDone(), thisWeek());

function complete(x) {
  const wk = x.wk, id = C.challengeFor(wk.no);
  if (x.done[wk.no] || !ruleDone(id, wk)) return false;
  x.done[wk.no] = id;
  x.stickers.push({ kind: "challenge", ref: id, key: "w" + wk.no, at: seasonDate() });
  const ch = challengeOf(id);
  toast(t("seasons.toast.challenge", { title: ch ? ch.title : id }));
  return true;
}

/* ---------- Noticing progress in the existing activities ----------
   Runs before every render. The first time on a device (per course) it only notes where things are, so progress made
   before the feature was on does not count; after that, each newly finished activity counts once, this week. */
let SCN = null, seenRun = null;
/* The simulation loads after the first screen (simui/load.js). */
onBoot(() => { simLoaded.then((ok) => { if (ok) import("../simui/scenarios.js").then((m) => { SCN = m; }, () => { /* no practice room: the quick check still counts */ }); }); });
/* The games and the lessons' Try its are among the course's screens, which may load after the first screen: until
   they are in, their progress is left to be noticed then (and a first look waits for them). */
const gamesIn = () => { const A = screenMod("gamesAdvert"), F = screenMod("gamesFood"), T = screenMod("learnTry"); return A && F && T ? { AD: A.AD, SNACKS: F.SNACKS, TRY: T.TRY, tryScore: T.tryScore } : null; };
export function observeSeasons() {
  const x = seasonsState(); if (!x) return false;
  const seen = x.seen[SPECIES] || (x.seen[SPECIES] = {}), first = !seen.init, wk = x.wk, day = seasonDate();
  const G = gamesIn(); if (first && !G) return false;
  let changed = first;
  /* the daily question: a new answer is a new S.daily.last */
  const dl = (S.daily && S.daily.last) || null;
  if (!first && dl && dl !== seen.daily && !wk.daily.includes(day)) { wk.daily.push(day); changed = true; }
  seen.daily = dl;
  if (G) {
    const { AD, SNACKS, TRY, tryScore } = G;
    /* Safe to eat?: a finished run with every food right */
    const K = S.snack, n = SNACKS.length, fin = !!(K && Array.isArray(K.order) && n && K.i >= n);
    const fsig = fin ? K.order.join(",") + ":" + K.right : null;
    if (!first && fin && fsig !== seen.food && K.right === n && !wk.food) { wk.food = true; changed = true; }
    seen.food = fsig;
    /* Spot the dodgy advert: checked, every warning sign flagged and nothing else */
    const A = S.ad, asig = A && A.checked ? "c:" + A.picked.slice().sort((a, b) => a - b).join(",") : null;
    if (!first && asig && asig !== seen.ad && AD.length && AD.every((l, i) => !!l.flag === A.picked.includes(i)) && !wk.advert) { wk.advert = true; changed = true; }
    seen.ad = asig;
    /* a lesson's Try it, checked and all right */
    const tr = S.learn && S.learn.tr, T = tr && TRY[tr.n], tsig = T && tr.checked ? tr.n + ":" + JSON.stringify([tr.a, tr.sel, tr.seq]) : null;
    if (!first && tsig && tsig !== seen.tr && tryScore(T, tr) === T.items.length && !wk.tries.includes(tr.n)) { wk.tries.push(tr.n); changed = true; }
    seen.tr = tsig;
  }
  /* the practice room's fireworks scenario, every choice a careful one (simui/scenarios.js) */
  const R = SCN && SCN.SC && SCN.SC.run;
  if (R && R.report && R !== seenRun) { seenRun = R; if (R.id === "fireworks" && R.report.asGood && !wk.scenario) { wk.scenario = true; changed = true; } }
  seen.init = true;
  if (complete(x)) changed = true;
  if (changed) save();
  return changed;
}
onBeforeRender(() => { if (S) observeSeasons(); }, 25);

/* ---------- Quick checks ---------- */
/* Answers are kept per window ("bonfire-2026"), so they last through the season; out of season (the fireworks challenge)
   per week. */
export function quickKey(event) { const w = activeEvents().find((e) => e.season === event); return w ? w.key : event + "-w" + thisWeek(); }
export const quickAnswers = (event) => seasonsState().qc[quickKey(event)] || {};
export const quickAllRight = (event) => { const e = eventOf(event), A = quickAnswers(event); return !!e && e.questions.length > 0 && e.questions.every((q) => A[q.id] === q.a); };
export function answerQuick(event, qid, pick) {
  const x = seasonsState(), e = eventOf(event), q = e && e.questions.find((y) => y.id === qid);
  if (!q || !Number.isInteger(pick) || pick < 0 || pick >= q.opts.length) return false;
  const key = quickKey(event), A = x.qc[key] || (x.qc[key] = {});
  if (A[qid] != null) return false;
  A[qid] = pick;
  noteLearning("season:" + qid, pick === q.a);
  if (quickAllRight(event)) {
    if (!x.wk.quick.includes(event)) x.wk.quick.push(event);
    const win = activeEvents().find((w) => w.season === event);
    if (win && !x.stickers.some((s) => s.kind === "season" && s.key === win.key)) {
      x.stickers.push({ kind: "season", ref: event, key: win.key, at: seasonDate() });
      toast(t("seasons.toast.season", { title: e.title }));
    }
  }
  const keys = Object.keys(x.qc); if (keys.length > 12) for (const k of keys.slice(0, keys.length - 12)) delete x.qc[k];
  complete(x);
  save();
  return true;
}
export function retryQuick(event) { delete seasonsState().qc[quickKey(event)]; save(); }

/* ---------- The badge (cosmetic, like every reward here) ---------- */
registerBadge("seasons", { ok: () => !!(S.seasons && isObj(S.seasons.done) && Object.keys(S.seasons.done).length), title: () => t("seasons.badge.title"), description: () => t("seasons.badge.text") });
