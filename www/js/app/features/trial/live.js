/* The live trial: the same puppy on the real clock, for 3 or 7 days and nights. */
import { onAfterRender, onBoot, registerClick } from "../../core/registry.js";
import { render, updateTop } from "../../core/router.js";
import { LIVE_DEF, S, addXp, save } from "../../core/state.js";
import { $, fx } from "../../core/ui.js";
import { HOUR, MIN, hm, left, longDate, seeded, track, ymd } from "../../core/util.js";
import { walkCues } from "../games/walk.js";
import { shared, who } from "../household.js";
import { breed } from "../match.js";
import { EVENTS, nightOpts } from "./events.js";
import { accident, clockText, cost, credit, finishTrial, isLive, isNight, logLine, tick } from "./quick.js";
import { liveCancel, liveListen, liveSchedule, lnPlugin, webNote, webShow } from "./reminders.js";

export const NID = 41000;
export const QUIET_FROM = [21, 22, 23, 0], QUIET_TO = [6, 7, 8];
export const COVER = [["morning", "Morning", "Wake-up toilet trip, breakfast and the trip after it"], ["day", "Daytime", "Morning training, lunch, the trip after lunch and the walk"], ["evening", "Evening", "Dinner, the trip after it, evening training and the last trip before bed"], ["night", "Night", "The toilet trip in the night"]];
export const MOMENTS = [
  { k: "wake", kind: "toilet", g: "morning", at: (Q) => [Q.to, 0], win: 20, label: "Morning toilet trip", what: "The puppy has just woken up and needs to go out straight away.", btn: "Take the puppy out" },
  { k: "breakfast", kind: "meal", g: "morning", at: (Q) => [Q.to, 30], win: 30, label: "Breakfast", what: "The first of three small meals.", btn: "Give breakfast" },
  { k: "afterbreakfast", kind: "toilet", g: "morning", at: (Q) => [Q.to + 1, 0], win: 20, label: "Toilet trip after breakfast", what: "Puppies often need to go soon after eating.", btn: "Take the puppy out" },
  { k: "train1", kind: "train", g: "day", at: () => [10, 30], win: 30, label: "Short training session", what: "A few minutes is enough. Little and often works best.", btn: "Start training" },
  { k: "lunch", kind: "meal", g: "day", at: () => [12, 0], win: 30, label: "Lunch", what: "The second small meal.", btn: "Give lunch" },
  { k: "afterlunch", kind: "toilet", g: "day", at: () => [12, 30], win: 20, label: "Toilet trip after lunch", what: "Out to the garden, with praise for going in the right place.", btn: "Take the puppy out" },
  { k: "walk", kind: "walk", g: "day", at: () => [15, 0], win: 30, label: "Short walk", what: "Keep it short, with time to sniff. Ask your vet where it is safe to go before vaccinations are finished.", btn: "Clip on the lead" },
  { k: "dinner", kind: "meal", g: "evening", at: () => [17, 0], win: 30, label: "Dinner", what: "The last meal of the day.", btn: "Give dinner" },
  { k: "afterdinner", kind: "toilet", g: "evening", at: () => [17, 30], win: 20, label: "Toilet trip after dinner", what: "Puppies often need to go soon after eating.", btn: "Take the puppy out" },
  { k: "train2", kind: "train", g: "evening", at: () => [19, 0], win: 30, label: "Short training session", what: "A few minutes is enough. Stop while it is still fun.", btn: "Start training" },
  { k: "bed", kind: "toilet", g: "evening", at: (Q) => [(Q.from || 24) - 1, 30], win: 20, label: "Last toilet trip before bed", what: "One more trip out, then settle the puppy for the night.", btn: "Take the puppy out" },
  { k: "night", kind: "night", g: "night", at: null, win: 20, label: "Night toilet trip", what: "The puppy has woken and is crying. A young puppy cannot hold on all night.", btn: "" }
];
export const mdef = (x) => MOMENTS.find((M) => M.k === x.k) || MOMENTS[0];
export const winEnd = (x) => x.at + x.win * MIN;
export let liveAt = null, liveTimer = null, lnListening = false;
export const liveNow = () => (liveAt != null ? liveAt : Date.now());
/* Puppy days run from wake-up to wake-up, so the night trip belongs to the evening before. Day 1 starts when the trial does. */
export function liveDay(L, ms) {
  const d = new Date(ms), b = new Date(L.start);
  if (d.getHours() < L.quiet.to) d.setDate(d.getDate() - 1);
  const n = Math.round((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(b.getFullYear(), b.getMonth(), b.getDate())) / 86400000) + 1;
  return Math.max(1, Math.min(L.days, n));
}
export const dayDate = (L, d) => { const b = new Date(L.start); return new Date(b.getFullYear(), b.getMonth(), b.getDate() + d - 1, 12).getTime(); };
export function liveBuild(L) {
  const out = [], s = new Date(L.start), Q = L.quiet;
  for (let k = -1; k <= L.days + 1; k++) {
    const y = s.getFullYear(), mo = s.getMonth(), dd = s.getDate() + k, key = ymd(new Date(y, mo, dd));
    MOMENTS.forEach((M) => {
      let at;
      if (M.k === "night") { const r = seeded(L.id + key); at = new Date(y, mo, dd, 2, Math.floor(r() * 51)).getTime(); }
      else { const hmn = M.at(Q); at = new Date(y, mo, dd, hmn[0], hmn[1]).getTime(); }
      if (at >= L.start && at < L.end) out.push({ id: key + "-" + M.k, k: M.k, kind: M.kind, g: M.g, at, win: M.win, st: "due" });
    });
  }
  return out.sort((a, b) => a.at - b.at);
}
export function liveClock(t, ms) {
  const L = t.live, d = liveDay(L, ms);
  for (let x = t.day; x < d; x++) liveDayEnd(x);
  t.day = d; t.hour = new Date(ms).getHours(); t.abs = Math.round((ms - L.h0) / HOUR);
}
export const coverOf = (x) => { const i = (S.trial.live.cover || {})[x.g]; return S.house.people[i] != null ? i : 0; };
export function liveWhoNow() { const t = S.trial, h = new Date(liveNow()).getHours(), g = isNight(t) ? "night" : h < 10 ? "morning" : h < 17 ? "day" : "evening", i = t.live.cover[g]; return S.house.people[i] != null ? i : 0; }
export const byWho = (i) => (shared() ? " by " + who(i) : "");
export const turnOf = (i) => (who(i) === "You" ? "your turn" : who(i) + "’s turn");
export function liveOpen(kind) { const t = S.trial; if (!isLive(t)) return null; const now = Date.now(); return t.live.moments.find((x) => x.st === "due" && (!kind || x.kind === kind) && now >= x.at && now < winEnd(x)) || null; }
export function startLive() {
  const t = S.trial, LS = S.liveSetup, now = Date.now(), s = new Date(now);
  for (const g in LS.cover) if (S.house.people[LS.cover[g]] == null) LS.cover[g] = 0;
  const L = (t.live = LIVE_DEF()); t.mode = "live";
  Object.assign(L, { id: Math.random().toString(36).slice(2, 8), days: LS.days === 7 ? 7 : 3, start: now, quiet: { from: LS.from, to: LS.to }, cover: Object.assign({}, LS.cover) });
  L.end = new Date(s.getFullYear(), s.getMonth(), s.getDate() + L.days, LS.to, 0).getTime();
  L.h0 = L.last = new Date(s.getFullYear(), s.getMonth(), s.getDate(), s.getHours()).getTime();
  L.moments = liveBuild(L);
  liveClock(t, now);
  cost("Bed, crate, bowls, lead and toys", 150);
  logLine("The puppy is home. The live trial runs until " + longDate(L.end) + " at " + hm(L.end) + ".");
  liveEvents(); livePop();
  if (lnPlugin() && LS.remNative === "on") { L.rem.native = "on"; liveSchedule(); }
  if (webNote() && LS.remWeb === "on" && Notification.permission === "granted") L.rem.web = "on";
  liveListen(); track("trial_started", { mode: "live", days: L.days });
}
/* Decisions from the quick trial (insurance, chocolate, the vet...) wait in a queue until the person next looks.
   The quick trial's 3am events are left out: the live night trip replaces them. A 7-day trial spreads them out. */
export function liveEvents() {
  const t = S.trial, L = t.live, map = L.days === 7 ? [0, 1, 3, 5] : [0, 1, 2, 3];
  EVENTS.forEach((e) => {
    if (e.id.startsWith("night") || t.fired.includes(e.id) || L.queue.includes(e.id)) return;
    const d = map[e.day];
    if ((d < t.day || (d === t.day && e.hour <= t.hour)) && (!e.cond || e.cond())) { t.fired.push(e.id); L.queue.push(e.id); }
  });
}
export function livePop() { const t = S.trial; if (isLive(t) && t.status === "running" && !t.pending && t.live.queue.length) { t.pending = t.live.queue.shift(); t.result = null; } }
export function liveAdvance(now) {
  const t = S.trial, L = t.live; if (!isLive(t) || t.status !== "running") return false;
  let did = false;
  for (let guard = 0; guard < 5000 && t.status === "running"; guard++) {
    const hourAt = L.last + HOUR; let mo = null;
    for (const x of L.moments) if (x.st === "due" && (!mo || winEnd(x) < winEnd(mo))) mo = x;
    const moAt = mo ? winEnd(mo) : Infinity, at = Math.min(hourAt, moAt, L.end);
    if (at > now) break;
    did = true; liveAt = at;
    try {
      liveClock(t, at);
      if (at === moAt) liveMiss(mo);
      else if (at === L.end) finishTrial();
      else { L.last = hourAt; tick(); }
    } finally { liveAt = null; }
  }
  livePop();
  return did;
}
/* A window closed with nobody answering: the same consequence the quick trial uses. */
export function liveMiss(x) {
  const t = S.trial, m = t.m, d = mdef(x), i = coverOf(x);
  x.st = "missed"; x.who = i;
  if (x.kind === "night") {
    t.st.nightBad++;
    logLine("Woke and cried. Nobody came." + (shared() ? (who(i) === "You" ? " You were" : " " + who(i) + " was") + " on night duty." : ""), x.at);
    accident("in the crate overnight"); return;
  }
  logLine(d.label + ": missed" + (shared() ? " (" + turnOf(i) + ")" : "") + "." + { meal: " A hungry puppy cannot settle or learn.", train: " Little and often is how puppies learn.", walk: " A bored puppy finds its own entertainment.", toilet: "" }[x.kind]);
  if (x.kind === "toilet") accident("indoors");
  else if (x.kind === "meal") m.food = Math.min(m.food, 15);
  else if (x.kind === "walk") { m.play = Math.min(m.play, 15); m.company = Math.max(0, m.company - 10); }
  else m.company = Math.max(0, m.company - 10);
}
export function liveDone(x, i) { x.st = "done"; x.doneAt = Date.now(); x.who = i; }
/* Answering a moment from the Today panel, inside its window. */
export function liveRespond(id, opt) {
  const t = S.trial; if (!isLive(t)) return;
  const now = Date.now(); liveAdvance(now);
  const L = t.live, x = L.moments.find((y) => y.id === id);
  if (t.status !== "running" || !x || x.st !== "due" || now < x.at || t.tr || t.walk) { save(); render(); return; }
  const m = t.m, d = mdef(x), i = coverOf(x);
  t.napUntil = null;
  if (x.kind === "night") {
    const opts = nightOpts(), o = opts[opt] || opts[0];
    if (o.good === false && opt === 1) { x.st = "missed"; x.who = i; logLine("Woke and cried. Left to cry" + byWho(i) + "."); }
    else { liveDone(x, i); x.bad = o.good === false; logLine(d.label + ": done" + byWho(i) + (x.bad ? ", with a game. Expect more wakings." : ". Calm and quiet, then back to bed.")); }
    o.run(t); credit("nights", i); if (o.good) { addXp(15); S.best.nightLive = true; } fx(o.good ? "good" : "bad");
  } else {
    liveDone(x, i); logLine(d.label + ": done" + byWho(i) + "."); addXp(3); fx("good");
    if (x.kind === "meal") { m.food = 100; m.company = Math.min(100, m.company + 8); m.toilet = Math.max(0, m.toilet - 15); t.st.feeds++; credit("acts", i); cost("Puppy food", { S: 0.6, M: 0.9, L: 1.4 }[breed().size]); }
    else if (x.kind === "toilet") { m.toilet = 100; m.company = Math.min(100, m.company + 8); t.st.toilets++; credit("acts", i); }
    else if (x.kind === "train") t.tr = { rep: 0, hits: 0, phase: "ready", fb: null, res: [], who: i };
    else if (x.kind === "walk") t.walk = { phase: "ready", i: 0, cues: walkCues(), res: [], fb: null, who: i };
  }
  save(); render();
  if (!t.tr && !t.walk) { const h = $("#today-h"); if (h) h.focus(); }
}
/* A care action from the tray during an open window counts as answering it. */
export function liveTouch(kind) {
  const t = S.trial, x = liveOpen({ feed: "meal", toilet: "toilet", train: "train", walk: "walk" }[kind]); if (!x) return;
  const i = coverOf(x); liveDone(x, i);
  if (kind === "train" && t.tr) t.tr.who = i;
  if (kind === "walk" && t.walk) t.walk.who = i;
  logLine(mdef(x).label + ": done" + byWho(i) + ".");
}
export function liveDaySum(d) {
  const t = S.trial, L = t.live, ms = L.moments.filter((x) => x.st !== "due" && liveDay(L, x.at) === d), night = ms.find((x) => x.kind === "night"), by = {};
  ms.forEach((x) => { const i = x.who != null ? x.who : coverOf(x); by[i] = by[i] || [0, 0]; by[i][1]++; if (x.st === "done") by[i][0]++; });
  const ds = L.ds[d] || {};
  return { d, met: ms.filter((x) => x.st === "done").length, total: ms.length, missed: ms.filter((x) => x.st === "missed").map((x) => x.k), night: night ? (night.st === "done" ? night.doneAt : 0) : null, nightBad: !!(night && night.bad), acc: ds.acc || 0, chews: ds.chew || 0, spent: t.ledger.filter((l) => l.d === d).reduce((s, l) => s + l.amount, 0), by };
}
export function liveDayEnd(d) { const L = S.trial.live; if (!L.sums.some((s) => s.d === d)) L.sums.push(liveDaySum(d)); }
export function liveWrapUp() { const t = S.trial, L = t.live; liveDayEnd(t.day); L.ended = liveNow(); L.queue = []; liveCancel(); }

/* ---------- Live trial heartbeat ----------
   Once a second while a live trial runs: catch up, notice moments opening, and move the countdowns.
   Countdown text is hidden from screen readers (aria-hidden); the time each window closes is read out instead. */
export function liveOpened(now) {
  const L = S.trial.live; let any = false;
  L.moments.forEach((x) => { if (x.st === "due" && now >= x.at && !L.seen.includes(x.id)) { L.seen.push(x.id); any = true; if (now - x.at < 2 * MIN) { webShow(x); fx("event"); } } });
  return any;
}
export function liveTicker(now) {
  document.querySelectorAll("[data-until]").forEach((n) => { n.textContent = left(+n.dataset.until - now); });
  const c = document.getElementById("live-clock"); if (c && isLive(S.trial)) c.textContent = clockText();
}
export function liveBeat() {
  const t = S.trial;
  if (!isLive(t) || t.status !== "running") return liveSync();
  const now = Date.now(), changed = liveAdvance(now), opened = t.status === "running" && liveOpened(now);
  if (changed || opened) {
    save();
    const busy = S.view === "trial" && (t.tr || t.walk);
    if (!busy && (S.view === "trial" || S.view === "road")) render(); else updateTop();
  }
  liveTicker(now);
}
export function liveSync() {
  const on = isLive(S.trial) && S.trial.status === "running";
  if (on && !liveTimer) liveTimer = setInterval(liveBeat, 1000);
  if (!on && liveTimer) { clearInterval(liveTimer); liveTimer = null; }
}
export function liveResume() {
  const t = S.trial; if (!isLive(t) || t.status !== "running") return;
  liveAdvance(Date.now());
  if (t.status === "running") { liveOpened(Date.now()); liveSchedule(); liveListen(); }
  save();
}
onBoot(() => document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && isLive(S.trial) && S.trial.status === "running") { liveBeat(); liveSchedule(); } }));
registerClick((d) => d.moment, (d, b, e) => {
  return liveRespond(d.moment, d.night != null ? +d.night : 0);
}, 80);
onAfterRender(liveSync, 33);
/* Other modules cannot assign to an imported binding, so they call these. */
export function setLnListening(v) { lnListening = v; }
