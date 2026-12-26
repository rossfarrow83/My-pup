/* The kitten trial: three kitten days in a few minutes (quick), or 3 or 7 days on the real clock (live).
   It reuses the puppy trial's shape (needs, a drag tray, decisions, a cost ledger, a live routine) but runs on its
   own state, S.cat.trial, so the puppy simulation never touches it. When it finishes, the road's trial item and the
   certificate see it as the trial (S.trial.status "done", S.road.trialDone). Only with the cats flag and a kitten.
   With more than one person in the household (Me, or the set-up screen), the kitten trial has the puppy trial's
   household features: whose turn it is (the quick trial's "On duty", the live trial's rota for each part of the
   day), credit by person and "Who did what" at the end. With live households, features/cats/share.js shares the
   live trial between phones (catExt). */
import { onContent } from "../../core/content.js";
import { money } from "../../core/format.js";
import { fill, midSentence, plainText, t } from "../../core/i18n.js";
import { pace, paceHtml } from "../../core/pace.js";
import { RENDER, onAfterRender, onChange, registerAction, registerClick, soundCue } from "../../core/registry.js";
import { render, updateTop } from "../../core/router.js";
import { S, addXp, save } from "../../core/state.js";
import { $, announceNew, esc, floatFx, fx } from "../../core/ui.js";
import { HOUR, MIN, hm, left, longDate, pad2, seeded, track, ymd } from "../../core/util.js";
import { dutyExt, houseHtml, isYou, shared, sharesHtml, who } from "../household.js";
import { dogW, pupDog } from "../puppy/growth.js";
import { lockGame, otherTabPlays } from "../tablock.js";
import { QUIET_FROM, QUIET_TO } from "../trial/live.js";
import { CAT_ICONS, kittenBody, kittenFace } from "./drawing.js";
import { catMode, catName } from "./species.js";

/* ---------- State ---------- */
export const catNewTrial = () => ({ status: "idle", mode: "quick", day: 1, hour: 7, paused: false, abs: 0, m: { food: 70, water: 80, litter: 90, play: 60, rest: 80, calm: 70 }, ledger: [], log: [], st: { meals: 0, waters: 0, litters: 0, plays: 0, posts: 0, boxes: 0, misses: 0, scratches: 0, pounces: 0, cycles: 0, bedtimes: 0, nightOk: 0, nightBad: 0, hazOk: 0, hazBad: 0, okHours: 0, wakeHours: 0 }, insured: null, pending: null, result: null, fired: [], napUntil: null, hideUntil: null, playAt: -99, mealAt: -99, postAt: -99, petHour: -1, lastMiss: -99, lastPounce: -99, lastScratch: -99, decision: null, live: null, by: {} });
export const catBestDef = () => ({ meals: 0, litters: 0, plays: 0, nightOk: 0, nightBad: 0, misses: null, hideOk: false, bedtime: false, cycles: 0 });
export function catState() {
  if (!S.cat || typeof S.cat !== "object") S.cat = {};
  const C = S.cat;
  if (!C.trial || typeof C.trial !== "object" || !C.trial.m) C.trial = catNewTrial();
  else C.trial = Object.assign(catNewTrial(), C.trial, { m: Object.assign(catNewTrial().m, C.trial.m), st: Object.assign(catNewTrial().st, C.trial.st) });
  C.best = Object.assign(catBestDef(), C.best || {});
  if (!C.games || typeof C.games !== "object") C.games = {};
  if (!C.ctype || typeof C.ctype !== "object") C.ctype = { a: {}, done: false };
  if (C.trial.mode === "live" && !(C.trial.live && Array.isArray(C.trial.live.moments))) C.trial = catNewTrial();
  if (!C.trial.by || typeof C.trial.by !== "object") C.trial.by = {};
  if (C.trial.live && (!C.trial.live.cover || typeof C.trial.live.cover !== "object")) C.trial.live.cover = {};
  return C;
}
const T = () => S.cat.trial;

/* ---------- Words ---------- */
const EV_WORDS = {}; let NIGHT_WORDS = [];
const MOMENT_WORDS = {};
/* The parts of the day a person can cover in the live trial: [id, name, what it covers] (cat-live-schedule.json). */
export const CAT_COVER = [];
if (catMode) {
  onContent("cat-trial-events", (c) => { for (const x of c.items) EV_WORDS[x.id] = x; NIGHT_WORDS = c.night; });
  onContent("cat-live-schedule", (c) => { for (const x of c.items) MOMENT_WORDS[x.id] = x; CAT_COVER.push(...(c.cover || []).map((x) => [x.id, x.name, x.what])); });
}
/* When each decision comes up in the quick trial, and which option is the kind, safe one (true), the harmful one (false) or neither (null). */
const EVENT_RULES = [
  { id: "insure", day: 1, hour: 9, good: [true, null] },
  { id: "lilies", day: 1, hour: 13, good: [true, false, false], haz: true },
  { id: "window", day: 1, hour: 19, good: [true, false], haz: true },
  { id: "zoomies", day: 2, hour: 4, good: [true, false, false], night: true },
  { id: "vet", day: 2, hour: 11, good: [true, false, null] },
  { id: "visitor", day: 2, hour: 17, good: [true, false] },
  { id: "string", day: 3, hour: 10, good: [true, false], haz: true },
  { id: "spoton", day: 3, hour: 15, good: [true, false], haz: true }
];
const INSURE = 12;
/* The options of an event in a fixed but mixed order, so the right answer is not always first. */
const evOrder = (id, n) => { const r = [...id].reduce((a, c) => a + c.charCodeAt(0), 0) % n; return Array.from({ length: n }, (x, i) => (i + r) % n); };
function evWords(id) {
  if (id === "zoomies") { const w = MOMENT_WORDS.zoomies || {}; return { title: w.label || "", text: w.what || "", options: NIGHT_WORDS }; }
  return EV_WORDS[id] || { title: id, text: "", options: [] };
}
const evText = (id) => fill(evWords(id).text, { cost: money(INSURE) });

/* ---------- Clock ---------- */
export const catLive = (tt) => tt.mode === "live" && !!tt.live;
const absHour = (tt) => (catLive(tt) ? tt.abs || 0 : (tt.day - 1) * 24 + tt.hour);
export const catNight = (tt) => { if (catLive(tt)) { const q = tt.live.quiet; return q.from === 0 ? tt.hour < q.to : tt.hour >= q.from || tt.hour < q.to; } return tt.hour >= 23 || tt.hour < 7; };
const wakeHour = (tt) => (catLive(tt) ? tt.live.quiet.to : 7);
export const catNapping = (tt) => tt.napUntil != null && absHour(tt) < tt.napUntil;
export const catHiding = (tt) => (tt.hideUntil != null && absHour(tt) < tt.hideUntil) || tt.m.calm < 30;
const hh = (h) => pad2(h) + ":00";
export const catClock = () => { const tt = T(); return catLive(tt) ? t("cats.trial.day_of_time", { day: tt.day, days: tt.live.days, time: hm(Date.now()) }) : t("cats.trial.day_time", { day: tt.day, time: hh(tt.hour) }); };

function cost(label, amount) { const tt = T(); tt.ledger.push({ d: tt.day, label, amount }); }

/* ---------- The household ---------- */
/* What features/cats/share.js plugs in when the live trial is shared: who answers on this phone (actor) and what to
   do once a moment is answered here (told). */
export const catExt = { actor: null, told: [], rota: [], me: () => -1 };
/* True when person i is the person using this phone ("your turn"). */
export const catIsMe = (i) => isYou(i) || i === catExt.me();
const GROUPS = ["morning", "day", "evening", "night"];
/* Who covers a part of the day (an index in S.house.people): the running live trial's rota, else the set-up's. */
export function catCoverIdx(g) {
  const tt = T(), C = (catLive(tt) && tt.live.cover) || S.liveSetup.cover || {}, i = C[g];
  return S.house.people[i] != null ? i : 0;
}
/* The part of the day now, in the live trial (as the puppy trial: morning to 10:00, daytime to 17:00, evening, night). */
export const catGroupNow = (tt) => (catNight(tt) ? "night" : tt.hour < 10 ? "morning" : tt.hour < 17 ? "day" : "evening");
/* Who is on duty now: in the live trial whoever covers this part of the day, in the quick trial whoever has the kitten. */
export function catDutyNow() {
  const tt = T();
  if (catLive(tt)) return catCoverIdx(catGroupNow(tt));
  return S.house.people[S.house.duty] != null ? S.house.duty : 0;
}
/* Who gets the credit for something done on this phone (x: the routine moment, if it is one). */
const actorOf = (x) => (catExt.actor ? catExt.actor(x) : x && x.g ? catCoverIdx(x.g) : catDutyNow());
export function catCredit(k, i) { const tt = T(); const b = tt.by[i] || (tt.by[i] = { acts: 0, nights: 0, calls: 0 }); b[k] = (b[k] || 0) + 1; }
export const catTurnText = (i) => (catIsMe(i) ? t("trial.live.your_turn") : t("trial.live.s_turn", { i: who(i) }));
const doneText = (x, i) => (!shared() ? t("cats.trial.moment_done", { label: mword(x.k).label }) : catIsMe(i) ? t("cats.trial.moment_done_you", { label: mword(x.k).label }) : t("cats.trial.moment_done_by", { label: mword(x.k).label, name: who(i) }));

function logLine(text, at) {
  const tt = T();
  if (catLive(tt)) { const L = tt.live; L.diary.unshift({ at: at || Date.now(), text }); if (L.diary.length > 300) L.diary.length = 300; tt.log.unshift(t("cats.trial.log_live", { day: tt.day, time: hm(at || Date.now()), text })); }
  else tt.log.unshift(t("cats.trial.log_quick", { day: tt.day, time: hh(tt.hour), text }));
  tt.log = tt.log.slice(0, 5);
}

/* ---------- Simulation ---------- */
/* Written to the kitten's log when the person on duty changes (features/household.js). */
export const catLog = (text, at) => { const tt = S.cat && S.cat.trial; if (tt && tt.status === "running") logLine(text, at); };
export function catStart() {
  const LS = S.liveSetup; S.cat.trial = catNewTrial(); const tt = T(); tt.status = "running";
  cost(t("cats.trial.cost_setup"), 120);
  if (LS.mode === "live") { liveStart(); return; }
  logLine(t("cats.trial.home_quick"));
  track("trial_started", { mode: "quick", species: "cat" });
}
function cycleCheck(tt) {
  /* Hunt, catch, eat, groom, sleep: food soon after play finishes the hunt, and the kitten washes and naps. */
  const a = absHour(tt);
  if (a - tt.playAt <= 2 && a - tt.mealAt <= 2 && tt.playAt <= tt.mealAt && tt.lastCycle !== a && !catNapping(tt)) {
    tt.lastCycle = a; tt.st.cycles++; tt.napUntil = a + 2; tt.m.rest = Math.min(100, tt.m.rest + 30); tt.m.calm = Math.min(100, tt.m.calm + 10);
    logLine(t("cats.trial.cycle")); addXp(3);
  }
}
export function catAct(kind) {
  const tt = T(), m = tt.m; if (tt.status !== "running" || tt.pending) return;
  if (catNight(tt)) { logLine(t("cats.trial.night_leave")); floatFx(t("cats.trial.shh"), true); catUpdate(); return; }
  const a = absHour(tt);
  if (catNapping(tt) && kind !== "box") { logLine(t("cats.trial.asleep_leave")); floatFx(t("cats.trial.shh"), true); catUpdate(); return; }
  if (kind === "pet") {
    fx("tap");
    if (catHiding(tt)) { m.calm = Math.max(0, m.calm - 10); logLine(t("cats.trial.pet_hiding")); floatFx(t("cats.trial.calm_down"), true); catUpdate(); save(); return; }
    soundCue("act", "pet"); /* a purr (soundEngine flag) */
    if (tt.petHour === a) { floatFx("♥"); return; }
    tt.petHour = a; m.calm = Math.min(100, m.calm + 5); floatFx(t("cats.trial.calm_up")); catUpdate(); save(); return;
  }
  const before = Object.assign({}, m);
  soundCue("act", kind); /* eating, lapping, a meow at the wand (soundEngine flag) */
  if (kind === "food") {
    if (m.food > 80 && !liveOpen("meal")) logLine(t("cats.trial.not_hungry"));
    else { if (m.food < 60) addXp(2); m.food = 100; tt.st.meals++; tt.mealAt = a; cost(t("cats.trial.cost_food"), 0.5); logLine(t("cats.trial.fed")); liveTouch("meal"); cycleCheck(tt); }
  } else if (kind === "water") { m.water = 100; tt.st.waters++; logLine(t("cats.trial.water")); }
  else if (kind === "litter") {
    if (m.litter > 85 && !liveOpen("litter")) logLine(t("cats.trial.tray_clean_already"));
    else { if (m.litter < 60) addXp(2); m.litter = 100; tt.st.litters++; cost(t("cats.trial.cost_litter"), 0.3); logLine(t("cats.trial.scooped")); liveTouch("litter"); }
  } else if (kind === "post") { tt.postAt = a; tt.st.posts++; m.play = Math.min(100, m.play + 5); m.calm = Math.min(100, m.calm + 5); logLine(t("cats.trial.post")); }
  else if (kind === "wand") {
    if (catHiding(tt)) logLine(t("cats.trial.hiding_no_play"));
    else if (m.rest < 20) logLine(t("cats.trial.too_tired"));
    else { if (m.play < 60) addXp(2); m.play = Math.min(100, m.play + 40); m.rest = Math.max(0, m.rest - 15); m.food = Math.max(0, m.food - 10); tt.playAt = a; tt.st.plays++; logLine(t("cats.trial.played")); liveTouch("play"); cycleCheck(tt); }
  } else if (kind === "box") { tt.hideUntil = a + 2; m.calm = Math.min(100, m.calm + 25); tt.st.boxes++; logLine(t("cats.trial.box")); }
  lastAct = { kind, until: Date.now() + 1800 };
  if (Object.keys(m).some((k) => m[k] > before[k]) && !touched) catCredit("acts", actorOf(null));
  touched = false;
  const names = needNames(), up = Object.keys(names).filter((k) => m[k] - before[k] >= 10).map((k) => names[k] + " +" + (m[k] - before[k]));
  if (up.length) { floatFx(up.slice(0, 2).join(" · ")); fx("good"); }
  catUpdate(); updateTop(); save();
}
export let lastAct = null;
let touched = false;
function tick() {
  const tt = T(), m = tt.m, live = catLive(tt);
  if (!live) { tt.hour++; if (tt.hour >= 24) { tt.hour = 0; tt.day++; } }
  if (!live && tt.day === 3 && tt.hour >= 22) { catFinish(); return; }
  const night = catNight(tt), nap = catNapping(tt), a = absHour(tt);
  if (night) { m.food -= 3; m.water -= 2; m.litter -= 3; m.rest = Math.min(100, m.rest + 12); }
  else if (nap) { m.rest = Math.min(100, m.rest + 25); m.food -= 4; m.water -= 3; m.litter -= 2; }
  else {
    m.food -= 8; m.water -= 6; m.litter -= 7; m.play -= 10; m.rest -= 9;
    if (!(tt.hideUntil != null && a < tt.hideUntil)) m.calm += m.calm < 60 ? 6 : 1;
    tt.st.wakeHours++; if (Object.values(m).every((v) => v > 25)) tt.st.okHours++;
  }
  for (const k in m) m[k] = Math.max(0, Math.min(100, Math.round(m[k])));
  if (tt.hour === wakeHour(tt)) logLine(t("cats.trial.morning"));
  if (m.litter <= 15 && a - tt.lastMiss >= 4) { tt.lastMiss = a; tt.st.misses++; cost(t("cats.trial.cost_clean"), 2); logLine(t("cats.trial.missed_tray")); }
  if (!night && !nap) {
    if (m.rest <= 0) { tt.napUntil = a + 3; m.rest = 25; logLine(t("cats.trial.flop_asleep")); }
    else if (m.play < 20 && a - tt.lastPounce > 4) { tt.lastPounce = a; tt.st.pounces++; m.play = Math.min(100, m.play + 10); logLine(t("cats.trial.ankles")); }
    else if (m.play < 35 && a - tt.postAt > 8 && a - tt.lastScratch > 6) { tt.lastScratch = a; tt.st.scratches++; cost(t("cats.trial.cost_sofa"), 10); logLine(t("cats.trial.sofa")); }
    if (m.food <= 0 && tt.hour % 4 === 0) logLine(t("cats.trial.missed_meal"));
    if (m.water <= 10 && tt.hour % 4 === 0) logLine(t("cats.trial.no_water"));
  }
  if (live) { liveEvents(); return; }
  const ev = EVENT_RULES.find((e) => e.day === tt.day && e.hour === tt.hour && !tt.fired.includes(e.id));
  if (ev) { tt.pending = ev.id; tt.result = null; tt.fired.push(ev.id); fx("event"); save(); render(); return; }
  catUpdate(); save(); syncTimer();
}
export function catFinish() {
  const tt = T(); if (catLive(tt) && tt.live) { tt.live.ended = Date.now(); tt.live.queue = []; }
  tt.status = "done"; tt.pending = null; tt.result = null;
  const B = S.cat.best, st = tt.st;
  B.meals = Math.max(B.meals, st.meals); B.litters = Math.max(B.litters, st.litters); B.plays = Math.max(B.plays, st.plays); B.cycles = Math.max(B.cycles, st.cycles);
  B.nightOk = Math.max(B.nightOk, st.nightOk); B.nightBad = Math.max(B.nightBad, st.nightBad); B.misses = B.misses == null ? st.misses : Math.min(B.misses, st.misses);
  if (st.bedtimes > 0) B.bedtime = true;
  S.trial.status = "done"; S.road.trialDone = true;
  track("trial_finished", { mode: tt.mode, species: "cat" }); addXp(40); save(); render();
}
/* As trialTotals() (trial/quick.js): missing when a finished trial's figures were not kept, so nothing shows 0% and £0.00. */
export function catTotals() {
  const tt = T(), st = tt.st || {}, ledger = Array.isArray(tt.ledger) ? tt.ledger : null;
  const spent = ledger ? ledger.reduce((s, l) => s + (l && Number.isFinite(l.amount) ? l.amount : 0), 0) : 0;
  const missing = !ledger || !(st.wakeHours > 0) || !Number.isFinite(st.okHours);
  return { spent, care: missing ? 0 : Math.round(100 * st.okHours / st.wakeHours), missing };
}

/* ---------- Decisions ---------- */
export function catChoose(i) {
  const tt = T(), id = tt.pending, R = EVENT_RULES.find((e) => e.id === id), W = evWords(id), w = W.options[i]; if (!R || !w || tt.result) return;
  const good = R.good[i];
  if (id === "insure") { tt.insured = i === 0; if (tt.insured) cost(t("cats.trial.cost_insure"), INSURE); }
  if (id === "vet") { cost(t("cats.trial.cost_vet"), 70); if (good === false) tt.m.calm = Math.max(0, tt.m.calm - 30); }
  if (id === "lilies" && good === false) { cost(t("cats.trial.cost_emergency"), tt.insured ? 90 : 450); logLine(t("cats.trial.lily_emergency")); }
  if (id === "spoton" && good === false) { cost(t("cats.trial.cost_emergency"), tt.insured ? 90 : 450); }
  if (id === "visitor") { if (good) { S.cat.best.hideOk = true; tt.hideUntil = absHour(tt) + 2; } else tt.m.calm = Math.max(0, tt.m.calm - 30); }
  if (id === "zoomies") { if (good) tt.st.nightOk++; else tt.st.nightBad++; }
  if (R.haz) { if (good) tt.st.hazOk++; else if (good === false) tt.st.hazBad++; }
  if (good === true) addXp(15);
  catCredit("calls", actorOf(null));
  tt.result = { good, text: w.result };
  if (good != null) fx(good ? "good" : "bad");
  save(); render();
}

/* ---------- Live trial ---------- */
/* The routine: kind, time (hour, minute; Q is the quiet hours) and window in minutes. Wording: cat-live-schedule.json. */
const MOMENT_RULES = [
  { k: "breakfast", kind: "meal", g: "morning", at: (Q) => [Q.to, 30], win: 45 },
  { k: "litter1", kind: "litter", g: "morning", at: (Q) => [Q.to + 1, 15], win: 60 },
  { k: "play1", kind: "play", g: "day", at: () => [10, 0], win: 60 },
  { k: "lunch", kind: "meal", g: "day", at: () => [12, 30], win: 45 },
  { k: "litter2", kind: "litter", g: "day", at: () => [14, 0], win: 60 },
  { k: "play2", kind: "play", g: "day", at: () => [16, 0], win: 60 },
  { k: "dinner", kind: "meal", g: "evening", at: () => [17, 30], win: 45 },
  { k: "litter3", kind: "litter", g: "evening", at: () => [19, 30], win: 60 },
  { k: "bedtime", kind: "bedtime", g: "evening", at: (Q) => [(Q.from || 24) - 1, 0], win: 45 }
];
const mword = (k) => MOMENT_WORDS[k] || { label: k, what: "", button: k };
/* A routine moment's wording (cat-live-schedule.json), for the reminders (features/cats/reminders.js). */
export const catMomentWords = mword;
const winEnd = (x) => x.at + x.win * MIN;
export function catLiveDay(L, ms) {
  const d = new Date(ms), b = new Date(L.start);
  if (d.getHours() < L.quiet.to) d.setDate(d.getDate() - 1);
  const n = Math.round((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(b.getFullYear(), b.getMonth(), b.getDate())) / 86400000) + 1;
  return Math.max(1, Math.min(L.days, n));
}
export function catLiveBuild(L) {
  const out = [], s = new Date(L.start), Q = L.quiet;
  for (let k = 0; k <= L.days; k++) {
    const y = s.getFullYear(), mo = s.getMonth(), dd = s.getDate() + k, key = ymd(new Date(y, mo, dd));
    for (const M of MOMENT_RULES) { const [h, mi] = M.at(Q), at = new Date(y, mo, dd, h, mi).getTime(); if (at >= L.start && at < L.end) out.push({ id: key + "-" + M.k, k: M.k, kind: M.kind, g: M.g, at, win: M.win, st: "due" }); }
    /* The first vet visit, late morning on day 2. */
    if (k === 1) { const at = new Date(y, mo, dd, 11, 0).getTime(); if (at < L.end) out.push({ id: key + "-vet", k: "vet", kind: "vet", g: "day", at, win: 60, st: "due" }); }
  }
  /* One night of zoomies: the first full night, some time between 3 and 5am. Its id starts with the date, like the
     others, so a household can share it (the server's moment ids). */
  const r = seeded(L.id), n1 = new Date(s.getFullYear(), s.getMonth(), s.getDate() + 1, 3, Math.floor(r() * 110)).getTime();
  if (n1 > L.start && n1 < L.end) out.push({ id: ymd(new Date(n1)) + "-zoomies", k: "zoomies", kind: "night", g: "night", at: n1, win: 20, st: "due" });
  return out.sort((a, b) => a.at - b.at);
}
function liveStart() {
  const tt = T(), LS = S.liveSetup, now = Date.now(), s = new Date(now);
  tt.mode = "live";
  const cover = {}; for (const g of GROUPS) { const i = (LS.cover || {})[g]; cover[g] = S.house.people[i] != null ? i : 0; }
  const L = (tt.live = { id: Math.random().toString(36).slice(2, 8), days: LS.days === 7 ? 7 : 3, start: now, end: 0, h0: 0, last: 0, quiet: { from: LS.from, to: LS.to }, moments: [], diary: [], queue: [], seen: [], ended: null, cover });
  L.end = new Date(s.getFullYear(), s.getMonth(), s.getDate() + L.days, LS.to, 0).getTime();
  L.h0 = L.last = new Date(s.getFullYear(), s.getMonth(), s.getDate(), s.getHours()).getTime();
  L.moments = catLiveBuild(L);
  liveClock(tt, now);
  logLine(t("cats.trial.home_live", { end: longDate(L.end), time: hm(L.end) }));
  liveEvents(); livePop();
  track("trial_started", { mode: "live", days: L.days, species: "cat" });
}
function liveClock(tt, ms) { const L = tt.live; tt.day = catLiveDay(L, ms); tt.hour = new Date(ms).getHours(); tt.abs = Math.round((ms - L.h0) / HOUR); }
/* Decisions wait in a queue until the person next looks. The night and the vet come from the routine instead. */
function liveEvents() {
  const tt = T(), L = tt.live;
  for (const e of EVENT_RULES) {
    if (e.night || e.id === "vet" || tt.fired.includes(e.id) || L.queue.includes(e.id)) continue;
    const d = Math.min(e.day, L.days);
    if (d < tt.day || (d === tt.day && e.hour <= tt.hour)) { tt.fired.push(e.id); L.queue.push(e.id); }
  }
}
function livePop() { const tt = T(); if (catLive(tt) && tt.status === "running" && !tt.pending && tt.live.queue.length) { tt.pending = tt.live.queue.shift(); tt.result = null; } }
export function liveOpen(kind) { const tt = T(); if (!catLive(tt) || tt.status !== "running") return null; const now = Date.now(); return tt.live.moments.find((x) => x.st === "due" && (!kind || x.kind === kind) && now >= x.at && now < winEnd(x)) || null; }
/* Care from the tray while a moment of the routine is open answers it. */
function liveTouch(kind) {
  const x = liveOpen(kind); if (!x) return;
  const i = actorOf(x);
  x.st = "done"; x.doneAt = Date.now(); x.who = i; touched = true; catCredit("acts", i);
  logLine(doneText(x, i));
  for (const f of catExt.told) f(x, i, 0);
}
export function catLiveAdvance(now) {
  const tt = T(), L = tt.live; if (!catLive(tt) || tt.status !== "running") return false;
  let did = false;
  for (let guard = 0; guard < 5000 && tt.status === "running"; guard++) {
    const hourAt = L.last + HOUR; let mo = null;
    for (const x of L.moments) if (x.st === "due" && (!mo || winEnd(x) < winEnd(mo))) mo = x;
    const moAt = mo ? winEnd(mo) : Infinity, at = Math.min(hourAt, moAt, L.end);
    if (at > now) break;
    did = true; liveClock(tt, at);
    if (at === moAt) liveMiss(mo, at);
    else if (at === L.end) catFinish();
    else { L.last = hourAt; tick(); }
  }
  livePop();
  return did;
}
function liveMiss(x, at) {
  const tt = T(), m = tt.m, w = mword(x.k);
  x.st = "missed";
  if (x.kind === "night") { x.st = "done"; x.doneAt = at; tt.st.nightOk++; logLine(t("cats.trial.zoomies_slept"), at); return; }
  logLine(t("cats.trial.moment_missed", { label: w.label }), at);
  if (x.kind === "meal") m.food = Math.min(m.food, 15);
  else if (x.kind === "litter") m.litter = Math.min(m.litter, 20);
  else if (x.kind === "play") m.play = Math.min(m.play, 15);
  else if (x.kind === "bedtime") m.play = Math.min(m.play, 25);
  else if (x.kind === "vet") logLine(t("cats.trial.vet_missed"), at);
}
export function catRespond(id, opt) {
  const tt = T(); if (!catLive(tt)) return;
  const now = Date.now(); catLiveAdvance(now);
  const L = tt.live, x = L.moments.find((y) => y.id === id);
  if (tt.status !== "running" || !x || x.st !== "due" || now < x.at) { save(); render(); return; }
  const i = actorOf(x);
  catMomentDone(x, i, opt, now, false);
  for (const f of catExt.told) f(x, i, opt);
  save(); render();
}
/* A routine moment answered by person i (opt: the night's choice) at time at: here (remote false, with points and
   sounds), or on another phone in a shared trial (remote true: the care happens here too, quietly). */
export function catMomentDone(x, i, opt, at, remote) {
  const tt = T(), L = tt.live, m = tt.m, a = absHour(tt);
  x.st = "done"; x.doneAt = at; x.who = i; tt.napUntil = null;
  if (x.kind === "night") {
    const good = EVENT_RULES.find((e) => e.id === "zoomies").good[opt] !== false, w = NIGHT_WORDS[opt] || NIGHT_WORDS[0];
    if (good) { tt.st.nightOk++; if (!remote) addXp(15); } else tt.st.nightBad++;
    x.bad = !good; catCredit("nights", i);
    logLine((good ? "" : "✗ ") + (shared() ? who(i) + ": " : "") + (w ? w.result : ""), at);
    if (!remote) fx(good ? "good" : "bad");
  } else {
    catCredit("acts", i);
    logLine(doneText(x, i), at); if (!remote) { addXp(3); fx("good"); }
    if (x.kind === "meal") { m.food = 100; tt.st.meals++; tt.mealAt = a; cost(t("cats.trial.cost_food"), 0.5); cycleCheck(tt); }
    else if (x.kind === "litter") { m.litter = 100; tt.st.litters++; cost(t("cats.trial.cost_litter"), 0.3); }
    else if (x.kind === "play") { m.play = Math.min(100, m.play + 40); tt.st.plays++; tt.playAt = a; }
    else if (x.kind === "bedtime") { m.play = 100; m.food = 100; tt.st.plays++; tt.st.meals++; tt.st.bedtimes++; tt.playAt = tt.mealAt = a; cycleCheck(tt); }
    /* The vet's questions go to whoever took the kitten. */
    else if (x.kind === "vet") { tt.fired.push("vet"); if (!remote) { L.queue.unshift("vet"); livePop(); } }
  }
}
export { logLine as catLogLine };
let beat = null;
function liveBeat() {
  const tt = T();
  if (!catMode || !catLive(tt) || tt.status !== "running") return liveSync();
  if (otherTabPlays()) return;   /* on screen in another tab (features/tablock.js): that tab moves it on and saves it */
  const now = Date.now();
  if (catLiveAdvance(now)) { save(); if (S.view === "trial" || S.view === "road") render(); else updateTop(); }
  else if (S.view === "trial" && tt.live.moments.some((x) => x.st === "due" && now >= x.at && !tt.live.seen.includes(x.id))) { tt.live.moments.forEach((x) => { if (now >= x.at && !tt.live.seen.includes(x.id)) tt.live.seen.push(x.id); }); fx("event"); save(); render(); }
  document.querySelectorAll("[data-kuntil]").forEach((n) => { n.textContent = left(+n.dataset.kuntil - now); });
}
function liveSync() {
  const tt = S.cat && S.cat.trial, on = catMode && tt && catLive(tt) && tt.status === "running";
  if (on && !beat) beat = setInterval(liveBeat, 1000);
  if (!on && beat) { clearInterval(beat); beat = null; }
}
/* The live routine as calendar events, so the person's own calendar reminds them. */
export function catIcs() {
  const tt = T(), L = tt.live; if (!L) return "";
  const z = (ms) => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
  const ev = L.moments.filter((x) => x.st === "due" && x.kind !== "night").map((x) => { const w = mword(x.k); return ["BEGIN:VEVENT", "UID:" + L.id + "-" + x.id + "@trialrun", "DTSTAMP:" + z(Date.now()), "DTSTART:" + z(x.at), "DTEND:" + z(winEnd(x)), "SUMMARY:" + t("cats.trial.ics_summary", { label: w.label }), "DESCRIPTION:" + String(w.what).replace(/[,;]/g, " "), "BEGIN:VALARM", "TRIGGER:PT0M", "ACTION:DISPLAY", "DESCRIPTION:" + w.label, "END:VALARM", "END:VEVENT"].join("\r\n"); });
  return plainText(["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Pawprentice//Kitten trial//EN"].concat(ev, ["END:VCALENDAR"]).join("\r\n"));
}

/* ---------- Views ---------- */
export const needNames = () => ({ food: t("cats.trial.need_food"), water: t("cats.trial.need_water"), litter: t("cats.trial.need_litter"), play: t("cats.trial.need_play"), rest: t("cats.trial.need_rest"), calm: t("cats.trial.need_calm") });
function metersHtml() {
  const m = T().m, names = needNames();
  return Object.keys(names).map((k) => { const v = m[k], s = v >= 60 ? t("cats.trial.fine") : v >= 30 ? t("cats.trial.soon") : t("cats.trial.now"); return `<div class="meter"><span>${names[k]}</span><div class="bar"><i class="${v < 30 ? "low" : ""}" style="width:${v}%"></i></div><em>${s}</em></div>`; }).join("");
}
function ledgerHtml(full) {
  const tt = T(), rows = {}, ledger = (Array.isArray(tt.ledger) ? tt.ledger : []).filter((l) => l && Number.isFinite(l.amount));
  ledger.forEach((l) => { rows[l.label] = (rows[l.label] || 0) + l.amount; });
  const keys = Object.keys(rows), total = ledger.reduce((s, l) => s + l.amount, 0);
  return `<table>${(full ? keys : keys.slice(-4)).map((k) => `<tr><td>${esc(k)}</td><td class="n">${money(rows[k])}</td></tr>`).join("")}<tr class="total"><td>${t("cats.trial.spent_so_far")}</td><td class="n">${money(total)}</td></tr></table>`;
}
/* Where the kitten is in the room, and how it holds itself. Body language follows its needs. */
export function catPlace() {
  const tt = T(), m = tt.m;
  if (lastAct && Date.now() < lastAct.until) return { food: [27, "eat"], water: [27, "sit"], litter: [80, "sit", "toilet"], post: [62, "scratch"], wand: [48, "pounce"], box: [40, "hide"] }[lastAct.kind] || [50, "stand"];
  if (catNight(tt) || catNapping(tt)) return [10, "lie"];
  if (catHiding(tt)) return [40, "hide"];
  if (m.litter < 30) return [80, "sit", "toilet"];
  if (m.food < 30) return [27, "sit"];
  if (m.play < 30) return [50, "pounce"];
  if (m.calm < 45) return [55, "crouch"];
  return [[46, 58, 66, 52][tt.hour % 4], ["tailup", "loaf", "groom", "stand"][tt.hour % 4]];
}
export function catBubble() {
  const tt = T(), m = tt.m;
  if (catNight(tt) || catNapping(tt)) return "z z";
  if (catHiding(tt)) return "";
  if (m.litter < 30) return t("cats.trial.bubble_tray");
  if (m.food < 30) return t("cats.trial.bubble_hungry");
  if (m.water < 30) return t("cats.trial.bubble_water");
  return Object.values(m).some((v) => v < 30) ? "!" : "";
}
export function catSignal() {
  const tt = T(), [, pose] = catPlace();
  if (catNight(tt) || catNapping(tt)) return t("cats.trial.sig_asleep");
  return { hide: t("cats.trial.sig_hide"), crouch: t("cats.trial.sig_crouch"), pounce: t("cats.trial.sig_pounce"), tailup: t("cats.trial.sig_tailup"), loaf: t("cats.trial.sig_loaf"), groom: t("cats.trial.sig_groom"), scratch: t("cats.trial.sig_scratch"), eat: t("cats.trial.sig_eat") }[pose] || t("cats.trial.sig_ok");
}
export const CAT_TRAY = () => [["food", t("cats.trial.tray_food")], ["water", t("cats.trial.tray_water")], ["litter", t("cats.trial.tray_litter")], ["post", t("cats.trial.tray_post")], ["wand", t("cats.trial.tray_wand")], ["box", t("cats.trial.tray_box")]];
export const fixturesHtml = () => `<span class="fix kfix" style="left:2%">${CAT_ICONS.bed}${t("cats.trial.fix_bed")}</span><span class="fix kfix" style="left:19%">${CAT_ICONS.food}${t("cats.trial.fix_bowls")}</span><span class="fix kfix" style="left:57%">${CAT_ICONS.post}${t("cats.trial.fix_post")}</span><span class="fix kfix" style="right:2%">${CAT_ICONS.litter}${t("cats.trial.fix_tray")}</span>`;
export function catTrayHtml(id) { return `<div class="tray" id="${id || "ktray"}">${CAT_TRAY().map(([k, l]) => `<button class="item" data-kdo="${k}" aria-label="${esc(l)}">${CAT_ICONS[{ food: "food", water: "water", litter: "litter", post: "post", wand: "wand", box: "box" }[k]]}${esc(l)}</button>`).join("")}</div><p class="small">${t("cats.trial.drag_hint")}</p>`; }
function sceneInner() {
  const [x, pose, raw] = catPlace(), b = catBubble();
  return `${fixturesHtml()}<button class="dog cat${x > 55 ? " right" : ""}" id="live-dog" data-kdo="pet" aria-label="${t("cats.trial.stroke", { name: esc(catName()) })}" style="left:${x}%;width:${kW()}px">${b ? `<span class="bubble" aria-hidden="true" data-say="${esc(b)}"></span>` : ""}${kittenBody(pupDog(), pose, raw)}</button>`;
}
export const kW = () => Math.round(dogW() * 0.85);
export function catUpdate() {
  const tt = T(); if (S.view !== "trial" || tt.status !== "running" || tt.pending) return;
  const sc = document.getElementById("scene"); if (sc) sc.innerHTML = sceneInner();
  const el = (id, html) => { const n = document.getElementById(id); if (n) n.innerHTML = html; };
  el("live-clock", esc(catClock())); el("k-state", esc(catSignal())); el("live-meters", metersHtml()); el("live-ledger", ledgerHtml(false));
  el("live-log", tt.log.map((l, i) => (i ? `<span>${esc(l)}</span>` : `<b>${esc(l)}</b>`)).join("")); announceNew("trial-log", tt.log[0]);
}
function scheduleHtml(Q) {
  const rows = MOMENT_RULES.map((M) => { const a = M.at(Q); return [a[0] % 24 * 60 + a[1], pad2(a[0] % 24) + ":" + pad2(a[1]), mword(M.k).label, M.win]; }).sort((a, b) => a[0] - b[0]);
  return `<ul class="sched">${rows.map((r) => `<li><span class="tm">${r[1]}</span><span class="lb">${esc(r[2])}</span><span class="small">${t("cats.trial.min", { count: r[3] })}</span></li>`).join("")}<li><span class="tm">11:00</span><span class="lb">${esc(mword("vet").label)}</span><span class="small">${t("cats.trial.day_2")}</span></li><li><span class="tm">03:00</span><span class="lb">${esc(mword("zoomies").label)}</span><span class="small">${t("cats.trial.one_night")}</span></li></ul>`;
}
/* Who covers each part of the day in the live trial (with more than one person): set up, or changed while it runs. */
export function catCoverHtml(cover) {
  if (!shared()) return "";
  return `<div class="card" id="k-cover"><h3>${t("trial.live-view.who_covers_what")}</h3><p class="small">${t("cats.trial.cover_note")}</p>
    ${CAT_COVER.map(([g, name, what]) => `<div class="stack" style="gap:4px"><label for="kcv-${g}">${esc(name)}</label><select id="kcv-${g}" class="sel" data-kcover="${g}">${S.house.people.map((n, i) => `<option value="${i}" ${cover[g] === i ? "selected" : ""}>${esc(who(i))}</option>`).join("")}</select><p class="small">${esc(what)}.</p></div>`).join("")}</div>`;
}
function setupHtml() {
  const LS = S.liveSetup, lv = LS.mode === "live", opt = (v, cur) => `<option value="${v}" ${v === cur ? "selected" : ""}>${pad2(v)}:00</option>`;
  const modes = `<div class="card"><h3>${t("cats.trial.how_to_run")}</h3><div class="stack" role="group" aria-label="${t("cats.trial.kind_of_trial")}">
    <button class="btn opt ${lv ? "" : "sel"}" data-mode="quick" aria-pressed="${!lv}"><b>${t("cats.trial.quick")}</b><span class="why">${t("cats.trial.quick_why")}</span></button>
    <button class="btn opt ${lv ? "sel" : ""}" data-mode="live" aria-pressed="${lv}"><b>${t("cats.trial.live")}</b><span class="why">${t("cats.trial.live_why")}</span></button></div></div>`;
  const live = lv ? `<div class="card"><h3>${t("cats.trial.live")}</h3><h3>${t("cats.trial.how_long")}</h3><div class="seg" role="group" aria-label="${t("cats.trial.how_long")}">${[3, 7].map((n) => `<button class="btn opt ${LS.days === n ? "sel" : ""}" data-days="${n}" aria-pressed="${LS.days === n}">${t("cats.trial.n_days", { count: n })}</button>`).join("")}</div>
    <h3>${t("cats.trial.quiet_hours")}</h3><div class="pair"><div><label for="q-from">${t("cats.trial.from")}</label><select id="q-from" class="sel">${QUIET_FROM.map((h) => opt(h, LS.from)).join("")}</select></div><div><label for="q-to">${t("cats.trial.to")}</label><select id="q-to" class="sel">${QUIET_TO.map((h) => opt(h, LS.to)).join("")}</select></div></div>
    <h3>${t("cats.trial.each_day")}</h3>${scheduleHtml({ from: LS.from, to: LS.to })}<p class="note">${t("cats.trial.routine_note")}</p></div>` : "";
  const house = houseHtml() + (lv ? catCoverHtml(LS.cover || {}) : "");
  return `<h2>${(lv && LS.days === 7 ? t("cats.trial.title_days_7") : t("cats.trial.title_days_3"))}</h2>
    <div class="card"><div class="row"><div class="puppy">${kittenFace(pupDog(), "happy")}</div><p class="grow">${t("cats.trial.intro")}</p></div>${lv ? "" : `<h3>${t("cats.trial.speed")}</h3>${paceHtml(t("cats.trial.speed_note", { s: Math.round(2.6 * pace().m) }))}`}</div>
    ${modes}${live}${house}
    <button class="btn" data-act="tstart">${lv ? t("cats.trial.start_live") : t("cats.trial.bring_home")}</button><p class="note">${t("cats.trial.illustrative")}</p>`;
}
function todayHtml() {
  const tt = T(), L = tt.live, now = Date.now(), d = tt.day, mine = L.moments.filter((x) => catLiveDay(L, x.at) === d), open = liveOpen(), next = L.moments.find((x) => x.st === "due" && x.at > now);
  const chip = (x) => (x.st === "done" ? `<span class="chip good">${t("cats.trial.done_at", { time: hm(x.doneAt || x.at) })}</span>` : x.st === "missed" ? `<span class="chip warn">${t("cats.trial.missed")}</span>` : now >= x.at ? `<span class="chip good">${t("cats.trial.now_chip")}</span>` : "");
  let openHtml = "";
  if (open) {
    const w = mword(open.k), end = winEnd(open);
    const btns = open.kind === "night" ? `<div class="stack">${NIGHT_WORDS.map((o, k) => `<button class="btn opt" data-kmoment="${open.id}" data-knight="${k}">${esc(o.label)}</button>`).join("")}</div>` : `<button class="btn" data-kmoment="${open.id}">${esc(w.button)}</button>`;
    openHtml = `<div class="now ${open.kind === "night" ? "night" : ""}"><p class="small">${t("cats.trial.now_label")}${shared() ? " · " + esc(catTurnText(catCoverIdx(open.g || "day"))) : ""}</p><h3>${esc(w.label)}</h3><p>${esc(w.what)}</p><p class="small">${t("cats.trial.respond_by", { time: hm(end) })} <span class="cd" data-kuntil="${end}" aria-hidden="true">${left(end - now)}</span></p>${btns}</div>`;
  }
  return `<section class="card" id="today" aria-labelledby="today-h"><div class="row"><h2 class="grow" id="today-h" tabindex="-1">${t("cats.trial.today")}</h2><span class="chip">${t("cats.trial.day_of", { day: d, days: L.days })}</span></div>
    <p class="small">${t("cats.trial.ends_on", { date: esc(longDate(L.end)), time: hm(L.end) })}</p>${openHtml}
    ${next ? `<p class="small">${t("cats.trial.next_at", { label: esc(mword(next.k).label), time: hm(next.at) })}</p>` : ""}
    <ul class="sched">${mine.map((x) => `<li><span class="tm">${hm(x.at)}</span><span class="lb">${esc(mword(x.k).label)}${shared() ? `<span class="small"> · ${esc(who(x.who != null ? x.who : catCoverIdx(x.g || "day")))}</span>` : ""}</span>${chip(x)}</li>`).join("")}</ul>
    <a class="btn ghost" id="k-ics" download="kitten-trial.ics" href="#">${t("cats.trial.add_to_calendar")}</a></section>`;
}
export function vCatTrial() {
  const tt = T(), live = catLive(tt), pd = pupDog();
  if (tt.status === "idle") return setupHtml();
  if (tt.status === "done") {
    const { care, missing } = catTotals(), s = tt.st, L = live ? tt.live : null, ran = L ? L.moments.filter((x) => x.st !== "due") : [], met = ran.filter((x) => x.st === "done").length;
    const dec = tt.decision ? `<div class="ok"><p>${tt.decision === "yes" ? t("cats.trial.dec_yes_note") : t("cats.trial.dec_no_note")}</p></div>` : "";
    return `<h2>${t("cats.trial.complete")}</h2><div class="card"><div class="row"><div class="puppy" style="width:84px">${kittenFace(pd, "slowblink")}</div><div class="grow"><h3>${(L && L.days === 7 ? t("cats.trial.days_with_7") : t("cats.trial.days_with_3"))}</h3><p class="small">${missing ? t("trial.view.summary_unavailable") : t("cats.trial.needs_met", { care })}</p></div></div>
      ${missing ? "" : `<table>${L ? `<tr><td>${t("cats.trial.moments_on_time")}</td><td class="n">${met} / ${ran.length}</td></tr>` : ""}<tr><td>${t("cats.trial.r_meals")}</td><td class="n">${s.meals}</td></tr><tr><td>${t("cats.trial.r_litters")}</td><td class="n">${s.litters}</td></tr><tr><td>${t("cats.trial.r_plays")}</td><td class="n">${s.plays}</td></tr><tr><td>${t("cats.trial.r_cycles")}</td><td class="n">${s.cycles}</td></tr><tr><td>${t("cats.trial.r_night")}</td><td class="n">${s.nightOk ? t("cats.trial.calm") : s.nightBad ? t("cats.trial.not_calm") : "–"}</td></tr><tr><td>${t("cats.trial.r_misses")}</td><td class="n">${s.misses}</td></tr><tr><td>${t("cats.trial.r_scratches")}</td><td class="n">${s.scratches}</td></tr><tr><td>${t("cats.trial.r_haz")}</td><td class="n">${s.hazOk} / ${s.hazOk + s.hazBad}</td></tr></table>`}</div>
      ${sharesHtml(tt, live ? t("household.in_a_live_trial_who") : "")}
      <div class="card"><h3>${t("cats.trial.what_it_cost")}</h3>${Array.isArray(tt.ledger) ? ledgerHtml(true) : `<p>${t("trial.view.summary_unavailable")}</p>`}<p class="small">${t("cats.trial.illustrative_ins", { v1: tt.insured ? t("cats.trial.had_ins") : t("cats.trial.no_ins") })}</p></div>
      <div class="card"><h3>${t("cats.trial.still_want")}</h3><div class="stack"><button class="btn opt ${tt.decision === "yes" ? "sel" : ""}" data-kdec="yes">${t("cats.trial.dec_yes")}</button><button class="btn opt ${tt.decision === "no" ? "sel" : ""}" data-kdec="no">${t("cats.trial.dec_no")}</button></div>${dec}</div>
      ${tt.decision === "yes" ? `<button class="btn" data-go="learn">${t("cats.trial.to_lessons")}</button>` : ""}<button class="btn ghost" data-act="tsetup">${t("cats.trial.again")}</button>`;
  }
  /* The running trial has no heading on show: its h1 is for screen readers (one h1 per screen). */
  const today = `<h1 class="sr-only">${live ? t("cats.trial.live") : t("cats.trial.quick")}</h1>` + (live ? todayHtml() : "");
  if (tt.pending) {
    const W = evWords(tt.pending), R = EVENT_RULES.find((e) => e.id === tt.pending) || { good: [] };
    const body = tt.result
      ? `<div class="${tt.result.good === false ? "alert" : "ok"}" role="status"><p><b>${tt.result.good === true ? t("cats.trial.good_choice") : tt.result.good === false ? t("cats.trial.went_badly") : t("cats.trial.noted")}</b> ${esc(tt.result.text)}</p></div><button class="btn" data-act="kevdone">${t("cats.trial.carry_on")}</button>`
      : `<div class="stack">${evOrder(R.id || "", W.options.length).map((i) => `<button class="btn opt" data-kev="${i}">${esc(W.options[i].label)}</button>`).join("")}</div>`;
    return `${today}<p class="small">${live ? t("cats.trial.waiting") : esc(catClock())}</p><div class="card" id="k-event" data-kind="${R.night ? "night" : "day"}"><div class="row"><div class="puppy" style="width:84px">${kittenFace(pd, tt.pending === "visitor" ? "earsflat" : tt.pending === "zoomies" ? "hyper" : "needy")}</div><h2 class="grow">${esc(W.title)}</h2></div><p>${esc(evText(tt.pending))}</p>${body}</div>`;
  }
  return `${today}<div class="card"><div class="scene" id="scene">${sceneInner()}</div>${catTrayHtml()}<div class="row"><div class="grow"><div class="clock" id="live-clock">${esc(catClock())}</div><p class="small" id="k-state" aria-live="polite">${esc(catSignal())}</p></div>
      ${live ? "" : `${pace().untimed ? "" : `<button class="btn ghost" data-act="pause">${tt.paused ? t("cats.trial.resume") : t("cats.trial.pause")}</button>`}${tt.paused || pace().untimed ? `<button class="btn ghost" data-act="step">${t("cats.trial.next_hour")}</button>` : ""}`}</div>
      ${live ? "" : paceHtml("")}<div class="meters" id="live-meters">${metersHtml()}</div></div>
    <div class="card"><h3>${t("cats.trial.what_happened")}</h3><div class="log" id="live-log">${tt.log.map((l, i) => (i ? `<span>${esc(l)}</span>` : `<b>${esc(l)}</b>`)).join("")}</div></div>
    <div class="card"><h3>${t("cats.trial.ledger")}</h3><div id="live-ledger">${ledgerHtml(false)}</div></div>
    ${live ? catCoverHtml(tt.live.cover || {}) : dutyHtml()}
    <button class="btn ghost" data-act="tend">${live ? t("cats.trial.end_live") : t("cats.trial.end_early")}</button>`;
}
/* The quick trial: who has the kitten now (care and decisions count for them). */
function dutyHtml() {
  if (!shared()) return "";
  return `<div class="card"><div class="row"><h3 class="grow">${t("trial.view.on_duty")}</h3><p class="small">${t("trial.view.tap_to_hand_over")}</p></div><div class="seg">${S.house.people.map((n, i) => `<button class="btn opt ${i === S.house.duty ? "sel" : ""}" data-duty="${i}" aria-pressed="${i === S.house.duty}">${esc(who(i))}</button>`).join("")}</div></div>`;
}

/* ---------- Timers, drag and clicks ---------- */
let timer = null;
function syncTimer() {
  clearTimeout(timer); timer = null;
  const tt = S.cat && S.cat.trial;
  if (otherTabPlays()) return;   /* the trial's clock runs in the tab playing it (features/tablock.js) */
  if (catMode && tt && S.view === "trial" && tt.status === "running" && !catLive(tt) && !tt.pending && !tt.paused && !pace().untimed) timer = setTimeout(tick, (catNight(tt) ? 450 : 2600) * pace().m);
}
let dragging = false;
export function catTrayDrag(id, onDrop) {
  const tray = document.getElementById(id); if (!tray || tray.dataset.wired) return; tray.dataset.wired = "1";
  tray.addEventListener("pointerdown", (e) => {
    const it = e.target.closest(".item"); if (!it) return;
    const x0 = e.clientX, y0 = e.clientY; let ghost = null, moved = false;
    try { it.setPointerCapture(e.pointerId); } catch (err) { /* synthetic */ }
    const scene = () => document.getElementById(id === "ktray" ? "scene" : "home-scene");
    const inside = (ev, sc) => { const r = sc.getBoundingClientRect(); return ev.clientX > r.left && ev.clientX < r.right && ev.clientY > r.top && ev.clientY < r.bottom; };
    const move = (ev) => {
      if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 8) return;
      if (!moved) { moved = true; ghost = it.cloneNode(true); ghost.className = "item ghost-item"; document.body.appendChild(ghost); }
      ghost.style.left = ev.clientX + "px"; ghost.style.top = ev.clientY + "px";
      const sc = scene(); if (sc) sc.classList.toggle("drop", inside(ev, sc));
    };
    const up = (ev) => {
      it.removeEventListener("pointermove", move); it.removeEventListener("pointerup", up); it.removeEventListener("pointercancel", up);
      if (ghost) ghost.remove(); const sc = scene(); if (sc) sc.classList.remove("drop");
      if (!moved) return;
      dragging = true; setTimeout(() => { dragging = false; }, 0);
      if (ev.type === "pointerup" && sc && inside(ev, sc)) onDrop(it.dataset.kdo);
    };
    it.addEventListener("pointermove", move); it.addEventListener("pointerup", up); it.addEventListener("pointercancel", up);
  });
}
export const catDragging = () => dragging;
if (catMode) {
  registerAction("tstart", () => { catStart(); return RENDER; });
  registerAction("tsetup", () => { S.cat.trial = catNewTrial(); return RENDER; });
  registerAction("tend", () => {
    const tt = T();
    if (catLive(tt) && tt.status === "running") { if (typeof window.confirm === "function" && !window.confirm(t("cats.trial.end_confirm"))) return; catLiveAdvance(Date.now()); if (tt.status !== "running") { save(); return render(); } }
    catFinish();
  });
  registerAction("pause", () => { const tt = T(); if (catLive(tt)) return; tt.paused = !tt.paused; return RENDER; });
  registerAction("step", () => { const tt = T(); if (tt.status === "running" && !catLive(tt) && (tt.paused || pace().untimed) && !tt.pending) { tick(); return; } return RENDER; });
  registerAction("kevdone", () => { const tt = T(); tt.pending = null; tt.result = null; livePop(); return RENDER; });
  registerClick((d) => d.kdo && S.cat && S.cat.trial.status === "running", (d) => { if (!dragging) catAct(d.kdo); }, 119);
  registerClick((d) => d.kev != null, (d) => catChoose(+d.kev), 200);
  registerClick((d) => d.kmoment, (d) => catRespond(d.kmoment, d.knight != null ? +d.knight : 0), 80);
  registerClick((d) => d.kdec, (d) => { T().decision = d.kdec === "yes" ? "yes" : "no"; save(); render(); }, 210);
  dutyExt.log = catLog;
  /* The rota: on the set-up screen, or for the running live trial (a shared trial routes it through the household,
     features/live/panel.js). */
  onChange("[data-kcover]", (el) => {
    const g = el.dataset.kcover, i = +el.value, tt = T();
    if (!GROUPS.includes(g) || S.house.people[i] == null) return;
    S.liveSetup.cover[g] = i;
    if (catLive(tt) && tt.status === "running") {
      tt.live.cover[g] = i;
      const c = CAT_COVER.find((x) => x[0] === g), part = midSentence(c ? c[1] : g);
      logLine(isYou(i) ? t("trial.live-view.you_now_cover_moments", { part }) : t("trial.live-view.now_covers_moments", { i: who(i), part }));
      catExt.rota.forEach((f) => f());
    }
    save(); render(); const f = $("#" + el.id); if (f) f.focus();
  });
  onAfterRender(() => {
    if (!S.cat) return;
    syncTimer(); liveSync();
    if (S.view === "trial") {
      catTrayDrag("ktray", catAct);
      const a = document.getElementById("k-ics"); if (a && catLive(T())) a.href = "data:text/calendar;charset=utf-8," + encodeURIComponent(catIcs());
    }
  }, 35);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && S && S.cat && catLive(S.cat.trial)) liveBeat(); });
}

/* One tab plays the kitten's hour-by-hour trial at a time (features/tablock.js, docs/robustness.md). */
if (catMode) lockGame({
  underWay: () => !!(S.cat && S.cat.trial && S.cat.trial.status === "running"),
  stop: () => { clearTimeout(timer); timer = null; },
  keep: (next, cur) => { if (cur.cat && cur.cat.trial) { next.cat = next.cat || {}; next.cat.trial = cur.cat.trial; } },
  words: () => t("robust.sim_elsewhere_kitten")
});
