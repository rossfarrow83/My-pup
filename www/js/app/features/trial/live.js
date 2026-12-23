/* The live trial: the same puppy on the real clock, for 3 or 7 days and nights. */
import { onContent } from "../../core/content.js";
import { t } from "../../core/i18n.js";
import { onAfterRender, onBoot, registerClick } from "../../core/registry.js";
import { render, updateTop } from "../../core/router.js";
import { LIVE_DEF, QUIET_FROM, QUIET_TO, S, addXp, save } from "../../core/state.js";
import { $, fx } from "../../core/ui.js";
import { HOUR, MIN, hm, left, longDate, seeded, track, ymd } from "../../core/util.js";
import { walkCues } from "../games/walk.js";
import { isYou, shared, who } from "../household.js";
import { breed } from "../match.js";
import { otherTabPlays } from "../tablock.js";
import { EVENTS, nightOpts } from "./events.js";
import { accident, clockText, cost, credit, finishTrial, isLive, isNight, logLine, tick } from "./quick.js";
import { liveCancel, liveListen, liveSchedule, lnPlugin, webNote, webShow } from "./reminders.js";

export const NID = 41000;
export { QUIET_FROM, QUIET_TO };
export const COVER = [];
/* The routine: kind, part of the day, time (from the end of quiet hours Q.to or their start Q.from) and window in minutes.
   The wording of each moment is in content/en/live-schedule.json. */
const MOMENT_RULES = [
  { k: "wake", kind: "toilet", g: "morning", at: (Q) => [Q.to, 0], win: 20 },
  { k: "breakfast", kind: "meal", g: "morning", at: (Q) => [Q.to, 30], win: 30 },
  { k: "afterbreakfast", kind: "toilet", g: "morning", at: (Q) => [Q.to + 1, 0], win: 20 },
  { k: "train1", kind: "train", g: "day", at: () => [10, 30], win: 30 },
  { k: "lunch", kind: "meal", g: "day", at: () => [12, 0], win: 30 },
  { k: "afterlunch", kind: "toilet", g: "day", at: () => [12, 30], win: 20 },
  { k: "walk", kind: "walk", g: "day", at: () => [15, 0], win: 30 },
  { k: "dinner", kind: "meal", g: "evening", at: () => [17, 0], win: 30 },
  { k: "afterdinner", kind: "toilet", g: "evening", at: () => [17, 30], win: 20 },
  { k: "train2", kind: "train", g: "evening", at: () => [19, 0], win: 30 },
  { k: "bed", kind: "toilet", g: "evening", at: (Q) => [(Q.from || 24) - 1, 30], win: 20 },
  { k: "night", kind: "night", g: "night", at: null, win: 20 }
];
export const MOMENTS = [];
onContent("live-schedule", (c) => {
  COVER.push(...c.cover.map((x) => [x.id, x.name, x.what]));
  for (const r of MOMENT_RULES) { const x = c.items.find((w) => w.id === r.k); MOMENTS.push(Object.assign({}, r, { label: x.label, what: x.what, btn: x.button })); }
});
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
export const byWho = (i) => (shared() ? t("trial.live.by", { i: who(i) }) : "");
export const turnOf = (i) => (isYou(i) ? t("trial.live.your_turn") : t("trial.live.s_turn", { i: who(i) }));
export function liveOpen(kind) { const t = S.trial; if (!isLive(t)) return null; const now = Date.now(); return t.live.moments.find((x) => x.st === "due" && (!kind || x.kind === kind) && now >= x.at && now < winEnd(x)) || null; }
export function startLive() {
  const tt = S.trial, LS = S.liveSetup, now = Date.now(), s = new Date(now);
  for (const g in LS.cover) if (S.house.people[LS.cover[g]] == null) LS.cover[g] = 0;
  const L = (tt.live = LIVE_DEF()); tt.mode = "live";
  Object.assign(L, { id: Math.random().toString(36).slice(2, 8), days: LS.days === 7 ? 7 : 3, start: now, quiet: { from: LS.from, to: LS.to }, cover: Object.assign({}, LS.cover) });
  L.end = new Date(s.getFullYear(), s.getMonth(), s.getDate() + L.days, LS.to, 0).getTime();
  L.h0 = L.last = new Date(s.getFullYear(), s.getMonth(), s.getDate(), s.getHours()).getTime();
  L.moments = liveBuild(L);
  liveClock(tt, now);
  cost(t("trial.live.bed_crate_bowls_lead_and"), 150);
  logLine(t("trial.live.the_puppy_is_home_the", { end: longDate(L.end), end2: hm(L.end) }));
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
  const tt = S.trial, m = tt.m, d = mdef(x), i = coverOf(x);
  x.st = "missed"; x.who = i;
  if (x.kind === "night") {
    tt.st.nightBad++;
    logLine(!shared() ? t("trial.live.woke_and_cried_nobody_came") : isYou(i) ? t("trial.live.woke_and_cried_you_were_on_duty") : t("trial.live.woke_and_cried_was_on_duty", { i: who(i) }), x.at);
    accident(t("trial.live.in_the_crate_overnight")); return;
  }
  logLine(t("trial.live.missed", { label: d.label, v1: shared() ? " (" + turnOf(i) + ")" : "", v2: { meal: t("trial.live.a_hungry_puppy_cannot_settle"), train: t("trial.live.little_and_often_is_how"), walk: t("trial.live.a_bored_puppy_finds_its"), toilet: "" }[x.kind] }));
  if (x.kind === "toilet") accident("indoors");
  else if (x.kind === "meal") m.food = Math.min(m.food, 15);
  else if (x.kind === "walk") { m.play = Math.min(m.play, 15); m.company = Math.max(0, m.company - 10); }
  else m.company = Math.max(0, m.company - 10);
}
export function liveDone(x, i) { x.st = "done"; x.doneAt = Date.now(); x.who = i; }
/* Live households (features/live/, liveHouseholds flag) fill these in; with the flag off they stay empty.
   actor(x): who is answering on this phone (otherwise whoever covers that part of the day).
   told: functions called with (moment, who, opt) after this phone answers a moment. */
export const liveExt = { actor: null, told: [] };
const actorOf = (x) => (liveExt.actor ? liveExt.actor(x) : coverOf(x));
const tell = (x, i, opt) => liveExt.told.forEach((f) => { try { f(x, i, opt); } catch (e) { /* sharing must never break the trial */ } });
/* Answering a moment from the Today panel, inside its window. */
export function liveRespond(id, opt) {
  const tt = S.trial; if (!isLive(tt)) return;
  const now = Date.now(); liveAdvance(now);
  const L = tt.live, x = L.moments.find((y) => y.id === id);
  if (tt.status !== "running" || !x || x.st !== "due" || now < x.at || tt.tr || tt.walk) { save(); render(); return; }
  const i = actorOf(x);
  liveEffect(x, i, opt, false); tell(x, i, opt);
  save(); render();
  if (!tt.tr && !tt.walk) { const h = $("#today-h"); if (h) h.focus(); }
}
/* What answering a moment does to the puppy. remote: another member answered it on their phone (no sound, no
   points and no game here). */
export function liveEffect(x, i, opt, remote) {
  const tt = S.trial, m = tt.m, d = mdef(x);
  tt.napUntil = null;
  if (x.kind === "night") {
    const opts = nightOpts(), o = opts[opt] || opts[0];
    if (o.good === false && opt === 1) { x.st = "missed"; x.who = i; logLine(t("trial.live.woke_and_cried_left_to", { i: byWho(i) })); }
    else { liveDone(x, i); x.bad = o.good === false; logLine(x.bad ? t("trial.live.done_game", { label: d.label, i: byWho(i) }) : t("trial.live.done_calm", { label: d.label, i: byWho(i) })); }
    o.run(tt); credit("nights", i); if (!remote) { if (o.good) { addXp(15); S.best.nightLive = true; } fx(o.good ? "good" : "bad"); }
  } else {
    liveDone(x, i); logLine(t("trial.live.done_2", { label: d.label, i: byWho(i) })); if (!remote) { addXp(3); fx("good"); }
    if (x.kind === "meal") { m.food = 100; m.company = Math.min(100, m.company + 8); m.toilet = Math.max(0, m.toilet - 15); tt.st.feeds++; credit("acts", i); cost(t("trial.live.puppy_food"), { S: 0.6, M: 0.9, L: 1.4 }[breed().size]); }
    else if (x.kind === "toilet") { m.toilet = 100; m.company = Math.min(100, m.company + 8); tt.st.toilets++; credit("acts", i); }
    else if (remote) { /* the training session or walk happens on their phone */ }
    else if (x.kind === "train") tt.tr = { rep: 0, hits: 0, phase: "ready", fb: null, res: [], who: i };
    else if (x.kind === "walk") tt.walk = { phase: "ready", i: 0, cues: walkCues(), res: [], fb: null, who: i };
  }
}
/* A care action from the tray during an open window counts as answering it. */
export function liveTouch(kind) {
  const tt = S.trial, x = liveOpen({ feed: "meal", toilet: "toilet", train: "train", walk: "walk" }[kind]); if (!x) return;
  const i = actorOf(x); liveDone(x, i);
  if (kind === "train" && tt.tr) tt.tr.who = i;
  if (kind === "walk" && tt.walk) tt.walk.who = i;
  logLine(t("trial.live.done_2", { label: mdef(x).label, i: byWho(i) }));
  tell(x, i, 0);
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
  /* the trial is on screen in another tab (features/tablock.js): that tab moves it on and saves it */
  if (otherTabPlays()) return liveTicker(Date.now());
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
  if (otherTabPlays()) return;   /* another tab has it on screen and moves it on */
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
